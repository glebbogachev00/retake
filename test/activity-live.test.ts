/* Activity is what your agent is doing, live. Each tool a person would recognise leaves a line in
   outputs/activity/agent.jsonl as it is called (src/activity-log.ts): what it is doing while it runs, how far along
   the long ones are, and one plain sentence once it ends. Never a secret, never a tool's name. The window's Activity
   shows the one going on now on top, then a line per thing, grouped by sitting. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium, type Route } from "playwright";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { foldCalls, logFile, plain, readCalls, startCall, wordsFor, type Call } from "../src/activity-log.js";
import { entry } from "../src/paths.js";
import { watchRoutes } from "../src/ui/watch-routes.js";

const UI = path.join(import.meta.dirname, "..", "src", "ui");
const read = (f: string) => fs.readFileSync(path.join(UI, f), "utf8");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "retake-activity-"));
const events = (out: string) => fs.readFileSync(logFile(out), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
const TOOLS = ["write_manifest", "watch_write", "to_approve", "watch_spot", "read_manifest", "start_app", "list_demos", "watch_suggest"];

// ---------- the log ----------

test("each call is written as it happens: a start, its progress when it moved, and one end in a person's words", () => {
  const root = tmp(), out = path.join(root, "outputs");
  let t = Date.parse("2026-12-31T10:40:00Z");
  const words = wordsFor("watch", { run: "larkspur" }, { demos: path.join(root, "demos") })!;
  const c = startCall({ out, root, tool: "watch", words, now: () => t });
  assert.equal(events(out).length, 1, "the start is on disk before the work begins");
  c.progress({ step: 1, total: 4, label: "Book a room" });
  t += 300; c.progress({ step: 1, total: 4, label: "Book a room" });   // the same: not written again
  t += 300; c.progress({ step: 2, total: 4, label: "Find a room" });   // too soon after the last
  t += 2000; c.progress({ step: 3, total: 4, label: "Sign in" });
  t += 1000; c.say("Ran Watch: 3 of 4 passed", { project: "larkspur", ref: { sessions: ["s1", "s2"] } }); c.end(true);
  const evs = events(out);
  assert.deepEqual(evs.map((e) => e.e), ["start", "progress", "progress", "end"]);
  assert.equal(evs[0].what, "Running Watch");
  assert.equal(evs[3].line, "Ran Watch: 3 of 4 passed");
  const [call] = readCalls(out, { now: t });
  assert.equal(call.running, false);
  assert.equal(call.line, "Ran Watch: 3 of 4 passed");
  assert.equal(call.project, "larkspur");
  assert.deepEqual(call.ref.sessions, ["s1", "s2"]);
});

test("a call still going reads as running, with how far it is; one whose server went away reads as stopped", () => {
  const root = tmp(), out = path.join(root, "outputs");
  const c = startCall({ out, root, tool: "run", words: wordsFor("run", { name: "book-a-room" }, { demos: path.join(root, "demos") })! });
  c.progress({ step: 3, total: 9 });
  const [now] = readCalls(out);
  assert.equal(now.running, true);
  assert.equal(now.what, "Recording a demo: Book a room");
  assert.deepEqual({ step: now.progress?.step, total: now.progress?.total }, { step: 3, total: 9 });
  const [gone] = readCalls(out, { isAlive: () => false });
  assert.equal(gone.running, false);
  assert.equal(gone.line, "Recording a demo: Book a room: it stopped before it finished");
});

test("never a secret: a value from .env, a key, a token in an address or an e-mail address is taken out before it is written", () => {
  const root = tmp(), out = path.join(root, "outputs");
  fs.writeFileSync(path.join(root, ".env"), "APP_PASSWORD=hunter2-very-secret\nSTRIPE_KEY=sk_live_abcdefghijklmnop\n");
  const c = startCall({ out, root, tool: "to_approve", words: wordsFor("to_approve", { title: "Sign in as hunter2-very-secret" }, { demos: root })! });
  c.progress({ label: "Opening http://app.test/?token=abc123def&x=1 with sk_live_abcdefghijklmnop for maya@example.com" });
  c.end(true);
  const raw = fs.readFileSync(logFile(out), "utf8");
  for (const s of ["hunter2-very-secret", "sk_live_abcdefghijklmnop", "abc123def", "maya@example.com"]) assert.ok(!raw.includes(s), `${s} is not written`);
  assert.match(raw, /Sign in as •••/);
  assert.equal(plain("line\none   two"), "line one two", "one line");
  assert.ok(plain("x".repeat(400)).length <= 140, "short");
});

test("only what a person would recognise is written, in words without a tool's name or a code", () => {
  const ctx = { demos: tmp() };
  for (const t of ["ports", "read_manifest", "list_demos", "receipts", "notes", "scout", "wait_for_url", "routine", "plan", "share_comments", "look"]) assert.equal(wordsFor(t, {}, ctx), null, `${t} leaves no line`);
  assert.equal(wordsFor("watch", {}, ctx), null, "reading how the tests stand is not a thing done");
  const said = [
    wordsFor("write_manifest", { name: "book-a-room", yaml: "title: Book a room in two clicks\nurl: http://x\nsteps: []\nauth:\n  password: hunter2" }, ctx)!.line,
    wordsFor("to_approve", { title: "A calmer header" }, ctx)!.line,
    wordsFor("approvals", { wait: true }, ctx)!.what,
    wordsFor("vandal", { project: "capture" }, ctx)!.what,
    wordsFor("start_app", { dir: "/x", command: "npm run dev -- --token=abc" }, ctx)!.line,
    wordsFor("secrets", { names: ["APP_PASSWORD", "APP_USER"], why: "x" }, ctx)!.line,
  ];
  assert.deepEqual(said, ["Wrote a demo: Book a room in two clicks", "Added to Screening: A calmer header", "Waiting for your Screening decisions", "Vandal is loose in Capture", "Started your app", "Asked you for 2 values"]);
  for (const l of said) {
    assert.ok(!/[a-z]+_[a-z]+/.test(l), `no code in “${l}”`);
    for (const t of TOOLS) assert.ok(!l.includes(t), `no tool name in “${l}”`);
  }
});

test("four things laid out in Screening one after another are one line; a run going on now is never folded", () => {
  const at = (m: number) => new Date(Date.parse("2026-12-31T11:00:00Z") - m * 60_000).toISOString();
  const c = (id: string, m: number, fold: string | null, line: string, running = false): Call => ({ id, tool: "to_approve", startedAt: at(m), endedAt: running ? null : at(m), what: line, line, ok: true, project: null, ref: fold === "screening" ? { screening: [id] } : {}, fold, progress: null, running, count: 1 });
  const out = foldCalls([c("e", 0, "screening", "Added to Screening: E", true), c("d", 1, "screening", "Added to Screening: D"), c("c", 2, "screening", "Added to Screening: C"), c("b", 3, "screening", "Added to Screening: B"), c("a", 4, "screening", "Added to Screening: A"), c("w", 5, null, "Ran Watch: all 4 passed")]);
  assert.deepEqual(out.map((x) => x.line), ["Added to Screening: E", "Added 4 things to Screening", "Ran Watch: all 4 passed"]);
  assert.deepEqual(out[1].ref.screening, ["a", "b", "c", "d"]);
  assert.equal(out[1].startedAt, at(4));
});

// ---------- through Retake's own MCP server ----------

test("the MCP server writes a line per call a person would recognise, none for pure reads, and never what was typed", { timeout: 90_000 }, async () => {
  const root = tmp(), out = path.join(root, "outputs");
  fs.mkdirSync(path.join(root, "demos"), { recursive: true });
  fs.writeFileSync(path.join(root, ".env"), "APP_PASSWORD=hunter2-very-secret\n");
  const pic = path.join(root, "still.png");
  fs.writeFileSync(pic, PNG);
  const env = Object.fromEntries(Object.entries(process.env).filter((p): p is [string, string] => p[1] !== undefined));
  const client = new Client({ name: "activity-test", version: "1.0" });
  await client.connect(new StdioClientTransport({ ...entry("operator/tools"), cwd: root, stderr: "pipe",
    env: { ...env, RETAKE_ROOT: root, RETAKE_OUT: out, RETAKE_UI: "", RETAKE_SESSION: "", RETAKE_PROJECT: "", RETAKE_MODEL: "none", RETAKE_NO_UPDATE: "1" } }));
  try {
    await client.callTool({ name: "ports", arguments: {} });
    await client.callTool({ name: "list_demos", arguments: {} });
    await client.callTool({ name: "write_manifest", arguments: { name: "sign-in", yaml: "title: Sign in\nurl: http://127.0.0.1:9/\nsteps:\n  - { action: fill, selector: '#p', text: 'hunter2-very-secret' }\n" } });
    await client.callTool({ name: "read_manifest", arguments: { name: "sign-in" } });
    await client.callTool({ name: "dry", arguments: { name: "nope" } });
    await client.callTool({ name: "to_approve", arguments: { title: "A calmer header", short: "Header", what: "The line under the header is gone.", media: [{ path: pic }] } });
    await client.callTool({ name: "to_approve", arguments: { title: "Rooms say when they are free", short: "Rooms", what: "Each room says when it is free.", media: [{ path: pic }] } });
  } finally { await client.close(); }
  const raw = fs.readFileSync(logFile(out), "utf8");
  assert.ok(!raw.includes("hunter2"), "what was typed is never written");
  const evs = events(out);
  assert.deepEqual([...new Set(evs.map((e) => e.tool).filter(Boolean))], ["write_manifest", "dry", "to_approve"], "pure reads leave no line");
  const calls = readCalls(out);
  assert.deepEqual(calls.map((c) => c.line), ["Added to Screening: Rooms say when they are free", "Added to Screening: A calmer header", "Wrote a demo: Sign in"], "a refused call (no such demo) leaves no line");
  assert.deepEqual(foldCalls(calls).map((c) => c.line), ["Added 2 things to Screening", "Wrote a demo: Sign in"]);
  assert.ok(calls[0].ref.screening?.length === 1);

  // The window answers with each line's picture and where it opens.
  const routes = watchRoutes({ root, outRoot: () => out, token: "t", activity: () => {} });
  let body = "";
  const res = { headersSent: false, writeHead: () => {}, end: (b?: string) => { body = b ?? ""; } } as unknown as http.ServerResponse;
  const u = new URL("http://x/api/watch/activity");
  await routes.handleApi({ method: "GET" } as http.IncomingMessage, res, u, u.pathname, async () => "");
  const A = JSON.parse(body) as { agent: { line: string; href: string | null; pic: { src: string } | null; kind: string }[] };
  assert.equal(A.agent[0].line, "Added 2 things to Screening");
  assert.equal(A.agent[0].href, "/watch/screening");
  assert.match(A.agent[0].pic?.src ?? "", /^\/approve-files\//, "the first item's picture");
  assert.equal(A.agent[0].kind, "screen");
  assert.equal(A.agent[1].href, "/demos#demo=sign-in");
  fs.rmSync(root, { recursive: true, force: true });
});

// ---------- the page ----------

/** The window on a made-up answer, at noon on 31 Dec 2026. `activity` may change between looks. */
async function windowOn(activity: () => unknown, o: { width?: number; needs?: unknown[] } = {}) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: o.width ?? 1440, height: 900 } });
  await page.clock.install({ time: new Date(2026, 11, 31, 12, 0, 0) });
  const files: Record<string, [string, string]> = { "/brand.css": ["text/css", read("brand.css")], "/brand.js": ["text/javascript", read("brand.js")] };
  await page.route("http://a.test/**", (route: Route) => {
    const u = new URL(route.request().url());
    const json = (v: unknown) => route.fulfill({ contentType: "application/json", body: JSON.stringify(v) });
    if (files[u.pathname]) return route.fulfill({ contentType: files[u.pathname][0], body: files[u.pathname][1] });
    if (/^\/(watch-files|approve-files|out|vandal-files)\//.test(u.pathname) || u.pathname.endsWith("live.mjpg")) return route.fulfill({ contentType: "image/png", body: PNG });
    if (u.pathname.startsWith("/watch")) return route.fulfill({ contentType: "text/html", body: read("watch.html").replace("</head>", `<script>window.__retakeToken="t"</script></head>`) });
    if (u.pathname === "/api/activity/stream") return route.fulfill({ contentType: "text/event-stream", body: "" });
    if (u.pathname === "/api/logins/pending") return json(o.needs ?? []);
    if (u.pathname === "/api/watch/activity") return json(activity());
    if (u.pathname === "/api/watch/journeys") return json({ project: "larkspur", projects: [{ id: "larkspur", name: "Larkspur" }], journeys: [], run: [] });
    return json({});
  });
  const text = (sel: string) => page.$$eval(sel, (els) => els.map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim()));
  return { page, text, close: () => browser.close() };
}
const at = (h: number, m: number) => new Date(2026, 11, 31, h, m).toISOString();
const pic = (src: string) => ({ src, width: 1280, height: 800, boxes: [], mark: null });

