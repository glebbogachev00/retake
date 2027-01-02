/* Watch the run, at a pace a person can follow (docs/design.md: "Slow enough to follow", "Show the
   action", "Make the difference obvious"): it opens on the step that broke, stops there with what is
   wrong boxed and said, never goes on past a problem by itself, folds the sign-in away; a run kept as
   pictures plays them about four seconds each, with the press each step made; and the project screen,
   Activity and the spotted list say each thing once, truly. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { chromium, type Browser, type Page, type Route } from "playwright";
import { ffmpegBin } from "../src/media-bin.js";
import { spot, type SpotStep } from "../src/watch/spotted.js";
import { CURSOR_SCRIPT } from "../src/watch/page-scripts.js";
import { SIGN_IN_FIELDS } from "../src/watch.js";
import { passedAfter } from "../src/watch/outcome.js";

const UI = path.join(import.meta.dirname, "..", "src", "ui");
/** The window's tests run on one fixed clock, never the wall clock: noon on 28 Dec 2026, local time, given to the
    pages too (Playwright's clock), so "today" and "yesterday" mean the same at any hour. */
const NOON = new Date(2026, 11, 28, 12, 0, 0);
const ago = (min: number) => new Date(NOON.getTime() - min * 60_000).toISOString();
const read = (f: string) => fs.readFileSync(path.join(UI, f), "utf8");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAGCAYAAAD68A/GAAAAEklEQVR42mP8z8DwnwEJMNJXAQAJcwf5gq9lfgAAAABJRU5ErkJggg==", "base64");

let browser: Browser;
let VIDEO = "";
test.before(async () => {
  browser = await chromium.launch({ headless: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "retake-playback-"));
  VIDEO = path.join(dir, "v.webm");
  const r = spawnSync(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=duration=8:size=320x200:rate=25", "-c:v", "libvpx", "-b:v", "200k", VIDEO]);
  assert.equal(r.status, 0, String(r.stderr));
});
test.after(() => browser.close());

/** The window on a made-up answer: J for the project, `sessions` by id, `activity` for Activity. */
async function windowOn(J: unknown, o: { sessions?: Record<string, unknown>; activity?: unknown; width?: number; video?: string } = {}) {
  const files: Record<string, [string, string | Buffer]> = { "/brand.css": ["text/css", read("brand.css")], "/brand.js": ["text/javascript", read("brand.js")], "/motion.js": ["text/javascript", read("motion.js")],
    "/cursor-arrow.png": ["image/png", fs.readFileSync(path.join(import.meta.dirname, "..", "assets", "cursor-arrow.png"))] };
  const ctx = await browser.newContext({ viewport: { width: o.width ?? 1440, height: o.width && o.width < 600 ? 844 : 900 } });
  await ctx.clock.install({ time: NOON });
  // The stand-in video is served whole, without ranges, so a seek may not land: the seeks asked for are kept.
  await ctx.addInitScript(`(() => { const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime");
    window.__seeks = []; Object.defineProperty(HTMLMediaElement.prototype, "currentTime", { get() { return d.get.call(this); }, set(v) { window.__seeks.push(v); d.set.call(this, v); } }); })()`);
  const pg = await ctx.newPage();
  const posts: string[] = [];
  await pg.route("http://p.test/**", (route: Route) => {
    const u = new URL(route.request().url());
    if (files[u.pathname]) return route.fulfill({ contentType: files[u.pathname][0], body: files[u.pathname][1] });
    if (u.pathname.endsWith(".webm")) return route.fulfill({ contentType: "video/webm", body: fs.readFileSync(o.video ?? VIDEO) });
    if (u.pathname.startsWith("/watch-files/")) return route.fulfill({ contentType: "image/png", body: PNG });
    if (u.pathname.startsWith("/watch")) return route.fulfill({ contentType: "text/html", body: read("watch.html").replace("</head>", `<script>window.__retakeToken="t"</script></head>`) });
    if (route.request().method() === "POST") { posts.push(u.pathname); return route.fulfill({ contentType: "application/json", body: "{}" }); }
    const sid = /^\/api\/watch\/([a-z0-9-]+)$/.exec(u.pathname)?.[1];
    const body = u.pathname === "/api/watch/journeys" ? J : u.pathname === "/api/watch/activity" ? (o.activity ?? { requests: [], sessions: [] }) : u.pathname === "/api/logins/pending" ? [] : sid && o.sessions?.[sid] ? o.sessions[sid] : {};
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
  });
  return { pg, posts, close: () => ctx.close() };
}
const row = (name: string, o: Record<string, unknown> = {}) => ({ name, title: name, short: name, status: "unchanged", session: `s-${name}`, seconds: 8, chapter: null, reason: null, at: ago(1), steps: 2, of: 2, failAt: null, pic: null, ...o });
const story = (o: Record<string, unknown> = {}) => ({ sentence: "", what: "", broke: [], different: [], closeup: null, each: {}, ...o });
const texts = (pg: Page, sel: string) => pg.$$eval(sel, (els) => els.map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim()));

const STEPS = [
  { n: 1, intent: "Sign in as Maya", result: "pass", note: "Signed in", t: 0, tEnd: 2600 },
  { n: 2, intent: "Open Bookings", result: "fail", note: "Only 4 coming up: the new booking is missing", t: 3000, tEnd: 4200 },
];
const MARK = { n: 2, t: 3000, tEnd: 4200, kind: "fail", words: "Only 4 coming up: the new booking is missing.", boxes: [{ x: 0.2, y: 0.3, width: 0.35, height: 0.12 }] };

test("Watch it opens on the step that broke, stops there with what is wrong boxed and said, and never goes on by itself", { timeout: 60_000 }, async () => {
  const J = { project: "p", projects: [], journeys: [{ name: "book" }, { name: "next" }], run: [row("book", { status: "failed", failAt: 2, session: "s1", mark: MARK }), row("next", { session: "s2" })], story: story({ broke: ["book"] }), status: "" };
  const w = await windowOn(J, { sessions: { s1: { video: "v.webm", steps: STEPS }, s2: { video: "v.webm", steps: STEPS } } });
  await w.pg.goto("http://p.test/watch/run#1");
  await w.pg.waitForSelector("#vid");
  // The sign-in is one quiet line; the step that broke is its own.
  assert.deepEqual(await texts(w.pg, "#rsteps .row.step .t"), ["Signed in", "Open BookingsOnly 4 coming up: the new booking is missing"]);
  // It opens a moment before the step that broke, not at 0:00.
  await w.pg.waitForFunction(`window.__seeks.length > 0`);
  assert.ok((await w.pg.evaluate(`window.__seeks[0]`) as number) >= 1.7 && (await w.pg.evaluate(`window.__seeks[0]`) as number) < 3, "it starts a moment before the problem, not at 0:00");
  // It stops at the step's result: the box, the reason on it, the rest dimmed.
  await w.pg.waitForSelector(".mk-layer.on", { timeout: 10_000 });
  assert.equal(await w.pg.evaluate(`document.getElementById("vid").paused`), true);
  assert.equal(await w.pg.textContent(".mk-say"), "Only 4 coming up: the new booking is missing.");
  assert.equal(await w.pg.locator(".mk-box.first").count(), 1);
  assert.match(await w.pg.$eval(".mk-box.first", (e) => getComputedStyle(e).boxShadow), /rgba\(22, 23, 19, 0\.34\)/, "the rest of the frame dims");
  // It waits for the person: no countdown, no next test.
  await w.pg.waitForTimeout(3500);
  assert.equal(new URL(w.pg.url()).hash, "#1");
  assert.equal(await w.pg.locator("#upnext.soon").count(), 0);
  // Play goes on, and the mark goes.
  await w.pg.click(".pl-pp");
  await w.pg.waitForFunction(`!document.querySelector(".mk-layer.on")`);
  // At the end of a test that broke, it still does not go on by itself.
  await w.pg.waitForFunction(`!!document.getElementById("vid")?.ended`, null, { timeout: 15_000 });
  await w.pg.waitForTimeout(3000);
  assert.equal(new URL(w.pg.url()).hash, "#1", "never past a problem by itself");
  // The folded sign-in plays from the start when pressed.
  await w.pg.click("#rsteps .row.step.fold");
  assert.equal(await w.pg.evaluate(`window.__seeks.at(-1)`), 0, "the folded sign-in plays from the start");
  await w.close();
});

