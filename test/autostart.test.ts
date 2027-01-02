/* Nobody starts the app by hand: a project knows how its app starts (watch/<project>/project.json `start`),
   a check starts it when it isn't running and stops it after, and an app that can't be started is said as
   that, never as broke: "NOT RUNNING" in ink, "Couldn't start · 3 tests", hollow segments, each test
   "Not checked". Larkspur's fixture server is started and stopped for real to make "not running" true. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { chromium, type Browser, type Route } from "playwright";
import { adoptStart, appAnswers, checkStart, notChecked, plainWhy, prepareApps, readAttempt, readStart, rememberStart, sameApp } from "../src/watch/app-start.js";
import { portOpen, startApp } from "../src/appserver.js";
import { runBatch } from "../src/watch/auto.js";
import { outageRun } from "../src/watch/fix-share.js";
import { readLast } from "../src/watch/journey-store.js";
import { watchRoutes } from "../src/ui/watch-routes.js";

const REPO = path.join(import.meta.dirname, "..");
const UI = path.join(REPO, "src", "ui");
const LARKSPUR = path.join(REPO, "test", "fixtures", "larkspur", "serve.mjs");
/** Ports Retake's own checks may use on this Mac. */
const PORT = 4477;
const read = (f: string) => fs.readFileSync(path.join(UI, f), "utf8");

/** A workspace with one project, Larkspur, whose three tests are about http://larkspur.localhost:<PORT>. */
function workspace(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-autostart-"));
  const dir = path.join(root, "watch", "larkspur");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "project.json"), JSON.stringify({ name: "Larkspur" }));
  for (const n of ["sign-in", "rooms", "book"]) fs.writeFileSync(path.join(dir, `${n}.mjs`), `export const url = "http://larkspur.localhost:${PORT}";\nexport const title = "${n}";\nexport default async (page) => { await page.goto(url); };\n`);
  return root;
}
/** The app's own folder: a package.json whose dev script serves Larkspur, as a real app's would. */
function appFolder(script = `node serve.mjs ${PORT}`): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "larkspur-app-"));
  fs.writeFileSync(path.join(d, "serve.mjs"), `import { serveLarkspur } from ${JSON.stringify(LARKSPUR)};\nawait serveLarkspur(Number(process.argv[2]));\n`);
  fs.writeFileSync(path.join(d, "package.json"), JSON.stringify({ name: "larkspur", private: true, scripts: { dev: script } }));
  return d;
}
const ask = (routes: ReturnType<typeof watchRoutes>) => async (p: string, method = "GET", payload: unknown = {}) => {
  let body = "", code = 0;
  const res = { headersSent: false, writeHead: (c: number) => { code = c; }, end: (b?: string) => { body = b ?? ""; } } as unknown as http.ServerResponse;
  const u = new URL(p, "http://x");
  await routes.handleApi({ method } as http.IncomingMessage, res, u, u.pathname, async () => JSON.stringify(payload));
  return { code, json: (() => { try { return JSON.parse(body || "null"); } catch { return body; } })() };
};

