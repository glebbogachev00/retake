/* The client view of a fix: the run before a fix beside the run after, as one
   folder a studio sends its client. Its verdict and every step's mark come
   from the two runs alone; a missing before is said, never made up; the
   pictures are the runs' own (masks and all); the reply names the journey
   and the step; and the page asks nothing of any server, from disk or over
   http. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium, type Page } from "playwright";
import { encodePng, type Snapshot } from "../src/watch/compare.js";
import { acceptRun, writeRun, type RunRecord } from "../src/watch/journey-store.js";
import { writeMeta, writeSteps, writeFlagsIn, type StepRecord } from "../src/watch/session.js";
import { actsOn, amountCaption, amountNote, outageRun, pointerIn, buildFixShare, changeMarks, doingOf, fixesIn, fixRuns, fixShareReport, NO_BEFORE, PUT_IT_ONLINE, twoTimes } from "../src/watch/fix-share.js";
import { watchRoutes } from "../src/ui/watch-routes.js";

const workspace = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-fix-"));
  fs.mkdirSync(path.join(root, "watch", "shop"), { recursive: true });
  fs.writeFileSync(path.join(root, "watch", "shop", "book.mjs"), "export const title = 'Book a room';\nexport default async () => {};\n");
  return root;
};
/** A picture: one colour, with a square of another where the page differs. */
const png = (rgb: [number, number, number], square?: [number, number, number]) => {
  const width = 64, height = 40, data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const c = square && x >= 20 && x < 44 && y >= 10 && y < 30 ? square : rgb;
    data.set([...c, 255], (y * width + x) * 4);
  }
  return encodePng({ width, height, data });
};
const STEPS = [
  { intent: "Open Rooms", expect: "The room list", note: "9 rooms listed" },
  { intent: "Save the booking", expect: "your bookings opens, with the new one", note: "" },
];
/** One real-shaped run of the journey "book": its session folder, its pictures and its record. */
function run(root: string, id: string, at: string, results: ("pass" | "fail")[], o: { note2?: string; error?: string; flags?: { step: number; note: string }[]; status?: RunRecord["status"] } = {}): RunRecord {
  const dir = path.join(root, "outputs", "watch", id);
  fs.mkdirSync(path.join(dir, "snapshots"), { recursive: true });
  const steps: StepRecord[] = [], snaps: Snapshot[] = [];
  results.forEach((r, i) => {
    const n = i + 1, s = STEPS[i];
    const shot = `snapshots/step-0${n}.png`;
    // The second step's picture differs between a failing and a passing run.
    fs.writeFileSync(path.join(dir, shot), png([240, 240, 235], n === 2 ? (r === "pass" ? [60, 120, 60] : [200, 60, 50]) : undefined));
    const note = n === 2 ? (r === "pass" ? "Saved and listed" : o.note2 ?? "The new booking is not in the list") : s.note;
    const acts = n === 2 ? [{ kind: "click", x: 0.5, y: 0.6, box: { x: 0.4, y: 0.55, width: 0.2, height: 0.1 }, url: "http://shop.test/", t: 1500 }] : undefined;
    steps.push({ n, scenario: null, intent: s.intent, expect: s.expect, result: r, note, startedAt: at, endedAt: at, t: n * 1000, tEnd: n * 1000 + 800, url: "http://shop.test/", screenshot: null, ...(acts ? { acts } : {}) } as StepRecord);
    const text = [s.intent, r === "pass" ? "Design review" : ""].filter(Boolean);
    snaps.push({ n, scenario: null, intent: s.intent, result: r, url: "http://shop.test/", text, shot, masks: [{ x: 0, y: 0, width: 10, height: 10 }], width: 64, height: 40, t: n * 1000, tEnd: n * 1000 + 800,
      items: text.map((_, k) => ({ box: { x: 0.1, y: 0.1 + k * 0.5, width: 0.4, height: 0.12 } })), view: { width: 640, height: 400 } });
  });
  writeSteps(dir, steps);
  fs.writeFileSync(path.join(dir, "snapshots.json"), JSON.stringify(snaps));
  writeMeta(dir, { id, title: "Book a room", startedAt: at, endedAt: at, video: null, journey: "book.mjs" });
  if (o.flags) writeFlagsIn(dir, o.flags.map((f, k) => ({ n: k + 1, kind: "note", step: f.step, time: 1, at, note: f.note, screenshot: null, url: "", source: "replay" })));
  const rec: RunRecord = { journey: "book", title: "Book a room", at, session: id, dir, status: o.status ?? (results.includes("fail") || o.error ? "failed" : "unchanged"), scheduled: false, error: o.error ?? null, steps: results.length, changes: [] };
  writeRun(root, rec);
  return rec;
}
const out = (root: string) => path.join(root, "outputs");
const dataOf = (html: string) => JSON.parse(/const V = (\{[\s\S]*?\});\n/.exec(html)![1]);

