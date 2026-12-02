// w.ignore(): left out of the comparison like a mask, but never covered — the person sees it as it is.
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { maskScript } from "../src/watch/page-scripts.js";

test("an ignored region is not blurred or boxed, a masked one is, and both are left out of the comparison", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(`<p class="stamp">Updated 3 minutes ago</p><input class="secret" type="password" value="hunter2">`);
    await page.evaluate(maskScript({ add: [".stamp"], quiet: true }));
    await page.evaluate(maskScript({ add: [".secret"] }));
    await page.waitForTimeout(200);   // two frames: the boxes are drawn on the next one
    const seen = await page.evaluate(() => ({
      stamp: getComputedStyle(document.querySelector(".stamp")!).filter,
      secret: getComputedStyle(document.querySelector(".secret")!).filter,
      boxes: [...document.querySelectorAll('[data-retake="mask"] > div')].filter((b) => (b as HTMLElement).style.display !== "none").length,
      listed: (window as unknown as { __retakeMask: { list(): string[] } }).__retakeMask.list(),
    }));
    assert.equal(seen.stamp, "none", "the ignored text is shown as it is");
    assert.match(seen.secret, /blur/, "the secret is blurred");
    assert.equal(seen.boxes, 1, "one box: the secret's, none for the ignored text");
    assert.deepEqual(seen.listed, [".stamp", ".secret"], "both are left out of the text and picture compared");
    // Unmasking an ignored region forgets it.
    await page.evaluate(maskScript({ remove: [".stamp"] }));
    assert.deepEqual(await page.evaluate(() => (window as unknown as { __retakeMask: { list(): string[] } }).__retakeMask.list()), [".secret"]);
  } finally {
    await browser.close();
  }
});
