/* Every action is shown, never a silent jump (31 Dec 2026: "we don't have any visual way to show a refresh. It
   just looks like it goes to the next step and then there is an error"). A watched run records what a page did
   besides a press (typing, a reload, a new page, Back) from what the browser itself says; the footage says it on
   the page (a reload is pressed on a small control, dips and says "Refreshed"); a review's replay shows the same
   from the record (RetakeMotion's say, reload and type); and nothing is said that was not recorded. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { chromium, type Page } from "playwright";
import { ffmpegBin } from "../src/media-bin.js";
import { startWatch } from "../src/watch.js";
import { wentOf } from "../src/watch/fix-share.js";
import type { StepRecord } from "../src/watch/session.js";

const SRC = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "ui", "motion.js"), "utf8");

/** Two pages: A (a link to B), and B (a name field, a password). */
function site(): Promise<{ url: string; close: () => void }> {
  const page = (title: string, body: string) => `<!doctype html><title>${title}</title><body style="margin:0;font:16px sans-serif;padding:60px">${body}</body>`;
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(req.url?.startsWith("/b") ? page("B", `<input id="name" style="width:200px;height:30px"> <input id="pw" type="password" style="width:120px;height:30px">`) : page("A", `<a id="go" href="/b">Go to B</a>`));
  });
  return new Promise((ok) => server.listen(Number(process.env.RETAKE_TEST_PORT) || 0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, close: () => server.close() })));
}

const said = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll('[data-retake="cursor"] span')).map((e) => e.textContent));

test("a watched run records typing and every page arriving, and the footage says each one on the page", { timeout: 90_000 }, async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "retake-actions-"));
  const app = await site();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
    const w = await startWatch(page, { title: "Actions", ui: "http://127.0.0.1:9", out });
    await w.step("Open A", "A");
    await page.goto(app.url + "/a");
    assert.deepEqual(await said(page), [], "the first page of the run is where it starts: nothing said");
    await w.result(true, "A");
    await w.step("Go to B", "B");
    await page.click("#go");
    await page.waitForURL("**/b");
    await page.waitForFunction(() => document.querySelector('[data-retake="cursor"] span'));
    assert.deepEqual(await said(page), ["Opened /b"], "a new page says where it went");
    await w.result(true, "B");
    await w.step("Type a name and a password", "Typed");
    await page.fill("#name", "Maya Chen");
    await page.fill("#pw", "hunter22");
    await page.click("#name");
    await page.waitForTimeout(1100);
    await w.result(true, "typed");
    await w.step("Refresh", "B again");
    await page.reload();
    await page.waitForFunction(() => Array.from(document.querySelectorAll('[data-retake="cursor"] span')).some((e) => e.textContent === "Refreshed"));
    assert.equal(await page.locator("[data-retake-reload]").count(), 0, "the Refresh pill went with the page it was pressed on");
    await w.result(true, "reloaded");
    await w.step("Back", "A");
    await page.goBack();
    await page.waitForFunction(() => Array.from(document.querySelectorAll('[data-retake="cursor"] span')).some((e) => (e.textContent || "").startsWith("Back to")));
    assert.deepEqual(await said(page), ["Back to /a"]);
    await w.result(true, "back");
    const { dir } = await w.end();
    const steps = JSON.parse(fs.readFileSync(path.join(dir, "steps.json"), "utf8")) as StepRecord[];
    assert.deepEqual(steps[1].pages?.map((p) => [p.kind, p.how, new URL(p.url).pathname]), [["nav", "page", "/b"]]);
    const typed = (steps[2].acts ?? []).filter((a) => a.kind === "type");
    assert.deepEqual(typed.map((a) => [a.text, a.secret ?? false]), [["Maya Chen", false], ["", true]], "what was typed, and never a password");
    assert.ok(typed.every((a) => a.box && a.box.width > 0), "each with its field's box");
    assert.ok(typed[0].t >= steps[2].t && typed[0].t < typed[1].t, "in the order typed, on the video's clock");
    const reload = steps[3].pages?.find((p) => p.kind === "reload");
    assert.ok(reload, "the reload is recorded");
    assert.match(reload!.still ?? "", /^shots\/press-\d+\.jpg$/, "with the screen it was pressed on");
    assert.ok(!(steps[3].acts ?? []).some((a) => a.kind === "click"), "the press on Retake's own reload control is not the page's");
    assert.deepEqual(steps[4].pages?.map((p) => [p.kind, p.how]), [["nav", "back"]]);
    // The last words said ("Back to /a") stay in the video long enough to read: it ends no sooner than 1.6 s after.
    const probe = spawnSync(ffmpegBin(), ["-hide_banner", "-i", path.join(dir, "session.mp4")], { encoding: "utf8" });
    const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(probe.stderr);
    assert.ok(d, "the run has a video");
    const length = (+d![1] * 3600 + +d![2] * 60 + +d![3]) * 1000, back = steps[4].pages![0].t;
    assert.ok(length - back >= 1600, `the video holds ${Math.round(length - back)} ms after Back is said`);
    // In words, as a review says them; only real moves.
    assert.deepEqual(steps.map((s) => wentOf(s, steps).map((x) => x.words)), [[], ["Opened /b"], [], ["Refreshed"], ["Back to /a"]]);
  } finally { await browser.close(); app.close(); }
});

