/**
 * The gate: what Retake checks before anything an agent hands over reaches the person in Screening.
 *
 *   1. Pictures without recording. A piece of media can be an address, `{ url, width?, height?, caption? }`:
 *      Retake opens it headlessly and keeps a still of it. Only an address on this computer, or one the person
 *      said is a Watch test space (src/watch/spaces.ts), the same rule as Vandal. An HTML page an agent made is
 *      shown as a still too (with "Open it live"), and a video by its first frame until it is played.
 *   2. A first-time look. Each item's pictures go to a fresh model with no context and one fixed question: what is
 *      this screen, and what would a first-time person do here. Two short lines, kept on the item. It runs after the
 *      item is added, never slowing the agent down; when the reading contradicts the item's own `what`, the item is
 *      marked "Unclear to a first-time look" and `approvals` tells the agent. The model is the person's own signed-in
 *      `claude` CLI (src/ext/judge.ts), never a key; RETAKE_MODEL=none skips it and the item says so.
 *   3. It doesn't look off. Each still Retake takes is checked in the page as it is taken (layout.ts): a column
 *      off the header's edges, something poking out, squeezed text, a dead gap, a mark off its mark. Anything found
 *      is kept on the item as "Looks off: …" and the item is held back from the person until it is laid out again.
 *   4. It doesn't change what you kept. A still from an address is put against the one the person last kept for the
 *      same address and width, with Watch's own comparison (src/watch/compare.ts); when it differs, the item carries
 *      the kept picture beside the new one.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import type { Browser } from "playwright";
import { addItem, checkWords, getItem, keptStill, markOf, mediaKind, patchItem, type FirstLook, type GivenItem, type GivenMedia, type GivenMark, type Item, type Mark, type NewMedia } from "./store.js";
import { decodePng, pictureDiff } from "../watch/compare.js";
import { LAYOUT_FAULTS, MARK_FAULTS } from "./layout.js";
import { hostName, isLocalHost, isTestSpace, originOf } from "../watch/spaces.js";
import type { CheckedRun, Runner } from "./run.js";

/** The width a still is taken at on a phone. */
export const PHONE = 390;
export const LAPTOP = 1440;

/** What an agent hands over: each piece of media a path on this disk, or an address for Retake to take a still of. */
export type AgentMedia = GivenMedia;
export type AgentItem = GivenItem;

/** Takes a still of an address into `out` (a PNG); says the page's title, and what looks off in its layout. Injected in tests. */
export type Shooter = (o: { url: string; width: number; height: number; out: string; scheme?: "light" | "dark" }) => Promise<{ title: string; faults?: string[] }>;
/** Asks the model one question about some pictures; its raw answer. Injected in tests. */
export type Reader = (prompt: string, images: string[]) => Promise<string>;

import { refuseAddress } from "./address.js";
export { refuseAddress };

/** The address as Retake opens it: with its scheme, as Watch reads one. */
const fullUrl = (url: string) => { const t = url.trim(); return /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `${isLocalHost(t.replace(/[/?#:].*$/, "")) ? "http" : "https"}://${t}`; };

/** A browser opened once for all of an item's stills, and closed after. */
function browserShooter(): { shoot: Shooter; close: () => Promise<void> } {
  let browser: Promise<Browser> | null = null;
  const open = () => (browser ??= import("../browser-home.js").then((m) => m.launchChromium({ headless: true })));
  const take = async (url: string, width: number, height: number, out: string, scheme?: "light" | "dark") => {
    const b = await open();
    const ctx = await b.newContext({ viewport: { width, height }, deviceScaleFactor: width < 600 ? 2 : 1, reducedMotion: "reduce", ...(scheme ? { colorScheme: scheme } : {}) });
    try {
      const p = await ctx.newPage();
      await p.goto(url, { waitUntil: "load", timeout: 30_000 });
      await p.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
      await p.evaluate("document.fonts && document.fonts.ready").catch(() => {});
      await p.screenshot({ path: out, animations: "disabled", caret: "hide" });
      // what looks off, read in the page as it was pictured
      const faults = [
        ...((await p.evaluate(`(${LAYOUT_FAULTS})("auto")`).catch(() => [])) as string[]),
        ...((await p.evaluate(`(${MARK_FAULTS})()`).catch(() => [])) as string[]),
      ];
      return { title: (await p.title().catch(() => "")).trim(), faults: [...new Set(faults)] };
    } finally { await ctx.close(); }
  };
  return {
    shoot: ({ url, width, height, out, scheme }) => take(url, width, height, out, scheme),
    close: async () => { const open = browser; browser = null; if (open) await (await open).close().catch(() => {}); },
  };
}

