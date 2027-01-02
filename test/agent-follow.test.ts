/* "Or ask your coding agent", followed (src/agent-follow.ts, brand.js retakeFollow). After Copy the line says what
   happens next and waits; once the agent does its first thing through Retake (a tool, or a `retake` command typed in
   its shell), the line gives way to one sentence, what it is doing now, how far, and a clock; then the result's one
   button, or what stopped it in plain words. The agent is simulated here the way it really reaches the window: lines
   written to its Activity (outputs/activity/agent.jsonl) and quick reads passed on as touches. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, type Browser, type Page, type Route } from "playwright";
import { startCall, wordsFor, readCalls, type Call } from "../src/activity-log.js";
import { follow, followNow, STOPPED_AFTER_MS, type Touch } from "../src/agent-follow.js";
import { toolFor } from "../src/cli-activity.js";

const UI = path.join(import.meta.dirname, "..", "src", "ui");
const read = (f: string) => fs.readFileSync(path.join(UI, f), "utf8");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "retake-follow-"));
const SHOTS = process.env.RETAKE_FOLLOW_SHOTS || "";

// ---------- what it says, for each moment ----------

const call = (o: Partial<Call> & { tool: string }): Call => ({ id: o.tool + Math.random(), startedAt: new Date(1_000_000).toISOString(), endedAt: null, what: "", line: "", ok: true, project: null, ref: {}, fold: null, progress: null, running: true, count: 1, ...o });

test("idle until the agent does something for this page; then what it is doing, how far, and the result", () => {
  const since = 500_000, now = 1_010_000;
  assert.deepEqual(follow([], [], { since, kind: "demo", now }), { state: "idle", say: "", stage: "" });
  // Something before the page was opened, long done, is not this page's.
  assert.equal(follow([call({ tool: "run", startedAt: new Date(100).toISOString(), endedAt: new Date(200).toISOString(), running: false })], [], { since, kind: "demo", now }).state, "idle");
  // A quick read that leaves no line is still heard: the agent has started.
  const t: Touch[] = [{ at: 1_000_500, tool: "routine" }];
  assert.deepEqual(follow([], t, { since, kind: "demo", now }), { state: "working", say: "Your agent is on it", stage: "Reading how your demos should look", startedAt: 1_000_500 });
  // Watch's page does not follow a demo's work, nor Show's a test's.
  assert.equal(follow([], t, { since, kind: "test", now }).state, "idle");
  assert.equal(follow([call({ tool: "watch_write" })], [], { since, kind: "demo", now }).state, "idle");
  // Recording, with how far it is.
  const rec = follow([call({ tool: "run", progress: { step: 3, total: 9, at: "" } })], t, { since, kind: "demo", now });
  assert.deepEqual([rec.state, rec.say, rec.stage, rec.step, rec.total], ["working", "Your agent is on it", "Recording", 3, 9]);
  assert.equal(follow([call({ tool: "run", progress: { label: "Rendering the video", at: "" } })], [], { since, kind: "demo", now }).stage, "Making the video");
  assert.equal(follow([call({ tool: "dry" })], [], { since, kind: "demo", now }).stage, "Trying each step");
  assert.equal(follow([call({ tool: "write_manifest" })], [], { since, kind: "demo", now }).stage, "Writing the demo’s steps");
  // Ready: the one button to it.
  const done = follow([call({ tool: "run", running: false, endedAt: new Date(1_005_000).toISOString(), ref: { demo: "book-a-room" } })], [], { since, kind: "demo", now });
  assert.deepEqual([done.state, done.say, done.href, done.button], ["ready", "Your demo is ready", "/demos#demo=book-a-room", "Watch it"]);
  // A sign-in it waits on: it needs the person.
  assert.deepEqual([follow([call({ tool: "login" })], [], { since, kind: "test", now }).state, follow([call({ tool: "login" })], [], { since, kind: "test", now }).say], ["needs", "Your agent needs you"]);
  // Watch: the suggestions are for the person to pick, in the agent's chat.
  const sug = follow([call({ tool: "watch_suggest", running: false, endedAt: new Date(1_005_000).toISOString(), line: "Found 5 tests worth writing for larkspur.test" })], [], { since, kind: "test", now });
  assert.deepEqual([sug.state, sug.stage], ["needs", "Pick the ones you want in its chat"]);
  const ran = follow([call({ tool: "watch", running: false, ok: false, endedAt: new Date(1_005_000).toISOString(), line: "Ran Watch: 3 of 4 passed", ref: { sessions: ["s1"] } })], [], { since, kind: "test", now });
  assert.deepEqual([ran.state, ran.say, ran.href, ran.button], ["ready", "Ran Watch: 3 of 4 passed", "/watch/s1", "Watch the run"], "a test that broke is a result, not the agent stopping");
});

test("a failed step is said as it is while the agent may be fixing it; quiet after it, the agent stopped, in plain words", () => {
  const since = 0, end = 1_000_000;
  const failed = [call({ tool: "dry", running: false, ok: false, endedAt: new Date(end).toISOString(), line: "page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:4482/" })];
  const soon = follow(failed, [], { since, kind: "demo", now: end + 5000 });
  assert.equal(soon.state, "working");
  assert.doesNotMatch(soon.stage, /net::|page\.goto/, "never the browser's own words");
  const later = follow(failed, [], { since, kind: "demo", now: end + STOPPED_AFTER_MS + 1000 });
  assert.equal(later.state, "stopped");
  assert.equal(later.say, "Your agent stopped");
  assert.ok(later.error && !/net::|page\.goto/.test(later.error), later.error);
});

test("the agent's shell commands are the same as its tools: the long ones a line, the quick ones a touch", () => {
  assert.deepEqual(toolFor("run", "demo", ["demos/book-a-room.yaml"], { out: "outputs" }), { tool: "run", a: { name: "book-a-room" }, dir: path.resolve("outputs", "book-a-room") });
  assert.deepEqual(toolFor("dry", "demo", ["demos/book-a-room.yaml"], {}), { tool: "dry", a: { name: "book-a-room" } });
  assert.deepEqual(toolFor("new", "demo", ["book-a-room", "localhost:4872"], {}), { tool: "draft", a: { name: "book-a-room" } });
  assert.deepEqual(toolFor("suggest", "watch", ["larkspur.test"], {}), { tool: "watch_suggest", a: { url: "larkspur.test" } });
  assert.deepEqual(toolFor("apply", "routine", ["demos/x.yaml"], {}), { touch: "routine_apply" });
  assert.deepEqual(toolFor("validate", "demo", ["demos/x.yaml"], {}), { touch: "validate" });
  assert.equal(toolFor("ui", "retake", [], {}), null, "the window itself is never the agent's work");
  assert.equal(toolFor("mcp", "retake", [], {}), null);
  // Written the way the tools write it, so Activity and the page read it back alike.
  const root = tmp(), out = path.join(root, "outputs");
  const t = toolFor("run", "demo", ["demos/book-a-room.yaml"], {}) as { tool: string; a: Record<string, unknown> };
  const c = startCall({ out, root, tool: t.tool, words: wordsFor(t.tool, t.a, { demos: path.join(root, "demos") })! });
  c.progress({ step: 2, total: 5 });
  const f = followNow(out, [], { since: Date.now() - 1000, kind: "demo" });
  assert.deepEqual([f.state, f.stage, f.step, f.total], ["working", "Recording", 2, 5]);
  c.end(true);
  assert.equal(readCalls(out)[0].running, false);
});

// ---------- the pages: Show's new demo and Watch's add an app ----------

let browser: Browser;
test.before(async () => { browser = await chromium.launch({ headless: true }); });
test.after(() => browser.close());

/** A window on made-up answers, except the one that matters: /api/agent/follow reads a real Activity on disk. */
async function windowOn(out: string, touches: Touch[], o: { width?: number; dark?: boolean; reduced?: boolean } = {}) {
  const clock = { ahead: 0 };
  const files: Record<string, [string, string]> = { "/brand.css": ["text/css", read("brand.css")], "/brand.js": ["text/javascript", read("brand.js")], "/motion.js": ["text/javascript", read("motion.js")] };
  const width = o.width ?? 1440;
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, colorScheme: o.dark ? "dark" : "light", reducedMotion: o.reduced ? "reduce" : "no-preference" });
  // A page on plain http has no clipboard in a headless browser: the one the person's window has, stood in for.
  await ctx.addInitScript({ content: `Object.defineProperty(Navigator.prototype, "clipboard", { configurable: true, get: () => ({ writeText: async () => {} }) });` });
  const pg = await ctx.newPage();
  const errors: string[] = [];
  pg.on("pageerror", (e) => errors.push(e.message));
  await pg.route("http://a.test/**", (route: Route) => {
    const u = new URL(route.request().url());
    if (files[u.pathname]) return route.fulfill({ contentType: files[u.pathname][0], body: files[u.pathname][1] });
    const page = (f: string) => route.fulfill({ contentType: "text/html", body: read(f).replace("</head>", `<script>window.__retakeToken="t"</script></head>`) });
    if (u.pathname.startsWith("/watch")) return page("watch.html");
    if (u.pathname === "/demos" || u.pathname === "/") return page("chat.html");
    if (u.pathname === "/api/agent/follow") {
      assert.equal(route.request().headers()["x-retake-token"], "t", "asked with the window's token");
      const kind = u.searchParams.get("kind") as "demo";
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(followNow(out, touches, { since: Number(u.searchParams.get("since")), kind, now: Date.now() + clock.ahead })) });
    }
    const empty: Record<string, unknown> = { "/api/demos": [], "/api/logins/pending": [], "/api/running": { running: [] }, "/api/watch/journeys": { project: null, projects: [], journeys: [], run: [] } };
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(empty[u.pathname] ?? {}) });
  });
  return { pg, errors, clock, close: () => ctx.close() };
}

