/**
 * Watch mode in the window.
 *
 * A test script (src/watch.ts) registers a session here, streams the live
 * picture in, and reports each step. The person watches /watch/<id>, picks
 * the pace, and flags what looks unclear. Their flags are written straight
 * into the session folder, so nothing depends on the script surviving, and
 * a finished session plays back from its video on the same screen.
 *
 *   GET  /watch                      the newest live session, or the list
 *   GET  /watch/<id>                 one session: live, or replay
 *   GET  /watch-files/<id>/<file>    its video and screenshots
 *   GET  /api/watch/where            where sessions go, and the chosen speed
 *   GET  /api/watch/sessions         every session, newest first
 *   POST /api/watch/sessions         a script starts one
 *   POST /api/watch/speed            Play or Pause: "watch" plays, "step" stops at the next step
 *   GET  /api/watch/<id>             its state
 *   GET  /api/watch/<id>/stream      SSE: its state, whenever it changes
 *   GET  /api/watch/<id>/live.mjpg   the live picture
 *   POST /api/watch/<id>/frame       a script's newest frame
 *   POST /api/watch/<id>/event       a script's step, result, end…
 *   GET  /api/watch/<id>/wait        a script waits for the person's pace
 *   POST /api/watch/<id>/next        the person presses Next
 *   POST /api/watch/<id>/hold        the person is writing a note
 *   POST /api/watch/<id>/flag        Unclear, or a note, at a moment
 *   POST /api/watch/<id>/note        the words for a flag
 *   POST /api/watch/<id>/fix         send the notes to be fixed (after 10 s)
 *   POST /api/watch/<id>/fix/undo    …unless taken back
 *   POST /api/watch/<id>/flag/remove a note taken back (Undo after "Tell your agent")
 *
 * Journeys (src/watch/journey-store.ts):
 *
 *   GET  /watch/j/<name>                      a changed or failed journey, at its moment
 *   GET  /watch/run                           the run: every journey of the project, one after another
 *   GET  /watch/sessions                      every session, newest first
 *   GET  /watch-journey/<name>/<file>         the accepted run's pictures
 *   GET  /api/watch/journeys[?project=]       one project: its sentence (story), its journeys, the run in order
 *   GET  /api/watch/order?journey=|session=   where one sits in its project's order, and what comes next
 *   POST /api/watch/run                       { project }: run its journeys now
 *   POST /api/watch/journeys/<name>/try       do it yourself: a browser opens with the guide (retake watch try --next)
 *   GET  /api/watch/try                       the test being done by hand now, if any, and the ones done in this go
 *   POST /api/watch/share                     { what, notes }: the page to send someone, and its local link
 *   GET  /api/watch/journeys/<name>           one journey: its last run and the moment
 *   POST /api/watch/journeys/<name>/accept    the last run is the new normal
 *   POST /api/watch/expected                  { project | journey }: every difference there becomes its normal
 *   GET  /api/watch/spotted?project=          what was spotted in the interface, grouped by kind (src/watch/spotted.ts)
 *   POST /api/watch/spotted/dismiss           { project, sig }: Not an issue, for good
 *   POST /api/watch/spotted/send              { project, sig }: Send to agent, as the person's fix request
 *   POST /api/watch/spotted/all               { project }: Fix all, once the person confirmed: every finding in one fix request
 *
 * Adding an app (src/watch/suggest.ts) and the safety gate (src/watch/spaces.ts):
 *
 *   GET  /watch/add                           the address, then the proposals
 *   POST /api/watch/suggest                   { url }: look around it, propose journeys
 *   GET  /api/watch/suggest/<job>             where that stands
 *   POST /api/watch/suggest/<job>/continue    after the sign-in was saved, or { skip: true }
 *   POST /api/watch/suggest/<job>/add         { pick }: each runs once; only a pass is added
 *   POST /api/watch/spaces                    { url, test }: the person's answer, asked once
 *
 * To approve (src/ui/approve-routes.ts) has its own page, /watch/approve; the project screen only counts
 * what waits there (`toApprove` in /api/watch/journeys).
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ffmpegBin } from "../media-bin.js";
import {
  appendFlag, isSpeed, queueStatus, readFlagsIn, readMeta, readSteps, requestTimelines, runFix, safeId, stepAt, unsent, updateFlag, writeFlagsIn,
  writeFixRequest, writeReport, type FlagRecord, type RequestTimeline, type Speed,
} from "../watch/session.js";
import { acceptLast, baselineDir, emptyScreen, journeyNameOk, journeyStates, landedShot, listJourneys, momentOf, plainWords, problemOf, readBaseline, readLast, readSnapshots, shortDate, summaryLine, TRIED_BY_HAND, TRIED_BY_RETAKE, TRIED_RE, whenWord, type RunRecord } from "../watch/journey-store.js";
import { describeChange, maskEmails, shownStep } from "../watch/compare.js";
import { groupName, siteName as siteNameOf } from "../watch/names.js";
import { listProjects, projectFolder, projectForSite, projectOfJourney } from "../watch/projects.js";
import { fixedOf, outageOf, passedAfter, stepsOf } from "../watch/outcome.js";
import { readRuns, type Baseline } from "../watch/journey-store.js";
import { fixOf } from "../watch/share.js";
import type { Snapshot } from "../watch/compare.js";
import { aboutTime, chapterOf, checkedLine, declaredChapters, nextTryName, readsFirst, runOrder, videoSeconds, watchSeconds } from "../watch/run.js";
import { readSchedule } from "../schedule.js";
import { changedBoxes, fewMarks, tellStory } from "../watch/story.js";
import { waitingCount } from "./approve-routes.js";
import { KIND_WORDS, NOTHING, cropOf, dismiss, homeSession, markedCrop, readSpotState, requestNote, sendAllSpotted, sentAllLine, spotProjectCached, spottedLine, writeSpotState, type Finding } from "../watch/spotted.js";
import { groupByApp, nightlyOnlyLine, outcomeWords, ranLine, readLastRun, readProgress } from "../watch/deploys.js";
import { alreadyWatched, gate, journeyMeta, markSpace, originOf, spaceAnswer, spaceQuestion, withScheme } from "../watch/spaces.js";
import type { Added, Exploration, Suggestion } from "../watch/suggest.js";
import { hasLogin, siteOf } from "../logins.js";
import { adoptStart, projectOrigin, readAttempt, readStart, rememberStart, startable, startLogFile } from "../watch/app-start.js";
import { startOffer } from "../appserver.js";
import { foldCalls, readCalls } from "../activity-log.js";
import { getItem, mediaPath } from "../approve/store.js";
import { plainError } from "../plain-error.js";
import { ONE_MORE_DOWNLOAD, browserPart, fetchProgress } from "../browser-home.js";

/** Vandal's last run in a project, read off disk (its own module is a plug-in this one does not load). */
const vandalRootOf = (out: string, project: string) => path.join(out, "vandal", project);
function readVandal(out: string, project: string): { run?: string; receipt?: { image?: string | null }; now?: { session?: string | null } | null } | null {
  if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(project)) return null;
  try { return JSON.parse(fs.readFileSync(path.join(vandalRootOf(out, project), "state.json"), "utf8")); } catch { return null; }
}

/** Looking around an app and adding its journeys: minutes, so it runs on its
    own and the window asks where it stands. */
type SuggestJob = {
  id: string; url: string; origin: string; host: string;
  phase: "exploring" | "signin" | "ready" | "adding" | "done" | "error";
  /** What it is doing, in a line, while it works. */
  line: string;
  /** How far it has got: pages looked at; while adding, which test of how many is on its first run. */
  pages?: number; choosing?: boolean; adding?: { n: number; total: number; title: string; since?: number };
  /** A test being written from the person's own words, and why the last one could not be. */
  describing?: boolean; describeError?: string | null;
  exploration: Exploration | null;
  suggestion: Suggestion | null;
  signInError: string | null;
  results: Added[] | null;
  /** The project the picked tests go into, once Add was pressed: the window goes there when they are in. */
  addedTo?: { id: string; name: string } | null;
  error: string | null;
  at: number;
};

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The AI set up on this Mac that suggestions and new tests use, in plain words; null when there is none.
    Read once a minute: it is what `describe` uses, by the same rule. A coding agent that is there but not
    signed in is not an AI anyone can use: it is named apart (`aiSignIn`), so the window can say so and
    offer its sign-in, rather than claim an AI that will not answer. */
let aiCached: { name: string | null; signIn: "claude-code" | "codex" | null; at: number } | null = null;
let aiLoading = false;
const AI_WORDS: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", groq: "Groq", mistral: "Mistral", local: "The local model" };
/** Is this coding agent signed in? Asked of the agent itself, off the window's thread. */
const agentSignedIn = (provider: "claude-code" | "codex", bin: string) => new Promise<boolean>((done) => {
  const args = provider === "claude-code" ? ["auth", "status"] : ["login", "status"];
  execFile(bin, args, { timeout: 10_000, encoding: "utf8" }, (_e, out) => {
    const said = String(out || "");
    if (provider === "claude-code") { try { done(JSON.parse(said).loggedIn === true); } catch { done(false); } }
    else done(/^\s*logged in/im.test(said));
  });
});
function refreshAi(): void {
  if (aiLoading || (aiCached && Date.now() - aiCached.at < 60_000)) return;
  aiLoading = true;
  void import("../describe.js").then(async (m) => {
    const p = m.pickProvider();
    const cli = p && (p.name === "claude-code" || p.name === "codex") ? p.name : null;
    const ok = !cli || (await agentSignedIn(cli as "claude-code" | "codex", p!.baseUrl));
    aiCached = { name: p && ok ? AI_WORDS[p.name] ?? p.name : null, signIn: cli && !ok ? (cli as "claude-code" | "codex") : null, at: Date.now() };
  }).catch(() => { aiCached = { name: null, signIn: null, at: Date.now() }; }).finally(() => { aiLoading = false; });
}
/** undefined while it is still being found out: the window then names nothing rather than guess. */
function aiName(): string | null | undefined { refreshAi(); return aiCached ? aiCached.name : undefined; }
/** The coding agent that is here but signed out, when that is why there is no AI. */
function aiSignIn(): "claude-code" | "codex" | null { refreshAi(); return aiCached ? aiCached.signIn : null; }
/** Signed in just now: ask again at once rather than in a minute. */
export function forgetAi(): void { aiCached = null; }
export const FIX_UNDO_MS = 10_000;
/** A script that has said nothing for this long has died without ending. */
const GONE_MS = 45_000;
const alive = (l: { ended: boolean; lastSeen: number } | undefined) => !!l && !l.ended && Date.now() - l.lastSeen < GONE_MS;

type Live = {
  id: string;
  dir: string;
  title: string;
  startedAt: number;
  frame: Buffer | null;
  url: string;
  scenario: string | null;
  next: number;
  hold: boolean;
  waiting: boolean;
  ended: boolean;
  fix: { repo: string; command: string } | null;
  mjpeg: Set<http.ServerResponse>;
  /** Re-sends the newest frame: Chrome shows a part only once the next one
      begins, so a screen that has gone still would sit one frame behind. */
  echo: NodeJS.Timeout | null;
  waiters: Set<() => void>;
  lastSeen: number;
};
type PendingFix = { timer: NodeJS.Timeout; sendAt: number; notes: number };

export type WatchDeps = {
  root: string;
  outRoot: () => string;
  token: string;
  /** Tell the activity feed: anybody watching it can pick the fix up. */
  activity: (type: string, data: unknown) => void;
  /** The window's port, so a run it starts shows up in it. */
  port?: number;
};

/** What the list shows of a journey that needs a look: a picture of the
    moment, when it says something (not for a missing sign-in), one plain
    line on what is wrong, and when. A failure for want of a sign-in names
    the site, so the list can put every journey that needs it on one card. */
/** A journey at a glance, as shown: an e-mail address in why it failed or changed is never on screen. */
function glance(last: RunRecord | null) { const g = glanceOf(last); return { ...g, reason: g.reason && maskEmails(g.reason) }; }
function glanceOf(last: RunRecord | null): { thumb: string | null; reason: string | null; when: string | null; signIn: string | null; site: string | null } {
  const none = { thumb: null, reason: null, when: null, signIn: null, site: null };
  if (!last?.dir || !fs.existsSync(last.dir)) return none;
  const when = whenWord(last.at);
  if (last.status !== "failed" && last.status !== "changed") return { ...none, when };
  const steps = readSteps(last.dir);
  const file = (rel: string | null | undefined) => rel && fs.existsSync(path.join(last.dir, rel)) ? `/watch-files/${last.session}/${rel}` : null;
  const lower = (t: string) => t.replace(/^\p{Lu}(?!\p{Lu})/u, (c) => c.toLowerCase());
  if (last.status === "failed") {
    const f = steps.find((s) => s.result === "fail");
    const p = problemOf((f?.note || last.error || "").trim());
    if (p.signIn) return { thumb: null, reason: p.broke, when, signIn: p.signIn, site: new URL(p.signIn).host };
    return { thumb: file(f?.screenshot), reason: f ? `“${f.intent}” failed${p.broke ? `: ${lower(p.broke)}` : "."}` : p.broke || "It did not finish.", when, signIn: null, site: null };
  }
  const c = last.changes[0];
  if (!c) return { ...none, when };
  return { thumb: file(c.after) ?? file(steps.find((s) => s.n === c.n)?.screenshot), reason: `“${c.intent}”: ${lower(describeChange(c))}.`, when, signIn: null, site: null };
}