test("how an app starts is kept with its project, by its address until it has one, and never with a secret", () => {
  const root = workspace(), dir = appFolder();
  assert.equal(readStart(root, "larkspur"), null);
  // An agent started it on another spelling of the same address: it is the same app.
  assert.ok(sameApp("http://localhost:4477", `http://larkspur.localhost:${PORT}`));
  assert.ok(!sameApp("http://localhost:4477", "http://localhost:4478"));
  assert.ok(!sameApp("https://a.example.com", "https://b.example.com"));
  assert.deepEqual(rememberStart(root, { dir, command: "npm run dev", url: `http://localhost:${PORT}` }), { project: "larkspur" });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, "watch", "larkspur", "project.json"), "utf8")), { name: "Larkspur", start: { dir, command: "npm run dev", url: `http://localhost:${PORT}` } }, "beside its name, nothing lost");
  assert.equal(readStart(root, "larkspur")!.command, "npm run dev");
  // Never a secret, never an app on another computer, never a folder that is not there.
  assert.match(checkStart({ dir, command: "API_TOKEN=abc npm run dev", url: `http://localhost:${PORT}` })!, /secret/);
  assert.match(checkStart({ dir, command: "npm run dev -- --password hunter2", url: `http://localhost:${PORT}` })!, /secret/);
  assert.match(checkStart({ dir, command: "npm run dev", url: "https://larkspur.app" })!, /not on this computer/);
  assert.match(checkStart({ dir: path.join(dir, "nope"), command: "npm run dev", url: `http://localhost:${PORT}` })!, /no folder/);
  assert.throws(() => rememberStart(root, { dir, command: "SECRET_KEY=1 npm start", url: `http://localhost:${PORT}` }), /secret/);
  // Learnt before its project existed (an agent's start_app), then the project is made: it moves in.
  const r2 = fs.mkdtempSync(path.join(os.tmpdir(), "retake-autostart-"));
  fs.mkdirSync(path.join(r2, "watch"), { recursive: true });
  assert.deepEqual(rememberStart(r2, { dir, command: "npm run dev", url: "http://localhost:4475" }), { project: null });
  fs.mkdirSync(path.join(r2, "watch", "shop"));
  fs.writeFileSync(path.join(r2, "watch", "shop", "home.mjs"), `export const url = "http://127.0.0.1:4475";\nexport default async () => {};\n`);
  assert.equal(readStart(r2, "shop")!.command, "npm run dev", "found by its address meanwhile");
  adoptStart(r2, "shop", "http://127.0.0.1:4475");
  assert.equal(JSON.parse(fs.readFileSync(path.join(r2, "watch", "shop", "project.json"), "utf8")).start.dir, dir);
  // Why a start failed, in words a person reads.
  assert.equal(plainWhy("the command exited (1) — see the log"), "its start command stopped with an error");
  assert.equal(plainWhy("nothing opened a port within 45s — check the log"), "nothing answered within 45 seconds of starting it");
});

