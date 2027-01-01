/**
 * Vandal: let Retake loose on an app, and keep only what broke.
 *
 * `retake demo destroy` already knows nine ways people break apps just off the happy path, but it needs
 * a demo manifest, and almost nobody has one. Vandal takes the same list to where people's apps
 * already live: a Watch project, whose journeys are scripts with steps. For each journey it walks
 * the happy path once (that walk is how it learns the steps: which press commits something, which
 * fields take text), then tries every abuse those steps allow, live in the window.
 *
 * On a journey it can do six of the nine:
 *
 *   double-submit   the press that commits, twice, fast
 *   reload-midway   a reload while that press is still working
 *   back-button     Back, once the thing is done
 *   long-input      540 characters in every text field it types into
 *   awkward-input   quotes, tags, emoji and right-to-left script in the same fields
 *   impatient       every press made without waiting for it to be ready
 *
 * The other three are demo-only (ONLY_ON_DEMOS): a journey has no stubbed provider to take down or
 * empty, and no seed to start it from nothing.
 *
 * What it keeps (keepWhatBroke): each "broke" keeps its screenshot at 2× and its live screenshot,
 * the 2–3 seconds of the run's own screencast frames before that moment (with a short clip of them
 * for copying). "Worth a look" keeps one screenshot. "Held" is a line with no pictures. Everything
 * else it made — the sessions, their frames, its scratch folder — is deleted when it finishes.
 *
 * The refusals Destroy has, kept: only an app on this computer or one the person marked as a test
 * space, never a journey that says it e-mails real people (onlyWhenAsked), and never while another
 * run is using the test space. A journey that does not say which app it is about is refused too.
 *
 * Words a person reads here are in the voice Gleb picked on 30 Dec 2026: few words, total confidence, one
 * wink. The joke is on the app, the bug or the agent, never on the person; every funny line is true (it
 * names what is really being tried); nothing a client sees carries the cheek, since the receipt is the
 * builder's. No exclamation marks.
 */
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { pathToFileURL } from "node:url";
import type { Browser, Frame, Page } from "playwright";
import { launchChromium } from "../browser-home.js";
import { encodeFrames, NO_CURSOR, startWatch, type Watch, type WatchInternal } from "../watch.js";
import { addToolMade, DESKTOP, signInOn, type JourneyKit, type JourneyModule } from "../watch/journeys.js";
import { listJourneys } from "../watch/journey-store.js";
import { listProjects, type Project } from "../watch/projects.js";
import { journeyOrigin, readProgress, takeRunLock } from "../watch/deploys.js";
import { hostName, isLocalHost, isTestSpace, journeyMeta, originOf } from "../watch/spaces.js";
import { appendFlag, readJson, readSteps, writeFixRequest, writeJson, writeMeta, writeReport, writeSteps, writeFlagsIn, type StepRecord } from "../watch/session.js";
import { LONG, WEIRD } from "./destroy.js";
import { decodePng, type Picture } from "../watch/compare.js";
import { SHARE_DESIGNS, SHARE_NAMES, SHARE_SIZES, shareDesign, type ShareData, type ShareDesign, type ShareShape } from "./vandal-share.js";
export { SHARE_DESIGNS, SHARE_NAMES, SHARE_SIZES };

// ---------- which abuses a journey can take ----------

export const ON_JOURNEYS = ["double-submit", "reload-midway", "back-button", "long-input", "awkward-input", "impatient"] as const;
export type JourneyShape = typeof ON_JOURNEYS[number];

/** The three that need what only a demo has, each in one line. */
export const ONLY_ON_DEMOS: Record<string, string> = {
  "provider-down": "needs a demo's `stub:`: a journey names no dependency to take down",
  "provider-empty": "needs a demo's `stub:`: a journey names nothing to empty out",
  "empty-state": "needs a demo's `seed:`: a journey runs against the test space as it is",
};

/** One thing the journey did, outside its sign-in, as the happy path did it. */
export type Act = { kind: "click" | "fill"; selector: string; label: string;
  /** For a fill: the field takes free text (a text box or a text area), so it can be given 540 characters. */
  text?: boolean; value?: string;
  /** For a press: the address it was made on. */
  url?: string };
/** The happy path's steps: what it pressed and typed, and after which of those it checked something (and where). */
export type Trace = { acts: Act[]; results: { ok: boolean; after: number; url?: string }[] };

const pathOf = (u: string | undefined) => { try { const x = new URL(u ?? ""); return x.origin + x.pathname + x.search; } catch { return u ?? ""; } };
/** Did the journey end where the normal way ends? An address made from what was typed ("/books/night-ferry"
    for a book called Night Ferry) is the same place with other words in it, so that part of it is not compared:
    a different title makes a different address, and that alone is not a page that wouldn't go on. */
export function samePlace(end: string, happyEnd: string, typed: string[]): boolean {
  if (pathOf(end) === pathOf(happyEnd)) return true;
  let a: URL, b: URL;
  try { a = new URL(end); b = new URL(happyEnd); } catch { return false; }
  if (a.origin !== b.origin) return false;
  const slugs = typed.map((v) => v.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")).filter((v) => v.length >= 3);
  const sa = a.pathname.split("/"), sb = b.pathname.split("/");
  return slugs.length > 0 && sa.length === sb.length && sb.every((seg, i) => seg === sa[i] || slugs.some((v) => seg.includes(v)));
}

/** Did the press that commits move to another page? Only then is there a finished flow for Back to go back into. */
export function commitMoves(t: Trace, commit: number | null): boolean {
  if (commit === null) return false;
  const after = t.results.find((r) => r.after > commit);
  return !!after?.url && !!t.acts[commit].url && pathOf(after.url) !== pathOf(t.acts[commit].url);
}

/** Words that, on a button, mean pressing it commits something. */
const WRITE_WORDS = /\b(create|add|new|save|submit|send|invite|publish|post|place|order|book|confirm|approve|upload|pay|buy|reserve|apply|register|sign up|join|update)\b/i;

/** The press that commits: the last press the journey checked the outcome of, preferring one whose words
    say it commits ("Place order"). A journey that only reads and never says so commits nothing. */
export function commitOf(t: Trace, changesData: boolean): number | null {
  const checked = t.acts.map((a, i) => ({ a, i })).filter(({ a, i }) => a.kind === "click" && t.results.some((r) => r.after > i));
  const writes = checked.filter(({ a }) => WRITE_WORDS.test(`${a.label} ${a.selector}`));
  const pick = writes.at(-1) ?? (changesData ? checked.at(-1) : undefined);
  return pick ? pick.i : null;
}

/** The free-text fields the journey typed into, each once, with the value it typed. */
export function typedOf(t: Trace): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  for (const a of t.acts) if (a.kind === "fill" && a.text && a.value && !out.some((o) => o.value === a.value)) out.push({ label: a.label, value: a.value });
  return out;
}

export type Try = { shape: JourneyShape; words: string; commit: number | null; swap: [string, string][] };

/** Each of the nine abuses, said as it is being done. `button` and `fields` are the journey's own words. The
    last three only a demo can do (`retake demo destroy`); they are here so all nine speak the same way. */
export const LINES: Record<JourneyShape | "provider-down" | "provider-empty" | "empty-state", (o: { button: string; fields: string }) => string> = {
  "double-submit": (o) => `Double-clicking ${o.button} like an impatient intern`,
  "reload-midway": (o) => `Reloading while ${o.button} is still thinking`,
  "back-button": (o) => `Hitting Back after ${o.button}, as if it never happened`,
  "long-input": (o) => `Typing a 540-character name into ${o.fields}`,
  "awkward-input": (o) => `Feeding ${o.fields} quotes, <tags>, emoji and right-to-left text`,
  "impatient": () => "Pressing everything before the page says it’s ready",
  "provider-down": () => "Unplugging everything the app leans on",
  "provider-empty": () => "Making everything the app leans on answer with nothing",
  "empty-state": () => "Opening the app before anyone has put anything in it",
};
/** The walk before the abuse: the happy path, once, to learn its steps. */
export const walkLine = (title: string) => `Walking ${quote(title)} the polite way first`;

const quote = (s: string) => `“${s.replace(/\s+/g, " ").trim().slice(0, 32)}”`;
const fieldsWords = (f: { label: string }[]) => f.length === 1 ? quote(f[0].label || "the field") : `${quote(f[0].label || "a field")} and ${f.length - 1} more`;

/**
 * What can be tried on this journey, from its own steps, and why the rest cannot. Every line says what is
 * really being done.
 */
export function deriveAbuses(t: Trace, meta: { changesData: boolean }): { tries: Try[]; skipped: { shape: string; why: string }[] } {
  const commit = commitOf(t, meta.changesData);
  const label = commit !== null ? quote(t.acts[commit].label || "the button") : "";
  const typed = typedOf(t);
  const clicks = t.acts.filter((a) => a.kind === "click").length;
  const tries: Try[] = [];
  const skipped: { shape: string; why: string }[] = [];
  const nothing = "it presses nothing that commits";
  const said = { button: label, fields: typed.length ? fieldsWords(typed) : "" };
  const add = (shape: JourneyShape, ok: boolean, why: string, swap: [string, string][] = []) => {
    if (ok) tries.push({ shape, words: LINES[shape](said), commit, swap }); else skipped.push({ shape, why });
  };
  add("double-submit", commit !== null, nothing);
  add("reload-midway", commit !== null, nothing);
  add("back-button", commitMoves(t, commit), commit === null ? "nothing gets done that Back could undo" : "the press that commits stays on its page, so Back would only leave the app");
  add("long-input", typed.length > 0, "it types into no text field", typed.map((f) => [f.value, LONG]));
  add("awkward-input", typed.length > 0, "it types into no text field", typed.map((f) => [f.value, WEIRD]));
  add("impatient", clicks > 0 && (commit !== null || typed.length > 0), "it presses nothing");
  for (const [shape, why] of Object.entries(ONLY_ON_DEMOS)) skipped.push({ shape, why });
  return { tries, skipped };
}

// ---------- what an attempt means ----------

export type Verdict = "broke" | "look" | "held";
/** Which moment shows it: the error, the screen after the press, the first failed check, after Back, the end. */
/** "before" is the screen just before the try acts (its first changed press or typing), for the receipt's Before. */
export type Moment = "threw" | "after" | "fail" | "back" | "end" | "before";

/** What happened in one attempt, measured. */
export type Outcome = {
  /** A check of the journey's own failed, or the journey stopped. */
  failed: boolean; failNote: string;
  /** The app threw an error while being abused. */
  threw: string | null;
  /** How many of what the journey makes (`export const makes`, else what it typed) this one go made, when it could be counted. */
  made: number | null;
  /** What was counted when the journey declares no `makes`: the text it typed. */
  madeOf?: string;
  /** double-submit: the second press. */
  second?: "gone" | "disabled" | "landed";
  /** back-button: a page with nothing on it, or the browser's own "Confirm form resubmission". */
  blank?: boolean; resubmit?: boolean;
  /** long-input: the page scrolls sideways, or the text spills out of its box; shown: it is on the page at all;
      cut: it came back shorter than it went in. */
  sideways?: boolean; spills?: number; shown?: number; cut?: boolean;
  /** The page would not go on: the journey stopped somewhere other than where the normal way ends. */
  stuck?: boolean;
  /** awkward-input: the tag it typed ran as a tag; intact: the text reads back exactly as typed. */
  ranTag?: boolean; intact?: boolean;
};

export type Reading = { verdict: Verdict; note: string; moment: Moment };

const cut = (s: string, n = 140) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };

/**
 * The verdict, for one shape. Three answers, never two, as in Destroy: "look" is the honest middle when
 * only a person can say. Anything the app throws is broke, however it was being abused, and one go
 * making more than the happy path made is broke whatever the shape.
 */