const shot = async (pg: Page, name: string) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await pg.screenshot({ path: path.join(SHOTS, name + ".png") }); } };
const stateOf = (pg: Page, sel: string) => pg.evaluate((s) => { const l = document.querySelector(s) as HTMLElement | null; const b = l?.nextElementSibling as HTMLElement | null; return { line: !!l && !l.hidden, state: b?.classList.contains("rt-follow") ? b.dataset.state : null, text: b?.classList.contains("rt-follow") ? (b.innerText || "").replace(/\s+/g, " ").trim() : "" }; }, sel);

for (const width of [1440, 390]) for (const dark of [false, true]) {
  test(`Show's new demo follows the agent: copied, waiting, on it, recording 3 of 9, ready (${width}${dark ? ", dark" : ""})`, { timeout: 60_000 }, async () => {
    const root = tmp(), out = path.join(root, "outputs");
    const touches: Touch[] = [];
    const w = await windowOn(out, touches, { width, dark });
    const tag = `show-${width}${dark ? "-dark" : ""}`;
    try {
      await w.pg.goto("http://a.test/demos");
      await w.pg.waitForSelector("#ob-agentway .rt-ask[data-kind=demo]");
      await w.pg.waitForTimeout(600);
      assert.deepEqual(await stateOf(w.pg, "#ob-agentway .rt-ask"), { line: true, state: null, text: "" }, "before: the ask line alone");
      await shot(w.pg, `${tag}-0-before`);
      // Copy: what comes next, at once.
      await w.pg.click("#ob-agentway .rt-ask-copy");
      let s = await stateOf(w.pg, "#ob-agentway .rt-ask");
      assert.equal(s.state, "waiting");
      assert.ok(s.line, "the words stay, to copy again");
      assert.match(s.text, /Copied\. Paste it into your coding agent; this page follows along once it starts\./);
      assert.match(s.text, /Waiting for your agent/);
      await shot(w.pg, `${tag}-1-waiting`);
      // The agent's first thing: a quick read. The line gives way, the brackets lock in.
      touches.push({ at: Date.now(), tool: "routine" });
      await w.pg.waitForFunction(() => document.querySelector("#ob-agentway .rt-follow")?.getAttribute("data-state") === "working", null, { timeout: 5000 });
      s = await stateOf(w.pg, "#ob-agentway .rt-ask");
      assert.equal(s.line, false, "the ask line gave way");
      assert.match(s.text, /^Your agent is on it Reading how your demos should look 00:0\d$/);
      assert.ok(await w.pg.$eval("#ob-agentway .rt-follow", (b) => b.classList.contains("lock")), "the focus lock plays once");
      // Recording, step 3 of 9.
      const c = startCall({ out, root, tool: "run", words: wordsFor("run", { name: "book-a-room" }, { demos: path.join(root, "demos") })! });
      c.progress({ step: 3, total: 9 });
      await w.pg.waitForFunction(() => /Recording/.test((document.querySelector("#ob-agentway .rt-follow") as HTMLElement | null)?.innerText ?? ""), null, { timeout: 5000 });
      s = await stateOf(w.pg, "#ob-agentway .rt-ask");
      assert.match(s.text, /Your agent is on it Recording 03 \/ 09 00:\d\d/);
      assert.ok(await w.pg.$eval("#ob-agentway .rt-follow-bar", (b) => !(b as HTMLElement).hidden && (b.firstChild as HTMLElement).style.width === "33%"), "the bar: 3 of 9");
      assert.ok(await w.pg.$eval("body", (b) => b.classList.contains("following")), "the live box above does not say it twice");
      await shot(w.pg, `${tag}-2-recording`);
      // Ready: one button to the video.
      c.say("Recorded a demo: Book a room", { ref: { demo: "book-a-room" } }); c.end(true);
      await w.pg.waitForFunction(() => document.querySelector("#ob-agentway .rt-follow")?.getAttribute("data-state") === "ready", null, { timeout: 5000 });
      s = await stateOf(w.pg, "#ob-agentway .rt-ask");
      assert.equal(s.text, "Your demo is ready Watch it");
      assert.equal(await w.pg.$eval("#ob-agentway .rt-follow-go", (a) => a.getAttribute("href")), "/demos#demo=book-a-room");
      await shot(w.pg, `${tag}-3-ready`);
      assert.deepEqual(w.errors, []);
    } finally { await w.close(); }
  });
}