/** A video's first frame with something on it, for the page to show until it is played: a replay that opens on a
    blank page (the browser before the app has drawn) would stand in as a white box. Frames a moment apart are tried
    in order and the first that holds about as much as the fullest of them is kept. Null when none can be made. */
export function posterOf(video: string, out: string): string | null {
  try {
    const { ffmpegBin } = require_media();
    const at = (t: number, file: string) => spawnSync(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-y", "-ss", String(t), "-i", video, "-frames:v", "1", "-vf", "scale='min(1440,iw)':-2", "-q:v", "4", file], { timeout: 30_000 }).status === 0 && fs.existsSync(file) && fs.statSync(file).size > 0;
    const tries = [0.3, 1, 2, 3, 4.5, 6].map((t, i) => ({ t, file: `${out}.${i}.jpg` })).filter((x) => at(x.t, x.file));
    if (!tries.length) return null;
    const sizes = tries.map((x) => fs.statSync(x.file).size), most = Math.max(...sizes);
    const pick = tries[sizes.findIndex((n) => n >= most * 0.6)];
    fs.renameSync(pick.file, out);
    for (const x of tries) fs.rmSync(x.file, { force: true });
    return out;
  } catch { return null; }
}
let mediaBin: typeof import("../media-bin.js") | null = null;
const require_media = () => { if (!mediaBin) throw new Error("no ffmpeg"); return mediaBin; };
async function loadMedia() { try { mediaBin ??= await import("../media-bin.js"); } catch { /* no ffmpeg: no poster */ } }

const slugUrl = (url: string) => {
  try { const u = new URL(url); return (u.pathname.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "home").slice(0, 40); } catch { return "page"; }
};

/** A mark as parts of its picture: given in the picture's (or the page's) own pixels, or already as parts of it.
    One that is neither is refused, in a sentence. */
function toMark(g: GivenMark, width: number, height: number): Mark {
  const v = [g.x, g.y, g.w, g.h].map(Number);
  if (v.some((n) => !Number.isFinite(n) || n < 0)) throw new Error("A mark is a box: x, y, w and h, in the picture's own pixels (or as parts of it, from 0 to 1).");
  const parts = v.every((n) => n <= 1);
  if (!parts && !(width > 0 && height > 0)) throw new Error("Give that mark as parts of the picture (x, y, w and h from 0 to 1): its size is not known.");
  const m = markOf(parts ? { x: v[0], y: v[1], w: v[2], h: v[3], kind: g.kind } : { x: v[0] / width, y: v[1] / height, w: v[2] / width, h: v[3] / height, kind: g.kind });
  if (!m) throw new Error("That mark is outside its picture.");
  return m;
}

/** Is the first-time look to be asked for at all? RETAKE_MODEL=none says no; an injected reader always says yes. */
const looking = (read?: Reader) => !!read || process.env.RETAKE_MODEL !== "none";

/**
 * Lay out one item, through the gate: its stills taken, a still of any page and a first frame of any video made,
 * and each still from an address put against the one the person kept. The first-time look is left `pending`:
 * start it with `firstLook` (it never holds the agent up). Returns the item and what to tell the agent.
 */
export async function layOut(root: string, input: AgentItem, o: { now?: Date; shoot?: Shooter; read?: Reader; run?: Runner } = {}): Promise<{ item: Item; notes: string[] }> {
  checkWords(input);
  const given = input.media ?? [];
  if (!given.length) throw new Error("Add at least one picture: an address for Retake to take a still of ({ url, width }), a screenshot, or a video where the change moves. A wording change is shown as a still of where the new words read.");
  if (given.length > 8) throw new Error("At most 8 media files per item. Split it into more items, one per decision.");
  // A recorded run is checked first, before anything is opened: its refusals are instant.
  const { checkRun, recordRun, runCaption } = await import("./run.js");
  const runs = new Map<number, CheckedRun>();
  for (const [i, m] of given.entries()) {
    if (!m.run) continue;
    if (m.url || m.path) throw new Error("Give each piece of media one of a url, a path or a run, not two.");
    runs.set(i, checkRun(root, m.run));
  }
  if (runs.size > 1) throw new Error("One run per item: it shows the one flow the item changes. Lay out another flow as its own item.");
  for (const m of given) {
    if (m.run) continue;
    if (m.url && m.path) throw new Error("Give each piece of media a path or a url, not both.");
    if (!m.url && !m.path) throw new Error("Each piece of media needs a path on this disk, a url to take a still of, or a run to record.");
    if (m.url) { const no = refuseAddress(root, fullUrl(m.url)); if (no) throw new Error(no); }
    if (m.path && !fs.existsSync(path.resolve(m.path))) throw new Error(`No file at ${m.path}. Give the path of a video, a picture or an HTML page that exists, or a url to take a still of.`);
    if (m.width !== undefined && (!Number.isFinite(m.width) || m.width < 320 || m.width > 2560)) throw new Error("`width` is the screen width to take the still at, 320 to 2560 (390 for a phone, 1440 for a laptop).");
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "retake-gate-"));
  const b = browserShooter();
  const shoot = o.shoot ?? b.shoot;
  await loadMedia();
  try {
    const media: NewMedia[] = [];
    const recorded: NewMedia[] = [];
    const ran: string[] = [];
    const off: string[] = [];
    for (const [i, m] of given.entries()) {
      if (runs.has(i)) continue;
      if (m.url) {
        const url = fullUrl(m.url), width = Math.round(m.width ?? LAPTOP), height = Math.round(m.height ?? (width < 600 ? 844 : 900));
        const scheme = m.scheme === "dark" || m.scheme === "light" ? m.scheme : undefined;
        const out = path.join(tmp, `${slugUrl(url)}-${width}${scheme === "dark" ? "-dark" : ""}${i ? `-${i}` : ""}.png`);
        let title = "", faults: string[] = [];
        try { const r = await shoot({ url, width, height, out, ...(scheme ? { scheme } : {}) }); title = r.title; faults = r.faults ?? []; }
        catch (e) { throw new Error(`Retake couldn't open ${url}: ${String((e as Error).message).split("\n")[0].slice(0, 160)}. Is the app running?`); }
        if (!fs.existsSync(out)) throw new Error(`Retake couldn't take a still of ${url}.`);
        const caption = m.caption?.trim() || `${title || hostName(url)}, on ${width < 600 ? "a phone" : "a laptop"}${scheme === "dark" ? ", dark" : ""}`;
        off.push(...faults.map((f) => `${caption}: ${f}`));
        const kept = keptStill(root, url, width, scheme);
        let differs = false;
        if (kept) {
          try { differs = pictureDiff(decodePng(fs.readFileSync(kept.path)), decodePng(fs.readFileSync(out))).changed; } catch { differs = true; }
        }
        const mark = m.mark ? toMark(m.mark, width, height) : null;
        media.push({ path: out, caption, url, width, ...(scheme ? { scheme } : {}), ...(mark ? { mark } : {}), ...(kept && differs ? { kept: { path: kept.path, approved: kept.at } } : {}) });
        continue;
      }
      const src = path.resolve(m.path!);
      const entry: NewMedia = { path: src, caption: m.caption };
      if (m.mark) {
        let size: { width: number; height: number } | null = null;
        try { if (/\.png$/i.test(src)) size = decodePng(fs.readFileSync(src)); } catch { /* not readable as a PNG */ }
        const mark = toMark(m.mark, size?.width ?? 0, size?.height ?? 0);
        if (mark) entry.mark = mark;
      }
      // A page is shown as a still of it, a video by its first frame: the page stays light and quick.
      const isDir = fs.existsSync(src) && fs.statSync(src).isDirectory();
      const kind = isDir ? "page" : mediaKind(src);
      if (kind === "page" && fs.existsSync(src)) {
        const out = path.join(tmp, `page-${i}.png`);
        try {
          const r = await shoot({ url: pathToFileURL(isDir ? path.join(src, "index.html") : src).href, width: LAPTOP, height: 900, out });
          if (fs.existsSync(out)) entry.still = out;
          off.push(...(r.faults ?? []).map((f) => `${m.caption?.trim() || "the page"}: ${f}`));
        } catch { /* shown live instead */ }
      } else if (kind === "video" && fs.existsSync(src)) {
        const p = posterOf(src, path.join(tmp, `poster-${i}.jpg`));
        if (p) entry.poster = p;
      }
      media.push(entry);
    }
    const firstLook: FirstLook = looking(o.read) ? { state: "pending" } : { state: "none", why: "first-time looks are off here (RETAKE_MODEL=none)" };
    // The run, after the stills: recorded last, so an app that is not up fails on its cheap still first, and with the
    // stills' browser closed, so two are never open at once.
    for (const [i, run] of runs) {
      await b.close();
      const dir = fs.mkdtempSync(path.join(tmp, "run-"));
      const made = await (o.run ?? recordRun)(root, run, dir);
      recorded.push({ path: made.video, caption: runCaption(given[i].caption, made, run), ...(made.poster ? { poster: made.poster } : {}) });
      ran.push(`Recorded the run of ${run.url}: ${run.steps.length} step${run.steps.length === 1 ? "" : "s"}, ${made.seconds} s${run.show ? `, ending on ${run.show} outlined` : ""}. It plays after the stills.`);
    }
    media.push(...recorded);
    const looksOff = [...new Set(off)];
    const item = addItem(root, { ...input, media, firstLook, ...(looksOff.length ? { looksOff } : {}) }, o.now);
    const notes: string[] = [...ran];
    if (looksOff.length) notes.push(`Held back: the person won't see it until it is laid out again. Looks off: ${looksOff.slice(0, 6).join("; ")}${looksOff.length > 6 ? `; and ${looksOff.length - 6} more` : ""}. Fix the page, then lay it out again with the same title.`);
    for (const c of item.changes ?? []) {
      const m = item.media.find((x) => x.file === c.file);
      notes.push(`It changes something the person kept on ${day(c.approved)}: ${m?.url ?? c.file} at ${m?.width ?? "?"} looks different now. If that is meant, say so in \`what\` or \`look\`; if not, fix it and lay it out again.`);
    }
    notes.push(firstLook.state === "pending"
      ? "A first-time look is reading it now (a model with no context, asked what the screen is and what a first-time person would do). approvals will say if it found it unclear."
      : `Not checked by a first-time look${firstLook.state === "none" && firstLook.why ? `: ${firstLook.why}` : ""}.`);
    return { item, notes };
  } finally {
    await b.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const day = (iso: string) => { const d = new Date(iso); return `${d.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]}`; };

// ---------- the first-time look ----------

/** The one question, the same every time: only the item's own sentence is put in, after the reading is asked for. */
export function firstLookPrompt(what: string): string {
  return [
    "You are seeing this app screen for the first time. Nobody has told you anything about it or the app.",
    "From the picture alone, in plain words, write two short lines:",
    "  1. what this screen is;",
    "  2. what a first-time person would do here.",
    "Only after writing those, read what the person who made it says it shows:",
    `  """${what.replace(/"""/g, "\"\"")}"""`,
    "Say whether your reading contradicts that: true only when the screen plainly does not show it, or seems to be about something else. A reading that is less detailed is not a contradiction.",
    "Answer with one line of JSON and nothing else:",
    '{"screen":"<line 1>","would_do":"<line 2>","contradicts":false}',
  ].join("\n");
}

type Reading = { screen: string; would_do: string; contradicts: boolean };
const isReading = (v: unknown): v is Reading => !!v && typeof v === "object" && typeof (v as Reading).screen === "string" && typeof (v as Reading).would_do === "string";

/** The pictures a first-time look sees: at most four, each made small (about 1000 wide) so the one call is quick. */
function picturesOf(root: string, it: Item, dir: string): string[] {
  const folder = path.join(root, "approve", it.id);
  const files = it.media.map((m) => m.still ?? m.poster ?? (mediaKind(m.file) === "image" ? m.file : null)).filter((f): f is string => !!f).slice(0, 4);
  const out: string[] = [];
  for (const [i, f] of files.entries()) {
    const src = path.join(folder, f);
    if (!fs.existsSync(src)) continue;
    const small = path.join(dir, `look-${i}.jpg`);
    let made = false;
    try {
      const { ffmpegBin } = require_media();
      made = spawnSync(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-y", "-i", src, "-vf", "scale='min(1000,iw)':-2", "-q:v", "5", small], { timeout: 30_000 }).status === 0 && fs.existsSync(small);
    } catch { /* no ffmpeg: the picture as it is */ }
    out.push(made ? small : src);
  }
  return out;
}

/** The person's own signed-in claude, quick and with no context of theirs; null when it is not installed. */
async function claudeReader(): Promise<Reader | null> {
  const { claudeProvider } = await import("../describe.js");
  const { askAsync } = await import("../ext/judge.js");
  const p = claudeProvider(process.env.RETAKE_FIRSTLOOK_MODEL || "haiku");
  return p ? (prompt, images) => askAsync(p, prompt, images, 90_000, { json: true, isolated: true }) : null;
}

/** Two short lines, as the page shows them: each its own sentence. */
/** The reading as it is shown: its two sentences, and when that runs long, cut where a sentence ends, else where a
    word does, with an ellipsis: never mid-word ("…and check the test resu"). */
export function readingOf(screen: string, wouldDo: string, max = 320): string {
  const all = [sentence(screen), sentence(wouldDo)].filter(Boolean).join(" ");
  if (all.length <= max) return all;
  const cut = all.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  if (end > max / 2) return cut.slice(0, end + 1);
  return cut.slice(0, cut.lastIndexOf(" ")).replace(/[\s,;:–—-]+$/, "") + "…";
}
const sentence = (s: string) => { const t = s.replace(/\s+/g, " ").trim().replace(/^\d\.\s*/, ""); return t ? t[0].toUpperCase() + t.slice(1).replace(/([^.!?])$/, "$1.") : ""; };

/**
 * The first-time look for one item: one call, its pictures made small. Writes `firstLook` into the item and returns
 * it. Never throws: when it cannot look, the item says "Not checked by a first-time look".
 */
export async function firstLook(root: string, id: string, o: { read?: Reader } = {}): Promise<FirstLook | null> {
  const it = getItem(root, id);
  if (!it) return null;
  const done = (f: FirstLook) => { patchItem(root, id, { firstLook: f }); return f; };
  if (!looking(o.read)) return done({ state: "none", why: "first-time looks are off here (RETAKE_MODEL=none)" });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "retake-look-"));
  try {
    await loadMedia();
    const images = picturesOf(root, it, dir);
    if (!images.length) return done({ state: "none", why: "it has no still to look at" });
    const read = o.read ?? (await claudeReader());
    if (!read) return done({ state: "none", why: "Claude Code is not installed on this Mac" });
    const { readJson } = await import("../ext/judge.js");
    const r = readJson(await read(firstLookPrompt(it.what), images), isReading);
    if (!r) return done({ state: "none", why: "the model gave no reading" });
    const reading = readingOf(r.screen, r.would_do);
    return done({ state: "read", reading, unclear: r.contradicts === true });
  } catch (e) {
    return done({ state: "none", why: String((e as Error).message).split("\n")[0].slice(0, 140) });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
