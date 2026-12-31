/* The Watch window's new layout: a real frame from the run on every row (the
   failed or changed step's own screenshot with Retake's boxes, else the last
   step's), each request to the agent from Sent to Fixed read off the queue,
   Activity, a request's own page, and "Needs you": an agent waiting for a
   sign-in, the one thing the Mac is told about. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium, type Route } from "playwright";
import { writeRun } from "../src/watch/journey-store.js";
import { queueFile, requestTimelines, writeMeta } from "../src/watch/session.js";
import { watchRoutes } from "../src/ui/watch-routes.js";

const UI = path.join(import.meta.dirname, "..", "src", "ui");
const read = (f: string) => fs.readFileSync(path.join(UI, f), "utf8");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
const ask = (routes: ReturnType<typeof watchRoutes>) => async (p: string) => {
  let body = "", code = 0;
  const res = { headersSent: false, writeHead: (c: number) => { code = c; }, end: (b?: string) => { body = b ?? ""; } } as unknown as http.ServerResponse;
  const u = new URL(p, "http://x");
  await routes.handleApi({ method: "GET" } as http.IncomingMessage, res, u, u.pathname, async () => "");
  return { code, json: JSON.parse(body || "null") };
};

/** A workspace with a project "shop": a test that passed, one that broke at step 2, one whose price changed. */
function shop() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-redesign-"));
  const out = path.join(root, "outputs");
  fs.mkdirSync(path.join(root, "watch", "shop"), { recursive: true });
  const at = new Date().toISOString();
  const session = (name: string, steps: { n: number; result: "pass" | "fail"; screenshot: string | null; intent?: string }[], extra: Record<string, unknown> = {}) => {
    fs.writeFileSync(path.join(root, "watch", "shop", `${name}.mjs`), `export const title = "Shop – ${name}";\nexport default async () => {};\n`);
    const id = `shop-${name}-20261203-0300`, dir = path.join(out, "watch", id);
    fs.mkdirSync(path.join(dir, "snapshots"), { recursive: true });
    writeMeta(dir, { id, title: `Shop – ${name}`, startedAt: at, endedAt: at, video: null });
    fs.writeFileSync(path.join(dir, "steps.json"), JSON.stringify(steps.map((s) => ({ intent: `Step ${s.n}`, expect: "", note: s.result === "fail" ? "Nothing there" : "", t: s.n * 1000, tEnd: s.n * 1000 + 500, url: "http://shop/", scenario: null, ...s }))));
    fs.writeFileSync(path.join(dir, "journey.json"), JSON.stringify({ journey: name, session: id }));
    for (const s of steps) if (s.screenshot) fs.writeFileSync(path.join(dir, s.screenshot), PNG);
    writeRun(root, { journey: name, title: `Shop – ${name}`, at, session: id, dir, status: "unchanged", scheduled: false, error: null, steps: steps.length, changes: [], ...extra } as never);
    return { id, dir };
  };
  const home = session("home", [{ n: 1, result: "pass", screenshot: "snapshots/step-01.png" }, { n: 2, result: "pass", screenshot: "snapshots/step-02.png" }]);
  const pay = session("pay", [{ n: 1, result: "pass", screenshot: "snapshots/step-01.png" }, { n: 2, result: "fail", screenshot: "snapshots/step-02.png" }, { n: 3, result: "pass", screenshot: "snapshots/step-03.png" }], { status: "failed" });
  const box = { x: 0.1, y: 0.2, width: 0.3, height: 0.05 };
  const book = session("book", [{ n: 1, result: "pass", screenshot: "snapshots/step-01.png" }, { n: 2, result: "pass", screenshot: "snapshots/step-02.png" }], {
    status: "changed",
    changes: [{ n: 1, scenario: null, intent: "Step 1", kinds: ["text"], text: { added: ["£40 an hour"], removed: ["Included"] }, before: "snapshots/step-01.png", after: "snapshots/step-01.png", t: 1000, tEnd: 1500 }],
  });
  fs.writeFileSync(path.join(book.dir, "snapshots.json"), JSON.stringify([{ n: 1, scenario: null, intent: "Step 1", result: "pass", url: "", text: ["Book a room", "£40 an hour"], shot: "snapshots/step-01.png", masks: [], width: 1, height: 1, t: 1000, tEnd: 1500, items: [{ box: null }, { box }] }]));
  return { root, out, home, pay, book, box };
}