test("on a phone, the stop zooms to the part that matters", { timeout: 60_000 }, async () => {
  const J = { project: "p", projects: [], journeys: [{ name: "book" }], run: [row("book", { status: "failed", failAt: 2, session: "s1", mark: MARK })], story: story({ broke: ["book"] }), status: "" };
  const w = await windowOn(J, { width: 390, sessions: { s1: { video: "v.webm", steps: STEPS } } });
  await w.pg.goto("http://p.test/watch/run#1");
  await w.pg.waitForSelector(".mk-layer.on", { timeout: 10_000 });
  const t = await w.pg.$eval("#vid", (e) => getComputedStyle(e).transform);
  assert.match(t, /^matrix\((\d+(\.\d+)?), 0, 0, \1,/, `zoomed in: ${t}`);
  assert.ok(Number(/^matrix\(([\d.]+)/.exec(t)![1]) > 1.2);
  await w.close();
});

test("a passing test opens past its sign-in and goes on to the next by itself", { timeout: 60_000 }, async () => {
  const pass = STEPS.map((s) => ({ ...s, result: "pass", note: "" }));
  const J = { project: "p", projects: [], journeys: [{ name: "a" }, { name: "b" }], run: [row("a", { session: "s1" }), row("b", { session: "s2" })], story: story(), status: "" };
  const w = await windowOn(J, { sessions: { s1: { video: "v.webm", steps: pass }, s2: { video: "v.webm", steps: pass } } });
  await w.pg.goto("http://p.test/watch/run#1");
  await w.pg.waitForSelector("#vid");
  await w.pg.waitForFunction(`window.__seeks.length > 0`);
  assert.ok((await w.pg.evaluate(`window.__seeks[0]`) as number) >= 2.5, "past the sign-in");
  assert.equal(await w.pg.locator(".mk-layer.on").count(), 0);
  await w.pg.waitForFunction(`location.hash === "#2"`, null, { timeout: 25_000 });
  await w.close();
});

test("a run kept as pictures: about four seconds each, the press each step made, and it stops on the picture that broke", { timeout: 60_000 }, async () => {
  const steps = [
    { n: 1, intent: "Open Rooms", result: "pass", note: "", t: 0, tEnd: 900, screenshot: "shots/step-01.jpg" },
    { n: 2, intent: "Press 6+", result: "pass", note: "", t: 1000, tEnd: 1900, screenshot: "shots/step-02.jpg", acts: [{ kind: "click", x: 0.4, y: 0.25, box: { x: 0.38, y: 0.22, width: 0.05, height: 0.06 }, url: "http://x/rooms", t: 1200 }] },
    { n: 3, intent: "See two rooms", result: "fail", note: "Only one room", t: 2000, tEnd: 2900, screenshot: "shots/step-03.jpg" },
  ];
  const mark = { n: 3, t: 2000, tEnd: 2900, kind: "fail", words: "Only one room.", boxes: [{ x: 0.1, y: 0.4, width: 0.5, height: 0.1 }] };
  const J = { project: "p", projects: [], journeys: [{ name: "a" }, { name: "b" }], run: [row("a", { session: "s1", status: "failed", failAt: 3, mark }), row("b", { session: "s2" })], story: story({ broke: ["a"] }), status: "" };
  const w = await windowOn(J, { sessions: { s1: { video: null, steps }, s2: { video: null, steps } } });
  await w.pg.goto("http://p.test/watch/run#1");
  await w.pg.waitForSelector("#still");
  // It opens on the picture that broke, marked, and waits.
  await w.pg.waitForSelector(".mk-layer.on");
  assert.equal(await w.pg.textContent("#stillcap"), "Step 3 of 3: See two rooms · broke here");
  assert.equal(await w.pg.textContent(".mk-say"), "Only one room.");
  assert.equal(await w.pg.getAttribute("#stillpp", "aria-label"), "Play");
  await w.pg.waitForTimeout(5000);
  assert.equal(new URL(w.pg.url()).hash, "#1");
  // The first picture, then play: the next step's press shows where it was, then about four seconds on, the next.
  await w.pg.click("#rsteps [data-n='1']");
  assert.equal(await w.pg.locator(".mk-layer.on").count(), 0);
  await w.pg.click("#stillpp");
  const t0 = Date.now();
  // Retake's motion: the arrow comes in, glides to the control and presses it there.
  await w.pg.waitForSelector(".mk-layer .scursor.on", { timeout: 3000 });
  await w.pg.waitForSelector(".mk-layer .scursor.click", { timeout: 3000 });
  const left = await w.pg.$eval(".mk-layer .scursor", (e) => parseFloat((e as HTMLElement).style.left));
  const W = await w.pg.$eval("#stage", (e) => e.clientWidth);
  assert.ok(Math.abs(left / W - 0.4) < 0.05, `the press is where it was recorded (${left}/${W})`);
  await w.pg.waitForSelector(".mk-layer .acted", { timeout: 1000 });
  await w.pg.waitForTimeout(Math.max(0, 3700 - (Date.now() - t0)));
  assert.equal(await w.pg.textContent("#stillcap"), "Step 1 of 3: Open Rooms", "still on it after 3.7 s");
  await w.pg.waitForFunction(`document.getElementById("stillcap").textContent.startsWith("Step 2 of 3")`, null, { timeout: 3000 });
  await w.close();
});

test("the project screen: through a run the problem stays the sentence; nothing needing you has no big 0; Check again is a button; an outage's cards say they couldn't start; each fix by its own time", { timeout: 60_000 }, async () => {
  const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const t1 = new Date(ago(10)), t2 = new Date(ago(3));
  const fixedJ = { project: "p", projects: [], journeys: [{ name: "a" }, { name: "b" }], status: "Checked today at 10:00 · no regular check set up", checking: null, story: story(), outage: null,
    run: [row("a", { fixed: { since: t1.toISOString(), at: hm(t1) } }), row("b", { fixed: { since: t2.toISOString(), at: hm(t2) } })] };
  let w = await windowOn(fixedJ);
  await w.pg.goto("http://p.test/watch");
  await w.pg.waitForSelector(".home");
  assert.equal(await w.pg.locator(".ins-big").count(), 0, "no giant 0");
  assert.equal(await w.pg.textContent(".ins-none"), "Nothing needs you");
  // Several fixed: one plain line, how many and the last; the names are on the cards.
  assert.deepEqual(await texts(w.pg, ".card .ct"), [`✓Fixed: 2 tests pass again, the last at ${hm(t2)}.`]);
  assert.deepEqual(await texts(w.pg, ".tcard .s"), [`Fixed at ${hm(t1)}`, `Fixed at ${hm(t2)}`]);
  assert.equal(await w.pg.getAttribute("[data-checkagain]", "class"), "rt-btn", "a real button, quiet");
  await w.close();

  // Back after an outage: nothing was fixed, and it is never called a fix.
  const backJ = { ...fixedJ, appName: "Larkspur", run: [row("a", { fixed: { since: t1.toISOString(), at: hm(t1), recovered: true } }), row("b", { fixed: { since: t2.toISOString(), at: hm(t2), recovered: true } })] };
  w = await windowOn(backJ);
  await w.pg.goto("http://p.test/watch");
  await w.pg.waitForSelector(".home");
  assert.deepEqual(await texts(w.pg, ".card .ct"), ["✓Larkspur is running again: all 2 pass."]);
  assert.deepEqual(await texts(w.pg, ".tcard .s"), [`Passes again at ${hm(t1)}`, `Passes again at ${hm(t2)}`]);
  assert.ok(!(await w.pg.textContent("#app"))!.includes("Fixed"));
  await w.close();

  const down = (n: string) => row(n, { status: "failed", failAt: 1, pic: { src: "/watch-files/s/shots/x.jpg", width: 10, height: 6, boxes: [], mark: "fail" }, video: "/watch-files/s/v.webm",
    lastGood: n === "b" ? { src: "/watch-files/s0/shots/good.jpg", width: 10, height: 6, boxes: [], mark: null } : null });
  const outJ = { project: "p", projects: [], journeys: [{ name: "a" }, { name: "b" }], status: "Checked today at 10:00 · no regular check set up", story: story({ broke: ["a", "b"] }),
    outage: { broke: "The app wasn’t running at shop.test, so no test could start.", host: "shop.test", names: ["a", "b"] }, run: [down("a"), down("b")],
    checking: { n: 1, total: 2, title: "a", current: "a", names: ["a", "b"], startedAt: ago(0) } };
  w = await windowOn(outJ);
  await w.pg.goto("http://p.test/watch");
  await w.pg.waitForSelector(".home");
  // During a run: the sentence is still what leads, with the run's progress under it.
  assert.deepEqual(await texts(w.pg, ".ins.has-problem .card .ct"), ["The app wasn’t running at shop.test, so no test could start."]);
  assert.equal(await w.pg.locator(".ins-big").count(), 0);
  assert.equal(await w.pg.locator(".ins-what-now").count(), 1);
  // The test it stopped and is not checking now: no blank picture, and the true words.
  assert.equal(await w.pg.textContent('.tcard[data-journey="b"] .s'), "Waiting · last time: not checked, 8 s");
  assert.deepEqual(await w.pg.$$eval('.tcard[data-journey="b"] img', (els) => els.map((e) => e.getAttribute("src"))), ["/watch-files/s0/shots/good.jpg"], "its last good picture, never the blank frame");
  assert.equal(await w.pg.$eval('.tcard[data-journey="b"] .tframe', (e) => e.classList.contains("dim")), true, "dimmed");
  assert.deepEqual(await texts(w.pg, ".ins-reads:not(.one) dt"), ["Passed", "Not checked", "Look different"], "they did not break: they were not checked");
  assert.equal(await w.pg.getAttribute('.tcard[data-journey="b"]', "data-video"), null);
  await w.close();
});

test("Activity: what is fixed is history, once per test; nothing says what a row already shows; a run is counted as the project screen counts it", { timeout: 60_000 }, async () => {
  const at = (m: number) => ago(m);
  const req = (r: string, sent: number) => ({ session: "s1", request: r, journey: "book", passesAgain: true, sessionTitle: "Your bookings", what: "“Your bookings” failed at “Open Bookings”", state: "fixed", times: [at(sent), null, null, at(2)], pr: null, pic: null, href: `/watch/request?s=s1&r=${r}` });
  const sessions = ["a", "b", "c", "d"].map((j, i) => ({ id: `x${i}`, title: j, journey: j, startedAt: at(5), endedAt: at(4), steps: 2, passed: 2, failed: i === 3 ? 1 : 0, byHand: false, live: false, status: i === 3 ? "failed" : i === 2 ? "changed" : "unchanged" }));
  const J = { project: "p", projects: [], journeys: [], run: [row("book")], story: story(), status: "" };
  const w = await windowOn(J, { activity: { requests: [req("fix-request", 20), req("fix-request-2", 10)], sessions } });
  await w.pg.goto("http://p.test/watch/activity");
  await w.pg.waitForSelector(".act");
  assert.ok(!(await texts(w.pg, ".gh span")).includes("In progress"), "nothing still open");
  assert.ok(!(await w.pg.textContent(".act"))!.includes("each request on one line"));
  const rows = await texts(w.pg, ".rows .row .t");
  assert.equal(rows.filter((t) => t.startsWith("Fixed:")).length, 1, `one fixed line for the test: ${rows.join(" | ")}`);
  assert.ok(rows.includes("Fixed: “Your bookings” passes again"));
  assert.ok(rows.includes("The run: 2 passed, 1 looks different, 1 broke"), rows.join(" | "));
  await w.close();
});

// ---------- the recording itself ----------

test("the recorded cursor is Gold, and every press dips it and rings bold and amber under it", { timeout: 60_000 }, async () => {
  const pg = await browser.newPage();
  await pg.setContent(`<button id="go" style="margin:80px">Go</button>`);
  await pg.evaluate(CURSOR_SCRIPT);
  await pg.mouse.move(100, 100);
  await pg.waitForFunction(() => { const i = document.querySelector('[data-retake="cursor"] img') as HTMLImageElement | null; return !!i && i.complete && i.naturalWidth > 0; });
  const arrow = await pg.$eval('[data-retake="cursor"] img', (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), (e as HTMLImageElement).src.slice(0, 22)]; });
  assert.deepEqual(arrow, [32, 32, "data:image/png;base64,"], "assets/cursor-arrow.png, 32 px square");
  await pg.mouse.down();
  const ring = await pg.$$eval('[data-retake="cursor"]', (els) => els.map((e) => { const s = getComputedStyle(e); return [s.borderTopColor, s.borderTopWidth, s.width, Number(s.zIndex)]; }).find((c) => String(c[0]).includes("232, 176, 75")));
  assert.deepEqual(ring, ["rgb(232, 176, 75)", "4px", "38px", 2147483646], "a bold amber ring at the press, under the arrow");
  await pg.waitForTimeout(120);
  const shown = await pg.$$eval('[data-retake="cursor"]', (els) => els.filter((e) => getComputedStyle(e).borderTopColor.includes("232, 176, 75")).map((e) => Number(getComputedStyle(e).opacity)));
  assert.ok(shown.length === 1 && shown[0] > 0.9, `the ring is showing while it holds (${shown})`);
  await pg.mouse.up();
  await pg.close();
});

