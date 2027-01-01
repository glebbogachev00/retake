/**
 * A recorded run in a Screening item: a change a person clicks through is shown working, beside its stills.
 *
 * The owner agreed it on 1 Jan: each release, the two or three items that change a FLOW (something a person clicks
 * through, not just how a page looks) carry a short recording of that flow, so he sees it working and decides in the
 * same Keep / Retake screen. No live watching.
 *
 * An agent gives `{ run: { url, steps, width?, height?, show? }, caption? }` as a piece of media. Retake opens the
 * address (the same rule as a still: only an address on this computer or a Watch test space), does the steps with its
 * own recorder (record.ts), so every click and every word typed is shown the way Retake always shows them, and makes
 * an MP4 and its first frame. `show` names where the change lands: at the end it gets Retake's change outline (the
 * green `.rm-mark` of src/ui/motion.js, placed by `placeMark`, the same room on every side) and the last frame holds.
 * Steps are the demo manifest's own (src/manifest.ts), so an agent writes what it already knows.
 *
 * Runs are short: at most RUN_STEPS steps and RUN_SECONDS of recording. One that fails (a step not found, the app not
 * up, too long) is never added as a broken video: it throws, in plain words, and nothing is laid out.
 */
import { plainError as plainBrowserError } from "../plain-error.js";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Manifest, Step } from "../manifest.js";
import type { Take } from "../record.js";
import { refuseAddress } from "./address.js";
import type { GivenRun } from "./store.js";
import { withScheme } from "../watch/spaces.js";
import { GOLD } from "../cursor.js";

/** The most steps a run may have, and the longest its recording may be, in seconds. */
export const RUN_STEPS = 12;
export const RUN_SECONDS = 25;
/** How long the last frame holds, with the outline on what changed. */
export const RUN_HOLD_MS = 1500;
/** How long a step waits for what it acts on, unless it says: short, so a missing one fails inside the cap. */
const STEP_TIMEOUT_MS = 5000;

/** What an agent gives (store.ts). */
export type { GivenRun };
/** The same, checked: the address with its scheme, each step read as a manifest step. */
export type CheckedRun = { url: string; steps: Step[]; width: number; height: number; show?: string };
/** What a recording made: the MP4, its first frame, the page's title, how long it is. */
export type MadeRun = { video: string; poster: string | null; title: string; seconds: number };
/** Records a run into `dir`. Injected in tests. */
export type Runner = (root: string, run: CheckedRun, dir: string) => Promise<MadeRun>;

/** Steps a run never takes: a run shows what a person does to the app as it is. */
const NOT_A_PERSON: Record<string, string> = {
  evaluate: "runs a script in the page",
  stub: "changes what the app answers",
};

const shown = (s: unknown) => { try { return JSON.stringify(s).slice(0, 80); } catch { return String(s); } };

