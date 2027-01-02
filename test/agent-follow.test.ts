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
  // Its one button: the form. Show opens it over its own page; Watch keeps it in Activity.
  assert.deepEqual([follow([call({ tool: "login" })], [], { since, kind: "demo", now }).href, follow([call({ tool: "login" })], [], { since, kind: "test", now }).href], ["/demos#sign-in", "/watch/activity"]);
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
  const logins: unknown[] = [];   // the sign-ins the agent asked for (/api/logins/pending)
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
    if (u.pathname === "/api/logins/pending") return route.fulfill({ contentType: "application/json", body: JSON.stringify(logins) });
    const empty: Record<string, unknown> = { "/api/demos": [], "/api/running": { running: [] }, "/api/watch/journeys": { project: null, projects: [], journeys: [], run: [] } };
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(empty[u.pathname] ?? {}) });
  });
  return { pg, errors, clock, logins, close: () => ctx.close() };
}

// A still is taken once the moment has settled (the lock and the colour take under a second).
const shot = async (pg: Page, name: string) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await pg.waitForTimeout(1000); await pg.screenshot({ path: path.join(SHOTS, name + ".png") }); } };
const stateOf = (pg: Page, sel: string) => pg.evaluate((s) => { const l = document.querySelector(s) as HTMLElement | null; const b = l?.nextElementSibling as HTMLElement | null; return { line: !!l && !l.hidden, state: b?.classList.contains("rt-follow") ? b.dataset.state : null, text: b?.classList.contains("rt-follow") ? (b.innerText || "").replace(/\s+/g, " ").trim() : "" }; }, sel);

/** What the person sees: the follow block (on the stage or not), its words, every main button on screen, whether the
    page's own form is in sight, and how far the block sits from the middle of the window. */
// Written as the page's own script (a string), so nothing the test runner adds to functions reaches the page.
const VIEW = `(formSel) => {
  const shown = (el) => !!el && el.getClientRects().length > 0;
  const b = document.querySelector(".rt-follow");
  const r = b && b.getBoundingClientRect();
  const mains = [...document.querySelectorAll(".rt-btn.go, button.primary")].filter(shown).map((e) => (e.textContent || "").trim());
  const quiet = [...document.querySelectorAll(".rt-follow-back")].filter(shown).map((e) => (e.textContent || "").trim());
  const mark = b && b.querySelector(".rt-follow-mark").getBoundingClientRect();
  return { state: b ? b.dataset.state : null, stage: !!b && b.classList.contains("stage"), text: shown(b) ? (b.innerText || "").replace(/\\s+/g, " ").trim() : "",
    mains, quiet, form: [...document.querySelectorAll(formSel)].some(shown), off: r ? Math.abs(r.left + r.width / 2 - innerWidth / 2) : -1, mark: mark ? Math.round(mark.width) : 0,
    lock: !!b && b.classList.contains("lock"), backTop: (() => { const q = b && b.querySelector(".rt-follow-back"); return shown(q) ? Math.round(q.getBoundingClientRect().top) : -1; })() };
}`;
type View = { state: string | null; stage: boolean; text: string; mains: string[]; quiet: string[]; form: boolean; off: number; mark: number; lock: boolean; backTop: number };
const view = (pg: Page, form: string): Promise<View> => pg.evaluate(`(${VIEW})(${JSON.stringify(form)})`);

const says = {
  waiting: "Waiting for your agent Copied. Paste it into your coding agent; this page follows along once it starts. Or do it yourself",
};

