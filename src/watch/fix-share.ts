/** The client view of a fix: one page a studio sends its client to show a
    fix held, made from two real runs of one journey, the run before the fix
    and the run after.

    `retake watch share <journey> --fix [--before <session>] [--after <session>]`
    builds it. The after run is the journey's newest run unless named; the
    before run is the newest earlier one that failed or looked different.
    With no such run, the page says so and shows only how it works now: a
    before is never made up, and the after run is never shown as one.

    The page says in one sentence what the comparison found, then shows the
    two runs side by side, one step at a time, each with its own picture and
    how that step went in plain words; Play steps through both. "Still an
    issue" and "Looks right" open a reply the client copies into the
    conversation the link came in. Nothing is sent from the page. The
    window's Share offers it first when a test failed before and passes now.

    It is ONE folder, `<outputs>/.shares/fix-<journey>/`: index.html and the
    pictures it shows, nothing else. It opens from disk or from any static
    host, asks nothing of any server, and loads nothing from anywhere. The
    pictures are the sessions' own, so whatever a journey masked is still
    masked; the person's notes are on it only when they ask (`notes`).
    Where it goes from here is the person's call. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { brandCss, markFavicon, wordmark } from "../brand.js";
import { shareRoot } from "../share.js";
import { compareSnapshots, keyOf, maskEmails, normLine, textDiff, type Snapshot, type StepChange } from "./compare.js";
import { baselineDir, listJourneys, loadPicture, problemOf, readBaseline, readRuns, readSnapshots, type RunRecord } from "./journey-store.js";
import { readFlagsIn, readJson, readMeta, readSteps, safeId, type StepRecord } from "./session.js";
import { journeyMeta } from "./spaces.js";
import { listProjects } from "./projects.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NAME = /^[a-z0-9][a-z0-9-]*$/;

/** The sentence the page carries when there is nothing from before the fix. */
const SAME_HEADLINE = "Both runs pass, and look the same.";
export const NO_BEFORE = "No run from before the fix was recorded; this shows how it works now.";
/** The one line said once the folder is made. */
export const PUT_IT_ONLINE = "Send the folder as it is: zip it and attach it.";

type Box = { x: number; y: number; width: number; height: number };
/** Where a window marks what changed, as shares of its picture: a box round what is new or
    different in that run, or (`gap`) a line where something the other run shows is missing. */
export type Mark = Box & {
  /** A slot where the before run lacks a row the after run shows: a soft red ghost of it, "Missing here". */
  gap?: true;
  /** The change the step is about (the new row, or the slot it is missing from): filled, not only outlined. */
  main?: true;
  /** Something new after the fix (the row a data test made, or a row the before run lacks): labelled "Added". */
  added?: boolean;
  /** The mark is the row's own box, recorded with the page (its colour bar and all): no room added here. Its corner
      radius in CSS pixels, and the card it sits in, so the mark drawn on it stays inside the card. */
  exact?: true; r?: number; card?: Box & { r?: number };
  /** The row already says "New" itself (the app's own pill): a tag would say it twice. */
  says?: true;
};
/** What the moment of difference brings forward: the part kept bright while the rest dims, and
    the part both windows zoom onto. */
export type Spot = { bright: Box; zoom: Box };
/** One run's side of a step: its picture and how it went, or why there is nothing. */
export type FixSide =
  | {
      n: number; of: number; result: "pass" | "fail" | null;
      /** The whole sentence: "Failed. The new booking is not in the list." */
      line: string;
      /** The words in the frame's corner: "The new booking is not in the list". */
      status: string;
      /** The same, short enough for a phone's top bar: the run's words when they are short, else Failed or Passed. */
      short: string;
      /** fail; pass where the step changed to passing; changed where it passes and looks different; "" otherwise. */
      tone: "pass" | "fail" | "changed" | "";
      pic: string | null; ratio: number | null; notes: string[];
      /** What changed, marked on this run's own picture, from this run's own lines. */
      marks: Mark[];
      /** The picture's lines of text, as shares of it: a mark's room, word and number keep clear of them. */
      texts: [number, number, number, number][];
      /** The page's width in CSS pixels when the picture was taken (a recorded corner radius is in those). */
      vw: number | null;
      /** Where the moment of difference is on this picture, when this step is it. */
      spot: Spot | null;
      /** What the step touched on the screen before it (the previous step's picture), as Watch
         recorded it: where it was pressed, or the list chosen from. Empty when nothing was
         recorded or it happened on a screen that is not pictured. Never made up. */
      acts: { x: number; y: number; click: boolean; box?: Box; stays?: boolean; typed?: { text: string; secret?: true } }[];
      /** The page arriving during the step, as Watch recorded it (a reload, a new page, back, a new tab), with the
         words that say it: Play shows each one so the result never just appears. Never made up. */
      went?: { kind: "reload" | "nav" | "back" | "tab"; words: string }[];
      /** A step that did its work on pages of its own (one step that fills a form and sends it): each
         press it made there, on the screen as it was at that press (the run's own still), for Play to
         show before the result. Presses on a sign-in page are left out. Never made up. */
      walk?: { pic: string; x: number; y: number; click: boolean; box?: Box }[];
    }
  | { absent: string };
export type FixStep = { name: string; changed: boolean; before: FixSide | null; after: FixSide; caption?: string | null };
export type FixRun = { session: string; dir: string; at: string; failed: boolean; record: RunRecord | null };
export type FixView = {
  /** With no before: a failing step was marked against the run accepted as normal. */
  againstNormal?: boolean;
  /** How much of each picture's height holds anything: the lowest line across every step of both
      runs, with a little room, as a share of the picture. The frame shows that much, no empty page. */
  extent: number;
  /** The app didn't start in one of the runs (not running, not found, no answer), and which: no verdict is given. */
  down?: "before" | "after";
  /** The one frame for the whole of Play: the smallest part of the page that holds everything the steps
      press, mark or change, with the lines that label them (the row, its heading, the total), grown to
      whole lines so no word is cut, and never the page's empty margins or its menus unless a step is there. */
  camera?: Box | null;
  journey: string; title: string; headline: string;
  /** The app, by its name, for the bar over both windows: the project the test is in, else none. */
  app?: string | null;
  /** The line under the headline, when there is one: what the step did before the fix and after. */
  line: string | null;
  /** What was compared, for How it works. */
  sub: string;
  before: FixRun | null; after: FixRun;
  steps: FixStep[]; start: number;
  /** Words for the reply when the client says it looks right. */
  okReply: string;
  /** The step the fix made pass, by its place on the page; -1 when no step was fixed. */
  fixedAt: number;
};
export type FixShare = { name: string; dir: string; view: FixView };

const recordOf = (dir: string) => readJson<RunRecord | null>(path.join(dir, "journey.json"), null);

/** The app could not be reached (not running, its address not found, no answer): the same kinds
    Watch's outage line names (outcome.ts), raw or in the words shown. */
const UNREACHABLE = /net::ERR_(?:CONNECTION_REFUSED|NAME_NOT_RESOLVED|CONNECTION_RESET|CONNECTION_CLOSED|CONNECTION_TIMED_OUT|TIMED_OUT)|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|The app wasn’t running|address couldn’t be found|didn’t answer/i;

/** A run that failed because the app was down, not because a step went wrong: it stopped before
    anything could be done (no step, or at its first) for a reason of that kind. Nothing is fixed
    when such a run is followed by a passing one: the app only came back. */
export function outageRun(dir: string): boolean {
  const steps = readSteps(dir), rec = recordOf(dir);
  const stop = steps.find((s) => s.result !== "pass");
  if (stop && stop.n !== 1) return false;
  if (!stop && steps.length) return false;
  return UNREACHABLE.test(`${stop?.note ?? ""} ${rec?.error ?? ""} ${readMeta(dir)?.problem ?? ""}`);
}
const failedRun = (steps: StepRecord[], rec: RunRecord | null) => !!rec?.error || !steps.length || steps.some((s) => s.result !== "pass");
const sentence = (s: string) => { const t = s.trim().replace(/\s+/g, " "); return t ? t[0].toUpperCase() + t.slice(1) + (/[.!?…]$/.test(t) ? "" : ".") : ""; };
const quoted = (t: string) => `“${t}”`;
const list = (ns: number[]) => ns.length === 1 ? String(ns[0]) : `${ns.slice(0, -1).join(", ")} and ${ns.at(-1)}`;

/** The two runs a client view is made of. `after` is the journey's newest run
    unless named; `before` the newest run before it that failed or looked
    different, unless named; null when there is none. A named session must be
    a run of this journey, and the before must come first. */
export function fixRuns(root: string, outRoot: string, journey: string, o: { before?: string; after?: string } = {}): { before: FixRun | null; after: FixRun; failedBefore: FixRun | null } {
  const j = listJourneys(root).find((x) => x.name === journey);
  if (!j) {
    const all = listJourneys(root).map((x) => x.name);
    throw new Error(`no journey called "${journey}"${all.length ? ` — there are: ${all.join(", ")}` : ""}`);
  }
  // Every run of this journey still on disk, oldest first.
  const seen = new Set<string>();
  const runs = readRuns(root, journey).filter((r) => !seen.has(r.session) && seen.add(r.session) && fs.existsSync(path.join(r.dir, "session.json")));
  const own = (id: string, flag: string): (typeof runs)[number] => {
    if (!safeId(id)) throw new Error(`${flag} wants a session id, as \`retake watch sessions\` lists them`);
    const r = runs.find((x) => x.session === id);
    if (r) return r;
    const dir = path.join(outRoot, "watch", id);
    const rec = recordOf(dir);
    if (rec?.journey === journey && fs.existsSync(path.join(dir, "session.json"))) return { at: rec.at, session: id, dir, status: rec.status, scheduled: rec.scheduled };
    throw new Error(`${flag} ${id} is not a run of "${journey}" — \`retake watch sessions\` lists the runs`);
  };
  const toRun = (r: (typeof runs)[number]): FixRun => {
    const rec = recordOf(r.dir);
    return { session: r.session, dir: r.dir, at: rec?.at ?? r.at, failed: failedRun(readSteps(r.dir), rec), record: rec };
  };
  const a = o.after ? own(o.after, "--after") : runs.at(-1);
  if (!a) throw new Error(`"${journey}" has not run yet — \`retake watch run ${journey}\` first`);
  let b: (typeof runs)[number] | undefined;
  if (o.before) {
    b = own(o.before, "--before");
    if (b.session === a.session) throw new Error("--before and --after are the same run: the before has to be a run from before the fix");
    if (b.at >= a.at) throw new Error(`--before ${b.session} ran after ${a.session}: the before has to come first`);
  } else {
    // An outage (the app was down) is no before: nothing in the app was broken then.
    b = runs.filter((r) => r.at < a.at && r.session !== a.session && (r.status === "changed" || (r.status === "failed" && !outageRun(r.dir)))).at(-1);
  }
  // The newest earlier run that really failed: what a fix is measured against when the run just before now only
  // looked different (a fix is often followed by a run that looks different, then another that looks the same).
  const f = runs.filter((r) => r.at < a.at && r.session !== a.session && r.status === "failed" && !outageRun(r.dir)).at(-1);
  return { before: b ? toRun(b) : null, after: toRun(a), failedBefore: f ? toRun(f) : null };
}


/** What the page says and shows, from the two runs alone. `copy` puts a
    picture in the page's folder and returns its address there. */