test("a check starts an app that isn't running, waits for it to answer, and stops it after; one it can't start checks nothing and breaks nothing", { timeout: 120_000 }, async () => {
  assert.equal(await portOpen(PORT), false, `port ${PORT} must be free for this test`);
  const root = workspace(), out = path.join(root, "outputs");
  const journeys = ["sign-in", "rooms", "book"].map((n) => ({ name: n, file: path.join(root, "watch", "larkspur", `${n}.mjs`) }));
  const said: string[] = [], starting: unknown[] = [];

  // Not known yet: nothing starts, each test is kept as not checked, and the window is told it doesn't know how.
  let p = await prepareApps({ root, journeys, say: (l) => said.push(l) });
  assert.deepEqual([...p.down.keys()].sort(), ["book", "rooms", "sign-in"]);
  assert.equal(readAttempt(root, "larkspur")!.unknown, true);
  assert.match(said.join("\n"), /Retake doesn’t know how to start it yet/);
  const { runs } = await runBatch({ root, out, journeys, trigger: "hand", down: p.down, runner: async () => { throw new Error("no browser may open for an app that isn't running"); } });
  assert.equal(runs.length, 3);
  assert.ok(runs.every((r) => r.notChecked && r.status === "failed" && /The app wasn’t running/.test(r.error!)));
  assert.ok(outageRun(readLast(root, "book")!.dir), "the fix page reads it as the app down, never as a step that broke");
  const routes = watchRoutes({ root, outRoot: () => out, token: "t", activity: () => {} });
  let J = (await ask(routes)("/api/watch/journeys?project=larkspur")).json;
  assert.equal(J.outage.broke, "Larkspur wasn’t running, so nothing was checked.");
  assert.deepEqual(J.outage.names.sort(), ["book", "rooms", "sign-in"]);
  assert.deepEqual(J.outage.start, { can: true, known: false, command: null, dir: null, failed: null });

  // Find out how: the folder's own start script, said before anything runs; Start it keeps it.
  const dir = appFolder();
  const f = await ask(routes)("/api/watch/start/find", "POST", { project: "larkspur", dir });
  assert.equal(f.code, 200);
  assert.equal(f.json.command, "npm run dev");
  assert.equal((await ask(routes)("/api/watch/start/find", "POST", { project: "larkspur", dir: os.tmpdir() })).json.error.startsWith("That folder has no way to start an app"), true);
  assert.equal(readStart(root, "larkspur"), null, "found is not kept until Start it");

  // Known: it is started, and answers, before the tests; stopped after, because Retake started it.
  rememberStart(root, { dir, command: "npm run dev", url: `http://larkspur.localhost:${PORT}` }, "larkspur");
  p = await prepareApps({ root, journeys, say: (l) => said.push(l), starting: (s) => starting.push(s) });
  try {
    assert.equal(p.down.size, 0);
    assert.deepEqual(starting, [{ project: "larkspur", app: "Larkspur", total: 3 }, null], "the window is told what it is starting, then that it is done");
    assert.ok(said.includes("Starting Larkspur… then checking 3 tests"));
    assert.equal(await appAnswers(`http://larkspur.localhost:${PORT}`), true);
    assert.equal(readAttempt(root, "larkspur")!.ok, true);
  } finally { p.stop(); }
  for (let i = 0; i < 20 && (await portOpen(PORT)); i++) await new Promise((ok) => setTimeout(ok, 250));
  assert.equal(await portOpen(PORT), false, "stopped after the run: Retake started it");

  // Already running (the person started it): used as it is, and never stopped by Retake.
  const { serveLarkspur } = await import(LARKSPUR) as { serveLarkspur: (port: number) => Promise<{ server: http.Server }> };
  const mine = await serveLarkspur(PORT);
  try {
    p = await prepareApps({ root, journeys });
    assert.equal(p.down.size, 0);
    p.stop();
    assert.equal(await portOpen(PORT), true, "theirs keeps running");
  } finally { await new Promise((ok) => mine.server.close(ok)); }

  // A start that fails: said why in plain words, with its log kept, and the tests are not checked.
  rememberStart(root, { dir: appFolder("node -e \"console.error('Cannot find module ./server'); process.exit(1)\""), command: "npm run dev", url: `http://localhost:${PORT}` }, "larkspur");
  p = await prepareApps({ root, journeys, seconds: 20 });
  assert.equal(p.down.size, 3);
  const a = readAttempt(root, "larkspur")!;
  assert.equal(a.ok, false);
  assert.equal(a.why, "its start command stopped with an error");
  assert.match(fs.readFileSync(a.log!, "utf8"), /Cannot find module/);
  await runBatch({ root, out, journeys, trigger: "hand", down: p.down, runner: async () => { throw new Error("no browser"); } });
  J = (await ask(routes)("/api/watch/journeys?project=larkspur")).json;
  assert.deepEqual(J.outage.start.failed && { why: J.outage.start.failed.why, log: J.outage.start.failed.log }, { why: "its start command stopped with an error", log: true });
  const log = await ask(routes)("/api/watch/start/log?project=larkspur");
  assert.match(log.json.log, /Cannot find module/, "the log, one click from the screen");
  // A test's own page says it was not checked, never that it broke.
  assert.equal((await ask(routes)("/api/watch/journeys/book")).json.down, "Larkspur wasn’t running");
});

test("one test is enough: a project of one whose app wasn't running is not checked, not broke", () => {
  const root = workspace(), out = path.join(root, "outputs");
  for (const n of ["rooms", "book"]) fs.rmSync(path.join(root, "watch", "larkspur", `${n}.mjs`));
  notChecked({ root, out, journey: { name: "sign-in", file: path.join(root, "watch", "larkspur", "sign-in.mjs") }, title: "Sign in", app: "Larkspur", origin: `http://larkspur.localhost:${PORT}` });
  const routes = watchRoutes({ root, outRoot: () => out, token: "t", activity: () => {} });
  return ask(routes)("/api/watch/journeys?project=larkspur").then(({ json }) => assert.equal(json.outage.broke, "Larkspur wasn’t running, so nothing was checked."));
});