for (const width of [1440, 390]) for (const dark of [false, true]) {
  test(`Show's new demo: while the agent is on it, its work is the one thing in the card's place: waiting, on it, needs you, stopped, done (${width}${dark ? ", dark" : ""})`, { timeout: 60_000 }, async () => {
    const root = tmp(), out = path.join(root, "outputs");
    const touches: Touch[] = [];
    const w = await windowOn(out, touches, { width, dark });
    const tag = `show-${width}${dark ? "-dark" : ""}`;
    const FORM = "#onboard-url, #onboard-next";
    const ctx = { demos: path.join(root, "demos") };
    const is = async (state: string) => w.pg.waitForFunction((st) => document.querySelector(".rt-follow")?.getAttribute("data-state") === st, state, { timeout: 5000 });
    try {
      await w.pg.goto("http://a.test/demos");
      await w.pg.waitForSelector("#ob-agentway .rt-ask[data-kind=demo]");
      await w.pg.waitForTimeout(600);
      assert.deepEqual(await stateOf(w.pg, "#ob-agentway .rt-ask"), { line: true, state: null, text: "" }, "before: the card, and the ask line under it");
      assert.ok((await view(w.pg, FORM)).form);
      await shot(w.pg, `${tag}-0-before`);
      // Copy: "Copied" on the button pressed, then what comes next in the card's place; the form steps back to one quiet line.
      await w.pg.click("#ob-agentway .rt-ask-copy");
      await w.pg.waitForFunction(() => document.querySelector("#ob-agentway .rt-ask-copy")?.textContent === "Copied" && !document.querySelector(".rt-follow"), null, { timeout: 2000 });   // the press is answered where it was made
      await is("waiting");
      let v = await view(w.pg, FORM);
      assert.deepEqual([v.state, v.stage, v.form], ["waiting", true, false], "the card gave its place to the wait");
      assert.equal(v.text, says.waiting);
      assert.deepEqual(v.mains, [], "nothing to press but pasting it into the agent");
      assert.deepEqual(v.quiet, ["Or do it yourself"]);
      assert.ok(v.off < 2, `centred in the column (${v.off}px off)`);
      assert.ok(v.mark >= 80, `the mark is large enough to see it close (${v.mark}px)`);
      assert.equal(await w.pg.$eval(".ob-card > .rt-follow", (b) => b === b.parentElement!.firstElementChild), true, "the card's own place, not under it");
      assert.deepEqual(await w.pg.$eval(".ob-card", (c) => { const s = getComputedStyle(c); return [s.borderTopColor, s.backgroundColor, s.boxShadow]; }), ["rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0)", "none"], "on the bare page, as Watch's: the card gives up its frame");
      await shot(w.pg, `${tag}-1-waiting`);
      // The agent's first thing: the brackets lock in, once.
      const backWaiting = v.backTop;
      touches.push({ at: Date.now(), tool: "routine" });
      await is("working");
      v = await view(w.pg, FORM);
      assert.match(v.text, /^Your agent is on it Reading how your demos should look 00:0\d Or do it yourself$/);
      assert.equal(v.backTop, backWaiting, "nothing under the mark moves while the brackets close");
      assert.ok(v.lock, "the focus lock plays");
      assert.equal(await w.pg.$eval(".rt-follow .rt-follow-mark .c", (c) => getComputedStyle(c).animationDuration), "0.5s", "slow enough to be seen");
      // The headline cross-fades, calmly: the words before fade out where they stood, then the new ones come in.
      assert.deepEqual(await w.pg.$eval(".rt-follow-say", (h) => [h.classList.contains("swap"), (h as HTMLElement).dataset.was, getComputedStyle(h).animationDuration, getComputedStyle(h, "::before").content]),
        [true, "Waiting for your agent", "0.15s", '"Waiting for your agent"']);
      // Recording, step 3 of 9.
      const c = startCall({ out, root, tool: "run", words: wordsFor("run", { name: "book-a-room" }, ctx)! });
      c.progress({ step: 3, total: 9 });
      await w.pg.waitForFunction(() => /Recording/.test((document.querySelector(".rt-follow") as HTMLElement | null)?.innerText ?? ""), null, { timeout: 5000 });
      v = await view(w.pg, FORM);
      assert.match(v.text, /^Your agent is on it Recording · step 3 of 9 00:\d\d Or do it yourself$/, "the count says what it counts");
      assert.deepEqual([v.stage, v.form, v.mains], [true, false, []], "the agent's work is the one thing on screen");
      assert.ok(await w.pg.$eval(".rt-follow-bar", (b) => !(b as HTMLElement).hidden && (b.firstChild as HTMLElement).style.width === "33%"), "the bar: 3 of 9");
      assert.ok(await w.pg.$eval("body", (b) => b.classList.contains("following")), "the live box above does not say it twice");
      await shot(w.pg, `${tag}-2-working`);
      // It needs the person: a sign-in (Show opens its form on this page).
      const login = startCall({ out, root, tool: "login", words: wordsFor("login", { url: "http://localhost:4872" }, ctx)! });
      await is("needs");
      v = await view(w.pg, FORM);
      assert.equal(v.text, "Your agent needs you Waiting for you to sign in Sign in Or do it yourself");
      assert.deepEqual([v.stage, v.form, v.mains], [true, false, ["Sign in"]], "one button: the form it waits on");
      await shot(w.pg, `${tag}-3-needs`);
      // Sign in opens the form the agent asked for over this page (again, after Not now), without a reload.
      w.logins.push({ id: "l1", url: "http://localhost:4872", site: "localhost:4872", why: "The test signs in first.", at: new Date().toISOString(), asker: "agent", area: "demos", store: "the Keychain" });
      await w.pg.evaluate(() => { (window as unknown as { __same: boolean }).__same = true; });
      await w.pg.click(".rt-follow-go");
      await w.pg.waitForSelector('[aria-labelledby="loginTitle"]', { timeout: 5000 });
      assert.equal(await w.pg.evaluate(() => (window as unknown as { __same?: boolean }).__same), true, "the page did not reload");
      await w.pg.click('.veil [data-no]');
      w.logins.length = 0;
      login.end(true);
      await w.pg.waitForTimeout(50);   // the run fails after the sign-in is done, never in the same millisecond
      // It stops: said in plain words, with one button, the card back.
      c.say("page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:4872/"); c.end(false);
      w.clock.ahead = STOPPED_AFTER_MS + 5000;
      await is("stopped");
      v = await view(w.pg, FORM);
      assert.equal(v.text, "Your agent stopped Your app didn’t answer. It wasn’t running. Do it yourself", "said by the app, never its address");
      assert.deepEqual([v.stage, v.form, v.mains, v.quiet], [true, false, ["Do it yourself"], []], "one button");
      await shot(w.pg, `${tag}-4-stopped`);
      // Done: one button to the video.
      w.clock.ahead = 0;
      const again = startCall({ out, root, tool: "run", words: wordsFor("run", { name: "book-a-room" }, ctx)! });
      again.say("Recorded a demo: Book a room", { ref: { demo: "book-a-room" } }); again.end(true);
      await is("ready");
      v = await view(w.pg, FORM);
      assert.equal(v.text, "Your demo is ready Watch it");
      assert.deepEqual([v.stage, v.form, v.mains, v.quiet], [true, false, ["Watch it"], []], "one button, nothing competing");
      assert.equal(await w.pg.$eval(".rt-follow-go", (a) => a.getAttribute("href")), "/demos#demo=book-a-room");
      await shot(w.pg, `${tag}-5-done`);
      assert.deepEqual(w.errors, []);
    } finally { await w.close(); }
  });
}

