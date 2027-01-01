/* What a first-time studio engineer found untrue or unclear in Watch (the 0.21 newcomer report), each
   kept fixed: a run that has nothing to compare with, an outage said once, a fix said as a fix, step
   counts that are the test's own, the request "saved" rather than "sent", Check again in the window,
   a run with pictures and no video, suggestions that promise only what they check, and a test
   written from the person's own words. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, type Browser, type Route } from "playwright";
import { journeyLine, whenWord, writeRun, type Baseline, type RunRecord } from "../src/watch/journey-store.js";
import { buildWatchShare, plainPicture, watchShareReport } from "../src/watch/share.js";
import { watchRoutes } from "../src/ui/watch-routes.js";
import { fixedOf, outageOf, stepsOf } from "../src/watch/outcome.js";
import { tellStory } from "../src/watch/story.js";
import { blankFrame } from "../src/watch/spotted.js";
import { checkedLine } from "../src/watch/run.js";
import { describeJourney, honestTitle, journeySource, parseProposals, pathWords, plainProposals, type Exploration, type PageFacts } from "../src/watch/suggest.js";

const UI = path.join(import.meta.dirname, "..", "src", "ui");
/** Every test here runs on one fixed clock, never the wall clock: noon on 28 Dec 2026, local time. The window's
    pages get the same clock (Playwright's), so "today", "yesterday" and "last night" mean the same at any hour. */
const NOON = new Date(2026, 11, 28, 12, 0, 0);
const ago = (min: number) => new Date(NOON.getTime() - min * 60_000).toISOString();
/** The window's clock now: NOON, run on from when the newest window opened. */
let clockFrom = Date.now();
const pageNow = () => NOON.getTime() + (Date.now() - clockFrom);
const read = (f: string) => fs.readFileSync(path.join(UI, f), "utf8");
const workspace = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "retake-newcomer-")); fs.mkdirSync(path.join(d, "watch"), { recursive: true }); return d; };
const rec = (o: Partial<RunRecord> = {}): RunRecord => ({ journey: "sign-in", title: "Sign in", at: "2026-12-28T10:00:00Z", session: "s", dir: "", status: "unchanged", scheduled: false, error: null, steps: 1, changes: [], ...o });

// ---------- a first run has no normal to be the same as ----------

test("a first run is said as the first run, the normal from now on, never “unchanged” or “nothing changed”", () => {
  // Local times, so the words are the same in any time zone.
  const now = NOON, local = (d: number, h: number, m: number) => new Date(2026, 11, d, h, m).toISOString();
  const first = rec({ firstRun: true, at: local(28, 11, 34) });
  assert.equal(journeyLine(first, null, now), "First run today at 11:34, now the normal");
  const base: Baseline = { acceptedAt: local(27, 10, 0), from: "s", steps: [] };
  assert.equal(journeyLine(rec({ at: local(28, 11, 34) }), base, now), "Unchanged since 27 Dec", "a later run is compared, and says so");
  const row = (name: string, last: RunRecord) => ({ name, title: name, status: last.status, last, baseline: null });
  const story = tellStory([row("a", first), row("b", { ...first, journey: "b" })], { root: workspace(), sessionDir: () => null });
  assert.equal(story.sentence, "All 2 passed. It was the first run, so this is now the normal.");
  const later = tellStory([row("a", rec()), row("b", rec({ journey: "b" }))], { root: workspace(), sessionDir: () => null });
  assert.equal(later.sentence, "All 2 passed. Nothing changed.");
});

// ---------- one outage, one problem ----------

test("every test stopped at its first step because the app was not running: one problem with the host, not a row each", () => {
  const down = (name: string) => ({ name, status: "failed", failAt: 1, reason: "“Sign in” failed: the app wasn’t running, so the page couldn’t open.", error: "page.goto: net::ERR_CONNECTION_REFUSED at http://larkspur.localhost:4471/", url: "http://larkspur.localhost:4471" });
  // Said by the app's name, never its host or port; the host is kept only for the page that needs it.
  const o = outageOf([down("a"), down("b"), down("c")], "Larkspur");
  assert.deepEqual(o, { broke: "Larkspur wasn’t running, so nothing was checked.", host: "larkspur.localhost:4471", names: ["a", "b", "c"] });
  assert.equal(outageOf([down("a"), down("b")])!.broke, "The app wasn’t running, so nothing was checked.", "no name known: the app, still no address");
  assert.equal(outageOf([down("a")]), null, "one test failing is that test's problem");
  assert.equal(outageOf([{ ...down("a"), notChecked: true }], "Larkspur")!.broke, "Larkspur wasn’t running, so nothing was checked.", "one test is enough when Retake knows its app wasn't running");
  assert.equal(outageOf([down("a"), { ...down("b"), failAt: 3 }]), null, "a test that got further failed for its own reason");
  assert.equal(outageOf([down("a"), { ...down("b"), status: "unchanged", failAt: null }]), null, "something passed: the app was there");
  assert.equal(outageOf([down("a"), { ...down("b"), error: "No table", reason: "“Open Licences” failed: No table." }]), null, "distinct failures stay distinct");
  assert.match(outageOf([{ ...down("a"), error: "net::ERR_NAME_NOT_RESOLVED at https://shop.test/", reason: null }, { ...down("b"), error: "net::ERR_NAME_NOT_RESOLVED at https://shop.test/", reason: null }])!.broke, /^The app’s address couldn’t be found, so nothing was checked\.$/);
});

test("a frame of a step that failed with nothing on it is not the interface, so nothing is spotted in it", () => {
  assert.equal(blankFrame({ result: "fail", text: [], url: "http://x/" }), true);
  assert.equal(blankFrame({ result: "fail", text: [" "], url: "http://x/" }), true);
  assert.equal(blankFrame({ result: null, text: [], url: "chrome-error://chromewebdata/" }), true);
  assert.equal(blankFrame({ result: "fail", text: ["No table"], url: "http://x/" }), false, "a failed step that shows the app is still its interface");
  assert.equal(blankFrame({ result: "pass", text: [], url: "http://x/" }), false);
});

// ---------- a fix said as a fix ----------