test("every recording masks the sign-in's fields the same way", () => {
  for (const sel of ['input[type="password"]', 'input[type="email"]', 'input[autocomplete="username"]']) assert.ok(SIGN_IN_FIELDS.includes(sel), sel);
});

test("a number that is part of what a thing is (a room's seats) is never a counter; a count beside a link is", () => {
  const line = (i: number, text: string, tag: string, menu = true) => ({ i, text, menu, box: { x: 0, y: i * 0.05, width: 0.2, height: 0.04 }, item: { box: { x: 0, y: i * 0.05, width: 0.2, height: 0.04 }, tag, menu: menu ? 0 : undefined } });
  const step = (lines: ReturnType<typeof line>[]): SpotStep => ({ journey: "rooms", title: "Rooms", session: "s", dir: "/nowhere", snap: { n: 1, scenario: null, intent: "Open Rooms", result: "pass", url: "http://x/rooms", text: lines.map((l) => l.text), shot: null, masks: [], width: 1000, height: 625, t: 0, tEnd: 1 } as never, page: "x/rooms", lines: lines as never, changed: true });
  const kinds = (s: SpotStep) => spot(fs.mkdtempSync(path.join(os.tmpdir(), "retake-spot-")), ["rooms"], { steps: [s] }).findings.map((f) => f.kind);
  assert.ok(!kinds(step([line(0, "Seats", "span"), line(1, "8", "span")])).includes("counters"), "Seats 8 is the room's size");
  assert.ok(!kinds(step([line(0, "Seats", "a"), line(1, "8", "span")])).includes("counters"), "a measure, even as a link");
  assert.ok(kinds(step([line(0, "Inbox", "a"), line(1, "3", "span")])).includes("counters"), "Inbox 3 is a counter");
});