for (const width of [1440, 390]) for (const dark of [false, true]) test(`Watch's add an app: the agent's work takes Look around's place; needs you, stopped and done each hold it with one button (${width}${dark ? ", dark" : ""})`, { timeout: 60_000 }, async () => {
  const root = tmp(), out = path.join(root, "outputs");
  const w = await windowOn(out, [], { width, dark });
  const tag = `watch-${width}${dark ? "-dark" : ""}`;
  const FORM = "#u, #f button";
  const ctx = { demos: path.join(root, "demos") };
  const is = async (state: string) => w.pg.waitForFunction((st) => document.querySelector(".rt-follow")?.getAttribute("data-state") === st, state, { timeout: 5000 });
  try {
    await w.pg.goto("http://a.test/watch/add");
    await w.pg.waitForSelector("#askapp[data-kind=test]");
    await w.pg.waitForTimeout(600);
    assert.deepEqual((await view(w.pg, FORM)).mains, ["Look around"]);
    await shot(w.pg, `${tag}-0-before`);
    await w.pg.click("#askapp .rt-ask-copy");
    await is("waiting");
    let v = await view(w.pg, FORM);
    assert.deepEqual([v.state, v.stage, v.form, v.mains], ["waiting", true, false, []], "Look around stepped back");
    assert.equal(v.text, says.waiting);
    assert.ok(v.off < 2, `centred (${v.off}px off)`);
    await shot(w.pg, `${tag}-1-waiting`);
    const backWaiting = v.backTop;
    const c = startCall({ out, root, tool: "watch_suggest", words: wordsFor("watch_suggest", { url: "http://localhost:4872" }, ctx)! });
    await is("working");
    v = await view(w.pg, FORM);
    assert.match(v.text, /^Your agent is on it Looking around your app for tests 00:0\d Or do it yourself$/);
    assert.deepEqual([v.stage, v.form, v.mains, v.lock], [true, false, [], true], "the agent's work is the strongest thing on the page, not Look around");
    assert.equal(v.backTop, backWaiting, "nothing under the mark moves while the brackets close");
    await shot(w.pg, `${tag}-2-working`);
    c.say("Found 5 tests worth writing for localhost"); c.end(true);
    await is("needs");
    v = await view(w.pg, FORM);
    assert.equal(v.text, "Your agent has tests to suggest Pick the ones you want in its chat Or do it yourself");
    assert.deepEqual([v.form, v.mains], [false, []]);
    // A sign-in it waits on: the one button to the form.
    const login = startCall({ out, root, tool: "login", words: wordsFor("login", { url: "http://localhost:4872" }, ctx)! });
    await w.pg.waitForFunction(() => /sign in/.test((document.querySelector(".rt-follow") as HTMLElement | null)?.innerText ?? ""), null, { timeout: 5000 });
    v = await view(w.pg, FORM);
    assert.equal(v.text, "Your agent needs you Waiting for you to sign in Sign in Or do it yourself");
    assert.deepEqual([v.form, v.mains], [false, ["Sign in"]], "one button");
    assert.equal(await w.pg.$eval(".rt-follow-go", (a) => a.getAttribute("href")), "/watch/activity");
    await shot(w.pg, `${tag}-3-needs`);
    login.end(true);
    await w.pg.waitForTimeout(50);
    // It stops on an error: said in plain words, never a blank, and one button brings the form back.
    const f = startCall({ out, root, tool: "watch_write", words: wordsFor("watch_write", {}, ctx)! });
    f.say("page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:4872/"); f.end(false);
    w.clock.ahead = STOPPED_AFTER_MS + 5000;
    await is("stopped");
    v = await view(w.pg, FORM);
    assert.equal(v.text, "Your agent stopped Your app didn’t answer. It wasn’t running. Do it yourself", "said by the app, never its address");
    assert.deepEqual([v.form, v.mains, v.quiet], [false, ["Do it yourself"], []]);
    await shot(w.pg, `${tag}-4-stopped`);
    w.clock.ahead = 0;
    const ok = startCall({ out, root, tool: "watch_write", words: wordsFor("watch_write", {}, ctx)! });
    ok.say("Wrote 3 tests for localhost", { ref: { journeys: ["sign-in", "rooms", "book"] } }); ok.end(true);
    await is("ready");
    v = await view(w.pg, FORM);
    assert.equal(v.text, "Wrote 3 tests for localhost See the tests");
    assert.deepEqual([v.form, v.mains, v.quiet], [false, ["See the tests"], []]);
    await shot(w.pg, `${tag}-5-done`);
    assert.deepEqual(w.errors, []);
  } finally { await w.close(); }
});

