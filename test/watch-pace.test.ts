// A watched page moves at a person's pace: the cursor reaches a thing before
// it is pressed, and text is typed key by key instead of appearing at once.
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { humanPace, keyDelay, ARRIVE_MS, MAX_TYPE_MS } from "../src/watch/pace.js";

const PAGE = `<!doctype html><body>
<input id="name" type="text"><input id="pw" type="password"><input id="when" type="date"><textarea id="note"></textarea>
<button id="go" style="margin:200px">Go</button>
<script>
  window.keys = 0; window.moves = []; window.pressedAt = 0; window.movedAt = 0;
  addEventListener('keydown', () => { window.keys++; }, true);
  addEventListener('mousemove', (e) => { if (e.target.id === 'go' && !window.movedAt) window.movedAt = performance.now(); }, true);
  document.getElementById('go').addEventListener('click', () => { window.pressedAt = performance.now(); });
</script></body>`;

test("keys are steady and a long value never takes more than the cap", () => {
  assert.equal(keyDelay(0), 0);
  assert.ok(keyDelay(10) >= 30);
  assert.ok(keyDelay(400) * 400 <= MAX_TYPE_MS + 400 * 8);
});

test("a paced page types, waits for the cursor, and still ends with exactly the value", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const paced = await browser.newPage();
    const plain = await browser.newPage();
    humanPace(paced);
    for (const p of [paced, plain]) await p.setContent(PAGE);

    await paced.fill("#name", "Casey Admin");
    await paced.locator("#pw").fill("s3cret!");
    await paced.locator("#note").fill("Two lines\nof text");
    await paced.fill("#when", "2026-12-01");             // not a typed field: filled as before
    assert.equal(await paced.inputValue("#name"), "Casey Admin");
    assert.equal(await paced.inputValue("#pw"), "s3cret!");
    assert.equal(await paced.inputValue("#note"), "Two lines\nof text");
    assert.equal(await paced.inputValue("#when"), "2026-12-01");
    assert.ok((await paced.evaluate(() => (window as unknown as { keys: number }).keys)) >= "Casey Admin".length, "the name was typed key by key");

    await paced.getByRole("button", { name: "Go" }).click();
    const t = await paced.evaluate(() => ({ moved: (window as unknown as { movedAt: number }).movedAt, pressed: (window as unknown as { pressedAt: number }).pressedAt }));
    assert.ok(t.moved > 0 && t.pressed - t.moved >= ARRIVE_MS - 50, `the cursor was on Go ${Math.round(t.pressed - t.moved)}ms before the press`);

    // Another page in the same process is untouched.
    await plain.fill("#name", "Casey Admin");
    assert.equal(await plain.evaluate(() => (window as unknown as { keys: number }).keys), 0, "an unpaced page fills at once");
  } finally {
    await browser.close();
  }
});
