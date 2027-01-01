/* Watch the run, and the one sentence: the order the run plays in, what the
   project screen says happened, "That's expected" for all of it at once, the
   one close-up Show me gives (or none), and the run page playing journey
   after journey to its end. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { chromium, type Route } from "playwright";
import { baselineDir, readLast, writeRun, type Baseline, type RunRecord } from "../src/watch/journey-store.js";
import { encodePng, type Snapshot, type StepChange } from "../src/watch/compare.js";
import { chapterOf, checkedLine, checkOrder, declaredChapters, nextWhen, readsFirst, runOrder, type RunRow } from "../src/watch/run.js";
import { runBatch } from "../src/watch/auto.js";
import { readProgress } from "../src/watch/deploys.js";
import { rewording, stop, tellStory, type StoryRow } from "../src/watch/story.js";
import { watchRoutes } from "../src/ui/watch-routes.js";
import { ffmpegBin } from "../src/media-bin.js";

const UI = path.join(import.meta.dirname, "..", "src", "ui");
const read = (f: string) => fs.readFileSync(path.join(UI, f), "utf8");
const workspace = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "retake-run-")); fs.mkdirSync(path.join(d, "watch"), { recursive: true }); return d; };

// ---------- the order ----------

test("the run plays the project's chapters in order, each phone variant right after its laptop journey, the rest by when they ran", () => {
  const rows: RunRow[] = [
    { name: "zeta", title: "Zeta", status: "unchanged", at: "2026-01-01T00:00:01Z" },
    { name: "website", title: "Website", status: "unchanged", at: "2026-01-01T00:00:09Z" },
    { name: "sign-in", title: "Sign in", status: "changed", at: "2026-01-01T00:00:05Z" },
    { name: "sign-in-phone", title: "Sign in, on a phone", status: "unchanged", at: "2026-01-01T00:00:02Z" },
    { name: "request", title: "Request a grant", status: "failed", at: "2026-01-01T00:00:03Z" },
    { name: "request-small", title: "Request a grant, on a phone", status: "unchanged", at: "2026-01-01T00:00:04Z" },
  ];
  const chapters = [{ name: "Public site", journeys: ["website"] }, { name: "Signing in", journeys: ["sign-in-phone", "sign-in"] }, { name: "Clients", journeys: ["request"] }];
  assert.deepEqual(runOrder(rows, chapters), ["website", "sign-in", "sign-in-phone", "request", "request-small", "zeta"]);
  // No chapters: the order they ran, phones still after their laptop journey.
  assert.deepEqual(runOrder(rows, null), ["zeta", "request", "request-small", "sign-in", "sign-in-phone", "website"]);
});

test("a project's chapters come from watch/<project>/project.json; file names may keep .mjs; nothing usable is no chapters", () => {
  const root = workspace();
  fs.mkdirSync(path.join(root, "watch", "acme"));
  const write = (v: unknown) => fs.writeFileSync(path.join(root, "watch", "acme", "project.json"), JSON.stringify(v));
  write({ name: "Acme", chapters: [{ name: "Public site", journeys: ["website.mjs"] }, { name: "", journeys: ["x"] }, { name: "Empty", journeys: [] }, "nonsense"] });
  assert.deepEqual(declaredChapters(root, "acme"), [{ name: "Public site", journeys: ["website"] }]);
  write({ name: "Acme" });
  assert.equal(declaredChapters(root, "acme"), null);
  fs.writeFileSync(path.join(root, "watch", "acme", "project.json"), "{ not json");
  assert.equal(declaredChapters(root, "acme"), null);
  assert.equal(declaredChapters(root, null), null);
});

test("each journey sits under its chapter; a phone variant under its laptop journey's; the rest under “Other journeys”; no chapters, no headings", () => {
  const rows: RunRow[] = [{ name: "website", title: "Website", status: "unchanged" }, { name: "sign-in", title: "Sign in", status: "unchanged" },
    { name: "sign-in-phone", title: "Sign in, on a phone", status: "unchanged" }, { name: "zeta", title: "Zeta", status: "unchanged" }];
  const c = chapterOf(rows, [{ name: "Public site", journeys: ["website"] }, { name: "Signing in", journeys: ["sign-in"] }]);
  assert.deepEqual([...c.entries()], [["website", "Public site"], ["sign-in", "Signing in"], ["sign-in-phone", "Signing in"], ["zeta", "Other journeys"]]);
  assert.deepEqual([...chapterOf(rows, null).values()], [null, null, null, null]);
});

test("the status line: when it was checked and when it is checked next, in plain time words", () => {
  const now = new Date(2026, 10, 30, 14, 40);          // Monday 30 Nov, 14:40
  const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m).toISOString();
  assert.equal(checkedLine(at(30, 14, 32), { every: "daily", at: "03:00" }, now), "Checked today at 14:32 · next check tonight at 03:00");
  assert.equal(checkedLine(at(29, 21, 21), { every: "daily", at: "21:00" }, now), "Checked yesterday at 21:21 · next check tonight at 21:00");
  assert.equal(checkedLine(at(27, 3), { every: "daily", at: "09:00" }, now), "Checked on 27 Nov at 03:00 · next check tomorrow at 09:00");
  assert.equal(checkedLine(null, null, now), "Not checked yet · no regular check set up");
  // Weekdays only: from Friday evening, the next is Monday.
  const friday = new Date(2026, 11, 4, 20, 0);
  assert.equal(nextWhen(new Date(2026, 11, 7, 3, 0), friday), "on Monday at 03:00");
  assert.equal(checkedLine(null, { every: "weekdays", at: "03:00" }, friday), "Not checked yet · next check on Monday at 03:00");
});

test("while a run of several journeys goes, how far it has got is kept; when it ends, it is gone", async () => {
  const root = workspace();
  for (const n of ["one", "two", "three"]) fs.writeFileSync(path.join(root, "watch", `${n}.mjs`), "export default async () => {};\n");
  const seen: (string | null)[] = [];
  await runBatch({ root, out: path.join(root, "outputs"), trigger: "hand", journeys: ["one", "two", "three"].map((n) => ({ name: n, file: path.join(root, "watch", `${n}.mjs`) })),
    runner: async (j) => { const p = readProgress(root); seen.push(p ? `${p.done + 1} of ${p.total}: ${p.current}` : null); return { journey: j.name, title: j.name, at: new Date().toISOString(), session: "", dir: "", status: "unchanged", scheduled: false, error: null, steps: 1, changes: [] }; } });
  assert.deepEqual(seen, ["1 of 3: one", "2 of 3: two", "3 of 3: three"]);
  assert.equal(readProgress(root), null);
});

test("a run checks a project's tests in the order its screen shows them: the chapters, each phone variant after its laptop test, reads before writes", async () => {
  const root = workspace();
  const proj = path.join(root, "watch", "larkspur");
  fs.mkdirSync(proj, { recursive: true });
  const w = (n: string, data = false) => fs.writeFileSync(path.join(proj, `${n}.mjs`), `export const title = ${JSON.stringify(n)};\n${data ? "export const changesData = true;\n" : ""}export default async () => {};\n`);
  for (const n of ["book-a-room", "book-a-room-phone", "find-a-room", "find-a-room-phone", "sign-in", "sign-in-phone", "your-bookings"]) w(n);
  w("cancel", true);
  fs.writeFileSync(path.join(proj, "project.json"), JSON.stringify({ name: "Larkspur", chapters: [
    { name: "Signing in", journeys: ["sign-in", "sign-in-phone"] }, { name: "Rooms", journeys: ["find-a-room", "find-a-room-phone", "book-a-room", "book-a-room-phone"] },
    { name: "Bookings", journeys: ["cancel", "your-bookings"] },
  ] }));
  // In file-name order, as a folder lists them.
  const files = fs.readdirSync(proj).filter((f) => f.endsWith(".mjs")).sort().map((f) => ({ name: f.replace(/\.mjs$/, ""), file: path.join(proj, f) }));
  const ran: string[] = [];
  await runBatch({ root, out: path.join(root, "outputs"), trigger: "hand", journeys: files, asked: true,
    runner: async (j) => { ran.push(j.name); return { journey: j.name, title: j.name, at: new Date().toISOString(), session: "", dir: "", status: "unchanged", scheduled: false, error: null, steps: 1, changes: [] }; } });
  // The data test comes before a read in the chapters, so it waits until the reads are done.
  const want = ["sign-in", "sign-in-phone", "find-a-room", "find-a-room-phone", "book-a-room", "book-a-room-phone", "your-bookings", "cancel"];
  assert.deepEqual(ran, want.filter((n) => ran.includes(n)));
  assert.ok(ran.length >= 7, ran.join(", "));
  assert.deepEqual(checkOrder(root, files, { title: (j) => j.name, writes: (j) => j.name === "cancel" }).map((j) => j.name), want);
  // With no data test out of place, it is exactly the chapters.
  assert.deepEqual(readsFirst(["a", "b", "c"], (n) => n === "c"), ["a", "b", "c"]);
});

// ---------- the sentence ----------

const snap = (n: number, text: string[], over: Partial<Snapshot> = {}): Snapshot =>
  ({ n, scenario: null, intent: `Step ${n}`, result: "pass", url: "", text, shot: null, masks: [], width: 0, height: 0, t: 0, tEnd: null, ...over });
const change = (n: number, added: string[], removed: string[] = [], box: StepChange["picture"] extends infer P ? P extends { box: infer B } ? B : never : never = null): StepChange =>
  ({ n, scenario: null, intent: `Step ${n}`, kinds: ["text"], text: { added, removed }, ...(box ? { picture: { changedBlocks: 40, box } } : {}), before: null, after: null, t: null, tEnd: null });

/** A journey that ran, with its session's snapshots and its normal. */
function journeyRow(root: string, name: string, status: RunRecord["status"], o: { changes?: StepChange[]; after?: Snapshot[]; before?: Snapshot[]; title?: string } = {}): StoryRow {
  const dir = path.join(root, "outputs", "watch", `${name}-run`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "snapshots.json"), JSON.stringify(o.after ?? [snap(1, ["Home"])]));
  const last: RunRecord = { journey: name, title: o.title ?? name, at: new Date().toISOString(), session: `${name}-run`, dir, status, scheduled: false, error: status === "failed" ? "Step 1 failed" : null, steps: 1, changes: o.changes ?? [] };
  const baseline: Baseline = { acceptedAt: new Date().toISOString(), from: "x", steps: o.before ?? [snap(1, ["Home"])] };
  return { name, title: o.title ?? name, status, last, baseline };
}
const story = (root: string, rows: StoryRow[]) => tellStory(rows, { root, sessionDir: (r) => r.last?.dir ?? null });
const menuItem = (box: { x: number; y: number; width: number; height: number } | null) => ({ box, menu: 0, left: true, nav: true });
const pageItem = (box: { x: number; y: number; width: number; height: number } | null) => ({ box });