test("Or do it yourself brings the card back, ready to type in, with the agent's work one small line under it, and keeps it so on a reload", { timeout: 60_000 }, async () => {
  const root = tmp(), out = path.join(root, "outputs");
  const touches: Touch[] = [];
  const w = await windowOn(out, touches, { reduced: true });
  const FORM = "#onboard-url, #onboard-next";
  try {
    await w.pg.goto("http://a.test/demos");
    await w.pg.waitForSelector("#ob-agentway .rt-ask[data-kind=demo]");
    await w.pg.click("#ob-agentway .rt-ask-copy");
    await w.pg.waitForSelector('.rt-follow[data-state="waiting"]');
    touches.push({ at: Date.now(), tool: "routine" });
    await w.pg.waitForFunction(() => document.querySelector(".rt-follow")?.getAttribute("data-state") === "working", null, { timeout: 5000 });
    // Reduced motion: the lock is simply there.
    assert.equal(await w.pg.$eval(".rt-follow .rt-follow-mark .c", (c) => getComputedStyle(c).animationName), "none");
    assert.deepEqual(await w.pg.$eval(".rt-follow-say", (h) => [getComputedStyle(h).animationName, getComputedStyle(h, "::before").content]), ["none", "none"], "the headline simply changes");
    await w.pg.click(".rt-follow-back");
    let v = await view(w.pg, FORM);
    assert.deepEqual([v.form, v.stage, v.state], [true, false, "working"], "the form is back; the agent's work is the small line");
    assert.equal(await w.pg.evaluate(() => document.activeElement?.id), "onboard-url", "ready to type in");
    assert.ok(await w.pg.$eval("#ob-agentway .rt-ask + .rt-follow", (b) => !b.classList.contains("stage")), "under the card, as before");
    assert.equal(await w.pg.$$eval(".rt-follow-off", (x) => x.length), 0, "nothing of the card left put away");
    // It needs the person while the card is theirs: its button is a plain one beside the card's own, never a second ringed one.
    const login = startCall({ out, root, tool: "login", words: wordsFor("login", { url: "http://localhost:4872" }, { demos: path.join(root, "demos") })! });
    await w.pg.waitForFunction(() => document.querySelector(".rt-follow")?.getAttribute("data-state") === "needs", null, { timeout: 5000 });
    assert.deepEqual(await w.pg.$eval(".rt-follow-go", (a) => { const s = getComputedStyle(a); return [(a as HTMLElement).innerText, s.boxShadow, s.backgroundColor === getComputedStyle(document.querySelector("#onboard-next")!).backgroundColor]; }), ["Sign in", "none", false]);
    login.end(true);
    // Kept on a reload: the person chose.
    await w.pg.reload();
    await w.pg.waitForFunction(() => document.querySelector(".rt-follow")?.getAttribute("data-state") === "working", null, { timeout: 5000 });
    v = await view(w.pg, FORM);
    assert.deepEqual([v.form, v.stage], [true, false]);
    assert.deepEqual(w.errors, []);
  } finally { await w.close(); }
});

