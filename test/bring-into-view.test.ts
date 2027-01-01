/** Before a press or typing, a target near the bottom is brought into view by only as much as it needs, so the top of
    the page (the app's notice of what the last press did) stays in frame: a first user's Show video lost "Payment of
    $640.00 recorded" off its top edge when the field was centred. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { bringIntoView } from "../src/record.js";

test("a field near the bottom moves just into the safe zone; the notice at the top stays in frame", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.setContent(`<body style="margin:0;font:16px sans-serif"><div id="notice" style="position:absolute;top:60px;left:40px;height:28px">Payment of $640.00 recorded.</div>
      <input id="pay" style="position:absolute;top:690px;left:40px;height:30px"><div style="height:1400px"></div></body>`);
    await bringIntoView(page, "#pay", 5000);
    const pay = (await page.locator("#pay").boundingBox())!, notice = (await page.locator("#notice").boundingBox())!;
    assert.ok(pay.y + pay.height <= 720 - 720 * 0.06 + 1, `the field is clear of the bottom edge (${pay.y})`);
    assert.ok(notice.y >= 0, `the notice at the top is still in frame (${notice.y})`);
    // Far below, it still comes into view.
    await page.evaluate(() => { const d = document.createElement("button"); d.id = "far"; d.textContent = "Far"; d.style.cssText = "position:absolute;top:1300px;left:40px"; document.body.append(d); });
    await bringIntoView(page, "#far", 5000);
    const far = (await page.locator("#far").boundingBox())!;
    assert.ok(far.y >= 0 && far.y + far.height <= 720, `brought into view (${far.y})`);
  } finally { await browser.close(); }
});
