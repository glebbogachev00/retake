/**
 * Running a journey: a company's key flow, written once as a script, run
 * under Watch so it leaves a session like any other, and put against the
 * run that was accepted as normal.
 *
 *   // watch/licences.mjs
 *   export const title = "Portal – licences";              // optional
 *   export const viewport = { width: 390, height: 844 };   // optional; 480 wide or less is a phone
 *   export default async function (page, w, { signIn }) {
 *     await w.step("Sign in", "The portal opens");
 *     await signIn("https://portal.example.com");          // the login saved with `retake login`
 *     await w.result(true);
 *     await w.step("Open Licences", "The licence is listed");
 *     await page.click("nav >> text=Licences");
 *     await w.result(await page.isVisible("table"), "Listed");
 *   }
 *
 * At every `w.result` the page is captured as it is then: its visible text
 * (masked parts left out) and its picture. That is what the next run is
 * compared with.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Locator, Page } from "playwright";
import { launchChromium } from "../browser-home.js";
import { loginKey, readLogin, siteOf } from "../logins.js";
import { totp } from "../manifest.js";
import { NO_CURSOR, startWatch, type Watch, type WatchInternal } from "../watch.js";
import { readWindow } from "../ui/guard.js";
import { DEFAULT_WINDOW, noLoginLine, signInPage } from "../window-link.js";
import { compareSnapshots, countsOnly, looseKey, looseKeyOf, verdict, type MenuShot, type Rect, type Snapshot, type SnapshotGroup, type SnapshotItem } from "./compare.js";
import { acceptRun, adoptWaiting, baselineDir, journeysDir, listJourneys, loadPicture, pruneQuietRuns, readBaseline, readSnapshots, TRIED_BY_HAND, triedTitle, writeRun, type RunRecord } from "./journey-store.js";
import { readJson, readMeta, readSteps, writeJson, writeMeta, writeReport } from "./session.js";
import { gate, journeyMeta, originOf, withScheme } from "./spaces.js";
import { journeyOrigin } from "./deploys.js";

export const DESKTOP = { width: 1280, height: 800 };
/** A journey that does not finish in this long has stopped, whatever it is waiting for. */
export const JOURNEY_TIMEOUT_MS = 10 * 60_000;

export type SignInOptions = {
  /** Where the username goes, if the page's own field is not found. */
  user?: string;
  password?: string;
  code?: string;
  /** Stop as soon as this screen shows, with nothing typed into it: for a
      journey that looks at the sign-in screens themselves. */
  until?: "password" | "code";
  /** Which of the site's saved test accounts, when it has several: `retake login <url> --as staff`. */
  as?: string;
  /** The account's name as a person would say it ("Test Staff"): Try it yourself shows it as who
      they are now. Without it, the saved login's name for the account is shown. */
  who?: string;
};

export type JourneyKit = {
  /** Sign in with the login saved for this site (`retake login <url>`): the
      username, the password and, when one is saved, the authenticator code,
      on as many screens as the sign-in takes. Each field is masked before
      anything is typed into it. Never retries a refused password. */
  signIn(url?: string, o?: SignInOptions): Promise<void>;
  /** True when the journey runs at phone width. */
  phone: boolean;
  /** The app's address, from the journey's `export const url`, or null when
      it does not say. Helpers take it from here rather than spelling it out. */
  url: string | null;
};

export type JourneyModule = {
  default: (page: Page, w: Watch, kit: JourneyKit) => Promise<void>;
  title?: string;
  viewport?: { width: number; height: number };
  url?: string;
  /** What a data journey creates, by its exact text (`export const makes = ["Test entry"]`). */
  makes?: unknown;
  changesData?: boolean;
};

/** No login is saved for the site a journey signs in to. */
export class MissingLogin extends Error {
  /** `link`: where the window shows the sign-in form for it. */
  constructor(readonly site: string, readonly url: string, readonly as?: string, link?: string) {
    super(noLoginLine(as ? `${site} (the “${as}” account)` : site, link ?? (process.env.RETAKE_UI?.replace(/\/$/, "") || DEFAULT_WINDOW) + signInPage("watch")));
  }
}

// ---------- capture ----------

/** The page's visible text, one line per block, leaving out anything a mask
    covers and Retake's own cursor. */
