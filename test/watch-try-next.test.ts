/* Try it yourself, one test after another: which test comes next (the project's run
   order, passing over what Try cannot run here), the window's Next beside Try it
   yourself, and Next on the last card going on to the next test in the same browser. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium, type Route } from "playwright";
import { nextTryName, type RunRow } from "../src/watch/run.js";
import { nextToTry } from "../src/watch/try-next.js";
import { markSpace } from "../src/watch/spaces.js";
import { tryJourneys, type TryRecord } from "../src/watch/journeys.js";
import { watchRoutes } from "../src/ui/watch-routes.js";

const UI = path.join(import.meta.dirname, "..", "src", "ui");
const read = (f: string) => fs.readFileSync(path.join(UI, f), "utf8");
const workspace = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "retake-trynext-")); fs.mkdirSync(path.join(d, "watch", "shop"), { recursive: true }); return d; };
const journey = (root: string, name: string, head = "") => fs.writeFileSync(path.join(root, "watch", "shop", `${name}.mjs`), `${head}\nexport default async () => {};\n`);

test("the next test is the next in the run's order that Try can run; the phone variant of this one is passed over; none after the last", () => {
  const rows: RunRow[] = [
    { name: "home", title: "Home", status: "unchanged" },
    { name: "home-phone", title: "Home, on a phone", status: "unchanged" },
    { name: "make", title: "Make a project", status: "skipped" },
    { name: "pay", title: "Pay", status: "unchanged" },
    { name: "pay-phone", title: "Pay, on a phone", status: "unchanged" },
  ];
  const order = ["home", "home-phone", "make", "pay", "pay-phone"];
  const canTry = (n: string) => rows.find((r) => r.name === n)!.status !== "skipped";
  assert.equal(nextTryName(order, "home", rows, canTry), "pay", "its own phone variant and a journey Try may not run are passed over");
  assert.equal(nextTryName(order, "home-phone", rows, canTry), "pay", "from a phone variant, on to the next");
  assert.equal(nextTryName(order, "pay", rows, canTry), null, "the last test, bar its phone variant");
  assert.equal(nextTryName(order, "nowhere", rows, canTry), null);
});

test("read off the workspace: chapter order, a data journey off a test space passed over, a test that e-mails marked, the project named at the end", () => {
  const root = workspace();
  fs.writeFileSync(path.join(root, "watch", "shop", "project.json"), JSON.stringify({ name: "Shop", chapters: [{ name: "All", journeys: ["home", "make", "ask", "pay"] }] }));
  journey(root, "home", `export const title = "Shop – home";`);
  journey(root, "make", `export const url = "https://shop.example";\nexport const changesData = true;`);
  journey(root, "ask", `export const title = "Ask the office";\nexport const onlyWhenAsked = true;`);
  journey(root, "pay", `export const title = "Pay";`);
  assert.deepEqual(nextToTry(root, "home"), { project: "Shop", next: { name: "ask", file: path.join(root, "watch", "shop", "ask.mjs"), title: "Ask the office", onlyWhenAsked: true } });
  assert.equal(nextToTry(root, "ask").next?.name, "pay");
  assert.deepEqual(nextToTry(root, "pay"), { project: "Shop", next: null });
  // Once the app is a test space, the data journey is next.
  markSpace(root, "https://shop.example", true);
  assert.equal(nextToTry(root, "home").next?.name, "make");
});

const ask = (routes: ReturnType<typeof watchRoutes>) => async (p: string) => {
  let body = "";
  const res = { headersSent: false, writeHead: () => {}, end: (b?: string) => { body = b ?? ""; } } as unknown as http.ServerResponse;
  const u = new URL(p, "http://x");
  await routes.handleApi({ method: "GET" } as http.IncomingMessage, res, u, u.pathname, async () => "{}");
  return JSON.parse(body || "null");
};

test("the window knows each test's next: on the run's rows and on the journey's page", async () => {
  const root = workspace();
  fs.writeFileSync(path.join(root, "watch", "shop", "project.json"), JSON.stringify({ name: "Shop", chapters: [{ name: "All", journeys: ["home", "pay"] }] }));
  journey(root, "home", `export const title = "Shop – home";`);
  journey(root, "pay", `export const title = "Pay";`);
  const routes = watchRoutes({ root, outRoot: () => path.join(root, "outputs"), token: "t", activity: () => {} });
  const J = await ask(routes)("/api/watch/journeys");
  assert.deepEqual(J.run.map((x: { name: string; tryNext: string | null }) => [x.name, x.tryNext]), [["home", "pay"], ["pay", null]]);
  assert.deepEqual((await ask(routes)("/api/watch/journeys/home")).tryNext, { name: "pay", title: "Pay", href: "/watch/j/pay" });
  assert.equal((await ask(routes)("/api/watch/journeys/pay")).tryNext, null);
  assert.deepEqual(await ask(routes)("/api/watch/try"), { open: false, now: null, tried: [] });
});

// ---------- the window ----------

test("the window: Next appears beside Try it yourself once you press it, takes you to the next test, and the line follows the test you are on", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const run = [
      { name: "home", title: "Shop – home", short: "Home", status: null, session: null, seconds: 0, tryNext: "pay" },
      { name: "home-phone", title: "Shop – home, on a phone", short: "Home, on a phone", status: null, session: null, seconds: 0, tryNext: "pay" },
      { name: "pay", title: "Pay", short: "Pay", status: null, session: null, seconds: 0, tryNext: null },
    ];
    let polls = 0;
    const files: Record<string, [string, string]> = { "/brand.css": ["text/css", read("brand.css")], "/brand.js": ["text/javascript", read("brand.js")], "/motion.js": ["text/javascript", read("motion.js")] };
    const page = await browser.newPage();
    await page.route("http://r.test/**", (route: Route) => {
      const u = new URL(route.request().url());
      const json = (v: unknown) => route.fulfill({ contentType: "application/json", body: JSON.stringify(v) });
      if (files[u.pathname]) return route.fulfill({ contentType: files[u.pathname][0], body: files[u.pathname][1] });
      if (u.pathname.startsWith("/watch")) return route.fulfill({ contentType: "text/html", body: read("watch.html").replace("</head>", `<script>window.__retakeToken="t"</script></head>`) });
      if (u.pathname === "/api/watch/journeys") return json({ project: "shop", projects: [], journeys: [], run });
      if (u.pathname === "/api/watch/journeys/home/try") return json({ started: "home" });
      // The browser: on the first test, then Next on its card, then closed.
      if (u.pathname === "/api/watch/try") { polls++; return json(polls < 2 ? { open: true, now: { name: "home", title: "Shop – home", step: true }, tried: [] } : polls < 4 ? { open: true, now: { name: "pay", title: "Pay", step: true }, tried: [] } : { open: false, now: null, tried: [{ name: "home", title: "Shop – home", byRetake: false }, { name: "pay", title: "Pay", byRetake: true }] }); }
      if (u.pathname === "/api/watch/journeys/home") return json({ name: "home", title: "Shop – home", line: "Not run yet", status: null, story: null, tryNext: { name: "pay", title: "Pay", href: "/watch/j/pay" } });
      return json({});
    });
    await page.goto("http://r.test/watch/run#1");
    await page.waitForSelector("#tryit");
    // Watching: the stage's own Next is the way on; Next beside Try waits for Try.
    assert.equal(await page.isHidden("#trynext"), true);
    await page.click("#tryit");
    await page.waitForSelector("#trynext:not([hidden])");
    assert.equal((await page.textContent("#trynext"))!.trim(), "Next");
    assert.equal(await page.getAttribute("#trynext", "class"), "rt-quiet trybtn", "quiet: the accent is not for it");
    assert.equal(await page.getAttribute("#trynext", "title"), "Next test: Pay");
    assert.equal(await page.isHidden("#nextv"), true, "never two Nexts doing the same thing in one place");
    await page.waitForFunction(`document.getElementById("trysent").textContent === "You’re trying “Shop – home” in the browser window Retake opened on this Mac."`, null, { timeout: 5000 });
    await page.waitForFunction(`document.getElementById("trysent").textContent === "You’re trying “Pay” in the browser window Retake opened on this Mac."`, null, { timeout: 8000 });
    // Only what the person did is "you tried": "Pay" had nothing to press or type, so Retake did it, and says so.
    await page.waitForFunction(`document.getElementById("trysent").textContent === "You tried “Shop – home”. “Pay” has nothing to press or type, so Retake did every step itself."`, null, { timeout: 8000 });
    // Next: the next test Try goes on to, passing over this one's phone variant.
    await page.click("#trynext");
    await page.waitForFunction(`location.hash === "#3" && document.querySelector("#steps .nm").textContent === "Pay"`, null, { timeout: 5000 });

    // The journey's own page: a quiet Next beside Try it yourself, to the next test's page.
    await page.goto("http://r.test/watch/j/home");
    await page.waitForSelector("#tryit");
    assert.deepEqual(await page.$$eval("#act > *", (els) => els.map((e) => [e.id, (e.textContent ?? "").trim(), e.className])), [["tryit", "Try it yourself", "rt-btn go"], ["trynext", "Next", "rt-quiet"]]);
    assert.equal(await page.getAttribute("#trynext", "href"), "/watch/j/pay");
  } finally {
    await browser.close();
  }
});

test("pressing Try it yourself: the button waits, a line types while the browser opens, and it goes the moment the first step shows; still, when motion is reduced", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const reduced of [false, true]) {
      const ctx = await browser.newContext({ reducedMotion: reduced ? "reduce" : "no-preference" });
      const page = await ctx.newPage();
      let step = false;
      const files: Record<string, [string, string]> = { "/brand.css": ["text/css", read("brand.css")], "/brand.js": ["text/javascript", read("brand.js")], "/motion.js": ["text/javascript", read("motion.js")] };
      await page.route("http://r.test/**", (route: Route) => {
        const u = new URL(route.request().url());
        const json = (v: unknown) => route.fulfill({ contentType: "application/json", body: JSON.stringify(v) });
        if (files[u.pathname]) return route.fulfill({ contentType: files[u.pathname][0], body: files[u.pathname][1] });
        if (u.pathname.startsWith("/watch")) return route.fulfill({ contentType: "text/html", body: read("watch.html").replace("</head>", `<script>window.__retakeToken="t"</script></head>`) });
        if (u.pathname === "/api/watch/journeys/home/try") return json({ started: "home" });
        if (u.pathname === "/api/watch/try") return json({ open: true, now: { name: "home", title: "Shop – home", step }, tried: [] });
        if (u.pathname === "/api/watch/journeys/home") return json({ name: "home", title: "Shop – home", line: "Not run yet", status: null, story: null, tryNext: null });
        return json({ project: "shop", projects: [], journeys: [], run: [] });
      });
      await page.goto("http://r.test/watch/j/home");
      await page.click("#tryit");
      assert.equal(await page.isDisabled("#tryit"), true, "no second start while it opens");
      assert.equal(await page.getAttribute("#sent", "class"), "said wait");
      if (reduced) {
        assert.equal(await page.textContent("#sent"), "Opening a browser…", "one phrase, still");
        await page.waitForTimeout(1200);
        assert.equal(await page.textContent("#sent"), "Opening a browser…");
      } else {
        // It types: the words grow, with the cursor after them.
        await page.waitForFunction(`document.getElementById("sent").textContent.length > 3`);
        const a = (await page.textContent("#sent"))!.length;
        await page.waitForFunction(`document.getElementById("sent").textContent.length > ${a}`);
        assert.equal(await page.locator("#sent .cur").count(), 1);
        await page.waitForFunction(`document.getElementById("sent").textContent === "Opening a browser…"`, null, { timeout: 5000 });
      }
      // The browser shows its first step: the typing stops and the line says where they are.
      step = true;
      await page.waitForFunction(`document.getElementById("sent").textContent === "You’re trying “Shop – home” in the browser window Retake opened on this Mac."`, null, { timeout: 5000 });
      assert.equal(await page.getAttribute("#sent", "class"), "said");
      assert.equal(await page.locator("#sent .cur").count(), 0);
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
});

// ---------- the browser: Next on the last card ----------

test("Next on the last card goes on to the next test in the same browser; Close shuts it at once, before the recording is saved", { timeout: 120_000 }, async () => {
  const server = http.createServer((req, res) => {
    res.setHeader("content-type", "text/html");
    res.end(`<!doctype html><body><h1>${req.url}</h1><button id="buy" onclick="document.getElementById('out').textContent='Bought'">Buy</button><p id="out"></p></body>`);
  }).listen(0, "127.0.0.1");
  await new Promise((ok) => server.once("listening", ok));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const root = workspace();
  fs.writeFileSync(path.join(root, "watch", "shop", "project.json"), JSON.stringify({ name: "Shop", chapters: [{ name: "All", journeys: ["home", "pay", "ask"] }] }));
  const body = (where: string) => `export const url = "${base}${where}";
export default async (page, w) => {
  await w.step("Open it", "It opens");
  await page.goto(url);
  await w.result(true, "");
  await w.step("Press Buy", "It says bought");
  await page.click("#buy");
  await w.result((await page.textContent("#out")) === "Bought", "");
};
`;
  fs.writeFileSync(path.join(root, "watch", "shop", "home.mjs"), `export const title = "Shop – home";\n${body("/home")}`);
  fs.writeFileSync(path.join(root, "watch", "shop", "pay.mjs"), `export const title = "Pay";\n${body("/pay")}`);
  // Sends real e-mail: the autopilot is not a person asking, so it never goes on to it.
  fs.writeFileSync(path.join(root, "watch", "shop", "ask.mjs"), `export const title = "Ask the office";\nexport const onlyWhenAsked = true;\n${body("/ask")}`);
  // Saving the recording takes a while: the window must be gone long before it is done.
  const stub = path.join(root, "slow-ffmpeg.sh");
  fs.writeFileSync(stub, `#!/bin/sh\n[ "$1" = "-version" ] && exit 0\nsleep 2\nexit 1\n`, { mode: 0o755 });
  const env = { auto: process.env.RETAKE_TRY_AUTOPILOT, ff: process.env.FFMPEG_BIN };
  process.env.RETAKE_TRY_AUTOPILOT = "1";
  process.env.FFMPEG_BIN = stub;
  const started: string[] = [];
  const saved: { at: number; r: TryRecord }[] = [];
  let closedAt = 0;
  try {
    const records = await tryJourneys({
      root, name: "home", file: path.join(root, "watch", "shop", "home.mjs"), out: path.join(root, "outputs"), ui: false, next: true, autoNext: 5,
      onStart: (j) => started.push(j.name),
      onClosed: () => { closedAt = Date.now(); },
      onResult: (r) => saved.push({ at: Date.now(), r }),
    });
    assert.deepEqual(started, ["home", "pay"], "Next went on to Pay; it stopped short of the test that sends e-mail");
    assert.deepEqual(records.map((r) => [r.journey, r.passed, r.total, r.next ?? null]), [["home", 2, 2, "pay"], ["pay", 2, 2, null]]);
    assert.notEqual(records[0].dir, records[1].dir, "each test is its own recording, with its own notes");
    assert.ok(closedAt > 0, "the browser closed");
    const last = saved.find((x) => x.r.journey === "pay")!;
    assert.ok(last.at - closedAt >= 1500, `the window went ${last.at - closedAt} ms before the recording was saved`);
  } finally {
    process.env.RETAKE_TRY_AUTOPILOT = env.auto; if (env.auto === undefined) delete process.env.RETAKE_TRY_AUTOPILOT;
    process.env.FFMPEG_BIN = env.ff; if (env.ff === undefined) delete process.env.FFMPEG_BIN;
    server.close();
  }
});

test("Try it yourself on a test with nothing to press, or where Do it for me did every step, is recorded as Retake's doing, never as tried by hand", { timeout: 120_000 }, async () => {
  const { readMeta } = await import("../src/watch/session.js");
  const { TRIED_BY_HAND, TRIED_BY_RETAKE, TRIED_RE } = await import("../src/watch/journey-store.js");
  const server = http.createServer((req, res) => { res.setHeader("content-type", "text/html"); res.end(`<!doctype html><body><h1>Today</h1><button id="buy" onclick="this.textContent='Bought'">Buy</button></body>`); }).listen(0, "127.0.0.1");
  await new Promise((ok) => server.once("listening", ok));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const root = workspace();
  // Opening a page and checking it: Retake opens pages for the person, so nothing here is theirs to do.
  fs.writeFileSync(path.join(root, "watch", "shop", "look.mjs"), `export const title = "Look at today";\nexport const url = "${base}/";\nexport default async (page, w) => {\n  await w.step("Open today", "It opens");\n  await page.goto(url);\n  await w.result(await page.isVisible("h1"), "");\n};\n`);
  fs.writeFileSync(path.join(root, "watch", "shop", "buy.mjs"), `export const title = "Buy";\nexport const url = "${base}/";\nexport default async (page, w) => {\n  await w.step("Press Buy", "It says bought");\n  await page.goto(url);\n  await page.click("#buy");\n  await w.result((await page.textContent("#buy")) === "Bought", "");\n};\n`);
  const stub = path.join(root, "no-ffmpeg.sh");
  fs.writeFileSync(stub, `#!/bin/sh\n[ "$1" = "-version" ] && exit 0\nexit 1\n`, { mode: 0o755 });
  const env = { auto: process.env.RETAKE_TRY_AUTOPILOT, ff: process.env.FFMPEG_BIN };
  process.env.RETAKE_TRY_AUTOPILOT = "1";
  process.env.FFMPEG_BIN = stub;
  try {
    const [look] = await tryJourneys({ root, name: "look", file: path.join(root, "watch", "shop", "look.mjs"), out: path.join(root, "outputs"), ui: false });
    assert.equal(look.asked, 0, "nothing was handed to the person");
    assert.equal(look.passed, 1);
    assert.equal(readMeta(look.dir)!.title, `Look at today${TRIED_BY_RETAKE}`, "the record says Retake did it");
    assert.ok(TRIED_RE.test(readMeta(look.dir)!.title), "still a session from Try it yourself");
    // The press was handed over, and "Do it for me" did it (the autopilot presses it): Retake did the step,
    // not the person, so it is not "by hand" either. Only what a person does themselves is.
    const [buy] = await tryJourneys({ root, name: "buy", file: path.join(root, "watch", "shop", "buy.mjs"), out: path.join(root, "outputs"), ui: false });
    assert.equal(buy.asked, 1, "the press was handed over");
    assert.equal(buy.byThem, 0, "nobody pressed it themselves");
    assert.equal(readMeta(buy.dir)!.title, `Buy${TRIED_BY_RETAKE}`);
    assert.ok(!readMeta(buy.dir)!.title.endsWith(TRIED_BY_HAND));

    // The window's answer says which was which, once the browser has closed.
    const routes = watchRoutes({ root, outRoot: () => path.join(root, "outputs"), token: "t", activity: () => {} });
    let body = "";
    const res = { headersSent: false, writeHead: () => {}, end: (b?: string) => { body = b ?? ""; } } as unknown as http.ServerResponse;
    const u = new URL("http://x/api/watch/activity?project=shop");
    await routes.handleApi({ method: "GET" } as http.IncomingMessage, res, u, u.pathname, async () => "");
    const acts = JSON.parse(body) as { sessions: { title: string; byHand: boolean; retakeDid: boolean }[] };
    const byTitle = Object.fromEntries(acts.sessions.map((x) => [x.title.replace(TRIED_RE, ""), x]));
    assert.equal(byTitle["Look at today"].retakeDid, true);
    assert.equal(byTitle["Buy"].retakeDid, true, "Do it for me on every step: Retake did it");
    assert.equal(byTitle["Buy"].byHand, true, "still a session from Try it yourself");
  } finally {
    process.env.RETAKE_TRY_AUTOPILOT = env.auto; if (env.auto === undefined) delete process.env.RETAKE_TRY_AUTOPILOT;
    process.env.FFMPEG_BIN = env.ff; if (env.ff === undefined) delete process.env.FFMPEG_BIN;
    server.close();
  }
});