test("the footage says nothing until the recording turns it on: a dry run and a demo's setup stay silent", { timeout: 60_000 }, async () => {
  const app = await site();
  const browser = await chromium.launch({ headless: true });
  try {
    const { SAY_SCRIPT } = await import("../src/watch/page-scripts.js");
    const ctx = await browser.newContext();
    await ctx.addInitScript(SAY_SCRIPT);
    const page = await ctx.newPage();
    await page.goto(app.url + "/a");
    await page.goto(app.url + "/b");
    await page.reload();
    await page.waitForTimeout(300);
    assert.deepEqual(await said(page), [], "silent");
    assert.equal(await page.evaluate("window.__retakeReloadCue()"), false, "and no reload control");
    await ctx.exposeBinding("__retakeSaying", () => true);
    await page.reload();
    await page.waitForFunction(() => document.querySelector('[data-retake="cursor"] span'));
    assert.deepEqual(await said(page), ["Refreshed"]);
    assert.equal(await page.locator('[data-retake="cursor"][style*="inset"]').count(), 1, "the page dips");
  } finally { await browser.close(); app.close(); }
});

/** A stage with one window, the module loaded from its file. */
async function stage(page: Page) {
  await page.setContent(`<!doctype html><style>body{margin:0}#stage{position:relative;width:800px;height:500px;background:#eee}</style><div id="stage"></div>`);
  await page.addScriptTag({ content: SRC });
  await page.evaluate("window.S = RetakeMotion.stage(document.getElementById('stage')); window.log = [];");
}