const TEXT_SCRIPT = `(() => {
  const sels = (window.__retakeMask && window.__retakeMask.list()) || [];
  const hidden = (el) => { if (el.closest('[data-retake]')) return true; for (const s of sels) { try { if (el.closest(s)) return true; } catch {} } return false; };
  const blocks = new Map();
  const blockOf = (el) => {
    const chain = [];
    let e = el;
    while (e && e !== document.body) { if (blocks.has(e)) break; chain.push(e); const d = getComputedStyle(e).display; if (!d.startsWith('inline') && d !== 'contents') break; e = e.parentElement; }
    const b = e && blocks.has(e) ? blocks.get(e) : (e || document.body);
    for (const c of chain) blocks.set(c, b);
    return b;
  };
  const out = []; let cur = ''; let last = null;
  // Where each line is: its box in the viewport, and the menu (nav or aside) it sits in, if any.
  const boxes = []; let box = null; let menu = -1; const menus = [];
  // What each line is (a heading, a cell, a button…), and the table, list, form or dialog it sits in.
  const firsts = []; const blockEls = []; const acts = []; let first = null; let act = null;
  const menuOf = (el) => { const m = el.closest('nav, aside, [role=navigation]'); if (!m) return -1; let i = menus.indexOf(m); if (i < 0) { menus.push(m); i = menus.length - 1; } return i; };
  const grow = (r) => { if (!r || (!r.width && !r.height)) return; box = box ? { l: Math.min(box.l, r.left), t: Math.min(box.t, r.top), r: Math.max(box.r, r.right), b: Math.max(box.b, r.bottom) } : { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
  const range = document.createRange();
  const flush = () => { if (cur) { out.push(cur); boxes.push({ box, menu }); firsts.push(first); blockEls.push(last); acts.push(act); } cur = ''; box = null; menu = -1; first = null; act = null; };
  if (!document.body) return { lines: out, where: [], menus: [], vw: innerWidth, vh: innerHeight };
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walk.nextNode())) {
    const el = n.parentElement;
    if (!el || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName)) continue;
    const t = (n.nodeValue || '').replace(/\\s+/g, ' ').trim();
    if (!t) continue;
    if (hidden(el)) continue;
    if (el.checkVisibility ? !el.checkVisibility({ checkOpacity: true, visibilityProperty: true }) : !el.getClientRects().length) continue;
    const b = blockOf(el);
    if (b !== last) { flush(); last = b; }
    cur = cur ? cur + ' ' + t : t;
    if (!first) first = el;
    if (!act) act = el.closest('button, [role=button], a, summary, input[type=submit]');
    try { range.selectNodeContents(n); grow(range.getBoundingClientRect()); } catch {}
    if (menu < 0) menu = menuOf(el);
  }
  flush();
  const ROLE = { button: 'button', link: 'a', heading: 'h', columnheader: 'th', rowheader: 'th', cell: 'td', gridcell: 'td', alert: 'alert', status: 'alert', option: 'option', listitem: 'li' };
  const KIND = 'h1, h2, h3, h4, h5, h6, button, a, summary, label, legend, caption, th, td, li, dt, dd, p, option, [role]';
  const tagOf = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const r = e.getAttribute('role');
      if (r && ROLE[r]) return ROLE[r];
      if (e.matches(KIND) && !e.matches('[role]')) return e.tagName.toLowerCase();
    }
    return el ? el.tagName.toLowerCase() : '';
  };
  const rgb = (c) => { const m = /rgba?\\(([^)]+)\\)/.exec(c || ''); if (!m) return null; const v = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r: v[0], g: v[1], b: v[2], a: v.length > 3 ? v[3] : 1 }; };
  const behind = (el) => { for (let e = el && el.parentElement; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c && c.a > 0.5) return c; } return { r: 255, g: 255, b: 255, a: 1 }; };
  const filled = (el) => { const c = rgb(getComputedStyle(el).backgroundColor); if (!c || c.a < 0.6) return false; const p = behind(el); return Math.abs(c.r - p.r) + Math.abs(c.g - p.g) + Math.abs(c.b - p.b) > 120; };
  const groups = []; const GROUP = 'table, [role=table], [role=grid], ul, ol, dl, [role=list], [role=listbox], form, fieldset, dialog, [role=dialog]';
  const groupOf = (el) => { const g = el && el.closest(GROUP); if (!g) return -1; let i = groups.indexOf(g); if (i < 0) { groups.push(g); i = groups.length - 1; } return i; };
  // The row a line sits in (its list item or table row, else the nearest drawn block no taller than a row), and the
  // card round that row: what a change mark wraps, with its own corners, and keeps inside.
  const drawnBox = (e) => { const st = getComputedStyle(e); if (st.borderTopWidth !== '0px' || st.borderLeftWidth !== '0px' || st.boxShadow !== 'none') return true; const c = rgb(st.backgroundColor); if (!c || c.a < 0.5) return false; const p = behind(e); return Math.abs(c.r - p.r) + Math.abs(c.g - p.g) + Math.abs(c.b - p.b) > 6; };
  const ROWS = 'li, tr, [role=row], [role=listitem], [role=option]';
  const rowOf = (el) => { if (!el) return null; const li = el.closest(ROWS); if (li && li !== document.body) return li; for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) { const b = e.getBoundingClientRect(); if (b.height > 140) break; if (drawnBox(e)) return e; } return null; };
  const cardOf = (row) => { const rb = row.getBoundingClientRect(); for (let e = row.parentElement; e && e !== document.body; e = e.parentElement) { const b = e.getBoundingClientRect(); if (b.width * b.height > innerWidth * innerHeight * 0.85) break; if (drawnBox(e) && (b.height > rb.height + 2 || b.width > rb.width + 2)) return e; } return null; };
  const boxOf = (e) => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: b.height, r: parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0 }; };
  const where = boxes.map((x, i) => {
    const el = firsts[i], a = acts[i], tag = tagOf(el), group = groupOf(el);
    const o = x.box ? { x: x.box.l, y: x.box.t, width: x.box.r - x.box.l, height: x.box.b - x.box.t, menu: x.menu } : { menu: x.menu };
    o.tag = tag; if (group >= 0) o.group = group;
    try { const row = x.box && rowOf(el); if (row) { o.row = boxOf(row); const card = cardOf(row); if (card) o.card = boxOf(card); } } catch {}
    try { if (a && filled(a)) o.filled = true; } catch {}
    return o;
  });
  const shown = (e) => e.checkVisibility ? e.checkVisibility({ checkOpacity: true, visibilityProperty: true }) : !!e.getClientRects().length;
  const heads = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6, [role=heading], caption, legend')].filter((h) => shown(h) && !hidden(h));
  const groupInfo = groups.map((g) => {
    const kind = g.matches('table, [role=table], [role=grid]') ? 'table' : g.matches('form, fieldset') ? 'form' : g.matches('dialog, [role=dialog]') ? 'dialog' : 'list';
    let head = null;
    for (const h of heads) { if (g.contains(h) ? h.matches('caption, legend') : (h.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING)) head = h; }
    const t = head ? (head.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 80) : '';
    return { kind, head: t || null };
  });
  const field = [...document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=checkbox]):not([type=radio]), select, textarea')].find((f) => shown(f) && !hidden(f));
  const fieldAt = field ? blockEls.filter((b) => { const p = b.compareDocumentPosition(field); return (p & Node.DOCUMENT_POSITION_FOLLOWING) && !(p & Node.DOCUMENT_POSITION_CONTAINED_BY); }).length : -1;
  // Each menu is marked for a moment, so its picture can be taken if a line of it is out of view.
  menus.forEach((m, i) => m.setAttribute('data-retake-menu', String(i)));
  return { lines: out, where, groups: groupInfo, fieldAt, menus: menus.map((m) => { const r = m.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height, nav: m.matches('nav, [role=navigation]') }; }), vw: innerWidth, vh: innerHeight };
})()`;

/** Where the masks (and the cursor) are, in CSS pixels of the viewport. */
const MASKS_SCRIPT = `(() => {
  const sels = ((window.__retakeMask && window.__retakeMask.list()) || []).concat(['[data-retake="cursor"]', '[data-retake="guide"]']);
  const out = [];
  for (const s of sels) {
    let els = [];
    try { els = document.querySelectorAll(s); } catch { continue; }
    for (const e of els) {
      const r = e.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) continue;
      out.push({ x: r.left - 6, y: r.top - 6, width: r.width + 12, height: r.height + 12 });
    }
  }
  return { rects: out, width: innerWidth };
})()`;

/** The picture once it has stopped moving: two in a row the same, or the
    last of four. */
async function stillShot(page: Page): Promise<Buffer> {
  let prev = await page.screenshot({ type: "png", caret: "hide", timeout: 10_000, style: NO_CURSOR });
  for (let i = 0; i < 3; i++) {
    await page.waitForTimeout(300);
    const next = await page.screenshot({ type: "png", caret: "hide", timeout: 10_000, style: NO_CURSOR });
    if (next.equals(prev)) return next;
    prev = next;
  }
  return prev;
}

/** Rows that Watch's own data journeys made on this app (a project called
    "Test entry", or "Watch check" in tests written before), hidden for the moment of capture and then put back, so
    the comparison sees the app as if they had never run. A row is the
    nearest list item or table row around text that is exactly one of them. */