test("every row's picture is a real frame from the run: the failed step's, the changed step's with Retake's box, else the last step's", async () => {
  const w = shop();
  const routes = watchRoutes({ root: w.root, outRoot: () => w.out, token: "t", activity: () => {} });
  const J = (await ask(routes)("/api/watch/journeys?project=shop")).json;
  const pic = (n: string) => J.run.find((x: { name: string }) => x.name === n);
  assert.deepEqual(pic("home").pic, { src: `/watch-files/${w.home.id}/snapshots/step-02.png`, width: 1, height: 1, boxes: [], mark: null, alts: [`/watch-files/${w.home.id}/snapshots/step-01.png`] }, "passed: the last step");
  assert.deepEqual(pic("pay").pic, { src: `/watch-files/${w.pay.id}/snapshots/step-02.png`, width: 1, height: 1, boxes: [], mark: "fail", alts: [`/watch-files/${w.pay.id}/snapshots/step-01.png`, `/watch-files/${w.pay.id}/snapshots/step-03.png`] }, "broke: the step that failed");
  assert.deepEqual(pic("book").pic, { src: `/watch-files/${w.book.id}/snapshots/step-01.png`, width: 1, height: 1, boxes: [w.box], mark: "changed", alts: [`/watch-files/${w.book.id}/snapshots/step-02.png`] }, "changed: that step, the new line boxed");
  assert.deepEqual([pic("pay").failAt, pic("pay").steps], [2, 3], "where it broke, of how many");
  assert.ok(pic("home").at, "when it started");
  const sessions = (await ask(routes)("/api/watch/sessions")).json as { id: string; pic: { src: string } | null; journey: string }[];
  assert.equal(sessions.find((s) => s.id === w.pay.id)!.pic!.src, `/watch-files/${w.pay.id}/snapshots/step-02.png`);
  assert.equal(sessions.find((s) => s.id === w.pay.id)!.journey, "pay");
});

test("a step with no frame falls back to the run's nearest frame that exists, an earlier one first; the next nearest travel with it", async () => {
  const w = shop();
  // The step that failed kept no picture, nor did the one after it.
  fs.rmSync(path.join(w.pay.dir, "snapshots", "step-02.png"));
  fs.rmSync(path.join(w.pay.dir, "snapshots", "step-03.png"));
  const routes = watchRoutes({ root: w.root, outRoot: () => w.out, token: "t", activity: () => {} });
  const J = (await ask(routes)("/api/watch/journeys?project=shop")).json;
  const pay = J.run.find((x: { name: string }) => x.name === "pay").pic;
  assert.deepEqual([pay.src, pay.mark, pay.alts], [`/watch-files/${w.pay.id}/snapshots/step-01.png`, "fail", []]);
  const home = J.run.find((x: { name: string }) => x.name === "home").pic;
  assert.deepEqual(home.alts, [`/watch-files/${w.home.id}/snapshots/step-01.png`], "the frame to try if the last step's will not load");
  // No frame at all: no picture, and the row gets its tile.
  fs.rmSync(path.join(w.pay.dir, "snapshots", "step-01.png"));
  const again = (await ask(routes)("/api/watch/journeys?project=shop")).json;
  assert.equal(again.run.find((x: { name: string }) => x.name === "pay").pic, null);
});

test("a request's steps are read off the queue: picked is Seen, pr <url> is Working with its pull request, done is Fixed, each with its time", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-queue-"));
  const line = (o: Record<string, unknown>) => JSON.stringify({ dir: "/w/a", request: "fix-request", notes: 1, ...o });
  fs.writeFileSync(queueFile(root), [
    line({ at: "2026-12-03T10:00:00Z", status: "sent" }),
    line({ request: "fix-request-2", at: "2026-12-03T10:01:00Z", status: "sent" }),
    "not json",
    line({ at: "2026-12-03T10:05:00Z", status: "picked" }),
    line({ at: "2026-12-03T10:20:00Z", status: "pr https://github.com/o/r/pull/24" }),
    line({ request: "fix-request-2", at: "2026-12-03T11:00:00Z", status: "done" }),
  ].join("\n") + "\n");
  const [a, b] = requestTimelines(root);
  assert.deepEqual(a, { dir: "/w/a", request: "fix-request", notes: 1, state: "working", times: ["2026-12-03T10:00:00Z", "2026-12-03T10:05:00Z", "2026-12-03T10:20:00Z", null], pr: "https://github.com/o/r/pull/24" });
  assert.deepEqual([b.state, b.times], ["fixed", ["2026-12-03T10:01:00Z", null, null, "2026-12-03T11:00:00Z"]], "Fixed straight from Sent leaves the steps between it empty");
  assert.deepEqual(requestTimelines(path.join(root, "none")), []);
});