test("a review's replay: typing appears key by key beside a parked arrow; a reload is pressed, dips and says so", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    await stage(page);
    await page.evaluate(`(() => { const t = S.begin(); S.type([{ box: { left: 100, top: 100, width: 220, height: 32 }, text: 'Design review' }], t, { outline: () => log.push('outline') }).then(() => log.push('typed')); })()`);
    await page.waitForFunction("document.querySelector('.rm-typed span') && document.querySelector('.rm-typed span').textContent.length > 0 && document.querySelector('.rm-typed span').textContent.length < 13");
    const parked = await page.evaluate(`({ x: parseFloat(S.single.style.left), y: parseFloat(S.single.style.top) })`) as { x: number; y: number };
    assert.deepEqual(parked, { x: 100 + 220 + 8, y: 100 + 32 * 0.45 }, "the arrow parks just beside the field, never over the text");
    await page.waitForFunction("log.includes('typed')", null, { timeout: 4000 });
    assert.equal(await page.textContent(".rm-typed span"), "Design review");
    assert.deepEqual(await page.evaluate("log"), ["outline", "typed"], "the field is outlined once typed");
    // A secret is dots, never its text.
    await page.evaluate(`(() => { const t = S.begin(); S.type([{ box: { left: 100, top: 200, width: 220, height: 32 }, secret: true, text: 'x' }], t); })()`);
    await page.waitForFunction("document.querySelector('.rm-typed span') && document.querySelector('.rm-typed span').textContent.length === 8", null, { timeout: 4000 });
    assert.match(await page.textContent(".rm-typed span") ?? "", /^•{8}$/);
    // A reload: Retake's "Refresh" pill at the top centre, the press on it, then the dip, and the pill says "Refreshed".
    await page.evaluate(`(() => { const t = S.begin(); window.box = { left: 0, top: 0, width: 800, height: 500 }; S.reload([{ box }], t, { swap: () => { log.push('swap'); } }).then(() => log.push('reloaded')); })()`);
    await page.waitForSelector(".rm-say.cue.on");
    assert.equal(await page.locator(".rm-typed").count(), 0, "a new demonstration clears what the last one typed");
    assert.equal(await page.textContent(".rm-say span"), "Refresh");
    const cue = await page.$eval(".rm-say", (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; });
    assert.equal(cue[0], 400, "at the top centre of the window");
    await page.waitForFunction("log.includes('swap')", null, { timeout: 4000 });
    // Near its lower right, as every press is, so "Refresh" stays readable (RetakeMotion.aim).
    const pill = await page.$eval(".rm-say", (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; });
    const [px, py, clicked] = await page.evaluate(`[parseFloat(S.single.style.left), parseFloat(S.single.style.top), S.single.classList.contains('click')]`) as [number, number, boolean];
    assert.ok(clicked && px > cue[0] && px < pill[2] && py > cue[1] - 2 && py < pill[3], `pressed on the pill, near its lower right (${px}, ${py} in ${pill})`);
    assert.equal(await page.locator(".rm-dip").count(), 1, "the page dips as it comes in");
    assert.equal(await page.locator(".rm-say").count(), 1, "the same pill, now saying it");
    assert.equal(await page.textContent(".rm-say span"), "Refreshed");
    await page.waitForFunction("log.includes('reloaded')", null, { timeout: 4000 });
    // Pause holds the words where they are; cancel takes them away.
    await page.evaluate(`(() => { const t = S.begin(); S.say([{ box, kind: 'nav', words: 'Opened /cart' }], t); })()`);
    await page.waitForSelector(".rm-say.on");
    await page.evaluate("S.pause()");
    await page.waitForTimeout(2200);
    assert.equal(await page.locator(".rm-say.on").count(), 1, "paused, the words stay");
    await page.evaluate("S.cancel()");
    assert.equal(await page.locator(".rm-say").count(), 0, "a step chosen: gone at once");
  } finally { await browser.close(); }
});

test("reduced motion: the typed text at once, no dip, the words without a fade", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await stage(page);
    await page.evaluate(`(() => { const t = S.begin(); S.type([{ box: { left: 100, top: 100, width: 220, height: 32 }, text: 'Design review' }], t); })()`);
    await page.waitForSelector(".rm-typed");
    assert.equal(await page.textContent(".rm-typed span"), "Design review");
    await page.evaluate(`(() => { const t = S.begin(); S.reload([{ box: { left: 0, top: 0, width: 800, height: 500 } }], t); })()`);
    await page.waitForSelector(".rm-say.on", { timeout: 3000 });
    assert.equal(await page.locator(".rm-dip").count(), 0, "no dip");
    assert.equal(await page.$eval(".rm-say", (e) => getComputedStyle(e).transitionDuration), "0s");
  } finally { await browser.close(); }
});
