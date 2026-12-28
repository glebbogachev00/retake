// Try it yourself: the journey's presses and typing wait for the person, with the
// thing to press outlined and the value ready; "Do it for me" still does it.
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright";
import { startGuide, cardWords } from "../src/watch/guide.js";

const PAGE = `<!doctype html><body style="height:1600px">
<label for="what">What's it for</label><input id="what" type="text">
<button id="go" onclick="document.getElementById('out').textContent='Sent: '+document.getElementById('what').value">Send request</button>
<p id="out"></p></body>`;

const card = (p: Page) => p.evaluate(() => document.querySelector('[data-retake="guide"]')?.shadowRoot?.textContent ?? "");
const until = async (p: Page, fn: () => Promise<boolean>) => { for (let i = 0; i < 60; i++) { if (await fn()) return; await p.waitForTimeout(100); } throw new Error("timed out"); };

test("the card says what to do in plain words", () => {
  assert.equal(cardWords({ kind: "press", label: "Send request" }).say, "Press “Send request”. It’s outlined on the page.");
  assert.equal(cardWords({ kind: "type", label: "What's it for", value: "x", secret: false }).button, "Fill it in");
  assert.match(cardWords({ kind: "done", passed: 3, failed: 0, total: 3 }).say, /All 3 steps/);
});

test("a press and a value wait for the person; Do it for me does it", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(PAGE);
    const notes: string[] = [];
    const guide = await startGuide(page, { onNote: (t) => notes.push(t) });

    // The journey, as a script would write it.
    const journey = (async () => {
      await guide.step("Say what the licences are for", "The field holds it");
      await page.fill("#what", "Test vessel, spring survey");
      await guide.result(true, "");
      await guide.step("Send the request", "It says it was sent");
      await page.getByRole("button", { name: "Send request" }).click();
      await guide.result((await page.textContent("#out")) === "Sent: Test vessel, spring survey", "");
    })();

    // The card asks for the value and outlines the field.
    await until(page, async () => (await card(page)).includes("Type in “What's it for”"));
    assert.match(await card(page), /Test vessel, spring survey/);
    // The outline follows the card within a moment.
    await until(page, async () => (await page.getAttribute("#what", "data-retake-target")) === "");
    // The person presses Fill it in.
    await page.evaluate(() => (document.querySelector('[data-retake="guide"]')!.shadowRoot!.querySelector('[data-act="doit"]') as HTMLElement).click());

    // Then the press: the button is outlined, and the person clicks it themselves.
    await until(page, async () => (await card(page)).includes("Press “Send request”"));
    await until(page, async () => (await page.getAttribute("#go", "data-retake-target")) === "");
    const box = (await page.locator("#go").boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await journey;
    assert.equal(await page.textContent("#out"), "Sent: Test vessel, spring survey", "pressed once, by the person");
    // Two things handed over; one done by the person (the press), one by Do it for me: only the press is theirs.
    assert.equal(guide.asked, 2);
    assert.equal(guide.byThem, 1, "Do it for me is Retake doing it; the press was the person's");
    assert.equal(await page.getAttribute("#go", "data-retake-target"), null, "the outline goes once it is done");

    // A note from the card reaches the run.
    await page.evaluate(() => { const r = document.querySelector('[data-retake="guide"]')!.shadowRoot!; (r.querySelector('[data-act="note-open"]') as HTMLElement).click(); (r.querySelector("textarea") as HTMLTextAreaElement).value = "The button label is unclear"; (r.querySelector('[data-act="note-save"]') as HTMLElement).click(); });
    await until(page, async () => notes.length === 1);
    assert.equal(notes[0], "The button label is unclear");
  } finally {
    await browser.close();
  }
});

test("a value the person types themselves is accepted when it matches", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(PAGE);
    const guide = await startGuide(page, { onNote: () => {} });
    const journey = (async () => { await guide.step("Type it", ""); await page.locator("#what").fill("abc"); })();
    await until(page, async () => (await page.getAttribute("#what", "data-retake-target")) === "");
    await page.focus("#what");
    await page.keyboard.type("abc");
    await journey;
    assert.equal(await page.inputValue("#what"), "abc");
  } finally {
    await browser.close();
  }
});