test("a run that failed before the fix and passes after: the verdict, each step's mark, the runs' own pictures, nothing else in the folder", () => {
  const root = workspace();
  const before = run(root, "book-1", "2026-12-20T10:00:00.000Z", ["pass", "fail"], { note2: "No booking for robin@example.com in the list" });
  run(root, "book-2", "2026-12-21T10:00:00.000Z", ["pass", "pass"]);
  const s = buildFixShare({ root, outRoot: out(root), journey: "book" });
  assert.equal(s.dir, path.join(root, "outputs", ".shares", "fix-book"));
  assert.equal(s.view.before?.session, "book-1", "the newest earlier run that failed");
  assert.equal(s.view.after.session, "book-2", "the newest run");
  // The verdict: the step the fix is about, said as what it expected, from the comparison.
  assert.equal(s.view.headline, "Saving the booking works now.");
  assert.equal(s.view.line, "Before the fix: no booking for an e-mail address in the list. After it: saved and listed.");
  assert.equal(s.view.sub, "Retake Watch compared both runs of “Book a room”. Only step 2 changed.");
  assert.equal(s.view.start, 1, "it opens on the step that changed");
  const [one, two] = s.view.steps;
  assert.deepEqual([one.name, one.changed, two.name, two.changed], ["Open Rooms", false, "Save the booking", true]);
  const line = (x: unknown) => (x as { line: string }).line;
  assert.equal(line(one.before), "Passed. 9 rooms listed.");
  assert.equal(line(one.after), "Passed. 9 rooms listed.");
  assert.equal(line(two.before), "Failed. No booking for an e-mail address in the list.", "plain words, the address masked");
  assert.equal(line(two.after), "Passed. Saved and listed.", "a step that now passes says only that");
  const marks = (x: unknown) => (x as { marks: { x: number; width: number }[] }).marks;
  assert.equal(marks(two.before).length, 1, "each window its own box");
  assert.equal(marks(two.after).length, 1);
  assert.ok(marks(two.after)[0].width < 1);
  assert.deepEqual(marks(one.before), [], "an unchanged step is not marked");
  // The folder: the page and the pictures it shows. The pictures are the sessions' own bytes.
  const files = fs.readdirSync(s.dir, { recursive: true }).map(String).sort();
  assert.deepEqual(files, ["index.html", "v", "v/after-01.png", "v/after-02.png", "v/before-01.png", "v/before-02.png"]);
  assert.ok(fs.readFileSync(path.join(s.dir, "v", "before-02.png")).equals(fs.readFileSync(path.join(before.dir, "snapshots", "step-02.png"))), "masked as the run kept it");
  const html = fs.readFileSync(path.join(s.dir, "index.html"), "utf8");
  assert.ok(!html.includes("robin@example.com"), "an e-mail address is never on the page");
  assert.ok(!html.includes("Design review"), "the page's own text stays in the run: only the pictures are shown");
  assert.ok(!html.includes(root), "no path from this Mac");
  assert.match(html, /<meta name="robots" content="noindex,nofollow">/);
  assert.match(html, /Content-Security-Policy" content="default-src 'none'; img-src 'self' file: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'"/);
  assert.doesNotMatch(html.replace(/https:\/\/www\.useretake\.app/g, ""), /(src|href)="https?:/, "nothing loaded from anywhere; the one link out is Retake's");
  assert.ok(html.includes("Before the fix") && html.includes("After the fix"));
  assert.ok(!html.includes(NO_BEFORE));
  const report = fixShareReport(s);
  assert.match(report[0], /before the fix: .*, failed at step 2 · after: .*, every step passed/);
  assert.equal(report.at(-1), `  ${PUT_IT_ONLINE}`);
  assert.equal(report.filter((l) => l.includes("http")).length, 0, "no link: it is a folder");
});

test("the person's notes are on the page only when they ask", () => {
  const root = workspace();
  run(root, "book-1", "2026-12-20T10:00:00.000Z", ["pass", "fail"], { flags: [{ step: 2, note: "The list never shows it" }] });
  run(root, "book-2", "2026-12-21T10:00:00.000Z", ["pass", "pass"]);
  const off = fs.readFileSync(path.join(buildFixShare({ root, outRoot: out(root), journey: "book" }).dir, "index.html"), "utf8");
  assert.ok(!off.includes("The list never shows it"));
  const on = fs.readFileSync(path.join(buildFixShare({ root, outRoot: out(root), journey: "book", notes: true }).dir, "index.html"), "utf8");
  assert.ok(on.includes("The list never shows it"));
});

test("with no run from before the fix, the page says so and shows no before", () => {
  const root = workspace();
  run(root, "book-1", "2026-12-21T10:00:00.000Z", ["pass", "pass"]);
  const s = buildFixShare({ root, outRoot: out(root), journey: "book" });
  assert.equal(s.view.before, null);
  assert.equal(s.view.sub, NO_BEFORE);
  assert.equal(s.view.headline, "Every step of “Book a room” passes.");
  assert.match(fs.readFileSync(path.join(s.dir, "index.html"), "utf8"), /id="issue" type="button">Still an issue<\/button><button class="rt-btn go" id="ok"/, "a passing run: Looks right is the main one");
  assert.ok(s.view.steps.every((x) => x.before === null && !x.changed), "the after run is never shown as a before");
  const html = fs.readFileSync(path.join(s.dir, "index.html"), "utf8");
  assert.ok(html.includes(NO_BEFORE));
  assert.ok(!html.includes('<span class="fl">Before fix</span>'), "no window for a run that does not exist");
  assert.ok(html.includes('<span class="fl">Now</span>'));
  assert.deepEqual(fs.readdirSync(path.join(s.dir, "v")).sort(), ["after-01.png", "after-02.png"]);
  assert.equal(dataOf(html).okReply, "“Book a room”: looks right.", "the reply claims no fix it did not see");
  assert.match(fixShareReport(s)[0], /no run from before the fix was recorded/);
  // A passing earlier run is not a before: nothing failed or looked different.
  run(root, "book-2", "2026-12-22T10:00:00.000Z", ["pass", "pass"]);
  assert.equal(fixRuns(root, out(root), "book").before, null);
});

test("the before and the after can be named; they must be two runs of this journey, in order", () => {
  const root = workspace();
  run(root, "book-1", "2026-12-19T10:00:00.000Z", ["fail"]);
  run(root, "book-2", "2026-12-20T10:00:00.000Z", ["pass", "fail"]);
  run(root, "book-3", "2026-12-21T10:00:00.000Z", ["pass", "pass"]);
  assert.equal(fixRuns(root, out(root), "book").before?.session, "book-2");
  assert.equal(fixRuns(root, out(root), "book", { before: "book-1" }).before?.session, "book-1");
  assert.equal(fixRuns(root, out(root), "book", { after: "book-2" }).before?.session, "book-1");
  assert.throws(() => fixRuns(root, out(root), "book", { before: "book-3" }), /same run/);
  assert.throws(() => fixRuns(root, out(root), "book", { before: "book-3", after: "book-2" }), /has to come first/);
  assert.throws(() => fixRuns(root, out(root), "book", { before: "nope-1" }), /not a run of "book"/);
  assert.throws(() => fixRuns(root, out(root), "nothing"), /no journey called "nothing"/);
  // A before that stopped at step 1 never got to step 2: the page says so in that step's place.
  const s = buildFixShare({ root, outRoot: out(root), journey: "book", before: "book-1" });
  assert.deepEqual(s.view.steps[1].before, { absent: "Before the fix, the test stopped at step 1, so it never got here." });
  assert.equal(s.view.sub, "Retake Watch compared both runs of “Book a room”. Steps 1 and 2 changed.");
});

test("a fix that did not hold says so", () => {
  const root = workspace();
  run(root, "book-1", "2026-12-20T10:00:00.000Z", ["pass", "fail"]);
  run(root, "book-2", "2026-12-21T10:00:00.000Z", ["pass", "fail"]);
  const s = buildFixShare({ root, outRoot: out(root), journey: "book" });
  assert.equal(s.view.headline, "Saving the booking still fails.");
  assert.equal(s.view.line, "Before the fix: the new booking is not in the list. After it: the new booking is not in the list.");
  assert.equal(s.view.okReply, "“Book a room”: looks right.");
});

test("a verdict only when the runs saw the app: never “still fails” or Fixed when the app wasn't running", () => {
  const barOf = (html: string) => (/<span class="tally[^"]*">([^<]*)</.exec(html) || [])[1] ?? null;
  // A real failure, then a pass: Fixed. A real failure still there: Still failing.
  let root = workspace();
  run(root, "book-1", "2026-12-20T10:00:00.000Z", ["pass", "fail"]);
  run(root, "book-2", "2026-12-21T10:00:00.000Z", ["pass", "pass"]);
  let html = fs.readFileSync(path.join(buildFixShare({ root, outRoot: out(root), journey: "book" }).dir, "index.html"), "utf8");
  assert.equal(barOf(html), "Fixed · 2 of 2 passed");
  root = workspace();
  run(root, "book-1", "2026-12-20T10:00:00.000Z", ["pass", "fail"]);
  run(root, "book-2", "2026-12-21T10:00:00.000Z", ["pass", "fail"]);
  html = fs.readFileSync(path.join(buildFixShare({ root, outRoot: out(root), journey: "book" }).dir, "index.html"), "utf8");
  assert.equal(barOf(html), "Still failing · 1 of 2 passed");
  // A real failure, then the app not running: no verdict, the honest line.
  root = workspace();
  run(root, "book-1", "2026-12-20T10:00:00.000Z", ["pass", "fail"]);
  run(root, "book-2", "2026-12-21T10:00:00.000Z", ["fail"], { error: "page.goto: net::ERR_CONNECTION_REFUSED at http://shop.test/" });
  const s = buildFixShare({ root, outRoot: out(root), journey: "book" });
  html = fs.readFileSync(path.join(s.dir, "index.html"), "utf8");
  assert.equal(s.view.headline, "Book a room, before and after the fix.", "the headline names the test, never the outage");
  assert.equal(s.view.line, null, "no second line saying it again");
  assert.ok(!/still fails|Still fail|Fixed/i.test(s.view.headline + " " + barOf(html)), `no verdict: ${s.view.headline} | ${barOf(html)}`);
  assert.equal(barOf(html), "", "no count of steps that never ran: the after run says it, quietly, by its own window");
  assert.equal(s.view.fixedAt, -1);
  assert.equal(s.view.okReply, "“Book a room”: looks right.");
  // Named as the before, a run where the app was down gives no verdict either.
  root = workspace();
  run(root, "book-1", "2026-12-20T10:00:00.000Z", ["fail"], { error: "page.goto: net::ERR_CONNECTION_REFUSED at http://shop.test/" });
  run(root, "book-2", "2026-12-21T10:00:00.000Z", ["pass", "pass"]);
  const t = buildFixShare({ root, outRoot: out(root), journey: "book", before: "book-1", after: "book-2" });
  html = fs.readFileSync(path.join(t.dir, "index.html"), "utf8");
  assert.equal(t.view.headline, "Book a room: nothing to compare yet.");
  assert.equal(barOf(html), "The app wasn’t running before the fix · Passes", "what the after run saw, never Fixed");
  assert.equal(t.view.fixedAt, -1);
  assert.equal(t.view.okReply, "“Book a room”: looks right.", "the reply claims no fix");
});

test("every count on the page agrees with its own pictures: the bar counts the after window's passing steps", () => {
  const root = workspace();
  run(root, "book-1", "2026-12-20T10:00:00.000Z", ["pass", "fail"]);
  run(root, "book-2", "2026-12-21T10:00:00.000Z", ["pass", "pass"]);
  const s = buildFixShare({ root, outRoot: out(root), journey: "book" });
  const html = fs.readFileSync(path.join(s.dir, "index.html"), "utf8");
  const shown = s.view.steps.length, passing = s.view.steps.filter((st) => "result" in st.after && st.after.result === "pass").length;
  // One picture per step in the after window, and the bar's count is of those pictures.
  assert.equal(fs.readdirSync(path.join(s.dir, "v")).filter((f) => f.startsWith("after-")).length, shown);
  assert.match(html, new RegExp(`<span class="tally">Fixed · ${passing} of ${shown} passed</span>`));
});

const ask = (routes: ReturnType<typeof watchRoutes>) => async (p: string, method = "GET", payload: unknown = {}) => {
  let body = "", code = 0;
  const res = { headersSent: false, setHeader: () => {}, writeHead: (c: number) => { code = c; }, end: (b?: string) => { body = b ?? ""; } } as unknown as http.ServerResponse;
  const u = new URL(p, "http://x");
  await routes.handleApi({ method } as http.IncomingMessage, res, u, u.pathname, async () => JSON.stringify(payload));
  return { code, json: JSON.parse(body || "null") };
};

test("the window's Share offers Show the fix first when a test failed before and passes now; otherwise it stays as it is", async () => {
  const root = workspace();
  fs.writeFileSync(path.join(root, "watch", "shop", "browse.mjs"), "export default async () => {};\n");
  const routes = watchRoutes({ root, outRoot: () => out(root), token: "t", activity: () => {} });
  const fixes = async (what: string) => (await ask(routes)(`/api/watch/share/fixes?what=${what}`)).json.fixes;
  // Nothing failed before: no fix to show, whatever is asked about.
  run(root, "book-1", "2026-12-20T10:00:00.000Z", ["pass", "pass"]);
  assert.deepEqual(await fixes("shop"), []);
  assert.deepEqual(fixesIn(root, out(root), ["book", "browse", "nothing"]), [], "a journey that never ran, or is not there, is no fix");
  // Failed, then passed: the fix is offered, for the project, for all, and for the journey.
  run(root, "book-2", "2026-12-21T10:00:00.000Z", ["pass", "fail"]);
  assert.deepEqual(await fixes("shop"), [], "still failing is not a fix");
  run(root, "book-3", "2026-12-22T10:00:00.000Z", ["pass", "pass"]);
  for (const what of ["shop", "all", "book"]) assert.deepEqual(await fixes(what), [{ journey: "book", title: "Book a room" }], what);
  // (Making it starts the local share server, so it is tried for real in the sample, not here.)
  assert.equal((await ask(routes)("/api/watch/share/fix", "POST", { journey: "nothing" })).code, 400);
  assert.equal((await ask(routes)("/api/watch/share/reveal", "POST", { name: "../etc" })).code, 404, "only a share's own folder");
  // The window draws it as the first, main choice; every run is still a click away.
  const html = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "ui", "watch.html"), "utf8");
  assert.match(html, /if \(fixes\.length\) fixBox\(what, el, words, fixes\); else plainShare\(what, el, words\);/);
  assert.match(html, /'Show the fix'/);
  assert.match(html, /Share every run instead/);
});