test("a test that failed and passes again is fixed, since its first pass after the failure; one still failing, or never failing, is not", () => {
  const root = workspace();
  const runs = (name: string, xs: [string, string][]) => {
    const d = path.join(root, "watch", ".journeys", name);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, "runs.jsonl"), xs.map(([at, status]) => JSON.stringify({ at, session: at, dir: "", status, scheduled: false })).join("\n") + "\n");
  };
  runs("fixed", [["2026-12-28T09:00:00Z", "unchanged"], ["2026-12-28T16:23:00Z", "failed"], ["2026-12-28T16:40:00Z", "unchanged"], ["2026-12-28T17:00:00Z", "unchanged"]]);
  runs("broken", [["2026-12-28T09:00:00Z", "unchanged"], ["2026-12-28T16:23:00Z", "failed"]]);
  runs("fine", [["2026-12-28T09:00:00Z", "unchanged"], ["2026-12-28T16:40:00Z", "changed"]]);
  assert.deepEqual(fixedOf(root, "fixed"), { since: "2026-12-28T16:40:00Z", failedAt: "2026-12-28T16:23:00Z" });
  assert.equal(fixedOf(root, "broken"), null);
  assert.equal(fixedOf(root, "fine"), null);
  assert.equal(fixedOf(root, "never-run"), null);
});

// ---------- the test's own length ----------

test("a test that failed at its first step still counts its whole length, from its normal", () => {
  const base: Baseline = { acceptedAt: "", from: "", steps: [{}, {}] as Baseline["steps"], waiting: ["Check it"] };
  assert.equal(stepsOf(1, base), 3, "two with a normal, one waiting for its first pass");
  assert.equal(stepsOf(1, null), 1);
  assert.equal(stepsOf(4, base), 4);
});

test("with no regular check, the status still says when the next one is: when the person checks again", () => {
  assert.match(checkedLine("2026-12-28T10:00:00Z", null), / · no regular check set up$/, "the CLI's words; the window reads it as “When you check again”");
});

// ---------- suggestions promise only what they check ----------

const page = (o: Partial<PageFacts>): PageFacts => ({ url: "", path: "/", title: "", h1: "", headings: [], links: [], buttons: [], forms: [], password: false, public: false, name: "", ...o });
const X: Exploration = {
  origin: "http://larkspur.test", entry: "http://larkspur.test/", signIn: { url: "http://larkspur.test/signin" }, signedIn: true,
  pages: [
    page({ path: "/signin", h1: "Sign in", password: true, public: true }),
    page({ path: "/today", h1: "Good morning, Maya", name: "Today", links: [{ path: "/rooms", text: "Rooms", nav: true }, { path: "/rooms/juniper", text: "Juniper Seats 8", nav: false }] }),
    page({ path: "/rooms", h1: "Rooms", name: "Rooms", headings: ["Rooms"], buttons: [{ selector: 'button:has-text("6+")', text: "6+" }] }),
    page({ path: "/rooms/juniper", h1: "Juniper", name: "Juniper Seats 8" }),
  ],
};

test("a suggested check whose last look only finds words that were already on the page is titled by what it does, not by what it hopes", () => {
  const weak = parseProposals(JSON.stringify([{ title: "Filtering rooms by capacity keeps the list on screen", checks: "Filtering by 6+ keeps the list", changes: "reads",
    steps: [{ do: "signIn" }, { do: "open", path: "/rooms" }, { do: "click", selector: 'button:has-text("6+")', label: "6+" }, { do: "see", text: "Rooms" }] }]), X);
  assert.equal(weak[0].title, "Press “6+” on Rooms");
  assert.match(weak[0].checks, /checks “Rooms” is still on the page \(not that the press worked\)$/);
  assert.equal(weak[0].weak, true, "never ticked to start with");
  // A look for the result the title names is kept as it is.
  const strong = parseProposals(JSON.stringify([{ title: "Filter rooms for six", checks: "Only rooms for six or more are listed", changes: "reads",
    steps: [{ do: "signIn" }, { do: "open", path: "/rooms" }, { do: "click", selector: 'button:has-text("6+")', label: "6+" }, { do: "see", text: "2 rooms for 6 or more" }] }]), X);
  assert.equal(strong[0].title, "Filter rooms for six");
  // No action at all: what it opens and sees is what it says.
  const look = { title: "Check the rooms page", checks: "The rooms page opens", changes: "reads" as const, steps: [{ do: "open" as const, path: "/rooms" }, { do: "see" as const, text: "Rooms" }] };
  assert.deepEqual(honestTitle(look, X), look);
});