test("`retake watch start` tells Retake how a project's app starts, from the folder's own script when no command is given", { timeout: 60_000 }, () => {
  const root = workspace(), dir = appFolder();
  const r = spawnSync(path.join(REPO, "node_modules", ".bin", "tsx"), [path.join(REPO, "src", "cli.ts"), "watch", "start", "larkspur", "--dir", dir], { cwd: root, encoding: "utf8", env: { ...process.env, RETAKE_NO_UPDATE: "1", RETAKE_MODEL: "none" } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Larkspur starts with `npm run dev`/);
  assert.deepEqual(readStart(root, "larkspur"), { dir, command: "npm run dev", url: `http://larkspur.localhost:${PORT}` });
  const bad = spawnSync(path.join(REPO, "node_modules", ".bin", "tsx"), [path.join(REPO, "src", "cli.ts"), "watch", "start", "larkspur", "--dir", dir, "--command", "DB_PASSWORD=x npm run dev"], { cwd: root, encoding: "utf8", env: { ...process.env, RETAKE_NO_UPDATE: "1", RETAKE_MODEL: "none" } });
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr + bad.stdout, /never keeps one/);
});

test("a start waits for its own app: a server something else opens meanwhile is never taken for it", { timeout: 60_000 }, async () => {
  // In a full run other test files open servers while this one starts Larkspur; on a person's Mac, any other program
  // can. Only a port the started command itself opens is its app.
  assert.equal(await portOpen(PORT), false, `port ${PORT} must be free for this test`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "slow-app-"));
  fs.writeFileSync(path.join(dir, "slow.mjs"), `import http from "node:http";\nsetTimeout(() => http.createServer((q, s) => s.end("ok")).listen(${PORT}), 2500);\n`);
  let other: http.Server | null = null;
  const meanwhile = setTimeout(() => { other = http.createServer((q, s) => s.end("someone else")).listen(0); }, 400);
  const r = await startApp({ dir, command: "node slow.mjs", expectUrl: `http://localhost:${PORT}`, noRetry: true, seconds: 20 });
  try {
    assert.equal(r.ok, true, r.why);
    assert.equal(r.url, `http://localhost:${PORT}`, "its own port, not the one opened meanwhile");
  } finally {
    clearTimeout(meanwhile);
    if (r.pid) try { process.kill(-r.pid, "SIGTERM"); } catch { /* gone */ }
    await new Promise<void>((ok) => (other ? (other as http.Server).close(() => ok()) : ok()));
    for (let i = 0; i < 20 && (await portOpen(PORT)); i++) await new Promise((ok) => setTimeout(ok, 250));
  }
});

// ---------- the window ----------

let browser: Browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(() => browser?.close());
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
const at = new Date().toISOString();
const down = (name: string, title: string) => ({ name, title, short: title, status: "failed", session: `s-${name}`, seconds: 0, chapter: null, reason: `failed — The app wasn’t running at http://larkspur.localhost:${PORT}, so this test was not checked.`, at, steps: 0, of: 3, failAt: null, pic: null, notChecked: true,
  lastGood: { src: `/watch-files/g-${name}/shots/x.png`, width: 1000, height: 625, boxes: [], mark: null } });
