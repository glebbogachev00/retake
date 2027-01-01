/**
 * Watch mode: a person watches an AI test their app, and stops it on any
 * moment that works but does not look clear.
 *
 * The test script keeps its own browser. It hands its Playwright page to
 * `startWatch`, says what it is about to do before each step and how it went
 * after, and Retake does the rest: the live picture in the window, the pace
 * the person chose, the masks over secrets, and a folder that holds the whole
 * session — video, steps, the person's flags and a plain report.
 *
 *   import { startWatch } from "<retake>/dist/watch.js";
 *   const w = await startWatch(page, { title: "Client portal – licences", ui: "http://localhost:4311" });
 *   await w.scenario("L4 Licence running out");
 *   await w.step("Click Renew", "The request form opens, already filled in");
 *   await page.click("text=Renew");
 *   await w.result(true, "Form pre-filled: Survey Suite, 1 seat");
 *   await w.beat();
 *   const { dir, flags } = await w.end();
 *
 * Nothing here launches a browser or imports Playwright at run time: the page
 * is the script's, from whichever Playwright it uses.
 *
 * The window is optional. Without one, the session still records, paces
 * itself at Watch speed, and writes its folder.
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import type { CDPSession, Locator, Page } from "playwright";
import { PKG_ROOT } from "./paths.js";
import { markBusy } from "./busy.js";
import {
  MaskList, WATCH_INTENT_MS, concatList, gateDecision, isCssSelector, isSpeed, jpegSize, readFlagsIn, sessionId,
  runFix, writeFixRequest, writeMeta, writeReport, writeSteps, writeFlagsIn,
  type FlagRecord, type PageAct, type SessionMeta, type Speed, type StepAct, type StepRecord,
} from "./watch/session.js";
import { CURSOR_SCRIPT, SAY_SCRIPT, holdLastWords, maskScript } from "./watch/page-scripts.js";
import { humanPace, onPress } from "./watch/pace.js";
import { readWindow } from "./ui/guard.js";

export type WatchOptions = {
  title: string;
  /** The Retake window to show the session in. `false` for none. Default: $RETAKE_UI, else the window running for this workspace (it records its address in .retake/window.json), else http://localhost:4310. */
  ui?: string | false;
  /** Where outputs/ is. Sessions go to <out>/watch/<id>/. Default: the window's, else $RETAKE_OUT, else Retake's own outputs/. */
  out?: string;
  /** Hidden from the first frame, before anything is shown. Same as calling mask() at once. */
  mask?: MaskTarget | MaskTarget[];
  /** Off unless given: when the person's notes go out as a fix request, run
      this command in this repo with the brief on stdin. */
  fix?: { repo: string; command: string };
  /** The person does the steps (Try it yourself): no pauses between steps for a viewer, and
      what Retake types for them (a sign-in) is filled at once, not typed key by key. */
  byHand?: boolean;
  /** Retake's own tools that move at their own pace (Vandal): a short fixed hold between steps,
      never the window's Pause, so nobody has to press Next for a run they did not start by hand. */
  brisk?: boolean;
  /** No video: the screencast's frames stay in .frames/, with their times on the session's clock in
      .frames/index.json, for a tool that cuts only the moments it needs and deletes the rest. */
  keepFrames?: boolean;
};

export type MaskTarget = string | Locator;

export type Watch = {
  /** The session folder. */
  readonly dir: string;
  /** The window's link to this session, when there is a window. */
  readonly link: string | null;
  scenario(name: string): Promise<void>;
  step(intent: string, expect: string): Promise<void>;
  /** Who the test is signed in as from now on ("Test Staff"), when it changes accounts.
      Try it yourself shows it on the guide; elsewhere it may be absent, so call it as `w.who?.(…)`. */
  who?(label: string): Promise<void>;
  result(ok: boolean, note?: string): Promise<void>;
  beat(): Promise<void>;
  mask(target: MaskTarget | MaskTarget[]): Promise<void>;
  /** Left out of the comparison, like a mask, but not covered: for what changes by itself and
      is no secret (a time, a countdown, a count of days). The person sees it as it is. */
  ignore(target: MaskTarget | MaskTarget[]): Promise<void>;
  unmask(target: MaskTarget | MaskTarget[]): Promise<void>;
  end(): Promise<{ dir: string; flags: FlagRecord[] }>;
};

/** Retake's own use of a session, not for test scripts: `settleMasks` marks
    everything masked again, now, in every frame, and waits until it is
    painted. Journeys call it before every picture and every reading of the
    page's text, so nothing that appeared since the last pass slips through. */
export type WatchInternal = Watch & { settleMasks(): Promise<void>;
  /** Milliseconds since the session started: the clock its steps, its frames and its video share. */
  clock(): number };

/** The hold between steps when a tool sets its own pace (`brisk`). */
export const BRISK_HOLD_MS = 350;

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const say = (l: string) => process.stdout.write(`retake watch: ${l}\n`);

type Control = { speed: Speed; next: number; hold: boolean };

/** The window, from the script's side. Every call is best-effort and short:
    a window that is closed or restarting must never stop a test. */
class WindowLink {
  token = "";
  ok = false;
  state: Control = { speed: "watch", next: 0, hold: false };
  rejoin: (() => Promise<boolean>) | null = null;
  rejoined = 0;
  constructor(readonly base: string) {}

  private headers() { return { "content-type": "application/json", "x-retake-token": this.token }; }