const HIDE_MADE = `(values) => {
  const vs = [...new Set(values.map((v) => v.replace(/\\s+/g, " ").trim()).filter(Boolean))];
  const own = (e) => (e.textContent || "").replace(/\\s+/g, " ").trim();
  const ROW = "li, tr, [role=row], [role=listitem], [role=option]";
  const hide = (el) => {
    if (el === document.body || el.hasAttribute("data-retake-made")) return false;
    el.setAttribute("data-retake-made", el.style.getPropertyValue("display") + "|" + el.style.getPropertyPriority("display"));
    el.style.setProperty("display", "none", "important");
    return true;
  };
  let rows = 0;
  const lists = new Set();
  // Exactly one of them, anywhere: its row, or the element itself.
  for (const el of document.querySelectorAll("body *")) {
    const t = own(el);
    if (!vs.includes(t) || [...el.children].some((c) => own(c) === t)) continue;
    const row = el.closest(ROW) || el;
    if (hide(row)) { rows++; if (row.matches(ROW) && row.parentElement) lists.add(row.closest("table, ul, ol, [role=table], [role=grid], [role=list], [role=listbox]") || row.parentElement); }
  }
  // A row that holds one of them among other words ("Northwind Bakery (fictional) · INV-1002"): the innermost row.
  for (const row of document.querySelectorAll(ROW)) {
    if (row.hasAttribute("data-retake-made") || row.closest("[data-retake-made]") || row.querySelector(ROW)) continue;
    const t = own(row);
    if (vs.some((v) => t.includes(v)) && hide(row)) { rows++; lists.add(row.closest("table, ul, ol, [role=table], [role=grid], [role=list], [role=listbox]") || row.parentElement); }
  }
  // A list left with nothing but its headings once they are gone: gone too, as if they had never been made.
  for (const list of lists) {
    if (!list || list === document.body || list.hasAttribute("data-retake-made")) continue;
    const left = [...list.querySelectorAll(ROW)].filter((r) => !r.closest("[data-retake-made]") && !r.closest("thead") && !r.querySelector("th"));
    if (!left.length) hide(list);
  }
  return rows;
}`;
const SHOW_MADE = `() => {
  for (const row of document.querySelectorAll("[data-retake-made]")) {
    const [v, pr] = (row.getAttribute("data-retake-made") || "|").split("|");
    if (v) row.style.setProperty("display", v, pr); else row.style.removeProperty("display");
    row.removeAttribute("data-retake-made");
  }
}`;
const inFrames = (page: Page, fn: string, arg?: unknown) => Promise.all(page.frames().map((f) => f.evaluate(`(${fn})(${JSON.stringify(arg ?? null)})`).catch(() => {})));

async function capture(page: Page, dir: string, n: number, settleMasks: () => Promise<void>, made: string[] = [], own: string[] = []): Promise<Pick<Snapshot, "text" | "shot" | "masks" | "width" | "height" | "items" | "menuShots" | "view" | "groups" | "fieldAt" | "madeShot" | "madeBox" | "made">> {
  await page.waitForLoadState("domcontentloaded", { timeout: 5000 }).catch(() => {});
  // How many rows it made were on the page: the comparison knows a list that only grew by them.
  const hidden = made.length ? (await inFrames(page, HIDE_MADE, made)).reduce<number>((a, b) => a + (typeof b === "number" ? b : 0), 0) : 0;
  let snap: Awaited<ReturnType<typeof captureNow>>;
  try { snap = await captureNow(page, dir, n, settleMasks); }
  finally { if (made.length) await inFrames(page, SHOW_MADE); }
  return { ...snap, ...(made.length ? { made: hidden } : {}), ...(own.length ? await captureMade(page, dir, n, settleMasks, own) : {}) };
}

/** The newest row this journey made (its own `makes`), seen: brought into view if it is below the fold,
    pictured with everything else as it is, and the scroll put back. What a client is shown as "added". */
const FIND_MADE = `(values) => {
  const vs = new Set(values.map((v) => v.trim()));
  const own = (e) => (e.textContent || "").replace(/\\s+/g, " ").trim();
  const rows = [];
  for (const el of document.querySelectorAll("body *")) {
    if (!vs.has(own(el)) || [...el.children].some((c) => own(c) === own(el))) continue;
    const row = el.closest("li, tr, [role=row], [role=listitem], [role=option]") || el;
    if (row !== document.body && !rows.includes(row)) rows.push(row);
  }
  const row = rows.at(-1);
  if (!row) return null;
  const was = scrollY;
  const r0 = row.getBoundingClientRect();
  if (r0.bottom > innerHeight || r0.top < 0) row.scrollIntoView({ block: "center" });
  const r = row.getBoundingClientRect();
  return { was, box: { x: r.left / innerWidth, y: r.top / innerHeight, width: r.width / innerWidth, height: r.height / innerHeight } };
}`;
async function captureMade(page: Page, dir: string, n: number, settleMasks: () => Promise<void>, own: string[]): Promise<Pick<Snapshot, "madeShot" | "madeBox">> {
  try {
    const at = (await page.evaluate(`(${FIND_MADE})(${JSON.stringify(own)})`)) as { was: number; box: Snapshot["madeBox"] } | null;
    if (!at || !at.box || at.box.width <= 0 || at.box.height <= 0) return {};
    await settleMasks().catch(() => {});
    const rel = `snapshots/step-${String(n).padStart(2, "0")}-made.png`;
    fs.writeFileSync(path.join(dir, rel), await stillShot(page));
    await page.evaluate(`scrollTo(scrollX, ${Number(at.was) || 0})`).catch(() => {});
    const c = (v: number) => Math.max(0, Math.min(1, v));
    const b = at.box;
    return { madeShot: rel, madeBox: { x: c(b.x), y: c(b.y), width: c(b.x + b.width) - c(b.x), height: c(b.y + b.height) - c(b.y) } };
  } catch { return {}; }
}

type RowBox = { x: number; y: number; width: number; height: number; r: number };
type Where = { x?: number; y?: number; width?: number; height?: number; menu: number; tag?: string; group?: number; filled?: true; row?: RowBox; card?: RowBox };
type Read = { lines: string[]; where: Where[]; groups?: SnapshotGroup[]; fieldAt?: number; menus: { x: number; y: number; width: number; height: number; nav: boolean }[]; vw: number; vh: number };
const UNMARK_MENUS = `(() => { for (const m of document.querySelectorAll('[data-retake-menu]')) m.removeAttribute('data-retake-menu'); })()`;