function answer(start: unknown, extra: Record<string, unknown> = {}) {
  const run = [down("sign-in", "Sign in"), down("rooms", "Find a room"), down("book", "Book a room")];
  return { project: "larkspur", projects: [{ id: "larkspur", name: "Larkspur", loud: 0 }], journeys: run.map((x) => ({ name: x.name })), run, appName: "Larkspur",
    status: "Checked today at 09:12 · no regular check set up", checking: null, starting: null,
    story: { sentence: "", what: "", broke: run.map((x) => x.name), different: [], closeup: null, each: {} },
    outage: { broke: "Larkspur wasn’t running, so nothing was checked.", host: `larkspur.localhost:${PORT}`, names: run.map((x) => x.name), start }, ...extra };
}
async function windowOn(J: unknown, more: (p: string, body: unknown) => unknown = () => undefined) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
  const pg = await ctx.newPage();
  const posts: { path: string; body: unknown }[] = [];
  const files: Record<string, [string, string]> = { "/brand.css": ["text/css", read("brand.css")], "/brand.js": ["text/javascript", read("brand.js")] };
  await pg.route("http://w.test/**", (route: Route) => {
    const u = new URL(route.request().url());
    const json = (v: unknown) => route.fulfill({ contentType: "application/json", body: JSON.stringify(v) });
    if (files[u.pathname]) return route.fulfill({ contentType: files[u.pathname][0], body: files[u.pathname][1] });
    if (u.pathname.startsWith("/watch-files/")) return route.fulfill({ contentType: "image/png", body: PNG });
    if (u.pathname.startsWith("/watch")) return route.fulfill({ contentType: "text/html", body: read("watch.html").replace("</head>", `<script>window.__retakeToken="t"</script></head>`) });
    if (route.request().method() === "POST") { const b = route.request().postDataJSON(); posts.push({ path: u.pathname, body: b }); return json(more(u.pathname, b) ?? { ok: true }); }
    if (u.pathname === "/api/watch/journeys") return json(J);
    const extra = more(u.pathname, null);
    if (extra !== undefined) return json(extra);
    if (u.pathname === "/api/watch/activity") return json({ requests: [], sessions: [] });
    if (u.pathname === "/api/logins/pending") return json([]);
    return json({});
  });
  return { pg, posts, close: () => ctx.close() };
}
const texts = (pg: import("playwright").Page, sel: string) => pg.$$eval(sel, (els) => els.map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim()));

test("the window: an app that wasn't running is NOT RUNNING in ink, its plate says Couldn't start with hollow segments, and each test is not checked", { timeout: 60_000 }, async () => {
  const w = await windowOn(answer({ can: true, known: true, command: "npm run dev", dir: "/x", failed: null }));
  await w.pg.goto("http://w.test/watch");
  await w.pg.waitForSelector(".rt-plate");
  assert.deepEqual(await texts(w.pg, ".ins .card .ct"), ["Larkspur wasn’t running, so nothing was checked."]);
  assert.deepEqual(await texts(w.pg, ".rt-stamp"), ["Not running"]);
  assert.equal(await w.pg.locator(".rt-stamp.down").count(), 1);
  assert.equal(await w.pg.locator(".rt-stamp.broke, .rt-seg.broke, .mk.fail").count(), 0, "nothing red: nothing broke");
  const ink = await w.pg.$eval(".rt-stamp", (e) => getComputedStyle(e).color), red = await w.pg.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--fail"));
  assert.notEqual(ink, red.trim());
  assert.match((await texts(w.pg, ".rt-plate-band"))[0], /^Couldn’t start · 3 tests/);
  assert.deepEqual(await texts(w.pg, ".rt-read"), ["0of 3 checked"]);
  assert.equal(await w.pg.locator(".rt-seg.down").count(), 3, "hollow, one per test");
  assert.deepEqual(await texts(w.pg, ".tcard .s"), Array(3).fill("Not checked: Larkspur wasn’t running"));
  // Known how to start: the one amber move starts it and checks.
  assert.deepEqual(await texts(w.pg, ".rt-btn.go"), ["Start it and check"]);
  await w.pg.click(".rt-btn.go");
  assert.deepEqual(w.posts.map((x) => x.path), ["/api/watch/run"]);
  await w.close();
});