/** Where a test's replay opens: two steps before the one that broke or changed (signing in folded away), else
    past the sign-in; and the still of the screen there (the kept result of the step before), shown from the first
    paint while the video loads. The window works out the same itself once it has the steps. */
function openOf(dir: string, session: string, steps: { n: number; intent: string; result: string | null; t: number; screenshot: string | null }[], problem: number | null): { from: number; still: string | null } | null {
  const lead: typeof steps = [];
  for (const y of steps) { if (/^sign(?:ed)?[ -]?in\b/i.test(y.intent) && y.result === "pass" && y.n !== problem) lead.push(y); else break; }
  const folded = lead.length && lead.length < steps.length ? lead : [];
  const shown = steps.filter((y) => !folded.includes(y));
  const mi = problem !== null ? shown.findIndex((y) => y.n === problem) : -1;
  const first = mi >= 0 ? shown[Math.max(0, mi - 2)] : shown[0];
  if (!first) return null;
  const from = problem !== null || folded.length ? Math.max(0, first.t / 1000 - 0.3) : 0;
  const before = steps.filter((y) => y.n < first.n).at(-1);
  const snap = before ? `snapshots/step-${String(before.n).padStart(2, "0")}.png` : null;
  const rel = snap && fs.existsSync(path.join(dir, snap)) ? snap : before?.screenshot && fs.existsSync(path.join(dir, before.screenshot)) ? before.screenshot : first.screenshot && !before && fs.existsSync(path.join(dir, first.screenshot)) ? first.screenshot : null;
  return { from, still: rel ? `/watch-files/${session}/${rel}` : null };
}

/** A JSON file, or null. */
const readJsonFile = <T>(f: string): T | null => { try { return JSON.parse(fs.readFileSync(f, "utf8")) as T; } catch { return null; } };

/** The moment a test's replay stops on, and what it marks there: the step that broke or first looks
    different, where it ends on the video's clock, the one sentence that says what is wrong, and the boxes
    (shares of the frame) around what it is about. A changed line is boxed where it is now; a failure is
    boxed on what was there in the normal and is gone, else on the line its check is about. No box when
    none is known: nothing is ever guessed. Null for a run with nothing wrong, or none recorded. */
export type Mark = { n: number; t: number; tEnd: number | null; kind: "fail" | "chg"; words: string; boxes: Box[]; outage?: boolean;
  /** Where the frame's own words are (shares), so the sentence is placed where it covers none. */
  lines?: Box[] };