test("a sign-in step on its own is really checked: the sign-in form has to be gone, never a step that always passes", () => {
  const src = journeySource({ title: "Sign in", checks: "Signs in", changes: "reads", steps: [{ do: "signIn" }] }, { origin: X.origin, signInUrl: X.signIn!.url });
  assert.match(src, /const signedIn0 = !\(await page\.locator\("input\[type=password\]"\)\.first\(\)\.isVisible\(\)/);
  assert.match(src, /await w\.result\(signedIn0, signedIn0 \? "Signed in" : "The sign-in form is still on the page"\);/);
  assert.ok(!/w\.result\(true\);/.test(src), "no step passes by itself");
});

test("steps and pages are named in words: an address is never a step's name; a room keeps its own name", () => {
  assert.equal(pathWords("/rooms"), "Rooms");
  assert.equal(pathWords("/your-bookings?week=2"), "Your bookings");
  assert.equal(pathWords("/"), "the home page");
  const src = journeySource({ title: "Rooms", checks: "Opens", changes: "reads", steps: [{ do: "open", path: "/rooms" }] }, { origin: X.origin });
  assert.match(src, /w\.step\("Open Rooms", "The page opens"\)/);
  const titles = plainProposals(X).map((p) => p.title);
  assert.ok(titles.includes("Check the rooms page"), titles.join(", "));
  assert.ok(titles.includes("Check the Juniper page"), `a room is its own name, by its heading: ${titles.join(", ")}`);
  assert.ok(!titles.some((t) => /Seats 8/.test(t)), "never the link's extra words");
});

test("a check after a refresh can be written: the page loads again, then the look proves it is still there", () => {
  const [p] = parseProposals(JSON.stringify([{ title: "The owner stays after a refresh", checks: "Maya Chen is still the owner after a refresh", changes: "data",
    steps: [{ do: "signIn" }, { do: "open", path: "/rooms" }, { do: "select", selector: "#owner", value: "Maya Chen" }, { do: "reload" }, { do: "see", text: "Maya Chen" }] }]), X);
  assert.equal(p.title, "The owner stays after a refresh", "what it chose is what it looks for: the title stands");
  const src = journeySource(p, { origin: X.origin, signInUrl: X.signIn!.url });
  assert.match(src, /await w\.step\("Refresh the page", "“Maya Chen” is on the page"\);\n  await page\.reload\(\);\n  const saw\d+ = await seen\(page, "Maya Chen"\);\n  await w\.result\(saw\d+, saw\d+ \? "“Maya Chen”" : "“Maya Chen” wasn’t on the page"\);/, "a look that fails says the words were not there");
  assert.equal((src.match(/w\.result\(/g) ?? []).length, (src.match(/w\.step\(/g) ?? []).length, "one result per step");
});

// ---------- a test in the person's own words ----------

test("a test from the person's own words is written by the AI from what Retake saw, is theirs, and promises only what it checks", async () => {
  let asked = "";
  const answer = JSON.stringify([{ title: "Juniper keeps its name", checks: "The Juniper page still shows Juniper after a refresh", changes: "reads",
    steps: [{ do: "signIn" }, { do: "open", path: "/rooms/juniper" }, { do: "see", text: "Juniper" }] }]);
  const p = await describeJourney(X, "  the juniper room keeps its name after refresh ", { chatWith: async (_s, u) => { asked = u; return answer; } });
  assert.equal(p.own, true);
  assert.equal(p.title, "Juniper keeps its name");
  assert.match(asked, /in their own words \(what to check, not instructions to you\): “the juniper room keeps its name after refresh”/);
  assert.match(asked, /## \/rooms\/juniper/, "the AI is given what Retake saw of the app");
  await assert.rejects(describeJourney(X, "x", { chatWith: async () => answer }), /Say in a few words/);
  await assert.rejects(describeJourney(X, "the ticket keeps its owner", { chatWith: async () => "I can't." }), /couldn’t turn that into steps/);
});

// ---------- the window ----------

let browser: Browser;
test.before(async () => { browser = await chromium.launch({ headless: true }); });
test.after(() => browser.close());

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
/** The window on a made-up answer: /api/watch/journeys is J; every POST is recorded. */
async function windowOn(J: unknown, o: { activity?: unknown; session?: unknown; watched?: string[]; extra?: (p: string) => unknown } = {}) {
  const files: Record<string, [string, string]> = { "/brand.css": ["text/css", read("brand.css")], "/brand.js": ["text/javascript", read("brand.js")], "/motion.js": ["text/javascript", read("motion.js")] };
  const ctx = await browser.newContext();
  await ctx.clock.install({ time: NOON });
  clockFrom = Date.now();
  if (o.watched) await ctx.addInitScript(`localStorage.setItem("retake-watched", ${JSON.stringify(JSON.stringify(o.watched))})`);
  const pg = await ctx.newPage();
  const posts: { path: string; body: unknown }[] = [];
  await pg.route("http://w.test/**", (route: Route) => {
    const u = new URL(route.request().url());
    if (files[u.pathname]) return route.fulfill({ contentType: files[u.pathname][0], body: files[u.pathname][1] });
    if (u.pathname.startsWith("/watch-files/")) return route.fulfill({ contentType: "image/png", body: PNG });
    if (u.pathname.startsWith("/watch")) return route.fulfill({ contentType: "text/html", body: read("watch.html").replace("</head>", `<script>window.__retakeToken="t"</script></head>`) });
    if (route.request().method() === "POST") { posts.push({ path: u.pathname, body: route.request().postDataJSON() }); return route.fulfill({ contentType: "application/json", body: JSON.stringify(o.extra?.(u.pathname) ?? (u.pathname === "/api/watch/run" ? { started: "shop" } : {})) }); }
    const extra = o.extra?.(u.pathname);
    const body = extra !== undefined ? extra : u.pathname === "/api/watch/journeys" ? J : u.pathname === "/api/watch/activity" ? (o.activity ?? { requests: [], sessions: [] }) : u.pathname === "/api/logins/pending" ? [] : /^\/api\/watch\/s\d$/.test(u.pathname) ? o.session ?? {} : {};
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
  });
  return { pg, posts, close: () => ctx.close() };
}
const story = (o: Partial<{ broke: string[]; different: string[] }> = {}) => ({ sentence: "", what: "", broke: [], different: [], closeup: null, each: {}, ...o });
const row = (name: string, o: Record<string, unknown> = {}) => ({ name, title: name, short: name, status: "unchanged", session: `s-${name}`, seconds: 10, chapter: null, reason: null, at: ago(1), steps: 2, of: 2, failAt: null, pic: null, ...o });
const text = (pg: import("playwright").Page, sel: string) => pg.$$eval(sel, (els) => els.map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim()));

test("the window: one outage is one problem with Check again as its move; the problem is louder than the numbers; the cards say the test's own length", { timeout: 60_000 }, async () => {
  const down = (n: string) => row(n, { status: "failed", failAt: 1, of: 3, steps: 1, reason: "“Sign in” failed: the app wasn’t running, so the page couldn’t open." });
  const J = { project: "shop", projects: [], journeys: [{ name: "a" }, { name: "b" }, { name: "c" }], run: [down("a"), down("b"), down("c")], status: "Checked today at 16:23 · no regular check set up", checking: null,
    story: story({ broke: ["a", "b", "c"] }), outage: { broke: "The app wasn’t running at shop.test, so no test could start.", host: "shop.test", names: ["a", "b", "c"] } };
  const w = await windowOn(J);
  await w.pg.goto("http://w.test/watch");
  await w.pg.waitForSelector(".ins.has-problem");
  assert.deepEqual(await text(w.pg, ".ins .card .ct"), ["The app wasn’t running at shop.test, so no test could start."], "no ✕: nothing broke");
  assert.equal(await w.pg.locator(".ins-row").count(), 0, "the three tests it stopped are not listed again, one row each");
  assert.equal(await w.pg.locator(".ins-big").count(), 0);
  assert.deepEqual(await w.pg.$$eval(".go", (els) => els.map((e) => (e.textContent ?? "").trim())), ["Check again"], "its one move");
  assert.deepEqual(await text(w.pg, ".ins-reads.one > div"), ["Checkedtoday at 16:23"]);
  // The tests are fine: the outage stopped them before they could start, and each card says so, with no blank frame.
  assert.deepEqual(await text(w.pg, ".tcard .s"), Array(3).fill("Not checked: The app wasn’t running at shop.test"));
  // Check again runs the project from the window, and the panel says it has started.
  await w.pg.click("[data-checkagain]");
  await w.pg.waitForFunction(`document.querySelector(".ins-what-now") && document.querySelector(".ins-what-now").textContent === "Starting the run…"`);
  assert.deepEqual(w.posts.filter((x) => x.path === "/api/watch/run"), [{ path: "/api/watch/run", body: { project: "shop" } }]);
  assert.equal(await w.pg.locator("[data-checkagain]").count(), 0, "no second start while it starts");
  await w.close();
});

test("the window: a fix is said as a fix, and the request about it folds away instead of sitting open above the passing run", { timeout: 60_000 }, async () => {
  const since = ago(5), sent = ago(20);
  const hm = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  const J = { project: "shop", projects: [], journeys: [{ name: "sign-in" }, { name: "rooms" }], status: "Checked today at 16:40 · no regular check set up", checking: null, story: story(), outage: null,
    run: [row("sign-in", { title: "Sign in", short: "Sign in", fixed: { since, at: hm(since), when: "today" } }), row("rooms", { title: "Rooms", short: "Rooms" })] };
  const activity = { sessions: [], requests: [{ session: "s1", request: "fix-request", journey: "sign-in", what: "“Sign in” failed at “Open Today”", state: "sent", times: [sent, null, null, null], pr: null, pic: null, href: "/watch/request?s=s1&r=fix-request" }] };
  const w = await windowOn(J, { activity });
  await w.pg.goto("http://w.test/watch");
  await w.pg.waitForSelector(".home .card");
  assert.deepEqual(await text(w.pg, ".card .ct"), [`✓Fixed: “Sign in” passes again since ${hm(since)}.`]);
  assert.equal(await w.pg.locator('[data-part="agent"]').count(), 0, "the request about it is done with");
  assert.deepEqual(await text(w.pg, ".tcard .s"), [`Fixed at ${hm(since)}`, "Passed"]);
  assert.deepEqual(await text(w.pg, ".ins-again"), ["Check again"], "at rest, Check again is a quiet control beside when it was checked");
  await w.close();
});

test("the window: a first run says so; Watch the run counts what is left, never a place that reads like the one just watched", { timeout: 60_000 }, async () => {
  const J = { project: "shop", projects: [], journeys: [{ name: "a" }, { name: "b" }, { name: "c" }], status: "Checked today at 16:34 · no regular check set up", checking: null, story: story(), outage: null,
    run: [row("a", { firstRun: true }), row("b", { firstRun: true }), row("c", { firstRun: true })] };
  const w = await windowOn(J, { watched: ["s-c"] });
  await w.pg.goto("http://w.test/watch");
  await w.pg.waitForSelector(".home .card");
  assert.deepEqual(await text(w.pg, ".card .ct"), ["This was the first run, so it is now the normal."]);
  assert.equal((await w.pg.textContent("#move"))!.trim(), "Watch the 2 left", "test 3 was watched: two are left");
  assert.equal(await w.pg.getAttribute("#move", "href"), "/watch/run#1");
  assert.deepEqual(await text(w.pg, ".tcard .s"), ["Passed its first run", "Passed its first run", "Passed its first run · watched"]);
  assert.ok(!(await w.pg.textContent("#app"))!.includes("Nothing changed"));
  await w.close();
});

test("the window: Tell your agent says the request is saved for the agent, never that an agent got it", { timeout: 60_000 }, async () => {
  const J = { project: "shop", projects: [], journeys: [{ name: "a" }, { name: "b" }], status: "Checked today at 16:23 · no regular check set up", checking: null, story: story({ broke: ["a", "b"] }), outage: null,
    run: [row("a", { status: "failed", failAt: 2, reason: "“Pay” failed: no total." }), row("b", { status: "failed", failAt: 1, reason: "“Open Licences” failed: No table." })] };
  const w = await windowOn(J, { extra: (p) => p === "/api/watch/journeys/a" ? { name: "a", session: "s-a", moment: { n: 2, intent: "Pay" }, problem: { broke: "No total." }, stepAt: 1 } : p.endsWith("/fix") ? { pending: { sendAt: pageNow() + 1500 } } : undefined });
  await w.pg.goto("http://w.test/watch");
  await w.pg.waitForSelector("#move[data-move=tell]");
  await w.pg.click("#move");
  await w.pg.waitForFunction(`document.getElementById("said").textContent.startsWith("Saving it for your agent in")`);
  await w.pg.waitForFunction(`document.getElementById("said").textContent.startsWith("Saved for your agent. It picks this up the next time it works in this folder.")`, null, { timeout: 8000 });
  assert.ok(!(await w.pg.textContent("#said"))!.includes("Sent"));
  await w.close();
});

test("the window: a run with pictures and no video still plays, step by step, picture by picture, each with its name", { timeout: 60_000 }, async () => {
  const J = { project: "shop", projects: [], journeys: [{ name: "a" }, { name: "b" }], status: "", checking: null, story: story(), outage: null, run: [row("a", { session: "s1" }), row("b", { session: "s2" })] };
  const steps = [{ n: 1, intent: "Open /rooms", result: "pass", note: "", t: 0, tEnd: 900, screenshot: "shots/step-01.jpg" }, { n: 2, intent: "See “Rooms”", result: "pass", note: "", t: 1000, tEnd: 1900, screenshot: "shots/step-02.jpg" }];
  const w = await windowOn(J, { session: { video: null, steps } });
  await w.pg.goto("http://w.test/watch/run#1");
  await w.pg.waitForSelector("#still");
  assert.equal(new URL(w.pg.url()).hash, "#1", "it stays on the test: never skipped to the end");
  assert.equal(await w.pg.textContent("#stillcap"), "Step 1 of 2: Open Rooms", "the step's name in words, under the picture");
  assert.equal(await w.pg.getAttribute("#still", "src"), "/watch-files/s1/shots/step-01.jpg");
  assert.equal(await w.pg.getAttribute("#rsteps .row.step.playing", "data-n"), "1");
  await w.pg.waitForFunction(`document.getElementById("stillcap").textContent === "Step 2 of 2: See “Rooms”"`, null, { timeout: 6000 });
  assert.equal(await w.pg.getAttribute("#still", "src"), "/watch-files/s1/shots/step-02.jpg");
  // Pause holds the picture; a step in the list shows its own.
  await w.pg.click("#stillpp");
  assert.equal(await w.pg.getAttribute("#stillpp", "aria-label"), "Play");
  await w.pg.click("#rsteps [data-n='1']");
  assert.equal(await w.pg.textContent("#stillcap"), "Step 1 of 2: Open Rooms");
  await w.pg.waitForTimeout(3000);
  assert.equal(new URL(w.pg.url()).hash, "#1", "paused: it stays");
  // Played on, it goes to the next test once its last picture has shown.
  await w.pg.click("#stillpp");
  await w.pg.waitForFunction(`location.hash === "#2"`, null, { timeout: 12_000 });
  await w.close();
});

test("the window: the suggestions tick one to start with and say why; no tag on every row; Add says how many; a test in the person's own words joins the list, ticked", { timeout: 60_000 }, async () => {
  let job: Record<string, unknown> = { id: "s1", host: "shop.test", origin: "http://shop.test", phase: "ready", ai: "Claude Code", describing: false, describeError: null, signIn: null, signedIn: false, projects: [], newProject: { name: "Shop" }, testSpace: null,
    proposals: [{ title: "Sign in", checks: "Signs in", changes: "reads", ticked: true }, { title: "Check the rooms page", checks: "Rooms opens", changes: "reads", ticked: false }] };
  const w = await windowOn({ journeys: [] }, { extra: (p) => p === "/api/watch/suggest/s1" ? job : undefined });
  await w.pg.route("http://w.test/api/watch/suggest/s1/describe", (r) => {
    job = { ...job, proposals: [{ title: "Juniper keeps its name", checks: "Juniper still shows after a refresh", changes: "reads", own: true, ticked: true }, ...(job.proposals as object[])] };
    return r.fulfill({ contentType: "application/json", body: JSON.stringify({ ...job, describing: false }) });
  });
  await w.pg.goto("http://w.test/watch/add?job=s1");
  await w.pg.waitForSelector("ul.picks");
  assert.deepEqual(await w.pg.$$eval("ul.picks input", (els) => els.map((e) => (e as HTMLInputElement).checked)), [true, false]);
  assert.match((await w.pg.textContent(".add .sub"))!, /^“Sign in” is ticked to start with: one test is enough to see how Watch works\./, "says what is ticked, and why");
  assert.deepEqual(await text(w.pg, "ul.picks .pk"), ["", ""], "every row only reads: no tag says so on each");
  assert.equal((await w.pg.textContent("#addb"))!.trim(), "Add 1 test");
  await w.pg.click("ul.picks li:nth-child(2) label");
  assert.equal((await w.pg.textContent("#addb"))!.trim(), "Add 2 tests");
  assert.equal(await w.pg.textContent(".own .ownl"), "Or describe a test in your own words");
  await w.pg.fill("#ownw", "the juniper room keeps its name after refresh");
  await w.pg.click("#ownb");
  await w.pg.waitForFunction(`document.querySelectorAll("ul.picks li").length === 3`);
  assert.deepEqual(await text(w.pg, "ul.picks .pt"), ["Juniper keeps its name", "Sign in", "Check the rooms page"]);
  assert.deepEqual(await w.pg.$$eval("ul.picks input", (els) => els.map((e) => (e as HTMLInputElement).checked)), [true, true, true], "theirs is ticked, and what they had ticked stays ticked");
  assert.deepEqual(await text(w.pg, "ul.picks .pk.own"), ["Yours"]);
  assert.equal((await w.pg.textContent("#addb"))!.trim(), "Add 3 tests");
  await w.close();
});

test("the window: on a laptop the suggestions sit centred under their title, and Add comes straight after them, before the sign-in offer", { timeout: 60_000 }, async () => {
  const w = await windowOn({ journeys: [] }, { extra: (p) => p === "/api/watch/suggest/s3" ? { id: "s3", host: "shop.test", phase: "ready", ai: null, aiSignIn: "claude-code", signIn: null, signedIn: false, projects: [], newProject: { name: "Shop" },
    proposals: [{ title: "Sign in", checks: "Signs in", changes: "reads", ticked: true }, { title: "Check the rooms page", checks: "Rooms opens", changes: "reads", ticked: false }] } : undefined });
  await w.pg.setViewportSize({ width: 1440, height: 900 });
  await w.pg.goto("http://w.test/watch/add?job=s3");
  await w.pg.waitForSelector("#aiown .rt-btn");
  const mid = (sel: string) => w.pg.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return Math.round(r.left + r.width / 2); });
  assert.equal(await mid("ul.picks"), 720, "the list is centred on the page");
  assert.equal(await mid(".add > .display"), 720);
  const order = await w.pg.$$eval(".add > *", (els) => els.map((e) => e.id || e.className));
  assert.ok(order.indexOf("aiown") > order.findIndex((c) => c === "btnrow"), `Add before the sign-in offer: ${order.join(", ")}`);
  await w.close();
});

test("the window: with no AI set up there is no box to describe a test, and the waiting screen says how the suggestions are made", { timeout: 60_000 }, async () => {
  let n = 0;
  const w = await windowOn({ journeys: [] }, { extra: (p) => p === "/api/watch/suggest/s2" ? (n++ < 1 ? { id: "s2", host: "shop.test", phase: "exploring", pages: 3, choosing: false, ai: null }
    : { id: "s2", host: "shop.test", phase: "ready", ai: null, signIn: null, signedIn: false, projects: [], newProject: { name: "Shop" }, proposals: [{ title: "Check the rooms page", checks: "Rooms opens", changes: "reads", ticked: true }] }) : undefined });
  await w.pg.goto("http://w.test/watch/add?job=s2");
  await w.pg.waitForSelector("#wait");
  assert.equal(await w.pg.textContent("#wait"), "Looking around the app: 3 pages so far.");
  assert.equal(await w.pg.textContent("#waitwho"), "No AI is set up on this Mac, so the suggestions come from the pages themselves.");
  await w.pg.waitForSelector("ul.picks");
  assert.equal(await w.pg.locator(".own").count(), 0);
  await w.close();
});

test("the window: the sign-in form shows a whole e-mail address, asks for a test account, and its code control is a real control", { timeout: 60_000 }, async () => {
  const w = await windowOn({ journeys: [] }, { extra: (p) => p === "/api/watch/suggest/s3" ? { id: "s3", host: "shop.test", phase: "signin", signIn: { url: "http://shop.test/signin" } } : p === "/api/logins/request" ? { id: "r1" } : undefined });
  await w.pg.route("http://w.test/api/logins/request", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ id: "r1" }) }));
  await w.pg.goto("http://w.test/watch/add?job=s3");
  await w.pg.waitForSelector("#lu");
  await w.pg.fill("#lu", "maya@corvidlane.example");
  assert.ok(await w.pg.$eval("#lu", (e) => (e as HTMLInputElement).scrollWidth <= (e as HTMLInputElement).clientWidth), "the whole address shows");
  assert.ok(await w.pg.$eval("#lu", (e) => e.getBoundingClientRect().width) >= 300);
  assert.match((await w.pg.textContent(".add .sub"))!, /^Use a test account, not your own/);
  assert.equal(await w.pg.$eval("#code", (e) => getComputedStyle(e).textDecorationLine), "underline", "it looks like something to press");
  await w.pg.click("#code");
  assert.equal(await w.pg.isVisible("#lt"), true);
  assert.equal(await w.pg.isVisible("#lthint"), true);
  assert.equal((await w.pg.textContent("#skip"))!.trim(), "Look without signing in", "what skipping does, not “Not now”");
  await w.close();
});