/** A run, checked before anything is opened. Throws with what to fix, in a sentence. */
export function checkRun(root: string, given: GivenRun): CheckedRun {
  const g = (given ?? {}) as Partial<GivenRun>;
  if (!g.url || typeof g.url !== "string") throw new Error("A run needs `url`: the address it starts at, on this computer or a Watch test space.");
  const url = withScheme(g.url);
  const no = refuseAddress(root, url);
  if (no) throw new Error(no);
  if (!Array.isArray(g.steps) || !g.steps.length) throw new Error('A run needs its `steps`: what a person does, in order, like { "action": "click", "selector": "#save" }.');
  if (g.steps.length > RUN_STEPS) throw new Error(`A run is short: at most ${RUN_STEPS} steps, and this one has ${g.steps.length}. Show one flow; split a longer one into two items, or show the rest as stills.`);
  const steps = g.steps.map((raw, i) => {
    const n = i + 1;
    const action = raw && typeof raw === "object" ? String((raw as { action?: unknown }).action ?? "") : "";
    if (NOT_A_PERSON[action]) throw new Error(`Step ${n} of the run ${NOT_A_PERSON[action]} (${action}). A run shows what a person does, so it only clicks, types, picks, scrolls and waits.`);
    const r = Step.safeParse(raw);
    if (!r.success) {
      const issue = r.error.issues[0];
      const where = issue?.path?.length ? ` (${issue.path.join(".")})` : "";
      throw new Error(`Step ${n} of the run is not a step Retake knows${where}: ${issue?.message ?? "unreadable"}. Steps are a demo's own, like { "action": "click", "selector": "#save" } or { "action": "type", "selector": "#name", "text": "Ada" }. Given: ${shown(raw)}`);
    }
    const st = r.data;
    if (st.action === "navigate") {
      let to = st.url;
      try { to = new URL(st.url, url).href; } catch { /* checked below */ }
      const off = refuseAddress(root, to);
      if (off) throw new Error(`Step ${n} of the run goes to ${st.url}: ${off}`);
      return { ...st, url: to };
    }
    return st;
  });
  const width = g.width === undefined ? 1440 : Number(g.width);
  if (!Number.isFinite(width) || width < 320 || width > 2560) throw new Error("A run's `width` is the screen width, 320 to 2560 (390 for a phone, 1440 for a laptop).");
  const height = g.height === undefined ? (width < 600 ? 844 : 900) : Number(g.height);
  if (!Number.isFinite(height) || height < 320 || height > 2000) throw new Error("A run's `height` is the screen height, 320 to 2000 (844 on a phone, 900 on a laptop).");
  const show = g.show === undefined ? undefined : String(g.show).trim();
  if (g.show !== undefined && !show) throw new Error("A run's `show` is a selector for where the change lands, like \"#saved\". Leave it out for no outline.");
  return { url, steps, width: Math.round(width), height: Math.round(height), ...(show ? { show } : {}) };
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** Retake's motion (src/ui/motion.js), the file the window loads, put into the recorded page for its outline. */
const motionSource = () => fs.readFileSync(path.join(HERE, "..", "ui", "motion.js"), "utf8");

/** The outline on what changed, drawn in the recorded page: the element Retake tagged is brought into view when it is
    not, then outlined in green with the same room on every side (placeMark), over everything, touching nothing. */
function markScript(): string {
  return `(async () => {
  if (!window.RetakeMotion) { ${motionSource()} }
  const M = window.RetakeMotion;
  const el = document.querySelector('[data-retake-show]');
  if (!el) throw new Error('what to show is gone from the page');
  el.removeAttribute('data-retake-show');
  const W = document.documentElement.clientWidth, H = innerHeight;
  const seen = (r) => r.top >= 12 && r.bottom <= H - 12 && r.left >= 0 && r.right <= W;
  if (!seen(el.getBoundingClientRect())) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); await new Promise((ok) => setTimeout(ok, 800)); }
  const r = el.getBoundingClientRect();
  M.install(document);
  const host = document.createElement('div');
  host.setAttribute('data-retake-mark', '');
  host.style.cssText = 'position:fixed;left:0;top:0;width:' + W + 'px;height:' + H + 'px;margin:0;padding:0;border:0;pointer-events:none;z-index:2147483647';
  const mk = document.createElement('div');
  mk.className = 'rm-focus rm-mark pass';
  Object.assign(mk.style, { position: 'absolute', left: (r.left / W * 100) + '%', top: (r.top / H * 100) + '%', width: (r.width / W * 100) + '%', height: (r.height / H * 100) + '%' });
  host.append(mk);
  document.documentElement.append(host);
  M.placeMark(mk, { radius: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 4 });
})()`;
}

/** Where the arrow rests before the run and after it: an invisible spot Retake puts in the page and moves. Before,
    a short way off the first thing pressed, so its travel there shows; after, just beside the last thing pressed, clear
    of what changed, so the pressed thing reads again and the pointer never goes back the way it came. */
const REST = "#retake-rest";
const restScript = (x: number, y: number) => `(() => { let d = document.getElementById('retake-rest');
  if (!d) { d = document.createElement('div'); d.id = 'retake-rest'; document.documentElement.append(d); }
  d.style.cssText = 'position:fixed;left:${Math.round(x) - 1}px;top:${Math.round(y) - 1}px;width:2px;height:2px;opacity:0;pointer-events:none;z-index:-1'; })()`;

type Box = { x: number; y: number; width: number; height: number };
/** The arrow's own size on the page, from its tip: what must stay clear of what changed. */
const ARROW = { w: 24, h: 34 };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

/** Where the arrow may start, best first: a short way off the first thing pressed (to its right on the same line, to
    its left, below it, above it), inside the window. The page picks the first that is on empty space (startScript). */
export function startRest(first: Box | null, W: number, H: number): { x: number; y: number }[] {
  const clamp = (v: number, lo: number, hi: number) => Math.round(Math.max(lo, Math.min(hi, v)));
  if (!first) return [{ x: Math.round(W * 0.6), y: Math.round(H * 0.55) }];
  const cx = first.x + first.width / 2, cy = first.y + first.height / 2;
  return [[160, 0], [-160, 0], [240, 0], [160, 110], [-160, 110], [0, -90], [0, 140]].map(([dx, dy]) => ({ x: clamp(cx + dx, 40, W - 60), y: clamp(cy + dy, H * 0.15, H * 0.8) }));
}
/** Whether the arrow's body at a spot sits on empty space: nothing a person presses and no text under any part of
    it (a grid over its 24 by 34 px, from its tip). Shared by both rests. Runs in the page. */
const CLEAR_FN = `const busy = (x, y) => { const e = document.elementFromPoint(x, y); return !e || !!e.closest('a,button,input,select,textarea,label,[role=button],[role=link],[onclick],[tabindex]'); };
  const text = (x, y) => { const r = document.caretRangeFromPoint && document.caretRangeFromPoint(x, y); if (!r || r.startContainer.nodeType !== 3) return false;
    const n = r.startContainer, o = r.startOffset, c = document.createRange();
    c.setStart(n, Math.max(0, o - 1)); c.setEnd(n, Math.min(n.length, o + 1));
    return [...c.getClientRects()].some((b) => b.width > 0 && x >= b.left - 6 && x <= b.right + 6 && y >= b.top - 4 && y <= b.bottom + 4); };
  const clear = (p) => { for (const dx of [0, 8, 16, 24]) for (const dy of [0, 9, 18, 27, 34]) { const x = p.x + dx * 0.9, y = p.y + dy; if (busy(x, y) || text(x, y)) return false; } return true; };`;
/** The first spot whose arrow would sit on nothing a person presses or reads as a control; else the first. Run in the page. */
const startScript = (spots: { x: number; y: number }[]) => `(() => { const spots = ${JSON.stringify(spots)};
  ${CLEAR_FN}
  return spots.find(clear) || spots[0]; })()`;
/** The first spot whose arrow sits on empty space, clear of text; null when none does. Run in the page. */
export const endScript = (spots: { x: number; y: number }[]) => `(() => { const spots = ${JSON.stringify(spots)};
  ${CLEAR_FN}
  return spots.find(clear) || null; })()`;

/** Where the arrow may end, best first: just above, right of, left of or below the last thing pressed, then a little
    further off each way and at its corners. Each stays inside the window and clear of it and of the outline round what
    changed (`show`, with room beyond the outline's own 6 px). The page then takes the first on empty space, clear of
    text (endScript); with none, the first of these. Empty when none fits (it stays put). */
export function endRest(last: Box, show: Box | null, W: number, H: number): { x: number; y: number }[] {
  const cx = last.x + last.width / 2, cy = last.y + last.height / 2;
  const around = (gap: number) => [
    { x: cx, y: last.y - ARROW.h - gap },
    { x: last.x + last.width + gap, y: cy - ARROW.h / 2 },
    { x: last.x - ARROW.w - gap, y: cy - ARROW.h / 2 },
    { x: cx, y: last.y + last.height + gap },
    { x: last.x + last.width + gap, y: last.y - ARROW.h - gap },
    { x: last.x + last.width + gap, y: last.y + last.height + gap },
    { x: last.x - ARROW.w - gap, y: last.y + last.height + gap },
    { x: last.x - ARROW.w - gap, y: last.y - ARROW.h - gap },
  ];
  const room = show ? { x: show.x - 16, y: show.y - 16, width: show.width + 32, height: show.height + 32 } : null;
  const out: { x: number; y: number }[] = [];
  for (const p of [...around(8), ...around(28), ...around(56)]) {
    const body = { x: p.x, y: p.y, width: ARROW.w, height: ARROW.h };
    if (p.x < 8 || p.y < H * 0.13 || p.x + ARROW.w > W - 8 || p.y + ARROW.h > H * 0.87) continue;
    if (overlaps(body, last) || (room && overlaps(body, room))) continue;
    const q = { x: Math.round(p.x), y: Math.round(p.y) };
    if (!out.some((o) => o.x === q.x && o.y === q.y)) out.push(q);
  }
  return out;
}

/** When nowhere beside the last thing pressed is clear (or it is gone: pressing it closed it), places across the window
    nearest first, every 36 px, clear of the outline's room: the page takes the first on empty space (endScript). */
export function wideRest(near: { x: number; y: number }, show: Box | null, W: number, H: number): { x: number; y: number }[] {
  const room = show ? { x: show.x - 16, y: show.y - 16, width: show.width + 32, height: show.height + 32 } : null;
  const out: { x: number; y: number }[] = [];
  for (let y = Math.ceil(H * 0.13); y + ARROW.h <= H * 0.87; y += 36) for (let x = 8; x + ARROW.w <= W - 8; x += 36) {
    if (room && overlaps({ x, y, width: ARROW.w, height: ARROW.h }, room)) continue;
    out.push({ x, y });
  }
  return out.sort((a, b) => Math.hypot(a.x - near.x, a.y - near.y) - Math.hypot(b.x - near.x, b.y - near.y));
}

/** The selector a step acts on, when it acts on one. */
const targetOf = (st: Step): string | null => {
  if ((st.action === "click" || st.action === "type" || st.action === "fill" || st.action === "hover" || st.action === "select" || st.action === "upload") && st.selector) return st.selector;
  if ((st.action === "click" || st.action === "hover") && typeof st.at === "string") return st.at;
  return null;
};

/** One change over the whole page, taken away two frames later. */
const REPAINT = `new Promise((done) => { const d = document.createElement('div');
  d.style.cssText = 'position:fixed;inset:0;background:rgba(127,127,127,.004);pointer-events:none;z-index:2147483647';
  document.documentElement.append(d);
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => { d.remove(); setTimeout(done, 120); }))); })`;

/** Where each part of a run is in its manifest: the arrow's first rest, the agent's steps from `first`, the rest after
    them, the outline (-1 without `show`). */
export const runPlan = (run: CheckedRun) => {
  const n = run.steps.length;
  return { first: 1, rest: n + 1, mark: run.show ? n + 2 : -1 };
};

/** The manifest Retake records a run from: the arrow at rest, the agent's steps, the arrow back at rest, then the
    outline and the hold. */
export function runManifest(run: CheckedRun): Manifest {
  const s = run.width < 600 ? 2 : 1;
  const steps: unknown[] = [{ action: "hover", selector: REST }, ...run.steps.map((st) => ({ timeout: STEP_TIMEOUT_MS, ...st })), { action: "hover", selector: REST }];
  if (run.show) steps.push({ action: "evaluate", script: markScript() });
  steps.push({ action: "wait", ms: RUN_HOLD_MS });
  return Manifest.parse({
    name: "screening-run",
    url: run.url,
    preset: "proof-fast",
    viewport: { width: run.width * s, height: run.height * s },
    scale: s,
    fps: 24,
    layout: "none",
    captions: false,
    camera: "static",
    // Gold, as everywhere (src/cursor.ts): its arrow at the size the window shows it, its own ring and dip on each press
    cursor: { size: Math.round(GOLD.box * s), idleHide: false },
    maxSeconds: RUN_SECONDS,
    onFail: "stop",
    keepInTab: true,
    outputs: { stills: false, thumbnail: false },
    steps,
  });
}

/** A Playwright error, as a person reads it (src/plain-error.ts), with what the step looked for when it had one. */
function plainError(e: string, step?: Step): string {
  const target = step && "selector" in step && step.selector ? step.selector : step && "to" in step && typeof step.to === "string" ? step.to : "";
  const said = plainBrowserError(e, { looked: target ? `“${target}”` : null });
  return said ? said[0].toLowerCase() + said.slice(1).replace(/\.$/, "") : said;
}

const describeStep = (st: Step) => {
  const target = "selector" in st && st.selector ? ` ${st.selector}` : "";
  if (st.action === "type" || st.action === "fill") return `${st.action}${target}`;
  if (st.action === "navigate") return `go to ${st.url}`;
  return `${st.action}${target}`;
};

/** What went wrong with a recorded run, in a sentence, or null when it worked. */
export function runFailure(run: CheckedRun, take: Take): string | null {
  const n = run.steps.length, plan = runPlan(run);
  const bad = take.timeline.find((e) => !e.ok);
  if (bad) {
    if (bad.index === plan.mark) return `The run worked, but what it was to show (${run.show}) was not on the page at the end: ${plainError(bad.error ?? "", undefined)}. Give \`show\` a selector for where the change lands.`;
    const k = bad.index - plan.first;
    if (k < 0 || k >= n) return `The run could not be recorded: ${plainError(bad.error ?? "")}.`;
    const st = run.steps[k];
    return `Step ${k + 1} of the run (${describeStep(st)}) did not work: ${plainError(bad.error ?? "", st)}.`;
  }
  if (take.partial && /maxSeconds/.test(take.partial)) {
    const at = Math.max(0, Math.min(n, take.timeline.length - plan.first));
    return `The run took longer than ${RUN_SECONDS} seconds, so it was stopped after step ${at} of ${n}. A run is one short flow: fewer steps, or shorter waits.`;
  }
  if (take.partial && /^run aborted/.test(take.partial)) return `The run stopped: ${plainError(take.partial.replace(/^run aborted:\s*/, ""))}.`;
  if (!take.ok) return "The run did not finish.";
  if (!take.video || !fs.existsSync(take.video)) return "The run made no video.";
  return null;
}

/** Is anything answering at the address? The cheap check before a browser is opened. */
async function answers(url: string): Promise<boolean> {
  try {
    const r = await fetch(url, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(5000) });
    await r.body?.cancel().catch(() => {});
    return true;
  } catch { return false; }
}