  /** The window inlines its token into its own page, which only a local
      process (or the window itself) can read. */
  async connect(): Promise<{ out: string } | null> {
    try {
      const page = await fetch(`${this.base}/watch`, { signal: AbortSignal.timeout(1500) }).then((r) => r.text());
      const m = /__retakeToken=("[^"]+")/.exec(page);
      if (!m) return null;
      this.token = JSON.parse(m[1]) as string;
      const where = await this.get<{ out: string; speed: Speed }>("/api/watch/where");
      if (!where) return null;
      if (isSpeed(where.speed)) this.state.speed = where.speed;
      this.ok = true;
      return where;
    } catch { return null; }
  }

  async get<T>(p: string, timeoutMs = 2000): Promise<T | null> {
    try {
      const r = await fetch(this.base + p, { headers: this.headers(), signal: AbortSignal.timeout(timeoutMs) });
      return r.ok ? ((await r.json()) as T) : null;
    } catch { return null; }
  }

  async post<T>(p: string, body: unknown, timeoutMs = 3000): Promise<T | null> {
    if (!this.token) return null;
    try {
      const r = await fetch(this.base + p, { method: "POST", headers: this.headers(), body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok) {
        // The window was restarted and no longer knows this session: say hello again, then retry once.
        if ((r.status === 401 || r.status === 404 || r.status === 409) && this.rejoin && !p.endsWith("/sessions") && Date.now() - this.rejoined > 5000) {
          this.rejoined = Date.now();
          if (await this.rejoin()) return this.post<T>(p, body, timeoutMs);
        }
        return null;
      }
      const v = (await r.json()) as T & Partial<Control>;
      this.take(v);
      return v;
    } catch { return null; }
  }

  take(v: Partial<Control> | null) {
    if (!v) return;
    if (isSpeed(v.speed)) this.state.speed = v.speed;
    if (typeof v.next === "number") this.state.next = v.next;
    if (typeof v.hold === "boolean") this.state.hold = v.hold;
  }
}

function isLocator(t: unknown): t is Locator {
  return !!t && typeof t === "object" && typeof (t as Locator).evaluateAll === "function";
}

/** Retake's drawn cursor and its press ring are for the video only: every still is taken without them, so a
    page that draws its own cursor over a step's picture never shows two. */
export const NO_CURSOR = '[data-retake="cursor"] { visibility: hidden !important; }';

/** Hidden in every recording: passwords, and the fields an account signs in with. */
export const SIGN_IN_FIELDS = ['input[type="password"]', 'input[type="email"]', 'input[autocomplete="username"]', 'input[autocomplete="email"]', 'input[name="email"]', 'input[name="username"]'];

/** In the page: a press from the pointer, or a list chosen from, sent with where it was and the box
    of the control it was on, as shares of the viewport. Also what a page did that is not a press, so a replay
    can show it: text typed into a field (`type`, sent when the typing stops, with how long ago it began; never the
    text of a password, a sign-in field or a masked one), and the page itself arriving (`reload`, or `nav` with how:
    a link or address, back or forward), sent the moment it starts with how long ago the navigation began. Nothing
    Retake draws (`data-retake`) is ever sent as the page's. A press also sends what names the control (`near`): its
    own label, else the heading of the part of the page it sits in, so a replay's camera keeps the two in view together. */
export const ACT_SCRIPT = `(() => {
  if (window.top !== window || window.__retakeActs) return;
  window.__retakeActs = true;
  const CONTROL = "a,button,input,select,textarea,label,summary,[role=button],[role=link],[role=tab],[role=option],[role=menuitem],[role=checkbox],[role=radio]";
  const ours = (el) => !!(el && el.closest && el.closest("[data-retake]"));
  const boxOf = (t) => { const r = t.getBoundingClientRect(), vw = innerWidth || 1, vh = innerHeight || 1; return r.width && r.height ? { x: r.left / vw, y: r.top / vh, width: r.width / vw, height: r.height / vh } : null; };
  const scroll = () => ({ x: scrollX / (innerWidth || 1), y: scrollY / (innerHeight || 1) });
  // What names a control: its own label, else the nearest heading above it in the part of the page it sits in,
  // never the title of a card or row beside it (a peer: the same tag and class as its own). Only one in view.
  const HEADS = "h1,h2,h3,h4,h5,h6,[role=heading],legend";
  const textBox = (e) => { try { const g = document.createRange(); g.selectNodeContents(e); const b = g.getBoundingClientRect(); if (b.width && b.height) return b; } catch (x) {} return e.getBoundingClientRect(); };
  const share = (b) => { const vw = innerWidth || 1, vh = innerHeight || 1; return { x: b.left / vw, y: b.top / vh, width: b.width / vw, height: b.height / vh }; };
  const nearOf = (t) => {
    try {
      const r = t.getBoundingClientRect(), vh = innerHeight || 1;
      const inView = (b) => b.width > 0 && b.height > 0 && b.top >= 0 && b.bottom <= vh;
      const lab = t.labels && t.labels[0];
      if (lab && !lab.contains(t) && !ours(lab)) { const b = textBox(lab); if (inView(b) && Math.abs(b.top - r.top) < vh * 0.3) return share(b); }
      for (let c = t, p = t.parentElement, i = 0; p && p !== document.documentElement && i < 12; c = p, p = p.parentElement, i++) {
        let best = null, gap = Infinity;
        for (const h of p.querySelectorAll(HEADS)) {
          if (ours(h) || c.contains(h) || h.contains(t)) continue;
          let hc = h; while (hc.parentElement && hc.parentElement !== p) hc = hc.parentElement;
          if (hc !== h && hc.tagName === c.tagName && hc.className === c.className) continue;
          const b = textBox(h);
          if (!inView(b) || b.bottom > r.top + 2) continue;
          if (r.top - b.bottom < gap) { gap = r.top - b.bottom; best = b; }
        }
        if (best) return gap < vh * 0.45 ? share(best) : null;
      }
    } catch (e) {}
    return null;
  };
  const send = (kind, el, x, y) => {
    try {
      if (!window.__retakeAct || !el || !el.getBoundingClientRect || ours(el)) return;
      const t = (el.closest && el.closest(CONTROL)) || el, r = t.getBoundingClientRect(), vw = innerWidth || 1, vh = innerHeight || 1;
      if (x == null) { x = r.left + r.width / 2; y = r.top + r.height / 2; }
      const near = nearOf(t);
      window.__retakeAct({ kind, x: x / vw, y: y / vh, box: boxOf(t), ...(near ? { near } : {}), scroll: scroll(), url: location.href });
    } catch (e) {}
  };
  addEventListener("pointerdown", (e) => { if (e.isTrusted) send("click", e.target, e.clientX, e.clientY); }, true);
  addEventListener("change", (e) => { if (e.target instanceof HTMLSelectElement) send("choose", e.target, null, null); }, true);
  // Typing: one act per field, once it has been still for 0.9 s or is left.
  const TEXT = new Set(["", "text", "email", "password", "search", "tel", "url", "number"]);
  const SECRET = 'input[type=password],input[type=email],input[autocomplete=username],input[autocomplete=email],input[autocomplete=current-password],input[autocomplete=new-password],input[name=email],input[name=username],[data-retake-mask]';
  let typing = null;
  const flush = () => {
    const k = typing; typing = null;
    if (!k) return;
    clearTimeout(k.timer);
    try {
      const el = k.el, secret = !!(el.matches(SECRET) || (el.closest && el.closest("[data-retake-mask]")));
      const r = el.getBoundingClientRect(), vw = innerWidth || 1, vh = innerHeight || 1;
      if (window.__retakeAct) window.__retakeAct({ kind: "type", x: (r.left + r.width / 2) / vw, y: (r.top + r.height / 2) / vh, box: boxOf(el), scroll: scroll(), url: location.href, secret, text: secret ? "" : String(el.value || "").slice(0, 120), ago: performance.now() - k.from });
    } catch (e) {}
  };
  addEventListener("input", (e) => {
    const el = e.target;
    if (!e.isTrusted || ours(el) || !((el instanceof HTMLInputElement && TEXT.has((el.getAttribute("type") || "").toLowerCase())) || el instanceof HTMLTextAreaElement)) return;
    if (typing && typing.el !== el) flush();
    if (!typing) typing = { el, from: performance.now(), timer: 0 };
    clearTimeout(typing.timer);
    typing.timer = setTimeout(flush, 900);
  }, true);
  addEventListener("focusout", (e) => { if (typing && e.target === typing.el) flush(); }, true);
  addEventListener("pagehide", flush, true);
  // The page arriving: a reload, back or forward, or a new page.
  try {
    const nav = performance.getEntriesByType("navigation")[0];
    let how = null; try { how = sessionStorage.getItem("__retakeHow"); } catch (e) {}
    const type = nav ? nav.type : "navigate";
    if (window.__retakeAct) window.__retakeAct({ kind: type === "reload" ? "reload" : "nav", how: type === "back_forward" ? (how === "forward" ? "forward" : "back") : type === "reload" ? null : "page", url: location.href, ago: performance.now() });
  } catch (e) {}
  // An app that moves to another screen without loading a page: a new path, or back to one.
  let path = location.pathname;
  const moved = (how) => { if (location.pathname === path) return; path = location.pathname; try { if (window.__retakeAct) window.__retakeAct({ kind: "nav", how, url: location.href, ago: 0 }); } catch (e) {} };
  try { const push = history.pushState; history.pushState = function () { const r = push.apply(this, arguments); moved("page"); return r; }; } catch (e) {}
  addEventListener("popstate", () => moved("back"));
})()`;

/** An act from the page, kept only when it is what it says it is. */
function cleanAct(a: unknown, t: number): StepAct | PageAct | null {
  const o = a as (Omit<Partial<StepAct>, "kind"> & { kind?: string; how?: unknown }) | null;
  const n = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= -0.01 && v <= 1.01 ? Math.round(v * 10000) / 10000 : null;
  if (!o || typeof o.url !== "string") return null;
  // A page arriving has no place on the screen: only where it went, and how.
  if (o.kind === "reload" || o.kind === "nav") {
    const how = o.how === "back" || o.how === "forward" || o.how === "page" ? o.how : undefined;
    return { kind: o.kind, ...(o.kind === "nav" && how ? { how } : {}), url: o.url.slice(0, 2000), t: Math.round(t) };
  }
  if (o.kind !== "click" && o.kind !== "choose" && o.kind !== "type") return null;
  const x = n(o.x), y = n(o.y);
  if (x === null || y === null) return null;
  const boxed = (b: StepAct["box"] | undefined) => b && n(b.x) !== null && n(b.y) !== null && n(b.width) !== null && n(b.height) !== null ? { x: n(b.x)!, y: n(b.y)!, width: n(b.width)!, height: n(b.height)! } : null;
  const box = boxed(o.box), near = o.kind === "type" ? null : boxed(o.near);
  // Scrolled by more than a screen is normal on a long page: any finite, non-negative share.
  const sv = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1000 ? Math.round(v * 10000) / 10000 : null;
  const sc = o.scroll && sv(o.scroll.x) !== null && sv(o.scroll.y) !== null ? { x: sv(o.scroll.x)!, y: sv(o.scroll.y)! } : null;
  // What was typed, as the field showed it; a secret field keeps only that something was typed.
  const typed = o.kind === "type" ? (o.secret === true ? { secret: true as const, text: "" } : { text: typeof o.text === "string" ? o.text.slice(0, 120) : "" }) : {};
  return { kind: o.kind as StepAct["kind"], x, y, ...(box ? { box } : {}), ...(near ? { near } : {}), ...(sc ? { scroll: sc } : {}), ...typed, url: o.url.slice(0, 2000), t: Math.round(t) };
}

/** How long ago, in the page, the act it sent began (typing, a navigation), in ms; 0 when it did not say. */
function agoOf(a: unknown): number {
  const v = (a as { ago?: unknown } | null)?.ago;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.min(v, 60_000) : 0;
}

export async function startWatch(page: Page, opts: WatchOptions): Promise<WatchInternal> {
  const title = String(opts?.title ?? "").trim() || "Watch session";
  // An update of Retake waits while a session runs (src/busy.ts).
  const notBusy = markBusy("watch session");
  const t0 = Date.now();
  const startedAt = new Date(t0).toISOString();

  // ---- where it goes, and whether anybody is watching ----
  // The window: as said, else $RETAKE_UI, else the one running for this workspace, else the usual port.
  const uiBase = opts.ui === false ? null : String(opts.ui || readWindow(process.env.RETAKE_ROOT || process.cwd()) || process.env.RETAKE_UI || "http://localhost:4310").replace(/\/+$/, "");
  const link = uiBase ? new WindowLink(uiBase) : null;
  const where = link ? await link.connect() : null;
  const outRoot = path.resolve(opts.out ?? process.env.RETAKE_OUT ?? where?.out ?? (process.env.RETAKE_ROOT ? path.join(process.env.RETAKE_ROOT, "outputs") : path.join(PKG_ROOT, "outputs")));
  const watchRoot = path.join(outRoot, "watch");
  fs.mkdirSync(watchRoot, { recursive: true });
  const id = sessionId(title, new Date(t0), (x) => fs.existsSync(path.join(watchRoot, x)));
  const dir = path.join(watchRoot, id);
  const framesDir = path.join(dir, ".frames");
  fs.mkdirSync(path.join(dir, "shots"), { recursive: true });
  fs.mkdirSync(framesDir, { recursive: true });

  const meta: SessionMeta = { id, title, startedAt, endedAt: null, video: null };
  // What it runs in, as the browser itself says, for anyone who signs off on what it shows.
  try {
    const b = page.context().browser();
    if (b) meta.browser = { name: b.browserType().name(), version: b.version() };
    const vp = page.viewportSize();
    if (vp) meta.viewport = { width: vp.width, height: vp.height };
  } catch { /* said only when known */ }
  const steps: StepRecord[] = [];
  writeMeta(dir, meta);
  writeSteps(dir, steps);
  writeFlagsIn(dir, []);

  const ui = link?.ok ? link : null;
  const sessionLink = ui ? `${ui.base}/watch/${id}` : null;
  say(`session folder ${dir}`);
  if (sessionLink) say(`watch it live at ${sessionLink}`);
  else if (uiBase) say(`no Retake window at ${uiBase} — recording without a live view`);

  const context = page.context();
  const now = () => Date.now() - t0;

  // ---- masks: in the page before anything is shown ----
  const css = new MaskList();
  const marked: { target: Locator; key: string; css: string }[] = [];
  let markN = 0;
  const everyFrame = async (script: string) => { await Promise.all(page.frames().map((f) => f.evaluate(script).catch(() => {}))); };
  const markLocators = async () => {
    for (const m of marked) {
      await m.target.evaluateAll((els, key) => {
        for (const e of els) {
          const have = (e.getAttribute("data-retake-mask") ?? "").split(/\s+/).filter(Boolean);
          if (!have.includes(key)) e.setAttribute("data-retake-mask", [...have, key].join(" "));
        }
      }, m.key).catch(() => {});
    }
  };
  const painted = () => page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(null))))).catch(() => {});
  /** Every mask, again, at once: locators found and marked, the rules in every
      frame (a frame that appeared since has none yet), then two frames painted. */
  const settleMasks = async () => {
    if (!css.size) return;
    await markLocators();
    await everyFrame(maskScript({ add: css.list() }));
    await painted();
  };

  const addMask = async (targets: MaskTarget[], quiet = false) => {
    const add: string[] = [];
    for (const t of targets) {
      if (typeof t === "string" && isCssSelector(t)) { if (css.add(t)) add.push(t.trim()); continue; }
      const target = typeof t === "string" ? page.locator(t) : t;
      if (marked.some((m) => m.target === target)) continue;
      const key = `m${++markN}`;
      const sel = `[data-retake-mask~="${key}"]`;
      marked.push({ target, key, css: sel });
      css.add(sel);
      add.push(sel);
    }
    if (!add.length) return;
    const script = maskScript({ add, quiet });
    await context.addInitScript(script);
    await everyFrame(script);
    await markLocators();
    await painted();
  };
  const removeMask = async (targets: MaskTarget[]) => {
    const remove: string[] = [];
    for (const t of targets) {
      if (typeof t === "string" && isCssSelector(t)) { if (css.remove(t)) remove.push(t.trim()); continue; }
      const i = marked.findIndex((m) => m.target === t || (typeof t === "string" && String(m.target) === String(page.locator(t))));
      if (i < 0) continue;
      const [m] = marked.splice(i, 1);
      css.remove(m.css);
      remove.push(m.css);
    }
    if (!remove.length) return;
    const script = maskScript({ remove });
    await context.addInitScript(script);
    await everyFrame(script);
    await painted();
  };

  if (opts.mask) await addMask(Array.isArray(opts.mask) ? opts.mask : [opts.mask]);
  // Every recording hides the same things, whatever the journey masked itself: a password, and the
  // address an account signs in with. One journey masking the e-mail and the next not was the same
  // address shown in one video and hidden in another. Not when a person tries it: it is their screen.
  if (!opts.byHand) await addMask(SIGN_IN_FIELDS);
  await context.addInitScript(CURSOR_SCRIPT);
  await page.evaluate(CURSOR_SCRIPT).catch(() => {});
  // A press that opens a new page: when that page first drew, on the video's clock. Between the press and then the
  // video shows a blank page, which a replay covers with the screen the press happened on.
  // Read off the video's own frames: the first one after the navigation that is not a near-empty picture (a blank
  // page compresses to a fraction of the size of a drawn one).
  let lastAct: StepAct | null = null;
  let pendingPress: { t: number; still: string | null; at: number } | null = null;
  page.on("framenavigated", (f) => {
    const a = lastAct;
    if (f !== page.mainFrame() || !a || a.painted !== undefined || now() - a.t > 8000) return;
    waitPaint = { a, ref: lastFrameBytes, since: Date.now() };
  });
  // What each step touches, kept with the step: where it was pressed, the box of what was pressed,
  // and when, on the video's clock. The replay shows the action there; nothing is ever guessed.
  // What a page did that is not a press (a reload, a new page, back, a new tab), said on the page itself.
  await context.exposeBinding("__retakeSaying", () => true).catch(() => { /* another watch on this browser turned it on */ });
  await context.addInitScript(SAY_SCRIPT);
  await page.evaluate(SAY_SCRIPT).catch(() => {});
  /** An act into the step it happened in, in time order: typing is sent once it stops, by when the next step may
      have begun, so it goes to the step whose time it began in. */
  const place = <K extends "acts" | "pages">(key: K, act: NonNullable<StepRecord[K]>[number]) => {
    // Before the first step (or while the session is still starting) there is no step to keep it with. Between
    // two steps (typing is sent once it has stopped) it goes to the step it began in.
    let cur: StepRecord | null = null;
    try { if (ended) return false; cur = current; } catch { return false; }
    const s = cur && act.t >= cur.t ? cur : [...steps].reverse().find((x) => x.t <= act.t) ?? cur;
    if (!s) return false;
    const list = (s[key] ??= [] as never) as { t: number }[];
    // Typing that paused for a moment and went on in the same field is one act: what it ended with, from when it began.
    const prev = list[list.length - 1] as StepAct | undefined, a = act as StepAct;
    if (a.kind === "type" && prev?.kind === "type" && prev.x === a.x && prev.y === a.y && prev.t <= a.t) {
      prev.text = a.text; if (a.secret) prev.secret = true;
      if (s !== cur) writeSteps(dir, steps);
      return true;
    }
    if (list.length >= 12) return false;
    const at = list.findIndex((x) => x.t > act.t);
    if (at < 0) list.push(act); else list.splice(at, 0, act);
    if (s !== cur) writeSteps(dir, steps);
    return true;
  };
  // What each step touches, kept with the step: where it was pressed, the box of what was pressed,
  // and when, on the video's clock. The replay shows the action there; nothing is ever guessed.
  try {
    await context.exposeBinding("__retakeAct", (_src, a: unknown) => {
      const kind = (a as { kind?: unknown } | null)?.kind;
      // The time and still kept just before the action, when Retake made the press: the screen it was made on.
      // A reload Retake made is pressed first, on its own small control: that press's still is the reload's.
      const pre = (kind === "click" || kind === "choose" || kind === "reload") && pendingPress && Date.now() - pendingPress.at < 4000 ? pendingPress : null;
      if (pre || kind === "click" || kind === "choose") pendingPress = null;
      const act = cleanAct(a, pre ? pre.t : now() - agoOf(a));
      if (!act) return;
      if (act.kind === "reload" || act.kind === "nav" || act.kind === "tab") {
        if (pre?.still) act.still = pre.still;
        place("pages", act);
        return;
      }
      const press = act as StepAct;
      if (pre?.still) press.still = pre.still;
      // When the press itself landed (the recording's own arrow presses and rings then), when it was later than `t`.
      if (pre) { const landed = now() - agoOf(a); if (landed > press.t + 20) press.pressed = Math.round(landed); }
      if (place("acts", press) && press.kind !== "type") lastAct = press;
    });
    await context.addInitScript(ACT_SCRIPT);
    await page.evaluate(ACT_SCRIPT).catch(() => {});
  } catch { /* another watch on this browser already listens */ }
  // A new tab: said on the page the run is on (the recording shows only that one), and kept with the step.
  context.on("page", (p) => {
    if (p === page) return;
    void (async () => {
      await p.waitForLoadState("domcontentloaded", { timeout: 8000 }).catch(() => {});
      const url = p.url();
      if (!place("pages", { kind: "tab", url: url.slice(0, 2000), t: now() })) return;
      let to = url;
      try { const u = new URL(url); to = decodeURIComponent(u.pathname + u.search) || "/"; if (u.host !== new URL(page.url()).host) to = u.host + (to === "/" ? "" : to); } catch { /* as it is */ }
      await page.evaluate(`window.__retakeSay && window.__retakeSay("tab", ${JSON.stringify(`New tab · ${to.length > 44 ? to.slice(0, 43) + "…" : to}`)})`).catch(() => {});
    })();
  });
  // A person's pace: the cursor reaches a thing before it is pressed, and text is typed, not pasted.
  if (!opts.byHand) {
    humanPace(page);
    // A reload a journey makes is shown as one: the arrow presses Retake's small "Refresh" pill at the top centre, then
    // the page reloads (and dips, and says "Refreshed"). Back and forward say which they were.
    const realReload = page.reload.bind(page), realBack = page.goBack.bind(page), realForward = page.goForward.bind(page);
    page.reload = async (o) => {
      try {
        if (await page.evaluate("window.__retakeReloadCue ? window.__retakeReloadCue() : false").catch(() => false)) {
          await page.click("[data-retake-reload]", { timeout: 2000 });
          await new Promise((r) => setTimeout(r, 340));
        }
      } catch { /* the reload goes ahead without its press */ }
      return realReload(o);
    };
    page.goBack = async (o) => { await page.evaluate(`window.__retakeSay && window.__retakeSay.how("back")`).catch(() => {}); return realBack(o); };
    page.goForward = async (o) => { await page.evaluate(`window.__retakeSay && window.__retakeSay.how("forward")`).catch(() => {}); return realForward(o); };
    // A still of the screen just before each press (without the drawn cursor), and the time just before it.
    let pressN = 0;
    onPress(page, async () => {
      const t = now();
      if (ended || !current || pressN >= 60) { pendingPress = { t, still: null, at: Date.now() }; return; }
      const rel = `shots/press-${String(++pressN).padStart(3, "0")}.jpg`;
      try { fs.mkdirSync(path.join(dir, "shots"), { recursive: true }); fs.writeFileSync(path.join(dir, rel), await page.screenshot({ type: "jpeg", quality: 70, timeout: 3000, style: NO_CURSOR })); }
      catch { pendingPress = { t, still: null, at: Date.now() }; return; }
      pendingPress = { t: now(), still: rel, at: Date.now() };
    });
  }
  // A page that navigates gets its locator masks marked again as soon as it has a DOM.
  const onLoad = () => { void markLocators(); };
  page.on("domcontentloaded", onLoad);

  // ---- the live picture ----
  const frames: { file: string; t: number }[] = [];
  const writing = new Set<Promise<void>>();
  let latest: Buffer | null = null;
  /** A press's new page being waited for in the frames, and the size of the last frame before it. */
  let waitPaint: { a: StepAct; ref: number; since: number } | null = null;
  let lastFrameBytes = 0;
  let lastFrameAt = 0;
  let frameCount = 0;
  let sending = false;
  let pendingFrame: { data: string; url: string } | null = null;
  const sendFrame = async (f: { data: string; url: string }) => {
    if (!ui) return;
    if (sending) { pendingFrame = f; return; }
    sending = true;
    await ui.post(`/api/watch/${id}/frame`, f, 2000);
    sending = false;
    if (pendingFrame) { const next = pendingFrame; pendingFrame = null; void sendFrame(next); }
  };

  let cdp: CDPSession | null = null;
  try {
    cdp = await context.newCDPSession(page);
    cdp.on("Page.screencastFrame", (ev: { data: string; sessionId: number }) => {
      cdp?.send("Page.screencastFrameAck", { sessionId: ev.sessionId }).catch(() => {});
      const buf = Buffer.from(ev.data, "base64");
      const n = frames.length + 1;
      const file = `.frames/${String(n).padStart(6, "0")}.jpg`;
      frames.push({ file, t: now() });
      const w = fs.promises.writeFile(path.join(dir, file), buf).catch(() => {});
      writing.add(w);
      void w.finally(() => writing.delete(w));
      latest = buf; lastFrameAt = Date.now(); frameCount++;
      // The first frame of the new page that has something drawn on it: when its press's page is there.
      if (waitPaint && (buf.length >= waitPaint.ref * 0.45 || Date.now() - waitPaint.since > 8000)) { waitPaint.a.painted = now(); waitPaint = null; if (steps.length) writeSteps(dir, steps); }
      if (!waitPaint) lastFrameBytes = buf.length;
      void sendFrame({ data: ev.data, url: page.url() });
    });
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 60, maxWidth: 1600, maxHeight: 1000, everyNthFrame: 1 });
  } catch (e) {
    meta.problem = `The live picture could not start (${(e as Error).message.split("\n")[0]}), so there is no video; steps and screenshots are still kept.`;
    writeMeta(dir, meta);
    say(meta.problem);
  }

  // ---- steps ----
  let scenario: string | null = null;
  let current: StepRecord | null = null;
  let armed: { step: StepRecord; since: number } | null = null;
  let gateDue = false;
  let consumed = 0;
  let ended = false;

  const event = (kind: string, extra: Record<string, unknown> = {}) =>
    ui ? ui.post(`/api/watch/${id}/event`, { kind, url: page.url(), ...extra }) : Promise.resolve(null);

  const register = () => (ui ? ui.post<{ ok: boolean; next: number }>("/api/watch/sessions", { id, dir, title, startedAt, fix: opts.fix ?? null }) : Promise.resolve(null));
  const registered = await register();
  if (registered) consumed = registered.next ?? 0;
  if (ui) ui.rejoin = async () => {
    // A new window has a new token, read off its page.
    const again = await ui.connect();
    const r = again ? await register() : null;
    if (r) consumed = r.next ?? 0;
    return !!r;
  };

  const saveShot = (s: StepRecord, buf: Buffer) => {
    const rel = `shots/step-${String(s.n).padStart(2, "0")}.jpg`;
    fs.writeFileSync(path.join(dir, rel), buf);
    s.screenshot = rel;
    s.shotAt = now();
    writeSteps(dir, steps);
    void event("shot", { step: s.n, screenshot: rel });
  };

  // The step's picture is the screen once the action it starts has settled:
  // the first change after the step began, then half a second of stillness.
  const settle = setInterval(() => {
    if (!armed || !latest) return;
    if (frameCount > armed.since && Date.now() - lastFrameAt >= 500) {
      const s = armed.step;
      armed = null;
      // A still of its own, without the cursor: the live frame has it drawn in.
      if (!s.screenshot) void (async () => {
        try { const buf = await page.screenshot({ type: "jpeg", quality: 70, timeout: 5000, style: NO_CURSOR }); if (!s.screenshot) saveShot(s, buf); } catch { /* the step's result takes one */ }
        await noteScroll(s);
      })();
    }
  }, 120);
  // Locator masks are found again a few times a second: anything the page
  // adds later is covered within a frame or two.
  const remark = setInterval(() => { if (marked.length) void markLocators(); }, 250);
  // The window counts a session as gone when its script falls silent.
  const heartbeat = setInterval(() => { void event("ping"); }, 10_000);
  settle.unref?.(); remark.unref?.(); heartbeat.unref?.();

  /** The pause between steps, at the person's pace. */
  const gate = async () => {
    gateDue = false;
    if (opts.brisk) { await sleep(BRISK_HOLD_MS); return; }
    const began = Date.now();
    // A window that stops answering mid-pause must not hold the test forever:
    // the rest of this pause is Watch pace.
    let offline = !ui;
    for (;;) {
      const st = ui && !offline ? ui.state : { speed: "watch" as Speed, next: 0, hold: false };
      const d = gateDecision({ speed: st.speed, elapsedMs: Date.now() - began, pressed: !offline && st.next > consumed, hold: st.hold, ui: !offline });
      if (d.go) { if (!offline) consumed = Math.max(consumed, st.next); return; }
      if (!ui || offline) { await sleep(d.waitMs); continue; }
      const r = await ui.get<Control>(`/api/watch/${id}/wait?after=${consumed}&ms=${Math.ceil(d.waitMs)}`, d.waitMs + 3000);
      if (r) { ui.take(r); continue; }
      if (!(await event("ping"))) offline = true;     // a restarted window is rejoined by the ping
    }
  };

  const closeCurrent = () => {
    if (!current) return;
    current.endedAt = new Date().toISOString();
    current.tEnd = now();
    current = null;
    armed = null;
  };

  /** Where the page was scrolled when a step's picture was taken, as shares of the viewport: a press
      recorded further down a long page is placed on the picture by it. */
  const noteScroll = async (s: StepRecord) => {
    const sc = await page.evaluate(() => ({ x: scrollX / (innerWidth || 1), y: scrollY / (innerHeight || 1) })).catch(() => null);
    if (sc && Number.isFinite(sc.x) && Number.isFinite(sc.y)) s.scroll = { x: Math.round(sc.x * 10000) / 10000, y: Math.round(sc.y * 10000) / 10000 };
  };
  const shoot = async (s: StepRecord) => {
    if (s.screenshot) return;
    try {
      await settleMasks();
      await noteScroll(s);
      const buf = await page.screenshot({ type: "jpeg", quality: 70, timeout: 5000, style: NO_CURSOR });
      saveShot(s, buf);
    } catch {
      // No still rather than one with the cursor drawn in (the live frame has it).
    }
  };

  const w: WatchInternal = {
    dir,
    link: sessionLink,

    async scenario(name: string) {
      scenario = String(name ?? "").trim() || null;
      await event("scenario", { scenario });
    },

    async step(intent: string, expect: string) {
      if (ended) throw new Error("this watch session has ended");
      if (gateDue && !opts.byHand) await gate();
      if (current) closeCurrent();
      const s: StepRecord = {
        n: steps.length + 1, scenario, intent: String(intent ?? ""), expect: String(expect ?? ""),
        result: null, note: "", startedAt: new Date().toISOString(), endedAt: null, t: now(), tEnd: null, url: page.url(), screenshot: null,
      };
      steps.push(s);
      current = s;
      writeSteps(dir, steps);
      await event("step", { step: s });
      if (!opts.byHand) await sleep(WATCH_INTENT_MS);
      armed = { step: s, since: frameCount };
    },

    async result(ok: boolean, note = "") {
      if (ended) throw new Error("this watch session has ended");
      let s = current ?? steps.at(-1) ?? null;
      if (!s) {
        s = { n: 1, scenario, intent: String(note || "Check"), expect: "", result: null, note: "", startedAt: new Date().toISOString(), endedAt: null, t: now(), tEnd: null, url: page.url(), screenshot: null };
        steps.push(s);
      }
      await shoot(s);
      s.result = ok ? "pass" : "fail";
      s.note = String(note ?? "");
      s.url = page.url();
      if (current === s) closeCurrent();
      else { s.endedAt ??= new Date().toISOString(); s.tEnd ??= now(); }
      writeSteps(dir, steps);
      await event("result", { step: s });
      gateDue = true;
    },

    async beat() {
      if (ended || opts.byHand) return;
      await gate();
    },

    async mask(target) { await addMask(Array.isArray(target) ? target : [target]); },
    async ignore(target) { await addMask(Array.isArray(target) ? target : [target], true); },
    async unmask(target) { await removeMask(Array.isArray(target) ? target : [target]); },
    settleMasks,
    clock: () => now(),

    async end() {
      if (ended) return { dir, flags: readFlagsIn(dir) };
      ended = true;
      notBusy();
      if (current) { const s = current as StepRecord; await shoot(s); closeCurrent(); writeSteps(dir, steps); }
      clearInterval(settle); clearInterval(remark); clearInterval(heartbeat);
      page.off("domcontentloaded", onLoad);
      // The last thing said on the page ("Refreshed", where a page went) stays in the video long enough to read.
      if (cdp) await holdLastWords(page).catch(() => 0);
      const endMs = now();
      if (cdp) {
        await cdp.send("Page.stopScreencast").catch(() => {});
        await cdp.detach().catch(() => {});
      }
      await Promise.all([...writing]);
      await event("ending");

      // The video, from the frames as they arrived.
      if (!frames.length && !page.isClosed()) {
        try { fs.writeFileSync(path.join(framesDir, "000001.jpg"), await page.screenshot({ type: "jpeg", quality: 70 })); frames.push({ file: ".frames/000001.jpg", t: 0 }); } catch { /* no picture at all */ }
      }
      if (frames.length && opts.keepFrames) {
        // Kept as they arrived, with their times: whoever asked cuts what it needs and deletes the rest.
        try { fs.writeFileSync(path.join(framesDir, "index.json"), JSON.stringify({ endMs, frames })); } catch { /* the frames are still there */ }
      } else if (frames.length) {
        try {
          await encode(dir, frames, endMs);
          meta.video = "session.mp4";
          fs.rmSync(framesDir, { recursive: true, force: true });
        } catch (e) {
          meta.problem = `The video could not be made (${(e as Error).message.split("\n")[0]}); the frames are kept in .frames/.`;
          say(meta.problem);
        }
      }
      meta.endedAt = new Date().toISOString();
      writeMeta(dir, meta);
      writeReport(dir);

      // The person's notes go to whoever fixes things. The window gives them
      // ten seconds to take it back; with no window, they go now.
      const told = ui ? await event("end", { video: meta.video }) : null;
      if (!told) {
        const sent = writeFixRequest(dir);
        if (sent) {
          say(`${sent.notes} note${sent.notes === 1 ? "" : "s"} sent to fix: ${sent.md}`);
          if (opts.fix) runFix(opts.fix, sent.md);
        }
        writeReport(dir);
      }
      const flags = readFlagsIn(dir);
      say(`done — ${steps.length} step${steps.length === 1 ? "" : "s"}, ${flags.length} flagged. ${path.join(dir, "report.md")}`);
      return { dir, flags };
    },
  };
  return w;
}