test("the same difference in many steps and journeys is said once; lines in a nav are the left menu", () => {
  const root = workspace();
  const after = (n: number) => snap(n, ["Overview", "Dependency graph", "Sign-in & security", "Welcome"], {
    items: [menuItem({ x: 0.01, y: 0.1, width: 0.1, height: 0.02 }), menuItem({ x: 0.01, y: 0.13, width: 0.1, height: 0.02 }), menuItem({ x: 0.01, y: 0.16, width: 0.1, height: 0.02 }), pageItem({ x: 0.3, y: 0.1, width: 0.3, height: 0.05 })],
  });
  const added = ["Dependency graph", "Sign-in & security"];
  const rows = [
    journeyRow(root, "a", "changed", { changes: [change(1, added), change(2, added)], after: [after(1), after(2)] }),
    journeyRow(root, "b", "changed", { changes: [change(1, added)], after: [after(1)] }),
    journeyRow(root, "c", "unchanged"),
  ];
  const s = story(root, rows);
  assert.equal(s.sentence, "All 3 passed. 2 look different.", "the project counts; the list says what");
  assert.equal(s.what, "the left menu has 2 new items (Dependency graph, Sign-in & security)");
  assert.deepEqual(s.different, ["a", "b"]);
});

test("a run from before Retake kept where lines are: lines most journeys share, seen in a strip at the left, are the left menu; the rest is said as other changes", () => {
  const root = workspace();
  const strip = { x: 0.01, y: 0.1, width: 0.15, height: 0.5 };
  const menu = ["Overview", "Dependency graph", "Products"];
  const rows = [
    journeyRow(root, "a", "changed", { changes: [change(1, ["Dependency graph", "Products"], [], strip)], after: [snap(1, menu)] }),
    journeyRow(root, "b", "changed", { changes: [change(1, ["Dependency graph", "Products"], [], strip)], after: [snap(1, menu)] }),
    journeyRow(root, "c", "changed", { changes: [change(1, ["Your request was sent"])], after: [snap(1, ["Your request was sent"])] }),
  ];
  const s = story(root, rows);
  assert.equal(s.sentence, "All 3 passed. 3 look different.");
  assert.equal(s.what, "the left menu has 2 new items (Dependency graph, Products), and 1 test also shows other changes");
  assert.equal(s.closeup, null, "nothing kept where the lines are: no picture, the sentence alone");
  // One journey's page says its own lines, placed the way the project's screen places them.
  const only = (name: string) => tellStory(rows, { root, sessionDir: (r) => r.last?.dir ?? null, only: name }).what;
  assert.equal(only("a"), "the left menu has 2 new items (Dependency graph, Products)");
  assert.equal(only("c"), "on the page, “Your request was sent” is new");
  // Each journey's line in the list, in a few words.
  assert.deepEqual(s.each, { a: "2 new items in the left menu", b: "2 new items in the left menu", c: "“Your request was sent” is new" });
});