test("each press is recorded with where it was (near the lower right of what it pressed), what it was on, when, and how far the page was scrolled; each step's picture with its scroll", { timeout: 60_000 }, async () => {
  const { startWatch } = await import("../src/watch.js");
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "retake-acts-"));
  const page = await browser.newPage({ viewport: { width: 800, height: 400 } });
  try {
    const w = await startWatch(page, { title: "Long page", ui: "http://127.0.0.1:9", out });
    // A page it navigates to, as a journey's are: the recording's scripts are in it from its first paint.
    await page.goto("data:text/html," + encodeURIComponent(`<body style="margin:0"><div style="height:1200px"></div><button id="go" style="display:block;margin-left:100px;width:200px;height:40px" onclick="this.textContent='done'">Go</button><div style="height:800px"></div></body>`));
    await page.evaluate(() => scrollTo(0, 1000));
    await w.step("Press Go", "It says done");
    await page.click("#go");
    await w.result((await page.textContent("#go")) === "done", "done");
    const { dir } = await w.end();
    const steps = JSON.parse(fs.readFileSync(path.join(dir, "steps.json"), "utf8"));
    const act = steps[0].acts?.[0];
    assert.ok(act, JSON.stringify(steps[0]));
    assert.equal(act.kind, "click");
    // Pressed near its lower right (Gold's aim, src/cursor.ts), so the tip leaves "Go" readable.
    assert.ok(Math.abs(act.x - (100 + 200 - 12) / 800) < 0.01, `x ${act.x}`);
    const btnTop = await page.$eval("#go", (e) => e.getBoundingClientRect().top);
    assert.ok(Math.abs(act.y - (btnTop + 0.78 * 40) / 400) < 0.01, `y ${act.y}, in the viewport at the press`);
    assert.deepEqual(act.scroll, { x: 0, y: 2.5 }, "1000 px down a 400 px viewport");
    assert.ok(act.box && Math.abs(act.box.width - 200 / 800) < 0.01, "the box of the control pressed");
    assert.ok(typeof act.t === "number" && act.t >= steps[0].t && act.t <= (steps[0].tEnd ?? Infinity), "when, on the video's clock, inside its step");
    assert.deepEqual(steps[0].scroll, { x: 0, y: 2.5 }, "the step's picture, with how far it was scrolled");
  } finally { await page.close(); }
});

test("the window tells a test fixed from a test that passes again only because the app is back, from the failed run's own record", async () => {
  const { watchRoutes } = await import("../src/ui/watch-routes.js");
  const http = await import("node:http");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-fixed-"));
  fs.mkdirSync(path.join(root, "watch", "shop"), { recursive: true });
  fs.writeFileSync(path.join(root, "watch", "shop", "project.json"), JSON.stringify({ name: "Shop" }));
  const runOf = (name: string, why: { error?: string; note?: string }) => {
    fs.writeFileSync(path.join(root, "watch", "shop", `${name}.mjs`), `export const title = ${JSON.stringify(name)};\nexport const url = "http://shop.test";\nexport default async () => {};\n`);
    const state = path.join(root, "watch", ".journeys", name);
    fs.mkdirSync(state, { recursive: true });
    const lines: string[] = [];
    let last: Record<string, unknown> = {};
    for (const [i, status] of (["unchanged", "failed", "unchanged"] as const).entries()) {
      const at = new Date(Date.now() - (3 - i) * 60_000).toISOString(), session = `${name}-s${i}`, dir = path.join(root, "outputs", "watch", session);
      fs.mkdirSync(dir, { recursive: true });
      const rec = { journey: name, title: name, at, session, dir, status, scheduled: false, error: status === "failed" ? why.error ?? null : null, steps: 1, changes: [] };
      fs.writeFileSync(path.join(dir, "journey.json"), JSON.stringify(rec));
      fs.writeFileSync(path.join(dir, "steps.json"), JSON.stringify([{ n: 1, intent: "Open it", expect: "It opens", result: status === "failed" ? "fail" : "pass", note: status === "failed" ? why.note ?? "" : "", t: 0, tEnd: 10, url: "http://shop.test/", screenshot: null }]));
      lines.push(JSON.stringify({ at, session, dir, status, scheduled: false }));
      last = rec;
    }
    fs.writeFileSync(path.join(state, "runs.jsonl"), lines.join("\n") + "\n");
    fs.writeFileSync(path.join(state, "last.json"), JSON.stringify(last));
  };
  runOf("back", { error: "page.goto: net::ERR_CONNECTION_REFUSED at http://shop.test/", note: "page.goto: net::ERR_CONNECTION_REFUSED at http://shop.test/" });
  runOf("mended", { note: "No table" });
  const routes = watchRoutes({ root, outRoot: () => path.join(root, "outputs"), token: "t", activity: () => {} });
  let body = "";
  const res = { headersSent: false, writeHead: () => {}, end: (b?: string) => { body = b ?? ""; } } as unknown as import("node:http").ServerResponse;
  const u = new URL("http://x/api/watch/journeys?project=shop");
  await routes.handleApi({ method: "GET" } as InstanceType<typeof http.IncomingMessage>, res, u, u.pathname, async () => "");
  const J = JSON.parse(body) as { run: { name: string; fixed: { recovered: boolean } | null }[]; appName: string | null };
  const by = Object.fromEntries(J.run.map((x) => [x.name, x.fixed]));
  assert.equal(by.back?.recovered, true, "it only failed because the app was down: back, not fixed");
  assert.equal(by.mended?.recovered, false, "it failed for its own reason and passes again: fixed");
  assert.equal(J.appName, "Shop");
});