test("a failing run with no before names its step in words, and Still an issue is the main reply", () => {
  const root = workspace();
  run(root, "book-1", "2026-12-21T10:00:00.000Z", ["pass", "fail"]);
  const s = buildFixShare({ root, outRoot: out(root), journey: "book" });
  assert.equal(s.view.headline, "In “Book a room”, saving the booking fails.");
  assert.equal(s.view.line, "In this run: the new booking is not in the list.", "the whole sentence under the headline");
  const html = fs.readFileSync(path.join(s.dir, "index.html"), "utf8");
  assert.match(html, /id="ok" type="button">Looks right<\/button><button class="rt-btn go" id="issue"/);
});

test("the headline is a sure sentence or the plain question: a step's name is turned into doing only for verbs it knows", () => {
  const cases: [string, string | null][] = [
    ["Save a design review", "Saving a design review"],
    ["Refresh the inbox", "Refreshing the inbox"],
    ["Open Rooms", "Opening Rooms"],
    ["Sign in as Maya", "Signing in as Maya"],
    ["Press Book Juniper", "Pressing Book Juniper"],
    ["Log in", "Logging in"],
    ["Stop the timer", "Stopping the timer"],
    ["Book a room", "Booking a room"],
    ["Order history", null],          // a noun here, not a verb
    ["Search results", null],
    ["Checkout", null],               // one word: nothing sure to say
    ["Maya's bookings", null],
    ["Assign to Maya.", "Assigning to Maya"],
  ];
  for (const [intent, want] of cases) assert.equal(doingOf(intent), want, intent);
  // Unknown words: the question, with the two runs' own words under it.
  const root = workspace();
  const before = run(root, "book-1", "2026-12-20T10:00:00.000Z", ["pass", "fail"]);
  run(root, "book-2", "2026-12-21T10:00:00.000Z", ["pass", "pass"]);
  for (const d of [before.dir, path.join(root, "outputs", "watch", "book-2")]) {
    const f = path.join(d, "steps.json");
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/"Save the booking"/g, '"Checkout"'));
    const g = path.join(d, "snapshots.json");
    fs.writeFileSync(g, fs.readFileSync(g, "utf8").replace(/"Save the booking"/g, '"Checkout"'));
  }
  const s = buildFixShare({ root, outRoot: out(root), journey: "book" });
  // No sentence in the step's name, and notes that are not a count and an amount: plainly, by the test's name.
  assert.equal(s.view.headline, "Book a room works again.");
  assert.equal(s.view.line, "Before the fix: the new booking is not in the list. After it: saved and listed.");
  assert.equal(s.view.okReply, "“Book a room”: looks right. Book a room works again.");
  // A fix that held never asks whether it held.
  for (const d of [before.dir, path.join(root, "outputs", "watch", "book-2")]) {
    const f = path.join(d, "steps.json");
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/"Saved and listed"/g, '""'));
  }
  const q = buildFixShare({ root, outRoot: out(root), journey: "book" });
  assert.equal(q.view.headline, "Book a room works again.");
});