async function captureNow(page: Page, dir: string, n: number, settleMasks: () => Promise<void>): Promise<Pick<Snapshot, "text" | "shot" | "masks" | "width" | "height" | "items" | "menuShots" | "view" | "groups" | "fieldAt">> {
  let text: string[] = [], shot: string | null = null, masks: Rect[] = [], width = 0, height = 0;
  let read: Read | null = null;
  // Masks are marked again a few times a second; something that appeared since
  // (a date, a clock) would be read before then. Marked now, right before each reading.
  await settleMasks().catch(() => {});
  try { read = (await page.evaluate(TEXT_SCRIPT)) as Read; text = read.lines; } catch { /* a page mid-navigation has no text yet */ }
  try {
    await settleMasks().catch(() => {});
    const png = await stillShot(page);
    const rel = `snapshots/step-${String(n).padStart(2, "0")}.png`;
    fs.mkdirSync(path.join(dir, "snapshots"), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), png);
    shot = rel;
    width = png.readUInt32BE(16); height = png.readUInt32BE(20);
    const m = (await page.evaluate(MASKS_SCRIPT).catch(() => null)) as { rects: Rect[]; width: number } | null;
    if (m) { const k = width / (m.width || width); masks = m.rects.map((r) => ({ x: r.x * k, y: r.y * k, width: r.width * k, height: r.height * k })); }
  } catch { /* no picture: the text still counts */ }
  // Where each line is, as a share of the picture, so a changed line can be shown and boxed
  // on its own. A menu with lines below the viewport gets a picture of its own, masks and all.
  let items: SnapshotItem[] | undefined, menuShots: MenuShot[] | undefined;
  if (read && read.vw && read.vh) {
    const inView = (w: Where) => w.width !== undefined && w.y! >= 0 && w.x! >= 0 && w.y! + w.height! <= read!.vh && w.x! + w.width! <= read!.vw;
    items = read.where.map((w) => {
      const m = w.menu >= 0 ? read!.menus[w.menu] : null;
      return {
        box: inView(w) ? { x: w.x! / read!.vw, y: w.y! / read!.vh, width: w.width! / read!.vw, height: w.height! / read!.vh } : null,
        ...(m ? { menu: w.menu, left: m.x + m.width / 2 < read!.vw / 2, ...(m.nav ? { nav: true } : {}) } : {}),
        // Where it is inside its menu, in CSS pixels, for a line the viewport does not show.
        ...(m && w.width !== undefined && !inView(w) ? { inMenu: { x: w.x! - m.x, y: w.y! - m.y, width: w.width!, height: w.height! } } : {}),
        // What the line is and the table, list or form it sits in: what Watch spots in the interface reads these.
        ...(w.tag ? { tag: w.tag } : {}), ...(w.group !== undefined && w.group >= 0 ? { group: w.group } : {}), ...(w.filled ? { filled: true as const } : {}),
        // The row it sits in and that row's card, as shares of the picture, with their corner radius in CSS pixels.
        ...(inView(w) && w.row ? { row: { x: w.row.x / read!.vw, y: w.row.y / read!.vh, width: w.row.width / read!.vw, height: w.row.height / read!.vh, r: w.row.r } } : {}),
        ...(inView(w) && w.card ? { card: { x: w.card.x / read!.vw, y: w.card.y / read!.vh, width: w.card.width / read!.vw, height: w.card.height / read!.vh, r: w.card.r } } : {}),
      };
    });
    const outside = new Set(read.where.filter((w) => w.menu >= 0 && !inView(w)).map((w) => w.menu));
    if (outside.size) {
      const at = await page.evaluate("[scrollX, scrollY]").catch(() => null) as [number, number] | null;
      for (const i of outside) {
        const m = read.menus[i];
        try {
          const rel = `snapshots/step-${String(n).padStart(2, "0")}-menu-${i}.png`;
          await page.locator(`[data-retake-menu="${i}"]`).first().screenshot({ path: path.join(dir, rel), caret: "hide", timeout: 5000, style: NO_CURSOR });
          (menuShots ??= []).push({ menu: i, shot: rel, width: m.width, height: m.height });
        } catch { /* no picture of that menu: the words still say it */ }
      }
      // A picture of an element can scroll the page to it: put it back where the journey left it.
      if (at) await page.evaluate(`scrollTo(${at[0]}, ${at[1]})`).catch(() => {});
    }
  }
  await page.evaluate(UNMARK_MENUS).catch(() => {});
  return {
    text, shot, masks, width, height, ...(items ? { items, view: { width: read!.vw, height: read!.vh } } : {}), ...(menuShots ? { menuShots } : {}),
    ...(read?.groups?.length ? { groups: read.groups } : {}), ...(read && typeof read.fieldAt === "number" && read.fieldAt >= 0 ? { fieldAt: read.fieldAt } : {}),
  };
}

/** The Watch the journey is given: the same calls, plus a capture at every
    result, kept as snapshots.json in the session folder. */
function tracked(w: WatchInternal, page: Page, made: string[] = [], own: string[] = []): { w: Watch; open: () => boolean; snapshots: Snapshot[] } {
  let n = 0, open = false;
  const snapshots: Snapshot[] = [];
  const t: Watch = {
    get dir() { return w.dir; },
    get link() { return w.link; },
    scenario: (name) => w.scenario(name),
    async step(intent, expect) { await w.step(intent, expect); n++; open = true; },
    async result(ok, note) {
      if (n === 0) n = 1;
      const snap = await capture(page, w.dir, n, () => w.settleMasks(), made, ok ? own : []);
      await w.result(ok, note);
      open = false;
      const s = readSteps(w.dir).find((x) => x.n === n);
      const rec: Snapshot = { n, scenario: s?.scenario ?? null, intent: s?.intent ?? "", result: s?.result ?? (ok ? "pass" : "fail"), url: s?.url ?? page.url(), t: s?.t ?? 0, tEnd: s?.tEnd ?? null, ...snap };
      const i = snapshots.findIndex((x) => x.n === n);
      if (i >= 0) snapshots[i] = rec; else snapshots.push(rec);
      writeJson(path.join(w.dir, "snapshots.json"), snapshots);
    },
    beat: () => w.beat(),
    mask: (x) => w.mask(x),
    ignore: (x) => w.ignore(x),
    unmask: (x) => w.unmask(x),
    end: () => w.end(),
  };
  return { w: t, open: () => open, snapshots };
}

// ---------- signing in ----------

const USER_SEL = 'input[autocomplete="username"], input[type="email"], input[name="loginName"], input[name="username"], input[name="email"], input[name="login"]';
const PASS_SEL = 'input[type="password"]';
const CODE_SEL = 'input[autocomplete="one-time-code"], input[name="code"], input[name="otp"], input[name="totp"], input#code';
/**
 * Each authenticator code works once. A code is spent for every run on this Mac, not only this
 * process: two runs that sign in as the same account within one 30-second period would otherwise
 * send the same code, and the second is refused ("This code was already used"). So the period
 * each saved login last used is kept in a small file, and a sign-in that finds its period already
 * spent waits for the next code. The wait is a real one, never a journey pause that Try it
 * yourself shortens.
 */