test("every page that follows the agent gives its work the card's place: Show, Watch's add an app and how it starts, Vandal, Prototype", () => {
  assert.match(read("chat.html"), /retakeAsk\.html\(retakeAsk\.say\.demo\(''\), \{ kind: 'demo', place: '\.ob-card' \}\)/);
  assert.match(read("watch.html"), /\{ id: 'askapp', kind: 'test', place: 'parent' \}/);
  assert.match(read("watch.html"), /\{ id: 'askstart', kind: 'start', place: 'parent' \}/);
  assert.match(read("vandal.js"), /\{ id: 'askvandal', kind: 'vandal', place: 'parent' \}/);
  assert.match(read("prototype.html"), /kind: 'prototype', place: 'parent' \}/);
});

test("a card drawn afresh while the agent works (Watch's home, Vandal) never flashes back: its new copy gives the place at once", { timeout: 60_000 }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pg = await ctx.newPage();
  const errors: string[] = [];
  pg.on("pageerror", (e) => errors.push(e.message));
  let state = "idle";
  await pg.route("http://v.test/**", (route: Route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/brand.css") return route.fulfill({ contentType: "text/css", body: read("brand.css") });
    if (u.pathname === "/brand.js") return route.fulfill({ contentType: "text/javascript", body: read("brand.js") });
    if (u.pathname === "/api/agent/follow") return route.fulfill({ contentType: "application/json", body: JSON.stringify(state === "idle" ? { state, say: "", stage: "" } : { state, say: "Your agent is on it", stage: "Trying to break your app", startedAt: Date.now() - 2000 }) });
    // Vandal's start, as vandal.js draws it, drawn afresh every 150ms as its page does when it hears back.
    return route.fulfill({ contentType: "text/html", body: `<!doctype html><link rel="stylesheet" href="/brand.css"><script src="/brand.js"></script><main id="app"></main><script>
      const draw = () => { document.getElementById('app').innerHTML = '<section class="vd-idle"><p class="rt-label">Vandal</p><h1>Try to break Capture</h1><div class="vd-moves"><button class="rt-btn go" type="button">Let Vandal loose</button></div>' + retakeAsk.html(retakeAsk.say.vandal('Capture'), { id: 'askvandal', kind: 'vandal', place: 'parent' }) + '</section>'; };
      draw(); setInterval(draw, 150);
      window.__flash = 0; new MutationObserver(() => requestAnimationFrame(() => { if (document.querySelector('.vd-moves:not(.rt-follow-off)') && window.__on) window.__flash++; })).observe(document.body, { childList: true, subtree: true });
    </script>` });
  });
  try {
    await pg.goto("http://v.test/watch/vandal");
    await pg.waitForSelector("#askvandal");
    state = "working";
    await pg.waitForFunction(() => document.querySelector(".rt-follow.stage")?.getAttribute("data-state") === "working", null, { timeout: 5000 });
    await pg.evaluate(() => { (window as unknown as { __on: boolean }).__on = true; });
    await pg.waitForTimeout(1500);   // ten fresh copies of the card
    const v = await view(pg, ".vd-moves .rt-btn");
    assert.deepEqual([v.stage, v.form, v.mains, v.quiet], [true, false, [], ["Or do it yourself"]], "Let Vandal loose stepped back");
    assert.equal(await pg.evaluate(() => (window as unknown as { __flash: number }).__flash), 0, "no frame showed the card it stands in for");
    assert.equal(await pg.$$eval(".rt-follow", (x) => x.length), 1, "one, not one per copy");
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});