/** frames → session.mp4, with Retake's own ffmpeg. */
async function encode(dir: string, frames: { file: string; t: number }[], endMs: number): Promise<void> {
  await encodeFrames(path.join(dir, ".frames"), frames.map((f) => ({ file: path.basename(f.file), t: f.t })), endMs, path.join(dir, "session.mp4"));
}

/** Frames in one folder (each shown from its time until the next, the last until `endMs`) → an mp4,
    with Retake's own ffmpeg. The list it needs is written beside the frames. */
export async function encodeFrames(framesDir: string, frames: { file: string; t: number }[], endMs: number, outFile: string): Promise<void> {
  const { ffmpegBin } = await import("./media-bin.js");
  const list = path.join(framesDir, "list.ffconcat");
  fs.writeFileSync(list, concatList(frames, endMs));
  const first = jpegSize(fs.readFileSync(path.join(framesDir, frames[0].file)));
  const W = Math.max(2, Math.floor((first?.width ?? 1280) / 2) * 2), H = Math.max(2, Math.floor((first?.height ?? 720) / 2) * 2);
  const args = ["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", list,
    "-vf", `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=white,fps=15,format=yuv420p`,
    // No B-frames: a small thing moving fast (the drawn arrow gliding) came out of them as a faded double of itself.
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-bf", "0", "-movflags", "+faststart", outFile];
  await new Promise<void>((ok, no) => {
    const p = spawn(ffmpegBin(), args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (c: Buffer) => { err += c; });
    p.on("error", no);
    p.on("close", (code) => (code === 0 ? ok() : no(new Error(err.trim().split("\n").pop() || `ffmpeg exited ${code}`))));
  });
}