const TOTP_PERIOD_MS = 30_000;
const usedCodesFile = () => process.env.RETAKE_TOTP_USED_FILE ?? path.join(os.homedir(), ".retake", "totp-used.json");
function readUsedPeriods(): Record<string, number> {
  try { return JSON.parse(fs.readFileSync(usedCodesFile(), "utf8")) as Record<string, number>; } catch { return {}; }
}
/** The period this login's last code belongs to, or null when none was used. */
export function lastUsedPeriod(login: string): number | null {
  const v = readUsedPeriods()[login];
  return typeof v === "number" ? v : null;
}
export function markCodeUsed(login: string, period: number): void {
  try {
    const all = readUsedPeriods();
    all[login] = period;
    // Old entries are dropped: only the current period can ever matter.
    for (const [k, v] of Object.entries(all)) if (v < period - 2) delete all[k];
    fs.mkdirSync(path.dirname(usedCodesFile()), { recursive: true });
    fs.writeFileSync(usedCodesFile(), JSON.stringify(all), { mode: 0o600 });
  } catch { /* a code is still refused at worst, and then waited for */ }
}
/** How long until a fresh code, when this login already spent the current one; 0 when it has not. */
export function waitForFreshCode(login: string, now = Date.now()): number {
  const period = Math.floor(now / TOTP_PERIOD_MS);
  return lastUsedPeriod(login) === period ? (period + 1) * TOTP_PERIOD_MS - now + 500 : 0;
}
const realSleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

async function visible(page: Page, sel: string) {
  const l = page.locator(sel);
  const n = await l.count().catch(() => 0);
  for (let i = 0; i < n; i++) if (await l.nth(i).isVisible().catch(() => false)) return l.nth(i);
  return null;
}

async function settle(page: Page) {
  await page.waitForLoadState("domcontentloaded", { timeout: 15_000 }).catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(300);
}

/**
 * Sign in on this page with the login saved for the site: the username, the
 * password and, when one is saved, the authenticator code, on as many screens
 * as the sign-in takes. `beforeTyping` runs once, before anything is typed,
 * with the selectors of the fields (a journey masks them there). Used by the
 * journey kit, and by exploring an app to suggest journeys.
 */
export async function signInOn(page: Page, url: string | undefined, o: SignInOptions = {}, hooks: { beforeTyping?: (sels: string[]) => Promise<void>; secrets?: Set<string>; loginLink?: string } = {}): Promise<void> {
  const target = url ?? page.url();
  const full = withScheme(target);
  const site = siteOf(full);
  const saved = loginKey(site, o.as);
  const user = readLogin(saved, "user"), password = readLogin(saved, "password"), key = readLogin(saved, "totp");
  if (!user || !password) throw new MissingLogin(site, new URL(full).origin, o.as, hooks.loginLink);
  for (const v of [user, password, key]) if (v) hooks.secrets?.add(v);
  const userSel = o.user ?? USER_SEL, passSel = o.password ?? PASS_SEL, codeSel = o.code ?? CODE_SEL;
  // Hidden before anything is typed: the stream, the video, the pictures and the compared text.
  await hooks.beforeTyping?.([userSel, passSel, codeSel]);
  if (siteOf(page.url()) !== site) await page.goto(full, { waitUntil: "domcontentloaded" });
  const tries = { user: 0, password: 0, code: 0 };
  // Listening for the next screen starts before Enter is pressed: a sign-in page that answers at
  // once has already moved on by the time the press returns, and a listener started after it
  // waited its whole 15 seconds for a change that had happened.
  const submit = async (field: Locator) => {
    const next = page.waitForEvent("framenavigated", { timeout: 15_000 }).catch(() => {});
    await field.press("Enter");
    await next;
  };
  for (let screen = 0; screen < 10; screen++) {
    await settle(page);
    const code = key ? await visible(page, codeSel) : null;
    const pass = await visible(page, passSel);
    const name = await visible(page, userSel);
    if (o.until === "password" && pass) return;
    if (o.until === "code" && (code ?? (await visible(page, codeSel)))) return;
    if (!code && !pass && !name) {
      if (siteOf(page.url()) === site) return;
      throw new Error(`the sign-in stopped on a screen it does not know (${new URL(page.url()).host}, “${(await page.title().catch(() => "")).slice(0, 60)}”)`);
    }
    if (code) {
      if (++tries.code > 2) throw new Error("the authenticator code was refused twice — stopped, so the account is not locked");
      // A code this login already spent (in this run or another) is refused: wait for the next one.
      const wait = waitForFreshCode(saved);
      if (wait > 0) await realSleep(wait);
      const c = totp(key!);
      markCodeUsed(saved, Math.floor(Date.now() / TOTP_PERIOD_MS));
      await code.fill(c);
      await submit(code);
    } else if (pass) {
      if (++tries.password > 1) throw new Error("the password was asked for again — it was refused, so this stopped rather than risk locking the account");
      if (name && !(await name.inputValue().catch(() => ""))) await name.fill(user);
      await pass.fill(password);
      await submit(pass);
    } else if (name) {
      if (++tries.user > 2) throw new Error("the sign-in asked for the username again — it was not accepted");
      await name.fill(user);
      await submit(name);
    }
  }
  throw new Error("the sign-in took more than ten screens — stopped");
}

function makeKit(page: Page, w: Watch, phone: boolean, secrets: Set<string>, appUrl: string | null, loginLink?: string): JourneyKit {
  return {
    phone,
    url: appUrl,
    // With no address given: the journey's own app, else wherever the page is.
    signIn: (url, o = {}) => signInOn(page, url ?? appUrl ?? undefined, o, { secrets, loginLink, beforeTyping: (sels) => w.mask(sels) }),
  };
}

const scrub = (s: string, secrets: Set<string>) => {
  let out = s.split("\n")[0].slice(0, 400);
  for (const v of secrets) if (v.length >= 3) out = out.split(v).join("•••");
  return out;
};

// ---------- the run ----------

/** The first sign-in a journey's code asks for that has no saved login, found before it runs: each
    `signIn()`, `signIn("<address>")` and `signIn(…, { as: "<name>" })` it spells out. A sign-in it
    builds at run time (an address in a variable) is left to the run itself. */