const linesOf = (snap: Snapshot | undefined): Box[] => (snap?.items ?? []).flatMap((it) => it?.box ? [it.box] : []).slice(0, 160);
function markOf(last: RunRecord | null, baseline: Baseline | null): Mark | null {
  if (!last?.dir || !fs.existsSync(last.dir) || (last.status !== "failed" && last.status !== "changed")) return null;
  const steps = readSteps(last.dir), snaps = readSnapshots(last.dir);
  const cap = (t: string) => t ? t[0].toUpperCase() + t.slice(1) : t;
  const full = (t: string) => maskEmails(cap(t.trim()).replace(/([^.!?…”"])$/, "$1."));
  if (last.status === "changed") {
    const c = last.changes[0];
    const st = c ? steps.find((x) => x.n === c.n) : undefined;
    if (!c || !st) return null;
    const after = snaps.find((x) => x.n === c.n && x.shot === c.after) ?? snaps.find((x) => x.n === c.n);
    return { n: c.n, t: st.t, tEnd: st.tEnd, kind: "chg", words: full(describeChange(c)), boxes: fewMarks(changedBoxes(after, c)).boxes, lines: linesOf(after) };
  }
  const f = steps.find((x) => x.result === "fail");
  if (!f) return null;
  const p = problemOf((f.note || last.error || "").trim());
  const after = snaps.find((x) => x.n === f.n);
  // The app could not be reached: the frame is empty, and there is nothing in it to box.
  if (!after || !after.text.some((t) => t.trim())) return { n: f.n, t: f.t, tEnd: f.tEnd, kind: "fail", words: full(p.broke || "It broke here."), boxes: [], outage: true };
  const norm = (t: string) => t.replace(/\s+/g, " ").trim();
  const boxOf = (snap: Snapshot, i: number) => snap.items?.[i]?.box ?? null;
  // Gone since the normal: where it was then.
  const was = baseline?.steps.find((x) => x.intent === f.intent) ?? baseline?.steps.find((x) => x.n === f.n);
  const now = new Set(after.text.map(norm));
  const gone: Box[] = was ? was.text.flatMap((t, i) => !now.has(norm(t)) && boxOf(was, i) ? [boxOf(was, i)!] : []).slice(0, 3) : [];
  // Else the line its check is about: the one sharing the most words, a number among them, with what it says.
  let about: Box[] = [];
  if (!gone.length) {
    const words = (t: string) => new Set(norm(t).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 || /^\d+$/.test(w)));
    const said = words(`${f.note} ${f.expect ?? ""}`);
    let best = -1, bestScore = 0;
    after.text.forEach((t, i) => {
      if (!boxOf(after, i) || norm(t).length > 80) return;
      const w = [...words(t)].filter((x) => said.has(x));
      const score = w.length + (w.some((x) => /^\d+$/.test(x)) ? 1 : 0);
      if (w.length >= 2 && score > bestScore) { best = i; bestScore = score; }
    });
    if (best >= 0) about = [boxOf(after, best)!];
  }
  return { n: f.n, t: f.t, tEnd: f.tEnd, kind: "fail", words: full(p.broke || "It broke here."), boxes: fewMarks(gone.length ? gone : about).boxes, lines: linesOf(after) };
}

/** A picture's size, read from its header: PNG or JPEG. */
function picSize(file: string): { width: number; height: number } | null {
  try {
    // The size sits in the header: read only the start of the file, never the whole picture.
    const fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(65536);
    const got = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    const b = buf.subarray(0, got);
    if (b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
    for (let i = 2; i < b.length - 9;) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1], len = b.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
      i += 2 + len;
    }
  } catch { /* no picture */ }
  return null;
}
type Box = { x: number; y: number; width: number; height: number };
/** A row's picture: a real frame from the run, and the frames nearest it to fall back on if it will not load. */
export type Pic = { src: string; width: number; height: number; boxes: Box[]; mark: "fail" | "changed" | null; alts?: string[];
  /** Changes on it left unmarked, past the one or two drawn (fewMarks). */
  more?: number };
const frameOk = (dir: string, rel: string | null | undefined): rel is string => !!rel && !rel.startsWith(".") && /^(?:shots\/|snapshots\/)?[A-Za-z0-9._-]+$/.test(rel) && fs.existsSync(path.join(dir, rel));
/** The frames of a session that exist, nearest to step `n` first (an earlier one before a later one at the same distance). */
function nearestFrames(dir: string, steps: { n: number; screenshot: string | null }[], n: number): string[] {
  return steps.filter((s) => frameOk(dir, s.screenshot)).sort((a, b) => Math.abs(a.n - n) - Math.abs(b.n - n) || a.n - b.n).map((s) => s.screenshot!);
}
const picOf = (dir: string, id: string, rel: string, rest: string[], boxes0: Box[], mark: Pic["mark"]): Pic => ({
  // One outline round what overlaps, the one or two that matter, never a stack (fewMarks).
  // (up to four here; the window draws at most two, merged again at the size it shows them)
  ...(() => { const f = fewMarks(boxes0, 4); return { boxes: f.boxes, ...(f.more ? { more: f.more } : {}) }; })(),
  src: `/watch-files/${id}/${rel}`, ...(picSize(path.join(dir, rel)) ?? { width: 1280, height: 800 }), mark,
  alts: rest.filter((r) => r !== rel).slice(0, 3).map((r) => `/watch-files/${id}/${r}`),
});
/** A real frame of a session: the step that failed, else where the test landed (its last step's screen
    once that step had done its work: after "Sign in", the page signing in leads to, never the form);
    when that has no frame, the nearest one that exists. */
function sessionPic(dir: string, id: string, steps = readSteps(dir)): Pic | null {
  if (!steps.length) return null;
  const failed = steps.find((s) => s.result === "fail");
  const want = failed ?? steps[steps.length - 1];
  const frames = nearestFrames(dir, steps, want.n);
  const landed = failed ? null : landedShot(dir, steps);
  if (landed && frameOk(dir, landed)) return picOf(dir, id, landed, frames, [], null);
  // The step that failed, as it looked when it failed (its own picture is from when it began: often the
  // page before, a sign-in form where the broken save should be).
  const broke = failed ? readSnapshots(dir).find((x) => x.n === failed.n && !emptyScreen(x)) : null;
  if (broke && frameOk(dir, broke.shot)) return picOf(dir, id, broke.shot, frames, [], "fail");
  if (!frames.length) return null;
  return picOf(dir, id, frames[0], frames, [], failed ? "fail" : null);
}
/** A journey's picture: the failed or changed step's own screenshot, with Retake's boxes where it has them; otherwise the last step's.
    Boxes go only on the changed step's own frame: on another they would mark the wrong place. */
function journeyPic(last: RunRecord | null): Pic | null {
  if (!last?.dir || !fs.existsSync(last.dir)) return null;
  const steps = readSteps(last.dir);
  if (last.status === "changed" && last.changes[0]) {
    const c = last.changes[0];
    const own = frameOk(last.dir, c.after) ? c.after : steps.find((s) => s.n === c.n)?.screenshot ?? null;
    const near = nearestFrames(last.dir, steps, c.n);
    if (frameOk(last.dir, own)) {
      const snaps = readSnapshots(last.dir);
      const after = snaps.find((s) => s.n === c.n && s.shot === c.after) ?? snaps.find((s) => s.n === c.n);
      return picOf(last.dir, last.session, own, near, changedBoxes(after, c), "changed");
    }
    if (near.length) return picOf(last.dir, last.session, near[0], near, [], "changed");
  }
  return sessionPic(last.dir, last.session, steps);
}

/** What a journey checks, in its own words: the line Watch writes at the top of a journey it adds
    ("// Sign in: Signs in with the test account."). Null when it has none: nothing is made up, and its
    steps are not a description (the same "Sign in as …, then …" on every card is only noise). */
export function aboutOf(file: string | undefined): string | null {
  try {
    const first = file ? fs.readFileSync(file, "utf8").split("\n").find((l) => l.trim()) ?? "" : "";
    const m = /^\/\/\s*[^:]{1,80}:\s*(.{4,200}?)\.?\s*$/.exec(first.trim());
    if (m) return m[1].replace(/^./, (c) => c.toUpperCase()) + ".";
  } catch { /* no file: nothing */ }
  return null;
}

/** A time on today's clock, as the window says it: "16:40". */
const hmOf = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

export function watchRoutes(deps: WatchDeps) {
  const live = new Map<string, Live>();
  const watchers = new Map<string, Set<(state: unknown) => void>>();
  const fixes = new Map<string, PendingFix>();
  const lastFix = new Map<string, { name: string; notes: number; at: number }>();
  const locks = new Map<string, Promise<unknown>>();
  const jobs = new Map<string, SuggestJob>();
  let running: import("node:child_process").ChildProcess | null = null;
  /** How each project's app starts, as found from its folder and said on the screen, until Start it keeps it. */
  const found = new Map<string, { dir: string; command: string; url: string }>();
  // One test done by hand at a time: it is a person at one browser.
  let trying: import("node:child_process").ChildProcess | null = null;
  /** The test the person is on in that browser (it follows Next on the card), and the ones done since it opened. */
  let tryingNow: string | null = null;
  let tried: string[] = [];
  let tryingSince = 0;

  /** The journey a session is the last run of, if any. */
  const journeyOfSession = (session: string) => journeyStates(deps.root).find((j) => j.session === session)?.name ?? null;
  const projectOfSession = (session: string) => { const j = journeyOfSession(session); return j ? projectOfJourney(listProjects(deps.root), j)?.id ?? null : null; };

  /** Journey titles to names, kept a moment: the sessions list asks once per session. */
  let titlesAt = 0, titles = new Map<string, string>();
  const journeyTitles = () => {
    if (Date.now() - titlesAt > 3000) { titles = new Map(journeyStates(deps.root).map((j) => [j.title, j.name])); titlesAt = Date.now(); }
    return titles;
  };
  /** The journey a session folder ran: its journey.json, else (a test tried by hand) the journey with its title. */
  function journeyOfDir(dir: string): string | null {
    try { const j = JSON.parse(fs.readFileSync(path.join(dir, "journey.json"), "utf8")) as { journey?: string }; if (j?.journey) return String(j.journey); } catch { /* none */ }
    const meta = readMeta(dir);
    // A test tried by hand keeps its journey's file in its record: its name, even before it has ever run.
    const f = meta?.journey ? path.basename(meta.journey).replace(/\.(mjs|js)$/, "") : null;
    if (f && journeyNameOk(f) && listJourneys(deps.root).some((j) => j.name === f)) return f;
    const t = meta?.title?.replace(TRIED_RE, "");
    return t ? journeyTitles().get(t) ?? null : null;
  }
  /** A picture a note points at, when it is in its session's folder. */
  const notePic = (id: string, file: string | null | undefined): Pic | null => {
    const rel = file ? /(?:^|\/)((?:shots|snapshots)\/[A-Za-z0-9._-]+)$/.exec(file)?.[1] : null;
    const dir = dirFor(id);
    if (!rel || !dir || !fs.existsSync(path.join(dir, rel))) return null;
    return { src: `/watch-files/${id}/${rel}`, ...(picSize(path.join(dir, rel)) ?? { width: 1280, height: 800 }), boxes: [], mark: null };
  };
  const clockSec = (t: string | null | undefined) => { const m = /^(\d+):(\d{2})$/.exec(String(t ?? "")); return m ? +m[1] * 60 + +m[2] : null; };
  /** One request sent to the agent, as the window shows it: what it is about in a line, its four steps, its pictures and places. */
  function requestView(t: RequestTimeline, spotTitles?: Map<string, string>) {
    const id = path.basename(t.dir);
    const dir = dirFor(id);
    if (!dir) return null;
    type Note = { note?: string; kind?: string; time?: string; at?: string; url?: string; screenshot?: string | null; step?: { n: number; intent: string } | null };
    let brief: { title?: string; at?: string; notes?: Note[]; spotted?: { project?: string; all?: boolean }; vandal?: { project?: string } } = {};
    try { brief = JSON.parse(fs.readFileSync(path.join(dir, `${t.request}.json`), "utf8")); } catch { /* the queue line alone */ }
    const notes = brief.notes ?? [];
    const journey = journeyOfDir(dir);
    const project = brief.spotted?.project ?? brief.vandal?.project ?? (journey ? projectOfJourney(listProjects(deps.root), journey)?.id ?? null : null);
    const sessionTitle = maskEmails(brief.title ?? readMeta(dir)?.title ?? id);
    const firstLine = (s: string) => { const m = /^(.+?[.!?])(\s|$)/.exec(s); return (m ? m[1] : s).replace(/\.$/, ""); };
    const said = (n: Note) => {
      const x = n.note?.trim() ?? "";
      const told = /^Step \d+, “(.+?)”, (failed|looks different)/.exec(x);
      // Named by its test, so two requests about the same step of two tests never read the same.
      const test = sessionTitle.replace(TRIED_RE, "");
      if (told) return test && test !== told[1] ? `“${test}” ${told[2] === "failed" ? "failed at" : "looks different at"} “${told[1]}”` : `“${told[1]}” ${told[2]}`;
      if (x) return firstLine(x);
      return n.step ? `Unclear at “${n.step.intent}”` : "Unclear";
    };
    const spotTitle = spotTitles?.get(`${id}#${t.request}`) ?? null;
    const what = brief.spotted?.all ? `All ${notes.length} things Watch spotted` : spotTitle ?? (notes.length === 1 ? said(notes[0]) : notes.length ? `${notes.length} notes on “${sessionTitle.replace(TRIED_RE, "")}”` : sessionTitle);
    const places = notes.map((n) => ({ text: maskEmails(said(n)), step: n.step?.n ?? null, intent: n.step ? maskEmails(n.step.intent) : null, time: n.time ?? null, href: fs.existsSync(path.join(dir, "session.json")) ? `/watch/${id}${clockSec(n.time) !== null ? `?t=${clockSec(n.time)}` : ""}` : null, pic: notePic(id, n.screenshot) }));
    return {
      session: id, request: t.request, what: maskEmails(what), sessionTitle, journey, project, notes: t.notes || notes.length, state: t.state,
      times: [t.times[0] ?? brief.at ?? null, ...t.times.slice(1)], pr: t.pr, spotted: !!brief.spotted || !!spotTitle, vandal: !!brief.vandal,
      pic: places.find((x) => x.pic)?.pic ?? (journey ? journeyPic(readLast(deps.root, journey)) : null),
      href: `/watch/request?s=${encodeURIComponent(id)}&r=${encodeURIComponent(t.request)}`, places,
    };
  }
  /** The requests of a project, newest first, and which finding each single one was. */
  function requestsOf(project: string | null) {
    const pr = listProjects(deps.root).find((x) => x.id === project) ?? null;
    const spotTitles = new Map<string, string>();
    if (pr) {
      try {
        const st = readSpotState(deps.root), fs2 = spotProjectCached(deps.root, pr).findings;
        for (const [sig, v] of Object.entries(st.sent)) { const f = fs2.find((x) => x.sig === sig); if (f && v && typeof v === "object" && "session" in v && "request" in v) spotTitles.set(`${v.session}#${v.request}`, f.title); }
      } catch { /* none spotted */ }
    }
    // A request about a test that passes again since it was saved is fixed, whoever fixed it: it says so, and
    // never sits open above the passing run.
    const passesAgain = (r: NonNullable<ReturnType<typeof requestView>>) => {
      // What Vandal broke happens off the test's happy path: the test passing again says nothing about it.
      if (r.state === "fixed" || !r.journey || !r.times[0] || r.vandal) return r;
      // Passed at any run after it was saved: answered, even if a later outage stopped it again.
      const since = passedAfter(deps.root, r.journey, r.times[0]);
      return since ? { ...r, state: "fixed" as const, times: [r.times[0], r.times[1], r.times[2], since], passesAgain: true } : r;
    };
    return requestTimelines(watchRoot()).map((t) => requestView(t, spotTitles)).filter((r): r is NonNullable<typeof r> => !!r && r.project === project).map(passesAgain).reverse();
  }

  /** One project as the list shows it: its line, its journeys, its sites, and the order Next walks.
      With no project asked for, the first that needs a look, else the first. */
  function projectView(asked: string | null, only?: string) {
    const projects = listProjects(deps.root);
    const all = journeyStates(deps.root);
    const files = new Map(listJourneys(deps.root).map((j) => [j.name, j.file]));
    const loud = (names: string[]) => all.filter((j) => names.includes(j.name) && (j.status === "failed" || j.status === "changed")).length;
    const chosen = projects.find((x) => x.id === asked) ?? projects.find((x) => loud(x.journeys)) ?? projects[0] ?? null;
    const mine = all.filter((j) => chosen?.journeys.includes(j.name));
    // Data-changing journeys for an app nobody has been asked about: the one question, once.
    let ask: { url: string; question: string } | null = null;
    const rows = mine.map((j) => {
      const file = files.get(j.name)!;
      const g = gate(deps.root, { name: j.name, file });
      if (!g.run && g.origin && spaceAnswer(deps.root, g.origin) === null && !ask) ask = { url: g.origin, question: spaceQuestion(g.origin, chosen?.name ?? null) };
      let title = j.title;
      if (title === j.name) { try { title = journeyMeta(fs.readFileSync(file, "utf8")).title ?? j.title; } catch { /* the name */ } }
      const look = glance(j.last);
      return g.run ? { name: j.name, title, line: j.line, status: j.status, session: j.session, ...look }
        : { name: j.name, title, line: "Skipped — not a test space", status: "skipped" as const, session: j.session, why: g.why, when: look.when, thumb: null, reason: null, signIn: null, site: null };
    });
    // Sites, named in words ("Shop", "Sign-in screens"), each journey by the rest of its title; the address is for a hover.
    const groups = groupByApp(deps.root, rows).map((g) => {
      // Named from the journeys the list shows under it (those needing a look are on cards above).
      const quiet = g.items.filter((r) => r.status !== "failed" && r.status !== "changed");
      const n = groupName((quiet.length ? quiet : g.items).map((r) => r.title), g.host);
      return { host: g.host, name: n.name, names: g.items.map((r) => r.name), short: Object.fromEntries(g.items.map((r) => [r.name, n.short(r.title)])) };
    });
    // A project on one site needs no site name: the group is the project.
    if (groups.length === 1 && chosen) groups[0].name = chosen.name;
    // The run: every journey once, in the project's chapter order (project.json), else the order they ran.
    const byName = new Map(rows.map((r) => [r.name, r]));
    const lastOf = new Map(mine.map((j) => [j.name, j.last]));
    const baseOf = new Map(mine.map((j) => [j.name, j.baseline]));
    const declared = chosen && fs.existsSync(path.join(deps.root, "watch", chosen.id)) ? declaredChapters(deps.root, chosen.id) : null;
    // Reads before writes, as a run checks them (checkOrder), so the page has one order at rest and during a run.
    const writesData = (n: string) => { try { return journeyMeta(fs.readFileSync(files.get(n)!, "utf8")).changesData; } catch { return false; } };
    const runNames = readsFirst(runOrder(rows.map((r) => ({ name: r.name, title: r.title, status: r.status, at: lastOf.get(r.name)?.at ?? null })), declared), writesData);
    // A short name that says only "On a phone" says too little: the whole title then.
    const shortOf = (n: string) => { const sh = groups.find((g) => g.names.includes(n))?.short[n]; return sh && !/^,?\s*on a phone$/i.test(sh) ? sh : byName.get(n)?.title ?? n; };
    const chapters = chapterOf(rows.map((r) => ({ name: r.name, title: r.title, status: r.status })), declared);
    const run = runNames.map((n) => {
      const last = lastOf.get(n) ?? null, r = byName.get(n)!;
      const has = !!last?.dir && fs.existsSync(path.join(last.dir, "session.json"));
      // Its line in the list: the chapter it sits under, and why it failed, in plain words.
      const reason = r.status === "failed" ? r.reason : r.status === "skipped" ? ("why" in r ? r.why : null) : null;
      // The test Try it yourself goes on to from this one (Next on its last card, and Next beside Try it yourself).
      const tryNext = nextTryName(runNames, n, rows.map((x) => ({ name: x.name, title: x.title, status: x.status })), (k) => byName.get(k)?.status !== "skipped");
      // Its picture, when it started, how many steps it has and where it broke: the row and the card say these.
      const steps = has ? readSteps(last!.dir) : [];
      const failAt = r.status === "failed" ? steps.find((x) => x.result === "fail")?.n ?? null : null;
      // What it checks, in its own words: the line Watch wrote at its top when it added it ("// Title: what it
      // checks."). Nothing when it has none. (Masked, as every line shown from a run is.)
      const aboutRaw = aboutOf(files.get(n));
      const about = aboutRaw ? maskEmails(aboutRaw) : null;
      // Its video, and the moment in it that matters: where it broke, else where it first looks different.
      const meta = has ? readMeta(last!.dir) : null;
      const video = has && meta?.video && r.status !== "skipped" ? `/watch-files/${last!.session}/${meta.video}` : null;
      const momentMs = failAt ? steps.find((x) => x.n === failAt)?.t ?? null : r.status === "changed" ? last?.changes?.[0]?.t ?? null : null;
      // A run that stopped early still has the test's whole length, from its normal: "step 1 of 3".
      const of = stepsOf(steps.length, baseOf.get(n) ?? null);
      // Its first run: nothing to compare with, so it became the normal. Never "nothing changed".
      const firstRun = r.status === "unchanged" && !!last?.firstRun;
      // It failed before and passes again: since when.
      const fixed = r.status === "unchanged" || r.status === "changed" ? fixedOf(deps.root, n) : null;
      return { name: n, title: r.title, short: shortOf(n), status: r.status, session: has ? last!.session : null, // How long it took: one measurement, its recording's length, read by every number the window shows for it
        // (its card, its row, "Took" on the run's plate, the time left in a run going now).
        seconds: has ? Math.round(videoSeconds(last!.dir)) : 0, chapter: chapters.get(n) ?? null, reason, tryNext,
        at: has ? meta?.startedAt ?? last!.at : null, steps: steps.length, of, failAt, pic: has && r.status !== "skipped" ? journeyPic(last) : null,
        video, moment: video && momentMs != null ? Math.max(0, momentMs / 1000 - 1) : null, about, firstRun,
        mark: has && r.status !== "skipped" ? markOf(last, baseOf.get(n) ?? null) : null,
        // Where its replay opens, and the still of that moment, for the very first paint.
        open: has && r.status !== "skipped" ? openOf(last!.dir, last!.session, steps, r.status === "failed" ? failAt : r.status === "changed" ? last?.changes?.[0]?.n ?? null : null) : null,
        // A fix, or (`recovered`) only the app back after it could not be reached: that fixed nothing, and is never called a fix.
        fixed: fixed && { since: fixed.since, at: hmOf(fixed.since), when: whenWord(fixed.since), recovered: fixOf(deps.root, n, fixed.failedAt, r.title).recovered },
        error: r.status === "failed" && last?.error ? maskEmails(last.error) : null,
        // Its app wasn't running and couldn't be started, so it never ran: not checked, never broke.
        notChecked: r.status === "failed" && !!last?.notChecked,
        url: (() => { try { return journeyMeta(fs.readFileSync(files.get(n)!, "utf8")).url; } catch { return null; } })() };
    });
    // One outage, one problem: every test stopped at its first step because the app could not be reached.
    // Named by the app (the project, or the site's group), never by its address.
    const appName = groups.length === 1 ? groups[0].name : chosen?.name ?? null;
    const down = outageOf(run.map((x) => ({ name: x.name, status: x.status, failAt: x.failAt, reason: x.reason, error: x.error, url: x.url, notChecked: x.notChecked })), appName);
    // How it gets going again: Retake starts an app on this computer when it knows how (app-start.ts). Said for the
    // screen's one move: started next time, unknown yet (Find out how), or a start that failed, with why.
    const outage = down && (() => {
      const origin = chosen ? projectOrigin(deps.root, chosen) : null;
      if (!chosen || !startable(origin)) return { ...down, start: { can: false } };
      const st = readStart(deps.root, chosen.id), at = readAttempt(deps.root, chosen.id);
      const failed = st && at && !at.ok && !at.unknown ? { why: at.why ?? null, at: at.at, log: !!at.log && fs.existsSync(at.log) } : null;
      return { ...down, start: { can: true, known: !!st, command: st?.command ?? null, dir: st?.dir ?? null, failed } };
    })();
    // A test the outage stopped shows its last good picture (dimmed on its card), never the blank frame.
    if (outage) for (const x of run) if (outage.names.includes(x.name)) {
      const good = readRuns(deps.root, x.name).filter((r) => r.status !== "failed" && r.dir && fs.existsSync(path.join(r.dir, "journey.json"))).at(-1);
      const rec = good ? readJsonFile<RunRecord>(path.join(good.dir, "journey.json")) : null;
      // Nothing was compared this time, so nothing is marked on it: the picture only, dimmed.
      const pic = rec ? journeyPic(rec) : null;
      (x as typeof x & { lastGood?: Pic | null }).lastGood = pic ? { ...pic, boxes: [], mark: null, more: undefined } : null;
    }
    const order = run.map((x) => ({ name: x.name, href: x.status === "failed" || x.status === "changed" ? `/watch/j/${x.name}` : x.session ? `/watch/${x.session}` : `/watch/j/${x.name}`, loud: x.status === "failed" || x.status === "changed" }));
    // How long the run takes to watch: each test's recording and the hold at each step's end ("About 2 minutes").
    const seconds = Math.round(runNames.reduce((a, n) => { const d = lastOf.get(n)?.dir; return a + (d && fs.existsSync(path.join(d, "session.json")) ? watchSeconds(d) : 0); }, 0));
    // What happened, in one sentence; and one close-up of a difference, when one can be shown.
    const story = tellStory(rows.map((r) => ({ name: r.name, title: shortOf(r.name), status: r.status, last: lastOf.get(r.name) ?? null, baseline: baseOf.get(r.name) ?? null })),
      { root: deps.root, sessionDir: (r) => r.last?.dir && fs.existsSync(r.last.dir) ? r.last.dir : null, only });
    // What a changed test's replay says when it stops: the story's own words for it ("“Included” now reads “£40”").
    for (const x of run) if (x.mark?.kind === "chg" && story.each?.[x.name]) x.mark.words = maskEmails(`${story.each[x.name][0].toUpperCase()}${story.each[x.name].slice(1)}`.replace(/([^.!?…”"])$/, "$1."));
    // The status line: when it was checked and when it is checked next, or how far a run going now has got.
    const lastAt = mine.map((j) => j.last?.at ?? "").filter(Boolean).sort().at(-1) ?? null;
    const sched = readSchedule(deps.root, "watch");
    const prog = readProgress(deps.root);
    const inRun = prog ? prog.names.filter((n) => runNames.includes(n)) : [];
    // A run going now: how far it has got, the test it is on, and the order it checks them in.
    const checking = prog && prog.current && inRun.includes(prog.current)
      ? { n: inRun.indexOf(prog.current) + 1, total: inRun.length, title: shortOf(prog.current), current: prog.current, order: inRun.map((k) => shortOf(k)), names: inRun, startedAt: prog.startedAt } : null;
    const status = checking ? `Checking now: ${checking.n} of ${checking.total}, ${checking.title}` : checkedLine(lastAt, sched ? { every: sched.every, at: sched.at } : null);
    // Before the first test: its app being started. "Starting Capture… then checking 3 tests".
    const starting = prog?.starting && prog.starting.project === chosen?.id ? { app: prog.starting.app, total: prog.starting.total, startedAt: prog.startedAt } : null;
    return {
      project: chosen?.id ?? null,
      status,
      checking,
      starting,
      // When the last run started: the run's span on the screen begins there, the time "Now · started" said.
      runStartedAt: readLastRun(deps.root)?.at ?? null,
      projects: projects.map((x) => ({ id: x.id, name: x.name, loud: loud(x.journeys) })),
      summary: summaryLine(mine.map((j) => j.last)),
      // What started the last run, and when (for agents and the CLI; the list itself says only the one line).
      ran: (() => { const lr = readLastRun(deps.root); const sm = summaryLine(mine.map((j) => j.last)); return lr ? `${ranLine(lr)}${sm ? "" : ` — ${outcomeWords({ journeys: lr.journeys, changed: 0, failed: 0 })}`}.` : null; })(),
      blind: nightlyOnlyLine(deps.root),
      ask,
      journeys: rows,
      groups,
      order,
      run,
      seconds,
      about: aboutTime(seconds),
      story,
      outage,
      appName,
      // The address the project's tests are about, for the Demos tab to start from.
      appUrl: (() => { const u = run.map((x) => x.url).find((x) => !!x); try { return u ? new URL(u).origin : null; } catch { return null; } })(),
      // What was spotted in the interface: one quiet line under the sentence, or nothing.
      spotted: (() => { try { const f = chosen ? spotProjectCached(deps.root, chosen).findings : []; return { count: f.length, line: spottedLine(f.length), first: f[0]?.title ? maskEmails(f[0].title) : null }; } catch { return { count: 0, line: null, first: null }; } })(),
    };
  }

  /** One finding as the window shows it: e-mail addresses never on screen, a picture only when it is there. */
  function spottedView(f: Finding, sent: boolean, request: ReturnType<typeof requestView> | null = null) {
    return {
      // Where the request it went in stands: Sent, Seen, Working, Fixed.
      request: request && { state: request.state, times: request.times, pr: request.pr, href: request.href },
      sig: f.sig, kind: f.kind, title: maskEmails(f.title), rule: f.rule, ruleFrom: f.ruleFrom, severity: f.severity, suggestion: maskEmails(f.suggestion),
      evidence: f.evidence.map(maskEmails), provenance: f.provenance, sent, more: f.more,
      places: f.places.map((p) => {
        const dir = path.join(watchRoot(), p.session);
        const has = !!p.shot && fs.existsSync(path.join(dir, p.shot));
        return {
          journey: p.journey, title: p.title, n: p.n, intent: maskEmails(p.intent), page: p.page, note: p.note ? maskEmails(p.note) : null,
          t: p.t, start: p.start ?? null, href: fs.existsSync(path.join(dir, "session.json")) ? `/watch/${p.session}${p.t !== null ? `?t=${p.t}` : ""}` : null,
          src: has ? `/watch-files/${p.session}/${p.shot}` : null, width: p.width, height: p.height,
          boxes: has ? p.boxes : [], crop: has ? cropOf(p) : null,
        };
      }),
    };
  }
  const spottedFor = (project: string | null) => {
    const pr = listProjects(deps.root).find((x) => x.id === project) ?? null;
    return pr ? { pr, sp: spotProjectCached(deps.root, pr) } : null;
  };
  const watchRoot = () => path.join(deps.outRoot(), "watch");
  const speedFile = path.join(deps.root, ".drafts", "watch-speed");
  let speed: Speed = (() => { try { const s = fs.readFileSync(speedFile, "utf8").trim(); return isSpeed(s) ? s : "watch"; } catch { return "watch"; } })();

  const page = () => fs.readFileSync(path.join(HERE, "watch.html"), "utf8")
    .replace("</head>", `<script>window.__retakeToken=${JSON.stringify(deps.token)}</script></head>`);

  const dirFor = (id: string): string | null => {
    if (!safeId(id)) return null;
    const l = live.get(id);
    if (l) return l.dir;
    const d = path.join(watchRoot(), id);
    return fs.existsSync(path.join(d, "session.json")) ? d : null;
  };

  /** One write at a time per session: a flag's number and its picture's
      name must agree even when two land together. */
  const serial = <T>(id: string, fn: () => Promise<T>): Promise<T> => {
    const prev = locks.get(id) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    locks.set(id, run.catch(() => {}));
    return run;
  };

  /** Look around the app, then propose. A sign-in with no test account saved
      stops it there first: that question comes before any waiting, and the
      look after it (signed in) is the one worth proposing from. */
  async function look(job: SuggestJob, again: boolean) {
    try {
      const { explore } = await import("../watch/suggest.js");
      job.pages = 0; job.choosing = false;
      const x = await explore(job.url, { log: (l) => { job.line = l; if (/^Looked at /.test(l)) job.pages = (job.pages ?? 0) + 1; } });
      job.exploration = x;
      job.signInError = x.signInError ?? null;
      if (x.signIn && !hasLogin(siteOf(job.origin)) && !again) { job.phase = "signin"; return; }
      await propose(job, x);
    } catch (e) { job.phase = "error"; job.error = (e as Error).message.split("\n")[0]; }
  }
  async function propose(job: SuggestJob, x: Exploration) {
    try {
      const { proposeJourneys, keepSuggestion } = await import("../watch/suggest.js");
      job.choosing = true;
      const { proposals, by } = await proposeJourneys(x, { log: (l) => { job.line = l; } });
      job.suggestion = { origin: x.origin, at: new Date().toISOString(), by, signIn: x.signIn, signedIn: x.signedIn, proposals };
      keepSuggestion(deps.root, job.suggestion);
      job.phase = "ready";
    } catch (e) { job.phase = "error"; job.error = (e as Error).message.split("\n")[0]; }
  }
  /** What to call the app being added: its own name, once its pages have been seen, else its address. */
  const appName = (j: SuggestJob) => j.exploration ? siteNameOf(j.exploration) : null;
  /** The first run being made now, as its newest picture: the session folder begun last since the adding
      started, and the newest frame it has kept. Watching it is seeing it, without slowing it down. */
  const addingPic = (j: SuggestJob): string | null => {
    if (j.phase !== "adding" || !j.adding?.since) return null;
    try {
      const base = path.join(deps.outRoot(), "watch");
      const dirs = fs.readdirSync(base).filter((d) => safeId(d)).map((d) => ({ d, t: fs.statSync(path.join(base, d)).birthtimeMs })).filter((x) => x.t >= j.adding!.since! - 1000).sort((a, b) => b.t - a.t);
      for (const { d } of dirs.slice(0, 3)) {
        // Only the test being made now: a picture from the one before it would say the wrong thing.
        if (j.adding.title && readMeta(path.join(base, d))?.title !== j.adding.title) continue;
        const shots = path.join(base, d, "shots");
        const files = fs.existsSync(shots) ? fs.readdirSync(shots).filter((f) => /\.(jpe?g|png)$/i.test(f)).map((f) => ({ f, t: fs.statSync(path.join(shots, f)).mtimeMs })).sort((a, b) => b.t - a.t) : [];
        if (files.length) return `/watch-files/${d}/shots/${files[0].f}`;
      }
    } catch { /* nothing to show yet */ }
    return null;
  };
  const jobView = (j: SuggestJob) => ({
    livePic: addingPic(j),
    addedTo: j.addedTo ?? null,
    id: j.id, origin: j.origin, host: appName(j) ?? j.host, phase: j.phase, line: j.line, error: j.error, signInError: j.signInError,
    pages: j.pages ?? 0, choosing: !!j.choosing, adding: j.adding ?? null, ai: aiName(), aiSignIn: aiSignIn(), describing: !!j.describing, describeError: j.describeError ?? null,
    signIn: j.exploration?.signIn ?? null, signedIn: j.exploration?.signedIn ?? false, by: j.suggestion?.by ?? null,
    proposals: (() => {
      const all = (j.suggestion?.proposals ?? []).map((p) => {
        const signsIn = p.steps.some((x) => x.do === "signIn");
        const watched = alreadyWatched(deps.root, j.origin, p);
        // Behind a sign-in nobody gave a test account for: it cannot pass its first run.
        const noAccount = signsIn && !!j.exploration?.signIn && !j.exploration.signedIn && !hasLogin(siteOf(j.origin));
        return { title: p.title, checks: p.checks, changes: p.changes, signsIn, watched, noAccount, own: !!p.own, weak: !!p.weak, ticked: false };
      });
      // Ticked to start with: the test the person described, else only the first that reads only and can run
      // (suggestions come best first). One is enough to see how Watch works; the rest are theirs to tick.
      const own = all.filter((p) => p.own && !p.watched);
      if (own.length) for (const p of own) p.ticked = true;
      else {
        // A check that only finds what was already there is a poor first one: the first that proves something, else the first.
        const ok = (p: (typeof all)[number]) => p.changes === "reads" && !p.watched && !p.noAccount;
        const first = all.find((p) => ok(p) && !p.weak) ?? all.find(ok);
        if (first) first.ticked = true;
      }
      return all;
    })(),
    testSpace: spaceAnswer(deps.root, j.origin), question: spaceQuestion(j.origin, appName(j)),
    results: j.results,
    // The project its journeys go in: decided when the site is already watched, else asked.
    ...(() => { const w = projectForSite(deps.root, j.origin, appName(j)); return { projectDecided: w.existing ? { id: w.existing.id, name: w.existing.name } : null, newProject: w.fresh, projects: listProjects(deps.root).map((x) => ({ id: x.id, name: x.name })) }; })(),
  });

  function state(id: string) {
    const dir = dirFor(id);
    if (!dir) return null;
    const meta = readMeta(dir);
    const l = live.get(id);
    const steps = readSteps(dir);
    const statuses = queueStatus(path.dirname(dir));
    const flags = readFlagsIn(dir).map((f) => ({ ...f, fixStatus: f.fix ? statuses.get(`${dir}#${f.fix}`) ?? "sent" : null }));
    const pf = fixes.get(id);
    const isLive = alive(l) && !meta?.endedAt;
    return {
      id, dir, title: meta?.title ?? l?.title ?? id, startedAt: meta?.startedAt ?? null, endedAt: meta?.endedAt ?? null,
      video: meta?.video ?? null, problem: meta?.problem ? maskEmails(plainError(meta.problem)) : null,
      live: isLive, speed, waiting: !!l?.waiting, hold: !!l?.hold, next: l?.next ?? 0,
      scenario: l?.scenario ?? null, url: l?.url ?? "",
      // What each step did, expected and saw, as shown: e-mail addresses replaced.
      // A failure in the words a person reads; the tool's own words stay in the session's files for agents.
      steps: steps.map((s) => shownStep(s.result === "fail" && s.note ? { ...s, note: plainWords(s.note) } : s)), flags,
      // The normal's steps this run never reached, because one before them failed.
      notRun: (meta?.notRun ?? []).map((s) => ({ n: s.n, intent: maskEmails(s.intent) })),
      fix: { pending: pf ? { sendAt: pf.sendAt, notes: pf.notes } : null, last: lastFix.get(id) ?? null },
      now: Date.now(),
    };
  }

  const push = (id: string) => {
    const set = watchers.get(id);
    if (!set?.size) return;
    const s = state(id);
    for (const w of set) w(s);
  };
  const wake = (l: Live) => { for (const w of [...l.waiters]) w(); };
  const control = (l?: Live) => ({ speed, next: l?.next ?? 0, hold: !!l?.hold });

  /** What the agent did through Retake (src/activity-log.ts), a line each, newest first: this project's and what
      belongs to none (a demo), each with its picture and where it opens. The call going on now also names the live
      session showing it, when one does (a Watch run, Vandal). */
  function agentOf(project: string | null) {
    const out = deps.outRoot();
    const calls = foldCalls(readCalls(out)).filter((c) => !c.project || !project || c.project === project).slice(0, 80);
    const sessions = calls.some((c) => c.ref.sessions?.length) ? list() : [];
    const day = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
    const still = (src: string, file: string): Pic => ({ src, ...(picSize(file) ?? { width: 1280, height: 800 }), boxes: [], mark: null });
    const demoPic = (name: string): Pic | null => {
      if (!/^[a-z0-9-]+$/.test(name)) return null;
      const dir = path.join(out, name);
      if (fs.existsSync(path.join(dir, "thumbnail.png"))) return still(`/out/${name}/thumbnail.png`, path.join(dir, "thumbnail.png"));
      let stills: string[] = [];
      try { stills = fs.readdirSync(path.join(dir, "stills")).filter((f) => /^[A-Za-z0-9._-]+\.png$/.test(f)).sort(); } catch { /* none yet */ }
      const f = stills.find((x) => !x.endsWith("-end.png")) ?? stills[0];
      return f ? still(`/out/${name}/stills/${f}`, path.join(dir, "stills", f)) : null;
    };
    const kindOf = (tool: string) => /^(run|render|write_manifest|edit|draft|dry|verify|sense|sweep|destroy|flag|fixed|unflag|share|stitch|heal|plan_set)$/.test(tool) ? "film"
      : tool === "vandal" ? "vandal" : /^(to_approve|approvals)$/.test(tool) ? "screen" : /^(login|secrets|ask)$/.test(tool) ? "needs" : tool === "done" ? "fixed" : tool === "start_app" ? "app" : "night";
    return calls.map((c) => {
      let pic: Pic | null = null, href: string | null = null;
      const r = c.ref;
      if (r.sessions?.length) {
        const mine = sessions.filter((x) => r.sessions!.includes(x.id));
        const shown = mine.find((x) => x.failed) ?? mine[0];
        pic = shown?.pic ?? null;
        href = r.sessions.length === 1 ? `/watch/${r.sessions[0]}` : `/watch/sessions#d-${day(c.startedAt)}`;
      } else if (r.journeys?.length) {
        pic = journeyPic(readLast(deps.root, r.journeys[0]));
        href = r.journeys.length === 1 ? `/watch/j/${encodeURIComponent(r.journeys[0])}` : "/watch";
      } else if (r.vandal) {
        const st = readVandal(out, r.vandal.project);
        const img = st && (!r.vandal.run || st.run === r.vandal.run) ? st.receipt?.image : null;
        const file = img ? path.join(vandalRootOf(out, r.vandal.project), img) : null;
        if (img && file && fs.existsSync(file)) pic = still(`/vandal-files/${r.vandal.project}/${img}`, file);
        href = `/watch/vandal?project=${encodeURIComponent(r.vandal.project)}`;
      } else if (r.screening?.length) {
        const it = getItem(deps.root, r.screening[0]);
        const m = it?.media.find((x) => x.still || /\.(png|jpe?g|webp)$/i.test(x.file));
        const rel = m ? (m.still ?? m.file) : null;
        const file = it && rel ? mediaPath(deps.root, it.id, rel) : null;
        if (it && rel && file) pic = still(`/approve-files/${it.id}/${rel.split("/").map(encodeURIComponent).join("/")}`, file);
        href = r.screening.length === 1 ? `/watch/screening#${r.screening[0]}` : "/watch/screening";
      } else if (r.decisions) href = "/watch/screening#decided";
      if (!pic && r.demo) pic = demoPic(r.demo);
      if (!href && r.demo && /^[a-z0-9-]+$/.test(r.demo)) href = `/demos#demo=${r.demo}`;
      // The live picture of what is going on now: the newest session still live that began with this call.
      let liveId: string | null = null;
      if (c.running) {
        const from = Date.parse(c.startedAt) - 5000;
        const l = [...live.values()].filter((x) => alive(x) && x.startedAt >= from).sort((a, b) => b.startedAt - a.startedAt)[0];
        liveId = l?.id ?? null;
        if (!pic && r.vandal) { const st = readVandal(out, r.vandal.project); liveId = liveId ?? st?.now?.session ?? null; }
      }
      return { id: c.id, at: c.endedAt ?? c.startedAt, startedAt: c.startedAt, endedAt: c.endedAt, running: c.running, what: c.what, line: c.line, ok: c.ok, count: c.count,
        progress: c.progress, kind: kindOf(c.tool), pic, href, live: liveId, sessions: r.sessions ?? [] };
    });
  }

  function list() {
    let ids: string[] = [];
    try { ids = fs.readdirSync(watchRoot()).filter((x) => safeId(x)); } catch { /* none yet */ }
    // Vandal's attempts are its own scratch (outputs/.vandal/): shown live on its screen, never listed as sessions.
    for (const [id, l] of live) if (!ids.includes(id) && !l.dir.includes(`${path.sep}.vandal${path.sep}`)) ids.push(id);
    return ids.map((id) => {
      const dir = dirFor(id);
      const meta = dir ? readMeta(dir) : null;
      if (!dir || !meta) return null;
      const steps = readSteps(dir), flags = readFlagsIn(dir);
      const l = live.get(id);
      return {
        id, title: meta.title, startedAt: meta.startedAt, endedAt: meta.endedAt, video: meta.video,
        live: alive(l) && !meta.endedAt,
        steps: steps.length, passed: steps.filter((s) => s.result === "pass").length, failed: steps.filter((s) => s.result === "fail").length, flags: flags.length,
        // A real frame from it for its row, and the journey it ran, when it was one.
        pic: sessionPic(dir, id, steps), journey: journeyOfDir(dir),
      };
    }).filter((x): x is NonNullable<typeof x> => !!x).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  /** Send a session's unsent notes after the undo window. */
  function scheduleFix(id: string): PendingFix | null {
    const dir = dirFor(id);
    if (!dir) return null;
    const todo = unsent(readFlagsIn(dir));
    if (!todo.length) return null;
    const had = fixes.get(id);
    if (had) clearTimeout(had.timer);
    const pf: PendingFix = {
      sendAt: Date.now() + FIX_UNDO_MS, notes: todo.length,
      timer: setTimeout(() => {
        fixes.delete(id);
        void serial(id, async () => {
          const sent = writeFixRequest(dir);
          if (sent) {
            writeReport(dir);
            lastFix.set(id, { name: sent.name, notes: sent.notes, at: Date.now() });
            deps.activity("fix-request", { dir, request: sent.name, notes: sent.notes, brief: sent.md, json: sent.json });
            const fix = live.get(id)?.fix;
            if (fix) runFix(fix, sent.md);
          }
          push(id);
        });
      }, FIX_UNDO_MS),
    };
    fixes.set(id, pf);
    push(id);
    return pf;
  }

  /** A picture of the moment: the live frame, or the video at that time. */
  async function shotFor(id: string, dir: string, n: number, source: "live" | "replay", time: number): Promise<string | null> {
    const rel = `shots/flag-${String(n).padStart(2, "0")}.jpg`;
    const out = path.join(dir, rel);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const l = live.get(id);
    if (source === "live" && l?.frame) { fs.writeFileSync(out, l.frame); return rel; }
    const video = path.join(dir, "session.mp4");
    if (!fs.existsSync(video)) return null;
    const grab = (seek: string[]) => new Promise<boolean>((done) => {
      fs.rmSync(out, { force: true });
      execFile(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-y", ...seek, "-i", video, "-frames:v", "1", "-q:v", "3", out], (e) => done(!e && fs.existsSync(out)));
    });
    // A moment at the very end of the video has no frame after it to seek
    // to: the last frame is the picture of it.
    if (await grab(["-ss", Math.max(0, time).toFixed(2)])) return rel;
    return (await grab(["-sseof", "-0.3"])) ? rel : null;
  }

  function sendFile(f: string, req: http.IncomingMessage, res: http.ServerResponse) {
    const stat = fs.statSync(f);
    const type = f.endsWith(".mp4") ? "video/mp4" : f.endsWith(".jpg") ? "image/jpeg" : f.endsWith(".png") ? "image/png" : f.endsWith(".md") ? "text/markdown; charset=utf-8" : f.endsWith(".json") ? "application/json" : "application/octet-stream";
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? "");
    const pipe = (s: fs.ReadStream) => { s.on("error", () => { if (!res.headersSent) res.writeHead(500); res.end(); }); s.pipe(res); };
    if (range) {
      const start = Number(range[1] || 0);
      const end = Math.min(range[2] ? Number(range[2]) : stat.size - 1, stat.size - 1);
      if (start > end || start >= stat.size) { res.writeHead(416, { "content-range": `bytes */${stat.size}` }); return res.end(); }
      res.writeHead(206, { "content-type": type, "content-range": `bytes ${start}-${end}/${stat.size}`, "accept-ranges": "bytes", "content-length": end - start + 1 });
      return pipe(fs.createReadStream(f, { start, end }));
    }
    res.writeHead(200, { "content-type": type, "content-length": stat.size, "accept-ranges": "bytes", "cache-control": "no-store" });
    pipe(fs.createReadStream(f));
  }

  const json = (res: http.ServerResponse, code: number, body: unknown) => {
    if (res.headersSent) { res.end(); return true; }
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
    return true;
  };

  /** Pages and files: no token, like the window's own page. */
  function handlePage(req: http.IncomingMessage, res: http.ServerResponse, p: string): boolean {
    if (req.method !== "GET" && req.method !== "HEAD") return false;
    if (p === "/watch" || p === "/watch/" || /^\/watch\/[a-z0-9-]+$/.test(p) || /^\/watch\/j\/[a-z0-9-]+$/.test(p)) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(page());
      return true;
    }
    const mj = /^\/watch-journey\/([a-z0-9-]+)\/(snapshots\/[A-Za-z0-9._-]+)$/.exec(p);
    if (mj) {
      const f = journeyNameOk(mj[1]) ? path.join(baselineDir(deps.root, mj[1]), mj[2]) : "";
      if (!f || !fs.existsSync(f)) return json(res, 404, { error: "not found" });
      sendFile(f, req, res);
      return true;
    }
    const mf = /^\/watch-files\/([a-z0-9-]+)\/((?:shots\/|snapshots\/)?[A-Za-z0-9._-]+)$/.exec(p);
    if (mf) {
      const dir = dirFor(mf[1]);
      const f = dir ? path.join(dir, mf[2]) : "";
      if (!f || mf[2].startsWith(".") || !fs.existsSync(f)) return json(res, 404, { error: "not found" });
      sendFile(f, req, res);
      return true;
    }
    return false;
  }

  /** /api/watch/…, after the window's guard has passed it. */
  async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL, p: string, readBody: () => Promise<string>): Promise<boolean> {
    if (!p.startsWith("/api/watch")) return false;
    const body = async <T>() => { const t = await readBody(); return (t ? JSON.parse(t) : {}) as T; };

    if (p === "/api/watch/where" && req.method === "GET") return json(res, 200, { out: deps.outRoot(), speed });
    // One project at a time: with ?project=, only the sessions of its own tests (and any not of a test at all).
    if (p === "/api/watch/sessions" && req.method === "GET") {
      const want = url.searchParams.get("project");
      const proj = want ? listProjects(deps.root).find((x) => x.id === want) : null;
      const mine = proj ? new Set(proj.journeys) : null;
      return json(res, 200, mine ? list().filter((x) => !x.journey || mine.has(x.journey)) : list());
    }

    // ---- journeys ----
    if (p === "/api/watch/journeys" && req.method === "GET") {
      const v = projectView(url.searchParams.get("project"));
      const live = list().find((x) => x.live);
      const liveProject = live ? projectOfSession(live.id) : null;
      return json(res, 200, {
        ...v,
        sessions: list().length,
        // A run going now is a line in the header, in whichever project it is.
        live: live?.id ?? null, liveTitle: live?.title ?? null, liveProject,
        // What an agent finished and laid out for the person: one row on the side, only when some wait.
        toApprove: (() => { try { return waitingCount(deps.root, v.project); } catch { return 0; } })(),
      });
    }
    // Where a journey (or the session of one) sits in its project's run order, and what comes next.
    if (p === "/api/watch/order" && req.method === "GET") {
      const journey = url.searchParams.get("journey") ?? (url.searchParams.get("session") ? journeyOfSession(url.searchParams.get("session")!) : null);
      if (!journey) return json(res, 200, { at: null });
      const pr = projectOfJourney(listProjects(deps.root), journey);
      const v = projectView(pr?.id ?? null);
      const i = v.order.findIndex((o) => o.name === journey);
      if (i < 0) return json(res, 200, { at: null });
      const next = v.order[i + 1] ?? null;
      return json(res, 200, { at: i + 1, total: v.order.length, next: next?.href ?? null, lastLoud: v.order[i].loud && !!next && v.order.every((o, k) => k === i || !o.loud), project: v.project });
    }
    // Look again, now: every journey of a project (or all), in a run of their own.
    if (p === "/api/watch/run" && req.method === "POST") {
      const b = await body<{ project?: string }>();
      if (running && running.exitCode === null) return json(res, 409, { error: "A run is already going." });
      const which = b.project && /^[a-z0-9][a-z0-9-]*$/.test(b.project) ? b.project : "all";
      running = spawn(process.execPath, [...process.execArgv, process.argv[1], "watch", "run", which], { cwd: deps.root, env: { ...process.env, RETAKE_UI: `http://localhost:${deps.port ?? 4310}` }, stdio: "ignore" });
      running.on("error", () => { running = null; });
      return json(res, 200, { started: which });
    }
    // How a project's app starts, found from its folder: the folder's own start script (startOffer), never a
    // command from the page. Found first and said; kept when the person presses Start it.
    if (p === "/api/watch/start/find" && req.method === "POST") {
      const b = await body<{ project?: string; dir?: string }>();
      const pr = listProjects(deps.root).find((x) => x.id === b.project);
      if (!pr) return json(res, 404, { error: "There is no such project." });
      const dir = String(b.dir ?? "").trim().replace(/^~/, process.env.HOME ?? "~");
      if (!dir) return json(res, 400, { error: "Choose the app’s folder first." });
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return json(res, 400, { error: "There is no folder there. Choose the folder the app’s code is in." });
      const off = startOffer(dir);
      if (!off) return json(res, 400, { error: "That folder has no way to start an app: Retake looks for a dev, start, serve or preview script in its package.json." });
      const origin = projectOrigin(deps.root, pr);
      if (!startable(origin)) return json(res, 400, { error: `${pr.name} isn’t on this computer, so Retake can’t start it.` });
      found.set(pr.id, { dir: off.dir, command: off.command, url: origin! });
      return json(res, 200, { dir: off.dir, command: off.command, script: off.script });
    }
    if (p === "/api/watch/start/save" && req.method === "POST") {
      const b = await body<{ project?: string }>();
      const f = b.project ? found.get(b.project) : null;
      if (!f) return json(res, 409, { error: "Find out how first." });
      try { rememberStart(deps.root, f, b.project); } catch (e) { return json(res, 400, { error: (e as Error).message }); }
      found.delete(b.project!);
      if (running && running.exitCode === null) return json(res, 200, { saved: true, started: null });
      running = spawn(process.execPath, [...process.execArgv, process.argv[1], "watch", "run", b.project!], { cwd: deps.root, env: { ...process.env, RETAKE_UI: `http://localhost:${deps.port ?? 4310}` }, stdio: "ignore" });
      running.on("error", () => { running = null; });
      return json(res, 200, { saved: true, started: b.project });
    }
    // The folder, chosen in the Mac's own folder picker: nothing to type.
    if (p === "/api/watch/start/choose" && req.method === "POST") {
      if (process.platform !== "darwin" || process.env.RETAKE_NO_PICKER === "1") return json(res, 200, { dir: null });
      const dir = await new Promise<string | null>((done) => execFile("osascript", ["-e", 'POSIX path of (choose folder with prompt "The folder your app’s code is in")'], { timeout: 300_000 }, (err, out) => done(err ? null : String(out).trim().replace(/\/$/, "") || null)));
      return json(res, 200, { dir });
    }
    // What the app said when it would not start: one click from the screen, never a terminal.
    if (p === "/api/watch/start/log" && req.method === "GET") {
      const id = url.searchParams.get("project") ?? "";
      const f = /^[a-z0-9][a-z0-9-]*$/.test(id) ? startLogFile(deps.root, id) : null;
      if (!f || !fs.existsSync(f)) return json(res, 404, { error: "There is no log." });
      const text = maskEmails(fs.readFileSync(f, "utf8")).split("\n").slice(-60).join("\n").trim();
      return json(res, 200, { log: text || "The app said nothing before it stopped." });
    }
    if (p === "/api/watch/try" && req.method === "GET") {
      const titleOf = (n: string) => projectView(projectOfJourney(listProjects(deps.root), n)?.id ?? null).run.find((x) => x.name === n)?.title ?? n;
      const open = !!trying && trying.exitCode === null && trying.signalCode === null;
      // Whether the browser shows a step yet: the newest session the test sent this window has one.
      const mine = [...live.values()].filter((l) => l.startedAt >= tryingSince - 1000 && l.title.endsWith(TRIED_BY_HAND)).sort((a, b) => b.startedAt - a.startedAt)[0];
      const step = !!mine && readSteps(mine.dir).length > 0;
      // Each test tried since the press, and whether it had anything for the person to do: one with
      // nothing to press or type was done by Retake, and is never said to be done by them.
      const saved = list().filter((x) => Date.parse(x.startedAt) >= tryingSince - 1000 && !!x.endedAt && TRIED_RE.test(x.title));
      const byRetake = (n: string) => { const s = saved.find((x) => x.journey === n || x.title.replace(TRIED_RE, "") === titleOf(n)); return s ? s.title.endsWith(TRIED_BY_RETAKE) : null; };
      // The first window a person tries a test in waits on one download: the line says so meanwhile.
      const fetching = open && !browserPart("full") ? ONE_MORE_DOWNLOAD : null;
      return json(res, 200, { open, ...(fetching ? { fetching, progress: fetchProgress("full") } : {}), now: open && tryingNow ? { name: tryingNow, title: titleOf(tryingNow), step } : null, tried: tried.map((n) => ({ name: n, title: titleOf(n), byRetake: open ? null : byRetake(n) })) });
    }
    const mjr = /^\/api\/watch\/journeys\/([a-z0-9-]+)(\/accept|\/try)?$/.exec(p);
    if (mjr) {
      const name = mjr[1];
      if (!listJourneys(deps.root).some((j) => j.name === name)) return json(res, 404, { error: "no such journey" });
      if (mjr[2] === "/try" && req.method === "POST") {
        if (trying && trying.exitCode === null) return json(res, 409, { error: "A test is already open in a browser. Finish it or close that browser first." });
        // --next: the card at the end of each test offers the next one, in the same browser.
        const child = spawn(process.execPath, [...process.execArgv, process.argv[1], "watch", "try", name, "--next"], { cwd: deps.root, env: { ...process.env, RETAKE_UI: `http://localhost:${deps.port ?? 4310}` }, stdio: ["ignore", "pipe", "ignore"] });
        trying = child;
        tryingNow = name; tried = []; tryingSince = Date.now();
        // "▶ <name>: …" as each test starts: the window's line follows the one the person is on.
        let buf = "";
        child.stdout?.on("data", (c: Buffer) => {
          buf += c.toString();
          let i;
          while ((i = buf.indexOf("\n")) >= 0) {
            const m = /^▶ ([a-z0-9-]+):/.exec(buf.slice(0, i));
            buf = buf.slice(i + 1);
            if (m && trying === child) { tryingNow = m[1]; if (!tried.includes(m[1])) tried.push(m[1]); }
          }
        });
        child.on("exit", () => { if (trying === child) tryingNow = null; });
        child.on("error", () => { if (trying === child) { trying = null; tryingNow = null; } });
        deps.activity("journey-tried", { name });
        return json(res, 200, { started: name });
      }
      if (mjr[2] === "/accept" && req.method === "POST") {
        try { acceptLast(deps.root, name); } catch (e) { return json(res, 409, { error: (e as Error).message }); }
        deps.activity("journey-accepted", { name });
        const next = journeyStates(deps.root).find((j) => j.status === "changed")?.name ?? null;
        return json(res, 200, { ok: true, next });
      }
      if (mjr[2] || req.method !== "GET") return json(res, 405, { error: "method not allowed" });
      const last = readLast(deps.root, name);
      const baseline = readBaseline(deps.root, name);
      const st = journeyStates(deps.root).find((j) => j.name === name)!;
      const session = last?.dir && fs.existsSync(last.dir) ? last.session : null;
      const moment = last && session ? momentOf(last, baseline, readSnapshots(last.dir), readSteps(last.dir)) : null;
      const meta = session && last ? readMeta(last.dir) : null;
      const steps = session && last ? readSteps(last.dir) : [];
      const at = moment ? steps.find((x) => x.n === moment.n) : undefined;
      // A failure in words a person can act on: what broke, and what to do.
      const problem = last?.status === "failed" ? problemOf((moment?.note || last.error || "").trim()) : null;
      // The one sentence, for this journey, with its lines placed the way the project's screen places them.
      const pv = last ? projectView(projectOfJourney(listProjects(deps.root), name)?.id ?? null, name) : null;
      const story = pv?.story ?? null;
      // Its app wasn't running, so nothing in it was checked: said as that, never as broke.
      const down = pv?.outage && pv.outage.names.includes(name) ? pv.outage.broke.replace(/, so nothing was checked\.?$/, "") : null;
      return json(res, 200, {
        story, down,
        name, title: st.title, line: st.line, status: last?.status ?? null, at: last?.at ?? null, error: last?.error ? maskEmails(last.error) : null,
        when: last ? whenWord(last.at) : null, steps: stepsOf(steps.length, baseline), firstRun: last?.status === "unchanged" && !!last.firstRun, expect: at?.expect ? maskEmails(at.expect) : null, problem: problem && { ...problem, broke: maskEmails(problem.broke) },
        // Where on the session's clock the moment shows its result: a note sent from here lands on that step.
        stepAt: at ? Math.max(0, (at.tEnd ?? at.t) - 100) / 1000 : null,
        session, video: meta?.video ?? null, changes: last?.changes.length ?? 0,
        others: last ? last.changes.slice(1).map((c) => ({ n: c.n, intent: maskEmails(c.intent) })) : [],
        acceptedAt: baseline?.acceptedAt ?? null, accepted: baseline ? shortDate(baseline.acceptedAt) : null, moment,
        // The next test's place, for Next beside Try it yourself: the one Try goes on to.
        tryNext: (() => {
          const v = projectView(projectOfJourney(listProjects(deps.root), name)?.id ?? null);
          const nx = v.run.find((x) => x.name === name)?.tryNext;
          const r = nx ? v.run.find((x) => x.name === nx) : null;
          return r ? { name: r.name, title: r.title, href: `/watch/j/${r.name}` } : null;
        })(),
      });
    }
    // "That's expected": every difference in a project (or one journey) becomes its normal.
    if (p === "/api/watch/expected" && req.method === "POST") {
      const b = await body<{ project?: string; journey?: string }>();
      const names = b.journey ? [b.journey] : projectView(b.project ?? null).journeys.filter((j) => j.status === "changed").map((j) => j.name);
      const accepted: string[] = [];
      for (const n of names) {
        if (!listJourneys(deps.root).some((j) => j.name === n) || readLast(deps.root, n)?.status !== "changed") continue;
        try { acceptLast(deps.root, n); accepted.push(n); } catch { /* left as it was */ }
      }
      if (accepted.length) deps.activity("journey-accepted", { names: accepted });
      return json(res, 200, { accepted });
    }
    // ---- what the computer and the agent are doing: the requests, the runs, the tests tried by hand ----
    if (p === "/api/watch/activity" && req.method === "GET") {
      const v = projectView(url.searchParams.get("project"));
      const pr = listProjects(deps.root).find((x) => x.id === v.project) ?? null;
      // How each run went, as the project screen counts it: passed, looks different, broke.
      const runStatus = new Map<string, string>();
      for (const n of pr?.journeys ?? []) for (const r of readRuns(deps.root, n)) runStatus.set(r.session, r.status);
      const sessions = list().filter((x) => !!x.journey && !!pr?.journeys.includes(x.journey)).map((x) => ({
        status: runStatus.get(x.id) ?? null,
        id: x.id, title: maskEmails(x.title), startedAt: x.startedAt, endedAt: x.endedAt, steps: x.steps, passed: x.passed, failed: x.failed,
        byHand: TRIED_RE.test(x.title), retakeDid: x.title.endsWith(TRIED_BY_RETAKE), live: x.live, journey: x.journey, pic: x.pic,
      }));
      return json(res, 200, { project: v.project, requests: requestsOf(v.project).map(({ places: _p, ...r }) => r), sessions, agent: agentOf(v.project) });
    }
    if (p === "/api/watch/request" && req.method === "GET") {
      const s = url.searchParams.get("s") ?? "", r = url.searchParams.get("r") ?? "";
      if (!safeId(s) || !/^fix-request(?:-\d+)?$/.test(r)) return json(res, 404, { error: "There is no such request." });
      const t = requestTimelines(watchRoot()).find((x) => path.basename(x.dir) === s && x.request === r);
      const dir = dirFor(s);
      const journey = dir ? journeyOfDir(dir) : null;
      const project = journey ? projectOfJourney(listProjects(deps.root), journey)?.id ?? null : null;
      const found = t ? (requestsOf(project).find((x) => x.session === s && x.request === r) ?? requestView(t)) : null;
      return found ? json(res, 200, found) : json(res, 404, { error: "There is no such request." });
    }
    // ---- what was spotted in the interface ----
    if (p === "/api/watch/spotted" && req.method === "GET") {
      const r = spottedFor(url.searchParams.get("project") ?? projectView(null).project);
      if (!r) return json(res, 200, { project: null, line: null, empty: NOTHING, groups: [] });
      const st = readSpotState(deps.root);
      const kinds = [...new Set(r.sp.findings.map((f) => f.kind))];
      const n = r.sp.findings.length, unsent = r.sp.findings.filter((f) => !st.sent[f.sig]).length;
      const reqs = n - unsent ? requestsOf(r.pr.id) : [];
      return json(res, 200, {
        project: r.pr.id, line: spottedLine(n), empty: NOTHING,
        // Fix all: there while something in the list has not gone to the agent; once all of it has, what happened.
        all: { count: n, unsent, line: n && !unsent ? sentAllLine(n) : null },
        groups: (Object.keys(KIND_WORDS) as (keyof typeof KIND_WORDS)[]).filter((k) => kinds.includes(k)).map((k) => ({ kind: k, words: KIND_WORDS[k], items: r.sp.findings.filter((f) => f.kind === k).map((f) => { const s = st.sent[f.sig]; return spottedView(f, !!s, s ? reqs.find((x) => x.session === s.session && x.request === s.request) ?? null : null); }) })),
        rules: r.sp.rules.from, looked: r.sp.looked, older: r.sp.older, dismissed: r.sp.dismissed,
      });
    }
    const msp = /^\/api\/watch\/spotted\/(dismiss|send)$/.exec(p);
    if (msp && req.method === "POST") {
      const b = await body<{ project?: string; sig?: string }>();
      const r = spottedFor(b.project ?? null);
      const f = r?.sp.findings.find((x) => x.sig === b.sig);
      if (!r || !f) return json(res, 404, { error: "That is no longer spotted." });
      if (msp[1] === "dismiss") { dismiss(deps.root, f); deps.activity("spotted-dismissed", { sig: f.sig }); return json(res, 200, { dismissed: f.sig }); }
      // Send to agent: the person's request, on the session that shows it, with the evidence and a picture of the spot.
      const place = f.places.find((x) => dirFor(x.session)) ?? null;
      const dir = place ? dirFor(place.session) : null;
      if (!place || !dir) return json(res, 409, { error: "The run it was seen in is gone." });
      const sent = await serial(place.session, async () => {
        const n = (readFlagsIn(dir).at(-1)?.n ?? 0) + 1;
        let shot: string | null = null;
        if (place.shot && place.boxes.length) {
          try {
            const png = markedCrop(fs.readFileSync(path.join(dir, place.shot)), place);
            if (png) { shot = `shots/spotted-${String(n).padStart(2, "0")}.png`; fs.mkdirSync(path.join(dir, "shots"), { recursive: true }); fs.writeFileSync(path.join(dir, shot), png); }
          } catch { /* the words still say it */ }
        }
        shot ??= place.shot;
        appendFlag(dir, { kind: "note", step: place.n, time: place.t ?? 0, at: new Date().toISOString(), note: requestNote(f), screenshot: shot, url: place.url, source: "spotted" });
        const w = writeFixRequest(dir, { only: [n] });
        if (w) writeReport(dir);
        return w;
      });
      if (!sent) return json(res, 409, { error: "It could not be sent." });
      const st = readSpotState(deps.root);
      st.sent[f.sig] = { at: new Date().toISOString(), session: place.session, request: sent.name };
      writeSpotState(deps.root, st);
      deps.activity("fix-request", { dir, request: sent.name, notes: sent.notes, brief: sent.md, json: sent.json });
      return json(res, 200, { sent: f.sig, request: sent.name });
    }
    // Fix all, after the person confirmed it in the window: every finding in the list, one request.
    if (p === "/api/watch/spotted/all" && req.method === "POST") {
      const b = await body<{ project?: string }>();
      const r = spottedFor(b.project ?? null);
      if (!r || !r.sp.findings.length) return json(res, 404, { error: "Nothing is left to send." });
      const home = homeSession(deps.outRoot(), r.sp.findings);
      if (!home || !dirFor(home)) return json(res, 409, { error: "The runs they were seen in are gone." });
      let sent;
      try { sent = await serial(home, async () => sendAllSpotted({ root: deps.root, outRoot: deps.outRoot(), project: { id: r.pr.id, name: r.pr.name }, findings: r.sp.findings, session: home })); }
      catch (e) { return json(res, 409, { error: (e as Error).message }); }
      if (!sent) return json(res, 409, { error: "It could not be sent." });
      deps.activity("fix-request", { dir: sent.dir, request: sent.request, notes: sent.sent, brief: sent.md, json: sent.json });
      return json(res, 200, { sent: sent.sent, request: sent.request, line: sentAllLine(sent.sent) });
    }
    // ---- a page to send someone ----
    // The fixes a Share can show first: journeys that failed before and pass now.
    if (p === "/api/watch/share/fixes" && req.method === "GET") {
      const what = url.searchParams.get("what") || "all";
      const { fixesIn } = await import("../watch/fix-share.js");
      const all = listJourneys(deps.root).map((j) => j.name);
      const names = what === "all" ? all : all.includes(what) ? [what] : listProjects(deps.root).find((x) => x.id === what)?.journeys ?? [];
      return json(res, 200, { fixes: fixesIn(deps.root, deps.outRoot(), names) });
    }
    // Show the fix: the run before beside the run after, as one folder to send.
    if (p === "/api/watch/share/fix" && req.method === "POST") {
      const b = await body<{ journey?: string; notes?: boolean }>();
      try {
        const { buildFixShare, PUT_IT_ONLINE } = await import("../watch/fix-share.js");
        const { ensureShareServer, shareRoot, shareUrl } = await import("../share.js");
        const s = buildFixShare({ root: deps.root, outRoot: deps.outRoot(), journey: String(b.journey ?? ""), notes: b.notes === true });
        const port = await ensureShareServer(shareRoot(deps.outRoot()));
        return json(res, 200, { url: shareUrl(s.name, port), name: s.name, folder: s.dir, headline: s.view.headline, title: s.view.title, before: !!s.view.before, online: PUT_IT_ONLINE, notes: b.notes === true });
      } catch (e) { return json(res, 400, { error: (e as Error).message }); }
    }
    // The folder of a share, in Finder: what to put online, without a terminal.
    if (p === "/api/watch/share/reveal" && req.method === "POST") {
      const b = await body<{ name?: string }>();
      const { shareRoot } = await import("../share.js");
      const name = String(b.name ?? "");
      const file = path.join(shareRoot(deps.outRoot()), name, "index.html");
      if (!/^[a-z0-9][a-z0-9-]*$/.test(name) || !fs.existsSync(file)) return json(res, 404, { error: "That page is gone. Make it again." });
      if (process.platform === "darwin") spawn("open", ["-R", file], { stdio: "ignore", detached: true }).unref();
      return json(res, 200, { folder: path.dirname(file) });
    }
    // The page as one file to attach: <folder>.zip beside the folder, shown in Finder.
    if (p === "/api/watch/share/zip" && req.method === "POST") {
      const b = await body<{ name?: string }>();
      const { shareRoot } = await import("../share.js");
      const name = String(b.name ?? "");
      const root = shareRoot(deps.outRoot());
      const folder = path.join(root, name), zip = `${folder}.zip`;
      if (!/^[a-z0-9][a-z0-9-]*$/.test(name) || !fs.existsSync(path.join(folder, "index.html"))) return json(res, 404, { error: "That page is gone. Make it again." });
      fs.rmSync(zip, { force: true });
      const made = await new Promise<boolean>((done) => {
        const [cmd, args, cwd] = process.platform === "darwin" ? ["ditto", ["-c", "-k", "--keepParent", folder, zip], root] : ["zip", ["-rq", zip, name], root];
        execFile(cmd as string, args as string[], { cwd: cwd as string, timeout: 120_000 }, (err) => done(!err && fs.existsSync(zip)));
      });
      if (!made) return json(res, 500, { error: "The zip could not be made. Show the folder and zip it there." });
      if (process.platform === "darwin") spawn("open", ["-R", zip], { stdio: "ignore", detached: true }).unref();
      return json(res, 200, { zip: path.basename(zip), path: zip });
    }
    if (p === "/api/watch/share" && req.method === "POST") {
      const b = await body<{ what?: string; notes?: boolean }>();
      const what = String(b.what ?? "all");
      try {
        const { buildWatchShare } = await import("../watch/share.js");
        const { ensureShareServer, shareRoot, shareUrl } = await import("../share.js");
        const s = buildWatchShare({ root: deps.root, outRoot: deps.outRoot(), what, notes: b.notes === true });
        const port = await ensureShareServer(shareRoot(deps.outRoot()));
        // Made again: the same link now opens this page, and the window says so.
        return json(res, 200, { url: shareUrl(s.name, port), name: s.name, title: s.title, runs: s.items.length, notes: b.notes === true, replaced: s.replaced ? whenWord(s.replaced) : null });
      } catch (e) { return json(res, 400, { error: (e as Error).message }); }
    }
    // ---- adding an app ----
    if (p === "/api/watch/spaces" && req.method === "POST") {
      const b = await body<{ url?: string; test?: boolean }>();
      if (!b.url || !originOf(b.url) || typeof b.test !== "boolean") return json(res, 400, { error: "an app's address, and yes or no" });
      return json(res, 200, { origin: markSpace(deps.root, b.url, b.test), test: b.test });
    }
    if (p === "/api/watch/suggest" && req.method === "POST") {
      const b = await body<{ url?: string }>();
      const raw = String(b.url ?? "").trim();
      const url = withScheme(raw);
      const origin = originOf(url);
      if (!origin) return json(res, 400, { error: "That is not an app's address — something like app.example.com." });
      const going = [...jobs.values()].find((j) => j.origin === origin && (j.phase === "exploring" || j.phase === "adding"));
      if (going) return json(res, 200, jobView(going));
      const job: SuggestJob = { id: "s" + Date.now().toString(36), url, origin, host: new URL(origin).host, phase: "exploring", line: "", exploration: null, suggestion: null, signInError: null, results: null, error: null, at: Date.now() };
      jobs.set(job.id, job);
      for (const [k, j] of jobs) if (Date.now() - j.at > 6 * 3600_000) jobs.delete(k);
      void look(job, false);
      return json(res, 200, jobView(job));
    }
    const ms = /^\/api\/watch\/suggest\/(s[a-z0-9]+)(?:\/(continue|add|describe))?$/.exec(p);
    if (ms) {
      const job = jobs.get(ms[1]);
      if (!job) return json(res, 404, { error: "That look is over — give the address again." });
      if (!ms[2] && req.method === "GET") return json(res, 200, jobView(job));
      if (req.method !== "POST") return json(res, 405, { error: "method not allowed" });
      // A test in the person's own words: written by the AI set up here, from what Retake saw, then
      // put at the top of the list, ticked. Adding it runs it once, like every other.
      if (ms[2] === "describe") {
        const b = await body<{ words?: string }>();
        if (!job.exploration || !job.suggestion || job.phase !== "ready") return json(res, 409, { error: "Look around the app first." });
        if (job.describing) return json(res, 200, jobView(job));
        job.describing = true; job.describeError = null;
        void (async () => {
          try {
            const { describeJourney, keepSuggestion } = await import("../watch/suggest.js");
            const got = await describeJourney(job.exploration!, String(b.words ?? ""));
            job.suggestion!.proposals = [got, ...job.suggestion!.proposals.filter((q) => q.title.toLowerCase() !== got.title.toLowerCase())];
            keepSuggestion(deps.root, job.suggestion!);
          } catch (e) { job.describeError = (e as Error).message.split("\n")[0]; }
          finally { job.describing = false; }
        })();
        return json(res, 200, jobView(job));
      }
      if (ms[2] === "continue") {
        const b = await body<{ skip?: boolean }>();
        if (b.skip && job.exploration) { job.phase = "exploring"; void propose(job, job.exploration); return json(res, 200, jobView(job)); }
        job.phase = "exploring";
        void look(job, true);
        return json(res, 200, jobView(job));
      }
      const b = await body<{ pick?: number[]; project?: string }>();
      const pick = (b.pick ?? []).filter((n) => Number.isInteger(n) && n >= 1 && n <= (job.suggestion?.proposals.length ?? 0));
      if (!job.suggestion || !pick.length) return json(res, 400, { error: "Tick at least one." });
      // Which project: the one already watching this site, else the person's pick, else a new one for it.
      const w = projectForSite(deps.root, job.origin, appName(job));
      const picked = w.existing ?? listProjects(deps.root).find((x) => x.id === b.project) ?? null;
      const folder = projectFolder(deps.root, picked ?? w.fresh, !picked);
      job.addedTo = { id: (picked ?? w.fresh).id, name: (picked ?? w.fresh).name };
      // How the app starts, when Retake already learnt it for this address (an agent's start_app): kept with the project.
      if (folder) adoptStart(deps.root, folder, job.origin);
      job.phase = "adding"; job.line = "";
      void (async () => {
        try {
          const { addJourneys } = await import("../watch/suggest.js");
          // Each test's first run, counted: "2 of 3". The line only ever moves on, never back to an earlier stage.
          job.adding = { n: 0, total: pick.length, title: "", since: Date.now() };
          job.results = await addJourneys({ root: deps.root, out: deps.outRoot(), suggestion: job.suggestion!, pick, folder, log: (l) => {
            job.line = l.replace(/^[▶✓✗]\s*/, "");
            const m = /^▶ (.+): its first run$/.exec(l);
            if (m && job.adding) job.adding = { n: Math.min(job.adding.total, job.adding.n + 1), total: job.adding.total, title: m[1], since: job.adding.since };
          } });
          job.phase = "done";
          deps.activity("journeys-added", { origin: job.origin, added: job.results.filter((r) => r.added).map((r) => r.name) });
        } catch (e) { job.phase = "error"; job.error = (e as Error).message.split("\n")[0]; }
      })();
      return json(res, 200, jobView(job));
    }

    if (p === "/api/watch/speed" && req.method === "POST") {
      const b = await body<{ speed?: string }>();
      if (!isSpeed(b.speed)) return json(res, 400, { error: "speed is watch (Play) or step (Pause)" });
      speed = b.speed;
      try { fs.mkdirSync(path.dirname(speedFile), { recursive: true }); fs.writeFileSync(speedFile, speed); } catch { /* kept in memory */ }
      for (const l of live.values()) { wake(l); push(l.id); }
      return json(res, 200, { speed });
    }
    if (p === "/api/watch/sessions" && req.method === "POST") {
      const b = await body<{ id?: string; dir?: string; title?: string; startedAt?: string; fix?: { repo?: string; command?: string } | null }>();
      if (!b.id || !safeId(b.id) || !b.dir || path.basename(b.dir) !== b.id || !fs.existsSync(path.join(b.dir, "session.json"))) return json(res, 400, { error: "a session needs its id and the folder it writes to" });
      const had = live.get(b.id);
      const l: Live = had ?? {
        id: b.id, dir: path.resolve(b.dir), title: String(b.title ?? b.id), startedAt: Date.parse(b.startedAt ?? "") || Date.now(),
        frame: null, url: "", scenario: null, next: 0, hold: false, waiting: false, ended: false,
        fix: b.fix?.repo && b.fix?.command ? { repo: b.fix.repo, command: b.fix.command } : null,
        mjpeg: new Set(), echo: null, waiters: new Set(), lastSeen: Date.now(),
      };
      live.set(b.id, l);
      deps.activity("watch", { id: l.id, title: l.title, link: `/watch/${l.id}` });
      push(l.id);
      return json(res, 200, { ok: true, ...control(l) });
    }

    const m = /^\/api\/watch\/([a-z0-9-]+)(?:\/(stream|live\.mjpg|frame|event|wait|next|hold|flag|flag\/remove|note|fix|fix\/undo))?$/.exec(p);
    if (!m) return json(res, 404, { error: "not found" });
    const id = m[1], sub = m[2] ?? "";
    const dir = dirFor(id);
    if (!dir) return json(res, 404, { error: "no such session" });
    const l = live.get(id);
    if (l) l.lastSeen = Date.now();

    if (!sub && req.method === "GET") return json(res, 200, state(id));

    if (sub === "stream" && req.method === "GET") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
      const send = (s: unknown) => res.write(`event: state\ndata: ${JSON.stringify(s)}\n\n`);
      send(state(id));
      const set = watchers.get(id) ?? new Set();
      watchers.set(id, set);
      set.add(send);
      const beat = setInterval(() => res.write(": ping\n\n"), 20_000);
      req.on("close", () => { set.delete(send); clearInterval(beat); });
      return true;
    }

    if (sub === "live.mjpg" && req.method === "GET") {
      res.writeHead(200, { "content-type": "multipart/x-mixed-replace; boundary=frame", "cache-control": "no-store", connection: "keep-alive" });
      // Each part is closed by the next boundary at once, so the browser
      // shows a frame the moment it arrives rather than when the next comes.
      res.write("--frame\r\n");
      if (l?.frame) { writePart(res, l.frame); writePart(res, l.frame); }
      if (!l) return true;
      l.mjpeg.add(res);
      req.on("close", () => l.mjpeg.delete(res));
      return true;
    }

    if (sub === "frame" && req.method === "POST") {
      const b = await body<{ data?: string; url?: string }>();
      if (!l) return json(res, 409, { error: "not live" });
      if (b.data) {
        l.frame = Buffer.from(b.data, "base64");
        const frame = l.frame;
        for (const r of l.mjpeg) if (r.writableLength < 4_000_000) writePart(r, frame);
        if (l.echo) clearTimeout(l.echo);
        l.echo = setTimeout(() => { l.echo = null; if (l.frame === frame) for (const r of l.mjpeg) writePart(r, frame); }, 150);
      }
      if (b.url) l.url = b.url;
      return json(res, 200, control(l));
    }

    if (sub === "event" && req.method === "POST") {
      const b = await body<{ kind?: string; url?: string; scenario?: string | null }>();
      if (!l) return json(res, 409, { error: "not live" });
      if (b.url) l.url = b.url;
      if (b.kind === "scenario") l.scenario = b.scenario ?? null;
      if (b.kind === "end") {
        l.ended = true; l.waiting = false; l.hold = false;
        for (const r of l.mjpeg) r.end();
        l.mjpeg.clear();
        wake(l);
        scheduleFix(id);
      }
      push(id);
      return json(res, 200, control(l));
    }

    if (sub === "wait" && req.method === "GET") {
      const after = Number(url.searchParams.get("after") ?? 0);
      const ms = Math.min(Math.max(Number(url.searchParams.get("ms") ?? 1500), 0), 30_000);
      if (!l || l.ended || l.next > after) return json(res, 200, control(l));
      const was = { speed, hold: l.hold };
      await new Promise<void>((done) => {
        const finish = () => { clearTimeout(t); l.waiters.delete(check); req.off("close", finish); done(); };
        const check = () => { if (l.next > after || speed !== was.speed || l.hold !== was.hold || l.ended) finish(); };
        const t = setTimeout(finish, ms);
        l.waiters.add(check);
        req.on("close", finish);
        l.waiting = true;
        push(id);
      });
      if (!l.waiters.size) l.waiting = false;
      push(id);
      return json(res, 200, control(l));
    }

    if (sub === "next" && req.method === "POST") {
      if (!l || l.ended) return json(res, 409, { error: "not live" });
      l.next++;
      wake(l);
      push(id);
      return json(res, 200, control(l));
    }

    if (sub === "hold" && req.method === "POST") {
      const b = await body<{ on?: boolean }>();
      if (l && !l.ended) { l.hold = !!b.on; wake(l); push(id); }
      return json(res, 200, control(l));
    }

    if (sub === "flag" && req.method === "POST") {
      const b = await body<{ kind?: string; note?: string; time?: number }>();
      const kind: FlagRecord["kind"] = b.kind === "note" ? "note" : "unclear";
      const isLive = !!l && !l.ended;
      const source: FlagRecord["source"] = isLive ? "live" : "replay";
      const meta = readMeta(dir);
      const startMs = l?.startedAt ?? Date.parse(meta?.startedAt ?? "");
      const time = isLive ? (Date.now() - startMs) / 1000 : Math.max(0, Number(b.time ?? 0));
      const flag = await serial(id, async () => {
        const n = (readFlagsIn(dir).at(-1)?.n ?? 0) + 1;
        const steps = readSteps(dir);
        const step = stepAt(steps, time * 1000);
        const shot = await shotFor(id, dir, n, source, time);
        const url0 = isLive ? l!.url : steps.find((s) => s.n === step)?.url ?? "";
        const f = appendFlag(dir, { kind, step, time: Math.round(time * 100) / 100, at: new Date().toISOString(), note: String(b.note ?? "").slice(0, 500), screenshot: shot, url: url0, source });
        if (meta?.endedAt) writeReport(dir);
        return f;
      });
      // Already counting down to send? Then this one goes too, and the person gets their ten seconds again.
      if (fixes.has(id)) scheduleFix(id);
      push(id);
      return json(res, 200, { flag });
    }

    if (sub === "note" && req.method === "POST") {
      const b = await body<{ n?: number; note?: string }>();
      const f = await serial(id, async () => {
        const r = updateFlag(dir, Number(b.n), { note: String(b.note ?? "").slice(0, 500) });
        if (r && readMeta(dir)?.endedAt) writeReport(dir);
        return r;
      });
      push(id);
      return f ? json(res, 200, { flag: f }) : json(res, 404, { error: "no such flag" });
    }

    if (sub === "fix" && req.method === "POST") {
      if (l && !l.ended) return json(res, 409, { error: "the session is still running" });
      const pf = fixes.get(id) ?? scheduleFix(id);
      return json(res, 200, { pending: pf ? { sendAt: pf.sendAt, notes: pf.notes } : null });
    }
    // Taking a note back: the window's Undo after "Tell your agent" undoes all of it.
    // A note already sent to be fixed stays: that request has gone.
    if (sub === "flag/remove" && req.method === "POST") {
      const b = await body<{ n?: number }>();
      const n = Number(b.n);
      const removed = await serial(id, async () => {
        const flags = readFlagsIn(dir);
        const f = flags.find((x) => x.n === n);
        if (!f || f.fix) return false;
        writeFlagsIn(dir, flags.filter((x) => x !== f));
        if (f.screenshot && /^shots\/flag-\d+\.jpg$/.test(f.screenshot)) fs.rmSync(path.join(dir, f.screenshot), { force: true });
        if (readMeta(dir)?.endedAt) writeReport(dir);
        return true;
      });
      push(id);
      return json(res, removed ? 200 : 409, removed ? { removed: n } : { error: "no such note, or it has already gone to be fixed" });
    }
    if (sub === "fix/undo" && req.method === "POST") {
      const pf = fixes.get(id);
      if (pf) { clearTimeout(pf.timer); fixes.delete(id); }
      push(id);
      return json(res, 200, { undone: !!pf });
    }
    return json(res, 405, { error: "method not allowed" });
  }

  return { handlePage, handleApi };
}

function writePart(res: http.ServerResponse, jpeg: Buffer) {
  res.write(`Content-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\n\r\n`);
  res.write(jpeg);
  res.write("\r\n--frame\r\n");
}