test("what else the sentence says: a line that now reads differently, what broke, nothing changed, nothing ran", () => {
  const root = workspace();
  const one = story(root, [journeyRow(root, "book", "changed", { changes: [change(1, ["£40 an hour"], ["Included in your plan"])] }), journeyRow(root, "home", "unchanged")]);
  assert.equal(one.sentence, "All 2 passed. 1 looks different.");
  assert.equal(one.what, "on the page, “Included in your plan” now reads “£40 an hour”");
  const broke = story(root, [journeyRow(root, "x", "failed", { title: "Sign-in & security" }), journeyRow(root, "y", "failed", { title: "Request licences" }), journeyRow(root, "z", "unchanged")]);
  assert.equal(broke.sentence, "2 broke: Sign-in & security, Request licences.");
  assert.deepEqual(broke.broke, ["x", "y"]);
  assert.equal(story(root, [journeyRow(root, "p", "unchanged"), journeyRow(root, "q", "unchanged")]).sentence, "All 2 passed. Nothing changed.");
  assert.equal(story(root, [{ name: "n", title: "N", status: null, last: null, baseline: null }]).sentence, "Nothing has run yet.");
});

test("a long line that now reads differently is said by the words that changed; a sentence never ends in two full stops", () => {
  assert.deepEqual(rewording("Leaning towards seats: small teams want to know the bill up front. Still open is what the smallest plan costs.",
    "Decided on seats: small teams want to know the bill up front. Still open is what the smallest plan costs."), ["Leaning towards seats…", "Decided on seats…"]);
  assert.deepEqual(rewording("Your next invoice is due on 3 December for the Team plan with eight seats", "Your next invoice is due on 3 January for the Team plan with eight seats"), ["…3 December for…", "…3 January for…"]);
  assert.deepEqual(rewording("Included in your plan", "£40 an hour"), ["Included in your plan", "£40 an hour"], "a short line is said whole");
  const root = workspace();
  const s0 = [journeyRow(root, "t", "changed", { changes: [change(1, ["Saved."], ["Not saved yet."])] }), journeyRow(root, "u", "unchanged")];
  assert.equal(tellStory(s0, { root, sessionDir: (r) => r.last?.dir ?? null, only: "t" }).sentence, "All 2 passed. One thing looks different: on the page, “Not saved yet.” now reads “Saved.”");
  assert.equal(stop("the left menu has 2 new items (A, B)"), "the left menu has 2 new items (A, B).");
});

// ---------- Show me ----------

const png = (file: string, width: number, height: number) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, encodePng({ width, height, data: new Uint8Array(width * height * 4).fill(255) }));
};

test("Show me crops the normal and this run the same way, about 80 px around the changed line, and boxes only that line", () => {
  const root = workspace();
  const view = { width: 1000, height: 500 };
  const price = { x: 0.4, y: 0.5, width: 0.1, height: 0.04 };
  const lines = ["Seats 8", "Price"];
  const items = (b: typeof price) => [pageItem({ x: 0.4, y: 0.4, width: 0.1, height: 0.04 }), pageItem({ x: 0.3, y: 0.5, width: 0.05, height: 0.04 }), pageItem(b)];
  const row = journeyRow(root, "book", "changed", {
    changes: [change(1, ["£40 an hour"], ["Included in your plan"])],
    after: [snap(1, [...lines, "£40 an hour"], { shot: "snapshots/step-01.png", items: items(price), view })],
    before: [snap(1, [...lines, "Included in your plan"], { shot: "snapshots/step-01.png", items: items({ ...price, width: 0.16 }), view })],
  });
  png(path.join(row.last!.dir, "snapshots", "step-01.png"), 1000, 500);
  png(path.join(baselineDir(root, "book"), "snapshots", "step-01.png"), 1000, 500);
  const c = story(root, [row]).closeup;
  assert.ok(c, "a changed line in view gets a close-up");
  assert.deepEqual(c.after.boxes, [price], "one box, around the changed line only, never the whole frame");
  assert.deepEqual(c.before.boxes, [{ ...price, width: 0.16 }]);
  assert.deepEqual(c.before.crop, c.after.crop, "the same crop on both sides");
  const k = c.after.crop;
  assert.ok(Math.abs(k.x - (0.4 - 80 / 1000)) < 1e-9 && Math.abs(k.y - (0.5 - 80 / 500)) < 1e-9, `the crop starts 80 px before the line: ${JSON.stringify(k)}`);
  assert.ok(Math.abs(k.x + k.width - (0.56 + 80 / 1000)) < 1e-9, "and ends 80 px after the wider of the two");
  assert.equal(c.after.src, "/watch-files/book-run/snapshots/step-01.png");
  assert.equal(c.before.src, "/watch-journey/book/snapshots/step-01.png");
});