test("a request is answered by the first pass after it was saved, even if a later outage stopped the test again", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-answered-"));
  const d = path.join(root, "watch", ".journeys", "book");
  fs.mkdirSync(d, { recursive: true });
  const run = (at: string, status: string) => JSON.stringify({ at, session: at, dir: "", status, scheduled: false });
  fs.writeFileSync(path.join(d, "runs.jsonl"), [run("2026-12-28T10:00:00Z", "failed"), run("2026-12-28T10:20:00Z", "unchanged"), run("2026-12-28T11:00:00Z", "failed")].join("\n") + "\n");
  assert.equal(passedAfter(root, "book", "2026-12-28T10:05:00Z"), "2026-12-28T10:20:00Z");
  assert.equal(passedAfter(root, "book", "2026-12-28T10:30:00Z"), null, "saved after its last pass: still open");
});

// ---------- the second review: no flicker, a ring that never jumps, how it got there ----------

test("opening Watch it shows the moment's still, never “No video” while the video loads, and no play icon while it starts by itself; “No video” only when the video cannot be had", { timeout: 60_000 }, async () => {
  const J = { project: "p", projects: [], journeys: [{ name: "book" }], run: [row("book", { status: "failed", failAt: 2, session: "s1", mark: MARK, pic: { src: "/watch-files/s1/shots/step-02.jpg", width: 10, height: 6, boxes: [], mark: "fail" } })], story: story({ broke: ["book"] }), status: "" };
  const steps = STEPS.map((y) => ({ ...y, screenshot: `shots/step-0${y.n}.jpg` }));
  const w = await windowOn(J, { sessions: { s1: { video: "v.webm", steps } } });
  // Slow to arrive, as a real one can be.
  await w.pg.route("http://p.test/**/*.webm", async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); return r.fulfill({ contentType: "video/webm", body: fs.readFileSync(VIDEO) }); });
  await w.pg.goto("http://p.test/watch/run#1");
  await w.pg.waitForSelector("#stage");
  assert.equal(await w.pg.locator("#stage .empty").count(), 0, "never “No video” while it loads");
  await w.pg.waitForSelector("#vid");
  // The kept screen of the step before where it opens (its result), at once, never the end first.
  assert.equal(await w.pg.getAttribute("#poster", "src"), "/watch-files/s1/snapshots/step-01.png");
  assert.equal(await w.pg.$eval("#stage", (e) => e.classList.contains("starting")), true);
  assert.equal(await w.pg.locator(".pl-big:visible").count(), 0, "no play icon while it starts by itself");
  await w.close();

  const gone = await windowOn(J, { sessions: { s1: { video: "missing.webm", steps } } });
  await gone.pg.route("http://p.test/**/missing.webm", (r) => r.fulfill({ status: 404, body: "" }));
  await gone.pg.goto("http://p.test/watch/run#1");
  await gone.pg.waitForSelector("#stage .empty", { timeout: 10_000 });
  assert.equal(await gone.pg.textContent("#stage .empty"), "No video for this one.");
  await gone.close();
});

test("it opens two steps before the problem (the sign-in still folded), and nothing holds before it starts to play", { timeout: 60_000 }, async () => {
  const steps = [
    { n: 1, intent: "Sign in", result: "pass", note: "", t: 0, tEnd: 1500 },
    { n: 2, intent: "Open Rooms", result: "pass", note: "", t: 1800, tEnd: 2600 },
    { n: 3, intent: "Open Juniper", result: "pass", note: "", t: 3000, tEnd: 3800 },
    { n: 4, intent: "Press Book", result: "pass", note: "", t: 4200, tEnd: 5000 },
    { n: 5, intent: "Save", result: "pass", note: "", t: 5400, tEnd: 6200 },
  ];
  const mark = { n: 5, t: 5400, tEnd: 6200, kind: "chg", words: "“Included” now reads “£40”.", boxes: [{ x: 0.5, y: 0.5, width: 0.1, height: 0.05 }] };
  const J = { project: "p", projects: [], journeys: [{ name: "book" }], run: [row("book", { status: "changed", session: "s1", mark })], story: story({ different: ["book"] }), status: "" };
  const w = await windowOn(J, { sessions: { s1: { video: "v.webm", steps } } });
  await w.pg.goto("http://p.test/watch/run#1");
  await w.pg.waitForFunction(`window.__seeks.length > 0`);
  assert.equal(await w.pg.evaluate(`window.__seeks[0]`), 2.7, "Open Juniper's start, a moment before: two steps before Save");
  assert.equal(await w.pg.evaluate(`document.querySelector("#rsteps .row.step.fold .t").textContent`), "Signed in");
  await w.close();
});

test("on a phone: the camera follows the action a little in, and the problem's box is drawn only once the zoom has settled, with a thin line that clears the heading above it", { timeout: 60_000 }, async () => {
  const heading = { x: 0.1, y: 0.2, width: 0.3, height: 0.06 };
  const marked = { x: 0.1, y: 0.268, width: 0.35, height: 0.04 };
  const mark = { ...MARK, boxes: [marked], lines: [heading, marked] };
  const J = { project: "p", projects: [], journeys: [{ name: "book" }], run: [row("book", { status: "failed", failAt: 2, session: "s1", mark })], story: story({ broke: ["book"] }), status: "" };
  const w = await windowOn(J, { width: 390, sessions: { s1: { video: "v.webm", steps: STEPS } } });
  await w.pg.goto("http://p.test/watch/run#1");
  await w.pg.waitForSelector("#vid");
  assert.match(await w.pg.$eval("#vid", (e) => (e as HTMLElement).style.transform), /scale\(1\.35\)/, "a gentle camera while it plays");
  await w.pg.waitForSelector(".mk-layer.on", { timeout: 10_000 });
  assert.equal(await w.pg.locator(".mk-box").count(), 0, "no box while the camera moves");
  await w.pg.waitForSelector(".mk-box", { timeout: 2000 });
  assert.match(await w.pg.$eval("#vid", (e) => (e as HTMLElement).style.transform), /scale\((?!1\.35\))[\d.]+\)/, "zoomed further on the problem");
  // Retake's focus brackets, thin whatever the zoom; measured once they have locked on.
  await w.pg.waitForTimeout(200);
  assert.match(await w.pg.$eval(".mk-box", (e) => getComputedStyle(e).backgroundSize), /^min\(12px, 34%\) 2px, 2px min\(12px, 34%\)|2px/, "thin corner brackets, whatever the zoom");
  assert.equal(await w.pg.$eval(".mk-box", (e) => e.classList.contains("rm-focus")), true);
  // The heading's bottom, on the screen through the same camera, is above the ring.
  const ringTop = await w.pg.$eval(".mk-box", (e) => e.getBoundingClientRect().top);
  const headBottom = await w.pg.evaluate(`(() => { const v = document.getElementById("vid"), s = document.getElementById("stage"), r = s.getBoundingClientRect();
    const k = Math.min(r.width / v.videoWidth, r.height / v.videoHeight), fy = (r.height - v.videoHeight * k) / 2, m = new DOMMatrix(getComputedStyle(v).transform);
    return r.top + (fy + ${heading.y + heading.height} * v.videoHeight * k) * m.a + m.f; })()`) as number;
  assert.ok(ringTop >= headBottom - 0.5, `the ring (${ringTop}) clears the heading (${headBottom})`);
  assert.equal(await w.pg.locator(".mk-foot").count(), 1, "the sentence, its own size");
  assert.equal(await w.pg.locator("#stage .mk-foot").count(), 0, "under the picture, outside it: it covers nothing of the app");
  await w.close();
});