test("the bar keeps its look on a page that forbids inline styles", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.route("**/*", (r) => r.fulfill({ contentType: "text/html", headers: { "content-security-policy": "default-src 'self'; style-src 'self'; script-src 'self'" }, body: PAGE }));
    await page.goto("http://strict.test/");
    const guide = await startGuide(page, { onNote: () => {} });
    void guide.step("Send the request", "It says it was sent");
    page.getByRole("button", { name: "Send request" }).click().catch(() => {});   // left waiting for the person
    await until(page, async () => (await card(page)).includes("Press “Send request”"));
    const bg = await page.evaluate(() => getComputedStyle(document.querySelector('[data-retake="guide"]')!.shadowRoot!.querySelector(".bar")!).backgroundColor);
    assert.equal(bg, "rgb(29, 28, 26)", "the bar is dark, not bare");
  } finally {
    await browser.close();
  }
});

test("pressing another button in the same form doesn't count, and leaving the path offers the way back", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const FORM = `<!doctype html><body><form action="/elsewhere" method="get"><button id="passkey">Create a passkey</button><button id="other" type="button" onclick="document.getElementById('out').textContent='Other ways'">Other ways</button></form><p id="out"></p></body>`;
    await page.route("**/*", (r) => r.fulfill({ contentType: "text/html", body: new URL(r.request().url()).pathname === "/elsewhere" ? "<!doctype html><body><h1>Somewhere else</h1></body>" : FORM }));
    await page.goto("http://app.test/start");
    const guide = await startGuide(page, { onNote: () => {} });
    const journey = (async () => { await guide.step("Press Other ways", "Other ways shows"); await page.click("#other"); })();
    await until(page, async () => (await page.getAttribute("#other", "data-retake-target")) === "");
    // The person presses the other button: the form goes, the step does not count.
    await page.mouse.click(...(await (async () => { const b = (await page.locator("#passkey").boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const; })()));
    await page.waitForURL(/elsewhere/);
    await until(page, async () => (await card(page)).includes("That left this step"));
    // Go back, and the step is there to do again.
    await page.evaluate(() => (document.querySelector('[data-retake="guide"]')!.shadowRoot!.querySelector('[data-act="back"]') as HTMLElement).click());
    await until(page, async () => (await page.getAttribute("#other", "data-retake-target").catch(() => null)) === "");
    assert.match(await card(page), /Press “Other ways”/);
    const b = (await page.locator("#other").boundingBox())!;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await journey;
    assert.equal(await page.textContent("#out"), "Other ways");
  } finally {
    await browser.close();
  }
});

test("the bar says who the test is signed in as, and a journey's pauses shrink while a person does it", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(PAGE);
    const guide = await startGuide(page, { onNote: () => {} });
    await guide.who("Test Admin");
    await until(page, async () => (await card(page)).includes("You areTest Admin"));
    const fresh = () => page.evaluate(() => document.querySelector('[data-retake="guide"]')!.shadowRoot!.querySelector(".who")!.classList.contains("fresh"));
    assert.equal(await fresh(), false, "the first account is not news");
    await guide.who("Test Staff");
    await until(page, async () => (await card(page)).includes("You areTest Staff"));
    assert.equal(await fresh(), true, "a change of account lights up");
    // A viewer's pause in the journey is cut short; "wait until quiet" gives up early instead of failing.
    const t = Date.now();
    await page.waitForTimeout(2000);
    assert.ok(Date.now() - t < 1000, `a 2 s pause took ${Date.now() - t} ms`);
    await page.route("**/poll", () => {});   // never answers: the page is never quiet
    await page.evaluate(() => { void fetch("/poll").catch(() => {}); });
    await page.waitForLoadState("networkidle", { timeout: 20_000 });
  } finally {
    await browser.close();
  }
});

test("a thing to press that never appears ends the step with a plain reason, not a bar that waits forever", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(PAGE);
    const guide = await startGuide(page, { onNote: () => {} });
    await guide.step("Put it on a computer", "A panel opens");
    await assert.rejects(page.click('button:has-text("Put on a computer")', { timeout: 1500 }), /never appeared on the page \(waited 2 seconds/);
  } finally {
    await browser.close();
  }
});