export function readAttempt(shape: JourneyShape, o: Outcome, expected: number | null, made = "it"): Reading {
  if (o.threw) return { verdict: "broke", note: `The app threw: ${cut(o.threw)}`, moment: "threw" };
  if (o.made !== null && expected !== null && expected >= 1 && o.made > expected)
    return { verdict: "broke", note: `One go made ${o.made} ${made}${expected > 1 ? `, where the normal way makes ${expected}` : ""}.`, moment: "after" };
  // "After the reload, step 1 broke. It promised “…” and showed this: …"
  const failed = (lead: string): Reading => ({ verdict: "broke", note: o.failNote ? `${lead}, ${cut(o.failNote, 220)}` : `${lead}, it broke.`, moment: "fail" });
  const counted = o.made !== null && expected !== null && expected >= 1 && o.made === expected;
  switch (shape) {
    case "double-submit":
      if (o.second === "gone") return { verdict: "held", note: "The button left after the first press.", moment: "after" };
      if (o.second === "disabled") return { verdict: "held", note: "The button locked after the first press.", moment: "after" };
      if (o.failed) return failed("After the second press");
      return counted ? { verdict: "held", note: "Pressed twice. It made one.", moment: "after" }
        : { verdict: "look", note: "The second press landed: check it made only one.", moment: "after" };
    case "reload-midway":
      return o.failed ? failed("After the reload") : { verdict: "held", note: "Reloaded mid-save. It came back whole.", moment: "end" };
    case "back-button":
      if (o.blank) return { verdict: "broke", note: "Back showed a blank page.", moment: "back" };
      if (o.resubmit) return { verdict: "look", note: "Back hit “Confirm form resubmission”: the form posted without a redirect.", moment: "back" };
      return o.failed ? failed("After Back") : { verdict: "held", note: "Back went back. Nothing broke.", moment: "back" };
    // The journey's own check looks for the value it typed, so with another value typed it fails by design:
    // that alone is never a break. Broke is what the app really did: the value cut, the page sideways or
    // overflowing, a tag run as a tag, or a page that would not go on.
    case "long-input":
      if (o.cut) return { verdict: "broke", note: "540 characters went in, fewer came back.", moment: "end" };
      if (o.sideways) return { verdict: "broke", note: "540 characters pushed the page sideways.", moment: "end" };
      if (o.spills) return { verdict: "broke", note: "540 characters spill out of their box.", moment: "end" };
      if (o.stuck) return { verdict: "broke", note: "With 540 characters, the page wouldn't go on.", moment: "fail" };
      if (o.shown) return { verdict: "held", note: "540 characters, and it kept them in their box.", moment: "end" };
      return { verdict: "look", note: o.failed ? "It took all 540 characters: check the name was kept." : "It took all 540 characters, then didn't show them.", moment: "end" };
    case "awkward-input":
      if (o.ranTag) return { verdict: "broke", note: "It ran the tag it was given: <b>tags</b> came out bold.", moment: "end" };
      if (o.stuck) return { verdict: "broke", note: "With quotes, tags and emoji, the page wouldn't go on.", moment: "fail" };
      if (o.intact) return { verdict: "held", note: "Quotes, tags and emoji came back as typed.", moment: "end" };
      return { verdict: "look", note: o.failed ? "It took the odd text: check none of it came out mangled." : "The odd text doesn't read back the same.", moment: "end" };
    case "impatient":
      if (o.failed) return { verdict: "held", note: "It wouldn’t be rushed.", moment: "fail" };
      return counted ? { verdict: "held", note: "No waiting, still one.", moment: "end" }
        : { verdict: "look", note: "Every press went through before the page was ready: check nothing went early.", moment: "end" };
  }
}

// ---------- the refusals ----------

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])([:/]|$)/i;

/** The app a journey tests: the address it declares, else the one its code will use (an environment setting it
    reads, or the address beside it), as a Watch run finds it. A test that takes its address from the environment
    still says which app it tests. */
const appOf = (root: string, j: { name: string; file: string }, declared?: string | null): string | null =>
  (declared ? originOf(declared) : null) ?? journeyOrigin(root, j);

/** Why Vandal will not touch this journey, in one sentence, or null. Nothing here can be overridden: a
    person who wants a remote app broken says it is a test space, the one question Watch already asks. */
export function refuseJourney(root: string, j: { name: string; file: string }): string | null {
  let src = "";
  try { src = fs.readFileSync(j.file, "utf8"); } catch { return "its file is gone"; }
  const m = journeyMeta(src);
  if (m.onlyWhenAsked) return "it e-mails real people, so it runs only when you ask for it by name";
  const origin = appOf(root, j, m.url);
  if (!origin) return "it doesn't say which app it tests";
  let host = "";
  try { host = new URL(origin).hostname; } catch { /* checked below */ }
  if (!(LOCAL.test(origin) || isLocalHost(host)) && !isTestSpace(root, origin)) return `${hostName(origin)} is not on this computer and not marked as a test space`;
  return null;
}

/**
 * Can Vandal bend anything in this project? A test it may touch that changes data or types into a field:
 * read from the files, without running anything, so the project screen offers Vandal only where it can try.
 */