test("on a laptop the sentence is placed where it covers no words", { timeout: 60_000 }, async () => {
  const rows = Array.from({ length: 6 }, (_, k) => ({ x: 0.1, y: 0.42 + k * 0.08, width: 0.8, height: 0.05 }));
  const mark = { ...MARK, boxes: [{ x: 0.1, y: 0.3, width: 0.3, height: 0.05 }], lines: [{ x: 0.1, y: 0.3, width: 0.3, height: 0.05 }, ...rows] };
  const J = { project: "p", projects: [], journeys: [{ name: "book" }], run: [row("book", { status: "failed", failAt: 2, session: "s1", mark })], story: story({ broke: ["book"] }), status: "" };
  const w = await windowOn(J, { sessions: { s1: { video: "v.webm", steps: STEPS } } });
  await w.pg.goto("http://p.test/watch/run#1");
  await w.pg.waitForSelector(".mk-layer.on .mk-say", { timeout: 10_000 });
  const clash = await w.pg.evaluate(`(() => { const v = document.getElementById("vid"), s = document.getElementById("stage"), r = s.getBoundingClientRect(), say = document.querySelector(".mk-say").getBoundingClientRect();
    const k = Math.min(r.width / v.videoWidth, r.height / v.videoHeight), fx = (r.width - v.videoWidth * k) / 2, fy = (r.height - v.videoHeight * k) / 2;
    return ${JSON.stringify(rows)}.filter(b => { const x = r.left + fx + b.x * v.videoWidth * k, y = r.top + fy + b.y * v.videoHeight * k, w = b.width * v.videoWidth * k, h = b.height * v.videoHeight * k;
      return say.left < x + w && say.right > x && say.top < y + h && say.bottom > y; }).length; })()`);
  assert.equal(clash, 0, "the label covers none of the rows");
  await w.close();
});

// ---------- the third review: never a press on a blank page; the still from the first paint ----------

test("a press plays on the screen it was made on, the recording's own still of it, for as long as the video shows a blank page after it; then the video, never sought past", { timeout: 60_000 }, async () => {
  // A video with a blank page in it, as a slow machine records one: the app, 1.2 s of white, the app again.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "retake-blank-"));
  const blank = path.join(dir, "blank.webm");
  const r = spawnSync(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=duration=3.4:size=320x200:rate=25", "-f", "lavfi", "-i", "color=white:duration=1.2:size=320x200:rate=25", "-f", "lavfi", "-i", "testsrc=duration=3.4:size=320x200:rate=25",
    "-filter_complex", "[0][1][2]concat=n=3:v=1:a=0", "-c:v", "libvpx", "-b:v", "200k", blank]);
  assert.equal(r.status, 0, String(r.stderr));
  const steps = [
    { n: 1, intent: "Open Today", result: "pass", note: "", t: 0, tEnd: 3000 },
    { n: 2, intent: "Open Rooms", result: "pass", note: "", t: 3100, tEnd: 7500, acts: [{ kind: "click", x: 0.3, y: 0.05, url: "http://x/today", t: 3400, still: "shots/press-001.jpg" }] },
  ];
  const J = { project: "p", projects: [], journeys: [{ name: "a" }, { name: "b" }], run: [row("a", { session: "s1" }), row("b", { session: "s2" })], story: story(), status: "" };
  const w = await windowOn(J, { sessions: { s1: { video: "blank.webm", steps }, s2: { video: "blank.webm", steps } } });
  await w.pg.route("http://p.test/**/blank.webm", (rt) => rt.fulfill({ contentType: "video/webm", body: fs.readFileSync(blank) }));
  await w.pg.goto("http://p.test/watch/run#1");
  await w.pg.waitForSelector("#vid");
  const seeks0 = await w.pg.evaluate(`window.__seeks.length`) as number;
  // Covered with the still from the press…
  await w.pg.waitForFunction(`(() => { const c = document.querySelector(".mk-cover"); return c && !c.hidden; })()`, null, { timeout: 15_000 });
  assert.equal(await w.pg.getAttribute(".mk-cover", "src"), "/watch-files/s1/shots/press-001.jpg");
  // The recording has its own pointer: Retake's arrow takes over only on the still, never a second one on the video.
  await w.pg.waitForSelector(".mk-layer .scursor.on", { timeout: 6000 });
  assert.equal(await w.pg.evaluate(`!document.querySelector(".mk-cover").hidden`), true, "the press shows on the screen it was made on");
  // …all through the blank part of the video…
  const seen: [number, boolean][] = [], doubled: number[] = [];
  for (let k = 0; k < 40; k++) {
    const [t, on, arrow] = await w.pg.evaluate(`[document.getElementById("vid").currentTime, !document.querySelector(".mk-cover").hidden, !!document.querySelector(".mk-layer .scursor.on")]`) as [number, boolean, boolean];
    seen.push([t, on]);
    if (arrow && !on) doubled.push(t);
    if (seen.at(-1)![0] > 5.2) break;
    await w.pg.waitForTimeout(100);
  }
  const bare = seen.filter(([t, on]) => t > 3.55 && t < 4.55 && !on);
  assert.deepEqual(bare, [], `never the blank page uncovered: ${JSON.stringify(seen)}`);
  // …then the video again, once its own frame has the app drawn.
  assert.ok(seen.some(([t, on]) => t > 4.75 && !on), `the video again after the blank: ${JSON.stringify(seen)}`);
  assert.equal(await w.pg.evaluate(`window.__seeks.length`), seeks0, "nothing was sought to skip the gap");
  assert.deepEqual(doubled, [], "Retake's arrow is never over the video, which has its own pointer");
  await w.close();
});

test("each press that opens a new page records when that page first drew", { timeout: 60_000 }, async () => {
  const { startWatch } = await import("../src/watch.js");
  const http = await import("node:http");
  const server = http.createServer((req, res) => { res.setHeader("content-type", "text/html"); res.end(req.url === "/" ? `<a id="go" href="/next" style="display:block;width:120px;height:40px">Next</a>` : `<h1>Next page</h1>`); }).listen(0, "127.0.0.1");
  await new Promise((ok) => server.once("listening", ok));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "retake-painted-"));
  const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
  try {
    const w = await startWatch(page, { title: "Painted", ui: "http://127.0.0.1:9", out });
    await page.goto(base + "/");
    await w.step("Open Next", "The next page");
    await page.click("#go");
    await page.waitForSelector("h1");
    await page.waitForTimeout(300);
    await w.result(true, "there");
    const { dir } = await w.end();
    const act = JSON.parse(fs.readFileSync(path.join(dir, "steps.json"), "utf8"))[0].acts?.[0];
    assert.ok(act, "the press is recorded");
    assert.equal(typeof act.painted, "number", JSON.stringify(act));
    assert.ok(act.painted > act.t, "the new page drew after the press");
    // The screen the press was made on, kept just before it, and the time just before the action.
    assert.match(act.still ?? "", /^shots\/press-\d{3}\.jpg$/);
    assert.ok(fs.existsSync(path.join(dir, act.still)), "the still is in the session");
    const startedAt = JSON.parse(fs.readFileSync(path.join(dir, "steps.json"), "utf8"))[0].t;
    assert.ok(act.t >= startedAt, "inside its step");
  } finally { await page.close(); server.close(); }
});