test("Activity: the thing going on now on top, live, its words moving in place; then a line per thing, by sitting", { timeout: 60_000 }, async () => {
  let step = 2;
  const going = () => ({ id: "now", at: at(11, 58), startedAt: at(11, 58), endedAt: null, running: true, what: "Running Watch", line: "Running Watch", ok: true, count: 1, progress: { step, total: 4, label: step === 2 ? "Find a room" : "Sign in" }, kind: "night", pic: null, href: null, live: "larkspur-x", sessions: [] });
  const A = () => ({
    project: "larkspur", requests: [],
    sessions: [{ id: "n1", title: "Sign in", startedAt: at(3, 0), endedAt: at(3, 1), steps: 2, passed: 2, failed: 0, byHand: false, live: false, journey: "sign-in", status: "unchanged", pic: null }],
    agent: [going(),
      { id: "c", at: at(11, 20), startedAt: at(11, 19), endedAt: at(11, 20), running: false, what: "", line: "Added 4 things to Screening", ok: true, count: 4, progress: null, kind: "screen", pic: pic("/approve-files/a/still.png"), href: "/watch/screening", live: null, sessions: [] },
      { id: "b", at: at(11, 2), startedAt: at(11, 0), endedAt: at(11, 2), running: false, what: "", line: "Vandal broke 1 thing in Larkspur", ok: true, count: 1, progress: null, kind: "vandal", pic: pic("/vandal-files/larkspur/r/receipt.png"), href: "/watch/vandal?project=larkspur", live: null, sessions: [] },
      { id: "a", at: at(10, 41), startedAt: at(10, 40), endedAt: at(10, 41), running: false, what: "", line: "Wrote a test: Book a room", ok: true, count: 1, progress: null, kind: "night", pic: null, href: "/watch/j/book-a-room", live: null, sessions: [] }],
  });
  const w = await windowOn(A);
  try {
    await w.page.goto("http://a.test/watch/activity");
    await w.page.waitForSelector(".nowrow");
    assert.deepEqual(await w.text(".act .lab"), ["Working now", "This morning, 10:40–11:20 · 3 things", "Last night, 03:01"]);
    assert.deepEqual(await w.text(".nowrow .t"), ["Running Watch"]);
    assert.deepEqual(await w.text(".nowrow .s"), ["Find a room · 2 of 4"]);
    assert.deepEqual(await w.text(".nowrow .tm"), ["since 11:58"]);
    assert.equal(await w.page.getAttribute(".nowrow img", "src"), "/api/watch/larkspur-x/live.mjpg?t=t", "its live picture");
    assert.deepEqual(await w.text(".sit .row .t"), ["Added 4 things to Screening", "Vandal broke 1 thing in Larkspur", "Wrote a test: Book a room", "The run: it passed"]);
    assert.deepEqual(await w.page.$$eval(".sit a.row", (els) => els.map((e) => e.getAttribute("href"))), ["/watch/screening", "/watch/vandal?project=larkspur", "/watch/j/book-a-room", "/watch/sessions#d-2026-12-31"]);
    assert.equal(await w.page.locator(".sit .row .pv img").count(), 2, "a picture where the result has one, a tile where it has none");
    // The left edge: the column starts where the project screen does, nothing centred in it.
    const [title, lab] = await Promise.all([w.page.locator(".act h1").boundingBox(), w.page.locator(".sit .lab").first().boundingBox()]);
    assert.equal(Math.round(title!.x), Math.round(lab!.x));
    // The work moves on: the words change, the live picture is the same one, still playing.
    await w.page.$eval(".nowrow img", (im) => { (im as HTMLImageElement & { mark?: number }).mark = 1; });
    step = 3;
    await w.page.clock.runFor(3500);
    await w.page.waitForFunction(() => document.querySelector(".nowrow .s")?.textContent === "Sign in · 3 of 4");
    assert.equal(await w.page.$eval(".nowrow img", (im) => (im as HTMLImageElement & { mark?: number }).mark), 1, "redrawn in place, never reloaded");
  } finally { await w.close(); }
});