export function canBend(root: string, project: string): boolean {
  const pr = listProjects(root).find((p) => p.id === project);
  if (!pr) return false;
  const files = new Map(listJourneys(root).map((j) => [j.name, j.file]));
  return pr.journeys.some((name) => {
    const file = files.get(name);
    if (!file || refuseJourney(root, { name, file })) return false;
    let src = "";
    try { src = fs.readFileSync(file, "utf8"); } catch { return false; }
    return journeyMeta(src).changesData || /\.(fill|type|pressSequentially)\s*\(/.test(src);
  });
}

/** Another run using the test space right now, in a sentence, or null. */
export function busy(root: string): string | null {
  if (readProgress(root)) return "A Watch run is going in this workspace. Let it finish first.";
  return null;
}

// ---------- the live screenshot ----------

export type Frame0 = { file: string; t: number };
/** The 2–3 seconds before a moment, from the run's own screencast frames: every frame in that time, plus
    the one on screen when it began (the screencast only sends a frame when the screen changes, so that
    one is what was showing). Times are given from the start of the window. At most `max` frames, thinned
    evenly, never losing the last. */
export function liveWindow(frames: Frame0[], at: number, o: { before?: number; max?: number } = {}): { frames: Frame0[]; ms: number } {
  const before = o.before ?? 2600, max = o.max ?? 60;
  const sorted = [...frames].filter((f) => f.t <= at).sort((a, b) => a.t - b.t);
  if (!sorted.length) return { frames: [], ms: 0 };
  const from = at - before;
  let firstIn = sorted.findIndex((f) => f.t >= from);
  if (firstIn < 0) firstIn = sorted.length - 1;
  // The frame showing when the window opened.
  const start = firstIn > 0 && sorted[firstIn].t > from ? firstIn - 1 : firstIn;
  let pick = sorted.slice(start);
  if (pick.length > max) {
    const step = (pick.length - 1) / (max - 1);
    pick = Array.from({ length: max }, (_, i) => pick[Math.round(i * step)]);
  }
  const t0 = Math.max(from, pick[0].t);
  return { frames: pick.map((f, i) => ({ file: f.file, t: i === 0 ? 0 : Math.max(0, f.t - t0) })), ms: Math.max(1, at - t0) };
}

// ---------- the run's state, as the window reads it ----------

export type Kept = { still?: string; width?: number; height?: number; live?: { clip: string | null; frames: Frame0[]; ms: number };
  /** What was pressed last before the moment, as shares of the screenshot: the brackets snap around it. */
  press?: Box;
  /** A duplicate: the rows this one go made, as shares of the screenshot, outlined so the picture agrees with the line. */
  made?: Box[];
  /** Where it broke: what the failing check was looking at, as shares of the screenshot, outlined in red. */
  where?: Box;
  /** Whose box `press` is: the control this try used, or (that control gone by the moment) the last press before it. */
  pressFrom?: "control" | "last";
  /** The screen just before the try acted, at 2×, and where its control was on it: the receipt's Before. */
  beforeStill?: string;
  beforePress?: Box;
  /** The live view's framing for the journey: the finished picture is shown framed the same way. */
  frame?: Box };
/** A broken line tried again after a fix: held means fixed. */
export type Retry = { at: string; verdict: Verdict; note: string };
export type Attempt = { n: number; journey: string; title: string; shape: JourneyShape; words: string; verdict: Verdict; note: string; at: string } & Kept & {
  /** The request it went to the agent in, once sent. */
  sent?: { session: string; request: string };
  /** Tried again after a fix (Retry what broke). */
  retry?: Retry;
  /** Which moment shows it (an error, the screen after the press, a failed check…): the worst break is chosen by it. */
  moment?: Moment };
export type VandalState = {
  project: string; name: string; run: string; startedAt: string; endedAt: string | null;
  /** The app's address as a person reads it ("localhost:3000"), for the receipt. */
  host?: string;
  phase: "running" | "done" | "stopped" | "refused" | "failed";
  /** What it is trying now, and the live session showing it. */
  now: { journey: string; title: string; shape: JourneyShape | null; words: string; session: string | null; since?: string;
    /** The live picture's framing for this journey, the same for all its tries. */
    frame?: Box | null } | null;
  /** What is still to come on the journey being tried, in the order it will be tried. */
  next: string[];
  attempts: Attempt[];
  tally: { held: number; broke: number; look: number };
  /** Journeys it left alone, and why. */
  skipped: { journey: string; title: string; why: string; origin?: string }[];
  /** For each journey tried: which abuses its steps did not allow, and why. */
  notTried: { journey: string; shape: string; why: string }[];
  refused?: string; problem?: string;
  /** Trying again only what broke. */
  retrying?: boolean;
  /** Vandal's test rows stay in the test copy: a journey it bent makes data and has no tidy-up of its own. */
  leftRows?: boolean;
  /** It ran and found nothing to try: every test only looks, or could not be bent. Said plainly, with no total. */
  nothing?: boolean;
  /** The receipt, written when it finishes: as text, and as a picture when it could be drawn. */
  receipt?: { text: string; image: string | null; share?: Partial<Record<ShareDesign, { landscape: string; portrait: string }>> };
};

export const vandalRoot = (outRoot: string, project: string) => path.join(outRoot, "vandal", project);
/** Vandal's scratch: the sessions while they run. Deleted when it finishes. */
export const scratchRoot = (outRoot: string, project: string) => path.join(outRoot, ".vandal", project);
export const stateFile = (outRoot: string, project: string) => path.join(vandalRoot(outRoot, project), "state.json");
export const readState = (outRoot: string, project: string) => readJson<VandalState | null>(stateFile(outRoot, project), null);

export function tallyOf(a: Pick<Attempt, "verdict">[]) {
  return { held: a.filter((x) => x.verdict === "held").length, broke: a.filter((x) => x.verdict === "broke").length, look: a.filter((x) => x.verdict === "look").length };
}
/** "3 held · 1 broke": what came back so far, broke first once anything did. */
export function tallyLine(t: { held: number; broke: number; look: number }): string {
  const parts = [t.broke ? `${t.broke} broke` : "", t.look ? `${t.look} worth a look` : "", `${t.held} held`].filter(Boolean);
  return parts.join(" · ");
}

// ---------- keeping only what broke ----------

/**
 * Keep what this attempt earned and delete the rest of its session. Broke: the moment's screenshot at 2×,
 * and the frames of the 2–3 seconds before it (and a short clip of them, for copying). Worth a look: the
 * screenshot. Held: nothing. The session folder goes either way.
 */
export async function keepWhatBroke(o: {
  verdict: Verdict; sessionDir: string; dest: string; rel: string;
  still: { file: string; t: number } | null; frames: Frame0[];
  /** The screen just before the try acted. */
  before?: { file: string } | null;
  encode?: (dir: string, frames: Frame0[], endMs: number, out: string) => Promise<void>;
}): Promise<Kept> {
  const kept: Kept = {};
  try {
    if (o.verdict === "held" || !o.still || !fs.existsSync(o.still.file)) return kept;
    fs.mkdirSync(o.dest, { recursive: true });
    fs.copyFileSync(o.still.file, path.join(o.dest, "still@2x.png"));
    kept.still = `${o.rel}/still@2x.png`;
    const png = fs.readFileSync(path.join(o.dest, "still@2x.png"));
    if (png.length > 24) { kept.width = png.readUInt32BE(16); kept.height = png.readUInt32BE(20); }
    if (o.before && fs.existsSync(o.before.file)) {
      fs.copyFileSync(o.before.file, path.join(o.dest, "before@2x.png"));
      kept.beforeStill = `${o.rel}/before@2x.png`;
    }
    if (o.verdict !== "broke") return kept;
    const w = liveWindow(o.frames, o.still.t);
    if (!w.frames.length) return kept;
    const live = path.join(o.dest, "live");
    fs.mkdirSync(live, { recursive: true });
    const frames: Frame0[] = [];
    w.frames.forEach((f, i) => {
      const name = `${String(i + 1).padStart(3, "0")}.jpg`;
      try { fs.copyFileSync(path.join(o.sessionDir, f.file), path.join(live, name)); frames.push({ file: `${o.rel}/live/${name}`, t: f.t }); } catch { /* a frame that never landed */ }
    });
    if (!frames.length) return kept;
    let clip: string | null = null;
    try {
      await (o.encode ?? encodeFrames)(live, frames.map((f) => ({ file: path.basename(f.file), t: f.t })), w.ms, path.join(o.dest, "live.mp4"));
      clip = `${o.rel}/live.mp4`;
    } catch { /* the frames still play in the window; only Copy as clip needs the file */ }
    try { fs.rmSync(path.join(live, "list.ffconcat"), { force: true }); } catch { /* fine */ }
    kept.live = { clip, frames, ms: w.ms };
    return kept;
  } finally {
    fs.rmSync(o.sessionDir, { recursive: true, force: true });
  }
}

/** Everything Vandal made that is not kept: its scratch, and every earlier run of this project. */
export function tidyAfter(outRoot: string, project: string, run: string): void {
  fs.rmSync(scratchRoot(outRoot, project), { recursive: true, force: true });
  try { fs.rmdirSync(path.dirname(scratchRoot(outRoot, project))); } catch { /* other projects' scratch */ }
  const root = vandalRoot(outRoot, project);
  let dirs: string[] = [];
  try { dirs = fs.readdirSync(root); } catch { return; }
  for (const d of dirs) if (d !== run && d !== "state.json" && !d.startsWith(".")) fs.rmSync(path.join(root, d), { recursive: true, force: true });
}

// ---------- the hooks: what the journey does, seen and bent ----------

type Hooks = {
  signingIn: boolean;
  acts: Act[];
  results: Trace["results"];
  /** Typed values and what to type instead, also swapped wherever a check looks for them. */
  swap: [string, string][];
  force: boolean;
  /** The press that commits (its index among acts) and what to do around it. */
  commit: number | null;
  beforeCommit?: (frame: Frame, selector: string) => Promise<void>;
  /** The happy path, which does not know yet which press commits: before every press. */
  beforeEach?: (i: number) => Promise<void>;
  afterCommit?: (frame: Frame, selector: string, real: (sel: string, o?: Record<string, unknown>) => Promise<unknown>) => Promise<void>;
  committed: boolean;
  /** The last thing the journey looked at (a check reads it): where a failing check points. */
  look?: string;
  /** Just before the try first does something the normal way does not (the press that commits, typing the
      swapped text, the first press made without waiting): the Before picture is taken. */
  beforeAct?: () => Promise<void>;
};
const HOOKS = new WeakMap<Page, Hooks>();
let installed = false;

/** Every occurrence of a value in a selector, as text or as a quoted string, swapped. */
export function swapIn(sel: string, swap: [string, string][]): string {
  let out = sel;
  for (const [from, to] of swap) {
    if (from.length < 3 || from === to) continue;
    out = out.split(JSON.stringify(from)).join(JSON.stringify(to));
    out = out.split(`'${from}'`).join(JSON.stringify(to));
    out = out.replace(new RegExp(`(text=|has-text\\()${from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|\\)|\\s|>)`, "g"), (_m, k: string) => `${k}${JSON.stringify(to)}`);
  }
  return out;
}

const labelFromSelector = (sel: string) => /has-text\(\s*["'](.+?)["']\s*\)/.exec(sel)?.[1] ?? /(?:^|>>\s*)text=["']?([^"'>]+)["']?/.exec(sel)?.[1] ?? /internal:(?:text|role=[a-z]+\[name)=?"(.+?)"/.exec(sel)?.[1] ?? /aria-label=["'](.+?)["']/.exec(sel)?.[1] ?? sel.replace(/^[#.]/, "").slice(0, 32);

/**
 * Every Locator and Page action is a call on the page's Frame (as src/watch/pace.ts relies on), and every
 * locator is made by Frame.locator or Locator.locator. Wrapping those, once, sees what any journey does
 * without changing a line of it. Installed after Watch's own pacing, so it wraps that too; a page with no
 * hooks is left exactly as it was.
 */
function install(page: Page): void {
  if (installed) return;
  installed = true;
  type AnyFn = (this: any, ...a: any[]) => any;   // eslint-disable-line @typescript-eslint/no-explicit-any
  const F = Object.getPrototypeOf(page.mainFrame()) as Record<string, AnyFn>;
  const L = Object.getPrototypeOf(page.locator("body")) as Record<string, AnyFn>;
  const of = (f: unknown): Hooks | undefined => { try { return HOOKS.get((f as Frame).page()); } catch { return undefined; } };
  const sub = (h: Hooks | undefined, s: unknown) => (typeof s === "string" && h && !h.signingIn && h.swap.length ? swapIn(s, h.swap) : s);

  const floc = F.locator;
  F.locator = function (this: Frame, sel: string, o?: unknown) { return floc.call(this, sub(of(this), sel), o); };
  const lloc = L.locator;
  L.locator = function (this: { page(): Page }, sel: unknown, o?: unknown) { const h = HOOKS.get(this.page()); return lloc.call(this, sub(h, sel), o); };

  for (const name of ["dblclick", "tap", "press", "check", "uncheck", "hover", "isVisible", "isHidden", "isEnabled", "textContent", "innerText", "inputValue", "getAttribute", "waitForSelector", "$", "$$", "$eval", "$$eval", "selectOption"]) {
    const real = F[name];
    if (typeof real !== "function") continue;
    const looks = !["dblclick", "tap", "press", "check", "uncheck", "hover", "selectOption"].includes(name);
    F[name] = function (this: Frame, sel: unknown, ...rest: unknown[]) {
      const h = of(this), s = sub(h, sel);
      if (looks && h && !h.signingIn && typeof s === "string") h.look = s;
      return real.call(this, s, ...rest);
    };
  }

  const click = F.click;
  F.click = async function (this: Frame, selector: string, o?: Record<string, unknown>) {
    const h = of(this);
    if (!h || h.signingIn) return click.call(this, selector, o);
    const sel = sub(h, selector) as string;
    const i = h.acts.length;
    let label = "";
    try {
      if (!h.force) await this.waitForSelector(sel, { state: "attached", timeout: 5000, strict: false } as never).catch(() => {});
      label = String(await this.$eval(sel, (el) => ((el as HTMLElement).innerText || (el as HTMLInputElement).value || el.getAttribute("aria-label") || el.getAttribute("title") || "").trim()).catch(() => "")).split("\n")[0].slice(0, 40);
    } catch { /* named from the selector */ }
    let url = "";
    try { url = this.page().url(); } catch { /* a page going away */ }
    h.acts.push({ kind: "click", selector: sel, label: label || labelFromSelector(sel), url });
    const isCommit = h.commit === i;
    if (isCommit || h.force) await h.beforeAct?.();
    await h.beforeEach?.(i);
    if (isCommit) await h.beforeCommit?.(this, sel);
    const out = await click.call(this, sel, h.force ? { ...o, force: true } : o);
    if (isCommit) {
      h.committed = true;
      await h.afterCommit?.(this, sel, (s, x) => click.call(this, s, x));
    }
    return out;
  };

  const fillLike = (real: AnyFn) => async function (this: Frame, selector: string, value: unknown, o?: unknown) {
    const h = of(this);
    if (!h || h.signingIn || typeof value !== "string") return real.call(this, selector, value, o);
    const sel = sub(h, selector) as string;
    let info: { text: boolean; label: string } = { text: false, label: "" };
    try {
      info = await this.$eval(sel, (el) => {
        const e = el as HTMLInputElement;
        const type = (e.getAttribute("type") ?? "").toLowerCase();
        const text = el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && ["", "text", "search"].includes(type)) || (el as HTMLElement).isContentEditable;
        const byFor = e.id ? document.querySelector(`label[for="${CSS.escape(e.id)}"]`) : null;
        const lab = (byFor || el.closest("label"))?.textContent || e.getAttribute("aria-label") || e.getAttribute("placeholder") || e.getAttribute("name") || "";
        return { text: !!text, label: lab.replace(/\s+/g, " ").trim().slice(0, 32) };
      });
    } catch { /* not there yet: Playwright says so */ }
    h.acts.push({ kind: "fill", selector: sel, label: info.label, text: info.text, value });
    const swapped = info.text ? h.swap.find(([from]) => from === value)?.[1] : undefined;
    if (swapped !== undefined) await h.beforeAct?.();
    return real.call(this, sel, swapped ?? value, o);
  };
  F.fill = fillLike(F.fill);
  F.type = fillLike(F.type);
}

// ---------- one attempt ----------

type AttemptResult = {
  outcome: Outcome; sessionDir: string; session: string; frames: Frame0[];
  stills: Partial<Record<Moment, Still>>;
  trace: Trace; made: number | null; storage?: Awaited<ReturnType<import("playwright").BrowserContext["storageState"]>>;
  /** Every press the session saw, with the box of what was pressed, as shares of the viewport, on the session's clock. */
  presses: { t: number; box: Box }[];
  /** The happy path's framing of the live picture. */
  frame: Box | null;
  /** Where the journey ended. */
  endUrl: string;
};
/** A box as shares of the viewport (0–1), the way Watch records what a press touched. */
export type Box = { x: number; y: number; width: number; height: number; /** corner radius, CSS pixels, when recorded */ r?: number };

/** A card's box measured on the picture itself: each edge moved to the card's own outer line where one is drawn
    within a few pixels of where the page said it was (the page can be a pixel or two off the still by the time it is
    read). An edge with no line near it stays as it was. */
export function snapBox(pic: Picture, b: Box): Box {
  const W = pic.width, H = pic.height, ch = pic.data.length / (W * H);
  const lum = (x: number, y: number) => { const i = (y * W + x) * ch; return ch >= 3 ? 0.3 * pic.data[i] + 0.59 * pic.data[i + 1] + 0.11 * pic.data[i + 2] : pic.data[i]; };
  const x0 = Math.round(b.x * W), y0 = Math.round(b.y * H), x1 = Math.round((b.x + b.width) * W), y1 = Math.round((b.y + b.height) * H);
  const reach = 8;
  // a line where most of the span (its rounded ends left out) steps in brightness from the line beside it
  const steps = (n: number, at: (k: number) => [number, number, number, number], from: number, to: number) => {
    const a = Math.round(from + (to - from) * 0.15), z = Math.round(to - (to - from) * 0.15);
    if (z - a < 8) return false;
    let hit = 0;
    for (let k = a; k < z; k++) { const [px, py, qx, qy] = at(k); if (px < 0 || py < 0 || qx < 0 || qy < 0 || px >= W || qx >= W || py >= H || qy >= H) return false; if (Math.abs(lum(px, py) - lum(qx, qy)) >= 8) hit++; }
    return hit >= 0.8 * (z - a);
  };
  let t = y0, bo = y1, l = x0, r = x1;
  for (let y = y0 - reach; y <= y0 + reach; y++) if (steps(y, (k) => [k, y, k, y - 1], x0, x1)) { t = y; break; }
  for (let y = y1 + reach; y >= y1 - reach; y--) if (steps(y, (k) => [k, y - 1, k, y], x0, x1)) { bo = y; break; }
  for (let x = x0 - reach; x <= x0 + reach; x++) if (steps(x, (k) => [x, k, x - 1, k], y0, y1)) { l = x; break; }
  for (let x = x1 + reach; x >= x1 - reach; x--) if (steps(x, (k) => [x - 1, k, x, k], y0, y1)) { r = x; break; }
  if (r - l < 4 || bo - t < 4) return b;
  return { ...b, x: l / W, y: t / H, width: (r - l) / W, height: (bo - t) / H };
}
/** A screenshot of a moment: the control the try used, and for what it makes, the rows this try added and how
    many like them were there before it. */
type Still = { file: string; t: number; press?: Box; made?: Box[]; before?: number; where?: Box };

/** On the page: the box holding everything a person reads or presses, leaving out the site's own header and
    menus, in CSS pixels of the viewport. */
export type ContentBox = { l: number; t: number; r: number; b: number; vw: number; vh: number };
const CONTENT_BOX = `(() => {
  const vw = innerWidth, vh = innerHeight; let l = vw, t = vh, r = 0, b = 0;
  const take = (rc) => { if (rc.width < 2 || rc.height < 2 || rc.bottom < 0 || rc.top > vh || rc.right < 0 || rc.left > vw) return;
    l = Math.min(l, Math.max(0, rc.left)); t = Math.min(t, Math.max(0, rc.top)); r = Math.max(r, Math.min(vw, rc.right)); b = Math.max(b, Math.min(vh, rc.bottom)); };
  const skip = (el) => !!el.closest('nav, header, [role=navigation], [role=banner]');
  const walk = document.body ? document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT) : null, range = document.createRange();
  let n;
  while (walk && (n = walk.nextNode())) { const el = n.parentElement; if (!el || !(n.nodeValue || '').trim() || skip(el)) continue; const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none') continue; range.selectNodeContents(n); take(range.getBoundingClientRect()); }
  for (const el of document.querySelectorAll('input, textarea, select, button')) { if (!skip(el)) take(el.getBoundingClientRect()); }
  return r > l && b > t ? { l, t, r, b, vw, vh } : null;
})()`;

/**
 * The live picture's framing: the smallest region of the screen holding what the person reads and presses
 * (with a margin, so no word is cut at the edge), in the pane's own shape, so the app's text is drawn large
 * enough to read. Never tighter than 45% of the screen, never past its edges. Null: the whole screen.
 */
export function frameOf(c: ContentBox | null, pad = 28): Box | null {
  if (!c || c.vw <= 0 || c.vh <= 0) return null;
  const w = Math.min(1, Math.max(0.45, (c.r - c.l + 2 * pad) / c.vw, (c.b - c.t + 2 * pad) / c.vh));
  if (w > 0.94) return null;
  const cx = (c.l + c.r) / 2 / c.vw;
  const x = Math.min(1 - w, Math.max(0, cx - w / 2));
  const y = Math.min(1 - w, Math.max(0, (c.t - pad) / c.vh));
  // Rounded outwards: the frame may grow by a hair, never cut one.
  const down = (v: number) => Math.floor(v * 10000) / 10000, up = (v: number) => Math.min(1, Math.ceil(v * 10000) / 10000);
  const wx = up(w + (x - down(x)));
  return { x: down(x), y: down(y), width: wx, height: wx };
}

/** What was pressed last before a moment, for the brackets drawn around it on the screenshot. */
export function pressBefore(presses: { t: number; box: Box }[], at: number): Box | null {
  let best: { t: number; box: Box } | null = null;
  for (const p of presses) if (p.t <= at && (!best || p.t >= best.t)) best = p;
  return best ? best.box : null;
}

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const ATTEMPT_TIMEOUT_MS = 3 * 60_000;

/** On the page: is the long text there, and does it stay in its box? */
/** Every row showing one of these texts, top to bottom: the smallest element whose text is exactly it, read
    by its row (a list item, a table row), with the row's box in the viewport. */
const ROWS = `(texts) => {
  const norm = (x) => (x || "").replace(/\\s+/g, " ").trim();
  const want = new Set(texts.map(norm));
  const out = [];
  for (const el of document.body ? document.body.querySelectorAll("*") : []) {
    const t = norm(el.textContent);
    if (!want.has(t) || [...el.children].some((c) => norm(c.textContent) === t)) continue;
    const row = el.closest("li, tr, [role=row], [role=listitem], article") || el;
    const r = row.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) out.push({ sig: norm(row.innerText || row.textContent), x: r.x, y: r.y, w: r.width, h: r.height });
  }
  return out;
}`;

/** The rows one go added: those before it, in order, then the new ones after them, or the new ones above
    them. When neither reads true, nothing is said to be new. */
export function newRows<T extends { sig: string }>(before: string[], after: T[]): T[] | null {
  const k = before.length, m = after.length - k;
  if (m <= 0) return null;
  const at = (off: number) => before.every((sig, i) => after[off + i].sig === sig);
  return at(0) ? after.slice(k) : at(m) ? after.slice(0, m) : null;
}

const LONG_CHECK = `(probe, full) => {
  const out = { sideways: document.documentElement.scrollWidth > innerWidth + 2, spills: 0, shown: 0, cut: false, cutAt: null };
  // Where it came back shorter, as shares of the screen, when it is on it: the receipt outlines it in red.
  const mark = (el) => { if (out.cutAt) return; const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight) out.cutAt = { x: r.left / innerWidth, y: r.top / innerHeight, width: r.width / innerWidth, height: r.height / innerHeight }; };
  for (const f of document.querySelectorAll('input, textarea')) { const v = f.value || ''; if (v.startsWith(probe) && v.length < full.length) { out.cut = true; mark(f); } }
  for (const el of document.querySelectorAll('body *')) {
    const own = [...el.childNodes].filter((n) => n.nodeType === 3 && (n.nodeValue || '').includes(probe));
    if (!own.length) continue;
    out.shown++;
    if (own.every((n) => !(n.nodeValue || '').includes(full)) && !(el.textContent || '').includes(full)) { out.cut = true; mark(el); }
    const cs = getComputedStyle(el);
    if (el.scrollWidth > el.clientWidth + 2 && cs.overflowX === 'visible' && cs.display !== 'inline') out.spills++;
  }
  return out;
}`;
/** On the page: did the tag run, and does the text read back as typed? */
const AWKWARD_CHECK = `(weird) => {
  const ranTag = [...document.querySelectorAll('b')].some((b) => b.textContent === 'tags' && !(b.parentElement && (b.parentElement.textContent || '').includes('<b>tags</b>')));
  const intact = (document.body.innerText || '').includes(weird) || [...document.querySelectorAll('input, textarea')].some((f) => f.value === weird);
  return { ranTag, intact };
}`;

async function attempt(o: {
  browser: Browser; root: string; scratch: string; ui: string | false | undefined;
  j: { name: string; file: string; title: string; mod: JourneyModule; makes: string[]; changesData: boolean; origin: string };
  plan: Try | null; trace: Trace | null; storage?: AttemptResult["storage"];
  /** Where the happy path ended: a try that stops elsewhere did not go on. */
  happyEnd?: string | null;
  onSession: (id: string) => void;
  /** The happy path's framing of the live picture, as soon as its first page has painted. */
  onFrame?: (f: Box | null) => void;
}): Promise<AttemptResult> {
  const mod = o.j.mod;
  const viewport = mod.viewport && mod.viewport.width > 0 && mod.viewport.height > 0 ? { width: Math.round(mod.viewport.width), height: Math.round(mod.viewport.height) } : DESKTOP;
  const phone = viewport.width <= 480;
  // At 2×: the screenshot of the moment is kept at twice its size, on any screen.
  const context = await o.browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone, ...(o.storage ? { storageState: o.storage } : {}) });
  const page = await context.newPage();
  const shape = o.plan?.shape ?? null;
  // The app's own first page, painted before the live picture starts: the viewer never sees a blank tab.
  // On the happy path it also gives the framing: the part of the page where things happen, kept for the run.
  const start = typeof o.j.mod.url === "string" && /^https?:\/\//i.test(o.j.mod.url) ? o.j.mod.url : null;
  let frame: Box | null = null;
  if (start) {
    await page.goto(start, { waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    if (!o.plan) frame = frameOf((await page.evaluate(CONTENT_BOX).catch(() => null)) as ContentBox | null);
  }
  o.onFrame?.(frame);
  // The control the try used: the press that commits, or the field it typed into. The brackets go on it.
  const focus = !o.plan || !o.trace ? null
    : o.plan.swap.length ? (o.trace.acts.find((a) => a.kind === "fill" && a.text && o.plan!.swap.some(([v]) => v === a.value))?.selector ?? null)
    : o.plan.commit !== null ? (o.trace.acts[o.plan.commit]?.selector ?? null) : null;
  // No declared `makes`: what the journey typed into a text field is what a new row shows, so that is counted
  // where the normal way ends, before and after. One go making two is then a duplicate, said as one.
  const typed = !o.j.makes.length && o.plan && o.trace && o.happyEnd && o.j.changesData
    ? typedOf(o.trace).map((f) => o.plan!.swap.find(([v]) => v === f.value)?.[1] ?? f.value) : [];
  const countText = async (texts: string[]) => { let n = 0; for (const v of texts) n += await page.getByText(v, { exact: true }).count().catch(() => 0); return n; };
  // What a new row shows, and the rows showing it before this try: on a still of the same page, the rows
  // added since are the ones this one go made.
  const madeTexts = o.plan ? (o.j.makes.length ? o.j.makes : typed) : [];
  type Row = { sig: string; x: number; y: number; w: number; h: number };
  const rowsNow = async () => (await page.evaluate(`(${ROWS})(${JSON.stringify(madeTexts)})`).catch(() => [])) as Row[];
  const rowsBefore = new Map<string, string[]>();
  const noteRows = async () => { if (madeTexts.length && !page.isClosed()) rowsBefore.set(pathOf(page.url()), (await rowsNow()).map((r) => r.sig)); };
  let typedBase: number | null = null;
  if (typed.length) {
    await page.goto(o.happyEnd!, { waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    typedBase = await countText(typed);
    await noteRows();
  }
  const watch: WatchInternal = await startWatch(page, { title: `Vandal · ${o.j.title}${shape ? ` · ${shape}` : ""}`, ui: o.ui, out: o.scratch, brisk: true, keepFrames: true });
  install(page);
  const h: Hooks = { signingIn: false, acts: [], results: [], swap: o.plan?.swap ?? [], force: shape === "impatient", commit: o.plan ? o.plan.commit : null, committed: false };
  // The happy path finds the commit itself: it is learned, not guessed, so it is counted around afterwards.
  HOOKS.set(page, h);
  o.onSession(path.basename(watch.dir));
  const stills: AttemptResult["stills"] = {};
  const shoot = async (m: Moment) => {
    if (stills[m]) return;
    const t = watch.clock();
    try {
      await watch.settleMasks();
      const file = path.join(watch.dir, `vandal-${m}.png`);
      const shot = await page.screenshot({ type: "png", caret: "hide", timeout: 8000, style: NO_CURSOR });
      fs.writeFileSync(file, shot);
      // Where the control the try used is on this very screen: nothing is bracketed that is not there.
      let press: Box | undefined;
      if (focus) {
        const bb = await page.locator(focus).first().boundingBox({ timeout: 500 } as never).catch(() => null);
        const vp = page.viewportSize();
        if (bb && vp && bb.width > 0 && bb.height > 0 && bb.x >= 0 && bb.y >= 0 && bb.x + bb.width <= vp.width && bb.y + bb.height <= vp.height)
          press = { x: bb.x / vp.width, y: bb.y / vp.height, width: bb.width / vp.width, height: bb.height / vp.height };
      }
      // The rows this try added, on this very screen, when the rows before it were read on the same page.
      let made: Box[] | undefined, before: number | undefined;
      const was = rowsBefore.get(pathOf(page.url())), vp = page.viewportSize();
      if (was && vp) {
        const added = newRows(was, await rowsNow());
        before = was.length;
        if (added) made = added.filter((r) => r.y >= 0 && r.y + r.h <= vp.height).map((r) => ({ x: Math.max(0, r.x) / vp.width, y: r.y / vp.height, width: Math.min(r.w, vp.width - Math.max(0, r.x)) / vp.width, height: r.h / vp.height }));
      }
      // Where it broke: on the failed check's moment, what that check was looking at, when it is on this screen;
      // at the end, what the page check found broken (the text that came back shorter).
      let where: Box | undefined = m === "end" ? endWhere ?? undefined : undefined;
      if (m === "fail" && h.look && vp) {
        // What broke for the person: the card the checked thing sits in (its box with its buttons), when there is one.
        const bb = await page.locator(h.look).first().evaluate((el: Element) => {
          const r0 = el.getBoundingClientRect();
          let best = { x: r0.x, y: r0.y, width: r0.width, height: r0.height, r: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0 };
          for (let e = el.parentElement, i = 0; e && i < 6; e = e.parentElement, i++) {
            const r = e.getBoundingClientRect(), st = getComputedStyle(e);
            if (r.width * r.height > 5 * r0.width * r0.height || r.width * r.height > innerWidth * innerHeight * 0.6) break;
            const drawn = st.borderTopWidth !== "0px" || (st.backgroundColor !== "rgba(0, 0, 0, 0)" && st.backgroundColor !== "transparent") || st.boxShadow !== "none";
            if (drawn) { best = { x: r.x, y: r.y, width: r.width, height: r.height, r: parseFloat(st.borderTopLeftRadius) || 0 }; break; }
          }
          return best;
        }, undefined, { timeout: 500 } as never).catch(() => null);
        if (bb && bb.width > 0 && bb.height > 0 && bb.x >= 0 && bb.y >= 0 && bb.x + bb.width <= vp.width && bb.y + bb.height <= vp.height && bb.width * bb.height < vp.width * vp.height * 0.6)
          where = { x: bb.x / vp.width, y: bb.y / vp.height, width: bb.width / vp.width, height: bb.height / vp.height, ...(bb.r ? { r: bb.r } : {}) };
        // its edges as the still shows them
        if (where) { try { where = snapBox(decodePng(shot), where); } catch { /* the page's box as it was */ } }
      }
      stills[m] = { file, t, ...(press ? { press } : {}), ...(made ? { made } : {}), ...(before !== undefined ? { before } : {}), ...(where ? { where } : {}) };
    } catch { /* no picture of that moment */ }
  };
  if (o.plan) h.beforeAct = () => shoot("before");
  let endWhere: Box | null = null;
  let threw: string | null = null;
  page.on("pageerror", (e) => { if (!threw) { threw = e.message.split("\n")[0]; void shoot("threw"); } });

  // What the journey makes, counted on the page of the press that makes it, then again on a fresh load of it.
  let before: number | null = null, commitUrl: string | null = null, second: Outcome["second"];
  const count = async () => {
    let n = 0;
    for (const v of o.j.makes) n += await page.getByText(v, { exact: true }).count().catch(() => 0);
    return n;
  };
  const counts = new Map<number, { n: number; url: string }>();
  h.beforeCommit = async () => { commitUrl = page.url(); before = o.j.makes.length ? await count() : null; await noteRows(); };
  if (shape === "double-submit") h.afterCommit = async (frame, sel, real) => {
    const shown = await frame.isVisible(sel).catch(() => false);
    const enabled = shown ? await frame.isEnabled(sel, { timeout: 300 } as never).catch(() => null) : null;
    if (!shown || enabled === null) { second = "gone"; return; }
    if (!enabled) { second = "disabled"; return; }
    try { await real(sel, { force: true, timeout: 1000, noWaitAfter: true }); second = "landed"; } catch { second = "gone"; }
  };
  if (shape === "reload-midway") h.afterCommit = async () => {
    await sleep(400);
    await page.reload({ waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => {});
    await sleep(1200);
  };

  // The happy path counts before every press, since it does not know yet which one commits.
  const isTrace = !o.plan;
  if (isTrace && o.j.makes.length) h.beforeEach = async (i) => { counts.set(i, { n: await count(), url: page.url() }); };

  const secrets = new Set<string>();
  let open = false, intent = "", expect = "", stepN = 0, failed = false, failNote = "";
  const promised = (got: string) => `step ${stepN || 1} broke. It promised ${expect ? `“${expect.replace(/[.\s]+$/, "")}”` : `to ${intent.toLowerCase() || "finish"}`} and showed ${got ? `this: ${got.replace(/[.\s]+$/, "")}` : "nothing"}.`;
  const w: Watch = {
    get dir() { return watch.dir; },
    get link() { return watch.link; },
    scenario: (n) => watch.scenario(n),
    async step(i, e) {
      await watch.step(i, e); open = true; intent = String(i ?? ""); expect = String(e ?? ""); stepN++;
    },
    async result(ok, note) {
      h.results.push({ ok, after: h.acts.length, url: page.url() });
      if (h.committed || (isTrace && h.acts.some((a) => a.kind === "click"))) await shoot("after");
      if (!ok) { await shoot("fail"); if (!failed) { failed = true; failNote = promised(String(note ?? "")); } }
      await watch.result(ok, note);
      open = false;
    },
    beat: () => watch.beat(),
    mask: (x) => watch.mask(x),
    ignore: (x) => watch.ignore(x),
    unmask: (x) => watch.unmask(x),
    who: async () => {},
    end: () => watch.end(),
  };
  const appUrl = typeof mod.url === "string" && /^https?:\/\//i.test(mod.url) ? mod.url : null;
  const kit: JourneyKit = {
    phone, url: appUrl,
    signIn: async (url, so = {}) => {
      h.signingIn = true;
      try { await signInOn(page, url ?? appUrl ?? undefined, so, { secrets, beforeTyping: (sels) => watch.mask(sels) }); }
      finally { h.signingIn = false; }
    },
  };
  try {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("it took longer than three minutes")), ATTEMPT_TIMEOUT_MS); });
    try { await Promise.race([mod.default(page, w, kit), late]); } finally { clearTimeout(timer); }
    if (open) await w.result(true, "");
  } catch (e) {
    let msg = String((e as Error)?.message ?? e).split("\n")[0].slice(0, 300);
    for (const v of secrets) if (v.length >= 3) msg = msg.split(v).join("•••");
    try { if (!open) await watch.step("The journey stopped", "It runs to its end"); await shoot("fail"); await watch.result(false, msg); } catch { /* the page may be gone */ }
    if (!failed) { failed = true; failNote = promised(msg); }
  }
  const endUrl = page.isClosed() ? "" : page.url();
  const outcome: Outcome = { failed, failNote, threw: null, made: null, ...(second ? { second } : {}),
    ...(failed && o.happyEnd && endUrl && !samePlace(endUrl, o.happyEnd, o.trace ? typedOf(o.trace).map((f) => f.value) : []) ? { stuck: true } : {}) };
  // After the journey: what each shape measures.
  try {
    if (shape === "back-button" && !page.isClosed()) {
      await page.goBack({ timeout: 8000 }).catch(() => {});
      await sleep(1500);
      const url = page.url();
      outcome.resubmit = url.startsWith("chrome-error://");
      // Blank only on the app's own page: Back out of the app is the browser's business, not a break.
      outcome.blank = !outcome.resubmit && originOf(url) === o.j.origin && !(await page.evaluate(() => (document.body?.innerText ?? "").trim().length).catch(() => 0));
      await shoot("back");
    }
    if (shape === "long-input" && !page.isClosed()) {
      const got = (await page.evaluate(`(${LONG_CHECK})(${JSON.stringify(LONG.slice(0, 60))}, ${JSON.stringify(LONG)})`).catch(() => ({}))) as Partial<Outcome> & { cutAt?: Box | null };
      endWhere = got.cut && got.cutAt ? got.cutAt : null;
      delete got.cutAt;
      Object.assign(outcome, got);
    }
    if (shape === "awkward-input" && !page.isClosed()) Object.assign(outcome, await page.evaluate(`(${AWKWARD_CHECK})(${JSON.stringify(WEIRD)})`).catch(() => ({})));
    await shoot("end");
    // How many it made in one go: on a fresh load of the page it was made on, so only what was kept counts.
    const fromUrl = isTrace ? (() => { const c = commitOf({ acts: h.acts, results: h.results }, o.j.changesData); const k = c === null ? undefined : counts.get(c); if (k) { before = k.n; return k.url; } return null; })() : commitUrl;
    if (o.j.makes.length && before !== null && fromUrl && !page.isClosed()) {
      await page.goto(fromUrl, { waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => {});
      await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
      await sleep(400);
      outcome.made = (await count()) - before;
    }
    if (typed.length && typedBase !== null && !page.isClosed()) {
      await page.goto(o.happyEnd!, { waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => {});
      await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
      await sleep(400);
      outcome.made = (await countText(typed)) - typedBase;
      outcome.madeOf = typed[0];
    }
  } catch { /* measured what could be */ }
  outcome.threw = threw;
  const storage = isTrace ? await context.storageState().catch(() => undefined) : undefined;
  await watch.end().catch(() => ({}));
  await context.close().catch(() => {});
  const idx = readJson<{ frames?: Frame0[] }>(path.join(watch.dir, ".frames", "index.json"), {});
  const presses = readSteps(watch.dir).flatMap((st) => (st.acts ?? []).filter((x) => x.box).map((x) => ({ t: x.t, box: x.box! })));
  return { outcome, sessionDir: watch.dir, session: path.basename(watch.dir), frames: idx.frames ?? [], stills, trace: { acts: h.acts, results: h.results }, made: outcome.made, storage, presses, frame, endUrl };
}

// ---------- the whole run ----------

export type LooseOptions = {
  root: string; outRoot: string; project: string;
  /** The window to show it in, as startWatch takes it. */
  ui?: string | false;
  log?: (l: string) => void;
  /** Stop between attempts when this says so (Stop in the window). */
  stopped?: () => boolean;
};

const stampOf = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\..*$/, "").replace("T", "-");
type J = { name: string; file: string; title: string; mod: JourneyModule; makes: string[]; changesData: boolean; origin: string; phone: boolean };

/** The project's journeys Vandal may touch, loaded, and the rest with why. */
async function journeysOf(root: string, pr: Project, skipped: VandalState["skipped"], only?: Set<string>): Promise<J[]> {
  const files = new Map(listJourneys(root).map((j) => [j.name, j.file]));
  const chosen: J[] = [];
  for (const name of pr.journeys) {
    if (only && !only.has(name)) continue;
    const file = files.get(name);
    if (!file) { if (only) skipped.push({ journey: name, title: name, why: "its test is gone" }); continue; }
    let src = "";
    try { src = fs.readFileSync(file, "utf8"); } catch { continue; }
    const meta = journeyMeta(src);
    const title = meta.title ?? name;
    const no = refuseJourney(root, { name, file });
    const origin = appOf(root, { name, file }, meta.url);
    if (no) { skipped.push({ journey: name, title, why: no, ...(/not marked as a test space/.test(no) && origin ? { origin } : {}) }); continue; }
    let mod: JourneyModule;
    try { mod = (await import(`${pathToFileURL(file).href}?v=${fs.statSync(file).mtimeMs}`)) as JourneyModule; }
    catch (e) { skipped.push({ journey: name, title, why: "its file would not open as a test" }); continue; }
    if (typeof mod.default !== "function") { skipped.push({ journey: name, title, why: "its file has no steps to run" }); continue; }
    const phone = !!mod.viewport && mod.viewport.width <= 480;
    chosen.push({ name, file, title: String(mod.title ?? title), mod, makes: meta.makes, changesData: meta.changesData, origin: origin!, phone });
  }
  // A phone copy of a laptop journey has the same steps: the laptop one is enough.
  const laptopTitles = new Set(chosen.filter((j) => !j.phone).map((j) => j.title));
  for (const j of [...chosen]) if (!only && j.phone && laptopTitles.has(j.title.replace(/,? on a phone$/i, ""))) {
    chosen.splice(chosen.indexOf(j), 1);
    skipped.push({ journey: j.name, title: j.title, why: "the laptop copy of it has the same steps" });
  }
  // The ones that change data first: they are where things break.
  return chosen.sort((a, b) => Number(b.changesData) - Number(a.changesData));
}

/** The state file, written as the run goes, and the end of a run with its receipt. */
function stateKeeper(o: LooseOptions, state: VandalState) {
  const vroot = vandalRoot(o.outRoot, o.project);
  const save = () => { fs.mkdirSync(vroot, { recursive: true }); state.tally = tallyOf(state.attempts); writeJson(stateFile(o.outRoot, o.project), state); };
  // keep=false: said, never written — a project that does not exist gets no folder (and a name like ../x
  // never reaches the disk).
  const finish = (phase: VandalState["phase"], why?: string, keep = true) => {
    state.phase = phase; state.now = null; state.next = []; state.endedAt = new Date().toISOString(); state.retrying = false;
    if (phase === "refused") state.refused = why; else if (why) state.problem = why;
    if (keep) save();
    return state;
  };
  return { vroot, save, finish };
}

/** Its app first, as Watch does before a check: started when it isn't running and Retake knows how, stopped after.
    When it can't be, nothing is tried, and that is said as the app not running, never as anything broke. */
async function appFirst(o: LooseOptions, pr: Project, journeys: { name: string; file: string }[]): Promise<{ stop: () => void; why?: undefined } | { why: string; stop?: undefined }> {
  const { prepareApps, readAttempt } = await import("../watch/app-start.js");
  const prep = await prepareApps({ root: o.root, journeys, say: o.log });
  if (!prep.down.size) return { stop: prep.stop };
  prep.stop();
  const a = readAttempt(o.root, pr.id);
  return { why: `${pr.name} wasn’t running, so nothing was checked.${a?.unknown ? ` Retake doesn’t know how to start ${pr.name} yet.` : a?.why ? ` Retake tried to start it, but ${a.why}.` : ""}` };
}

/**
 * Let Vandal loose on a project: every journey it may touch, the happy path first, then each abuse its
 * steps allow. The state is written as it goes (state.json), so the window shows each attempt as it lands.
 */
export async function letLoose(o: LooseOptions): Promise<VandalState> {
  const log = o.log ?? (() => {});
  const pr: Project | undefined = listProjects(o.root).find((p) => p.id === o.project);
  const started = new Date();
  const run = stampOf(started);
  const state: VandalState = {
    project: o.project, name: pr?.name ?? o.project, run, startedAt: started.toISOString(), endedAt: null, phase: "running",
    now: null, next: [], attempts: [], tally: { held: 0, broke: 0, look: 0 }, skipped: [], notTried: [],
  };
  const { vroot, save, finish } = stateKeeper(o, state);
  if (!pr) { const ids = listProjects(o.root).map((p) => p.id); return finish("refused", `There is no project called ${o.project}${ids.length ? ` — there are: ${ids.join(", ")}` : ""}.`, false); }
  const b = busy(o.root);
  if (b) return finish("refused", b);
  const chosen = await journeysOf(o.root, pr, state.skipped);
  if (!chosen.length) return finish("refused", state.skipped.length ? `Nothing in ${pr.name} is Vandal's to touch: ${state.skipped[0].title} — ${state.skipped[0].why}.` : `${pr.name} has no tests yet.`);
  const release = takeRunLock(o.root);
  if (!release) return finish("refused", "Another run is using the test space right now. Try again once it has finished.");
  state.host = hostName(chosen[0].origin);
  save();
  const app = await appFirst(o, pr, chosen);
  if (app.why) { release(); state.nothing = true; return finish("refused", app.why); }

  const scratch = scratchRoot(o.outRoot, o.project);
  fs.rmSync(scratch, { recursive: true, force: true });
  fs.mkdirSync(scratch, { recursive: true });
  let browser: Browser | null = null, drawn = false;
  let n = 0;
  try {
    browser = await launchChromium({ headless: true });
    for (const j of chosen) {
      if (o.stopped?.()) return finish("stopped");
      const happy = await happyPath({ browser, o, j, state, save, log });
      if (!happy) { state.skipped.push({ journey: j.name, title: j.title, why: "it already fails the normal way, and Watch has it" }); save(); continue; }
      const { tries, skipped } = deriveAbuses(happy.trace, { changesData: j.changesData });
      for (const s of skipped) state.notTried.push({ journey: j.name, ...s });
      if (!tries.length) { state.skipped.push({ journey: j.name, title: j.title, why: "it only looks, so there's nothing to break" }); save(); continue; }
      // What it makes stays in the test copy unless the journey tidies up after itself (its own finally).
      if (j.changesData && !/\bfinally\b/.test(fs.readFileSync(j.file, "utf8"))) state.leftRows = true;
      // Anything Vandal types into the test space is hidden from the nightly comparison, like a journey's own `makes`.
      if (tries.some((t) => t.swap.length)) addToolMade(o.root, j.origin, [LONG, WEIRD]);
      for (const [k, t] of tries.entries()) {
        if (o.stopped?.()) return finish("stopped");
        state.next = tries.slice(k + 1).map((x) => x.words);
        const got = await oneTry({ browser, o, j, t, happy, state, save, log, rel: `${run}/${String(++n).padStart(2, "0")}-${t.shape}` });
        state.attempts.push({ n, journey: j.name, title: j.title, shape: t.shape, words: t.words, verdict: got.verdict, note: got.note, moment: got.moment, at: new Date().toISOString(), ...got.kept });
        save();
      }
    }
    // Nothing tried is not a clean bill of health: it says so, with the reason, and no damage total.
    if (!state.attempts.length) {
      state.nothing = true;
      drawn = true;
      const looks = state.skipped.length > 0 && state.skipped.every((k) => k.why.startsWith("it only looks"));
      return finish("refused", looks ? `Every test in ${pr.name} only looks, so there's nothing to break.` : state.skipped[0] ? `${state.skipped[0].title}: ${state.skipped[0].why}.` : `Vandal found nothing to try in ${pr.name}.`);
    }
    // The receipt and its pictures first, so the finished screen arrives whole.
    await writeReceipt(state, vroot, browser).catch(() => {});
    drawn = true;
    return finish("done");
  } catch (e) {
    return finish("failed", `Vandal stopped: ${(e as Error).message.split("\n")[0]}`);
  } finally {
    if (!drawn) await writeReceipt(state, vroot, browser).catch(() => {});
    save();
    await browser?.close().catch(() => {});
    app.stop?.();
    release();
    tidyAfter(o.outRoot, o.project, run);
  }
}

type Happy = AttemptResult;
async function happyPath(a: { browser: Browser; o: LooseOptions; j: J; state: VandalState; save: () => void; log: (l: string) => void }): Promise<Happy | null> {
  const { j, state } = a;
  state.now = { journey: j.name, title: j.title, shape: null, words: walkLine(j.title), session: null, since: new Date().toISOString() };
  a.save();
  a.log(`▶ ${j.title}: the happy path first`);
  const happy = await attempt({ browser: a.browser, root: a.o.root, scratch: scratchRoot(a.o.outRoot, a.o.project), ui: a.o.ui, j, plan: null, trace: null, onFrame: (f) => { state.now!.frame = f; a.save(); }, onSession: (id) => { state.now!.session = id; a.save(); } });
  fs.rmSync(happy.sessionDir, { recursive: true, force: true });
  if (happy.outcome.failed || happy.outcome.threw) return null;
  return happy;
}

async function oneTry(a: { browser: Browser; o: LooseOptions; j: J; t: Try; happy: Happy; state: VandalState; save: () => void; log: (l: string) => void; rel: string }): Promise<Reading & { kept: Kept }> {
  const { j, t, state } = a;
  state.now = { journey: j.name, title: j.title, shape: t.shape, words: t.words, session: null, since: new Date().toISOString(), frame: a.happy.frame };
  a.save();
  a.log(`  ${t.words}…`);
  const r = await attempt({ browser: a.browser, root: a.o.root, scratch: scratchRoot(a.o.outRoot, a.o.project), ui: a.o.ui, j, plan: t, trace: a.happy.trace, storage: a.happy.storage, happyEnd: a.happy.endUrl, onSession: (id) => { state.now!.session = id; a.save(); } });
  // With no `makes`, the normal way makes one of what it typed.
  const expected = j.makes.length ? a.happy.made : r.outcome.madeOf !== undefined ? 1 : null;
  const reading = readAttempt(t.shape, r.outcome, expected, j.makes[0] ? quote(j.makes[0]) : r.outcome.madeOf ? quote(r.outcome.madeOf) : "it");
  const still = r.stills[reading.moment] ?? r.stills.fail ?? r.stills.end ?? null;
  // The brackets: the control the try used; gone by the moment, the last press before it, as Watch recorded it.
  const press = still?.press ?? (still ? pressBefore(r.presses, still.t) : null);
  const pressFrom = still?.press ? "control" : "last";
  // One go made more than it should: the picture outlines just the rows it made, so a viewer counts the same
  // number the line says. When those rows can't be told from the ones before, the line says how many were there.
  const dup = r.outcome.made !== null && expected !== null && expected >= 1 && r.outcome.made > expected;
  const marks = dup && still?.made && still.made.length === r.outcome.made ? still.made : null;
  if (dup && !marks && still?.before) reading.note = reading.note.replace(/\.$/, `; ${still.before} ${still.before === 1 ? "was" : "were"} there before.`);
  const kept = await keepWhatBroke({ verdict: reading.verdict, sessionDir: r.sessionDir, dest: path.join(vandalRoot(a.o.outRoot, a.o.project), a.rel), rel: a.rel, still, frames: r.frames, before: r.stills.before ?? null });
  if (kept.beforeStill && r.stills.before?.press) kept.beforePress = r.stills.before.press;
  if (press && kept.still) { kept.press = press; kept.pressFrom = pressFrom; }
  if (still?.where && kept.still) kept.where = still.where;
  if (marks && kept.still) kept.made = marks;
  if (a.happy.frame && kept.still) kept.frame = a.happy.frame;
  a.log(`    ${reading.verdict.toUpperCase()} ${reading.note}`);
  return { ...reading, kept };
}

/** What Retry what broke tries: the lines that are broken now (broke, or broke again), never what held,
    what was fixed, or what was only worth a look. */
export const toRetry = (s: Pick<VandalState, "attempts">) => s.attempts.filter((a) => statusOf(a) === "broke");

/**
 * After a fix: try again only what broke, each the same way it broke (its journey's happy path first, so
 * the press that commits is found again). Each line then reads Fixed, with nothing kept but its old
 * pictures as the record of what was fixed, or Broke again, with the new screenshot in place of the old.
 */
export async function retryBroke(o: LooseOptions): Promise<VandalState> {
  const log = o.log ?? (() => {});
  const state = readState(o.outRoot, o.project);
  if (!state || !state.attempts.length) return letLoose(o);
  const { vroot, save, finish } = stateKeeper(o, state);
  const todo = toRetry(state);
  if (!todo.length) return finish(state.phase === "refused" ? "refused" : "done", state.refused);
  const pr = listProjects(o.root).find((p) => p.id === o.project);
  if (!pr) return finish("done", `There is no project called ${o.project} any more.`);
  const b = busy(o.root);
  if (b) { state.problem = b; save(); return state; }
  const release = takeRunLock(o.root);
  if (!release) { state.problem = "Another run is using the test space right now. Try again once it has finished."; save(); return state; }
  const app = await appFirst(o, pr, listJourneys(o.root).filter((j) => todo.some((a) => a.journey === j.name)));
  if (app.why) { release(); state.problem = app.why; save(); return state; }
  state.phase = "running"; state.retrying = true; state.problem = undefined; state.endedAt = null;
  save();
  const scratch = scratchRoot(o.outRoot, o.project);
  fs.rmSync(scratch, { recursive: true, force: true });
  fs.mkdirSync(scratch, { recursive: true });
  let browser: Browser | null = null, drawn = false;
  const skipped: VandalState["skipped"] = [];
  try {
    browser = await launchChromium({ headless: true });
    const chosen = await journeysOf(o.root, pr, skipped, new Set(todo.map((a) => a.journey)));
    for (const a of todo) {
      if (o.stopped?.()) return finish("stopped");
      const j = chosen.find((x) => x.name === a.journey);
      const mark = (r: Omit<Retry, "at">) => { a.retry = { ...r, at: new Date().toISOString() }; if (r.verdict !== "held") a.sent = undefined; save(); };
      if (!j) { mark({ verdict: "broke", note: skipped.find((k) => k.journey === a.journey)?.why ?? "Its test is gone." }); continue; }
      state.next = todo.slice(todo.indexOf(a) + 1).map((x) => x.words);
      const happy = await happyPath({ browser, o, j, state, save, log });
      if (!happy) { mark({ verdict: "broke", note: "The normal way fails now; Watch has it." }); continue; }
      const t = deriveAbuses(happy.trace, { changesData: j.changesData }).tries.find((x) => x.shape === a.shape);
      if (!t) { mark({ verdict: "broke", note: "Its steps changed, so this can't be tried the same way." }); continue; }
      const rel = `${state.run}/${String(a.n).padStart(2, "0")}-${a.shape}-${stampOf(new Date()).slice(9)}`;
      const got = await oneTry({ browser, o, j, t, happy, state, save, log, rel });
      if (got.verdict === "broke" || got.verdict === "look") {
        // Broke again: the new pictures stand for it now, the old ones go.
        const old = a.still ? path.dirname(path.join(vroot, a.still)) : null;
        if (old && old !== path.join(vroot, rel)) fs.rmSync(old, { recursive: true, force: true });
        Object.assign(a, { still: got.kept.still, width: got.kept.width, height: got.kept.height, live: got.kept.live, press: got.kept.press, pressFrom: got.kept.pressFrom, where: got.kept.where, beforeStill: got.kept.beforeStill, beforePress: got.kept.beforePress, made: got.kept.made, frame: got.kept.frame, moment: got.moment });
      }
      mark({ verdict: got.verdict, note: got.note });
    }
    // The receipt and its pictures first, so the finished screen arrives whole.
    await writeReceipt(state, vroot, browser).catch(() => {});
    drawn = true;
    return finish("done");
  } catch (e) {
    return finish("failed", `Vandal stopped: ${(e as Error).message.split("\n")[0]}`);
  } finally {
    if (!drawn) await writeReceipt(state, vroot, browser).catch(() => {});
    save();
    await browser?.close().catch(() => {});
    app.stop?.();
    release();
    fs.rmSync(scratch, { recursive: true, force: true });
    try { fs.rmdirSync(path.dirname(scratch)); } catch { /* other projects' scratch */ }
  }
}

// ---------- the receipt ----------

/** Where a line stands now: what it did, or, once tried again after a fix, whether the fix held. */
export function statusOf(a: Pick<Attempt, "verdict" | "retry">): "broke" | "look" | "held" | "fixed" {
  if (!a.retry) return a.verdict;
  return a.retry.verdict === "held" ? "fixed" : a.retry.verdict;
}

/** The receipt's numbers. Every one is a count of something that happened; nothing is scored. */
export function receiptCounts(s: Pick<VandalState, "attempts">) {
  const st = s.attempts.map(statusOf);
  const c = (x: string) => st.filter((y) => y === x).length;
  return { tried: s.attempts.length, held: c("held"), broke: c("broke"), look: c("look"), fixed: c("fixed") };
}
/** The receipt's last line. Nothing broken: Vandal gave up. */
/** The wink at the end, true to the result: the app held more than it broke, or it did not. */
export const closer = (broke: number, held: number) => broke < held ? "Tougher than it looks." : "Softer than it looks.";
export const damageLine = (broke: number, held: number) => broke
  ? `TOTAL DAMAGE: ${broke} thing${broke === 1 ? "" : "s"} broke. ${held} held. ${closer(broke, held)}`
  : "Vandal gave up. Nothing broke.";
export function countsLine(c: ReturnType<typeof receiptCounts>): string {
  return [`Tried ${c.tried}`, `Held ${c.held}`, ...(c.fixed ? [`Fixed ${c.fixed}`] : []), ...(c.look ? [`Worth a look ${c.look}`] : []), `Broke ${c.broke}`].join(" · ");
}
/** Each abuse by its name, as the receipt prints it. */
export const LABEL: Record<JourneyShape, string> = { "double-submit": "Double-submit", "reload-midway": "Reload midway", "back-button": "Back button", "long-input": "Long input", "awkward-input": "Awkward input", impatient: "Impatient" };
/** Said once on the receipt when Vandal's rows stay in the test copy. */
export const LEFT_ROWS = "Vandal's test rows are left in the test copy, and comparisons don't see them.";
/** The receipt's foot: where it was seen, how many tries, when. Signed by the work, not a logo. */
export function provenance(s: Pick<VandalState, "attempts" | "endedAt" | "startedAt">): string {
  const d = new Date(s.endedAt ?? s.startedAt);
  const day = isNaN(+d) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const time = isNaN(+d) ? "" : d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return `Seen in a real browser. ${s.attempts.length} ${s.attempts.length === 1 ? "try" : "tries"}, ${day}, ${time}. Retake.`;
}
const SHORT: Record<JourneyShape, string> = { "double-submit": "the double press", "reload-midway": "the reload", "back-button": "Back", "long-input": "540 characters", "awkward-input": "awkward text", impatient: "no waiting" };
/** The one line of what held, by what was tried. */
export function heldLine(s: Pick<VandalState, "attempts">): string | null {
  const held = [...new Set(s.attempts.filter((a) => statusOf(a) === "held").map((a) => SHORT[a.shape]))];
  if (!held.length) return null;
  return `${held.length === 1 ? held[0] : `${held.slice(0, -1).join(", ")} and ${held.at(-1)}`}`;
}

const wrap = (text: string, width: number): string[] => {
  const out: string[] = [];
  let line = "";
  for (const w of text.split(/\s+/).filter(Boolean)) {
    for (let word = w; word.length; ) {
      const piece = word.length > width ? word.slice(0, width) : word;
      word = word.slice(piece.length);
      if (!line) line = piece;
      else if (line.length + 1 + piece.length <= width) line += " " + piece;
      else { out.push(line); line = piece; }
    }
  }
  if (line) out.push(line);
  return out;
};
const when = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? iso : d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }); };