test("Show me gives no picture when a changed line is not in a picture Retake kept", () => {
  const root = workspace();
  const row = journeyRow(root, "long", "changed", {
    changes: [change(1, ["Footer note"])],
    after: [snap(1, ["Top", "Footer note"], { shot: "snapshots/step-01.png", items: [pageItem({ x: 0, y: 0, width: 1, height: 0.1 }), pageItem(null)], view: { width: 1000, height: 500 } })],
    before: [snap(1, ["Top"], { shot: "snapshots/step-01.png", items: [pageItem({ x: 0, y: 0, width: 1, height: 0.1 })] })],
  });
  png(path.join(row.last!.dir, "snapshots", "step-01.png"), 1000, 500);
  png(path.join(baselineDir(root, "long"), "snapshots", "step-01.png"), 1000, 500);
  const s = story(root, [row]);
  assert.equal(s.closeup, null);
  assert.equal(s.sentence, "It passed. It looks different.");
  assert.equal(s.what, "on the page, “Footer note” is new");
});

// ---------- That's expected ----------

const ask = (routes: ReturnType<typeof watchRoutes>) => async (p: string, method = "GET", payload: unknown = {}) => {
  let body = "", code = 0;
  const res = { headersSent: false, writeHead: (c: number) => { code = c; }, end: (b?: string) => { body = b ?? ""; } } as unknown as http.ServerResponse;
  const u = new URL(p, "http://x");
  await routes.handleApi({ method } as http.IncomingMessage, res, u, u.pathname, async () => JSON.stringify(payload));
  return { code, json: JSON.parse(body || "null") };
};

test("That's expected makes every difference in the project its normal at once; what broke is left as it is", async () => {
  const root = workspace();
  for (const n of ["one", "two", "fine", "broke"]) { fs.mkdirSync(path.join(root, "watch", "shop"), { recursive: true }); fs.writeFileSync(path.join(root, "watch", "shop", `${n}.mjs`), "export default async () => {};\n"); }
  const status = { one: "changed", two: "changed", fine: "unchanged", broke: "failed" } as const;
  for (const [n, st] of Object.entries(status)) {
    const r = journeyRow(root, n, st, { changes: st === "changed" ? [change(1, ["New"])] : [], after: [snap(1, ["Home", "New"])] });
    writeRun(root, r.last!);
  }
  const routes = watchRoutes({ root, outRoot: () => path.join(root, "outputs"), token: "t", activity: () => {} });
  const J = (await ask(routes)("/api/watch/journeys")).json;
  assert.equal(J.story.sentence, "1 broke: broke. Also, 2 look different.");
  const res = await ask(routes)("/api/watch/expected", "POST", { project: "shop" });
  assert.equal(res.code, 200);
  assert.deepEqual(res.json.accepted.sort(), ["one", "two"]);
  assert.equal(readLast(root, "one")!.status, "unchanged");
  assert.equal(readLast(root, "two")!.status, "unchanged");
  assert.equal(readLast(root, "broke")!.status, "failed");
  const after = (await ask(routes)("/api/watch/journeys")).json;
  assert.equal(after.story.sentence, "1 broke: broke.");
});

test("the project screen's list: chapters from project.json, why a journey failed, the status line, and how far a run going now has got", async () => {
  const root = workspace();
  fs.mkdirSync(path.join(root, "watch", "shop"), { recursive: true });
  for (const n of ["home", "pay", "pay-phone"]) fs.writeFileSync(path.join(root, "watch", "shop", `${n}.mjs`), "export default async () => {};\n");
  fs.writeFileSync(path.join(root, "watch", "shop", "project.json"), JSON.stringify({ name: "Shop", chapters: [{ name: "Browsing", journeys: ["home"] }, { name: "Paying", journeys: ["pay"] }] }));
  writeRun(root, journeyRow(root, "home", "unchanged").last!);
  writeRun(root, journeyRow(root, "pay", "changed", { changes: [change(1, ["£40 an hour"], ["Included in your plan"])] }).last!);
  const broke = journeyRow(root, "pay-phone", "failed");
  fs.writeFileSync(path.join(broke.last!.dir, "steps.json"), JSON.stringify([{ n: 1, intent: "Open the basket", result: "fail", note: "No basket", t: 0, tEnd: 10 }]));
  writeRun(root, broke.last!);
  fs.mkdirSync(path.join(root, ".retake"), { recursive: true });
  fs.writeFileSync(path.join(root, ".retake", "watch-schedule.json"), JSON.stringify({ every: "daily", at: "03:00" }));
  const routes = watchRoutes({ root, outRoot: () => path.join(root, "outputs"), token: "t", activity: () => {} });
  const J = (await ask(routes)("/api/watch/journeys")).json;
  assert.deepEqual(J.run.map((x: { name: string; chapter: string }) => [x.name, x.chapter]), [["home", "Browsing"], ["pay", "Paying"], ["pay-phone", "Paying"]]);
  assert.match(J.run[2].reason, /Open the basket/);
  assert.equal(J.story.each.pay, "“Included in your plan” now reads “£40 an hour”");
  assert.match(J.status, /^Checked today at \d\d:\d\d · next check (tonight|today|tomorrow) at 03:00$/);
  assert.equal(J.checking, null);
  fs.writeFileSync(path.join(root, ".retake", "watch-progress.json"), JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString(), total: 3, done: 1, current: "pay", names: ["home", "pay", "pay-phone"] }));
  const now = (await ask(routes)("/api/watch/journeys")).json;
  assert.deepEqual(now.checking, { n: 2, total: 3, title: now.run[1].short, current: now.run[1].name, order: now.run.map((x: { short: string }) => x.short), names: now.run.map((x: { name: string }) => x.name), startedAt: now.checking.startedAt });
  assert.equal(now.status, `Checking now: 2 of 3, ${now.run[1].short}`);
});