test("How it works tells the two runs apart: the date once, the seconds when the minutes are the same", () => {
  const a = new Date(2026, 11, 28, 16, 42, 5).toISOString(), b = new Date(2026, 11, 28, 16, 42, 51).toISOString();
  assert.deepEqual(twoTimes(a, b), { before: "16:42:05", after: "16:42:51", sameDay: true, day: "28 December 2026" });
  const c = new Date(2026, 11, 28, 17, 2, 0).toISOString();
  assert.deepEqual(twoTimes(a, c), { before: "16:42", after: "17:02", sameDay: true, day: "28 December 2026" });
  const d = new Date(2026, 11, 29, 9, 0, 0).toISOString();
  assert.equal(twoTimes(a, d).before, "28 December 2026 at 16:42");
});

test("each window marks its own lines: what is new after, what is gone before, and where the before lacks the new row; no box touches a neighbouring line", () => {
  const it = (x: number, y: number, w = 0.2, h = 0.03) => ({ box: { x, y, width: w, height: h } });
  const snap = (text: string[], items: ReturnType<typeof it>[]): Snapshot => ({ n: 1, scenario: null, intent: "Save", result: "pass", url: "", text, shot: null, masks: [], width: 1000, height: 625, view: { width: 1000, height: 625 }, t: 0, tEnd: 0, items });
  const before = snap(["Your bookings", "4 coming up", "Hiring sync", "Wed 25 Nov", "1:1 with Sam", "Wed 25 Nov"],
    [it(0.03, 0.15), it(0.03, 0.2), it(0.18, 0.34), it(0.05, 0.37), it(0.18, 0.45), it(0.05, 0.48)]);
  const after = snap(["Your bookings", "5 coming up", "Hiring sync", "Wed 25 Nov", "Design review", "Wed 25 Nov", "1:1 with Sam", "Wed 25 Nov"],
    [it(0.03, 0.15), it(0.03, 0.2), it(0.18, 0.34), it(0.05, 0.37), it(0.18, 0.45), it(0.05, 0.48), it(0.18, 0.56), it(0.05, 0.59)]);
  const m = changeMarks(before, after, { n: 1, scenario: null, intent: "Save", kinds: ["text"], before: null, after: null, t: null, tEnd: null });
  // After: the count, and the new row with its own date (the date nearest it, not another row's).
  assert.equal(m.after.length, 2);
  const row = m.after[1];
  assert.ok(row.y < 0.45 && row.y + row.height > 0.51 && row.y + row.height < 0.56, "round the new row, clear of the next one");
  assert.ok(row.y > 0.37 + 0.03, "clear of the row above");
  // Before: the count, and a line where the new row is missing.
  assert.equal(m.before.filter((x) => !x.gap).length, 1);
  const gap = m.before.find((x) => x.gap)!;
  assert.ok(gap && gap.y > 0.40 && gap.y + gap.height < 0.45 && gap.height > 0.01, "a ghost of the row in the slot between the two rows it would sit between");
  assert.ok(gap.main && m.after[1].main, "the new row and its missing slot are what the step is about; the count is secondary");
  assert.ok(!m.after[0].main);
  // The moment of difference: the row kept bright, and the zoom on what can only be that row (its title), not every row's date.
  assert.deepEqual(m.spot.after!.bright, m.after[1]);
  assert.ok(m.spot.after!.zoom.width < m.after[1].width && m.spot.after!.zoom.y >= 0.45 - 0.001, "the zoom is on the new row's own lines");
  assert.deepEqual(m.spot.before!.bright, gap);
  assert.match(fs.readFileSync(path.join(import.meta.dirname, "..", "src", "watch", "fix-share.ts"), "utf8"), /t\.textContent = 'Missing here'/, "the line says what it is");
  // Padded, never into the line above: the count's box stops short of the heading.
  const count = m.after[0];
  assert.ok(count.y > 0.15 + 0.03 && count.y < 0.2, "padded outwards, but not as far as the heading");
});