/** A line's two sentences: what happened, and, once tried again, what happened before. */
export function lineWords(a: Pick<Attempt, "note" | "retry" | "verdict">): { note: string; was: string | null } {
  if (!a.retry) return { note: a.note, was: null };
  return statusOf(a) === "fixed" ? { note: `After the fix: ${a.retry.note}`, was: `Before: ${a.note}` } : { note: `Tried again after a fix: ${a.retry.note}`, was: `Before: ${a.note}` };
}

/** Notes written before 31 Dec 2026, said the way they are said now: one plain sentence each. */
const SAID_NOW: Record<string, string> = {
  "The second press landed. Look whether it made two.": "The second press landed: check it made only one.",
  "It took all 540; its own check looks for what it typed, so it can't say more. Look whether the name was kept.": "It took all 540 characters: check the name was kept.",
  "It took all 540, then didn't show them. Look where they went.": "It took all 540 characters, then didn't show them.",
  "It took them; its own check looks for what it typed, so it can't say more. Look for mangled text.": "It took the odd text: check none of it came out mangled.",
  "It took them, but they don't read back the same. Look for mangled text.": "The odd text doesn't read back the same.",
  "Every press went through without waiting. Look whether anything went early.": "Every press went through before the page was ready: check nothing went early.",
};
const HERE = /\s*Here’s the moment it happened\.$/;
/** What a broken step showed, from its note ("…and showed this: X."), or null when the note is not one. */
function shownOf(note: string): string | null {
  const m = /\bbroke\. It promised .*? and showed (this: )?(.*?)\.?$/.exec(note.replace(HERE, ""));
  if (!m) return null;
  return m[1] ? m[2] : "Nothing showed";
}
const sentence = (s: string) => { const t = s.trim().replace(/[.\s]+$/, ""); return t ? `${t[0].toUpperCase()}${t.slice(1)}.` : ""; };
const lower = (s: string) => (s[1] && s[1] === s[1].toUpperCase() && /[A-Z]/.test(s[1]) ? s : s[0].toLowerCase() + s.slice(1));
/** A note as one plain sentence: what the app did. */
export function plainNote(note: string): string {
  const shown = shownOf(note);
  if (shown) return sentence(shown);
  const n = note.replace(HERE, "");
  return SAID_NOW[n] ?? n;
}
/** What happened, in one short plain sentence: the page's headline for a finding. "“Undo”, then a reload: the words are gone." */
export function headlineOf(a: Pick<Attempt, "shape" | "words" | "note" | "retry">): string {
  const note = a.retry ? a.retry.note : a.note;
  const shown = shownOf(note);
  if (!shown) return plainNote(note);
  const button = /“[^”]+”/.exec(a.words)?.[0] ?? "";
  const lead = a.shape === "reload-midway" ? `${button || "The press"}, then a reload` : a.shape === "back-button" ? `${button || "The press"}, then Back`
    : a.shape === "double-submit" ? `${button || "The button"}, pressed twice` : "Then";
  // The first clause says it: "The words are gone: not on the board, …" → "the words are gone".
  const short = shown.split(/:\s/)[0].replace(/[.\s]+$/, "");
  return `${lead}: ${lower(short)}.`;
}
/** What the failing check promised, from its note ("…It promised “X” and showed…"), or null. */
export function promisedOf(note: string): string | null {
  return /\bbroke\. It promised “(.+?)” and showed\b/.exec(note)?.[1] ?? null;
}
/** A finding tried again after a fix, as two short lines. */
export function beforeAfter(a: Pick<Attempt, "note" | "retry">): { before: string; after: string } | null {
  return a.retry ? { before: plainNote(a.note), after: plainNote(a.retry.note) } : null;
}