test("Activity's answer: the project's requests, each in a line with its steps and picture, and its sessions; a request has its own answer", async () => {
  const w = shop();
  // The person's note on the broken test went to the agent; the agent picked it up.
  fs.mkdirSync(path.join(w.pay.dir, "shots"), { recursive: true });
  fs.writeFileSync(path.join(w.pay.dir, "shots", "flag-01.jpg"), PNG);
  fs.writeFileSync(path.join(w.pay.dir, "fix-request.json"), JSON.stringify({ title: "Shop – pay", dir: w.pay.dir, request: "fix-request", at: "2026-12-03T10:00:00Z",
    notes: [{ flag: 1, kind: "note", note: "Step 2, “Press Pay”, failed. Expected: a receipt. Saw: Nothing there", time: "0:02", screenshot: path.join(w.pay.dir, "shots", "flag-01.jpg"), step: { n: 2, intent: "Press Pay" } }] }));
  fs.writeFileSync(queueFile(path.join(w.out, "watch")), [
    JSON.stringify({ dir: w.pay.dir, request: "fix-request", notes: 1, at: "2026-12-03T10:00:00Z", status: "sent" }),
    JSON.stringify({ dir: w.pay.dir, request: "fix-request", notes: 1, at: "2026-12-03T10:05:00Z", status: "picked" }),
  ].join("\n") + "\n");
  const routes = watchRoutes({ root: w.root, outRoot: () => w.out, token: "t", activity: () => {} });
  const A = (await ask(routes)("/api/watch/activity?project=shop")).json;
  assert.equal(A.requests.length, 1);
  const r = A.requests[0];
  // Named by its test, so two requests about the same step of two tests never read the same.
  assert.deepEqual([r.what, r.state, r.times, r.pr], ["“Shop – pay” failed at “Press Pay”", "seen", ["2026-12-03T10:00:00Z", "2026-12-03T10:05:00Z", null, null], null]);
  assert.equal(r.pic.src, `/watch-files/${w.pay.id}/shots/flag-01.jpg`, "the note's own picture");
  assert.equal(r.href, `/watch/request?s=${w.pay.id}&r=fix-request`);
  assert.deepEqual(A.sessions.map((s: { journey: string }) => s.journey).sort(), ["book", "home", "pay"]);
  const Q = (await ask(routes)(`/api/watch/request?s=${w.pay.id}&r=fix-request`)).json;
  assert.deepEqual(Q.places, [{ text: "“Shop – pay” failed at “Press Pay”", step: 2, intent: "Press Pay", time: "0:02", href: `/watch/${w.pay.id}?t=2`, pic: r.pic }]);
  assert.equal((await ask(routes)(`/api/watch/request?s=${w.pay.id}&r=../../etc`)).code, 404);
});

test("Needs you is an agent waiting on the person: only an agent's sign-in ask notifies, never one the window opened itself, never in a test", () => {
  const server = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "ui", "server.ts"), "utf8");
  assert.match(server, /if \(r\.asker === "agent"\) notifyNeedsYou\(site\)/);
  assert.match(server, /process\.env\.NODE_TEST_CONTEXT \|\| process\.env\.RETAKE_NO_NOTIFY/);
  assert.match(server, /asker: b\.asker === "window" \? "window" : "agent"/);
  // Every sign-in form the window opens says it is the window's own.
  const page = read("watch.html");
  const asks = [...page.matchAll(/api\('\/api\/logins\/request', \{[^}]*\}\)/g)].map((m) => m[0]);
  assert.ok(asks.length >= 2);
  for (const a of asks) assert.match(a, /asker: 'window'/, a);
});

