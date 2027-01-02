/* A browser's own error, said in plain words before it reaches a person (2 Jan: a failed Watch step read
   "page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:4482/" under its red ×). One place does it
   (src/plain-error.ts); the raw words stay where an agent reads them. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { plainError } from "../src/plain-error.js";
import { plainWords, problemOf, writeRun } from "../src/watch/journey-store.js";
import { shownStep } from "../src/watch/compare.js";

test("each raw error has its line", () => {
  const cases: [string, string][] = [
    ["page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:4482/", "Your app didn’t answer. It wasn’t running."],
    ["connect ECONNREFUSED 127.0.0.1:3000", "Your app didn’t answer. It wasn’t running."],
    ["page.goto: net::ERR_NAME_NOT_RESOLVED at https://shop.example.test/cart", "No site is at your app’s address. Check the address."],
    ["page.waitForSelector: Timeout 30000ms exceeded.\nCall log:\n  - waiting for locator('#count') to be visible", "What this step waits for didn’t appear within 30 seconds."],
    ["locator.click: Timeout 5000ms exceeded.\nCall log:\n  - waiting for getByRole('button', { name: 'Save booking' })", "“Save booking” didn’t appear within 5 seconds."],
    ["locator.click: Error: strict mode violation: locator('button') resolved to 3 elements:", "More than one thing on the page matched (3 of them), so Retake didn’t guess which to use."],
    ["locator.click: Error: strict mode violation: getByRole('button', { name: 'Delete' }) resolved to 2 elements", "More than one “Delete” matched (2 of them), so Retake didn’t guess which to use."],
    ["page.goto: net::ERR_ABORTED at http://shop.test/", "The page stopped loading before it finished: the app went to another page or cancelled it."],
    ["page.goto: net::ERR_CERT_AUTHORITY_INVALID at https://shop.test/", "Your app’s security certificate isn’t valid, so the browser wouldn’t open it."],
    ["page.click: Target crashed", "The page crashed in the browser."],
    ["Error: Page crashed", "The page crashed in the browser."],
    ["page.goto: Timeout 30000ms exceeded.", "The page didn’t finish loading within 30 seconds."],
    ["page.goto: net::ERR_CONNECTION_RESET at http://shop.test/", "Your app stopped answering before the page opened."],
    ["Target page, context or browser has been closed", "The browser closed before this step finished."],
    ["page.evaluate: net::ERR_SOMETHING_NEW happened", "the browser couldn’t load the page happened"],
  ];
  for (const [raw, want] of cases) assert.equal(plainError(raw), want, raw);
  // Names, not codes: an address is never said; the app by its name when the caller knows it, else "your app".
  assert.equal(plainError("page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:4872/", { app: "Larkspur" }), "Larkspur didn’t answer. It wasn’t running.");
  assert.equal(plainError("page.goto: net::ERR_NAME_NOT_RESOLVED at https://larkspur.test/", { app: "Larkspur" }), "No site is at Larkspur’s address. Check the address.");
  assert.equal(plainError("The app wasn’t running at http://127.0.0.1:9, so this test was not checked.", { app: "Larkspur" }), "Larkspur wasn’t running, so this test was not checked.");
  assert.equal(plainError("Could not read the page at http://localhost:4872/rooms"), "Could not read the page in your app");
  for (const raw of ["page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:4872/", "connect ECONNREFUSED 127.0.0.1:4872", "page.goto: net::ERR_CONNECTION_RESET at http://localhost:4872/", "page.goto: net::ERR_EMPTY_RESPONSE at http://localhost:4872/", "The app wasn’t running at http://127.0.0.1:4872, so this test was not checked."])
    assert.doesNotMatch(plainError(raw), /127\.0\.0\.1|localhost|:\d{2,5}\b/, raw);
  // The words a person already reads stay as they are.
  assert.equal(plainError("No table"), "No table");
  assert.equal(plainError("The booking is not in the list"), "The booking is not in the list");
  // The window's other wordings go through it.
  assert.equal(plainWords("page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:4482/"), "Your app didn’t answer. It wasn’t running.");
  assert.equal(problemOf("page.goto: net::ERR_NAME_NOT_RESOLVED at https://nope.test/").broke, "No site is at your app’s address. Check the address.");
  // A failed step as shown; a passed step's note is its own.
  assert.equal(shownStep({ intent: "Open the board", result: "fail", note: "page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:4482/" }).note, "Your app didn’t answer. It wasn’t running.");
  assert.equal(shownStep({ intent: "See it", result: "pass", note: "Saw 3 rooms" }).note, "Saw 3 rooms");
});

const freePort = () => new Promise<number>((ok) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(p)); }); });
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

test("no raw browser error reaches the window for a failed step; the files keep it word for word", { timeout: 120_000 }, async () => {
  const RAW = "page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:4482/";
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-plain-"));
  fs.mkdirSync(path.join(root, "watch", "board"), { recursive: true });
  fs.writeFileSync(path.join(root, "watch", "board", "project.json"), JSON.stringify({ name: "Capture" }));
  fs.writeFileSync(path.join(root, "watch", "board", "open-the-board.mjs"), `export const url = "http://127.0.0.1:4482/";\nexport default async () => {};\n`);
  const session = "open-the-board-run", dir = path.join(root, "outputs", "watch", session), at = new Date(Date.now() - 600_000).toISOString();
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "steps.json"), JSON.stringify([{ n: 1, scenario: null, intent: "Open the board", expect: "", result: "fail", note: RAW, startedAt: at, endedAt: at, t: 0, tEnd: 900, url: "http://127.0.0.1:4482/", screenshot: null }]));
  fs.writeFileSync(path.join(dir, "snapshots.json"), "[]");
  fs.writeFileSync(path.join(dir, "session.json"), JSON.stringify({ id: session, title: "Open the board", startedAt: at, endedAt: at, video: null, problem: RAW }));
  writeRun(root, { journey: "open-the-board", title: "Open the board", at, session, dir, status: "failed", scheduled: false, error: RAW, steps: 1, changes: [] });
  const port = await freePort();
  const R = path.join(import.meta.dirname, "..");
  const ui = spawn(path.join(R, "node_modules", ".bin", "tsx"), [path.join(R, "src", "cli.ts"), "ui", "--port", String(port)], { cwd: root, env: { ...process.env, RETAKE_ROOT: root, RETAKE_MODEL: "none", RETAKE_NO_UPDATE: "1", RETAKE_OPEN: "0" }, stdio: "ignore", detached: true });
  const browser = await chromium.launch();
  try {
    for (let i = 0; i < 120; i++) { try { if ((await fetch(`http://localhost:${port}/watch`)).ok) break; } catch { /* not yet */ } await sleep(250); }
    for (const page of [`/watch?project=board`, `/watch/j/open-the-board`, `/watch/${session}`]) {
      const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await p.goto(`http://localhost:${port}${page}`); await sleep(2500);
      const html = await p.content();
      assert.doesNotMatch(html, /net::|page\.goto|ERR_CONNECTION_REFUSED/, `${page} shows no raw browser error`);
      await p.close();
    }
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await p.goto(`http://localhost:${port}/watch/${session}`); await sleep(2500);
    assert.match(await p.content(), /Your app didn’t answer\. It wasn’t running\./, "the step says it plainly");
    await p.close();
    // The files an agent reads keep the browser's own words.
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "steps.json"), "utf8"))[0].note, RAW);
  } finally {
    await browser.close();
    try { process.kill(-ui.pid!, "SIGTERM"); } catch { /* gone */ }
    fs.rmSync(root, { recursive: true, force: true });
  }
});