export function missingJourneyLogin(src: string, url: string | null): { site: string; url: string; as?: string } | null {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  for (const call of code.matchAll(/\bsignIn\(([^()]*)\)/g)) {
    const args = call[1].trim();
    const lit = /^(["'`])([^"'`$]+)\1/.exec(args);
    const target = lit ? lit[2] : /^(\{|url\b|kit\.url\b|undefined\b|$)/.test(args) ? url : null;
    if (!target || !/^https?:\/\//i.test(target)) continue;
    const as = /\bas\s*:\s*(["'`])([^"'`]+)\1/.exec(args)?.[2];
    let key: string;
    try { key = loginKey(siteOf(target), as); } catch { continue; }
    if (!readLogin(key, "user") || !readLogin(key, "password")) return { site: siteOf(target), url: new URL(target).origin, ...(as ? { as } : {}) };
  }
  return null;
}

/** Everything the data journeys of this journey's app say they make. */
export function madeOnApp(root: string, j: { name: string; file: string }): string[] {
  const origin = journeyOrigin(root, j);
  if (!origin) return [];
  const all = new Set<string>();
  const files = [...listJourneys(root), j];
  for (const k of files) {
    let src = "";
    try { src = fs.readFileSync(k.file, "utf8"); } catch { continue; }
    const m = journeyMeta(src);
    if (!m.makes.length || journeyOrigin(root, k) !== origin) continue;
    for (const v of m.makes) all.add(v);
  }
  // What Retake's own tools typed into this app's test space (Vandal's very long and awkward names): hidden the same way.
  for (const v of readJson<Record<string, string[]>>(toolMadeFile(root), {})[origin] ?? []) all.add(v);
  return [...all];
}

/** Rows Retake's own tools made on an app, by their exact text, per app: watch/.made.json. A tool that
    types into a test space says so here, so what it left behind never reads as a change in a nightly run. */
export const toolMadeFile = (root: string) => path.join(journeysDir(root), ".made.json");
export function addToolMade(root: string, origin: string, values: string[]): void {
  const all = readJson<Record<string, string[]>>(toolMadeFile(root), {});
  const had = new Set(all[origin] ?? []);
  for (const v of values) if (v.trim()) had.add(v);
  all[origin] = [...had];
  fs.mkdirSync(journeysDir(root), { recursive: true });
  writeJson(toolMadeFile(root), all);
}

export async function runJourney(o: {
  root: string; name: string; file: string; out: string;
  ui?: string | false; scheduled?: boolean; headed?: boolean;
  log?: (l: string) => void;
}): Promise<RunRecord> {
  const log = o.log ?? (() => {});
  // Data-changing journeys run only against an app marked as a test space.
  const g = gate(o.root, { name: o.name, file: o.file });
  if (!g.run) throw new Error(`not run — ${g.why}`);
  // By its modified time too: a long-lived window or agent would otherwise
  // keep running the version of the file it first imported.
  const mtime = (() => { try { return fs.statSync(o.file).mtimeMs; } catch { return 0; } })();
  const mod = (await import(`${pathToFileURL(o.file).href}?v=${mtime}`)) as JourneyModule;
  if (typeof mod.default !== "function") throw new Error(`${path.relative(o.root, o.file)} has no default export — it should be \`export default async function (page, w, kit) { … }\``);
  const viewport = mod.viewport && mod.viewport.width > 0 && mod.viewport.height > 0 ? { width: Math.round(mod.viewport.width), height: Math.round(mod.viewport.height) } : DESKTOP;
  const phone = viewport.width <= 480;
  const title = String(mod.title ?? o.name).trim() || o.name;

  // A sign-in with no saved login: the window's form opens now, before the browser, so the person can save
  // it while the run stops at that sign-in (at once, nothing typed) with the one line that says where.
  const missing = missingJourneyLogin(fs.readFileSync(o.file, "utf8"), typeof mod.url === "string" ? mod.url : null);
  let loginLink: string | undefined;
  if (missing) {
    const { openSignInForm } = await import("../window-link.js");
    loginLink = (await openSignInForm(o.root, missing.url, { area: "watch", why: `The test “${title}” signs in first. Use a test account.` })).link;
  }

  const browser = await launchChromium({ headless: !o.headed });
  const secrets = new Set<string>();
  let rec: RunRecord;
  try {
    const context = await browser.newContext({ viewport, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
    const page = await context.newPage();
    // The window running for this workspace, wherever it listens.
    const ui = o.ui !== undefined ? o.ui : readWindow(o.root) || process.env.RETAKE_UI || undefined;
    const watch = await startWatch(page, { title, ui, out: o.out });
    // What this journey itself makes: its newest one is pictured as the person saw it, for a client.
    const own = Array.isArray(mod.makes) ? (mod.makes as unknown[]).filter((v): v is string => typeof v === "string" && !!v.trim()) : [];
    // Hidden from every capture: what this app's data journeys make, this one's own included however it spells them.
    const made = [...new Set([...madeOnApp(o.root, { name: o.name, file: o.file }), ...own])];
    const t = tracked(watch, page, made, own);
    const startedAt = new Date().toISOString();
    let error: string | null = null;
    try {
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(`the journey took longer than ${JOURNEY_TIMEOUT_MS / 60_000} minutes`)), JOURNEY_TIMEOUT_MS); });
      try { await Promise.race([mod.default(page, t.w, makeKit(page, t.w, phone, secrets, typeof mod.url === "string" && /^https?:\/\//i.test(mod.url) ? mod.url : null, loginLink)), late]); } finally { clearTimeout(timer); }
      if (t.open()) await t.w.result(true, "");
    } catch (e) {
      error = scrub((e as Error)?.message ?? String(e), secrets);
      try {
        if (!t.open()) await t.w.step("The journey stopped", "It runs to its end");
        await t.w.result(false, error);
      } catch { /* the page may be gone */ }
    }
    const { dir } = await watch.end();
    const session = path.basename(dir);
    const after = readSnapshots(dir);
    // Steps that had no normal because they failed when it was made, passing now: theirs from today.
    const adopted = new Set(adoptWaiting(o.root, o.name, dir, after));
    const baseline = readBaseline(o.root, o.name);
    const bdir = baselineDir(o.root, o.name);
    const waiting = new Set((baseline?.waiting ?? []).map(looseKey));
    const changes = baseline
      ? compareSnapshots(baseline.steps, after, (s, side) => loadPicture(side === "before" ? bdir : dir, s))
        // A step still waiting for its first pass is not "new": its failure is the verdict's business.
        .filter((c) => !(c.kinds.length === 1 && c.kinds[0] === "new" && waiting.has(looseKeyOf(c))))
        // Counts that move with the data this app's own tests add (a total, "3 orders") are not a change.
        .map((c) => made.length && c.kinds.includes("text") && countsOnly(c.text) ? { ...c, kinds: c.kinds.filter((k) => k !== "text"), text: undefined } : c)
        .filter((c) => c.kinds.length)
      : [];
    const status = verdict({ error, steps: after, changes });
    // The steps of the normal that never ran because one before them failed: said as not run, in the
    // report and the replay, rather than left out as if the journey had ended there.
    const notRun = status === "failed" && baseline ? changes.filter((c) => c.kinds.includes("missing")).map((c) => ({ n: c.n, intent: c.intent })) : [];
    if (notRun.length) {
      const meta = readMeta(dir);
      if (meta) { writeMeta(dir, { ...meta, notRun }); writeReport(dir); }
    }
    rec = { journey: o.name, title, at: startedAt, session, dir, status, scheduled: !!o.scheduled, error, steps: after.length, changes };
    if (adopted.size) rec.adopted = adopted.size;
    // The first run is the normal until a person says otherwise: all of it when
    // it passes; its passing steps when one failed, so they are compared from now on.
    if (!baseline && status === "unchanged") { const b = acceptRun(o.root, o.name, dir, session); rec.firstRun = true; rec.acceptedAt = b.acceptedAt; }
    else if (!baseline && status === "failed" && after.some((s) => s.result === "pass")) { const b = acceptRun(o.root, o.name, dir, session, { passingOnly: true }); rec.firstRun = true; rec.acceptedAt = b.acceptedAt; }
    writeRun(o.root, rec);
    if (o.scheduled) {
      const gone = pruneQuietRuns(o.root, o.name, session);
      if (gone.length) log(`  tidied ${gone.length} older unchanged night${gone.length === 1 ? "" : "s"}`);
    }
    await context.close().catch(() => {});
  } finally {
    await browser.close().catch(() => {});
  }
  return rec;
}

// ---------- trying it by hand ----------

/** `stopped`: the browser was closed, or Stop test pressed, before the end, at step `total`.
    `next`: the test the person went on to with Next, in the same browser. */
export type TryRecord = { journey: string; title: string; dir: string; total: number; passed: number; failed: number; notes: number; error: string | null; stopped: boolean; next?: string;
  /** How many things the test handed the person to do. 0: Retake did every step itself, so it was not tried by hand. */
  asked: number;
  /** Of those, done by the person themselves; "Do it for me" is Retake doing it. 0: not tried by hand. */
  byThem: number };

export type TryOptions = {
  root: string; name: string; file: string; out: string; ui?: string | false; log?: (l: string) => void;
  /** At the end of each test, offer the next one in its project: Next on the last card. */
  next?: boolean;
  /** How many times the autopilot (RETAKE_TRY_AUTOPILOT) presses Next. Never into a test that sends real e-mail. */
  autoNext?: number;
  /** A test is starting in the browser: the first, then each one Next went on to. */
  onStart?: (j: { name: string; title: string }) => void;
  /** One test is over and saved: its recording, and its notes as one fix request. */
  onResult?: (r: TryRecord) => void;
  /** The browser window is gone. What is left is saving the recording. */
  onClosed?: () => void;
};

/** The journey with the person doing the pressing and typing (see guide.ts). It still
    checks each step and keeps a recording, but it is never compared with the normal
    and never becomes it: a run by hand is for the person, not for the nightly check. */
export async function tryJourney(o: TryOptions): Promise<TryRecord> {
  const [r] = await tryJourneys({ ...o, next: false });
  return r;
}

/** Try it yourself, one test after another in the same browser window when the person presses
    Next. Each test is its own recording with its own notes (one fix request per test), starts
    signed out with nothing kept from the last (a fresh tab in the same window, cookies and stored
    data cleared; it signs in again as it would at night), and has the test
    space to itself while it runs when it changes data. Close shuts the window at once; the
    recordings are saved after. */
export async function tryJourneys(o: TryOptions): Promise<TryRecord[]> {
  const { startGuide } = await import("./guide.js");
  const { nextToTry } = await import("./try-next.js");
  const { takeRunLock } = await import("./deploys.js");
  const { appendFlag, readMeta, writeMeta, writeFixRequest } = await import("./session.js");
  const autopilot = process.env.RETAKE_TRY_AUTOPILOT === "1";
  let autoNext = o.autoNext ?? 0;
  let browser: import("playwright").Browser | null = null;
  let context: import("playwright").BrowserContext | null = null;
  let page: Page | null = null;
  let shape = "";
  let closed = false;
  const origins = new Set<string>();
  const saving: Promise<TryRecord>[] = [];
  const closeNow = async () => {
    if (closed) return;
    closed = true;
    // The window first (closing the page takes it off the screen at once), then the browser behind it.
    await page?.close().catch(() => {});
    await browser?.close().catch(() => {});
    o.onClosed?.();
  };

  /** A page for this test: the same window, with nothing kept from the test before. */
  const pageFor = async (viewport: { width: number; height: number }, phone: boolean): Promise<Page> => {
    const want = `${viewport.width}x${viewport.height}${phone ? ":phone" : ""}`;
    if (!browser) browser = await launchChromium({ headless: autopilot, args: [`--window-size=${viewport.width},${viewport.height + 140}`] });
    const old = page;
    if (!context || shape !== want) {
      // A phone test and a laptop test cannot share a context: a new one, and the old window goes once it is up.
      const was = context;
      context = await browser.newContext({ viewport, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
      shape = want;
      page = await context.newPage();
      await was?.close().catch(() => {});
      origins.clear();
      return page;
    }
    // Same window: a fresh tab (its session storage is new), the last one closed, cookies and stored data cleared.
    page = await context.newPage();
    await old?.close().catch(() => {});
    await context.clearCookies().catch(() => {});
    try {
      const cdp = await context.newCDPSession(page);
      for (const origin of origins) await cdp.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" }).catch(() => {});
      await cdp.detach().catch(() => {});
    } catch { /* cookies are cleared; that is the sign-in */ }
    origins.clear();
    return page;
  };

  /** One test, start to last card. "next" when the person pressed Next on it. */
  const one = async (j: { name: string; file: string }): Promise<{ rec: Promise<TryRecord>; choice: "next" | "close" | "over"; offer: ReturnType<typeof nextToTry> | null }> => {
    const g = gate(o.root, j);
    if (!g.run) throw new Error(`not run — ${g.why}`);
    const mtime = (() => { try { return fs.statSync(j.file).mtimeMs; } catch { return 0; } })();
    const mod = (await import(`${pathToFileURL(j.file).href}?v=${mtime}`)) as JourneyModule;
    if (typeof mod.default !== "function") throw new Error(`${path.relative(o.root, j.file)} has no default export`);
    const viewport = mod.viewport && mod.viewport.width > 0 && mod.viewport.height > 0 ? { width: Math.round(mod.viewport.width), height: Math.round(mod.viewport.height) } : DESKTOP;
    const phone = viewport.width <= 480;
    const title = String(mod.title ?? j.name).trim() || j.name;
    const page = await pageFor(viewport, phone);
    page.on("framenavigated", (f) => { if (f === page.mainFrame()) { const og = originOf(f.url()); if (og) origins.add(og); } });
    o.onStart?.({ name: j.name, title });
    const secrets = new Set<string>();
    const ui = o.ui !== undefined ? o.ui : readWindow(o.root) || process.env.RETAKE_UI || undefined;
    const watch = await startWatch(page, { title: `${title}${TRIED_BY_HAND}`, ui, out: o.out, byHand: true });
    const t0 = Date.now();
    // The test's file goes with every note, so whoever fixes it knows where it lives.
    const meta0 = readMeta(watch.dir);
    if (meta0) writeMeta(watch.dir, { ...meta0, journey: j.file });
    // A note is kept with the step, the page and a picture; all of them go to the agent at the end, together.
    const guide = await startGuide(page, {
      onNote: async (note, step) => {
        const time = (Date.now() - t0) / 1000;
        let shot: string | null = null;
        try {
          await watch.settleMasks();
          await page.evaluate(() => { const h = document.querySelector('[data-retake="guide"]') as HTMLElement | null; if (h) h.style.visibility = "hidden"; });
          const rel = `shots/note-${Date.now()}.jpg`;
          fs.mkdirSync(path.join(watch.dir, "shots"), { recursive: true });
          fs.writeFileSync(path.join(watch.dir, rel), await page.screenshot({ type: "jpeg", quality: 75, timeout: 5000, style: NO_CURSOR }));
          shot = rel;
        } catch { /* the note still goes, without a picture */ }
        await page.evaluate(() => { const h = document.querySelector('[data-retake="guide"]') as HTMLElement | null; if (h) h.style.visibility = ""; }).catch(() => {});
        appendFlag(watch.dir, { kind: "note", step: step || null, time, at: new Date().toISOString(), note, screenshot: shot, url: page.url(), source: "hand" });
      },
    });
    let total = 0, failed = 0, open = false;
    // The person sets the pace: no pauses between steps. And no pictures to compare: a run by hand
    // is never compared, and the screenshots a comparison takes are what made the window flash.
    const w: Watch = {
      get dir() { return watch.dir; },
      get link() { return watch.link; },
      scenario: (name) => watch.scenario(name),
      async step(intent, expect) { await watch.step(intent, expect); total++; open = true; await guide.step(intent, expect); },
      async result(ok, note) { await watch.result(ok, note); open = false; if (!ok) failed++; await guide.result(ok, scrub(String(note ?? ""), secrets)); },
      beat: async () => {},
      // Nothing is hidden from the person doing the test: it is their own screen. Only what Retake
      // types for them while signing in (the password, the code) is hidden, by the kit below.
      mask: async () => {},
      ignore: async () => {},
      unmask: async () => {},
      who: (label) => guide.who(label),
      end: () => watch.end(),
    };
    const appUrl = typeof mod.url === "string" && /^https?:\/\//i.test(mod.url) ? mod.url : null;
    const kit = makeKit(page, { ...w, mask: (x) => watch.mask(x), unmask: (x) => watch.unmask(x) }, phone, secrets, appUrl);
    const handKit: JourneyKit = {
      ...kit,
      signIn: async (url, so = {}) => {
        // Every test signs in afresh, as the nightly run does. Carrying the last test's session over
        // was tried: a sign-in service that remembers the account then asks which one to use.
        await guide.auto("Retake is signing you in.", () => kit.signIn(url, so));
        if (so.until) return;
        const site = siteOf(withScheme(url ?? appUrl ?? page.url()));
        // Who they are now, by the journey's name for the account or the saved login's.
        await guide.who(so.who ?? (so.as ? `${so.as[0].toUpperCase()}${so.as.slice(1)}` : readLogin(loginKey(site, undefined), "user") ?? "Signed in"));
      },
    };
    let error: string | null = null, stopped = false;
    try {
      await mod.default(page, w, handKit);
      if (open) await w.result(true, "");
    } catch (e) {
      error = scrub((e as Error)?.message ?? String(e), secrets);
      // Closing the browser, or pressing Stop test, is the person stopping, not the app failing.
      if (page.isClosed() || guide.stopped) { stopped = true; error = null; }
      if (!page.isClosed() && !stopped) {
        try { if (!open) await w.step("The test stopped", "It runs to its end"); total = Math.max(total, 1); await w.result(false, error ?? ""); } catch { /* the page may be gone */ }
      }
    }
    // Stopped: the window goes at once, with nothing to read or press. Finished: the last card waits for Close, or Next.
    let choice: "next" | "close" | "over" = "over";
    let offer: ReturnType<typeof nextToTry> | null = null;
    if (!page.isClosed() && !stopped) {
      offer = o.next ? nextToTry(o.root, j.name) : null;
      const n = offer?.next ?? null;
      // The autopilot is not a person asking: it never goes on to a test that sends real e-mail.
      const auto = autoNext > 0 && !!n && !n.onlyWhenAsked;
      choice = await guide.done({ passed: Math.max(0, total - failed), failed, total }, offer ? { next: n ? { title: n.title, mail: n.onlyWhenAsked } : null, project: offer.project, autoNext: auto } : undefined);
      if (choice === "next" && auto) autoNext--;
      if (choice === "next") await guide.moving(`Opening the next test: ${n!.title}.`).catch(() => {});
    }
    // Saved after the window has moved on (or gone): the recording, then one request with every note, for the agent to check.
    const rec = (async (): Promise<TryRecord> => {
      const sent = writeFixRequest(watch.dir);
      if (sent) o.log?.(`  ${sent.notes} note${sent.notes === 1 ? "" : "s"} went to your agent: ${sent.md}`);
      const { dir, flags } = await watch.end();
      const meta1 = readMeta(dir);
      // Nothing was handed to the person (no press, no field): Retake did it all, and the record says so.
      // Only what the person did themselves makes it "by hand": "Do it for me" on every step is Retake doing them.
      const asked = guide.asked, byThem = guide.byThem;
      if (meta1) writeMeta(dir, { ...meta1, journey: meta1.journey ?? j.file, title: triedTitle(title, byThem || (stopped ? 1 : 0)) });
      // A step left open when they stopped did not go as expected or not: it did not happen.
      const passed = Math.max(0, total - failed - (stopped && open ? 1 : 0));
      return { journey: j.name, title, dir, total, passed, failed, notes: flags.length, error, stopped, asked, byThem, ...(choice === "next" && offer?.next ? { next: offer.next.name } : {}) };
    })();
    return { rec, choice, offer };
  };

  try {
    let j: { name: string; file: string } = { name: o.name, file: o.file };
    for (;;) {
      // A test that changes data has the test space to itself: no run starts over the top of it.
      let changes = false;
      try { changes = journeyMeta(fs.readFileSync(j.file, "utf8")).changesData; } catch { /* reads only */ }
      const release = changes ? takeRunLock(o.root) : null;
      if (changes && !release) throw new Error("Another run is using the test space right now. Try again once it has finished (a few minutes).");
      let r: Awaited<ReturnType<typeof one>>;
      try { r = await one(j); } finally { release?.(); }
      // Close (or the last test) shuts the window now; the saving happens after, out of sight.
      if (r.choice !== "next") await closeNow();
      saving.push(r.rec.then((rec) => { o.onResult?.(rec); return rec; }));
      if (r.choice !== "next" || !r.offer?.next) break;
      j = { name: r.offer.next.name, file: r.offer.next.file };
    }
  } finally {
    await closeNow();
    await Promise.allSettled(saving);
  }
  return Promise.all(saving);
}