test("a press is shown where it happened, on the picture of the screen it happened on, or not at all", () => {
  const step = (n: number, url: string, acts?: unknown[]): StepRecord => ({ n, scenario: null, intent: "x", expect: "", result: "pass", note: "", startedAt: "", endedAt: "", t: 0, tEnd: 0, url, screenshot: null, ...(acts ? { acts } : {}) } as StepRecord);
  const snap = (n: number, inView: boolean): Snapshot => ({ n, scenario: null, intent: "x", result: "pass", url: "", text: ["a", "b"], shot: "s.png", masks: [], width: 10, height: 10, t: 0, tEnd: 0, items: [{ box: { x: 0, y: 0, width: 1, height: 0.1 } }, { box: inView ? { x: 0, y: 0.5, width: 1, height: 0.1 } : null }] });
  const press = (x: number, y: number, url = "http://a/one", extra = {}) => ({ kind: "click", x, y, url, t: 1, ...extra });
  const one = step(1, "http://a/one");
  // The whole page was on the picture: shown where it was pressed.
  assert.deepEqual(actsOn(step(2, "http://a/two", [press(0.3, 0.4)]), [one, step(2, "")], [snap(1, true)]).length, 0, "the step must be in its own list");
  const two = step(2, "http://a/two", [press(0.3, 0.4), { kind: "choose", x: 0.6, y: 0.2, url: "http://a/one#x", t: 2 }]);
  assert.deepEqual(actsOn(two, [one, two], [snap(1, true)]), [{ x: 0.3, y: 0.4, click: true }, { x: 0.6, y: 0.2, click: false }]);
  // On another page than the picture's, or with nothing recorded, or no picture before it: none.
  const elsewhere = step(2, "", [press(0.3, 0.4, "http://a/other")]);
  assert.deepEqual(actsOn(elsewhere, [one, elsewhere], [snap(1, true)]), []);
  assert.deepEqual(actsOn(step(1, "", [press(0.3, 0.4)]), [step(1, "", [press(0.3, 0.4)])], []), []);
  // A page that ran past the screen: the browser may have scrolled to press it, so without the scroll it is left out…
  assert.deepEqual(actsOn(two, [one, two], [snap(1, false)]), []);
  // …and with the scroll at the press and at the picture, it is moved by the difference, or left out when that is off the picture.
  const scrolled = { ...one, scroll: { x: 0, y: 0 } } as StepRecord;
  const later = step(2, "", [press(0.5, 0.3, "http://a/one", { scroll: { x: 0, y: 0.4 } }), press(0.5, 0.8, "http://a/one", { scroll: { x: 0, y: 0.4 } })]);
  assert.deepEqual(actsOn(later, [scrolled, later], [snap(1, false)]), [{ x: 0.5, y: 0.7, click: true }]);
});

test("Sessions show one project at a time: only the chosen project's sessions", async () => {
  const root = workspace();
  fs.mkdirSync(path.join(root, "watch", "cafe"), { recursive: true });
  fs.writeFileSync(path.join(root, "watch", "cafe", "orders.mjs"), "export const title = 'See the orders';\nexport default async () => {};\n");
  run(root, "book-1", "2026-12-20T10:00:00.000Z", ["pass", "pass"]);
  // A session of the other project's test.
  const dir = path.join(out(root), "watch", "orders-1");
  fs.mkdirSync(dir, { recursive: true });
  writeSteps(dir, []);
  writeMeta(dir, { id: "orders-1", title: "See the orders", startedAt: "2026-12-21T10:00:00.000Z", endedAt: "2026-12-21T10:00:05.000Z", video: null, journey: "orders.mjs" });
  writeRun(root, { journey: "orders", title: "See the orders", at: "2026-12-21T10:00:00.000Z", session: "orders-1", dir, status: "unchanged", scheduled: false, error: null, steps: 0, changes: [] });
  const routes = watchRoutes({ root, outRoot: () => out(root), token: "t", activity: () => {} });
  const ids = async (q: string) => ((await ask(routes)("/api/watch/sessions" + q)).json as { id: string }[]).map((x) => x.id).sort();
  assert.deepEqual(await ids("?project=shop"), ["book-1"], "the shop's sessions only");
  assert.deepEqual(await ids("?project=cafe"), ["orders-1"]);
  assert.deepEqual(await ids(""), ["book-1", "orders-1"], "with no project named, every session, as before");
});