test("how long a test took is one measurement, its recording's length: the card, the row and the run's Took read the same number", async () => {
  const root = workspace();
  fs.mkdirSync(path.join(root, "watch", "shop"), { recursive: true });
  fs.writeFileSync(path.join(root, "watch", "shop", "home.mjs"), "export default async () => {};\n");
  const home = journeyRow(root, "home", "unchanged");
  // A 3 s recording with two steps: watching it holds at each step's end, so it takes longer to watch than it took.
  const r = spawnSync(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=duration=3:size=160x90:rate=25", "-c:v", "libvpx", "-b:v", "100k", path.join(home.last!.dir, "v.webm")]);
  assert.equal(r.status, 0, String(r.stderr));
  fs.writeFileSync(path.join(home.last!.dir, "session.json"), JSON.stringify({ id: "home-run", title: "home", startedAt: new Date().toISOString(), video: "v.webm" }));
  fs.writeFileSync(path.join(home.last!.dir, "steps.json"), JSON.stringify([{ n: 1, intent: "Open", result: "pass", t: 0, tEnd: 1000 }, { n: 2, intent: "Look", result: "pass", t: 1200, tEnd: 2800 }]));
  writeRun(root, home.last!);
  const routes = watchRoutes({ root, outRoot: () => path.join(root, "outputs"), token: "t", activity: () => {} });
  const J = (await ask(routes)("/api/watch/journeys")).json;
  assert.equal(J.run[0].seconds, 3, "the recording's own length");
  assert.equal("length" in J.run[0], false, "no second number for the same run");
  assert.equal(J.seconds, 6, "watching it: the recording and a hold at each step's end");
  // The window reads only that one number wherever it says how long a test took.
  const html = read("watch.html");
  assert.doesNotMatch(html, /x\.length \|\| x\.seconds/);
});

// ---------- the run, in a browser ----------

const browser = await chromium.launch({ headless: true });
test.after(() => browser.close());

async function runWindow(titles: string[], seconds = 1, steps: unknown[] = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "retake-run-video-"));
  const video = path.join(dir, "v.webm");
  const r = spawnSync(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", `testsrc=duration=${seconds}:size=160x90:rate=25`, "-c:v", "libvpx", "-b:v", "100k", video]);
  assert.equal(r.status, 0, String(r.stderr));
  const run = titles.map((t, i) => ({ name: `j${i}`, title: t, short: t, status: "unchanged", session: `s${i}`, seconds: 1 }));
  const files: Record<string, [string, string]> = { "/brand.css": ["text/css", read("brand.css")], "/brand.js": ["text/javascript", read("brand.js")], "/motion.js": ["text/javascript", read("motion.js")] };
  const page = await browser.newPage();
  await page.route("http://r.test/**", (route: Route) => {
    const u = new URL(route.request().url());
    if (files[u.pathname]) return route.fulfill({ contentType: files[u.pathname][0], body: files[u.pathname][1] });
    if (u.pathname.endsWith(".webm")) return route.fulfill({ contentType: "video/webm", body: fs.readFileSync(video) });
    if (u.pathname.startsWith("/watch")) return route.fulfill({ contentType: "text/html", body: read("watch.html").replace("</head>", `<script>window.__retakeToken="t"</script></head>`) });
    if (u.pathname === "/api/watch/journeys") return route.fulfill({ contentType: "application/json", body: JSON.stringify({ project: "p", projects: [], journeys: [], run }) });
    if (/^\/api\/watch\/s\d$/.test(u.pathname)) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ video: "v.webm", steps }) });
    return route.fulfill({ contentType: "application/json", body: "{}" });
  });
  return page;
}
/** The test playing now: the name heading its steps. */
const progress = (page: Awaited<ReturnType<typeof runWindow>>) => page.textContent("#steps .nm");

test("Watch the run plays one test after another: at the end Next names the next one and counts down 2 s; it ends with “That’s the run.”", { timeout: 60_000 }, async () => {
  const page = await runWindow(["Website", "Sign in"]);
  await page.goto("http://r.test/watch/run");
  await page.waitForSelector("#vid");
  assert.equal(await progress(page), "Website");
  // One card under the video: what plays next, and the way to all of them.
  assert.equal(await page.textContent(".upcard .uk"), "Up next · 2 of 2");
  assert.equal(await page.textContent(".upcard .ut"), "Sign in");
  assert.equal(await page.getAttribute(".upcard .ua", "href"), "/watch/tests");
  // Nothing is drawn over the app's own picture: the card under the video is Next, and at the end it says
  // the next test is coming (the pill in the video is for full screen only, where the card is out of sight).
  assert.equal(await page.isVisible("#stage .vnext"), false);
  await page.waitForSelector("#upnext.soon", { timeout: 10_000 });
  assert.equal(await page.textContent(".upcard .uk"), "Playing next · 2 of 2");
  assert.equal(await page.textContent(".upcard .ut"), "Sign in");
  assert.equal(await page.getAttribute(".pl-pp", "aria-label"), "Pause", "while it is about to go on, the button stops it");
  await page.waitForFunction(`document.querySelector("#steps .nm").textContent === "Sign in"`, null, { timeout: 5_000 });
  assert.equal(new URL(page.url()).hash, "#2");
  assert.equal(await page.textContent(".upcard .uk"), "The last test", "never a count that reads as a ranking; true while it plays and after");
  // One way back, at the top as on every Watch page: the last card is not a second one (2 Jan review).
  assert.equal(await page.locator('#runbody a[href="/watch"]').count(), 0, "no second link back under the video");
  assert.equal(await page.isVisible("#rback"), true);
  assert.equal(await page.textContent(".upcard .ut"), "The run ends after this one");
  await page.waitForSelector(".theend", { timeout: 10_000 });
  assert.equal((await page.textContent(".theend h1"))!.trim(), "That’s the run.");
  assert.equal(await page.getAttribute("#rback", "href"), "/watch", "a way home: the link at the top, as on every Watch page");
  assert.equal(await page.isVisible("#rback"), true);
  assert.equal(await page.locator('#runbody a[href="/watch"]').count(), 0, "and only the one");
  assert.equal(new URL(page.url()).hash, "#end");
  assert.deepEqual(JSON.parse(await page.evaluate(`localStorage.getItem("retake-watched")`) as string), ["s0", "s1"], "each test seen to its end is marked watched");
  await page.close();
});