// ---------- in a browser ----------

test("Activity: what needs you first, each request on one line from Sent to Fixed, then what happened, a sitting at a time; a request opens on its own page", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    // One fixed clock for the page and the data, never the wall clock: noon on 28 Dec 2026, local time.
    const now = new Date(2026, 11, 28, 12, 0, 0);
    const iso = (minAgo: number) => new Date(now.getTime() - minAgo * 60_000).toISOString();
    const req = { session: "s1", request: "fix-request", what: "“Press Pay” failed", state: "working", times: [iso(30), iso(25), iso(10), null], pr: "https://github.com/o/r/pull/24", pic: { src: "/watch-files/s1/shots/flag-01.jpg", width: 1280, height: 800, boxes: [], mark: null }, href: "/watch/request?s=s1&r=fix-request", sessionTitle: "Shop – pay",
      places: [{ text: "“Press Pay” failed", step: 2, intent: "Press Pay", time: "0:02", href: "/watch/s1?t=2", pic: { src: "/watch-files/s1/shots/flag-01.jpg", width: 1280, height: 800, boxes: [], mark: null } }] };
    const files: Record<string, [string, string]> = { "/brand.css": ["text/css", read("brand.css")], "/brand.js": ["text/javascript", read("brand.js")], "/motion.js": ["text/javascript", read("motion.js")] };
    const page = await browser.newPage();
    await page.clock.install({ time: now });
    const posts: string[] = [];
    await page.route("http://a.test/**", (route: Route) => {
      const u = new URL(route.request().url());
      const json = (v: unknown) => route.fulfill({ contentType: "application/json", body: JSON.stringify(v) });
      if (files[u.pathname]) return route.fulfill({ contentType: files[u.pathname][0], body: files[u.pathname][1] });
      if (u.pathname.startsWith("/watch-files/")) return route.fulfill({ contentType: "image/png", body: PNG });
      if (u.pathname.startsWith("/watch")) return route.fulfill({ contentType: "text/html", body: read("watch.html").replace("</head>", `<script>window.__retakeToken="t"</script></head>`) });
      if (route.request().method() === "POST") { posts.push(u.pathname); return json({ ok: true }); }
      if (u.pathname === "/api/logins/pending") return json([{ id: "l1", site: "shop.test", url: "https://shop.test/", why: "The demo starts behind a sign-in.", at: now.getTime(), asker: "agent", store: "the Keychain" }, { id: "l2", site: "mine.test", url: "https://mine.test/", why: "", at: now.getTime(), asker: "window" }]);
      if (u.pathname === "/api/watch/activity") return json({ project: "shop", requests: [req], sessions: [{ id: "s0", title: "Shop – home", startedAt: iso(60), endedAt: iso(59), steps: 3, passed: 3, failed: 0, byHand: false, live: false, journey: "home", pic: null }] });
      if (u.pathname === "/api/watch/request") return json(req);
      if (u.pathname === "/api/watch/journeys") return json({ project: "shop", projects: [{ id: "shop", name: "Shop", loud: 1 }], journeys: [], run: [] });
      return json({});
    });
    await page.goto("http://a.test/watch/activity");
    await page.waitForSelector(".needs");
    const text = (sel: string) => page.$$eval(sel, (els) => els.map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim()));
    // What needs you, then a part per sitting: the open request where it stands now, the run an hour before.
    assert.deepEqual(await text(".act .lab"), ["Needs you", "This morning, 11:30–11:50", "This morning, 11:01"]);
    assert.deepEqual(await text(".needs .nr .x"), ["Sign in to shop.test"], "only the agent's ask needs you, not the window's own form");
    assert.equal(await page.isVisible("#hactdot"), true, "a dot on Activity, never a number");
    // Saved, not sent: the request waits in the workspace until the agent next works there.
    assert.deepEqual(await text(".prow .st4 i"), ["Saved", "Seen", "Working", "Fixed"]);
    assert.deepEqual(await text(".prow .st4 i.cur"), ["Working"]);
    assert.deepEqual(await text(".sit .row .t"), ["Saved “Press Pay” failed for your agent", "The run: it passed"]);
    // Answering it, right there.
    await page.click("[data-signin='l1']");
    await page.fill("#lu", "tester@shop.test");
    await page.fill("#lp", "secret");
    await page.click(".needs button[type=submit]");
    await page.waitForFunction(() => true);
    assert.ok(posts.includes("/api/logins/l1/save"));
    // The request's own page.
    await page.goto("http://a.test/watch/request?s=s1&r=fix-request");
    await page.waitForSelector(".p4");
    assert.equal(await page.textContent("h1"), "“Press Pay” failed");
    assert.deepEqual(await text(".p4 li b"), ["Saved for your agent", "Seen", "Working on it", "Fixed"]);
    assert.deepEqual(await text(".p4 li.cur b"), ["Working on it"]);
    assert.deepEqual(await text(".pmeta"), ["Pull request #24"]);
    assert.equal(await page.getAttribute(".pmeta", "href"), "https://github.com/o/r/pull/24");
    assert.equal(await page.getAttribute(".grp a.row", "href"), "/watch/s1?t=2", "where it happens plays the moment");
  } finally { await browser.close(); }
});