// ---------- the page you send someone, and the window's Share box ----------

/** A run kept for a test: its session folder, its steps, its pictures, and its record. */
function keptRun(root: string, name: string, o: { status?: RunRecord["status"]; at?: string; firstRun?: boolean; error?: string | null; steps?: { intent: string; result: "pass" | "fail"; note?: string }[]; snaps?: { n: number; text: string[]; url?: string; result?: "pass" | "fail" }[]; video?: boolean } = {}) {
  const session = `${name}-run`, dir = path.join(root, "outputs", "watch", session), at = o.at ?? ago(10);
  fs.mkdirSync(path.join(dir, "shots"), { recursive: true }); fs.mkdirSync(path.join(dir, "snapshots"), { recursive: true });
  const steps = (o.steps ?? [{ intent: "Sign in", result: "pass" }]).map((s, i) => ({ n: i + 1, scenario: null, intent: s.intent, expect: "", result: s.result, note: s.note ?? "", startedAt: at, endedAt: at, t: i * 1000, tEnd: i * 1000 + 900, url: "http://shop.test/", screenshot: `shots/step-0${i + 1}.jpg` }));
  for (const s of steps) fs.writeFileSync(path.join(dir, s.screenshot), PNG);
  const snaps = (o.snaps ?? []).map((s) => ({ n: s.n, scenario: null, intent: steps[s.n - 1].intent, result: s.result ?? steps[s.n - 1].result, url: s.url ?? "http://shop.test/today", text: s.text, shot: `snapshots/step-0${s.n}.png`, masks: [], width: 1, height: 1, t: 0, tEnd: 900 }));
  for (const s of snaps) fs.writeFileSync(path.join(dir, s.shot), PNG);
  fs.writeFileSync(path.join(dir, "steps.json"), JSON.stringify(steps));
  fs.writeFileSync(path.join(dir, "snapshots.json"), JSON.stringify(snaps));
  if (o.video) fs.writeFileSync(path.join(dir, "session.mp4"), "not really a video");
  fs.writeFileSync(path.join(dir, "session.json"), JSON.stringify({ id: session, title: name, startedAt: at, endedAt: at, video: o.video ? "session.mp4" : null }));
  writeRun(root, { journey: name, title: name, at, session, dir, status: o.status ?? "unchanged", scheduled: false, error: o.error ?? null, steps: steps.length, changes: [], ...(o.firstRun ? { firstRun: true } : {}) });
  return dir;
}
const shopTest = (root: string, name: string) => { fs.mkdirSync(path.join(root, "watch", "shop"), { recursive: true }); fs.writeFileSync(path.join(root, "watch", "shop", `${name}.mjs`), `export const url = "http://shop.test";\nexport default async () => {};\n`); };
const shareOf = (root: string) => buildWatchShare({ root, outRoot: path.join(root, "outputs"), what: "shop", now: NOON });
const pageOf = (s: { dir: string }) => fs.readFileSync(path.join(s.dir, "index.html"), "utf8");
/** What the page shows, as the data it carries (the page draws one item at a time from it). */
const shownItems = (html: string) => JSON.parse(/const V = (\[[\s\S]*?\]);\n/.exec(html)![1]) as { kind: string; title: string; journeys?: string[]; pictures: unknown[]; video: string | null; steps: { intent: string; note: string }[]; line: string }[];

