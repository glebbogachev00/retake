/* Two things a first user met (2 Jan 2027):

   - RETAKE_PORT moves every window Retake starts, not only the front door's: `retake install`, `retake login`
     and a run start theirs through ensureWindow, which began at 4310 whatever it said.
   - A Watch test's sign-in opens on Watch's page, and after Save the window goes where the run's progress
     shows, saying what happens until the agent's run starts, never a blank page.

     RETAKE_MODEL=none ./node_modules/.bin/tsx --test test/window-port-and-sign-in.test.ts */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { chromium, type Route } from "playwright";
import { ensureWindow, loginArea, openSignInForm, startPort, windowUrl } from "../src/window-link.js";
import { BASE, answer, read } from "./prototype-window.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "retake-port-"));

/** Runs `f` with these variables set (undefined: unset), then puts them back. */
async function withEnv<T>(vars: Record<string, string | undefined>, f: () => Promise<T> | T): Promise<T> {
  const was = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(vars)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return await f(); } finally { for (const [k, v] of Object.entries(was)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
}

test("RETAKE_PORT is where the window's port search starts, a port number or nothing", () => {
  assert.equal(startPort({}), 4310);
  assert.equal(startPort({ RETAKE_PORT: "4720" }), 4720);
  for (const bad of ["", "abc", "0", "70000", "47.5"]) assert.equal(startPort({ RETAKE_PORT: bad }), 4310, bad);
});

test("a link to a window not started yet names the port it will start on", async () => {
  const root = tmp();
  try {
    await withEnv({ RETAKE_UI: undefined, RETAKE_PORT: "4720" }, () => assert.equal(windowUrl(root), "http://localhost:4720"));
    await withEnv({ RETAKE_UI: undefined, RETAKE_PORT: undefined }, () => assert.equal(windowUrl(root), "http://localhost:4310"));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("the window that install, login and a run start begins at RETAKE_PORT: with its ten ports taken it names them, never 4310", async () => {
  // Ten ports in a row the system says are free, held here: the search finds none, and says where it looked.
  let base = 0;
  const held: net.Server[] = [];
  const listen = (p: number) => new Promise<net.Server | null>((ok) => { const s = net.createServer().once("error", () => ok(null)).listen(p, "127.0.0.1", () => ok(s)); });
  for (let tries = 0; tries < 20 && held.length < 10; tries++) {
    for (const s of held.splice(0)) s.close();
    const first = await listen(0);
    if (!first) continue;
    base = (first.address() as net.AddressInfo).port;
    held.push(first);
    if (base > 65500) continue;
    for (let p = base + 1; p < base + 10; p++) { const s = await listen(p); if (!s) break; held.push(s); }
  }
  assert.equal(held.length, 10, "ten ports in a row to hold");
  const root = tmp();
  try {
    await withEnv({ RETAKE_PORT: String(base), RETAKE_WINDOW_IN_TEST: "1", RETAKE_UI: undefined }, () =>
      assert.rejects(ensureWindow(root), new RegExp(`^Error: ports ${base}–${base + 9} are all in use$`)));
  } finally {
    for (const s of held) s.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a sign-in asked for outside a run opens on Watch's page in a workspace with tests and no demo, else on Show's", async () => {
  const root = tmp();
  try {
    fs.mkdirSync(path.join(root, "demos"));
    fs.writeFileSync(path.join(root, "demos", "routine.json"), "{}");
    assert.equal(loginArea(root), "demos", "no Watch: Show");
    fs.mkdirSync(path.join(root, "watch", "shop"), { recursive: true });
    fs.writeFileSync(path.join(root, "watch", "shop", "pay.mjs"), "export default async () => {};\n");
    fs.writeFileSync(path.join(root, "demos", "environment.yaml"), "app: {}\n");
    assert.equal(loginArea(root), "watch", "every workspace has demos/: its standard and environment are not demos");
    // `retake login <url>` with no window to reach: the link is Watch's, where the form will wait.
    const f = await withEnv({ RETAKE_UI: "http://127.0.0.1:9" }, () => openSignInForm(root, "https://shop.test"));
    assert.deepEqual(f, { link: "http://127.0.0.1:9/watch/activity", opened: false });
    fs.writeFileSync(path.join(root, "demos", "tour.yaml"), "name: tour\n");
    assert.equal(loginArea(root), "demos", "a demo here: Show's page");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("the CLI's `retake login` and the MCP `login` choose the page by what waits on the sign-in", () => {
  const cli = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "cli.ts"), "utf8");
  assert.match(cli, /const f = await openSignInForm\(root, full\);/, "by the workspace, not by whether demos/ exists");
  assert.doesNotMatch(cli, /Use a demo account: the result is a video/);
  const tools = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "operator", "tools.ts"), "utf8");
  assert.match(tools, /const area = asked \?\? loginArea\(ROOT\);\n  const link = `\$\{base \|\| DEFAULT_WINDOW\}\$\{signInPage\(area\)\}`;/);
  assert.match(tools, /body: JSON\.stringify\(\{ url: full, why, area \}\)/);
});

test("after Save on Activity, a test's sign-in moves to its project's page: one sentence while the agent starts the run, then Checking now and the bar", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let J: Record<string, unknown> = { ...answer(false), spotted: null };
    let pending = [{ id: "l1", site: "shop.test", url: "https://shop.test/", why: "The test “Pay” signs in first. Use a test account.", at: Date.now(), asker: "agent", area: "watch", store: "your Mac's Keychain" }];
    const posts: string[] = [];
    const files: Record<string, [string, string]> = { "/brand.css": ["text/css", read("brand.css")], "/brand.js": ["text/javascript", read("brand.js")], "/motion.js": ["text/javascript", read("motion.js")] };
    await page.route(`${BASE}/**`, (route: Route) => {
      const u = new URL(route.request().url());
      const json = (v: unknown) => route.fulfill({ contentType: "application/json", body: JSON.stringify(v) });
      if (files[u.pathname]) return route.fulfill({ contentType: files[u.pathname][0], body: files[u.pathname][1] });
      if (u.pathname.startsWith("/watch-files/")) return route.fulfill({ status: 404, body: "" });
      if (u.pathname.startsWith("/watch") && !u.pathname.startsWith("/watch-")) return route.fulfill({ contentType: "text/html", body: read("watch.html").replace("</head>", `<script>window.__retakeToken="t"</script></head>`) });
      if (route.request().method() === "POST") { posts.push(u.pathname); if (u.pathname === "/api/logins/l1/save") pending = []; return json({ ok: true }); }
      if (u.pathname === "/api/watch/journeys") return json(J);
      if (u.pathname === "/api/watch/activity") return json({ project: "p", requests: [], sessions: [], agent: [] });
      if (u.pathname === "/api/logins/pending") return json(pending);
      return json({});
    });
    await page.goto(`${BASE}/watch/activity`);
    await page.click("[data-signin='l1']");
    await page.fill("#lu", "tester@shop.test");
    await page.fill("#lp", "pw");
    await page.click(".needs button[type=submit]");
    await page.waitForSelector("#savedline");
    assert.ok(posts.includes("/api/logins/l1/save"));
    assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, "/watch", "the project's page, its address plain");
    assert.equal((await page.textContent("#savedline .ins-what-now"))?.trim(), "Saved. Your agent starts the test now…");
    // The agent's run reports in: the same place shows it, with its bar.
    J = { ...answer(true), spotted: null };
    await page.waitForFunction(() => /Checking now/.test(document.querySelector('[data-part="status"]')?.textContent || ""), null, { timeout: 5000 });
    assert.ok(await page.isVisible('[data-part="status"] [role="progressbar"]'));
    assert.equal(await page.$("#savedline"), null, "the waiting line gives way to the run");
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test("a demo's sign-in answered on Watch's Activity goes to Show's page, where its recording shows", () => {
  const page = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "ui", "watch.html"), "utf8");
  assert.match(page, /if \(n\.area === 'demos'\) \{ location\.href = '\/demos\?saved=1'; return; \}/);
  const chat = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "ui", "chat.html"), "utf8");
  assert.match(chat, /if \(new URLSearchParams\(location\.search\)\.get\('saved'\)\) \{ history\.replaceState\(null, '', location\.pathname\); showSaved\(\); \}/);
});