test("an outage is no before: Share offers no fix when the app was only down, and the page finds no before in it", async () => {
  const root = workspace();
  const routes = watchRoutes({ root, outRoot: () => out(root), token: "t", activity: () => {} });
  const fixes = async () => (await ask(routes)("/api/watch/share/fixes?what=shop")).json.fixes;
  run(root, "book-1", "2026-12-20T10:00:00.000Z", ["pass", "pass"]);
  // The app was down: the run stopped at its first step, the page never opened.
  run(root, "book-2", "2026-12-21T10:00:00.000Z", ["fail"], { error: "page.goto: net::ERR_CONNECTION_REFUSED at http://shop.test/" });
  run(root, "book-3", "2026-12-22T10:00:00.000Z", ["pass", "pass"]);
  assert.ok(outageRun(path.join(out(root), "watch", "book-2")));
  assert.deepEqual(await fixes(), [], "the app coming back is not a fix");
  assert.equal(fixRuns(root, out(root), "book").before, null, "and the page finds no before");
  // A real step failure, then a pass: that is a fix, even with an outage in between.
  run(root, "book-4", "2026-12-23T10:00:00.000Z", ["pass", "fail"]);
  run(root, "book-5", "2026-12-24T10:00:00.000Z", ["fail"], { error: "page.goto: net::ERR_NAME_NOT_RESOLVED at http://shop.test/" });
  run(root, "book-6", "2026-12-25T10:00:00.000Z", ["pass", "pass"]);
  assert.ok(!outageRun(path.join(out(root), "watch", "book-4")));
  assert.deepEqual(await fixes(), [{ journey: "book", title: "Book a room" }]);
  assert.equal(fixRuns(root, out(root), "book").before?.session, "book-4", "the before is the real failure, not the outage after it");
});

test("with no before, a failing step is marked where it differs from the run accepted as normal", () => {
  const root = workspace();
  const good = run(root, "book-1", "2026-12-20T10:00:00.000Z", ["pass", "pass"]);
  acceptRun(root, "book", good.dir, good.session);
  run(root, "book-2", "2026-12-21T10:00:00.000Z", ["pass", "fail"]);
  const s = buildFixShare({ root, outRoot: out(root), journey: "book" });
  assert.equal(s.view.before, null, "a passing earlier run is no before");
  const side = s.view.steps[1].after as { marks: { gap?: boolean }[]; spot: unknown };
  assert.ok(side.marks.some((m) => m.gap), "the slot where the normal's line is missing, as a ghost");
  assert.ok(side.spot, "and it is brought forward like the moment of difference");
  assert.ok(s.view.againstNormal);
  assert.match(fs.readFileSync(path.join(s.dir, "index.html"), "utf8"), /where it differs from the run accepted as normal/);
  // Without a normal for that step, nothing is marked (the red frame says where it stopped).
  const bare = workspace();
  run(bare, "book-1", "2026-12-21T10:00:00.000Z", ["pass", "fail"]);
  const t = buildFixShare({ root: bare, outRoot: out(bare), journey: "book" });
  assert.deepEqual((t.view.steps[1].after as { marks: unknown[] }).marks, []);
});

test("no cursor is drawn over a picture that already has Watch's own pointer in it", () => {
  const prev: StepRecord = { n: 1, scenario: null, intent: "x", expect: "", result: "pass", note: "", startedAt: "", endedAt: "", t: 0, tEnd: 0, url: "http://a/one", screenshot: null };
  const next = { ...prev, n: 2, url: "http://a/two", acts: [{ kind: "click", x: 0.5, y: 0.5, url: "http://a/one", t: 1 }] } as StepRecord;
  const snap = (masks: { x: number; y: number; width: number; height: number }[]): Snapshot => ({ n: 1, scenario: null, intent: "x", result: "pass", url: "", text: ["a"], shot: "s.png", masks, width: 2000, height: 1250, view: { width: 1000, height: 625 }, t: 0, tEnd: 0, items: [{ box: { x: 0, y: 0, width: 1, height: 0.1 } }] });
  // Watch keeps its pointer out of the comparison as a mask: the arrow's box with 6px of room, here at 2× pixels.
  assert.ok(pointerIn(snap([{ x: 100, y: 100, width: 80, height: 88 }])));
  assert.deepEqual(actsOn(next, [prev, next], [snap([{ x: 100, y: 100, width: 80, height: 88 }])]), []);
  // With the picture to hand, a pointer's box that the picture shows empty is no pointer (Watch now takes its stills without it).
  const root = workspace();
  const r = run(root, "book-1", "2026-12-20T10:00:00.000Z", ["pass", "pass"]);
  const plain: Snapshot = { ...snap([{ x: 4, y: 4, width: 40, height: 44 }]), width: 64, height: 40, view: { width: 64, height: 40 }, shot: "snapshots/step-01.png" };
  assert.ok(pointerIn(plain), "by its size alone");
  assert.ok(!pointerIn(plain, r.dir), "but the picture there is the page's own");
  assert.equal(actsOn(next, [prev, next], [plain], r.dir).length, 1);
  // A real mask (a password field) is not a pointer.
  assert.ok(!pointerIn(snap([{ x: 100, y: 100, width: 600, height: 90 }])));
  assert.equal(actsOn(next, [prev, next], [snap([{ x: 100, y: 100, width: 600, height: 90 }])]).length, 1);
});