test("a picture never shows Retake's marks without its frame: a frame that will not load gives way to the next nearest, without the marks, and then to a tile", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const box = [{ x: 0.1, y: 0.2, width: 0.3, height: 0.05 }];
    const run = [
      { name: "a", title: "A", short: "A", status: "changed", session: "s0", seconds: 1, at: new Date().toISOString(), pic: { src: "/watch-files/s0/snapshots/gone.png", width: 1280, height: 800, boxes: box, mark: "changed", alts: ["/watch-files/s0/snapshots/step-02.png"] } },
      { name: "b", title: "B", short: "B", status: "unchanged", session: "s1", seconds: 1, at: new Date().toISOString(), pic: { src: "/watch-files/s1/snapshots/gone.png", width: 1280, height: 800, boxes: [], mark: null, alts: [] } },
      { name: "c", title: "C", short: "C", status: "changed", session: "s2", seconds: 1, at: new Date().toISOString(), pic: { src: "/watch-files/s2/snapshots/step-01.png", width: 1280, height: 800, boxes: box, mark: "changed", alts: [] } },
    ];
    const J = { project: "p", projects: [], journeys: run.map((x) => ({ name: x.name })), run, status: "", checking: null, story: { sentence: "", what: "", broke: [], different: ["a", "c"], closeup: null, each: {} } };
    const files: Record<string, [string, string]> = { "/brand.css": ["text/css", read("brand.css")], "/brand.js": ["text/javascript", read("brand.js")], "/motion.js": ["text/javascript", read("motion.js")] };
    const page = await browser.newPage();
    await page.route("http://p.test/**", (route: Route) => {
      const u = new URL(route.request().url());
      if (files[u.pathname]) return route.fulfill({ contentType: files[u.pathname][0], body: files[u.pathname][1] });
      if (u.pathname.endsWith("/gone.png")) return route.fulfill({ status: 404, body: "" });
      if (u.pathname.startsWith("/watch-files/")) return route.fulfill({ contentType: "image/png", body: PNG });
      if (u.pathname.startsWith("/watch")) return route.fulfill({ contentType: "text/html", body: read("watch.html").replace("</head>", `<script>window.__retakeToken="t"</script></head>`) });
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(u.pathname === "/api/watch/journeys" ? J : u.pathname === "/api/logins/pending" ? [] : {}) });
    });
    await page.goto("http://p.test/watch");
    await page.waitForFunction(() => document.querySelectorAll(".tcard .pv.ok").length === 2, null, { timeout: 10_000 });
    const rows = await page.$$eval(".tcard", (els) => els.map((r) => { const pv = r.querySelector(".pv")!; const im = pv.querySelector("img"); return { tile: pv.classList.contains("ico"), src: im ? new URL(im.src).pathname : null, marks: [...pv.querySelectorAll(".bx")].filter((b) => getComputedStyle(b).display !== "none").length }; }));
    assert.deepEqual(rows, [
      { tile: false, src: "/watch-files/s0/snapshots/step-02.png", marks: 0 },
      { tile: true, src: null, marks: 0 },
      { tile: false, src: "/watch-files/s2/snapshots/step-01.png", marks: 1 },
    ]);
  } finally { await browser.close(); }
});