test("Pause stops the run going on by itself; Play lets it go on to the next", { timeout: 60_000 }, async () => {
  const page = await runWindow(["Website", "Sign in", "Request"], 2);
  await page.goto("http://r.test/watch/run");
  await page.waitForSelector("#vid");
  await page.waitForFunction(`!document.getElementById("vid").paused`);
  await page.click("#vid");
  // Paused: the large play button sits on the video, and the strip's icon says Play.
  await page.waitForSelector(".pl-big:not([hidden])", { timeout: 5_000 });
  assert.equal(await page.getAttribute(".pl-pp", "aria-label"), "Play");
  await page.waitForTimeout(4000);
  assert.equal(await progress(page), "Website", "paused: it stays");
  assert.equal(await page.locator(".vnext.soon").count(), 0, "no countdown");
  await page.click(".pl-big");
  await page.waitForFunction(`document.querySelector("#steps .nm").textContent === "Sign in"`, null, { timeout: 15_000 });
  await page.close();
});

test("the project screen answers at a glance: did it pass, what was checked, what is happening and when next, what to do next", { timeout: 60_000 }, async () => {
  const d = new Date(); d.setHours(3, 0, 0, 0);
  const at = (m: number) => new Date(d.getTime() + m * 60_000).toISOString();
  const pic = { src: "/watch-files/s1/snapshots/step-01.png", width: 1280, height: 800, boxes: [{ x: 0.1, y: 0.2, width: 0.3, height: 0.05 }], mark: "changed" };
  const run = [
    { name: "home", title: "Home", short: "Home", status: "unchanged", session: "s0", seconds: 22, chapter: "Browsing", reason: null, at: at(0), steps: 2, failAt: null, pic: null },
    { name: "pay", title: "Pay", short: "Pay", status: "changed", session: "s1", seconds: 75, chapter: "Paying", reason: null, at: at(1), steps: 4, failAt: null, pic },
    { name: "pay-phone", title: "Pay, on a phone", short: "Pay, on a phone", status: "failed", session: "s2", seconds: 30, chapter: "Paying", reason: "“Open the basket” failed: no basket.", at: at(2), steps: 3, failAt: 1, pic: null },
  ];
  const J = { project: "p", projects: [], journeys: run.map((x) => ({ name: x.name })), run, status: "Checked today at 03:00 · next check tonight at 03:00", checking: null,
    story: { sentence: "1 broke: Pay, on a phone. Also, 1 looks different.", what: "", broke: ["pay-phone"], different: ["pay"], closeup: null, each: { pay: "“Included” now reads “£40”" } } };
  const files: Record<string, [string, string]> = { "/brand.css": ["text/css", read("brand.css")], "/brand.js": ["text/javascript", read("brand.js")], "/motion.js": ["text/javascript", read("motion.js")] };
  const ctx = await browser.newContext();
  await ctx.addInitScript(`localStorage.setItem("retake-watched", JSON.stringify(["s0"]))`);
  const page = await ctx.newPage();
  await page.route("http://h.test/**", (route: Route) => {
    const u = new URL(route.request().url());
    if (files[u.pathname]) return route.fulfill({ contentType: files[u.pathname][0], body: files[u.pathname][1] });
    if (u.pathname.startsWith("/watch-files/")) return route.fulfill({ contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64") });
    if (u.pathname.startsWith("/watch")) return route.fulfill({ contentType: "text/html", body: read("watch.html").replace("</head>", `<script>window.__retakeToken="t"</script></head>`) });
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(u.pathname === "/api/watch/journeys" ? J : u.pathname === "/api/watch/activity" ? { requests: [], sessions: [] } : u.pathname === "/api/logins/pending" ? [] : {}) });
  });
  await page.goto("http://h.test/watch");
  await page.waitForSelector(".tcard");
  const text = (sel: string) => page.$$eval(sel, (els) => els.map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim()));
  // Did it pass: the instrument. Whose results, how many need you, the readings, when it was checked and is next.
  assert.equal(await page.textContent(".ins-whose"), "Latest results", "one heading, at rest and during a run");
  // Something broke: the problem and its one move lead the panel, loudest; the numbers sit quietly under them.
  assert.equal(await page.locator(".ins-big").count(), 0, "no big number above the problem");
  assert.equal(await page.$eval(".ins.has-problem", (e) => e.children[1].matches(".card")), true, "the problem comes first, under the heading");
  assert.ok(await page.$eval(".ins .card .ct", (e) => parseFloat(getComputedStyle(e).fontSize)) > await page.$eval(".ins-reads dd", (e) => parseFloat(getComputedStyle(e).fontSize)), "the problem is set larger than the numbers");
  assert.deepEqual(await text(".ins-reads:not(.one) > div"), ["Passed1", "Broke1", "Look different1"]);
  assert.deepEqual(await text(".ins-reads.one > div"), ["Checkedtoday at 03:00"], "when it was checked; the nightly check, if one is set up, is never announced");
  // What to do next: the problems, the first with the one ink button, the other with its own moves.
  assert.deepEqual(await text(".card .ct"), ["✕Pay, on a phone"]);
  assert.equal(await page.getAttribute(".card", "title"), "Broke · Paying · step 1 of 3", "where it broke, on a hover, not as a label line");
  assert.deepEqual(await text(".ins-row .ins-name"), ["△Pay"]);
  assert.deepEqual(await text(".card .cw"), ["No basket."]);
  assert.deepEqual(await page.$$eval(".go", (els) => els.map((e) => (e.textContent ?? "").trim())), ["Tell your agent"], "the one accent");
  assert.equal(await page.getAttribute(".card a.rt-quiet", "href"), "/watch/run#3", "Watch it plays the one that broke");
  // What was checked: the run's span and count, chapters, and a card per test: its picture, title, mark, time, how it went.
  assert.deepEqual(await text(".grp .gh"), ["Each test, as it ran"], "the run named only as the run; when it was checked is said once, on the plate");
  assert.match((await text(".rt-plate-band"))[0], /today at 03:00$/i, "when, on the plate");
  assert.deepEqual(await text(".grp .day"), ["Browsing", "Paying"]);
  const seen = (sel: string) => page.$$eval(sel, (els) => els.map((e) => ((e as HTMLElement).innerText ?? "").replace(/\s+/g, "").trim()));
  assert.deepEqual(await seen(".tcard"), ["Home✓PASSED·WATCHED22s2steps", "Pay△LOOKSDIFFERENT1min15s4steps", "Pay,onaphone✕BROKEATSTEP130s3steps"], "each card: its name, then how it went printed on the film's edge in capitals, how long it took, its steps");
  assert.equal((await text(".rt-plate-foot"))[0], "Took 2 min 7 s", "the run's Took is its cards' times added up: 22 s + 1 min 15 s + 30 s");
  assert.equal(await page.getAttribute(".tcard >> nth=1", "href"), "/watch/run#2", "a card plays that test");
  assert.equal(await page.getAttribute(".tcard >> nth=1", "title"), "Changed: “Included” now reads “£40”", "the whole line on hover");
  // A picture on every card: a real frame with Retake's box, or a soft tile where there is none.
  assert.equal(await page.locator(".tcard .pv img").count(), 1);
  assert.equal(await page.locator(".tcard .pv .bx").count(), 1);
  assert.equal(await page.locator(".tcard .pv.ico").count(), 2);
  // On a phone the cards stand one above the other, each with its time and how it went.
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.$eval(".cards", (e) => getComputedStyle(e).gridTemplateColumns.split(" ").length), 1);
  assert.deepEqual(await page.$$eval(".tcard .s", (els) => els.map((e) => (e as HTMLElement).innerText.trim())), ["PASSED · WATCHED", "LOOKS DIFFERENT", "BROKE AT STEP 1"], "the card says how many steps once, in its specs");
  await ctx.close();
});