/** The receipt as the window draws it: the same counts and lines as the text and the picture, from one place. */
export function receiptView(s: VandalState) {
  const c = receiptCounts(s);
  const order = ["broke", "look", "fixed"];
  const lines = s.attempts.filter((a) => statusOf(a) !== "held").map((a) => ({
    n: a.n, status: statusOf(a), again: !!a.retry && statusOf(a) !== "fixed", title: a.title, shape: a.shape, label: LABEL[a.shape], words: a.words, press: a.press ?? null, made: a.made ?? null, frame: a.frame ?? null,
    pressFrom: a.pressFrom ?? null, where: a.where ?? null, beforeStill: a.beforeStill ?? null, beforePress: a.beforePress ?? null, expected: promisedOf(a.retry ? a.retry.note : a.note),
    ...lineWords(a), headline: headlineOf(a), ...(beforeAfter(a) ?? {}),
    still: a.still ?? null, width: a.width ?? 0, height: a.height ?? 0, live: a.live ?? null, sent: !!a.sent,
  })).sort((x, y) => order.indexOf(x.status) - order.indexOf(y.status) || x.n - y.n);
  const h = heldLine(s);
  return { when: when(s.endedAt ?? s.startedAt), counts: c, countsLine: countsLine(c), damage: damageLine(c.broke, c.held + c.fixed), held: h ? `Held: ${h}.` : null, lines,
    // The page's words: the wink on its own, and each thing that held as one short line.
    closer: c.broke ? closer(c.broke, c.held + c.fixed) : "Vandal gave up.",
    heldLines: s.attempts.filter((a) => statusOf(a) === "held").map((a) => ({ n: a.n, shape: a.shape, label: LABEL[a.shape], title: a.title, note: plainNote(a.note) })),
    unsent: lines.filter((l) => l.status === "broke" && !l.sent).length, text: receiptText(s), files: s.receipt ?? null,
    host: s.host ?? null, provenance: provenance(s), leftRows: s.leftRows ? LEFT_ROWS : null, heldLabels: s.attempts.filter((a) => statusOf(a) === "held").map((a) => LABEL[a.shape]),
    post: { text: postText(s), x: xIntent(postText(s)) },
    designs: SHARE_DESIGNS.filter((k) => s.receipt?.share?.[k]).map((k) => ({ id: k, name: SHARE_NAMES[k], ...s.receipt!.share![k]! })) };
}