/** Records a run for real: Retake's recorder, then one clean MP4 and its first frame. Throws in plain words. */
export const recordRun: Runner = async (_root, run, dir) => {
  if (!(await answers(run.url))) throw new Error(`Nothing answers at ${run.url}. Is the app running? The run was not recorded.`);
  const { record } = await import("../record.js");
  const { ffmpegBin } = await import("../media-bin.js");
  const m = runManifest(run);
  const out = path.join(dir, "take");
  const plan = runPlan(run);
  let title = "";
  let take: Take;
  try {
    take = await record(m, {
      outDir: out, manifestDir: dir, headed: false, skipSeed: true, log: () => {},
      beforeStep: async (page, _st, i) => {
        if (i === 0) title = (await page.title().catch(() => "")).trim();
        // The browser keeps sending its first picture of a still page, at the size it had before it was set, until
        // something on the page changes (seen: two seconds of a small page on grey). One change over all of it,
        // before the arrow's first rest, and the video starts after that rest.
        if (i === 0) await page.evaluate(REPAINT).catch(() => {});
        const vp = page.viewportSize() ?? { width: run.width, height: run.height };
        const box = async (sel: string | null) => (sel ? await page.locator(sel).first().boundingBox({ timeout: 2000 }).catch(() => null) : null);
        if (i === 0) {
          const first = run.steps.map(targetOf).find(Boolean) ?? null;
          const p = (await page.evaluate(startScript(startRest(await box(first), vp.width, vp.height)))) as { x: number; y: number };
          await page.evaluate(restScript(p.x, p.y));
        }
        if (i === plan.rest) {
          const lastSel = [...run.steps].reverse().map(targetOf).find(Boolean) ?? null;
          const last = await box(lastSel);
          // Nowhere clear beside it: the arrow stays where it is (the spot is put under it). Nothing pressed on this
          // page (it went to another): where an arrow starts.
          const shown = run.show ? await box(run.show) : null;
          const spots = last ? endRest(last, shown, vp.width, vp.height) : [];
          const clear = spots.length ? ((await page.evaluate(endScript(spots)).catch(() => null)) as { x: number; y: number } | null) : null;
          // Nothing clear beside it, or it went with the press (a dialog's Cancel): the nearest empty space anywhere,
          // never the words that took its place.
          const near = last ? { x: last.x + last.width / 2, y: last.y + last.height / 2 } : startRest(null, vp.width, vp.height)[0];
          const wide = clear ? null : ((await page.evaluate(endScript(wideRest(near, shown, vp.width, vp.height))).catch(() => null)) as { x: number; y: number } | null);
          const p = clear ?? wide ?? spots[0] ?? near;
          await page.evaluate(restScript(p.x, p.y));
        }
        if (i !== plan.mark) return;
        const it = page.locator(run.show!).first();
        await it.waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });
        await it.evaluate((el) => el.setAttribute("data-retake-show", "1"));
      },
    });
  } catch (e) {
    throw new Error(`The run could not be recorded: ${plainError(String((e as Error).message))}.`);
  }
  const failed = runFailure(run, take);
  if (failed) throw new Error(failed);
  // From the arrow at its first rest: the page is whole by then.
  const rested = take.timeline.find((e) => e.index === 0)?.end ?? 0;
  const from = Math.max(0, take.trimBefore, rested), seconds = Math.max(0.5, take.duration - from);
  const video = path.join(dir, "run.mp4");
  const enc = spawnSync(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-y", "-ss", from.toFixed(3), "-t", seconds.toFixed(3), "-i", take.video!, "-an",
    "-vf", "fps=24,scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1", "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart", video], { timeout: 120_000 });
  if (enc.status !== 0 || !fs.existsSync(video)) throw new Error("The run was recorded, but its video could not be made.");
  const poster = path.join(dir, "run-poster.jpg");
  const p = spawnSync(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-y", "-i", video, "-frames:v", "1", "-vf", "scale='min(1440,iw)':-2", "-q:v", "3", poster], { timeout: 30_000 });
  return { video, poster: p.status === 0 && fs.existsSync(poster) ? poster : null, title, seconds: Math.round(seconds * 10) / 10 };
};

/** The run's caption: the agent's, else where it ran, always saying it is a recording of the run. */
export function runCaption(caption: string | undefined, made: MadeRun, run: CheckedRun): string {
  const c = caption?.trim();
  if (c) return /^(the |recorded )?run\b/i.test(c) ? c : `Recorded run: ${c}`;
  let host = run.url;
  try { host = new URL(run.url).host; } catch { /* as given */ }
  return `Recorded run: ${made.title || host}, on ${run.width < 600 ? "a phone" : "a laptop"}`;
}