test("an e-mail address in a changed line is never shown: not in the window, not on the page you send", async () => {
  const { maskEmails } = await import("../src/watch/compare.js");
  const { buildWatchShare } = await import("../src/watch/share.js");
  const { writeMeta } = await import("../src/watch/session.js");
  assert.equal(maskEmails("Declined. Write to robin.hale+test@mail.example.co.uk yourself."), "Declined. Write to an e-mail address yourself.");
  assert.equal(maskEmails("Nothing to hide here"), "Nothing to hide here");
  const root = workspace();
  fs.mkdirSync(path.join(root, "watch", "shop"), { recursive: true });
  fs.writeFileSync(path.join(root, "watch", "shop", "decline.mjs"), "export default async () => {};\n");
  // A normal kept before the e-mail was masked: the address is in the line that went.
  const old = "Declined. The e-mail could not be sent, so write to robin@example.com yourself.";
  const r = journeyRow(root, "decline", "changed", {
    changes: [change(1, ["Declined. The person was told."], [old])],
    after: [snap(1, ["Declined. The person was told."])], before: [snap(1, [old])],
  });
  writeMeta(r.last!.dir, { id: r.last!.session, title: "Decline", startedAt: new Date().toISOString(), endedAt: new Date().toISOString(), video: null });
  // What a step did and saw can hold an address too: the person's name stays, the address goes.
  fs.writeFileSync(path.join(r.last!.dir, "steps.json"), JSON.stringify([{ n: 1, intent: "Type robin@example.com and press Next", expect: "A link to robin@example.com", result: "pass", note: "“Robin Hale robin@example.com Hale Hydrographic”", t: 0, tEnd: 10 }]));
  fs.mkdirSync(baselineDir(root, "decline"), { recursive: true });
  fs.writeFileSync(path.join(baselineDir(root, "decline"), "snapshots.json"), JSON.stringify(r.baseline));
  writeRun(root, r.last!);
  const routes = watchRoutes({ root, outRoot: () => path.join(root, "outputs"), token: "t", activity: () => {} });
  const session = (await ask(routes)(`/api/watch/${r.last!.session}`)).json;
  assert.deepEqual([session.steps[0].intent, session.steps[0].expect, session.steps[0].note], ["Type an e-mail address and press Next", "A link to an e-mail address", "“Robin Hale an e-mail address Hale Hydrographic”"]);
  const shown = JSON.stringify([session, (await ask(routes)("/api/watch/journeys")).json, (await ask(routes)("/api/watch/journeys/decline")).json]);
  assert.ok(!shown.includes("robin@example.com"), "the window never shows it");
  assert.ok(shown.includes("an e-mail address"));
  const s = buildWatchShare({ root, outRoot: path.join(root, "outputs"), what: "shop" });
  const html = fs.readFileSync(path.join(s.dir, "index.html"), "utf8");
  assert.ok(!html.includes("robin@example.com"), "the page you send never shows it");
  assert.ok(html.includes("write to an e-mail address yourself"));
  assert.ok(html.includes("Robin Hale an e-mail address Hale Hydrographic"), "the step's note keeps the name, not the address");
});