for (const width of [1440, 390]) test(`Watch's add an app follows the agent, and says plainly when it stopped (${width})`, { timeout: 60_000 }, async () => {
  const root = tmp(), out = path.join(root, "outputs");
  const w = await windowOn(out, [], { width });
  try {
    await w.pg.goto("http://a.test/watch/add");
    await w.pg.waitForSelector("#askapp[data-kind=test]");
    await shot(w.pg, `watch-${width}-0-before`);
    const c = startCall({ out, root, tool: "watch_suggest", words: wordsFor("watch_suggest", { url: "http://localhost:4872" }, { demos: path.join(root, "demos") })! });
    await w.pg.waitForFunction(() => document.querySelector("#askapp + .rt-follow")?.getAttribute("data-state") === "working", null, { timeout: 5000 });
    let s = await stateOf(w.pg, "#askapp");
    assert.match(s.text, /^Your agent is on it Looking around your app for tests 00:0\d$/);
    await shot(w.pg, `watch-${width}-1-working`);
    c.say("Found 5 tests worth writing for localhost"); c.end(true);
    await w.pg.waitForFunction(() => document.querySelector("#askapp + .rt-follow")?.getAttribute("data-state") === "needs", null, { timeout: 5000 });
    s = await stateOf(w.pg, "#askapp");
    assert.equal(s.text, "Your agent has tests to suggest Pick the ones you want in its chat");
    await shot(w.pg, `watch-${width}-2-pick`);
    // It stops on an error: said in plain words, never a blank.
    const f = startCall({ out, root, tool: "watch_write", words: wordsFor("watch_write", {}, { demos: path.join(root, "demos") })! });
    f.say("page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:4872/"); f.end(false);
    w.clock.ahead = STOPPED_AFTER_MS + 5000;   // and nothing more from it for a while
    await w.pg.waitForFunction(() => document.querySelector("#askapp + .rt-follow")?.getAttribute("data-state") === "stopped", null, { timeout: 5000 });
    s = await stateOf(w.pg, "#askapp");
    assert.match(s.text, /^Your agent stopped \S/);
    assert.doesNotMatch(s.text, /net::|page\.goto/);
    await shot(w.pg, `watch-${width}-3-stopped`);
    assert.deepEqual(w.errors, []);
  } finally { await w.close(); }
});