export function fixView(o: { journey: string; before: FixRun | null; after: FixRun; notes?: boolean; copy: (from: string, as: string) => string | null; root?: string }): FixView {
  const { before, after } = o;
  const title = maskEmails(readMeta(after.dir)?.title ?? after.record?.title ?? o.journey);
  const aSteps = readSteps(after.dir), bSteps = before ? readSteps(before.dir) : [];
  const aSnaps = readSnapshots(after.dir), bSnaps = before ? readSnapshots(before.dir) : [];
  const snapOf = (snaps: Snapshot[], n: number) => snaps.find((s) => s.n === n) ?? null;
  const flagsOf = (run: FixRun | null) => (o.notes && run ? readFlagsIn(run.dir).filter((f) => f.note.trim()) : []);
  // The client never saw the test's own sample value ("Test entry", "Watch check" in older tests): it is "the test entry" to them.
  let made: string[] = [];
  try { const j = o.root ? listJourneys(o.root).find((x) => x.name === o.journey) : null; if (j) made = journeyMeta(fs.readFileSync(j.file, "utf8")).makes; } catch { /* no file: the words stay */ }
  const plainForClient = (t: string) => made.reduce((w, v) => w.split(quoted(v)).join("the test entry"), t);

  // Steps are matched by what they say they do, as Watch matches a run with its normal.
  const pool = new Map<string, StepRecord[]>();
  for (const s of bSteps) pool.set(keyOf(s), [...(pool.get(keyOf(s)) ?? []), s]);
  const pairs: [StepRecord | null, StepRecord | null][] = aSteps.map((s) => [pool.get(keyOf(s))?.shift() ?? null, s]);
  for (const s of bSteps) if (!pairs.some(([x]) => x === s)) pairs.push([s, null]);

  const side = (run: FixRun, s: StepRecord, all: StepRecord[], snaps: Snapshot[], changed: boolean, label: "before" | "after", looks = false, marks: Mark[] = [], spot: Spot | null = null): FixSide => {
    const snap = snapOf(snaps, s.n);
    // The picture Watch compared, else the step's own screenshot: the session's files, masks and all.
    // A data journey's own result after the fix: the picture with the row it added still in it.
    const own = label === "after" && s.result === "pass" && snap?.madeShot && snap.madeBox && fs.existsSync(path.join(run.dir, snap.madeShot)) ? snap.madeShot : null;
    const from = own ? path.join(run.dir, own) : snap?.shot ? path.join(run.dir, snap.shot) : s.screenshot ? path.join(run.dir, s.screenshot) : null;
    const pic = from ? o.copy(from, `${label}-${String(s.n).padStart(2, "0")}`) : null;
    const reason = (s.note || (s.result !== "pass" ? run.record?.error ?? "" : "")).trim();
    const said = reason ? sentence(plainForClient(s.result === "pass" ? reason : problemOf(reason).broke)) : "";
    const word = s.result === "pass" ? "Passed." : s.result === "fail" ? "Failed." : "Didn’t finish.";
    // Said only where the result is the same and the page is not: a step that now passes says so already.
    const different = looks && label === "after" && s.result === "pass" ? " Looks different from before the fix." : "";
    return {
      n: s.n, of: all.length, result: s.result,
      line: maskEmails(`${word}${different}${said ? ` ${said}` : ""}`),
      status: maskEmails(different ? "Looks different" : said ? said.replace(/\.$/, "") : word.replace(/\.$/, "")),
      short: maskEmails(different ? "Looks different" : said && said.replace(/\.$/, "").length <= 20 ? said.replace(/\.$/, "") : word.replace(/\.$/, "")),
      tone: s.result === "pass" ? (different ? "changed" : changed ? "pass" : "") : "fail",
      pic, ratio: snap?.width && snap.height ? snap.width / snap.height : null,
      notes: flagsOf(run).filter((f) => f.step === s.n).map((f) => maskEmails(f.note.trim())),
      marks, spot,
      vw: snap?.view?.width ?? null,
      texts: (snap?.items ?? []).flatMap((it) => (it.box ? [[+it.box.x.toFixed(4), +it.box.y.toFixed(4), +it.box.width.toFixed(4), +it.box.height.toFixed(4)] as [number, number, number, number]] : [])),
      acts: actsOn(s, all, snaps, run.dir),
      went: wentOf(s, all),
      walk: actsOn(s, all, snaps, run.dir).length ? [] : walkOf(s, run.dir, (from, as) => o.copy(from, as), label),
    };
  };
  // Where the before run stopped short: the first step that did not pass.
  const bStop = bSteps.find((s) => s.result !== "pass");
  const fixed: number[] = [], changedNs: number[] = [];
  const steps: FixStep[] = pairs.map(([b, a]) => {
    const n = (a ?? b)!.n;
    let change: StepChange | null = null;
    if (before && b && a) {
      const sb = snapOf(bSnaps, b.n), sa = snapOf(aSnaps, a.n);
      if (sb && sa) change = compareSnapshots([sb], [sa], (s, w) => loadPicture(w === "before" ? before.dir : after.dir, s))[0] ?? null;
      else if (b.result !== a.result) change = { n, scenario: a.scenario, intent: a.intent, kinds: ["result"], before: null, after: null, t: null, tEnd: null };
    }
    const changed = !!before && (!!change || !a || !b);
    if (changed) changedNs.push(n);
    if (before && b && a && b.result !== "pass" && a.result === "pass") fixed.push(n);
    const sb = b ? snapOf(bSnaps, b.n) : null, sa = a ? snapOf(aSnaps, a.n) : null;
    const marks = change && sb && sa ? changeMarks(sb, sa, change) : { before: [], after: [], spot: { before: null, after: null } };
    // What the test added, after the fix, is the one thing marked on that side: the exact row it made,
    // not every line that differs from a page that broke (the heading, the table's header, older rows).
    if (sa?.madeShot && sa.madeBox && a?.result === "pass" && before && b && b.result !== "pass") {
      const m = sa.madeBox, vw = sa.view?.width || sa.width || 1280, vh = sa.view?.height || sa.height || 800;
      const px = 10 / vw, py = 6 / vh;
      const bright: Mark = { x: Math.max(0, m.x - px), y: Math.max(0, m.y - py), width: Math.min(1, m.width + 2 * px), height: Math.min(1, m.height + 2 * py), main: true, added: true };
      marks.after = [bright];
      marks.spot.after = { bright, zoom: { x: m.x, y: m.y, width: m.width, height: m.height } };
    }
    const absentBefore = (): FixSide => ({ absent: bStop && bStop.n < n ? `Before the fix, the test stopped at step ${bStop.n}, so it never got here.` : "This step was not in the run before the fix." });
    return {
      name: maskEmails((a ?? b)!.intent),
      changed,
      caption: before && a && b ? amountCaption(b.note, a.note) : null,
      before: before ? (b ? side(before, b, bSteps, bSnaps, changed, "before", false, marks.before, marks.spot.before) : absentBefore()) : null,
      after: a ? side(after, a, aSteps, aSnaps, changed, "after", !!change && !change.kinds.includes("result"), marks.after, marks.spot.after) : { absent: "This step was not in the run after the fix." },
    };
  });

  // The verdict, in plain words, from the comparison alone: the step said as what a person does
  // ("Saving a design review works now."), or, when its words do not make a sure sentence, the question.
  const aStop = aSteps.find((s) => s.result !== "pass");
  const stillBroken = after.failed;
  const doing = (st: StepRecord) => doingOf(maskEmails(st.intent));
  const theStep = (st: StepRecord) => `the step ${quoted(maskEmails(st.intent))}`;
  const pairOf = (st: StepRecord | undefined) => pairs.find(([x, y]) => y === st || (!y && x === st));
  let headline: string, focus: [StepRecord | null, StepRecord | null] | undefined, amountLine: string | null = null, opensOn: number | undefined;
  // The app not running is not a verdict on the fix: said as that, never as "still fails" or "Fixed".
  const downAfter = after.failed && outageRun(after.dir), downBefore = !!before?.failed && outageRun(before.dir);
  const down = downAfter ? "after" as const : downBefore ? "before" as const : undefined;
  if (down) {
    focus = pairOf(aStop);
    // The headline names the test; that the app wasn't running is said quietly by the run it happened in.
    headline = downAfter ? `${capFirst(maskEmails(title))}${before ? ", before and after the fix" : ""}.`
      : `${capFirst(maskEmails(title))}: nothing to compare yet.`;
  } else if (!before) {
    focus = pairOf(aStop);
    headline = !stillBroken ? `Every step of ${quoted(title)} passes.`
      : !aStop ? `${quoted(title)} didn’t finish.`
      : doing(aStop) ? `In ${quoted(title)}, ${lowerFirst(doing(aStop)!)} fails.` : `${quoted(title)} fails at ${theStep(aStop)}.`;
  } else if (stillBroken) {
    focus = pairOf(aStop);
    const was = focus?.[0];
    const still = !!was && was.result !== "pass";
    headline = !aStop ? `${quoted(title)} didn’t finish after the fix.`
      : doing(aStop) ? `${doing(aStop)} ${still ? "still fails" : "fails after the fix"}.` : `${capFirst(theStep(aStop))} ${still ? "still fails" : "fails after the fix"}.`;
  } else if (fixed.length) {
    const first = aSteps.find((x) => x.n === fixed[0])!;
    if (doing(first)) { focus = pairOf(first); headline = `${doing(first)} works now.`; }
    else {
      // No sentence in the step's name ("3 plants"): the last fixed step is what the page is about, said from
      // its runs' own notes ("3 plants: $114.00") when they read as a count and an amount, else plainly.
      const last = aSteps.find((x) => x.n === fixed[fixed.length - 1])!;
      focus = pairOf(last); opensOn = last.n;
      const am = amountNote(last.note), bm = amountNote(focus?.[0]?.note);
      if (am && am.label.toLowerCase() === (bm?.label ?? am.label).toLowerCase()) {
        headline = `${maskEmails(title)} is right again: ${am.label} ${plural(am.label) ? "come" : "comes"} to ${am.value}.`;
        amountLine = bm ? `Before the fix, ${am.label} came to ${bm.value} instead of ${am.value}.` : null;
      } else headline = `${maskEmails(title)} works again.`;
    }
  } else if (changedNs.length) headline = `Both runs pass. ${changedNs.length === 1 ? `Step ${changedNs[0]} looks` : `Steps ${list(changedNs)} look`} different.`;
  else headline = SAME_HEADLINE;
  // Under it, what that step did before the fix and after, in the runs' own words.
  // A step that failed on a page saying what went wrong ("Something went wrong"): those words, the client's evidence.
  // What the page itself said when the step failed: only a heading or an alert of its own ("Something went
  // wrong"), never a count, a name tag or a status chip ("4 coming up · Maya Okafor").
  const pageSaid = (st: StepRecord, snaps: Snapshot[], other: Snapshot[]) => {
    const mine = snapOf(snaps, st.n), theirs = snapOf(other, st.n);
    if (!mine || !theirs) return null;
    const there = new Set(theirs.text.map(normLine));
    const said = mine.text.map((t, i) => ({ l: normLine(t), tag: mine.items?.[i]?.tag ?? "" }))
      .find(({ l, tag }) => l && !there.has(l) && /^(h[1-3]|alert)$/.test(tag) && l.length >= 6 && l.length <= 80 && !/\d|·|•|\|/.test(l) && /\p{L}{3}/u.test(l));
    return said ? said.l : null;
  };
  // The test's own words when they say what was wrong; the page's words only where the test's speak of its
  // own sample ("The test entry did not appear") and the page said something plainer.
  const ownSample = (t: string) => /\btest entry\b/i.test(plainForClient(t)) || made.some((v) => t.includes(v));
  const did = (st: StepRecord | null, run: FixRun | null) => {
    if (!st || !run) return null;
    const why = (st.note || (st.result !== "pass" ? run.record?.error ?? "" : "")).trim();
    if (st.result !== "pass" && run === before && (!why || ownSample(why))) { const p = pageSaid(st, bSnaps, aSnaps); if (p) return `the page said ${quoted(maskEmails(p))}`; }
    const said = why ? (st.result === "pass" ? why : problemOf(why).broke) : "";
    return said ? clause(maskEmails(plainForClient(said))) : st.result === "pass" ? "it passes" : "it fails";
  };
  const line = down ? null : amountLine ? amountLine
    : before && focus && focus[0] && focus[1] && focus[0].result !== focus[1].result || before && stillBroken && focus?.[0] && focus[1]
    ? `Before the fix: ${did(focus![0], before)}. After it: ${did(focus![1], after)}.`
    : !before && stillBroken && focus?.[1] ? `In this run: ${did(focus[1], after)}.` : null;
  const sub = !before ? NO_BEFORE
    : `Retake Watch compared both runs of ${quoted(title)}. ${!changedNs.length ? "Nothing changed between them." : changedNs.length === 1 ? `Only step ${changedNs[0]} changed.` : `Steps ${list(changedNs)} changed.`}`;
  // It opens on the step the fix is about: the one fixed, else the first that changed, else the one failing.
  const at = (n: number | undefined) => (n === undefined ? -1 : steps.findIndex((_, i) => (pairs[i][1] ?? pairs[i][0])!.n === n));
  const start = [at(opensOn), at(fixed[0]), at(changedNs[0]), at(aStop?.n)].find((i) => i >= 0) ?? Math.max(0, steps.length - 1);
  const sure = headline !== "Did the fix hold?";
  const okReply = `${quoted(title)}: looks right.${before && fixed.length && !stillBroken && sure && !down ? ` ${headline}` : ""}`;
  const fixedAt = before && fixed.length && !stillBroken && sure && !down ? start : -1;
  // With no run from before: a step that fails now is set against the run accepted as normal,
  // where that step passed, so its picture marks what differs (what is missing, what reads
  // otherwise) the way the moment of difference does. Without a normal for it, nothing is marked.
  let againstNormal = false;
  const base = !before && o.root ? readBaseline(o.root, o.journey) : null;
  if (base) steps.forEach((st, i) => {
    const a = pairs[i][1], side = st.after;
    if (!a || a.result === "pass" || !("n" in side)) return;
    const sa = snapOf(aSnaps, a.n), sb = base.steps.find((x) => keyOf(x) === keyOf(a) && x.result === "pass");
    if (!sa || !sb) return;
    const ch = compareSnapshots([sa], [sb], (x, w) => loadPicture(w === "before" ? after.dir : baselineDir(o.root!, o.journey), x))[0];
    if (!ch) return;
    // The run now in the role of "before": what it lacks of the normal, and what it shows otherwise.
    const m = changeMarks(sa, sb, ch);
    if (!m.before.length) return;
    side.marks = m.before; side.spot = m.spot.before; st.changed = true; againstNormal = true;
  });
  // The frame holds what the pages show, not the empty page under it: the lowest line any step of
  // either run shows, and 32 pixels of room. A picture without line positions keeps it whole.
  const all = [...aSnaps, ...bSnaps].filter((x) => x.shot);
  const lowest = all.map((x) => x.items?.length ? Math.max(...x.items.map((it) => (it.box ? it.box.y + it.box.height : 0)), x.madeBox ? x.madeBox.y + x.madeBox.height : 0) + 32 / (x.view?.height || x.height || 625) : 1);
  const extent = all.length ? Math.min(1, Math.max(0.35, ...lowest)) : 1;
  const camera = cameraOf(steps, all);
  const app = o.root ? listProjects(o.root).find((p) => p.journeys.includes(o.journey))?.name ?? null : null;
  return { journey: o.journey, title, headline, line, sub, before, after, steps, start, okReply, fixedAt, extent, againstNormal, app, camera, down };
}

/** A run's note that reads as a count and an amount ("3 plants: $114.00", "3 plants: $38.00, not $114.00"):
    its label and the amount it shows (the first one), or null. Only what the note says; nothing made up. */
export function amountNote(note: string | null | undefined): { label: string; value: string } | null {
  const m = /^\s*([^:]{1,40}?)\s*:\s*([$€£¥]?\s?-?\d[\d,.]*(?:\s?(?:[$€£¥]|[A-Z]{3}))?)/.exec(note ?? "");
  return m ? { label: m[1].trim(), value: m[2].trim().replace(/[,.]+$/, "") } : null;
}
const plural = (label: string) => /s$/i.test(label.trim().split(/\s+/).at(-1) ?? "") && !/^1\b/.test(label.trim());

/** The bottom bar's line for a step whose notes are a count and an amount, both runs: one sentence. */
export function amountCaption(b: string | null | undefined, a: string | null | undefined): string | null {
  const bm = amountNote(b), am = amountNote(a);
  if (!bm || !am || bm.label.toLowerCase() !== am.label.toLowerCase() || bm.value === am.value) return null;
  return `Before the fix, ${am.label} came to ${bm.value}; after it, ${am.value}.`;
}

/** What a step's run recorded it touched, as shares of the viewport, when the session has it:
    where it was pressed (`click`), or a list chosen from (`choose`), and the page it was on. Watch
    sessions say so in steps.json (`acts`) once Watch records them; older ones have none. */
export type StepAct = { kind: "click" | "choose" | "type"; x: number; y: number; box?: Box; url: string; scroll?: { x: number; y: number }; text?: string; secret?: true };

/** Watch's own drawn pointer was in a still. Watch leaves the pointer out of the comparison as one
    of the still's masks (its box with 6px of room each side, journeys.ts), whether or not it is in
    the picture (since 15053b7 stills are taken without it), so a mask of its size (the arrow,
    28 × 32; the older dot, 18, and press ring, 36) is where to look. With the picture to hand
    (`dir`), it counts only when that box is dark with the arrow's fill; without, its size alone. */
const POINTERS: [number, number][] = [[40, 44], [30, 30], [48, 48]];
export function pointerIn(s: Snapshot, dir?: string): boolean {
  const k = s.width && s.view?.width ? s.width / s.view.width : 1;
  const at = s.masks.filter((m) => POINTERS.some(([w, h]) => Math.abs(m.width / k - w) <= 2.5 && Math.abs(m.height / k - h) <= 2.5));
  if (!at.length) return false;
  const pic = dir ? loadPicture(dir, s) : null;
  if (!dir) return true;
  if (!pic) return false;
  return at.some((m) => {
    const x0 = Math.max(0, Math.round(m.x + 6 * k)), y0 = Math.max(0, Math.round(m.y + 6 * k));
    const x1 = Math.min(pic.width, Math.round(m.x + m.width - 6 * k)), y1 = Math.min(pic.height, Math.round(m.y + m.height - 6 * k));
    let dark = 0, all = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const o = (y * pic.width + x) * 4; all++;
      if (pic.data[o] < 60 && pic.data[o + 1] < 60 && pic.data[o + 2] < 60) dark++;
    }
    return all > 0 && dark / all > 0.12;
  });
}

/** What a step touched on the screen before it: its recorded presses and choices, kept only
    where they happened on the page the previous step ended on, which is the picture they are
    shown on. A step with nothing recorded, or acts on a screen that is not pictured, shows none. */
/** The presses a step made on the last page it worked on, each on its own still (Watch keeps one per press), for
    a step with no earlier screen to show them on. Sign-in pages are left out: a client never needs to see one. */