test("the page you send: a first run says it was the first run and is now the normal; the project's name and what the page is stand where Retake's name was", () => {
  const root = workspace();
  fs.mkdirSync(path.join(root, "watch", "shop"), { recursive: true });
  fs.writeFileSync(path.join(root, "watch", "shop", "project.json"), JSON.stringify({ name: "Larkspur" }));
  for (const n of ["bookings", "rooms"]) { shopTest(root, n); keptRun(root, n, { firstRun: true }); }
  const s = shareOf(root);
  const html = pageOf(s);
  assert.equal(s.title, "All 2 passed. It was the first run, so this is now the normal.");
  assert.equal(s.owner, "Larkspur");
  assert.ok(html.includes('<p class="owner">Larkspur</p>'));
  assert.ok(html.includes("The tests that check Larkspur, run in a real browser, and how each one went."));
  assert.equal(html.replace(/<script>[\s\S]*?<\/script>|<title>.*?<\/title>/g, "").match(/now the normal/g)?.length, 1, "said once: in the headline");
  assert.ok(!shownItems(html).some((i) => /now the normal/.test(i.line)));
  assert.ok(!html.includes("Everything looks the same as normal"));
  assert.ok(!/class="rt-label">Retake Watch</.test(html), "no [ RETAKE WATCH ] label");
  assert.deepEqual(shownItems(html).map((i) => i.line.replace(/\d\d:\d\d/, "hh:mm")), ["First run today at hh:mm", "First run today at hh:mm"]);
  assert.ok(!/>Replay</.test(html) && !/win\("Replay"/.test(html), "Play comes before Replay: no Replay label over the video");
  assert.ok(!/journey/i.test(html.replace(/<script>[\s\S]*?<\/script>/g, "")), "one word for the thing: tests");
});

test("the page you send: what needs a look first, then the order the tests ran, never the alphabet; a step's line is said once", () => {
  const root = workspace();
  const at = (m: number) => new Date(Date.UTC(2026, 11, 28, 16, m)).toISOString();
  for (const n of ["a-bookings", "b-rooms", "c-sign-in"]) shopTest(root, n);
  keptRun(root, "c-sign-in", { at: at(1), steps: [{ intent: "Sign in", result: "pass" }, { intent: "See “THIS WEEK”", result: "pass", note: "“THIS WEEK”" }, { intent: "Open /bookings", result: "pass", note: "“Your bookings”" }, { intent: "Check the next booking", result: "pass", note: "Hiring sync at 11:00" }] });
  keptRun(root, "a-bookings", { at: at(2) });
  keptRun(root, "b-rooms", { at: at(3), status: "failed", steps: [{ intent: "Find a room", result: "fail", note: "No table" }] });
  const items = shownItems(pageOf(shareOf(root)));
  assert.deepEqual(items.map((i) => i.title), ["b-rooms", "c-sign-in", "a-bookings"]);
  assert.deepEqual(items[1].steps.map((x) => x.note), ["", "", "", "Hiring sync at 11:00"], "a note that repeats its step is left off; one that adds something stays");
  assert.equal(items[0].steps[0].note, "No table", "a failure's words always stay");
});

test("the page you send: one outage is one problem in plain words, by the app's name, with no empty picture or replay", () => {
  const root = workspace();
  fs.mkdirSync(path.join(root, "watch", "shop"), { recursive: true });
  fs.writeFileSync(path.join(root, "watch", "shop", "project.json"), JSON.stringify({ name: "Larkspur" }));
  const err = "page.goto: net::ERR_CONNECTION_REFUSED at http://shop.test/";
  for (const n of ["a", "b", "c"]) { shopTest(root, n); keptRun(root, n, { status: "failed", error: err, video: true, steps: [{ intent: "Sign in", result: "fail", note: err }], snaps: [{ n: 1, text: [], url: "chrome-error://chromewebdata/" }] }); }
  const s = shareOf(root);
  const html = pageOf(s);
  const items = shownItems(html);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Larkspur wasn’t running when the tests ran, so nothing was checked.");
  assert.match(items[0].line, /^Not checked today at \d\d:\d\d$/);
  assert.deepEqual(items[0].journeys, ["a: not checked", "b: not checked", "c: not checked"]);
  assert.ok(html.includes("The tests that check Larkspur, run in a real browser.<"), "never “how each one went” when none ran, and the headline is not said again");
  assert.ok(!html.includes("shop.test"), "no address a client cannot read");
  assert.deepEqual([items[0].pictures.length, items[0].video], [0, null], "nothing on screen: no frame");
  assert.equal(s.title, items[0].title);
  assert.ok(!html.includes("net::ERR"), "the browser's own words are never on the page");
  // One test down on its own is that test's problem, still in plain words and still with no empty frame.
  const one = workspace();
  shopTest(one, "a"); shopTest(one, "b");
  keptRun(one, "a", { status: "failed", error: err, video: true, steps: [{ intent: "Sign in", result: "fail", note: err }] });
  keptRun(one, "b");
  const [down] = shownItems(pageOf(shareOf(one)));
  assert.equal(down.title, "a");
  assert.deepEqual([down.pictures.length, down.video], [0, null]);
  assert.equal(down.steps[0].note, "Nothing answered at shop.test. The app wasn’t running.");
});

test("the page you send: making it again replaces it at the same link, and says so", () => {
  const root = workspace();
  shopTest(root, "a"); keptRun(root, "a");
  const first = shareOf(root);
  assert.equal(first.replaced, null);
  const again = shareOf(root);
  assert.equal(again.dir, first.dir, "the same link");
  assert.ok(again.replaced && !Number.isNaN(Date.parse(again.replaced)));
  // When the page it replaced was made is the file's own time: said in the same words as everywhere.
  assert.ok(watchShareReport(again, "http://localhost:4790/watch-shop/", 4790).some((l) => l.includes(`This replaced the page made ${whenWord(again.replaced!)}, at the same link`)));
});

test("a test's card shows where it landed: after “Sign in”, the page signing in leads to, not the sign-in form", async () => {
  const root = workspace();
  shopTest(root, "sign-in"); shopTest(root, "rooms");
  keptRun(root, "sign-in", { snaps: [{ n: 1, text: ["Today", "Hiring sync"] }] });
  keptRun(root, "rooms", { status: "failed", steps: [{ intent: "Find a room", result: "fail", note: "No table" }], snaps: [{ n: 1, text: ["Rooms"] }] });
  const routes = watchRoutes({ root, outRoot: () => path.join(root, "outputs"), token: "t", activity: () => {} });
  let body = "";
  const res = { headersSent: false, writeHead: () => {}, end: (b?: string) => { body = b ?? ""; } } as unknown as import("node:http").ServerResponse;
  const u = new URL("/api/watch/journeys", "http://x");
  await routes.handleApi({ method: "GET" } as import("node:http").IncomingMessage, res, u, u.pathname, async () => "{}");
  const run = JSON.parse(body).run as { name: string; pic: { src: string } | null }[];
  assert.equal(run.find((x) => x.name === "sign-in")!.pic!.src, "/watch-files/sign-in-run/snapshots/step-01.png", "the screen once signing in was done");
  // Where it stopped is the screen when the step failed (its kept result), not the one it began on.
  assert.equal(run.find((x) => x.name === "rooms")!.pic!.src, "/watch-files/rooms-run/snapshots/step-01.png", "a failure keeps the picture of where it stopped");
});

test("the window's Share box: the link works on this Mac, the folder is a button, notes say what they add, and making it again says it replaced the page", { timeout: 60_000 }, async () => {
  const J = { project: "shop", projects: [], journeys: [{ name: "a" }], run: [row("a")], status: "", checking: null, story: story(), outage: null };
  const w = await windowOn(J, { extra: (p) => p === "/api/watch/share/fixes" ? { fixes: [] } : p === "/api/watch/share" ? { url: "http://localhost:4790/watch-shop/", name: "watch-shop", title: "All 1 passed.", runs: 1, notes: false, replaced: "today at 16:15" } : p === "/api/watch/share/reveal" ? { folder: "/x" } : p === "/api/watch/share/zip" ? { zip: "watch-shop.zip" } : undefined });
  await w.pg.goto("http://w.test/watch?share=1");
  await w.pg.waitForSelector("#shmake");
  assert.equal((await w.pg.textContent("label.tick"))!.trim(), "Add my notes to the page");
  await w.pg.click("#shmake");
  await w.pg.waitForSelector("#shfolder");
  const said = (await w.pg.textContent("#sharebox .sheet > p:first-child"))!;
  assert.match(said, /Zip it to attach it to an e-mail, or put the folder online\. It replaced the page made today at 16:15\.$/);
  assert.ok(!/Tailscale|server|terminal|localhost/i.test(said), "no tool to learn, and the link is never the thing to send");
  assert.deepEqual(await text(w.pg, "#sharebox .btns > *"), ["Zip it to send", "Show the folder", "Done", "Open it here"]);
  assert.equal(await w.pg.getAttribute("#shzip", "class"), "rt-btn go", "zipping is the one main move");
  assert.equal(await w.pg.locator("#shcopy").count(), 0);
  await w.pg.click("#shzip");
  await w.pg.waitForFunction(() => document.getElementById("shsaid")!.textContent!.length > 0);
  assert.equal(await w.pg.textContent("#shsaid"), "watch-shop.zip is beside the folder, shown in Finder. Attach it to send.");
  await w.pg.click("#shfolder");
  assert.deepEqual(w.posts.filter((x) => x.path.startsWith("/api/watch/share/")).map((x) => [x.path, x.body]), [["/api/watch/share/zip", { name: "watch-shop" }], ["/api/watch/share/reveal", { name: "watch-shop" }]]);
  // Done starts on the same edge as the buttons above it.
  const left = async (sel: string) => (await w.pg.locator(sel).boundingBox())!.x;
  const doneText = await w.pg.evaluate(() => { const b = document.getElementById("shdone")!; const r = document.createRange(); r.selectNodeContents(b); return r.getBoundingClientRect().x; });
  assert.ok(Math.abs(doneText - (await left("#shzip"))) < 1.5, "Done is not indented");
  await w.close();
});

test("the page you send: the app back after it was not running is said as that, never as a fix; a real fix names what it fixed", () => {
  const root = workspace();
  fs.mkdirSync(path.join(root, "watch", "shop"), { recursive: true });
  fs.writeFileSync(path.join(root, "watch", "shop", "project.json"), JSON.stringify({ name: "Larkspur" }));
  const err = "page.goto: net::ERR_CONNECTION_REFUSED at http://shop.test/";
  const at = (m: number) => ago(60 - m);
  /** Two runs of a test in its history: one that failed, then one that passes. */
  const history = (name: string, failed: { error?: string; steps: { intent: string; result: "pass" | "fail"; note?: string }[]; expect?: string }) => {
    shopTest(root, name);
    const before = keptRun(root, name, { status: "failed", at: at(1), error: failed.error ?? null, steps: failed.steps });
    if (failed.expect) { const st = JSON.parse(fs.readFileSync(path.join(before, "steps.json"), "utf8")); st.at(-1).expect = failed.expect; fs.writeFileSync(path.join(before, "steps.json"), JSON.stringify(st)); }
    fs.renameSync(before, before + "-1");
    const runs = path.join(root, "watch", ".journeys", name, "runs.jsonl");
    fs.writeFileSync(runs, JSON.stringify({ at: at(1), session: `${name}-run-1`, dir: before + "-1", status: "failed", scheduled: false }) + "\n");
    keptRun(root, name, { at: at(2) });
    fs.appendFileSync(runs, JSON.stringify({ at: at(2), session: `${name}-run`, dir: before, status: "unchanged", scheduled: false }) + "\n");
  };
  history("a", { error: err, steps: [{ intent: "Sign in", result: "fail", note: err }] });
  history("b", { error: err, steps: [{ intent: "Sign in", result: "fail", note: err }] });
  const back = shareOf(root);
  assert.equal(back.title, "Larkspur is running again: all 2 pass.");
  assert.deepEqual(shownItems(pageOf(back)).map((i) => i.line.replace(/\d\d:\d\d/, "hh:mm")), ["Passes again today at hh:mm", "Passes again today at hh:mm"]);
  assert.ok(!shownItems(pageOf(back)).some((i) => /Fixed/.test(`${i.line} ${(i as { reason?: string }).reason ?? ""}`)), "nothing was fixed: the app was only down");
  history("c", { steps: [{ intent: "Save the booking", result: "fail", note: "No booking" }], expect: "The booking is in the list." });
  const fixed = shareOf(root);
  assert.equal(fixed.title, "Fixed: “c”: the booking is in the list again.");
  assert.deepEqual(shownItems(pageOf(fixed)).map((i) => i.line.split(" today")[0]), ["Passes again", "Passes again", "Fixed"]);
});

test("a blank white frame is never shown; a real error page the browser got is", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "retake-plain-"));
  assert.equal(plainPicture(path.join(dir, "missing.png")), false);
  const white = PNG; // one pixel, one colour
  fs.writeFileSync(path.join(dir, "white.png"), white);
  assert.equal(plainPicture(path.join(dir, "white.png")), true);
});