test("Stop test ends the journey at once, and what is left of it (its tidy-up) runs by itself", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(PAGE);
    const guide = await startGuide(page, { onNote: () => {} });
    await guide.step("Send the request", "It says it was sent");
    const pressing = page.click("#go");                       // waiting for the person
    await until(page, async () => (await card(page)).includes("Stop test"));
    await page.evaluate(() => (document.querySelector('[data-retake="guide"]')!.shadowRoot!.querySelector('[data-act="stop"]') as HTMLElement).click());
    await assert.rejects(pressing, (e: Error) => e.name === "StoppedByPerson");
    assert.equal(guide.stopped, true);
    // The journey's tidy-up: done by Retake, nobody asked.
    await page.fill("#what", "tidy");
    await page.click("#go");
    assert.equal(await page.textContent("#out"), "Sent: tidy");
  } finally {
    await browser.close();
  }
});

// ---------- the last card: Next, or a real ending ----------
const shadow = (p: Page, sel: string) => p.evaluate((s) => { const el = document.querySelector('[data-retake="guide"]')?.shadowRoot?.querySelector(s) as HTMLElement | null; return el ? { text: el.textContent ?? "", cls: el.className } : null; }, sel);
const press = (p: Page, act: string) => p.evaluate((a) => (document.querySelector('[data-retake="guide"]')!.shadowRoot!.querySelector(`[data-act="${a}"]`) as HTMLElement).click(), act);

test("the last card's words: Next to the next test, Close quiet; the last test says so; a test that e-mails says so", () => {
  const sum = { passed: 3, failed: 0, total: 3 };
  assert.deepEqual(cardWords({ kind: "done", ...sum, next: { title: "Admin – licences", mail: false }, project: "InDepth" }),
    { say: "All 3 steps went as expected.", button: "Next: Admin – licences", quiet: "Close" });
  assert.deepEqual(cardWords({ kind: "done", ...sum, next: { title: "Support – answered", mail: true }, project: "InDepth" }).line, "Sends real e-mail.");
  assert.deepEqual(cardWords({ kind: "done", ...sum, next: null, project: "InDepth" }),
    { say: "All 3 steps went as expected.", button: "Close", line: "That was the last test in InDepth." });
  assert.deepEqual(cardWords({ kind: "done", ...sum }), { say: "All 3 steps went as expected.", button: "Close" }, "a test tried on its own ends as it always did");
});

test("on the last card Next is the accent and Close is quiet; Next answers \"next\", Close \"close\"", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(PAGE);
    const guide = await startGuide(page, { onNote: () => {} });
    const ending = guide.done({ passed: 2, failed: 0, total: 2 }, { next: { title: "Admin – licences", mail: true }, project: "InDepth" });
    await until(page, async () => (await card(page)).includes("Next: Admin – licences"));
    assert.deepEqual(await shadow(page, '[data-act="next"]'), { text: "Next: Admin – licences", cls: "btn amber" });
    assert.deepEqual(await shadow(page, '[data-act="close"]'), { text: "Close", cls: "quiet" });
    assert.match(await card(page), /Sends real e-mail\./);
    await press(page, "next");
    assert.equal(await ending, "next");

    // The last test: Close alone, as the accent, and the card says it was the last.
    const page2 = await browser.newPage();
    await page2.setContent(PAGE);
    const g2 = await startGuide(page2, { onNote: () => {} });
    const end2 = g2.done({ passed: 1, failed: 0, total: 1 }, { next: null, project: "InDepth" });
    await until(page2, async () => (await card(page2)).includes("That was the last test in InDepth."));
    assert.equal(await shadow(page2, '[data-act="next"]'), null);
    assert.deepEqual(await shadow(page2, '[data-act="close"]'), { text: "Close", cls: "btn amber" });
    await press(page2, "close");
    assert.equal(await end2, "close");
  } finally {
    await browser.close();
  }
});

