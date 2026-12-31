/* A step's still never holds Retake's drawn cursor or its press ring: they are for the video only, so a
   page that draws its own cursor over the picture (the client view of a fix) never shows two. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { startWatch } from "../src/watch.js";
import { decodePng } from "../src/watch/compare.js";

test("a step's still has no cursor in it, while the page still draws one for the video", { timeout: 60_000 }, async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "retake-stills-"));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
    const w = await startWatch(page, { title: "Stills", ui: "http://127.0.0.1:9", out });
    // A plain white page, so any drawn cursor is the only dark thing on it.
    await page.goto("data:text/html," + encodeURIComponent(`<body style="margin:0;background:#fff"><button id="go" style="position:absolute;left:180px;top:130px;width:40px;height:40px;opacity:0">Go</button></body>`));
    await w.step("Press Go", "Pressed");
    await page.mouse.move(200, 150);
    await page.click("#go");
    await page.waitForTimeout(150);
    // The cursor is on the page, for the video.
    assert.equal(await page.locator('[data-retake="cursor"] img').count(), 1, "drawn for the video");
    assert.equal(await page.$eval('[data-retake="cursor"]', (e) => getComputedStyle(e).opacity), "1");
    await w.result(true, "pressed");
    const { dir } = await w.end();
    const steps = JSON.parse(fs.readFileSync(path.join(dir, "steps.json"), "utf8"));
    const shot = path.join(dir, steps[0].screenshot);
    assert.ok(fs.existsSync(shot), "the step has a still");
    // The still, re-encoded as PNG to read its pixels: no dark pixel anywhere near where the cursor was.
    const png = path.join(out, "still.png");
    const p2 = await browser.newPage({ viewport: { width: 400, height: 300 } });
    await p2.goto("data:text/html," + encodeURIComponent(`<body style="margin:0"><img src="data:image/jpeg;base64,${fs.readFileSync(shot).toString("base64")}" style="display:block"></body>`));
    await p2.screenshot({ path: png, clip: { x: 0, y: 0, width: 400, height: 300 } });
    const img = decodePng(fs.readFileSync(png))!;
    let dark = 0;
    for (let y = 100; y < 220; y++) for (let x = 150; x < 260; x++) { const i = (y * img.width + x) * 4; if (img.data[i] < 120 && img.data[i + 1] < 120 && img.data[i + 2] < 120) dark++; }
    assert.equal(dark, 0, `no cursor in the still (${dark} dark pixels where it was)`);
    // And the snapshot a journey keeps of the step is taken the same way.
    const { NO_CURSOR } = await import("../src/watch.js");
    assert.match(NO_CURSOR, /\[data-retake="cursor"\]/);
  } finally { await browser.close(); }
});