export function walkOf(s: StepRecord & { acts?: (StepAct & { still?: string })[] }, dir: string, copy: (from: string, as: string) => string | null, label: string): { pic: string; x: number; y: number; click: boolean; box?: Box }[] {
  const acts = (Array.isArray(s.acts) ? s.acts : []).filter((a) => a && (a.kind === "click" || a.kind === "choose") && typeof a.x === "number" && typeof a.y === "number" && typeof a.still === "string" && /^shots\/[A-Za-z0-9._-]+$/.test(a.still) && fs.existsSync(path.join(dir, a.still)));
  if (!acts.length) return [];
  const page = (u: string) => String(u || "").replace(/[?#].*$/, "");
  const signIn = (u: string) => /\/(log-?in|sign-?in|auth|session)s?\b/i.test(page(u));
  const lastPage = page(acts[acts.length - 1].url);
  return acts.filter((a) => page(a.url) === lastPage && !signIn(a.url)).slice(-6).flatMap((a, k) => {
    const pic = copy(path.join(dir, a.still!), `${label}-${String(s.n).padStart(2, "0")}-press-${k + 1}`);
    return pic ? [{ pic, x: a.x, y: a.y, click: a.kind === "click", ...(a.box ? { box: a.box } : {}) }] : [];
  });
}

export function actsOn(s: StepRecord & { acts?: StepAct[] }, all: StepRecord[], snaps: Snapshot[], dir?: string): { x: number; y: number; click: boolean; box?: Box; stays?: boolean; typed?: { text: string; secret?: true } }[] {
  const prev = all[all.indexOf(s) - 1];
  if (!prev || !Array.isArray(s.acts) || !s.acts.length) return [];
  const snap = snaps.find((x) => x.n === prev.n && x.shot) ?? null;
  if (!snap && !prev.screenshot) return [];
  // Watch's own pointer was on the screen when that picture was taken: a second one is not drawn over it.
  if (snap && pointerIn(snap, dir)) return [];
  const page = (u: string) => u.replace(/#.*$/, "");
  // A press is placed on the picture only where it is sure to be true. The browser scrolls a
  // control into view before pressing it, so on a page that runs past the screen a press may have
  // happened on a part the picture does not show: with the scroll recorded at the press and at the
  // picture, it is moved by the difference (and left out when that puts it off the picture);
  // without, it is shown only when the whole page was on the picture.
  const prevScroll = (prev as StepRecord & { scroll?: { x: number; y: number } }).scroll;
  const wholePage = !!snap?.items?.length && snap.items.every((it) => !!it.box);
  const placed = (a: StepAct): { x: number; y: number } | null => {
    if (a.scroll && prevScroll) return { x: a.x + (a.scroll.x - prevScroll.x), y: a.y + (a.scroll.y - prevScroll.y) };
    return wholePage ? { x: a.x, y: a.y } : null;
  };
  return s.acts.filter((a) => a && (a.kind === "click" || a.kind === "choose" || (a.kind === "type" && !!a.box)) && typeof a.url === "string" && typeof a.x === "number" && typeof a.y === "number" && page(a.url) === page(prev.url))
    .flatMap((a) => {
      const at = placed(a);
      if (!at || at.x < 0 || at.x > 1 || at.y < 0 || at.y > 1) return [];
      const box = a.box ? { x: a.box.x + (at.x - a.x), y: a.box.y + (at.y - a.y), width: a.box.width, height: a.box.height } : undefined;
      // The step ended on the page it pressed on (it typed, or chose): its result is pictured there too.
      const stays = !!s.url && page(s.url) === page(a.url);
      const typed = a.kind === "type" ? (a.secret ? { text: "", secret: true as const } : { text: String(a.text ?? "").slice(0, 120) }) : null;
      return [{ x: at.x, y: at.y, click: a.kind === "click", ...(box ? { box } : {}), ...(stays ? { stays } : {}), ...(typed ? { typed } : {}) }];
    })
    .slice(0, 8);
}

/** Where a page went, said short: its path (with the site, when it left the one before), never a whole address. */
export function placeWords(url: string, from?: string): string {
  try {
    const u = new URL(url);
    let p = decodeURIComponent(u.pathname + u.search) || "/";
    if (from) { try { if (new URL(from).host !== u.host) p = u.host + (p === "/" ? "" : p); } catch { /* the path alone */ } }
    return p.length > 44 ? `${p.slice(0, 43)}…` : p;
  } catch { return "the next page"; }
}

/** The page arriving during a step, as Watch recorded it, in words: "Refreshed", "Opened /cart", "Back to /cart",
    "New tab · /help". A new page that is where the step already was (the first page of the run, or the same
    address again) says nothing: only a real move is said. */
export function wentOf(s: StepRecord, all: StepRecord[]): { kind: "reload" | "nav" | "back" | "tab"; words: string }[] {
  const prev = all[all.indexOf(s) - 1];
  let from = prev?.url ?? "";
  const out: { kind: "reload" | "nav" | "back" | "tab"; words: string }[] = [];
  for (const a of Array.isArray(s.pages) ? s.pages : []) {
    if (!a || typeof a.url !== "string") continue;
    const page = (u: string) => u.replace(/#.*$/, "");
    if (a.kind === "reload") out.push({ kind: "reload", words: "Refreshed" });
    else if (a.kind === "tab") out.push({ kind: "tab", words: `New tab · ${placeWords(a.url, from)}` });
    else if (a.kind === "nav" && (a.how === "back" || a.how === "forward")) { out.push({ kind: "back", words: `${a.how === "forward" ? "Forward" : "Back"} to ${placeWords(a.url, from)}` }); from = a.url; }
    else if (a.kind === "nav" && from && page(a.url) !== page(from)) { out.push({ kind: "nav", words: `Opened ${placeWords(a.url, from)}` }); from = a.url; }
  }
  // Passing through pages on the way (a link that redirects, two screens in one step): only where it ended is said.
  const lastMove = out.map((x) => x.kind === "nav" || x.kind === "back").lastIndexOf(true);
  return out.filter((x, i) => (x.kind !== "nav" && x.kind !== "back") || i === lastMove).slice(0, 4);
}

const capFirst = (t: string) => t ? t[0].toUpperCase() + t.slice(1) : t;
const lowerFirst = (t: string) => t ? t[0].toLowerCase() + t.slice(1) : t;

/** Verbs a step's name starts with, and the word for doing them. Those that are also nouns
    ("Order history", "Search results") count only before a word that makes them a verb. */
const DOING: Record<string, string> = {
  open: "opening", save: "saving", press: "pressing", click: "clicking", tap: "tapping", sign: "signing", log: "logging",
  refresh: "refreshing", reload: "reloading", assign: "assigning", add: "adding", create: "creating", delete: "deleting",
  remove: "removing", edit: "editing", send: "sending", submit: "submitting", choose: "choosing", pick: "picking",
  fill: "filling", go: "going", cancel: "cancelling", accept: "accepting", approve: "approving", invite: "inviting",
  buy: "buying", find: "finding", select: "selecting", enter: "entering", close: "closing", rename: "renaming",
  publish: "publishing", upload: "uploading", download: "downloading", book: "booking", pay: "paying", search: "searching",
  filter: "filtering", show: "showing", order: "ordering", share: "sharing", view: "viewing", copy: "copying",
  export: "exporting", import: "importing", schedule: "scheduling", request: "requesting", check: "checking", type: "typing",
  start: "starting", stop: "stopping", update: "updating", change: "changing", reset: "resetting", use: "using", move: "moving",
  review: "reviewing", mark: "marking", restore: "restoring", confirm: "confirming", join: "joining", leave: "leaving",
};
const NOUN_TOO = new Set(["book", "pay", "search", "filter", "show", "order", "share", "view", "copy", "export", "import", "schedule", "request", "check", "type", "start", "stop", "update", "change", "reset", "use", "move", "review", "mark", "log", "sign"]);
const VERB_NEXT = new Set(["the", "a", "an", "my", "your", "his", "her", "their", "our", "its", "this", "that", "these", "those", "all", "every", "each", "one", "two", "three", "some", "in", "out", "up", "on", "off", "as", "to", "for", "with", "back", "into", "from", "it", "them", "him", "her", "me", "us"]);

/** A step's name as what a person does: "Save a design review" → "Saving a design review".
    Null when its first word is not a verb this knows, or might be a noun: no guessing at grammar. */
export function doingOf(intent: string): string | null {
  const words = intent.trim().replace(/[.!?…:;]+$/, "").split(/\s+/);
  if (words.length < 2) return null;
  const first = words[0].toLowerCase(), g = DOING[first];
  if (!g || !/^[A-Z]?[a-z]+$/.test(words[0])) return null;
  if (NOUN_TOO.has(first) && !VERB_NEXT.has(words[1].toLowerCase())) return null;
  return [capFirst(g), ...words.slice(1)].join(" ");
}

/** A run's own words for a step, made to sit after a colon: a lower-case start where that is
    sure ("The new booking is not in the list" → "the new booking…"), no full stop of its own. */
function clause(t: string): string {
  const s = t.trim().replace(/\s+/g, " ").replace(/[.!…]+$/, "");
  const w = (s.split(" ")[0] ?? "");
  const common = /^(the|a|an|this|that|these|those|it|its|no|not|nothing|there|your|my|our|one|some|all|every|each|only)$/i.test(w);
  const participle = /^[A-Z][a-z]{2,}ed$/.test(w);
  return common || participle ? lowerFirst(s) : s;
}

/** The lines that changed at a step, marked on each run's own picture: what is new in the after
    run, what is gone from the before run, and where the before run lacks what the after run
    added. Each box is padded outwards up to 8px, never as far as a neighbouring line. Without
    line positions (an older run), the changed region of the picture, padded the same way. */
export function changeMarks(b: Snapshot, a: Snapshot, change: StepChange): { before: Mark[]; after: Mark[]; spot: { before: Spot | null; after: Spot | null } } {
  const none = { before: null, after: null };
  if (!change.kinds.includes("text") && !change.kinds.includes("picture")) return { before: [], after: [], spot: none };
  const usable = (s: Snapshot) => !!s.items && s.items.length === s.text.length;
  if (!usable(b) || !usable(a)) {
    const box = change.picture?.box;
    if (!box || box.width * box.height >= 0.8) return { before: [], after: [], spot: none };
    const pb = pad(box, b, []), pa = pad(box, a, []);
    return { before: [pb], after: [pa], spot: { before: { bright: pb, zoom: pb }, after: { bright: pa, zoom: pa } } };
  }
  const td = textDiff(b.text, a.text);
  const picked = (s: Snapshot, lines: string[]) => {
    const want = new Map<string, number>();
    for (const l of lines) want.set(normLine(l), (want.get(normLine(l)) ?? 0) + 1);
    const at = (t: string) => s.text.map((x, i) => (normLine(x) === t && s.items![i].box ? i : -1)).filter((i) => i >= 0);
    const got = new Set<number>(), only = new Set<number>();
    // Lines that can only be one place, first; a line seen in several places is the one nearest them.
    for (const [t, k] of want) { const c = at(t); if (c.length <= k) c.forEach((i) => { got.add(i); only.add(i); }); }
    const mid = (i: number) => { const x = s.items![i].box!; return x.y + x.height / 2; };
    const sure = [...got];
    for (const [t, k] of want) {
      const c = at(t);
      if (c.length <= k || !sure.length) continue;
      const near = c.map((i) => ({ i, d: Math.min(...sure.map((j) => Math.abs(mid(i) - mid(j)))) })).sort((x, y) => x.d - y.d);
      for (const { i, d } of near.slice(0, k)) if (d < 0.08) got.add(i);
    }
    return { got, only };
  };
  // Each changed line's row, as the page recorded it (its list item or table row, colour bar and all), else the line.
  const rows = (s: Snapshot, got: Set<number>) => {
    const boxes: Mark[] = [...got].map((i) => { const it = s.items![i]; return it.row ? { x: it.row.x, y: it.row.y, width: it.row.width, height: it.row.height, exact: true as const, r: it.row.r, ...(it.card ? { card: { x: it.card.x, y: it.card.y, width: it.card.width, height: it.card.height, r: it.card.r } } : {}) } : { ...it.box! }; })
      .sort((x, y) => x.y - y.y);
    const out: Mark[] = [];
    for (const x of boxes) {
      const last = out.at(-1);
      // The same row twice (two lines of one row) is one; lines touching, one block.
      if (last && x.exact && last.exact && Math.abs(x.y - last.y) < 0.002 && Math.abs(x.height - last.height) < 0.002) continue;
      if (last && !x.exact && !last.exact && x.y <= last.y + last.height + 0.02) {
        const r = Math.max(last.x + last.width, x.x + x.width), bt = Math.max(last.y + last.height, x.y + x.height);
        last.x = Math.min(last.x, x.x); last.y = Math.min(last.y, x.y); last.width = r - last.x; last.height = bt - last.y;
      } else out.push({ ...x });
    }
    return out.slice(0, 4);
  };
  const pa = picked(a, td.added), pb = picked(b, td.removed);
  const gotA = pa.got, gotB = pb.got;
  const rowsA = rows(a, gotA), rowsB = rows(b, gotB);
  const others = (s: Snapshot, got: Set<number>) => s.items!.map((it, i) => (got.has(i) ? null : it.box)).filter((x): x is Box => !!x);
  const after: Mark[] = rowsA.map((r) => (r.exact ? r : pad(r, a, others(a, gotA))));
  // A row whose own lines already say "New" (the app's pill) needs no tag saying it again.
  for (const m of after) if (a.items!.some((it, i) => it.box && it.box.x >= m.x - 0.002 && it.box.y >= m.y - 0.002 && it.box.x + it.box.width <= m.x + m.width + 0.002 && it.box.y + it.box.height <= m.y + m.height + 0.002 && /(^|\s)new(\s|$)/i.test(a.text[i]))) m.says = true;
  const before: Mark[] = rowsB.map((r) => (r.exact ? r : pad(r, b, others(b, gotB))));
  const area = (x: Box) => x.width * x.height;
  // The change the step is about: the biggest that is new after the fix, else the biggest gone from before.
  const mainA = rowsA.length ? rowsA.indexOf([...rowsA].sort((x, y) => area(y) - area(x))[0]) : -1;
  // What to zoom onto: the lines of it that can only be where they are (its time and its title,
  // not a "View room" every row has), else all of it.
  const zoomOf = (s: Snapshot, r: Box, only: Set<number>) => {
    const inside = [...only].map((i) => s.items![i].box!).filter((x) => x.y >= r.y - 0.002 && x.y + x.height <= r.y + r.height + 0.002);
    if (!inside.length) return r;
    const x0 = Math.min(...inside.map((x) => x.x)), y0 = Math.min(...inside.map((x) => x.y));
    return { x: x0, y: y0, width: Math.max(...inside.map((x) => x.x + x.width)) - x0, height: Math.max(...inside.map((x) => x.y + x.height)) - y0 };
  };
  let spotA: Spot | null = null, spotB: Spot | null = null;
  if (mainA >= 0) { after[mainA].main = true; spotA = { bright: after[mainA], zoom: zoomOf(a, rowsA[mainA], pa.only) }; }
  // Where the before run lacks the row the after run added: a ghost of it in the slot between the
  // rows it would sit between, when the page above is laid out the same in both (the line just
  // above stands where it stands in the other).
  rowsA.forEach((r, k) => {
    if (rowsB.some((x) => x.y < r.y + r.height && x.y + x.height > r.y)) return;
    const above = a.items!.map((it, i) => ({ it, i })).filter(({ it, i }) => it.box && !gotA.has(i) && it.box.y + it.box.height <= r.y + 0.002)
      .sort((x, y) => (y.it.box!.y + y.it.box!.height) - (x.it.box!.y + x.it.box!.height))[0];
    if (!above) return;
    const ab = above.it.box!, t = normLine(a.text[above.i]);
    const same = b.items!.some((it, i) => it.box && normLine(b.text[i]) === t && Math.abs(it.box.y - ab.y) < 0.004 && Math.abs(it.box.x - ab.x) < 0.004);
    if (!same) return;
    // The slot: from just under the line above to just over the row that now follows it.
    const vh = b.view?.height || b.height || 625, edge = 3 / vh;
    const top = ab.y + ab.height + edge, bottom = r.y - edge;
    if (bottom - top < 6 / vh) return;
    const ghost: Mark = { x: after[k].x, y: top, width: after[k].width, height: bottom - top, gap: true, ...(after[k].card ? { card: after[k].card } : {}), ...(after[k].r !== undefined ? { r: after[k].r } : {}) };
    // One mark per place: a slot already marked (a line the before run shows there instead, or another
    // row's ghost) is not marked twice, or two "Missing here" labels would sit on top of each other.
    const meets = (m: Box) => m.x < ghost.x + ghost.width && m.x + m.width > ghost.x && m.y < ghost.y + ghost.height && m.y + m.height > ghost.y;
    if (before.some(meets)) return;
    after[k].added = true;
    if (k === mainA) { ghost.main = true; const z = spotA!.zoom; spotB = { bright: ghost, zoom: { x: z.x, width: z.width, y: ghost.y, height: ghost.height } }; }
    before.push(ghost);
  });
  // No ghost for the main change (the before page shows something else in its place): the biggest
  // thing the before run shows instead is what its side is about.
  if ((mainA < 0 || !spotB) && before.length) {
    const m = before.indexOf([...before].sort((x, y) => area(y) - area(x))[0]);
    before[m].main = true; spotB = { bright: before[m], zoom: before[m] };
  }
  return { before, after, spot: { before: spotB, after: spotA } };
}

/** The fixed camera's frame (see FixView.camera). What matters is every mark, every press (its control's
    box, else a little round its point) and the row a data test added; the lines that label it are the
    page's own lines beside it (outside its menus), level with it and within reach across; the frame is
    their union, so it ends on whole lines. Null when nothing is marked or pressed: the whole page. */
export function cameraOf(steps: FixStep[], snaps: Snapshot[]): Box | null {
  const want: Box[] = [];
  const pt = (x: number, y: number) => ({ x: x - 0.02, y: y - 0.015, width: 0.04, height: 0.03 });
  for (const st of steps) for (const d of [st.before, st.after]) {
    if (!d || !("n" in d)) continue;
    for (const m of d.marks) want.push(m);
    if (d.spot) want.push(d.spot.zoom);
    for (const a of d.acts) want.push(a.box ?? pt(a.x, a.y));
    for (const w of d.walk ?? []) want.push(w.box ?? pt(w.x, w.y));
  }
  for (const x of snaps) if (x.madeBox) want.push(x.madeBox);
  const u = (bs: Box[]): Box | null => { if (!bs.length) return null; const x0 = Math.min(...bs.map((b) => b.x)), y0 = Math.min(...bs.map((b) => b.y)); return { x: x0, y: y0, width: Math.max(...bs.map((b) => b.x + b.width)) - x0, height: Math.max(...bs.map((b) => b.y + b.height)) - y0 }; };
  const core = u(want.filter((b) => b.width > 0 && b.height > 0));
  if (!core) return null;
  const touchesMenu = snaps.some((x) => (x.items ?? []).some((it) => it.box && (it.nav || it.menu !== undefined) && it.box.y < core.y + core.height && it.box.y + it.box.height > core.y && it.box.x < core.x + core.width && it.box.x + it.box.width > core.x));
  const lines = snaps.flatMap((x) => (x.items ?? []).filter((it) => it.box && it.box.width > 0 && it.box.height > 0 && (touchesMenu || (!it.nav && it.menu === undefined))).map((it) => it.box!));
  // The labels: lines level with what matters (a little above, for a heading) and near it across.
  const y0 = core.y - 0.06, y1 = core.y + core.height + 0.06, x0 = core.x - 0.3, x1 = core.x + core.width + 0.3;
  const near = lines.filter((b) => b.y + b.height / 2 >= y0 && b.y + b.height / 2 <= y1 && b.x < x1 && b.x + b.width > x0);
  const all = u([core, ...near])!;
  // Whole lines only: any line the frame cuts into is taken in whole, until none is cut.
  let box = all;
  for (let i = 0; i < 4; i++) {
    const cut = lines.filter((b) => b.x < box.x + box.width && b.x + b.width > box.x && b.y < box.y + box.height && b.y + b.height > box.y && (b.x < box.x || b.x + b.width > box.x + box.width || b.y < box.y || b.y + b.height > box.y + box.height));
    if (!cut.length) break;
    box = u([box, ...cut])!;
  }
  const px = 0.015, py = 0.02;
  const x = Math.max(0, box.x - px), y = Math.max(0, box.y - py);
  return { x, y, width: Math.min(1, box.x + box.width + px) - x, height: Math.min(1, box.y + box.height + py) - y };
}

/** A box padded outwards, 12 CSS pixels at the sides and 8 above and below, or by half the way to the nearest other line, whichever is less. */
function pad(r: Box, s: Snapshot, others: Box[]): Box {
  const vw = s.view?.width || s.width || 1000, vh = s.view?.height || s.height || 625;
  const px = 12 / vw, py = 8 / vh;
  const overlapsX = (o: Box) => o.x < r.x + r.width + px && o.x + o.width > r.x - px;
  const overlapsY = (o: Box) => o.y < r.y + r.height + py && o.y + o.height > r.y - py;
  const room = (gaps: number[], full: number) => Math.max(Math.min(full, ...gaps.filter((g) => g >= 0).map((g) => g / 2)), 0);
  const up = room(others.filter(overlapsX).map((o) => r.y - (o.y + o.height)), py);
  const down = room(others.filter(overlapsX).map((o) => o.y - (r.y + r.height)), py);
  const left = room(others.filter(overlapsY).map((o) => r.x - (o.x + o.width)), px);
  const right = room(others.filter(overlapsY).map((o) => o.x - (r.x + r.width)), px);
  const x = Math.max(0, r.x - left), y = Math.max(0, r.y - up);
  return { x, y, width: Math.min(1, r.x + r.width + right) - x, height: Math.min(1, r.y + r.height + down) - y };
}

/** Build the folder: index.html and the pictures it shows, made fresh every
    time so nothing from an earlier page lingers in it. */
export function buildFixShare(o: { root: string; outRoot: string; journey: string; before?: string; after?: string; name?: string; by?: string; notes?: boolean }): FixShare {
  const runs = fixRuns(o.root, o.outRoot, o.journey, o);
  const name = o.name ?? `fix-${o.journey}`.slice(0, 64);
  if (!NAME.test(name)) throw new Error("the share's name must be kebab-case");
  const dir = path.join(shareRoot(o.outRoot), name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, "v"), { recursive: true });
  const copy = (from: string, as: string) => {
    if (!fs.existsSync(from)) return null;
    const file = `${as}${path.extname(from)}`;
    fs.copyFileSync(from, path.join(dir, "v", file));
    return `v/${file}`;
  };
  let view = fixView({ journey: o.journey, before: runs.before, after: runs.after, notes: o.notes, copy, root: o.root });
  // A "before" that only looked different from the normal, and is the same as now, is no before: nothing
  // was fixed between them. Said honestly, as a page with no run from before, unless one was named.
  // When a run failed before that, the fix is measured against it instead.
  if (view.before && !o.before && !view.before.failed && view.headline === SAME_HEADLINE) {
    fs.rmSync(path.join(dir, "v"), { recursive: true, force: true }); fs.mkdirSync(path.join(dir, "v"), { recursive: true });
    view = fixView({ journey: o.journey, before: runs.failedBefore, after: runs.after, notes: o.notes, copy, root: o.root });
  }
  fs.writeFileSync(path.join(dir, "index.html"), fixPage(view, { by: o.by }));
  return { name, dir, view };
}

/** When the two runs were, the date said once when it is the same, and the seconds when the minutes are. */
export function twoTimes(a: string, b: string): { before: string; after: string; sameDay: boolean; day: string } {
  const da = new Date(a), db = new Date(b);
  const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const two = (n: number) => String(n).padStart(2, "0");
  const sameMinute = Math.floor(da.getTime() / 60000) === Math.floor(db.getTime() / 60000);
  const t = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}${sameMinute ? `:${two(d.getSeconds())}` : ""}`;
  const sameDay = day(da) === day(db);
  return sameDay ? { before: t(da), after: t(db), sameDay, day: day(da) } : { before: `${day(da)} at ${t(da)}`, after: `${day(db)} at ${t(db)}`, sameDay, day: "" };
}
const when = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })} at ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const runWords = (r: FixRun, steps: FixStep[], side: "before" | "after") => {
  const stop = steps.map((s) => s[side]).find((x): x is Extract<FixSide, { n: number }> => !!x && "n" in x && x.result !== "pass");
  return r.failed ? (stop ? `failed at step ${stop.n}` : "did not finish") : "every step passed";
};

/** What to tell the person once the folder is made. */
export function fixShareReport(s: FixShare, o: { notes?: boolean } = {}): string[] {
  const v = s.view;
  return [
    v.before
      ? `✓ fix review of ${quoted(v.title)} · before the fix: ${when(v.before.at)}, ${runWords(v.before, v.steps, "before")} · after: ${when(v.after.at)}, ${runWords(v.after, v.steps, "after")}`
      : `✓ fix review of ${quoted(v.title)} · no run from before the fix was recorded, so it shows how it works now (${when(v.after.at)}, ${runWords(v.after, v.steps, "after")})`,
    `  ${v.headline}`,
    `  ${s.dir}${path.sep}index.html`,
    o.notes ? "  Your notes on these runs are on the page." : "  Your notes are not on the page (--notes puts them there).",
    `  ${PUT_IT_ONLINE}`,
  ];
}

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The step where the two runs differ, brought forward when it is shown: the one the page opens
    on when it has a change marked, else the first that has; none without a before. */
function diffAt(v: FixView): number {
  const marked = (st: FixStep) => [st.before, st.after].some((x) => !!x && "spot" in x && !!x.spot);
  return v.steps[v.start] && marked(v.steps[v.start]) ? v.start : v.steps.findIndex(marked);
}

/** Retake's drawn arrow, the one its demos use (assets/cursor-arrow.png), inline in the page. */
function cursorArrow(): string {
  return `data:image/png;base64,${fs.readFileSync(path.join(HERE, "..", "..", "assets", "cursor-arrow.png")).toString("base64")}`;
}

/** Retake's motion (src/ui/motion.js), the same file the window loads, inlined so the folder plays offline. */
export function motionSource(): string {
  return fs.readFileSync(path.join(HERE, "..", "ui", "motion.js"), "utf8").replace(/<\/script/gi, "<\\/script");
}

/** The header's theme button, as the window has it (src/ui/brand.js), remembered apart from the window's own. */
function themeSource(): string {
  const js = fs.readFileSync(path.join(HERE, "..", "ui", "brand.js"), "utf8");
  const m = /\(function \(\) \{\n  const KEY = 'retake-theme'[\s\S]*?\n\}\)\(\);/.exec(js);
  if (!m) throw new Error("the window's theme button is missing from brand.js");
  return m[0].replace("'retake-theme'", "'retake-review-theme'");
}

/** The page, as the client demo Gleb approved (site/check-the-fix.html's
    client view, as it was revised for the client): one sentence, one Play
    with the steps beside it, the two runs side by side, and two replies.
    Everything else is in the ⋯ menu. Every word came from the journey, its
    runs or this file: it goes in as JSON and onto the page as text, never
    as markup. */
/** "Chromium, 1280 px wide": what a run used, as its session recorded it; nothing when it did not. */
export function browserOf(run: FixRun | null): string | null {
  const m = run ? readMeta(run.dir) : null;
  if (!m?.browser?.name && !m?.viewport?.width) return null;
  const name = m.browser?.name ? m.browser.name[0].toUpperCase() + m.browser.name.slice(1) : "";
  const width = m.viewport?.width ? `${m.viewport.width} px wide` : "";
  return [name, width].filter(Boolean).join(", ");
}
/** Where the runs ran, said once when both used the same, else each; nothing a session did not record. */
function ranIn(before: FixRun | null, after: FixRun): string {
  const b = browserOf(before), a = browserOf(after);
  if (before && b && a) return b === a ? ` Both ran in ${b}.` : ` Before the fix it ran in ${b}; after it, in ${a}.`;
  if (!before && a) return ` It ran in ${a}.`;
  if (before && (a || b)) return a ? ` After the fix it ran in ${a}.` : ` Before the fix it ran in ${b}.`;
  return "";
}

export function fixPage(v: FixView, o: { by?: string } = {}): string {
  const data = JSON.stringify({ title: v.title, headline: v.headline, okReply: v.okReply, steps: v.steps, start: v.start, before: !!v.before, fixedAt: v.fixedAt, failing: v.after.failed && v.down !== "after", diffAt: diffAt(v), extent: v.extent, camera: v.camera ?? null, down: v.down ?? null })
    .replace(/</g, "\\u003c").replace(/[\u2028\u2029]/g, (c) => "\\u" + c.charCodeAt(0).toString(16));
  const x = '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 5l10 10M5 15L15 5"/></svg>';
  const close = (what: string) => `<button class="icon" type="button" aria-label="Close ${what}" data-dismiss>${x}</button>`;
  const frame = (k: "before" | "after", label: string) => `<div class="rt-win frame" id="${k}Shell"><div class="rt-win-top"><span class="fl">${label}</span><span class="status" id="${k}Status"></span></div><div class="appbody"><button class="shot" id="${k}View" type="button"><span class="zoomer" id="${k}Zoom"><img class="capture" alt="" id="${k}Pic"><img class="capture next" alt="" id="${k}Next" aria-hidden="true"><span class="spot" id="${k}Spot" aria-hidden="true"></span><span class="marks" id="${k}Marks" aria-hidden="true"></span></span></button><span class="failframe" id="${k}Fail" hidden><span class="failwhy"></span></span><p class="absent" id="${k}Absent" hidden></p></div><ul class="notes" id="${k}Notes" hidden></ul></div>`;
  // The cursors ride over both windows: one comes in, splits into one per window, and does the same thing in both.
  const arrow = (id: string) => `<span class="scursor" id="${id}" aria-hidden="true"><img alt="" src="${cursorArrow()}"><i class="ripple"></i></span>`;
  // The bar's word is a verdict only when both runs saw the app: with it down in either, it says what the after run saw.
  const passed = v.down === "after" ? "App wasn’t running" : v.down ? (v.after.failed ? "Fails" : "Passes") : v.after.failed ? "Still failing" : v.before ? "Fixed" : "Passes";
  // With the app not running, the run's header says only that, quietly: no count of steps that never ran.
  const tally = v.down === "after" ? "" : v.down === "before" ? `The app wasn’t running before the fix · ${passed}`
    : `${passed} · ${v.steps.filter((st) => "result" in st.after && st.after.result === "pass").length} of ${v.steps.length} passed`;
  const checked = v.before
    ? (() => { const t = twoTimes(v.before.at, v.after.at); return `Retake Watch ran the same test, ${quoted(v.title)}, in a real browser twice${t.sameDay ? ` on ${t.day}: before the fix at ${t.before} and after it at ${t.after}` : `: before the fix on ${t.before} and after it on ${t.after}`}.${ranIn(v.before, v.after)} It compared every step of the two runs: whether it passed, the words on the page and the picture. ${v.sub.replace(/^Retake Watch compared both runs of “[^”]*”\. /, "")}`; })()
    : `Retake Watch ran the test ${quoted(v.title)} in a real browser on ${when(v.after.at)}.${ranIn(null, v.after)} ${NO_BEFORE}${v.againstNormal ? " What is marked is where it differs from the run accepted as normal, when that step passed." : ""}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex,nofollow">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'">
<title>Retake Watch | ${esc(v.title)}</title>
${markFavicon()}
<script>try { const t = localStorage.getItem('retake-review-theme'); if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; } catch (e) {}</script>
<style>
${brandCss()}
${PAGE_CSS}
/* One move ringed in amber (brand.css): the client's answer, Looks right; Play and the rest stay plain. */
.rt-btn.go:not(#ok) { box-shadow:none; }
</style>
</head>
<body class="client${v.before ? "" : " alone"}">
<header class="rt-top"><div class="rt-brand" aria-label="Retake">${wordmark()}</div><div class="rt-areas"><span class="watch">Watch</span></div><span class="rt-sp"></span><div class="nav"><span class="rt-label">Fix review</span><button class="icon" id="more" type="button" aria-label="More options" aria-expanded="false" aria-controls="menu"><svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><circle cx="4" cy="10" r="1.6"/><circle cx="10" cy="10" r="1.6"/><circle cx="16" cy="10" r="1.6"/></svg></button><div class="menu" id="menu" hidden><button id="method" type="button"><svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="10" cy="10" r="7.25"/><path d="M10 9v5" stroke-linecap="round"/><circle cx="10" cy="6.3" r=".6" fill="currentColor"/></svg>How it works</button><button class="rt-theme" id="theme" type="button" aria-label="Theme"></button></div></div></header>
<main>
<noscript><p class="no-js">Turn on JavaScript to step through the runs.</p></noscript>
<div class="intro"><h1 id="headline">${esc(v.headline)}</h1>${v.before ? (v.line ? `<p class="sub">${esc(v.line)}</p>` : "") : `<p class="sub">${esc(NO_BEFORE)}${v.line ? ` ${esc(v.line)}` : ""}</p>`}</div>
<div id="player" role="group" aria-label="${v.before ? "Play both runs together" : "Play the run"}"><button id="play" class="rt-btn go" type="button" aria-controls="stage"></button><div class="rail" id="rail" aria-label="Choose a step"></div></div>
<p class="stepname" id="stepName" aria-hidden="true"></p>
<section class="stage" id="stage" aria-label="${v.before ? "The run before the fix and the run after it" : "How it works now"}"><div class="stagebar"><span class="rt-label">${esc(v.app || v.title)}</span><span class="tally${v.down ? " down" : ""}">${esc(tally)}</span></div>
<div class="pair" id="pair">${v.before ? frame("before", "Before fix") + frame("after", "After fix") : frame("after", "Now")}</div>
${arrow("splitCursor")}${v.before ? arrow("beforeCursor") : ""}${arrow("afterCursor")}
<div class="playbar"><span class="pline" aria-hidden="true"><i id="pfill"></i></span><p class="pcap" id="caption"></p><span class="clock" id="clock"></span><button class="icon full" id="full" type="button" aria-label="Full screen"><svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M3 7.5V3h4.5M12.5 3H17v4.5M17 12.5V17h-4.5M7.5 17H3v-4.5"/></svg></button></div></section>
<p class="rt-sr" id="announce" aria-live="polite"></p>
<div class="actions">${v.after.failed ? '<button class="quiet" id="ok" type="button">Looks right</button><button class="rt-btn go" id="issue" type="button">Still an issue</button>' : '<button class="quiet" id="issue" type="button">Still an issue</button><button class="rt-btn go" id="ok" type="button">Looks right</button>'}</div>
</main>
<dialog id="noteModal" aria-labelledby="noteTitle"><div class="dialoghead"><h2 id="noteTitle">Your reply</h2>${close("reply")}</div><div class="dialogbody"><label id="noteLabel" class="rt-sr" for="note">Your reply</label><textarea rows="4" maxlength="600" id="note"></textarea><div class="replyrow"><p class="caption" id="replyState" role="status">Paste in your chat or email.</p><button class="rt-btn go" id="copy" type="button">Copy reply</button></div></div></dialog>
<dialog id="largeModal" aria-labelledby="modalTitle"><div class="dialoghead"><h2 id="modalTitle"></h2>${close("image")}</div><img id="large" alt=""></dialog>
<dialog id="about" aria-labelledby="aboutTitle"><div class="dialoghead"><h2 id="aboutTitle">How it works</h2>${close("explanation")}</div><div class="dialogbody">
${o.by ? `<p>Shared with you by ${esc(o.by)}.</p>` : ""}<p>${esc(checked)}</p>
<p>Play steps through the captures of ${v.before ? "both runs together" : "the run"}. Select a picture to see it larger.</p>
<p class="caption">The pictures are the runs’ own: anything the test hides, like a password, stays hidden. Replies are copied, not sent.</p>
<p class="caption">Retake is open source. <a href="https://www.useretake.app" rel="noreferrer">useretake.app</a></p>
</div></dialog>
<script>${themeSource()}</script>
<script>${motionSource()}</script>
<script>
'use strict';
const V = ${data};
const $ = (id) => document.getElementById(id);
const slots = V.before ? ['before', 'after'] : ['after'];
const last = V.steps.length - 1;
// The arrows and the clock they move on (RetakeMotion, inlined above): one comes in, splits into one per window.
const MT = RetakeMotion.T;
const MARK = RetakeMotion.markStyle ? RetakeMotion.markStyle() : 'brackets';
const MO = RetakeMotion.stage($('stage'), { single: $('splitCursor'), sides: slots.map((k) => $(k + 'Cursor')) });
const ICON = {
  play: '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M5.5 3a.7.7 0 0 1 1.05-.61l11 7a.72.72 0 0 1 0 1.22l-11 7a.7.7 0 0 1-1.05-.61z"/></svg>',
  pause: '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M4.5 3h4v14h-4zM11.5 3h4v14h-4z"/></svg>',
  pass: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.15" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 10.5l3.5 3.5 7.5-8"/></svg>',
  fail: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.15" stroke-linecap="round" aria-hidden="true"><path d="M5.5 5.5l9 9M5.5 14.5l9-9"/></svg>',
  tick: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 10.5l3 3 6-7"/></svg>',
};
let step = V.start, timer = null, fromStart = false, finished = false, poster = true, begun = false;

// The rail: every step by its name; a click shows it.
const stops = V.steps.map((s, i) => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'stop'; b.setAttribute('aria-label', 'Step ' + (i + 1) + ': ' + s.name); b.title = s.name;
  b.innerHTML = '<span class="pip">' + ICON.tick + '</span><span class="nm"></span>';
  b.querySelector('.nm').textContent = s.name;
  b.onclick = () => select(i);
  return b;
});
stops.forEach((b, i) => { if (i) { const l = document.createElement('span'); l.className = 'rail-line'; l.setAttribute('aria-hidden', 'true'); $('rail').appendChild(l); } $('rail').appendChild(b); });
const lines = [...document.querySelectorAll('.rail-line')];
// One layout of the rail for the whole page, decided by the width alone and never step by step, so
// nothing under it moves while it plays: every name on the rail when they all fit, else its dots
// with the step's name on a line of its own under them (always so on a phone).
function fit() {
  const r = $('rail');
  document.body.classList.remove('compact2');
  if (matchMedia('(max-width: 740px)').matches || r.scrollWidth > r.clientWidth + 1) document.body.classList.add('compact2');
}

function playLabel() {
  const playing = timer !== null && !MO.held(), label = playing ? 'Pause' : finished && step === last && timer === null ? 'Replay' : 'Play';
  $('play').innerHTML = '<span class="symbol">' + ICON[playing ? 'pause' : 'play'] + '</span><span></span>';
  $('play').lastChild.textContent = label;
  $('play').title = label + (V.before ? ' both runs together' : ' the run');
}
// The rail: the step being shown, and (once something has played) how far it has got.
function rail(i) {
  stops.forEach((b, k) => { if (k === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); b.classList.toggle('past', !poster && k < i); });
  lines.forEach((l, k) => l.style.setProperty('--fill', !poster && k < i ? '1' : '0'));
  $('stepName').textContent = 'Step ' + (i + 1) + ' · ' + V.steps[i].name;
  // A numbered mark (the callout) has its line here: "1 · …".
  $('caption').textContent = captionOf(i);
  if (timer === null) clock(startOf(i), false);
}
// The one line under both windows: what this step showed, before the fix and after it, in the runs' own words.
function captionOf(i) {
  // With the app not running after the fix, the run says so by its own window: the caption names the step only.
  if (V.down === 'after') return V.steps[i].name + '.';
  if (V.steps[i].caption) return V.steps[i].caption;
  const s = V.steps[i], b = s.before && !s.before.absent ? s.before : null, a = s.after && !s.after.absent ? s.after : null;
  const low = (t) => { if (!t) return ''; t = t.replace(/[.]$/, ''); return t.length > 1 && t[1] === t[1].toLowerCase() ? t[0].toLowerCase() + t.slice(1) : t; };
  // The step's name once: a run whose words already start with it ("3 plants: $38.00") is not prefixed again.
  const named = [b, a].some((d) => d && d.status && d.status.toLowerCase().startsWith(s.name.toLowerCase()));
  if (b && a && (s.changed || b.result !== a.result)) return (named ? 'Before the fix, ' : s.name + ': before the fix, ') + low(b.status) + '; after it, ' + low(a.status) + '.';
  if (a) return s.name + ': ' + low(a.status) + (V.before ? ', the same in both runs.' : '.');
  return s.name + (b ? ': ' + low(b.status) + '.' : '');
}
// How long Play takes, step by step, at the pace it plays: the clock under the windows counts it.
function stepMs(i) {
  const s = V.steps[i], n = Math.max(0, ...slots.map((k) => (s[k] && !s[k].absent ? (s[k].walk || []).length + (s[k].acts || []).length : 0)));
  // The first press of Play also brings the arrow in (and splits it, with two windows).
  const first = n && !V.steps.slice(0, i).some((x) => slots.some((k) => x[k] && !x[k].absent && ((x[k].walk || []).length + (x[k].acts || []).length)));
  // Typing takes its keys, a reload its press, dip and words, a new page its words.
  const extra = Math.max(0, ...slots.map((k) => {
    const d = s[k];
    if (!d || d.absent) return 0;
    const typed = (d.acts || []).filter((a) => a.typed).reduce((t, a) => t + Math.min(MT.keyMax, (a.typed.secret ? 8 : a.typed.text.length) * MT.key) - MT.outlineAfter, 0);
    const went = (d.went || []).reduce((t, w) => t + MT.say.in + MT.readHold + (w.kind === 'reload' ? PRESS + MT.dip : 0), 0);
    return typed + went;
  }));
  return n * PRESS + extra + (first ? ENTRY : 0) + (i === V.diffAt ? DIFF : HOLD);
}
const startOf = (i) => { let t = 0; for (let k = 0; k < i; k++) t += stepMs(k); return t; };
const fmt = (ms) => { const t = Math.round(ms / 1000); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
let total = 0, clockAt = 0, clockFrom = 0, clockTimer = null;
function clock(ms, running) {
  clearInterval(clockTimer); clockTimer = null;
  clockAt = ms; clockFrom = Date.now();
  const draw = () => { const t = Math.min(total, clockAt + (running ? Date.now() - clockFrom : 0)); $('clock').textContent = fmt(t) + ' / ' + fmt(total); $('pfill').style.width = (total ? t / total * 100 : 0) + '%'; };
  draw();
  if (running) clockTimer = setInterval(draw, 250);
}
// Where the clock is now: it stands still while Play is paused.
const clockNow = () => Math.min(total, clockAt + (clockTimer ? Date.now() - clockFrom : 0));
// A window's picture, at once, or (soft) the way a screen changes in Retake: the new picture ready
// underneath, the old one fading out over it, nothing around it moving (RetakeMotion.swap).
function picture(k, d, soft, tok) {
  const pic = $(k + 'Pic'), next = $(k + 'Next');
  if (!d || d.absent || !d.pic) return Promise.resolve();
  if (!soft || pic.getAttribute('src') === d.pic) { pic.src = d.pic; next.getAnimations().forEach((a) => a.cancel()); next.style.opacity = '0'; return Promise.resolve(); }
  return RetakeMotion.swap(pic, d.pic, { over: next, duration: MT.fade.frames, easing: MT.framesEase, stage: MO, t: tok });
}
// The rest of a window for a step: its words, its marks, or why there is nothing.
/** What the marks on a step's pictures are, said plainly, for the caption when they carry no tag. */
function marksSaid(words, name) {
  const thing = (name.replace(/^\\s*\\S+\\s+/, '') || 'it').replace(/[.]$/, '');
  const said = [];
  if (words.includes('Missing')) said.push('Before: ' + thing + ' is missing from the list.');
  if (words.includes('New')) said.push(words.includes('Missing') ? 'After: it\u2019s there, new.' : 'After: ' + thing + ' is there, new.');
  if (words.includes('Fixed')) said.push('After: it works.');
  if (words.includes('Broke')) said.push('In red: what broke.');
  if (words.includes('Changed')) said.push('Outlined: what changed.');
  return said.join(' ');
}
function frames(i) {
  const s = V.steps[i], said = [], lost = new Set();
  // Each frame is as tall as the pages' content, the empty page under it cropped.
  const shown = slots.map((x) => s[x]).find((x) => x && x.ratio);
  if (shown && !RATIO) { RATIO = shown.ratio; camera(); }
  for (const k of slots) {
    const d = s[k], has = d && !d.absent && d.pic;
    const shell = $(k + 'Shell'), st = $(k + 'Status'), marks = $(k + 'Marks'), absent = $(k + 'Absent'), notes = $(k + 'Notes');
    shell.dataset.result = d && !d.absent ? d.tone : '';
    // The status is drawn again only when it says something else: a redraw for the camera (a resize) leaves it be.
    const key = d && !d.absent ? [d.result, d.status, d.short].join('|') : '';
    if (st.dataset.key !== key) {
      st.dataset.key = key; st.innerHTML = '';
      // The app not running after the fix is no verdict: said once, quietly, by that run, with no ✕.
      const quiet = V.down === 'after' && k === 'after';
      st.classList.toggle('quiet', quiet);
      if (d && !d.absent) { if (!quiet && (d.result === 'pass' || d.result === 'fail')) st.innerHTML = ICON[d.result]; const w = document.createElement('span'); w.className = 'long'; w.textContent = d.status; st.appendChild(w); const sh = document.createElement('span'); sh.className = 'short'; sh.textContent = d.short; st.appendChild(sh); st.title = d.line; }
    }
    $(k + 'View').hidden = !has; absent.hidden = !!has;
    marks.innerHTML = '';
    $(k + 'Fail').hidden = true;
    if (has) {
      $(k + 'Pic').alt = (k === 'before' ? 'Before the fix. ' : V.before ? 'After the fix. ' : '') + 'Step ' + d.n + ': ' + s.name + '. ' + d.line;
      $(k + 'View').setAttribute('aria-label', 'See larger: ' + (k === 'before' ? 'before the fix, ' : V.before ? 'after the fix, ' : '') + s.name);
      // With no run to compare, where it failed is the whole screen it stopped on: framed, and why.
      const fail = $(k + 'Fail');
      // An app that wasn't running is no failure of the step: never framed red.
      fail.hidden = !(!V.before && d.result === 'fail' && !(V.down === 'after' && k === 'after') && !(d.marks && d.marks.length));
      if (!fail.hidden) fail.firstChild.textContent = d.status;
      // A missing row (marked anything but the brackets): the rows under its place pushed down by a row's height, as
      // they would have been, so the dashed place it leaves is a row tall. The row the other run shows gives the height.
      const pic = $(k + 'Pic');
      let lower = $(k + 'Lower');
      const gapM = MARK !== 'brackets' ? (d.marks || []).find((m) => m.gap && m.main) : null;
      const other = gapM && slots.map((x) => s[x]).find((x) => x && x !== d && x.marks && x.marks.some((m) => m.main && !m.gap));
      const rowH = gapM ? (other ? other.marks.find((m) => m.main && !m.gap).height * (other.ratio && d.ratio ? d.ratio / other.ratio : 1) : 0.05) : 0;
      if (gapM) {
        const cut = gapM.y + gapM.height / 2;
        if (!lower) { lower = document.createElement('img'); lower.id = k + 'Lower'; lower.className = 'capture lower'; lower.alt = ''; lower.setAttribute('aria-hidden', 'true'); pic.after(lower); }
        lower.src = pic.src; lower.hidden = false;
        lower.style.cssText = 'position:absolute;left:0;top:' + (rowH * 100).toFixed(3) + '%;clip-path:inset(' + (cut * 100).toFixed(3) + '% 0 0 0)';
        pic.style.clipPath = 'inset(0 0 ' + ((1 - cut) * 100).toFixed(3) + '% 0)';
        pic.dataset.cut = String(cut); pic.dataset.push = String(rowH);
      } else { if (lower) lower.hidden = true; pic.style.clipPath = ''; delete pic.dataset.cut; delete pic.dataset.push; }
      // One mark per side (the change the step is about), unless the brackets: the rows round it are not marked.
      const shownMarks = MARK === 'brackets' ? (d.marks || []) : (d.marks || []).filter((m) => m.main);
      // Where the rows were pushed apart, the gap is filled with the page's own colours: the card's inside its card, the
      // page's outside it, so it reads as the page, not a seam.
      marks.querySelectorAll('.rm-fill').forEach((x) => x.remove());
      if (gapM && gapM.card) {
        const cut = gapM.y + gapM.height / 2, c = gapM.card;
        const paint = (x, w, at) => { const f = document.createElement('span'); f.className = 'rm-fill'; f.style.cssText = 'position:absolute;pointer-events:none;left:' + x * 100 + '%;width:' + w * 100 + '%;top:' + cut * 100 + '%;height:' + rowH * 100 + '%;background:' + at; marks.appendChild(f); return f; };
        const col = (fx, fy) => { try { const cv = document.createElement('canvas'); cv.width = pic.naturalWidth; cv.height = pic.naturalHeight; const g = cv.getContext('2d'); g.drawImage(pic, 0, 0); const v = g.getImageData(Math.round(fx * cv.width), Math.round(fy * cv.height), 1, 1).data; return 'rgb(' + v[0] + ',' + v[1] + ',' + v[2] + ')'; } catch (e) { return 'transparent'; } };
        paint(0, 1, col(Math.max(0.002, c.x / 2), cut));
        const inCard = paint(c.x, c.width, col(c.x + 0.01, cut));
        inCard.style.borderLeft = inCard.style.borderRight = '1px solid ' + col(c.x + 0.0005, cut);
      }
      for (const m0 of shownMarks) {
        // Under a missing row's place, everything is a row lower; the place itself is a row tall.
        const m = !gapM ? m0 : m0 === gapM ? { ...m0, y: gapM.y + gapM.height / 2, height: rowH } : m0.y >= gapM.y + gapM.height / 2 ? { ...m0, y: m0.y + rowH } : m0;
        const e = document.createElement('span');
        // What changed: Retake's focus brackets (RetakeMotion's .rm-focus), amber, green where it now passes, red where it broke.
        // The one change mark (RetakeMotion's .rm-mark); with the brackets, a missing row keeps its dashed ghost.
        const ghostly = m.gap && MARK === 'brackets';
        e.className = (ghostly ? 'ghost ' : 'bracket rm-focus rm-mark ') + (m.gap ? 'fail broke gap' : d.tone || 'changed') + (m.main ? ' main' : ' rm-quiet') + (!m.gap && d.tone === 'fail' ? ' broke' : '');
        // The word rides only on the main change: the rows around it are marked, quietly, without one.
        e.dataset.word = !m.main ? '' : m.gap ? 'Missing' : d.tone === 'pass' ? (m.added ? 'New' : 'Fixed') : d.tone === 'fail' ? 'Broke' : 'Changed';
        const z = d.spot && d.spot.zoom;
        if (z && m.width) e.style.setProperty('--at', Math.max(1, (z.x - m.x) * 100) + '%');
        if (ghostly) { const t = document.createElement('span'); t.className = 'gaplabel'; t.textContent = 'Missing here'; e.appendChild(t); }
        // "Added" beside the row when there is room to its right, so it never sits over the row above it.
        // "Added" in the margin beside the row, right or else left, so it never covers a line; only a row wider
        // than the page leaves no margin, and then it sits inside the row's own right end.
        else if (MARK === 'brackets' && m.main && m.added && d.tone === 'pass') { const t = document.createElement('span'); const vr = CAMF.tx + CAMF.f * (m.x + m.width), vl = CAMF.tx + CAMF.f * m.x; t.className = 'addlabel ' + (vr < 0.9 ? 'right' : vl > 0.1 ? 'left' : 'none'); if (t.className.endsWith('none')) t.hidden = true; t.textContent = 'Added'; e.appendChild(t); }
        Object.assign(e.style, { left: m.x * 100 + '%', top: m.y * 100 + '%', width: m.width * 100 + '%', height: m.height * 100 + '%' });
        marks.appendChild(e);
        // Its room, word and number keep clear of the picture's other text; a word with no room goes in the caption.
        // Its room and its word read the picture itself: nothing of it is put where the picture has text.
        const sayLost = (w) => { lost.add(w); $('caption').textContent = marksSaid([...lost], s.name); };
        // The part of the picture the camera shows, in the picture's own layout: a word put outside it would not be seen.
        const zw = marks.clientWidth, zh = marks.clientHeight, ab = marks.closest('.appbody');
        const visible = ab && zw && zh ? { x: -CAMF.tx * zw / CAMF.f, y: -(CAMF.ty || 0) * zh / CAMF.f, w: ab.clientWidth / CAMF.f, h: ab.clientHeight / CAMF.f } : null;
        // Its own corners and its card, as the page recorded them, at the size the picture is shown.
        const k2 = zw && d.vw ? zw / d.vw : 1;
        const clamp = m.card ? { x: m.card.x * zw, y: m.card.y * zh, w: m.card.width * zw, h: m.card.height * zh } : null;
        // The outline stands 4px out from the row on every side (past its card's edge if it must), clipped only by the picture.
        if (m.says) e.dataset.says = '1';
        if (!ghostly && RetakeMotion.placeMark) { const w = RetakeMotion.placeMark(e, { texts: d.texts || [], img: pic, scale: CAMF.f, onLost: sayLost, even: true, ...(visible ? { visible } : {}), ...(m.r !== undefined ? { radius: m.r * k2 * CAMF.f } : {}) }); if (w) lost.add(w); }
      }
    } else {
      absent.textContent = d && d.absent ? d.absent : 'No picture was kept of this step.';
      const other = slots.map((x) => s[x]).find((x) => x && x.ratio);
      absent.style.aspectRatio = other ? String(other.ratio / (V.extent || 1)) : '';
    }
    notes.hidden = !(d && d.notes && d.notes.length); notes.innerHTML = '';
    if (d && d.notes) for (const t of d.notes) { const li = document.createElement('li'); li.textContent = 'Note: ' + t; notes.appendChild(li); }
    said.push((k === 'before' ? 'Before the fix: ' : V.before ? 'After the fix: ' : '') + (d ? (d.absent || d.line) : ''));
  }
  // A mark's word with no room on its picture is said in the caption, before the line.
  // (then plainly, what the marks are: "Before: the booking is missing from the list. After: it's there, new.")
  if (lost.size) $('caption').textContent = marksSaid([...lost], s.name);
  $('announce').textContent = 'Step ' + (i + 1) + ', ' + s.name + '. ' + said.join(' ');
  // The address keeps the step, so a link can point at one; it never adds to Back.
  try { const h = '#step-' + (i + 1); if (location.hash !== h) history.replaceState(null, '', h); } catch (e) {}
}
// The camera: chosen once for the whole page, from everything any step marks or presses, so both
// windows can be read; it never moves after (no zooming in and out). Both windows get the same
// point and scale, so their rows line up; it never shows past a picture's edge.
let FIXED = null, RATIO = null;
function camera() {
  const ab = $('afterShell').querySelector('.appbody');
  // On a phone the camera frames what changed (the main changes of every step), close: the rest would be too small to read.
  const phone = innerWidth < 600;
  const ratio = RATIO || 1.6, box = phone ? PHONEBOX || FIXED : FIXED;
  // As close as reads well across the width of what matters, then the frame made as tall as that needs
  // (within the screen): one shape and one scale for the whole page, decided here and never again.
  let f = box ? Math.max(1, Math.min(ZOOM, 0.94 / box.width)) : 1;
  // On a phone, close enough for the app's words to read (about 9px): what changed, from its left edge.
  // …but never so close that the mark loses its 12px of room on each side: the whole of what changed stays in view.
  if (phone && box && ab) { const nat = $('afterPic').naturalWidth || $('beforePic').naturalWidth || 0; const vw = nat > 1600 ? nat / 2 : nat || 1280; const fit = (1 - 24 / Math.max(1, ab.clientWidth)) / Math.max(0.05, box.width); f = Math.max(1, Math.min(3, 9 / (12.5 * ab.clientWidth / vw), fit)); }
  const tall = box ? Math.min(1, Math.max(V.extent || 1, (box.height + 0.02) * f)) : (V.extent || 1);
  for (const k of slots) $(k + 'Shell').querySelector('.appbody').style.setProperty('--frame', String(ratio / Math.min(1, box ? (box.height + 0.02) * f : tall)));
  // The screen may cap the frame's height: the scale gives way rather than cut what matters off.
  const W = ab ? ab.clientWidth : 0, H = ab ? ab.clientHeight : 0;
  if (box && W && H) f = Math.max(1, Math.min(f, (H * ratio) / (W * (box.height + 0.02))));
  const E = W && H ? Math.min(1, (H * ratio) / W) : 1;
  let t = '';
  if (box && f > 1.001) {
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    const tx = Math.max(1 - f, Math.min(0, 0.5 - f * cx)), ty = Math.max(E - f, Math.min(0, E / 2 - f * cy));
    t = 'translate(' + tx * 100 + '%,' + ty * 100 + '%) scale(' + f + ')';
  } else if (box) {
    const ty = Math.max(E - 1, Math.min(0, E / 2 - (box.y + box.height / 2)));
    if (ty < -0.001) t = 'translate(0,' + ty * 100 + '%)';
  }
  CAMF = box && f > 1.001 ? { f, tx: Math.max(1 - f, Math.min(0, 0.5 - f * (box.x + box.width / 2))), ty: Math.max(E - f, Math.min(0, E / 2 - f * (box.y + box.height / 2))) } : { f: 1, tx: 0, ty: box ? Math.max(E - 1, Math.min(0, E / 2 - (box.y + box.height / 2))) : 0 };
  for (const k of slots) { const z = $(k + 'Zoom'); z.classList.add('instant'); z.style.transform = t; }
  if (RATIO) frames(step);
  if (timer === null) restNext();
}
let CAMF = { f: 1, tx: 0, ty: 0 };
const union = (bs) => { bs = bs.filter(Boolean); if (!bs.length) return null; const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y)); return { x, y, width: Math.max(...bs.map((b) => b.x + b.width)) - x, height: Math.max(...bs.map((b) => b.y + b.height)) - y }; };
// The camera on a picture: eased a little closer toward where the next press happens on it (the
// press of step i is made on the picture of step i - 1), so the app can be read and the cursor has
// little way to go. A picture nothing is pressed on stays whole.
function pressArea(i, stayed) {
  const s = V.steps[i];
  if (!s) return null;
  const d = (s.after && !s.after.absent && s.after.acts.length ? s.after : s.before && !s.before.absent ? s.before : null);
  const acts = d && d.acts ? d.acts.filter((a) => !stayed || a.stays) : [];
  if (!acts.length) return null;
  // The point pressed and the start of the control it was on, so the words it starts with are never
  // cut: on a wide control (a whole row) that means less zoom, never a cropped name.
  const pad = 0.14;
  return union(acts.flatMap((a) => [{ x: a.x - pad, y: a.y - pad, width: pad * 2, height: pad * 2 },
    a.box ? { x: Math.max(0, a.box.x - 0.02), y: a.box.y, width: Math.max(0.01, a.x - a.box.x + 0.02), height: a.box.height } : null]));
}
FIXED = V.camera || null;
// What changed, over every step: the phone's close-up.
const PHONEBOX = (() => { const bs = []; for (const st of V.steps) for (const k of ['before', 'after']) { const d = st[k]; if (d && d.marks) for (const m of d.marks) if (m.main) bs.push(m); }
  if (!bs.length) return null; const x0 = Math.min(...bs.map((b) => b.x)), y0 = Math.min(...bs.map((b) => b.y)), x1 = Math.max(...bs.map((b) => b.x + b.width)), y1 = Math.max(...bs.map((b) => b.y + b.height));
  // A little above and below, then out to whole lines of text, so the close-up never ends mid-line.
  let t = Math.max(0, y0 - 0.06), b = Math.min(1, y1 + 0.06);
  const lines = []; for (const st of V.steps) for (const k of ['before', 'after']) { const d = st[k]; if (d && d.texts) lines.push(...d.texts); }
  for (const l of lines) { if (l[1] < t && l[1] + l[3] > t) t = l[1] - 0.004; if (l[1] < b && l[1] + l[3] > b) b = l[1] + l[3] + 0.004; }
  return { x: Math.max(0, x0 - 0.02), y: Math.max(0, t), width: Math.min(1, x1 + 0.02) - Math.max(0, x0 - 0.02), height: Math.min(1, b) - Math.max(0, t) }; })();
// The moment of difference: the rest of each picture recedes, the change stays bright, and both
// windows come in onto the changed row's start. Any other step: no dimming.
function spot(i, on, instant) {
  const zoom = [];
  for (const k of slots) {
    const d = V.steps[i] && V.steps[i][k], sp = $(k + 'Spot');
    const s = on && d && !d.absent && d.spot;
    $(k + 'Shell').classList.toggle('spotlit', !!s);
    sp.classList.toggle('instant', !!instant);
    if (!s) { sp.classList.remove('on'); continue; }
    const b = s.bright;
    Object.assign(sp.style, { left: b.x * 100 + '%', top: b.y * 100 + '%', width: b.width * 100 + '%', height: b.height * 100 + '%' });
    sp.classList.add('on');
    zoom.push(s.zoom);
  }
}
let spotTimer = null;
// A step, at once: what pressing it on the rail, the arrows, or a link does.
// Drawn in its final state, with no movement: the opening frame, and a step pressed on the rail.
function show(i) {
  clearTimeout(spotTimer);
  step = i;
  MO.hide();
  rail(i);
  for (const k of slots) picture(k, V.steps[i][k], false);
  frames(i);
  spot(i, false, true);
  if (i === V.diffAt) spot(i, true, true);
  playLabel();
  requestAnimationFrame(restNext);
}

// Positions are the pictures' own, read off the windows as they are drawn now (scaled frames, stacked windows).
function pointOn(k, x, y) {
  const z = RetakeMotion.rectIn($('stage'), $(k + 'Zoom'));
  return { left: z.left + x * z.width, top: z.top + y * z.height };
}
// A box on a picture (shares of it), in the stage's pixels, kept to the part of the window that shows.
function boxOn(k, b) {
  const a = pointOn(k, b.x, b.y), c = pointOn(k, b.x + b.width, b.y + b.height);
  const v = RetakeMotion.rectIn($('stage'), $(k + 'Shell').querySelector('.appbody'));
  const left = Math.max(v.left, Math.min(a.left, v.left + v.width)), top = Math.max(v.top, Math.min(a.top, v.top + v.height));
  return { left, top, width: Math.max(0, Math.min(c.left, v.left + v.width) - left), height: Math.max(0, Math.min(c.top, v.top + v.height) - top) };
}
// Gold: where to look, on the control the step pressed (drawn a beat after the press begins).
function acted(k, a) {
  if (!a || !a.box) return;
  const e = document.createElement('span');
  e.className = 'acted';
  // Just outside the control, 2 px each side, as the exercises draw it.
  Object.assign(e.style, { left: 'calc(' + a.box.x * 100 + '% - 2px)', top: 'calc(' + a.box.y * 100 + '% - 2px)', width: 'calc(' + a.box.width * 100 + '% + 4px)', height: 'calc(' + a.box.height * 100 + '% + 4px)' });
  $(k + 'Marks').appendChild(e);
}
// One press, in each window that made it: the arrow comes in (one, splitting at the seam between the two
// windows), presses, and the control is outlined. A window with no matching press is left as it is.
async function press(by, tok) {
  const ks = slots.filter((k) => by[k]);
  if (!ks.length) return;
  // Only matching actions move together: the presses first, then the typing, each where it happened.
  const pressing = ks.filter((k) => !by[k].typed), typing = ks.filter((k) => by[k].typed);
  if (pressing.length) {
    const targets = pressing.map((k) => ({ side: slots.indexOf(k), at: pointOn(k, by[k].x, by[k].y), click: !!by[k].click }));
    const seam = pressing.length > 1 ? MO.seam($('beforeShell'), $('afterShell'), targets.map((x) => x.at)) : null;
    await MO.press(targets, tok, { seam, outline: () => { for (const k of pressing) acted(k, by[k]); } });
  }
  // Typing: the arrow parks beside the field and the text appears in it as it was typed.
  if (typing.length) await MO.type(typing.map((k) => ({ side: slots.indexOf(k), box: boxOn(k, by[k].box), text: by[k].typed.text, secret: !!by[k].typed.secret })), tok, { outline: () => { for (const k of typing) acted(k, by[k]); } });
}
// A window's picture, where it shows, in the stage's pixels: where its words and its reload control go.
const winBox = (k) => RetakeMotion.rectIn($('stage'), $(k + 'Shell').querySelector('.appbody'));
// The page arriving, as the run recorded it: a reload is pressed, dips and says so as the new picture comes
// in; a new page, back or a new tab says where it went. Both windows together where both did it.
async function arrive(s, tok, landed) {
  const went = (k) => (s[k] && !s[k].absent && s[k].went) || [];
  const reloads = slots.filter((k) => went(k).some((w) => w.kind === 'reload'));
  // The new pictures in, and their words and marks with them (\`landed\`), before anything is said over them.
  const swap = async () => { MO.clear({ fade: true }); await Promise.all(slots.map((k) => picture(k, s[k], true, tok))); if (!MO.alive(tok)) throw RetakeMotion.CANCEL; landed(); };
  if (reloads.length) {
    const wins = reloads.map((k) => ({ side: slots.indexOf(k), box: winBox(k) }));
    const seam = reloads.length > 1 ? MO.seam($('beforeShell'), $('afterShell'), wins.map((w) => ({ left: w.box.left + w.box.width / 2, top: w.box.top + MT.sayTop + 14 }))) : null;
    await MO.reload(wins, tok, { seam, swap });
  } else await swap();
  const most = Math.max(0, ...slots.map((k) => went(k).filter((w) => w.kind !== 'reload').length));
  for (let p = 0; p < most; p++) await MO.say(slots.map((k) => { const w = went(k).filter((x) => x.kind !== 'reload')[p]; return w ? { box: winBox(k), kind: w.kind, words: w.words } : null; }).filter(Boolean), tok);
}
// What each arrow moves beside once the result shows, so it can be read: what changed in its window, else
// the control it pressed. Never over it: just below its right end.
function readTargets(i, pressed) {
  const s = V.steps[i];
  return slots.map((k, side) => {
    const d = s[k];
    if (!d || d.absent) return null;
    const m = (d.marks || []).find((x) => x.main) || (d.marks || [])[0];
    const b = m || (d.spot && d.spot.bright) || (pressed[k] && pressed[k].box) || null;
    if (b) return { side, box: boxOn(k, b) };
    if (pressed[k]) { const p = pointOn(k, pressed[k].x, pressed[k].y); return { side, box: { left: p.left - 6, top: p.top - 6, width: 12, height: 12 } }; }
    return null;
  }).filter((x) => x && x.box.width > 0 && x.box.height > 0);
}
// Before Play: the arrow rests by the first thing Play will press, when that is on the picture showing now.
function firstPress(from) {
  for (let i = from; i <= Math.min(last, from + 1); i++) {
    const s = V.steps[i];
    for (const k of slots) { const d = s[k]; if (d && !d.absent && d.walk && d.walk.length) return { k, a: d.walk[0], pic: d.walk[0].pic }; }
    for (const k of slots) { const d = s[k], p = i > 0 ? V.steps[i - 1][k] : null; if (d && !d.absent && d.acts && d.acts.length && p && !p.absent && p.pic) return { k, a: d.acts[0], pic: p.pic }; }
  }
  return null;
}
function restNext() {
  if (timer !== null) return;
  const f = firstPress(poster || step === last || !begun ? 0 : step + 1);
  if (!f || $(f.k + 'Pic').getAttribute('src') !== f.pic || !$(f.k + 'Zoom').getBoundingClientRect().height) return;
  const p = pointOn(f.k, f.a.x, f.a.y);
  MO.rest(MO.restBy(f.a.box ? boxOn(f.k, f.a.box) : { left: p.left - 6, top: p.top - 6, width: 12, height: 12 }));
}
const FADE = MT.fade.frames, HOLD = 3800, DIFF = 6000, ZOOM = 3.2;
// What a press takes as it plays (glide, settle, press, outline, the next screen), and bringing the arrow in.
const PRESS = MT.glide + MT.settle + MT.outlineAfter + MT.nextAfter + FADE;
const ENTRY = V.before ? MT.splitHold + MT.splitGlide + MT.splitAfter : MT.enterHold;
// A reading hold on the motion's clock: it stands still while Play is paused, and ends if a step is chosen.
const wait = (ms, tok) => MO.wait(ms, tok, { hold: true });
// One step, played: the arrows do what the step did on the screen before it, the result fades in under
// them, they move beside what changed, and it holds long enough to read; the step where the runs differ
// holds longest and comes forward.
async function playStep(i, tok) {
  spot(step, false);
  rail(i);
  const s = V.steps[i], pressed = {};
  // A step that worked on pages of its own: each of its presses, on the screen as it was, in both windows together.
  const walks = slots.map((k) => (s[k] && !s[k].absent && s[k].walk) || []);
  const most = Math.max(0, ...walks.map((w) => w.length));
  for (let p = 0; p < most; p++) {
    await Promise.all(slots.map((k, j) => { const w = walks[j][p]; if (!w) return null; $(k + 'Marks').innerHTML = ''; return picture(k, { pic: w.pic }, true, tok); }));
    const by = {}; slots.forEach((k, j) => { if (walks[j][p]) by[k] = pressed[k] = walks[j][p]; });
    await press(by, tok);
  }
  // What the step pressed on the screen before it: the same Split Click, on the picture still showing.
  const acts = slots.map((k) => (s[k] && !s[k].absent && s[k].acts) || []);
  const n = Math.max(0, ...acts.map((a) => a.length));
  for (let p = 0; p < n; p++) { const by = {}; slots.forEach((k, j) => { if (acts[j][p]) by[k] = pressed[k] = acts[j][p]; }); await press(by, tok); }
  step = i;
  // The result: the new pictures ready under the old ones, which fade out over them (a reload pressed and shown
  // as one, a new page said by where it went); then what changed is marked.
  await arrive(s, tok, () => { frames(i); stops[i].classList.add('past'); });
  if (!MO.alive(tok)) throw RetakeMotion.CANCEL;
  const reading = MO.read(readTargets(i, pressed), tok);
  if (i === V.diffAt) { await wait(300, tok); spot(i, true); await wait(DIFF - 300, tok); }
  else await wait(HOLD, tok);
  await reading;
}
// Stop for good: a step chosen, or the page left for a reply. Nothing stale goes on moving.
function stop() { MO.cancel(); timer = null; clock(startOf(step), false); playLabel(); }
// Pause where it is: the arrows, the fades and the clock stand still, and Play goes on from the same place.
function hold() { if (timer === null || MO.held()) return; MO.pause(); clock(clockNow(), false); playLabel(); }
function resume() { if (timer === null || !MO.held()) return; MO.resume(); clock(clockNow(), true); playLabel(); }
// Play, Pause while playing, Play again when paused (from exactly where it paused). Only a run played to its end earns Replay.
async function play() {
  if (timer !== null) { if (MO.held()) resume(); else hold(); return; }
  let from = poster || step === last || !begun ? 0 : step + 1;
  if (from === 0) { fromStart = true; finished = false; }
  // From the opening frame (or the end), step 1 is drawn at once in both windows, its pictures,
  // words and camera together: nothing of the step it was on lingers or fades over it.
  if (from === 0) { step = 0; stops.forEach((b) => b.classList.remove('past')); rail(0); for (const k of slots) picture(k, V.steps[0][k], false); frames(0); spot(0, false, true);
    // A step that plays its own presses opens on the first of them, never on its result before the action.
    for (const k of slots) { const w = V.steps[0][k] && !V.steps[0][k].absent && V.steps[0][k].walk; if (w && w.length) { $(k + 'Pic').src = w[0].pic; $(k + 'Marks').innerHTML = ''; } } }
  // A new run of Play: anything still moving from the last one stops; an arrow resting by the first press stays.
  const tok = MO.begin();
  poster = false; begun = true; timer = tok; playLabel();
  clock(startOf(from), true);
  try {
    for (let i = from; i <= last; i++) await playStep(i, tok);
    if (!MO.alive(tok)) return;
    timer = null; begun = false; if (fromStart) finished = true; clock(total, false); playLabel();
    MO.hideLater(tok);
  } catch (e) { if (e !== RetakeMotion.CANCEL) throw e; /* a step was chosen, or Play started again */ }
}
function select(i) { stop(); fromStart = false; poster = false; begun = false; show(Math.max(0, Math.min(last, i))); }
$('play').onclick = play;
document.addEventListener('visibilitychange', () => { if (document.hidden) hold(); });
addEventListener('hashchange', () => { const m = /^#step-(\\d+)$/.exec(location.hash); if (m && Number(m[1]) - 1 !== step) select(Number(m[1]) - 1); });

// The two replies: the step is written in, the note is the client's, and it is copied, never sent.
const drafts = {};
let replyKey = '';
function answer(which) {
  hold();
  replyKey = which + step;
  const s = V.steps[step], n = (s.after && s.after.n) || step + 1;
  const where = '“' + V.title + '” · Step ' + n + ' · ' + s.name;
  const text = which === 'ok' ? (step === V.fixedAt ? 'Looks right. ' + V.headline : 'Looks right.') : 'I still see an issue here.';
  $('note').value = drafts[replyKey] ?? where + '\\n' + text;
  $('noteLabel').textContent = which === 'ok' ? 'Approval for step ' + n : 'Issue at step ' + n;
  clearReply();
  $('noteModal').showModal();
  if (which === 'ok') $('copy').focus({ preventScroll: true });
  else { $('note').focus({ preventScroll: true }); $('note').setSelectionRange($('note').value.length, $('note').value.length); }
}
function clearReply() { $('copy').disabled = !$('note').value.trim(); $('replyState').textContent = 'Paste in your chat or email.'; $('copy').textContent = 'Copy reply'; }
$('note').oninput = () => { drafts[replyKey] = $('note').value; clearReply(); };
$('ok').onclick = () => answer('ok');
$('issue').onclick = () => answer('issue');
$('copy').onclick = async () => {
  const msg = $('note').value.trim();
  try { await navigator.clipboard.writeText(msg); $('copy').textContent = 'Copied'; $('replyState').textContent = 'Copied, not sent.'; }
  catch (e) { $('replyState').textContent = 'Copy the selected text by hand.'; $('note').focus(); $('note').select(); $('copy').textContent = 'Select reply'; }
};

// A picture, larger.
for (const k of slots) $(k + 'View').onclick = () => {
  hold();
  $('large').src = $(k + 'Pic').src; $('large').alt = $(k + 'Pic').alt;
  $('modalTitle').textContent = (k === 'before' ? 'Before the fix · ' : V.before ? 'After the fix · ' : '') + V.steps[step].name;
  $('largeModal').showModal();
};
for (const b of document.querySelectorAll('[data-dismiss]')) b.onclick = () => b.closest('dialog').close();
for (const d of document.querySelectorAll('dialog')) d.onclick = (e) => { const r = d.getBoundingClientRect(); if (e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) d.close(); };

// ⋯: How it works, and the theme.
function menu(open) { $('menu').hidden = !open; $('more').setAttribute('aria-expanded', String(open)); if (open) { hold(); $('method').focus({ preventScroll: true }); } }
$('more').onclick = () => menu($('menu').hidden);
$('method').onclick = () => { menu(false); $('more').focus({ preventScroll: true }); $('about').showModal(); };
document.addEventListener('click', (e) => { if (!e.target.closest('.nav')) menu(false); });
document.addEventListener('focusin', (e) => { if (!e.target.closest('.nav')) menu(false); });
// ← and → step through, unless a dialog or the menu is open, or the client is typing.
document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;
  if (e.key === 'Escape' && !$('menu').hidden) { menu(false); $('more').focus(); return; }
  const t = e.target;
  if (!$('menu').hidden || e.metaKey || e.ctrlKey || e.altKey || (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT'))) return;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); select(step + (e.key === 'ArrowLeft' ? -1 : 1)); }
});
addEventListener('resize', fit);
// The camera depends on how tall the frames are, known once a picture is drawn: set it again then,
// and when the screen changes size, while nothing plays.
// The camera is chosen once the first picture is drawn (the frame's size depends on it), and again only
// when the screen changes size while nothing plays: never during Play.
let camOnce = false;
$('afterPic').addEventListener('load', () => { if (!camOnce && timer === null) { camOnce = true; camera(); } });
addEventListener('resize', () => { if (timer === null) camera(); });
const m = /^#step-(\\d+)$/.exec(location.hash), at = m ? Number(m[1]) - 1 : -1;
total = startOf(V.steps.length);
show(at >= 0 && at <= last ? at : V.start);
fit();
$('full').onclick = () => { const st = $('stage'); if (document.fullscreenElement) document.exitFullscreen(); else if (st.requestFullscreen) st.requestFullscreen().catch(() => {}); };
</script>
</body>
</html>
`;
}

/** The client demo's look (site/check-the-fix.html), for real runs. */
const PAGE_CSS = `
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.45 var(--sans);-webkit-font-smoothing:antialiased}
button,textarea{font:inherit;color:inherit}button{cursor:pointer;touch-action:manipulation;border:0;background:none;padding:0}
button:focus-visible,textarea:focus-visible,a:focus-visible{outline:2px solid var(--amber-ink);outline-offset:3px}button:disabled{cursor:default;opacity:.42}button:active:not(:disabled){transform:translateY(1px)}
figure,h1,h2,p{margin:0}svg{flex:none;display:block}p{text-wrap:pretty}h1{text-wrap:balance}a{color:inherit}
/* one column with the header's (brand.css): 1200 wide, 24px from the edges under it */
body{--wrap:1200px;--ctrl:44px}
.rt-top{height:66px;position:relative;gap:23px;padding:0 max(28px,calc((100% - var(--wrap))/2))}.rt-brand{font-size:20px;gap:9px}
.watch{font-size:14px;font-weight:550;border-bottom:2px solid var(--amber);display:flex;align-items:center;margin-bottom:-1px;padding-top:2px}
.nav{display:flex;align-items:center;gap:7px;position:relative}.nav .rt-label{font-size:10px;color:var(--muted)}
.icon,.quiet{display:inline-flex;justify-content:center;align-items:center;gap:7px;min-height:40px;padding:0 8px;border-radius:6px;color:var(--muted);font:540 14px/1.25 var(--sans)}
.icon{height:38px;width:38px;padding:0}.icon:hover:not(:disabled),.quiet:hover:not(:disabled){color:var(--ink);background:var(--soft)}.nav .icon{margin-right:-8px;color:var(--ink)}
.menu{position:absolute;right:-4px;top:calc(100% + 4px);background:var(--panel);padding:6px;border:1px solid var(--line-dark);border-radius:10px;box-shadow:var(--shadow);min-width:184px;z-index:50}
.menu button{width:100%;height:42px;display:flex;align-items:center;justify-content:flex-start;gap:10px;text-align:left;padding:0 12px;font-size:14px;font-weight:480;white-space:nowrap;border-radius:5px}
.menu button:hover{background:var(--soft)}.menu svg{color:var(--muted)}.menu .rt-theme{border:0;color:var(--ink);font-family:var(--sans);display:flex}.menu .rt-theme:after{content:attr(aria-label)}
main{margin:0 auto;width:min(var(--wrap),calc(100% - 48px));padding:clamp(18px,3.2vh,44px) 0 22px}
.intro{margin-bottom:18px}.intro h1{font-size:clamp(36px,4.35vw,48px);font-weight:640;letter-spacing:-.052em;line-height:1.09;overflow-wrap:anywhere}
/* a centred top, as in the window (1 Jan): the headline and its line; the player and the runs stay as they are */
@media(min-width:761px){.intro{text-align:center}.intro .sub{margin-left:auto;margin-right:auto}}
.sub{margin-top:10px;font-size:16px;color:var(--muted);max-width:640px}
.rt-win{border-radius:11px;box-shadow:var(--shadow-sm);overflow:hidden;background:var(--panel)}.rt-win-top{height:40px;padding:0 16px;gap:11px}
.rt-dots i{width:7px;height:7px}.rt-win-top .rt-label{font-size:11px;letter-spacing:.055em;color:var(--ink);flex:none}
.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;align-items:start}.alone .pair{grid-template-columns:minmax(0,680px)}
.alone .pair{justify-content:center}.alone .actions{max-width:680px;margin-left:auto;margin-right:auto}
.appbody{position:relative;background:var(--soft);overflow:hidden;width:100%;aspect-ratio:var(--frame,auto);max-height:max(280px,calc(100vh - 400px))}
.failframe{position:absolute;inset:6px;border:2px solid #b5432f;border-radius:8px;pointer-events:none;z-index:3}
.failwhy{position:absolute;left:10px;bottom:10px;padding:2px 8px;border-radius:4px;background:#fffefa;color:#b5432f;font:650 12px/1.35 var(--sans);box-shadow:0 1px 4px rgba(0,0,0,.12)}
.shot{cursor:zoom-in;position:relative;display:block;width:100%}.shot:focus-visible{outline-offset:-3px}.capture{display:block;width:100%;height:auto;pointer-events:none}.capture.next{position:absolute;inset:0;opacity:0}
/* The arrows, their press and the outline are RetakeMotion's (src/ui/motion.js), inlined with the page. */
/* Each picture sits in a layer that can ease in onto the change; the next picture fades in over it. */
.zoomer{position:relative;display:block;transform-origin:0 0;transition:transform 1s cubic-bezier(.45,.05,.25,1)}.zoomer.instant{transition:none}
.spot{position:absolute;border-radius:7px;pointer-events:none;opacity:0;z-index:2;box-shadow:0 0 0 4000px rgba(251,250,247,.2);transition:opacity .5s ease}.spot.on{opacity:1}.spot.instant{transition:none}
.spotlit .bracket:not(.main){opacity:.55}
.marks{position:absolute;inset:0;pointer-events:none}
.bracket{position:absolute;pointer-events:none;z-index:3;--rm-c:var(--amber)}.bracket.pass{--rm-c:var(--pass)}.bracket.fail{--rm-c:var(--fail)}
/* Over the app's own (light) picture, so in the light theme's colours whatever the page's theme. */
.bracket.main.pass{background-color:rgba(93,111,72,.18)}
.addlabel{position:absolute;left:var(--at,10%);top:0;transform:translateY(-118%);padding:0 5px;border-radius:3px;background:#fffefa;color:#4a5c37;font:650 10px/1.3 var(--sans);letter-spacing:.01em;white-space:nowrap}.addlabel.right,.addlabel.left,.addlabel.inside{top:50%;transform:translateY(-50%)}.addlabel.right{left:calc(100% + 6px)}.addlabel.left{left:auto;right:calc(100% + 6px)}.addlabel.inside{left:auto;right:4px}.bracket.main.fail{background-color:rgba(181,67,47,.10)}
.ghost{position:absolute;pointer-events:none;z-index:3;border:1.5px dashed #b5432f;border-radius:6px;background:rgba(181,67,47,.09);display:flex;align-items:center;padding-left:var(--at,10%)}
.ghost:not(.fail){border-color:#8a601e;background:rgba(221,165,71,.12)}
.gaplabel{color:#b5432f;font:650 10px/1.1 var(--sans);letter-spacing:.01em;white-space:nowrap}
.ghost:not(.fail) .gaplabel{color:#8a601e}
.status .short{display:none}
.absent{margin:0;display:grid;place-items:center;min-height:140px;aspect-ratio:16/10;padding:24px;text-align:center;color:var(--muted);font-size:14px}
.notes{margin:0;padding:8px 16px 10px;list-style:none;font-size:13px;color:var(--amber-ink);border-top:1px solid var(--line)}
.status{margin-left:auto;min-width:0;font-size:13px;line-height:1.2;font-weight:550;letter-spacing:-.1px;display:inline-flex;align-items:center;gap:6px;color:var(--muted);white-space:nowrap}
.status span{overflow:hidden;text-overflow:ellipsis}.status svg{width:15px;height:15px}
.frame[data-result=fail] .status{color:var(--fail)}.frame[data-result=pass] .status{color:var(--pass)}.frame[data-result=changed] .status{color:var(--amber-ink)}
#player{display:flex;align-items:center;gap:25px;margin:0 0 14px}
#play{width:110px;flex:none;height:var(--ctrl);min-height:var(--ctrl);line-height:1;display:inline-flex;justify-content:center;align-items:center;font-size:14px;gap:9px;padding:0 12px;border-radius:7px}
#play svg{color:var(--amber);width:17px;height:17px}#play .symbol{width:18px;height:20px;display:grid;place-items:center}
.rail{display:flex;align-items:center;gap:15px;flex:1;min-width:0}
.rail-line{height:2px;flex:1;min-width:12px;background:var(--line);position:relative;border-radius:2px;overflow:hidden}
.rail-line:before{content:'';display:block;height:100%;background:var(--amber);transform:scaleX(var(--fill,0));transform-origin:left}
.stop{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:44px;line-height:1.1;font-size:14px;letter-spacing:-.1px;font-weight:530;color:var(--muted);border-radius:4px;white-space:nowrap;flex:none}
.stop .pip{width:10px;height:10px;border-radius:50%;border:1.5px solid var(--line-dark);background:var(--paper);flex:none}
.stop[aria-current=step],.stop:hover{color:var(--ink)}.stop:hover .pip{border-color:var(--amber-ink)}
.stop[aria-current=step] .pip{background:var(--amber);border-color:var(--amber);box-shadow:0 0 0 4px var(--amber-soft)}
.stop.past .pip{background:var(--amber);border-color:var(--amber)}.stop.past{color:var(--ink-hover)}
/* Too many names for the width, and always on a phone: the rail is its dots, and the step shown
   is named on a line of its own under it, its height kept, so nothing moves from step to step. */
.stepname{display:none}.compact2 .rail{gap:6px}.compact2 .rail-line{min-width:8px}.compact2 .stop{min-width:16px}
.compact2 .rail .nm{display:none}
.compact2 .stepname{display:block;margin:-10px 0 14px;font-size:14px;font-weight:550;letter-spacing:-.1px;color:var(--ink);height:1.45em;line-height:1.45;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.actions{display:flex;align-items:center;justify-content:flex-end;gap:15px;margin-top:14px}
.rt-btn{min-height:var(--ctrl);padding:0 18px;font-size:14px;border-radius:7px}.actions>.quiet{padding:0 11px;min-height:var(--ctrl);color:var(--ink-hover)}.actions>.rt-btn.go{min-width:132px}
.caption{font-size:14px;color:var(--muted)}.no-js{padding:22px 0;color:var(--fail)}
dialog{padding:0;border:1px solid var(--line-dark);background:var(--panel);color:var(--ink);border-radius:12px;box-shadow:var(--shadow);width:min(440px,calc(100vw - 32px));max-width:none;max-height:90dvh}
dialog::backdrop{background:rgba(22,24,19,.36)}.dialoghead{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:16px 18px 8px 24px}
.dialoghead h2{font-size:19px;font-weight:610;letter-spacing:-.5px}.dialoghead .icon{margin-right:-6px}
.dialogbody{padding:3px 24px 22px}.dialogbody p{font-size:15px;line-height:1.52;margin-bottom:12px}.dialogbody p:last-child{margin:0}.dialogbody .caption{font-size:13px}
#largeModal{width:min(980px,calc(100vw - 24px))}#largeModal .dialoghead{padding-top:6px;padding-bottom:6px;background:var(--soft);border-bottom:1px solid var(--line)}
#largeModal h2{font-size:15px;font-weight:560;letter-spacing:-.2px}#large{display:block;width:100%;height:auto}
.dialogbody textarea{width:100%;border:1px solid var(--line-dark);background:var(--paper);color:var(--ink);padding:11px 12px;line-height:1.47;border-radius:6px;resize:vertical;font-size:16px;min-height:96px;display:block}
.replyrow{margin-top:18px;display:flex;align-items:center;justify-content:space-between;gap:12px}.dialogbody .replyrow p{font-size:13px;margin:0;line-height:1.4}.replyrow .rt-btn{flex:none}
.frame:has(.shot:focus-visible){outline:2px solid var(--amber-ink);outline-offset:3px}
/* One stage for both runs (the reviews' look): a bar naming the app and the tally, the two windows
   side by side, and the playback bar under them with one line on what this step shows. */
.stage{position:relative;border:1px solid var(--line-dark);border-radius:12px;background:var(--soft);overflow:hidden}
.stagebar{display:flex;align-items:center;justify-content:space-between;gap:12px;height:40px;padding:0 16px;border-bottom:1px solid var(--line)}
.stagebar .rt-label{font-size:11px;letter-spacing:.055em;color:var(--ink)}.tally{font-size:13px;font-weight:560;color:var(--pass);white-space:nowrap}.tally.down{color:var(--muted);font-weight:400}.frame .status.quiet,.frame[data-result] .status.quiet{color:var(--muted);font-weight:400}
/* fewer words: only the step on screen says its name on the rail; the others say it on a hover */
.stop:not([aria-current=step]) .nm{display:none}
.stage .pair{padding:0 16px 16px}
.stage .rt-win{background:none;box-shadow:none;overflow:visible;border-radius:0}
.stage .rt-win-top{height:auto;padding:12px 14px 10px;gap:11px;background:none}
.fl{font-size:18px;font-weight:600;letter-spacing:-.3px}
.stage .appbody{border:1px solid var(--line);border-radius:10px;background:#fff}
.stage .status{font-size:15px}.stage .status svg{width:17px;height:17px}
.playbar{position:relative;display:flex;align-items:center;gap:14px;min-height:50px;padding:6px 10px 6px 18px;background:var(--panel);border-top:1px solid var(--line-dark)}
.pline{position:absolute;left:0;right:0;top:-1px;height:3px;background:transparent}.pline i{display:block;height:100%;width:0;background:var(--amber);transition:width .25s linear}
.pcap{flex:1;min-width:0;font-size:14px;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.clock{font:500 11.5px/1 var(--mono,ui-monospace,monospace);letter-spacing:.04em;color:var(--muted);white-space:nowrap}
.playbar .full{width:36px;height:36px;min-height:36px}
.stage:fullscreen{border-radius:0;display:flex;flex-direction:column;justify-content:center}.stage:fullscreen .appbody{max-height:calc(100vh - 170px)}
.stop .pip{display:grid;place-items:center;color:#fff}.stop .pip svg{width:9px;height:9px;display:none}
.stop.past .pip{width:17px;height:17px;background:var(--pass);border-color:var(--pass)}.stop.past .pip svg{display:block}
@media(max-width:950px){.pair{gap:14px}.intro h1{font-size:clamp(34px,4.55vw,42px)}.intro{margin-bottom:22px}.rt-win-top{height:37px;padding:0 13px}.rt-win-top .rt-label{font-size:10px}.status{font-size:12px}.rail{gap:12px}#player{gap:22px}.rt-dots{gap:4px}.rt-dots i{height:6px;width:6px}}
@media(max-width:740px){body{--wrap:470px}.rt-top{padding-inline:max(16px,calc((100% - var(--wrap))/2));gap:17px;height:52px}.rt-brand{font-size:18px;gap:8px}.rt-mark{width:25px;height:25px}.watch{font-size:13px}.nav{gap:4px}.nav .rt-label{font-size:9.5px}.nav .icon{margin-right:-7px}
 main{width:min(var(--wrap),calc(100% - 32px));padding:clamp(15px,2.7vh,30px) 0 20px}.intro{margin-bottom:12px}.intro h1{font-size:clamp(26px,7.05vw,34px);line-height:1.08;letter-spacing:-.044em}.sub{font-size:14px;margin-top:8px}
 .rt-win-top{height:auto;min-height:32px;padding:7px 11px;gap:9px}.rt-win-top .rt-label{font-size:10px}.status{white-space:normal;text-align:right;line-height:1.25}.compact2 .stepname{margin:-6px 0 11px;font-size:13px}.pair,.alone .pair{grid-template-columns:minmax(0,1fr);gap:11px}.appbody{max-height:max(150px,calc((100dvh - 330px) / 2))}.failwhy{font-size:10px;left:6px;bottom:6px}.failframe{inset:3px}.status{font-size:12px;gap:4px}.status svg{width:14px;height:14px}
 #player{gap:15px;margin-bottom:14px}.rail{gap:6px}.stop{font-size:12.5px;gap:6px}.stop .pip{width:7px;height:7px}.stop[aria-current=step] .pip{box-shadow:0 0 0 2.5px var(--amber-soft)}
 #play{width:88px;padding:0 9px;font-size:13px;height:41px;min-height:41px;gap:4px}#play svg{width:15px;height:15px}
 .actions{margin-top:14px;gap:9px}.actions>.rt-btn.go,.actions>.quiet{padding:0 12px;font-size:14px;min-height:44px;min-width:0}
 .dialoghead{padding:12px 15px 7px 19px}.dialogbody{padding:1px 19px 19px}.rt-btn{padding:0 15px}.replyrow{flex-direction:column;align-items:stretch;gap:13px}.replyrow .rt-btn{width:100%}.bracket{--rm-k:min(10px,34%)}.gaplabel{font-size:8.5px}.status .long{display:none}.status .short{display:inline}.absent{min-height:110px;font-size:13px}
 .stage .pair{padding:0 10px 10px}.stagebar{height:34px;padding:0 11px}.stagebar .rt-label{font-size:9.5px}.tally{font-size:11.5px}.fl{font-size:15px}.stage .rt-win-top{padding:9px 2px 7px}.stage .status{font-size:12.5px}
 .playbar{min-height:44px;padding:5px 6px 5px 12px;gap:8px}.pcap{font-size:12.5px;white-space:normal;line-height:1.3}.clock{font-size:10.5px}.stop.past .pip{width:13px;height:13px}}
/* On a phone, the screenshot sits in one frame (not in a card, in a panel, in a frame), the panels and the stage's
   label on the header's own edges, the one move's ring inside them (1 Jan). */
@media(max-width:740px){.stage{border:0;border-radius:0;background:none}.stage .stagebar{padding:0;border-bottom:0}.stage .pair{padding:0}.stage .rt-win{border:0}.stage .rt-win-top{padding:10px 0 8px}.stage .appbody{border:1px solid var(--line-dark);border-radius:8px}.playbar{border-top:0;flex-wrap:wrap;row-gap:0;padding-top:9px}.pcap{flex:1 0 100%}.clock{margin-left:auto}.actions{padding-right:6px}}
@media(max-width:370px){.rt-top{padding-inline:12px;gap:12px;height:44px}.nav .rt-label{font-size:8.5px}.rt-brand{font-size:16px}main{width:calc(100% - 24px);padding:11px 0}.intro h1{font-size:24px}.pair{gap:8px}.actions{gap:5px;margin-top:9px}.rt-win-top{height:28px}.rt-dots{display:none}#player{gap:11px;margin-bottom:8px}#play{width:76px;height:39px;min-height:39px;font-size:12.5px;padding:0 5px;gap:2px}.rail{gap:4px}.stop{font-size:12px;gap:4px;min-height:40px}.status{font-size:11.5px}}
@media(prefers-reduced-motion:reduce){*,*::after,*::before{transition:none!important;animation:none!important}}
`;

/** The fixes a share can show, for the window's Share: every journey in `what`
    (a project, a journey, or all) whose newest run passes and has an earlier
    run that failed. A journey with no failed run before has none: Share
    never makes up a before. */
export function fixesIn(root: string, outRoot: string, journeys: string[]): { journey: string; title: string }[] {
  const out: { journey: string; title: string }[] = [];
  for (const j of journeys) {
    let runs: ReturnType<typeof fixRuns>;
    try { runs = fixRuns(root, outRoot, j); } catch { continue; }
    // Only a real step failure that now passes: an outage followed by a pass is the app coming back.
    const before = runs.before?.failed ? runs.before : runs.failedBefore;
    if (!before || runs.after.failed || outageRun(before.dir)) continue;
    out.push({ journey: j, title: maskEmails(readMeta(runs.after.dir)?.title ?? runs.after.record?.title ?? j) });
  }
  return out;
}