test("the window: while its app starts, the run's own line says so; a start that failed says why, with one button and the log", { timeout: 60_000 }, async () => {
  let w = await windowOn(answer({ can: true, known: true, failed: null }, { starting: { app: "Larkspur", total: 3, startedAt: at } }));
  await w.pg.goto("http://w.test/watch");
  await w.pg.waitForSelector("#startline");
  assert.equal(await w.pg.textContent("#startline"), "Starting Larkspur… then checking 3 tests");
  assert.match((await texts(w.pg, ".rt-plate-band"))[0], /^Now · starting Larkspur/);
  assert.equal(await w.pg.locator(".rt-stamp").count(), 0, "no verdict while it starts");
  assert.equal(await w.pg.locator(".rt-btn.go").count(), 0, "nothing to press while it starts");
  await w.close();

  w = await windowOn(answer({ can: true, known: true, command: "npm run dev", failed: { why: "its start command stopped with an error", at, log: true } }), (p) => p.startsWith("/api/watch/start/log") ? { log: "Error: Cannot find module './server.mjs'" } : undefined);
  await w.pg.goto("http://w.test/watch");
  await w.pg.waitForSelector(".rt-plate");
  assert.equal(await w.pg.textContent("#downline"), "Retake tried to start it, but its start command stopped with an error.");
  assert.deepEqual(await texts(w.pg, ".rt-btn.go"), ["Try starting it again"]);
  await w.pg.click("#startlog");
  await w.pg.waitForSelector("#startlogtext");
  assert.equal(await w.pg.textContent("#startlogtext"), "Error: Cannot find module './server.mjs'", "in place, under the card, never a terminal");
  assert.ok(!/npm|terminal|command line/i.test((await w.pg.textContent(".ins .card"))!), "never a terminal step");
  await w.close();
});

test("the window: Retake doesn't know how to start it yet: Find out how asks for its folder, says the command it found, and Start it keeps it and checks", { timeout: 60_000 }, async () => {
  const w = await windowOn(answer({ can: true, known: false, command: null, dir: null, failed: null }), (p) =>
    p === "/api/watch/start/find" ? { dir: "/Users/someone/larkspur", command: "npm run dev", script: "node serve.mjs" } : p === "/api/watch/start/save" ? { saved: true, started: "larkspur" } : p === "/api/watch/start/choose" ? { dir: null } : undefined);
  await w.pg.goto("http://w.test/watch");
  await w.pg.waitForSelector(".rt-plate");
  assert.equal(await w.pg.textContent("#downline"), "Retake doesn’t know how to start Larkspur yet.");
  assert.deepEqual(await texts(w.pg, ".rt-btn.go"), ["Find out how"]);
  // The other way in, quietly under it: the person's coding agent finds how it starts and tells Retake.
  assert.deepEqual(await texts(w.pg, ".ins .card .rt-ask"), ["Or ask your coding agent: Find how Larkspur starts and tell Retake how to start it for its tests. Copy"]);
  await w.pg.click("#findhow");
  await w.pg.waitForSelector("#howdir");
  assert.deepEqual(await texts(w.pg, ".ins .card .rt-btn.go"), ["Look in it"], "one move at a time");
  await w.pg.fill("#howdir", "~/larkspur");
  assert.deepEqual(await texts(w.pg, "#askstart .rt-ask-words"), ["Find how Larkspur starts in ~/larkspur and tell Retake how to start it for its tests."], "with the folder, as it is typed");
  await w.pg.click("#howlook");
  await w.pg.waitForSelector("#howstart");
  assert.equal(await w.pg.locator(".rt-ask").count(), 0, "found: nothing left to ask an agent");
  assert.equal(await w.pg.textContent(".howcmd code"), "npm run dev");
  assert.match((await w.pg.textContent("#downline"))!, /Retake keeps it, and starts Larkspur this way before every check/);
  await w.pg.click("#howstart");
  await w.pg.waitForFunction(() => !document.getElementById("howstart"));
  assert.deepEqual(w.posts.map((x) => x.path), ["/api/watch/start/find", "/api/watch/start/save"]);
  assert.deepEqual(w.posts[0].body, { project: "larkspur", dir: "~/larkspur" });
  await w.close();
});