test("Activity: an open request is one line that says where it stands; what needs you stays, with the header's dot; nothing yet is one plain line", { timeout: 60_000 }, async () => {
  const req = { session: "s1", request: "fix-request", journey: "pay", what: "“Press Pay” failed", state: "working", times: [at(11, 30), at(11, 31), at(11, 40), null], pr: null, pic: null, href: "/watch/request?s=s1&r=fix-request" };
  const w = await windowOn(() => ({ project: "larkspur", requests: [req], sessions: [], agent: [] }), { needs: [{ id: "l1", site: "shop.test", url: "https://shop.test/", why: "The demo starts behind a sign-in.", at: Date.parse(at(11, 50)), asker: "agent", store: "the Keychain" }] });
  try {
    await w.page.goto("http://a.test/watch/activity");
    await w.page.waitForSelector(".needs");
    assert.deepEqual(await w.text(".act .lab"), ["Needs you", "This morning, 11:30–11:40"]);
    assert.equal(await w.page.isVisible("#hactdot"), true, "Something needs you: the dot on Activity");
    assert.deepEqual(await w.text(".sit .row .t"), ["Saved “Press Pay” failed for your agent"]);
    assert.deepEqual(await w.text(".sit .st4 i.cur"), ["Working"]);
    assert.equal(await w.page.locator("#now").isHidden(), true, "nothing going on now, no line for it");
  } finally { await w.close(); }
  const e = await windowOn(() => ({ project: "larkspur", requests: [], sessions: [], agent: [] }), { width: 390 });
  try {
    await e.page.goto("http://a.test/watch/activity");
    await e.page.waitForSelector(".act .empty");
    assert.deepEqual(await e.text(".act .empty"), ["Nothing yet. When your agent works through Retake, each thing it does shows here as it does it."]);
    assert.equal(await e.page.isVisible("#hactdot"), false);
  } finally { await e.close(); }
});