test("the bar keeps one height through every step, so the page never jumps; a new step of the same kind changes words, not elements", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
      const page = await browser.newPage({ viewport });
      await page.setContent(PAGE + '<button id="b2">Another button</button>');
      const guide = await startGuide(page, { onNote: () => {} });
      const room = () => page.evaluate(() => getComputedStyle(document.body).paddingBottom);
      const seen: string[] = [];
      const journey = (async () => {
        await guide.who("Test Admin");
        await guide.step("Say what it is for", "The field holds it");
        await page.fill("#what", "Test vessel, spring survey");
        await guide.result(true, "");
        await guide.step("Send the request", "It says it was sent");
        await page.click("#go");
        await guide.result(false, "No confirmation showed");
        await guide.step("Press another", "");
        await page.click("#b2");
      })();
      await until(page, async () => (await card(page)).includes("Type in"));
      seen.push(await room());
      await press(page, "doit");
      await until(page, async () => (await card(page)).includes("Press “Send request”"));
      seen.push(await room());
      // Same kind, new words: the bar's parts stay the very same elements.
      await page.evaluate(() => { (document.querySelector('[data-retake="guide"]')!.shadowRoot!.querySelector(".say") as HTMLElement & { __kept?: boolean }).__kept = true; });
      await press(page, "doit");
      await until(page, async () => (await card(page)).includes("Press “Another button”"));
      seen.push(await room());
      assert.equal(await page.evaluate(() => (document.querySelector('[data-retake="guide"]')!.shadowRoot!.querySelector(".say") as HTMLElement & { __kept?: boolean }).__kept === true), true, "the words changed in place");
      await press(page, "doit");
      await journey;
      await page.waitForTimeout(900);   // back to idle, the typing line
      seen.push(await room());
      assert.ok(parseFloat(seen[0]) > 0, "the page keeps room for the bar");
      assert.deepEqual(seen, seen.map(() => seen[0]), `the room at the page's end stayed the same at ${viewport.width} wide: ${seen.join(", ")}`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

// ---------- the person's field, the person's choice ----------
const FORM = `<!doctype html><body>
<label for="kind">Kind of request</label><select id="kind"><option value="">Choose…</option><option value="q">Ask a question</option><option value="bug">Report a problem</option></select>
<label for="summary">Summary</label><input id="summary" type="text">
<label for="details">Details <small>Tell us what you want to achieve, and what happened instead</small></label><textarea id="details"></textarea>
</body>`;

test("a choice named as an object ({ label }) waits for the person, with the option's words on the card", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(FORM);
    const guide = await startGuide(page, { onNote: () => {} });
    let done = false;
    const journey = (async () => { await guide.step("Say what kind", ""); await page.selectOption("#kind", { label: "Ask a question" }); done = true; })();
    await until(page, async () => (await card(page)).includes("Choose “Ask a question” in “Kind of request”"));
    await page.waitForTimeout(600);
    assert.equal(done, false, "it waits");
    assert.equal(await page.inputValue("#kind"), "", "nothing was chosen for them");
    // The person chooses it.
    await page.evaluate(() => { const s = document.getElementById("kind") as HTMLSelectElement; s.value = "q"; s.dispatchEvent(new Event("change", { bubbles: true })); });
    await journey;
    assert.equal(await page.inputValue("#kind"), "q");
    // { value } and a list of one wait too; Do it for me chooses it.
    const j2 = (async () => { await guide.step("Change it", ""); await page.selectOption("#kind", [{ value: "bug" }]); })();
    await until(page, async () => (await card(page)).includes("Choose “Report a problem”"));
    await press(page, "doit");
    await j2;
    assert.equal(await page.inputValue("#kind"), "bug");
  } finally {
    await browser.close();
  }
});

test("the caret goes to the field the card asks for, and back there after Copy; a label's help text is not its name", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(FORM);
    const guide = await startGuide(page, { onNote: () => {} });
    const journey = (async () => {
      await guide.step("Write a summary", "");
      await page.fill("#summary", "Licence for a second vessel");
      await guide.step("Write the details", "");
      await page.fill("#details", "We bought a second vessel in May.");
    })();
    await until(page, async () => (await card(page)).includes("Type in “Summary”"));
    await until(page, async () => (await page.evaluate(() => document.activeElement?.id)) === "summary");
    await press(page, "doit");
    // Just its name, and the caret is in it, not left in Summary.
    await until(page, async () => (await card(page)).includes("Type in “Details”."));
    await until(page, async () => (await page.evaluate(() => document.activeElement?.id)) === "details");
    // The person clicks elsewhere, then presses Copy: the caret goes back to Details.
    await page.focus("#summary");
    await press(page, "copy");
    await until(page, async () => (await page.evaluate(() => document.activeElement?.id)) === "details");
    // What they paste goes where the card said.
    await page.keyboard.insertText("We bought a second vessel in May.");
    await journey;
    assert.equal(await page.inputValue("#summary"), "Licence for a second vessel");
    assert.equal(await page.inputValue("#details"), "We bought a second vessel in May.");
  } finally {
    await browser.close();
  }
});
