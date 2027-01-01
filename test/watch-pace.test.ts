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

test("a paced press lands near the lower right of what it presses, where Gold's tip leaves the words readable", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    humanPace(page);
    await page.setContent(`<!doctype html><body style="margin:0">
      <button id="send" style="position:absolute;left:40px;top:40px;width:140px;height:40px">Send invoice</button>
      <input id="tick" type="checkbox" style="position:absolute;left:40px;top:120px">
      <script>window.at = {}; addEventListener('click', (e) => { window.at[e.target.id] = [e.clientX, e.clientY]; }, true);</script></body>`);
    await page.getByRole("button", { name: "Send invoice" }).click();
    await page.check("#tick");
    const at = await page.evaluate(() => (window as unknown as { at: Record<string, [number, number]> }).at);
    assert.ok(Math.abs(at.send[0] - (40 + 140 - 12)) <= 1.5 && Math.abs(at.send[1] - (40 + 0.78 * 40)) <= 1.5, `pressed at ${at.send}`);
    const box = await page.locator("#tick").boundingBox();
    assert.ok(box && Math.abs(at.tick[0] - (box.x + box.width / 2)) <= 1.5, "a checkbox: at its middle");
    // A caller's own position still wins.
    await page.click("#send", { position: { x: 5, y: 5 } });
    const again = await page.evaluate(() => (window as unknown as { at: Record<string, [number, number]> }).at.send);
    assert.deepEqual(again.map(Math.round), [47, 47], "its own point, from inside the 2 px border");
  } finally {
    await browser.close();
  }
});