/** A static server for the folder, as any host would be: files, nothing else. */
const serve = (dir: string) => new Promise<http.Server>((ok) => {
  const srv = http.createServer((req, res) => {
    const p = path.join(dir, decodeURIComponent(new URL(req.url!, "http://x").pathname).replace(/\/$/, "/index.html"));
    if (!p.startsWith(dir) || !fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": p.endsWith(".html") ? "text/html" : "image/png" });
    res.end(fs.readFileSync(p));
  });
  srv.listen(0, "127.0.0.1", () => ok(srv));
});

test("the page works from disk and over http: pictures load, nothing outside is asked for, Back and Forward step, the reply names the journey and the step; Play is slow enough to follow, shows the presses and brings the difference forward", { timeout: 90_000 }, async () => {
  const root = workspace();
  run(root, "book-1", "2026-12-20T10:00:00.000Z", ["pass", "fail"]);
  run(root, "book-2", "2026-12-21T10:00:00.000Z", ["pass", "pass"]);
  const s = buildFixShare({ root, outRoot: out(root), journey: "book" });
  const srv = await serve(s.dir);
  const browser = await chromium.launch();
  try {
    for (const url of [`file://${s.dir}/index.html`, `http://127.0.0.1:${(srv.address() as { port: number }).port}/`]) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page: Page = await ctx.newPage();
      const asked: string[] = [], errors: string[] = [];
      page.on("request", (r) => asked.push(r.url()));
      page.on("pageerror", (e) => errors.push(String(e)));
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      await page.goto(url);
      await page.waitForFunction(() => (document.getElementById("afterPic") as HTMLImageElement).naturalWidth > 0);
      assert.equal(await page.textContent("h1"), "Saving the booking works now.");
      const name = () => page.$eval(".stop[aria-current=step]", (e) => e.getAttribute("title"));
      assert.equal(await name(), "Save the booking", "it opens on the step that changed");
      assert.deepEqual(await page.$$eval(".stop", (els) => els.map((e) => e.textContent)), ["Open Rooms", "Save the booking"], "the steps by name");
      assert.equal(await page.textContent("#beforeStatus .long"), "The new booking is not in the list");
      assert.equal(await page.textContent("#beforeStatus .short"), "Failed", "short enough for a phone's top bar");
      assert.equal(await page.getAttribute("#beforeShell", "data-result"), "fail");
      assert.equal(await page.getAttribute("#beforeStatus", "title"), "Failed. The new booking is not in the list.");
      assert.equal(await page.textContent("#afterStatus .long"), "Saved and listed");
      assert.equal(await page.textContent("#afterStatus .short"), "Saved and listed", "short words stay as they are");
      assert.equal(await page.getAttribute("#afterShell", "data-result"), "pass");
      assert.ok(await page.$eval("#beforePic", (i) => (i as HTMLImageElement).naturalWidth > 0), "the before picture loads under the page's own rules");
      assert.equal((await page.textContent("#play"))?.trim(), "Play", "opening on the last step earns no Replay");
      // ← and → step through; the address keeps the step without adding to Back.
      const depth = await page.evaluate("history.length");
      await page.keyboard.press("ArrowLeft");
      assert.equal(await name(), "Open Rooms");
      assert.equal(await page.textContent("#afterStatus .long"), "9 rooms listed");
      assert.equal(await page.getAttribute("#afterShell", "data-result"), "", "an unchanged step is not marked");
      assert.match(page.url(), /#step-1$/);
      await page.keyboard.press("ArrowRight");
      assert.equal(await name(), "Save the booking");
      assert.equal(await page.evaluate("history.length"), depth, "Back leaves the page in one press");
      await page.click(".stop >> nth=0");
      assert.equal(await name(), "Open Rooms");
      await page.keyboard.press("ArrowRight");
      // Still an issue: a note box with the journey and the step written in, and a reply that is copied, never sent.
      await page.click("#issue");
      assert.equal(await page.inputValue("#note"), "“Book a room” · Step 2 · Save the booking\nI still see an issue here.");
      assert.equal(await page.textContent("#replyState"), "Paste in your chat or email.");
      await page.fill("#note", "“Book a room” · Step 2 · Save the booking\nI still see an issue here. It is gone after a reload.");
      // No clipboard here: the reply, selected, to copy by hand.
      await page.evaluate(`Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new Error("no")) } })`);
      await page.click("#copy");
      assert.equal(await page.textContent("#replyState"), "Copy the selected text by hand.");
      assert.equal(await page.textContent("#copy"), "Select reply");
      assert.equal(await page.evaluate("document.activeElement.value.slice(document.activeElement.selectionStart, document.activeElement.selectionEnd)"), "“Book a room” · Step 2 · Save the booking\nI still see an issue here. It is gone after a reload.");
      await page.click("#noteModal [data-dismiss]");
      assert.equal(await page.evaluate("document.getElementById('noteModal').open"), false);
      // Looks right: the outcome written in; copied, not sent.
      await page.click("#ok");
      await page.evaluate(`Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t) => { window.copied = t; return Promise.resolve(); } } })`);
      await page.click("#copy");
      assert.equal(await page.evaluate("window.copied"), "“Book a room” · Step 2 · Save the booking\nLooks right. Saving the booking works now.");
      assert.equal(await page.textContent("#replyState"), "Copied, not sent.");
      await page.keyboard.press("Escape");
      // How it works is in the menu, and ends with Retake.
      await page.click("#more");
      await page.click("#method");
      assert.match((await page.textContent("#about .dialogbody"))!, /compared every step of the two runs[\s\S]*Only step 2 changed\.[\s\S]*Retake is open source\. useretake\.app\s*$/);
      await page.keyboard.press("Escape");
      // Play goes through both runs from the start; Pause while it plays; only a run to its end earns Replay.
      // Slow enough to follow, measured: a step holds about 3.8 s; the step where the runs differ, 6 s.
      // One line under both windows says what the step shows, and the clock counts the whole of Play.
      assert.match((await page.textContent("#caption"))!, /^Save the booking: before the fix, the new booking is not in the list; after it, saved and listed\.$/);
      assert.match((await page.textContent("#clock"))!, /^\d:\d\d \/ \d:\d\d$/);
      const cam = await page.$eval("#afterZoom", (e) => (e as HTMLElement).style.transform);
      await page.click("#play");
      const t0 = Date.now();
      assert.equal(await name(), "Open Rooms");
      assert.equal((await page.textContent("#play"))?.trim(), "Pause");
      assert.equal(await page.getAttribute("#afterShell", "class"), "rt-win frame", "no dimming or zoom on another step");
      await page.waitForFunction(() => document.querySelector(".stop[aria-current=step]")!.getAttribute("title") === "Save the booking", null, { timeout: 6000 });
      const first = Date.now() - t0;
      assert.ok(first > 3400 && first < 4600, `the first step held ${first} ms`);
      // Split Click: one amber cursor comes in, splits into one per window, and both press what the step pressed.
      await page.waitForSelector("#splitCursor.on", { timeout: 2000 });
      await page.waitForSelector("#afterCursor.on", { timeout: 2500 });
      await page.waitForSelector("#beforeCursor.on", { timeout: 2000 });
      await page.waitForSelector("#afterCursor.click", { timeout: 2500 });
      const inside = await page.evaluate(() => { const c = document.getElementById("afterCursor")!.getBoundingClientRect(), w = document.getElementById("afterShell")!.getBoundingClientRect(); return c.left >= w.left && c.left <= w.right && c.top >= w.top && c.top <= w.bottom; });
      assert.ok(inside, "the after window's cursor presses inside the after window");
      await page.waitForSelector("#afterMarks .acted", { timeout: 2000 });
      // Then the difference comes forward and holds; the camera, chosen once, never moved.
      await page.waitForSelector("#afterShell.spotlit", { timeout: 3000 });
      const t1 = Date.now();
      assert.equal(await page.$eval("#afterZoom", (e) => (e as HTMLElement).style.transform), cam, "a fixed camera: no zooming in and out");
      assert.ok(await page.$eval("#afterSpot", (e) => e.classList.contains("on")));
      await page.waitForFunction(() => document.getElementById("play")!.textContent!.trim() === "Replay", null, { timeout: 9000 });
      const held = Date.now() - t1;
      assert.ok(held > 5000 && held < 7000, `the difference held ${held} ms`);
      assert.ok(await page.$eval("#afterShell", (e) => e.classList.contains("spotlit")), "and stays when it is the last");
      // Every request was the page or its own pictures.
      const base = url.replace(/index\.html$/, "");
      assert.deepEqual(asked.filter((u) => !u.startsWith(base)), [], `nothing outside the folder (${url})`);
      assert.deepEqual(errors, []);
      // On a laptop every step is named on the rail.
      assert.equal(await page.evaluate("document.body.classList.contains('compact2')"), false);
      // A phone: one column, no sideways scroll, the short status in the top bar.
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(await page.$eval("#beforeStatus .long", (e) => getComputedStyle(e).display), "none");
      assert.equal(await page.$eval(".pair", (e) => getComputedStyle(e).gridTemplateColumns.split(" ").length), 1);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390));
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
});

test("a cart whose steps are counts: the headline, the line under it and the bar all speak of the same step, as plain sentences, from the notes alone", () => {
  assert.deepEqual(amountNote("3 plants: $114.00"), { label: "3 plants", value: "$114.00" });
  assert.deepEqual(amountNote("3 plants: $38.00, not $114.00"), { label: "3 plants", value: "$38.00" });
  assert.equal(amountNote("Saved and listed"), null);
  assert.equal(amountCaption("3 plants: $38.00, not $114.00", "3 plants: $114.00"), "Before the fix, 3 plants came to $38.00; after it, $114.00.");
  const root = workspace();
  const notes = (r: string[]) => r;
  void notes;
  run(root, "book-1", "2026-12-20T10:00:00.000Z", ["pass", "fail"]);
  run(root, "book-2", "2026-12-21T10:00:00.000Z", ["pass", "pass"]);
  // The steps are counts, and their notes say the subtotal, as a cart test writes them.
  for (const [d, failed] of [[path.join(root, "outputs", "watch", "book-1"), true], [path.join(root, "outputs", "watch", "book-2"), false]] as const) {
    for (const f of ["steps.json", "snapshots.json"]) {
      const file = path.join(d, f);
      const x = JSON.parse(fs.readFileSync(file, "utf8")) as { intent: string; note?: string }[];
      x[0].intent = "1 item"; x[1].intent = "2 items";
      if (f === "steps.json") { x[0].note = "1 item: $34.00"; x[1].note = failed ? "2 items: $34.00, not $68.00" : "2 items: $68.00"; }
      fs.writeFileSync(file, JSON.stringify(x));
    }
  }
  const s = buildFixShare({ root, outRoot: out(root), journey: "book" });
  assert.equal(s.view.headline, "Book a room is right again: 2 items come to $68.00.");
  assert.equal(s.view.line, "Before the fix, 2 items came to $34.00 instead of $68.00.");
  assert.equal(s.view.steps[s.view.start].name, "2 items", "the page opens on the step the headline is about");
  assert.equal(s.view.steps[s.view.start].caption, "Before the fix, 2 items came to $34.00; after it, $68.00.");
  assert.doesNotMatch(`${s.view.headline} ${s.view.line} ${s.view.steps[s.view.start].caption}`, /:[^:]*:/, "no doubled colons");
  // What Copy the line puts into an e-mail.
  assert.equal(`${s.view.headline} The before and after are attached.`, "Book a room is right again: 2 items come to $68.00. The before and after are attached.");
});

test("the line under the headline says what was wrong in the test's own words, never a count or a status chip the page showed", () => {
  const root = workspace();
  const before = run(root, "book-1", "2026-12-20T10:00:00.000Z", ["pass", "fail"]);
  run(root, "book-2", "2026-12-21T10:00:00.000Z", ["pass", "pass"]);
  // The page before the fix showed a count chip the page after it did not: it is never what was wrong.
  const f = path.join(before.dir, "snapshots.json");
  const x = JSON.parse(fs.readFileSync(f, "utf8")) as Snapshot[];
  x[1].text = ["Your bookings", "4 coming up · Maya Okafor", "Save the booking"];
  x[1].items = [{ box: { x: 0.1, y: 0.1, width: 0.3, height: 0.05 }, tag: "h2" }, { box: { x: 0.1, y: 0.16, width: 0.3, height: 0.04 }, tag: "span" }, { box: { x: 0.1, y: 0.3, width: 0.3, height: 0.05 }, tag: "p" }];
  fs.writeFileSync(f, JSON.stringify(x));
  const s = buildFixShare({ root, outRoot: out(root), journey: "book" });
  assert.equal(s.view.line, "Before the fix: the new booking is not in the list. After it: saved and listed.");
  assert.doesNotMatch(s.view.line ?? "", /coming up|Maya/);
});

test("a fix followed by two runs that look different: the before is the run that failed, not the one that looks the same as now", () => {
  // Found in the 0.24 check: fail, fix (looks different from the normal), run again (still different) — the page
  // said there was no run from before the fix, and Share offered no fix at all.
  const root = workspace();
  run(root, "book-1", "2026-12-20T10:00:00.000Z", ["pass", "fail"]);
  run(root, "book-2", "2026-12-21T10:00:00.000Z", ["pass", "pass"], { status: "changed" });
  run(root, "book-3", "2026-12-22T10:00:00.000Z", ["pass", "pass"], { status: "changed" });
  const runs = fixRuns(root, out(root), "book");
  assert.equal(runs.before?.session, "book-2");
  assert.equal(runs.failedBefore?.session, "book-1");
  const s = buildFixShare({ root, outRoot: out(root), journey: "book" });
  assert.equal(s.view.before?.session, "book-1");
  assert.notEqual(s.view.sub, NO_BEFORE);
  assert.deepEqual(fixesIn(root, out(root), ["book"]).map((f) => f.journey), ["book"]);
});