/** The receipt as plain text, for a bug report or a message: a till slip, 44 characters wide. */
export function receiptText(s: VandalState): string {
  const W = 44, rule = "-".repeat(W);
  const c = receiptCounts(s);
  const out = ["VANDAL", s.name, when(s.endedAt ?? s.startedAt), rule, countsLine(c), rule];
  const tag: Record<string, string> = { broke: "BROKE", look: "LOOK ", fixed: "FIXED" };
  const lines = s.attempts.filter((a) => statusOf(a) !== "held");
  const order = ["broke", "look", "fixed"];
  lines.sort((a, b) => order.indexOf(statusOf(a)) - order.indexOf(statusOf(b)) || a.n - b.n);
  for (const a of lines) {
    const st = statusOf(a);
    const w = lineWords(a);
    const body = [...wrap(`${a.words}.`, W - 7), ...(w.was ? wrap(w.was, W - 7) : []), ...wrap(w.note, W - 7), ...wrap(a.title, W - 7)];
    if (a.retry && st !== "fixed") out.push("STILL BROKEN");
    body.forEach((l, i) => out.push(`${i || (a.retry && st !== "fixed") ? "       " : `${tag[st]}  `}${l}`));
    out.push(rule);
  }
  const h = heldLine(s);
  if (h) { wrap(`Held: ${h}.`, W).forEach((l) => out.push(l)); out.push(rule); }
  out.push(...wrap(damageLine(c.broke, c.held + c.fixed), W));
  if (s.leftRows) out.push("", ...wrap(LEFT_ROWS, W));
  out.push("", ...wrap(provenance(s), W), "useretake.app");
  return out.join("\n") + "\n";
}