test("the run shows every step with its time and how it went; a step jumps the video there; Next skips to the next journey now", { timeout: 60_000 }, async () => {
  const steps = [
    { n: 1, intent: "Open the portal", result: "pass", note: "", t: 0, tEnd: 900 },
    { n: 2, intent: "Type the e-mail", result: "pass", note: "", t: 1000, tEnd: 1900 },
    { n: 3, intent: "Press Next", result: "fail", note: "No code screen", t: 2000, tEnd: 2900 },
  ];
  const page = await runWindow(["Website", "Sign in"], 4, steps);
  // The stand-in video is served whole, without ranges, so the browser cannot really seek in it:
  // record the jump a step asks for instead.
  await page.addInitScript(`(() => { const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime");
    window.__seeks = []; Object.defineProperty(HTMLMediaElement.prototype, "currentTime", { get() { return d.get.call(this); }, set(v) { window.__seeks.push(v); d.set.call(this, v); } }); })()`);
  await page.goto("http://r.test/watch/run");
  await page.waitForSelector("#rsteps .row.step");
  await page.waitForFunction(`!document.getElementById("vid").paused`);
  await page.keyboard.press("Space");
  await page.waitForSelector(".pl-big:not([hidden])", { timeout: 5_000 });
  const rows = await page.$$eval("#rsteps .row.step", (els) => els.map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim()));
  assert.deepEqual(rows, ["✓Open the portal0:00 ▸", "✓Type the e-mail0:01 ▸", "✕Press NextNo code screen0:02 ▸"]);
  assert.equal(await page.textContent("#steps .rt-stamp"), "Passed", "the verdict, stamped over the name");
  assert.equal(await page.textContent("#steps .res"), "", "and not said again under it");
  // The controls sit under the video, not on it.
  assert.equal(await page.evaluate(`document.querySelector("#stage .pl-ctrl")`), null);
  assert.ok(await page.evaluate(`document.querySelector(".pl-ctrl").getBoundingClientRect().top >= document.getElementById("stage").getBoundingClientRect().bottom`));
  // Each step is a mark on the timeline: its number and name on hover, and a click jumps there.
  await page.waitForSelector(".pl-mark");
  assert.deepEqual(await page.$$eval(".pl-mark", (els) => els.map((e) => (e as HTMLElement).dataset.tip)), ["1 · Open the portal", "2 · Type the e-mail", "3 · Press Next"]);
  await page.hover(".pl-mark >> nth=1");
  assert.equal(await page.textContent(".pl-tip"), "2 · Type the e-mail");
  await page.click(".pl-mark >> nth=1");
  assert.equal((await page.evaluate("window.__seeks") as number[]).at(-1), 1, "a mark jumps the video to its step");
  assert.equal(await page.getAttribute("#rsteps .row.step.playing", "data-n"), "1", "the step playing now is the one marked");
  await page.click("#rsteps [data-n='3']");
  assert.equal((await page.evaluate("window.__seeks") as number[]).at(-1), 2, "a step jumps the video there");
  // Full screen: the icon at the line's end; Next keeps it, the step's name shows, F leaves.
  await page.click(".pl-fs");
  await page.waitForFunction(`document.fullscreenElement && document.fullscreenElement.id === "runbody"`);
  // The label follows the fullscreenchange event, a moment after the element is set.
  await page.waitForFunction(`document.querySelector(".pl-fs").getAttribute("aria-label") === "Leave full screen"`, null, { timeout: 5_000 });
  assert.match((await page.textContent(".pl-now"))!, /^\d · /);
  await page.click("#nextv");
  await page.waitForFunction(`document.querySelector("#steps .nm").textContent === "Sign in"`, null, { timeout: 5_000 });
  await page.waitForSelector(".pl-fs");
  assert.equal(await page.evaluate(`document.fullscreenElement && document.fullscreenElement.id`), "runbody", "the next test plays in full screen too");
  await page.keyboard.press("f");
  await page.waitForFunction(`!document.fullscreenElement`);
  // Out of full screen for good (the change has landed) before asking for it again.
  await page.waitForFunction(`document.querySelector(".pl-fs").getAttribute("aria-label") === "Full screen"`, null, { timeout: 5_000 });
  await page.dblclick("#vid");
  await page.waitForFunction(`!!document.fullscreenElement`);
  await page.close();
});

test("the page you send plays on the video too: the steps on its timeline, a click on one jumps there, Space plays and pauses, no separate button", { timeout: 60_000 }, async () => {
  const { watchSharePage } = await import("../src/watch/share.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "retake-share-player-"));
  const r = spawnSync(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=duration=4:size=160x90:rate=25", "-c:v", "libvpx", "-b:v", "100k", path.join(dir, "v.webm")]);
  assert.equal(r.status, 0, String(r.stderr));
  const steps = [{ n: 1, scenario: null, intent: "Open the shop", expect: "", result: "pass" as const, note: "", t: 0, tEnd: 900 }, { n: 2, scenario: null, intent: "Press Request", expect: "", result: "pass" as const, note: "", t: 2000, tEnd: 2900 }];
  fs.writeFileSync(path.join(dir, "index.html"), watchSharePage({ title: "Shop", items: [{ kind: "fine", title: "Shop", short: "Shop", group: null, line: "Unchanged", reason: null, pictures: [], video: "v.webm", poster: null, start: 0, steps, notes: [] }] }));
  const page = await browser.newPage();
  await page.addInitScript(`(() => { const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime");
    window.__seeks = []; Object.defineProperty(HTMLMediaElement.prototype, "currentTime", { get() { return d.get.call(this); }, set(v) { window.__seeks.push(v); d.set.call(this, v); } }); })()`);
  await page.goto("file://" + path.join(dir, "index.html"));
  await page.waitForSelector(".pl-mark");
  assert.equal(await page.locator("#playpause").count(), 0, "no separate Play/Pause button");
  assert.equal(await page.isVisible(".pl-big"), true, "paused: a large play button on the video");
  assert.deepEqual(await page.$$eval(".pl-mark", (els) => els.map((e) => (e as HTMLElement).dataset.tip)), ["1 · Open the shop", "2 · Press Request"]);
  await page.click(".pl-mark >> nth=1");
  assert.equal((await page.evaluate("window.__seeks") as number[]).at(-1), 2);
  await page.keyboard.press("Space");
  await page.waitForSelector(".pl-big[hidden]", { state: "attached" });
  assert.equal(await page.getAttribute(".pl-pp", "aria-label"), "Pause");
  await page.click("#vid");
  await page.waitForSelector(".pl-big:not([hidden])");
  await page.keyboard.press("f");
  await page.waitForFunction(`document.fullscreenElement && document.fullscreenElement.id === "vstage"`);
  await page.click(".pl-fs");
  await page.waitForFunction(`!document.fullscreenElement`);
  await page.close();
});