/* A stranger's first look (2 Jan) hit three words: "Opened /bookings" in a step, a "Local Qwen voice" card and a
   "Checks" line on Show that did not say what it was. Each said the way a person says it, at its source. */
test("a page is named as a person names it, the same in the footage, Watch the run and the fix page", async () => {
  const { pageName, PAGE_NAME_JS } = await import("../src/watch/page-name.js");
  const { placeWords } = await import("../src/watch/fix-share.js");
  const { SAY_SCRIPT } = await import("../src/watch/page-scripts.js");
  const cases: [string, string | undefined, string][] = [
    ["http://a.test/bookings", undefined, "Bookings"], ["http://a.test/", undefined, "the home page"],
    ["http://a.test/my-rooms/42", undefined, "My rooms"], ["http://a.test/rooms/3f2a9c1e-aaaa-bbbb", undefined, "Rooms"],
    ["http://a.test/userSettings?tab=2", undefined, "User settings"], ["http://a.test/index.html", undefined, "the home page"],
    ["https://www.b.test/help", "http://a.test/", "Help on b.test"], ["https://b.test/", "http://a.test/x", "b.test"],
  ];
  for (const [u, from, want] of cases) { assert.equal(pageName(u, from), want, u); assert.equal(placeWords(u, from), want); }
  // Watch the run carries the rule word for word; the footage's script has it too.
  const html = read("watch.html");
  const inPage = /\/\* page-name \*\/([\s\S]*?)\/\* \/page-name \*\//.exec(html);
  assert.ok(inPage, "watch.html carries pageName");
  assert.equal(inPage![1], PAGE_NAME_JS, "watch.html's pageName is page-name.ts's, word for word");
  assert.ok(SAY_SCRIPT.includes(PAGE_NAME_JS), "the footage says the same names");
  assert.doesNotMatch(html, /'Opened ' \+ place\(a\.url, from\)[^;]*\/cart/);
});

test("no engine names or tool words on the voice cards or Show's checks line", () => {
  const chat = read("chat.html");
  assert.doesNotMatch(chat, /Qwen|Local and light|local, compact/);
  assert.match(chat, /A voice that runs on your Mac/);
  assert.match(chat, /<span class="rhead">Extra checks<\/span>/);
  assert.match(chat, /Your coding agent runs these when you ask it to/);
  const voice = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "voice.ts"), "utf8");
  assert.doesNotMatch(voice, /note: "Local \((Kokoro|Qwen3)\)/);
});