/** The receipt as a picture, the slip picked on the brand board (30 Dec 2026): a narrow slip
    with a torn edge, an ink bar on top, BROKE and HELD sections, TOTAL DAMAGE, the red BROKE stamp, and a
    mono line of where it was seen at the foot, with a small useretake.app. Each break keeps its screenshot,
    the press that did it bracketed. */
export function receiptHtml(s: VandalState, vroot: string): string {
  const v = receiptView(s);
  const esc = (x: string) => x.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]!));
  const pic = (rel?: string | null) => { try { return rel ? `data:image/png;base64,${fs.readFileSync(path.join(vroot, rel)).toString("base64")}` : ""; } catch { return ""; } };
  const c = v.counts;
  const brackets = (b: Box | null) => b ? `<i class="br" style="left:${(b.x * 100).toFixed(2)}%;top:${(b.y * 100).toFixed(2)}%;width:${(b.width * 100).toFixed(2)}%;height:${(b.height * 100).toFixed(2)}%"><b></b><b></b><b></b><b></b></i>` : "";
  const row = (l: typeof v.lines[number]) => {
    const src = l.status === "fixed" ? "" : pic(l.still);
    const made = (l.made ?? []).map((b) => `<i class="mk" style="left:${(b.x * 100).toFixed(2)}%;top:${(b.y * 100).toFixed(2)}%;width:${(b.width * 100).toFixed(2)}%;height:${(b.height * 100).toFixed(2)}%"></i>`).join("");
    return `<div class="brk"><div class="t"><b>${esc(l.label)}</b><span>${esc(l.note)}</span>${l.was ? `<span class="was">${esc(l.was)}</span>` : ""}</div>${src ? `<div class="pic"><img src="${src}">${made}${brackets(l.press)}</div>` : ""}</div>`;
  };
  const sec = (h: string, cls: string, ls: typeof v.lines) => ls.length ? `<h5 class="${cls}">${h}</h5>${ls.map(row).join("")}` : "";
  const broke = v.lines.filter((l) => l.status === "broke"), look = v.lines.filter((l) => l.status === "look"), fixed = v.lines.filter((l) => l.status === "fixed");
  return `<!doctype html><meta charset="utf-8"><style>${RECEIPT_CSS}</style>
  <div class="slip"><div class="bar"><span>VANDAL · DAMAGE RECEIPT</span><span>${c.tried} ${c.tried === 1 ? "TRY" : "TRIES"}</span></div>
  <div class="app">${esc(s.name)}</div><div class="meta">${esc([v.host, v.when].filter(Boolean).join(" · "))}</div><hr>
  <div class="score">Tried ${c.tried}<i>·</i><span class="h">Held ${c.held + c.fixed}</span><i>·</i><span class="b">Broke ${c.broke}</span></div><hr>
  ${sec("BROKE", "", broke)}${sec("WORTH A LOOK", "l", look)}${sec("FIXED", "h", fixed)}${v.heldLabels.length ? `<h5 class="h">HELD</h5><div class="held">${esc(v.heldLabels.join(" · "))}</div>` : ""}<hr>
  <div class="damage">${esc(v.damage)}</div>${c.broke ? `<div class="stamprow"><span class="stamp">BROKE ${c.broke}</span></div>` : ""}
  ${v.leftRows ? `<div class="note">${esc(v.leftRows)}</div>` : ""}<div class="foot">${esc(v.provenance)}</div><div class="foot faint">useretake.app</div></div>`;
}

/** The receipt picture's look: the slip picked on the brand board. */
const RECEIPT_CSS = `
  body{margin:0;background:#e9e6dd;font:12px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;color:#252720}
  .slip{width:380px;margin:24px auto;background:#fffefb;padding:24px 24px 38px;box-shadow:0 26px 50px -30px rgba(37,39,32,.55);
    -webkit-mask:linear-gradient(#000 0 0) top/100% calc(100% - 10px) no-repeat,conic-gradient(from -45deg at bottom,#0000,#000 1deg 89deg,#0000 90deg) bottom/16px 10px repeat-x}
  .bar{background:#252720;color:#fffefb;margin:-24px -24px 18px;padding:10px 24px;display:flex;justify-content:space-between;font-weight:700;font-size:11px;letter-spacing:.16em}
  .app{font:700 16px -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;letter-spacing:-.3px}
  .meta{color:#72736b;font-size:11px}
  hr{border:0;border-top:1px dashed #d4d3c9;margin:14px 0}
  .score{font-weight:600;font-size:14px}.score i{font-style:normal;color:#b3b2a7;padding:0 8px}.score .h{color:#5d6f48}.score .b{color:#b5432f}
  h5{margin:12px 0 8px;font-size:10.5px;letter-spacing:.14em;color:#b5432f}h5.h{color:#5d6f48}h5.l{color:#8a601e}
  .brk{margin:0 0 12px}.brk b{display:block;font-size:12px}.brk span{display:block;font-size:11.5px;color:#72736b}.brk .was{color:#b3b2a7}
  .pic{position:relative;margin-top:8px;border:1px solid #d4d3c9;border-radius:5px;overflow:hidden}.pic img{display:block;width:100%}
  .br{position:absolute;margin:-4px;padding:4px;box-sizing:content-box}
  .mk{position:absolute;box-sizing:border-box;border:1.5px solid rgba(181,67,47,.55);border-radius:3px}
  .br b{position:absolute;width:9px;height:9px;border:0 solid #8a601e}
  .br b:nth-child(1){left:0;top:0;border-width:2px 0 0 2px}.br b:nth-child(2){right:0;top:0;border-width:2px 2px 0 0}
  .br b:nth-child(3){right:0;bottom:0;border-width:0 2px 2px 0}.br b:nth-child(4){left:0;bottom:0;border-width:0 0 2px 2px}
  .held{color:#72736b;font-size:11.5px}
  .damage{margin-top:6px;font-weight:700;font-size:12.5px}
  .stamprow{display:flex;justify-content:flex-end;margin-top:14px}
  .stamp{color:#b5432f;border:3px solid currentColor;outline:1.5px solid currentColor;outline-offset:3px;border-radius:5px;padding:8px 14px 6px;font:800 22px/.9 "Avenir Next Condensed","DIN Condensed","Arial Narrow",sans-serif;letter-spacing:.06em;transform:rotate(-4deg)}
  .note{margin-top:12px;font-size:10.5px;color:#72736b}
  .foot{margin-top:16px;font-size:10.5px;color:#72736b;border-top:1px solid #e6e5dd;padding-top:10px}.foot.faint{margin-top:4px;border:0;padding:0;color:#b3b2a7}`;