test("the opening still is there from the very first paint, before the steps arrive, and no time or controls show until the video knows its length", { timeout: 60_000 }, async () => {
  const J = { project: "p", projects: [], journeys: [{ name: "book" }], run: [row("book", { status: "failed", failAt: 2, session: "s1", mark: MARK, open: { from: 2.7, still: "/watch-files/s1/snapshots/step-01.png" } })], story: story({ broke: ["book"] }), status: "" };
  const w = await windowOn(J, { sessions: { s1: { video: "v.webm", steps: STEPS } } });
  // The steps and the video, both slow.
  await w.pg.route("http://p.test/api/watch/s1", async (r) => { await new Promise((ok) => setTimeout(ok, 1200)); return r.fulfill({ contentType: "application/json", body: JSON.stringify({ video: "v.webm", steps: STEPS }) }); });
  await w.pg.route("http://p.test/**/*.webm", async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); return r.fulfill({ contentType: "video/webm", body: fs.readFileSync(VIDEO) }); });
  await w.pg.goto("http://p.test/watch/run#1");
  await w.pg.waitForSelector("#poster");
  assert.equal(await w.pg.getAttribute("#poster", "src"), "/watch-files/s1/snapshots/step-01.png", "from the first paint");
  assert.equal(await w.pg.isVisible("#poster"), true);
  await w.pg.waitForSelector("#vid", { timeout: 5000 });
  assert.equal(await w.pg.$eval("#player", (e) => e.classList.contains("loading")), true);
  assert.equal(await w.pg.locator(".pl-ctrl:visible").count(), 0, "no 0:00 / 0:00");
  await w.pg.waitForFunction(`!document.getElementById("player").classList.contains("loading")`, null, { timeout: 10_000 });
  await w.close();
});

// ---------- the fourth review: everything on the frame actually shown ----------

test("the problem's mark waits for a frame that shows the step's result; a video whose picture stalls plays on as its pictures instead, and the mark is drawn on the true picture", { timeout: 60_000 }, async () => {
  const steps = STEPS.map((y) => ({ ...y, screenshot: `shots/step-0${y.n}.jpg` }));
  const J = { project: "p", projects: [], journeys: [{ name: "book" }], run: [row("book", { status: "failed", failAt: 2, session: "s1", mark: MARK })], story: story({ broke: ["book"] }), status: "" };
  const w = await windowOn(J, { sessions: { s1: { video: "v.webm", steps } } });
  // A browser whose decoder cannot keep up: the video's clock runs on, but no frame is ever presented.
  await w.pg.addInitScript(() => { (HTMLVideoElement.prototype as unknown as { requestVideoFrameCallback: () => number }).requestVideoFrameCallback = () => 0; });
  await w.pg.goto("http://p.test/watch/run#1");
  await w.pg.waitForSelector("#vid");
  const marked: { t: number; mark: boolean; vid: boolean }[] = [];
  for (let k = 0; k < 100; k++) {
    const r = await w.pg.evaluate(`({ t: document.getElementById("vid") ? document.getElementById("vid").currentTime : -1, mark: !!document.querySelector(".mk-layer.on"), vid: !!document.getElementById("vid") })`) as { t: number; mark: boolean; vid: boolean };
    marked.push(r);
    if (!r.vid) break;
    await w.pg.waitForTimeout(40);
  }
  assert.deepEqual(marked.filter((r) => r.vid && r.mark), [], "never a mark over a video frame that is not the result");
  // It goes on as its pictures, and the mark is drawn there, on the step's own result.
  await w.pg.waitForSelector("#still", { timeout: 10_000 });
  assert.match((await w.pg.textContent(".stillnote"))!, /could not keep up/);
  await w.pg.waitForSelector(".mk-layer.on", { timeout: 10_000 });
  assert.equal(await w.pg.textContent("#stillcap"), "Step 2 of 2: Open Bookings · broke here");
  await w.close();
});