/** The share picture's layout: one function. It gets the state, where the kept files are, the shape and the
    design (src/ext/vandal-share.ts has all five from the brand board), and returns the page drawn at that size. */
export const shareLayout = (s: VandalState, vroot: string, shape: ShareShape, design: ShareDesign = "stamped") => shareDesign(shareData(s, vroot), shape, design);

// ---------- sharing the receipt ----------

/** The worst break, for the share image: an error first, then one go making two, then a broken check; the
    first of those that has a screenshot. */
export function worstOf(s: Pick<VandalState, "attempts">): Attempt | null {
  const rank: Record<string, number> = { threw: 0, after: 1, fail: 2 };
  const broke = s.attempts.filter((a) => statusOf(a) === "broke" && a.still);
  return broke.sort((x, y) => (rank[x.moment ?? ""] ?? 3) - (rank[y.moment ?? ""] ?? 3) || x.n - y.n)[0] ?? null;
}

/** The post, in Gleb's voice, ready to edit before posting. */
export function postText(s: Pick<VandalState, "attempts" | "name">): string {
  const c = receiptCounts(s);
  const tries = `${c.tried} ${c.tried === 1 ? "try" : "tries"}`;
  return c.broke ? `Let Vandal loose on ${s.name}. ${tries}, ${c.broke} broke. ${closer(c.broke, c.held + c.fixed)}` : `Let Vandal loose on ${s.name}. ${tries}, nothing broke. Vandal gave up.`;
}

/** X's compose page with the post filled in (x.com/intent/tweet, its documented web intent). It carries
    text, never a picture: the window copies the image first and says to paste it. */
export const xIntent = (text: string) => `https://x.com/intent/tweet?text=${encodeURIComponent(text)}`;

/** What a share picture may show, from the run: what the receipt shows, nothing more. The worst break
    leads, with its kept screenshot (masks painted over); a break of the same test can be placed on it. */
export function shareData(s: VandalState, vroot: string): ShareData {
  const c = receiptCounts(s);
  const worst = worstOf(s);
  let pic = "";
  try { if (worst?.still) pic = `data:image/png;base64,${fs.readFileSync(path.join(vroot, worst.still)).toString("base64")}`; } catch { /* no picture */ }
  const broke = s.attempts.filter((a) => statusOf(a) === "broke").sort((a, b) => (a === worst ? -1 : b === worst ? 1 : a.n - b.n));
  const d = new Date(s.endedAt ?? s.startedAt);
  const when = isNaN(+d) ? "" : `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} · ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
  return {
    name: s.name, when, tried: c.tried, held: c.held + c.fixed, broke: c.broke,
    breaks: broke.map((a) => ({ label: LABEL[a.shape], note: lineWords(a).note, again: !!a.retry, press: a.press ?? null, onScreen: !!worst && a.journey === worst.journey })),
    made: worst?.made ?? [],
    heldLabels: s.attempts.filter((a) => statusOf(a) === "held").map((a) => LABEL[a.shape]),
    pic, aspect: worst?.width && worst.height ? worst.height / worst.width : 0.625, damage: damageLine(c.broke, c.held + c.fixed), closer: closer(c.broke, c.held + c.fixed),
  };
}

/** The receipt written beside the run: receipt.txt always, receipt.png when there is a browser to draw it. */
export async function writeReceipt(s: VandalState, vroot: string, browser: Browser | null): Promise<void> {
  if (s.phase === "refused" || !s.attempts.length) return;
  const dir = path.join(vroot, s.run);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "receipt.txt"), receiptText(s));
  s.receipt = { text: `${s.run}/receipt.txt`, image: null };
  if (!browser) return;
  const page = await browser.newPage({ viewport: { width: 428, height: 600 }, deviceScaleFactor: 2 });
  try {
    await page.setContent(receiptHtml(s, vroot), { waitUntil: "load" });
    await page.locator(".slip").screenshot({ path: path.join(dir, "receipt.png") });
    s.receipt.image = `${s.run}/receipt.png`;
  } finally { await page.close().catch(() => {}); }
  // The share pictures: every design, at the sizes X and Peerlist show. The person picks one when they share.
  const share: NonNullable<NonNullable<VandalState["receipt"]>["share"]> = {};
  for (const design of SHARE_DESIGNS) {
    const got: Partial<Record<ShareShape, string>> = {};
    for (const [shape, size] of Object.entries(SHARE_SIZES) as [ShareShape, { width: number; height: number }][]) {
      const p = await browser.newPage({ viewport: size, deviceScaleFactor: 1 });
      try {
        await p.setContent(shareLayout(s, vroot, shape, design), { waitUntil: "load" });
        await p.screenshot({ path: path.join(dir, `share-${design}-${shape}.png`), clip: { x: 0, y: 0, ...size } });
        got[shape] = `${s.run}/share-${design}-${shape}.png`;
      } finally { await p.close().catch(() => {}); }
    }
    if (got.landscape && got.portrait) share[design] = { landscape: got.landscape, portrait: got.portrait };
  }
  s.receipt.share = share;
}

/** What Vandal says it found, for the person and the agent: the receipt, with where its pictures are. */
/** `outRoot` given, each screenshot is said as a path a reader can open; else relative to the project's Vandal folder. */
export function describeState(s: VandalState, outRoot?: string): string[] {
  const near = (f: string) => { const r = path.relative(process.cwd(), f); return r && !r.startsWith("..") && !path.isAbsolute(r) ? r : f; };
  if (s.phase === "refused") return [s.nothing ? `Vandal tried nothing: ${s.refused}` : `Vandal didn't start: ${s.refused}`];
  const out = receiptText(s).trimEnd().split("\n");
  const pics = s.attempts.filter((a) => a.still && statusOf(a) !== "fixed" && statusOf(a) !== "held");
  if (pics.length) { out.push("", "[reproduced] Vandal did each of these for real. The screenshots:"); for (const a of pics) out.push(`  ${a.title} · ${a.shape}: ${outRoot && a.still ? near(path.join(vandalRoot(outRoot, s.project), a.still)) : a.still}`); }
  for (const k of s.skipped) out.push(`  · left alone: ${k.title} — ${k.why}`);
  if (s.problem) out.push("", s.problem);
  if (s.phase === "stopped") out.push("", "Stopped before the end.");
  out.push("", `Only on demos: ${Object.keys(ONLY_ON_DEMOS).join(", ")} (\`retake demo destroy\`).`);
  return out;
}

// ---------- after: sending to the agent, copying one ----------

/**
 * Send what broke to the agent the way Watch sends every note, on the same queue: a session of its own
 * under outputs/watch/ (each screenshot, and with one line the 2–3 seconds before it as its video), one note
 * per line in Vandal's words, and one fix request (writeFixRequest) for all of them. One line is Send to
 * agent; every unsent broken line is Fix all, as Spotted's Fix all sends its findings.
 */
export function sendVandal(o: { root: string; outRoot: string; project: string; ns?: number[] }): { session: string; request: string; md: string; sent: number } | { error: string } {
  const s = readState(o.outRoot, o.project);
  if (!s) return { error: "There is nothing from Vandal to send." };
  const all = !o.ns;
  const picked = all ? s.attempts.filter((a) => statusOf(a) === "broke" && !a.sent) : s.attempts.filter((a) => o.ns!.includes(a.n));
  if (!picked.length) return { error: all ? "Nothing broken is left to send." : "That one is no longer here." };
  if (picked.some((a) => statusOf(a) === "held" || statusOf(a) === "fixed")) return { error: "It held: there is nothing to fix." };
  if (picked.some((a) => a.sent)) return { error: "It is already with your agent." };
  const vroot = vandalRoot(o.outRoot, o.project);
  const watchRoot = path.join(o.outRoot, "watch");
  const base = (picked.length === 1 ? `vandal-${picked[0].shape}-${picked[0].journey}` : `vandal-${o.project}`).slice(0, 60).replace(/-+$/, "") + `-${stampOf(new Date()).toLowerCase()}`;
  let id = base;
  for (let i = 2; fs.existsSync(path.join(watchRoot, id)); i++) id = `${base}-${i}`;
  const dir = path.join(watchRoot, id);
  fs.mkdirSync(path.join(dir, "shots"), { recursive: true });
  const files = new Map(listJourneys(o.root).map((j) => [j.name, j.file]));
  const one = picked.length === 1 ? picked[0] : null;
  let video: string | null = null;
  const clip = one?.live?.clip ? path.join(vroot, one.live.clip) : null;
  if (clip && fs.existsSync(clip)) { fs.copyFileSync(clip, path.join(dir, "session.mp4")); video = "session.mp4"; }
  const file = one ? files.get(one.journey) : undefined;
  const at = new Date().toISOString();
  writeMeta(dir, { id, title: one ? `Vandal · ${one.title}` : `Vandal · ${s.name}: ${picked.length} things broke`, startedAt: s.startedAt, endedAt: s.endedAt ?? at, video, ...(file ? { journey: file } : {}) });
  const steps: StepRecord[] = [];
  writeFlagsIn(dir, []);
  const ns: number[] = [];
  picked.forEach((a, i) => {
    const shot = a.still && fs.existsSync(path.join(vroot, a.still)) ? `shots/vandal-${String(i + 1).padStart(2, "0")}.png` : null;
    if (shot) fs.copyFileSync(path.join(vroot, a.still!), path.join(dir, shot));
    const ms = Math.round(a.live?.ms ?? 0);
    const note = a.retry ? a.retry.note : a.note;
    steps.push({ n: i + 1, scenario: a.title, intent: a.words, expect: "The app takes it", result: "fail", note, startedAt: a.at, endedAt: a.at, t: 0, tEnd: ms, url: "", screenshot: shot });
    const f = files.get(a.journey);
    const lines = [
      `${a.words}, it broke: ${note}`,
      `The test it bent: ${a.title}${f ? ` (${path.relative(o.root, f)})` : ""}. Its steps, with one change: ${CHANGE[a.shape]}.`,
      `How Vandal knows: it did this for real [reproduced]; the screenshot is the moment it broke${one && video ? ", the session's video the 2–3 seconds before it" : ""}.`,
      ...(a.retry ? ["It was tried again after a fix, and it still broke."] : []),
    ];
    ns.push(appendFlag(dir, { kind: "note", step: i + 1, time: one ? ms / 1000 : 0, at, note: lines.join("\n"), screenshot: shot, url: "", source: "vandal" }).n);
  });
  writeSteps(dir, steps);
  const sent = writeFixRequest(dir, { only: ns, extra: { vandal: { project: o.project, all, lines: picked.map((a) => ({ n: a.n, shape: a.shape, journey: a.journey })) } } });
  if (!sent) return { error: "It could not be sent." };
  writeReport(dir);
  for (const a of picked) a.sent = { session: id, request: sent.name };
  writeJson(stateFile(o.outRoot, o.project), s);
  return { session: id, request: sent.name, md: sent.md, sent: picked.length };
}
export const sendToAgent = (o: { root: string; outRoot: string; project: string; n: number }) => sendVandal({ ...o, ns: [o.n] });
export const fixAll = (o: { root: string; outRoot: string; project: string }) => sendVandal(o);

/** What each shape changes in the test's own steps, for the agent. */
const CHANGE: Record<JourneyShape, string> = {
  "double-submit": "the press that commits is made twice, fast",
  "reload-midway": "the page is reloaded 0.4 s after the press that commits",
  "back-button": "Back is pressed once the test has finished",
  "long-input": "every text field gets 540 characters with no spaces",
  "awkward-input": `every text field gets ${JSON.stringify(WEIRD)}`,
  "impatient": "every press is made without waiting for the button to be ready",
};

/** Copy as clip: the live screenshot's clip on this Mac's clipboard, as a file you can paste. */
export function copyClip(o: { outRoot: string; project: string; n: number }): Promise<{ ok: true } | { error: string }> {
  const s = readState(o.outRoot, o.project);
  const a = s?.attempts.find((x) => x.n === o.n);
  const clip = a?.live?.clip ? path.join(vandalRoot(o.outRoot, o.project), a.live.clip) : null;
  if (!clip || !fs.existsSync(clip)) return Promise.resolve({ error: "There is no clip for that one." });
  if (process.platform !== "darwin") return Promise.resolve({ error: "Copying a clip works on a Mac." });
  return new Promise((ok) => execFile("osascript", ["-e", `set the clipboard to (POSIX file ${JSON.stringify(clip)})`], { timeout: 5000 }, (e) => ok(e ? { error: "It could not be copied." } : { ok: true })));
}