test("on a phone the camera starts where the first press will be, set at once: nothing pans before the video plays", { timeout: 60_000 }, async () => {
  const steps = [
    { n: 1, intent: "Sign in", result: "pass", note: "", t: 0, tEnd: 1500 },
    { n: 2, intent: "Open Rooms", result: "pass", note: "", t: 2500, tEnd: 6000, acts: [{ kind: "click", x: 0.75, y: 0.35, url: "http://x/today", t: 4500 }] },
  ];
  const J = { project: "p", projects: [], journeys: [{ name: "a" }], run: [row("a", { session: "s1" })], story: story(), status: "" };
  const w = await windowOn(J, { width: 390, sessions: { s1: { video: "v.webm", steps } } });
  await w.pg.goto("http://p.test/watch/run#1");
  await w.pg.waitForSelector("#vid");
  await w.pg.waitForFunction(`(document.getElementById("vid")?.readyState ?? 0) >= 1`);
  const first = await w.pg.$eval("#vid", (e) => (e as HTMLElement).style.transform);
  assert.match(first, /scale\(1\.35\)/);
  // Aimed at the press on the right, not the middle of the page.
  const tx = Number(/translate\((-?[\d.]+)px/.exec(first)![1]);
  assert.ok(tx < -50, `the camera starts toward the first press (${first})`);
  await w.pg.waitForTimeout(700);
  assert.equal(await w.pg.$eval("#vid", (e) => (e as HTMLElement).style.transform), first, "no pan before the first press");
  await w.close();
});

test("on a phone the zoom on a press keeps the whole press in view: a tall recording keeps its left edge, a wide field fits whole", { timeout: 60_000 }, async () => {
  // A phone's recording: taller than the stage's shape, so it sits narrower than the stage, with room either side.
  const tall = path.join(path.dirname(VIDEO), "tall.webm");
  const r = spawnSync(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=duration=6:size=200x420:rate=25", "-c:v", "libvpx", "-b:v", "200k", tall]);
  assert.equal(r.status, 0, String(r.stderr));
  const at = (x: number, box?: { x: number; y: number; width: number; height: number }) => [
    { n: 1, intent: "Open", result: "pass", note: "", t: 0, tEnd: 800 },
    { n: 2, intent: "Press", result: "pass", note: "", t: 1000, tEnd: 5500, acts: [{ kind: "click", x, y: 0.5, url: "http://x/", t: 1200, ...(box ? { box } : {}) }] },
  ];
  /** Where the picture and the stage are on the screen, through the camera as it is now. */
  const edges = (pg: Page) => pg.evaluate(`(() => { const v = document.getElementById("vid"), s = document.getElementById("stage").getBoundingClientRect();
    const k = Math.min(s.width / v.videoWidth, s.height / v.videoHeight), fx = (s.width - v.videoWidth * k) / 2, m = new DOMMatrix(getComputedStyle(v).transform);
    return { left: fx * m.a + m.e, right: (fx + v.videoWidth * k) * m.a + m.e, w: s.width, fx, fw: v.videoWidth * k, k: m.a, e: m.e }; })()`) as Promise<{ left: number; right: number; w: number; fx: number; fw: number; k: number; e: number }>;
  const J = { project: "p", projects: [], journeys: [{ name: "a" }], run: [row("a", { session: "s1" })], story: story(), status: "" };
  {
    const w = await windowOn(J, { width: 390, video: tall, sessions: { s1: { video: "v.webm", steps: at(0.72) } } });
    await w.pg.goto("http://p.test/watch/run#1");
    await w.pg.waitForFunction(`(document.getElementById("vid")?.readyState ?? 0) >= 1 && /scale/.test(document.getElementById("vid").style.transform)`);
    await w.pg.waitForTimeout(2500);
    const e = await edges(w.pg);
    assert.ok(e.left >= -0.5, `the picture's left edge is in view (${JSON.stringify(e)})`);
    assert.ok(e.right <= e.w + 0.5, `and its right edge (${JSON.stringify(e)})`);
    await w.close();
  }
  {
    // A wide field pressed on a laptop's recording: it fits whole, with room round it, so the zoom is less.
    const box = { x: 0.04, y: 0.45, width: 0.9, height: 0.08 };
    const w = await windowOn(J, { width: 390, sessions: { s1: { video: "v.webm", steps: at(0.9, box) } } });
    await w.pg.goto("http://p.test/watch/run#1");
    await w.pg.waitForFunction(`(document.getElementById("vid")?.readyState ?? 0) >= 1`);
    await w.pg.waitForTimeout(2500);
    const e = await edges(w.pg);
    const l = e.fx * e.k + e.e + box.x * e.fw * e.k, rr = l + box.width * e.fw * e.k;
    assert.ok(l >= 0 && rr <= e.w, `the whole field is in view: ${l.toFixed(1)}–${rr.toFixed(1)} of ${e.w}`);
    await w.close();
  }
  {
    // A small card pressed at the picture's left edge (2 Jan review): a zoom there could not centre it and would only
    // cut away what is round it, so the camera stays out and the whole picture, with its heading, stays in view.
    const box = { x: 0.043, y: 0.53, width: 0.195, height: 0.2 };
    const w = await windowOn(J, { width: 390, sessions: { s1: { video: "v.webm", steps: at(0.12, box) } } });
    await w.pg.goto("http://p.test/watch/run#1");
    await w.pg.waitForFunction(`(document.getElementById("vid")?.readyState ?? 0) >= 1`);
    await w.pg.waitForTimeout(2500);
    const e = await edges(w.pg);
    assert.ok(e.k < 1.01, `no zoom on a press at the edge (${JSON.stringify(e)})`);
    await w.close();
  }
  // A card in the middle of the picture, under the page's heading (2 Jan review): zoomed on alone, 1.35× cut the
  // heading off while the empty foot of the page stayed in view. The heading the recording named stays in frame, and
  // a recording from before presses said what names them keeps a page's heading in view too.
  for (const said of [true, false]) {
    const box = { x: 0.4, y: 0.5, width: 0.2, height: 0.2 }, near = said ? { x: 0.06, y: 0.16, width: 0.3, height: 0.07 } : { x: 0.03, y: 0.12, width: 0.1, height: 0.045 };
    const steps = [{ n: 1, intent: "Open", result: "pass", note: "", t: 0, tEnd: 800 },
      { n: 2, intent: "Open the card", result: "pass", note: "", t: 1000, tEnd: 5500, acts: [{ kind: "click", x: 0.5, y: 0.6, url: "http://x/", t: 1200, box, ...(said ? { near } : {}) }] }];
    const w = await windowOn(J, { width: 390, sessions: { s1: { video: "v.webm", steps } } });
    await w.pg.goto("http://p.test/watch/run#1");
    await w.pg.waitForFunction(`(document.getElementById("vid")?.readyState ?? 0) >= 1`);
    await w.pg.waitForTimeout(2500);
    const seen = await w.pg.evaluate(`(() => { const v = document.getElementById("vid"), s = document.getElementById("stage").getBoundingClientRect();
      const k = Math.min(s.width / v.videoWidth, s.height / v.videoHeight), fx = (s.width - v.videoWidth * k) / 2, fy = (s.height - v.videoHeight * k) / 2;
      const m = new DOMMatrix(getComputedStyle(v).transform), fw = v.videoWidth * k, fh = v.videoHeight * k;
      const on = (b) => ({ l: (fx + b.x * fw) * m.a + m.e, t: (fy + b.y * fh) * m.d + m.f, r: (fx + (b.x + b.width) * fw) * m.a + m.e, b: (fy + (b.y + b.height) * fh) * m.d + m.f });
      return { W: s.width, H: s.height, k: m.a, head: on(${JSON.stringify(near)}), card: on(${JSON.stringify(box)}) }; })()`) as { W: number; H: number; k: number; head: Record<string, number>; card: Record<string, number> };
    const inside = (r: Record<string, number>) => r.l >= -0.5 && r.t >= -0.5 && r.r <= seen.W + 0.5 && r.b <= seen.H + 0.5;
    assert.ok(seen.k > 1.01, `it still eases in on the card (${JSON.stringify(seen)})`);
    assert.ok(inside(seen.head), `the heading above the card stays in frame (${JSON.stringify(seen)})`);
    assert.ok(inside(seen.card), `and the card itself (${JSON.stringify(seen)})`);
    await w.close();
  }
});

test("a press is sent with what names the control: its label, else its part of the page's heading, never a card's beside it", { timeout: 30_000 }, async () => {
  const { ACT_SCRIPT } = await import("../src/watch.js");
  const pg = await browser.newPage({ viewport: { width: 800, height: 600 } });
  await pg.setContent(`<body style="margin:0;font:16px sans-serif"><main style="padding:40px"><h1 style="margin:0 0 20px">Rooms</h1>
    <label for="q" style="display:block">Find a room</label><input id="q" style="width:240px;margin-bottom:24px">
    <div class="grid" style="display:grid;grid-template-columns:repeat(3,200px);gap:16px">
      ${["Oak", "Elm", "Ash", "Fir", "Yew", "Bay"].map((n) => `<a class="card" id="c-${n}" href="#" style="display:block;height:110px;border:1px solid #ccc"><h3 style="margin:8px">${n}</h3></a>`).join("")}
      <div class="card" style="height:110px;border:1px solid #ccc"><h3 style="margin:8px">Pine</h3><button id="book">Book</button></div>
    </div></main></body>`);
  await pg.evaluate(`window.__sent = []; window.__retakeAct = (a) => window.__sent.push(a);`);
  await pg.evaluate(ACT_SCRIPT);
  const text = (sel: string) => pg.evaluate(`(() => { const g = document.createRange(); g.selectNodeContents(document.querySelector(${JSON.stringify(sel)})); const b = g.getBoundingClientRect();
    return { x: b.left / innerWidth, y: b.top / innerHeight, width: b.width / innerWidth, height: b.height / innerHeight }; })()`) as Promise<{ x: number; y: number; width: number; height: number }>;
  const near = async (sel: string) => { await pg.click(sel); return (await pg.evaluate(`window.__sent.at(-1).near`)) as { x: number; y: number } | undefined; };
  const close = (a: { x: number; y: number } | undefined, b: { x: number; y: number }, what: string) => assert.ok(a && Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01, `${what}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
  // A card in the second row: the page's heading, not the title of the card above it.
  close(await near("#c-Fir"), await text("h1"), "a card is named by its part of the page's heading");
  // A field: its own label.
  close(await near("#q"), await text("label"), "a field is named by its label");
  // A button inside a card: that card's own title.
  close(await near("#book"), await text(".card:last-child h3"), "a button in a card is named by the card's title");
  await pg.close();
});
