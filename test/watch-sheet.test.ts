/* Watch's project screen, the spec sheet on film (kept from the Prototype round "the look of Retake", 30 Dec 2026).
   In each of the screen's states the control that state is about does what it does, and each state says its one
   thing once, in its own words:

     quiet      Check again starts a run, and Watch the run opens the run
     broken     Tell your agent saves the failure for the agent (in the shared check)
     different  That's expected accepts the change
     fixed      Show the fix makes the page that shows the fix
     every one  a test's card plays its video under the pointer, and the project switcher opens and switches

     RETAKE_UI=http://127.0.0.1:9 RETAKE_MODEL=none ./node_modules/.bin/tsx --test test/watch-sheet.test.ts */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright";
import { BASE, answer, serveWindow } from "./prototype-window.js";

type State = "quiet" | "different" | "fixed" | "working";
/** The same project of four tests in another state, with a second project for the switcher. */
function stateOf(state: State) {
  const J = answer(false) as ReturnType<typeof answer> & Record<string, unknown>;
  const today = new Date().toISOString();
  J.projects = [{ id: "p", name: "Larkspur", loud: 0 }, { id: "q", name: "Fernleaf", loud: 0 }];
  (J as Record<string, unknown>).spotted = null;
  for (const x of J.run as Record<string, unknown>[]) {
    if (x.name === "pay") { x.status = "unchanged"; delete x.failAt; delete x.reason; }
    if (x.name === "book") x.status = state === "different" ? "changed" : "unchanged";
    if (x.name === "book" && state === "fixed") x.fixed = { since: today, at: "09:10" };
  }
  J.story = { sentence: "", what: state === "different" ? "the price now says £40 an hour" : "", broke: [], different: state === "different" ? ["book"] : [], closeup: null, each: {} };
  // A run going over a quiet project: nothing on the screen's card, the run's words instead.
  if (state === "working") Object.assign(J, {
    status: "Checking now: 1 of 4, Sign in", live: "sign-in-20261230-0912", liveTitle: "Sign in", liveProject: "p",
    checking: { n: 1, total: 4, title: "Sign in", current: "sign-in", order: ["Sign in", "Book a room", "Pay", "Cancel a booking"], names: ["sign-in", "book", "pay", "later"], startedAt: new Date().toISOString() },
  });
  return J;
}

async function open(browser: Browser, state: State | "broken", width = 1440, colorScheme: "light" | "dark" = "light") {
  const page = await browser.newPage({ colorScheme, viewport: { width, height: width < 600 ? 844 : 900 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const J = state === "broken" ? { ...answer(false), projects: [{ id: "p", name: "Larkspur", loud: 1 }, { id: "q", name: "Fernleaf", loud: 0 }] } : stateOf(state);
  const posts = await serveWindow(page, { answer: J, more: { "/api/watch/share/fixes": { fixes: [{ journey: "book", title: "Book a room" }] } } });
  await page.goto(`${BASE}/watch`);
  await page.waitForSelector(".home");
  await page.waitForTimeout(300);
  return { page, posts, errors };
}

/** The words a person sees on the left of the screen (or its top), as they read: hidden parts left out. */
const seen = (page: Page) => page.evaluate(() => (document.querySelector('[data-part="side"]') as HTMLElement).innerText.replace(/\s+/g, " ").trim());
const times = (t: string) => (t.match(/\b\d\d:\d\d\b/g) || []).length;

/** On screen, and nothing else drawn over its middle. */
async function pressable(page: Page, sel: string) {
  const el = page.locator(sel).first();
  assert.ok(await el.count(), `${sel} is missing`);
  await el.evaluate((e) => e.scrollIntoView({ block: "center" }));
  const why = await el.evaluate((e) => {
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    if (!r.width || !r.height || cs.visibility === "hidden" || Number(cs.opacity) < 0.1) return "it is not visible";
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return at && (at === e || e.contains(at)) ? "" : "something else is on top of it";
  });
  assert.equal(why, "", `${sel}: ${why}`);
  return el;
}

{
  for (const width of [1440, 390]) {
    test(`at ${width}, nothing needs you: Check again starts a run, Watch the run opens it`, { timeout: 60_000 }, async () => {
      const browser = await chromium.launch({ headless: true });
      try {
        const { page, posts, errors } = await open(browser, "quiet", width);
        assert.match((await page.textContent("#move")) || "", /Watch the run/);
        assert.equal(await (await pressable(page, "#move")).getAttribute("href"), "/watch/run");
        await (await pressable(page, "[data-checkagain]")).click();
        await page.waitForTimeout(300);
        assert.ok(posts.includes("/api/watch/run"), `Check again started a run (it posted ${posts.join(", ") || "nothing"})`);
        assert.deepEqual(errors, []);
      } finally { await browser.close(); }
    });

    test(`at ${width}, something looks different: That's expected accepts it`, { timeout: 60_000 }, async () => {
      const browser = await chromium.launch({ headless: true });
      try {
        const { page, posts, errors } = await open(browser, "different", width);
        const mv = await pressable(page, "#move");
        assert.match((await mv.textContent()) || "", /That’s expected/);
        await mv.click();
        await page.waitForTimeout(300);
        assert.ok(posts.includes("/api/watch/expected"), `That's expected was sent (it posted ${posts.join(", ") || "nothing"})`);
        assert.deepEqual(errors, []);
      } finally { await browser.close(); }
    });

    test(`at ${width}, just fixed: Show the fix makes the page that shows it`, { timeout: 60_000 }, async () => {
      const browser = await chromium.launch({ headless: true });
      try {
        const { page, posts, errors } = await open(browser, "fixed", width);
        const b = await pressable(page, "[data-showfix]");
        assert.match((await b.textContent()) || "", /Show the fix/);
        await b.click();
        await page.waitForTimeout(500);
        assert.ok(posts.includes("/api/watch/share/fix"), `Show the fix made the page (it posted ${posts.join(", ") || "nothing"})`);
        assert.deepEqual(errors, []);
      } finally { await browser.close(); }
    });
  }

  test(`something broke: a test's card plays its video under the pointer, and the project switcher switches`, { timeout: 60_000 }, async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const { page, errors } = await open(browser, "broken");
      const card = await pressable(page, 'a.tcard[data-journey="book"]');
      // Its own video, asked for the moment the pointer is on it (the test's stand-in file is no video, so it goes again at once).
      const asked = page.waitForRequest("**/watch-files/s2/session.mp4", { timeout: 3000 }).then(() => true, () => false);
      await card.hover();
      assert.ok(await asked, "the card asks for its own video under the pointer");
      assert.ok(await page.locator('a.tcard[data-journey="book"].playing').count(), "the card lifts as it plays");
      await page.mouse.move(2, 2);
      // The screen redraws its header as it hears from the window; a press that lands on a menu just redrawn is pressed again.
      let to: string | null = null;
      for (let k = 0; k < 3 && to !== "q"; k++) {
        await (await pressable(page, "#projBtn")).click();
        await (await pressable(page, '#projMenu [data-p="q"]')).click();
        to = await page.waitForFunction(() => localStorage.getItem("retake-project") === "q", null, { timeout: 1500 }).then(() => "q", () => page.evaluate(() => localStorage.getItem("retake-project")));
      }
      assert.equal(to, "q", "picking Fernleaf switches the project");
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });

  {
    test(`each state says its one thing once, in its own words`, { timeout: 90_000 }, async () => {
      const browser = await chromium.launch({ headless: true });
      try {
        // Something looks different: the test is named in the verdict, its row that would only repeat it is folded, one way to watch.
        let { page } = await open(browser, "different");
        const head = (await page.textContent(".verdict-name"))?.trim() || "";
        assert.match(head, /^Book a room/, `the verdict names the test (it says “${head}”)`);
        assert.equal(await page.locator('.ins-row.chg:visible').count(), 0, "the row that repeats the verdict is folded away");
        assert.equal(await page.locator('[data-part="side"] a:visible:text-is("Watch it")').count(), 0, "one way to watch, the card's own");
        assert.equal((await page.textContent(".rt-stamp"))?.trim(), "Looks different");
        // One move and one way to see it: what changed when there is a close-up of it, otherwise the run.
        const moves = await page.locator('[data-part="side"] .card .btns > :visible').allInnerTexts();
        assert.equal(moves.length, 2, `one move and one way to see it (it offers ${moves.join(", ")})`);
        assert.equal(moves[0], "That’s expected");
        await page.close();
        // Just fixed: the verdict is the test, as in every state, and the line under it says it passes again; no time in either.
        ({ page } = await open(browser, "fixed"));
        const fixed = (await page.textContent(".verdict-name"))?.trim() || "", again = (await page.textContent(".verdict-line"))?.trim() || "";
        assert.equal(fixed, "Book a room", `the fixed verdict names the test (it says “${fixed}”)`);
        assert.match(again, /^Passes again\.$/, `under it (it says “${again}”)`);
        assert.equal(times(fixed + again), 0, "no time in the verdict");
        assert.equal((await page.textContent(".rt-stamp"))?.trim(), "Fixed");
        assert.equal(times(await seen(page)), 1, "the time is said once, on the plate");
        await page.close();
        // Nothing needs you.
        ({ page } = await open(browser, "quiet"));
        assert.equal((await page.textContent(".rt-stamp"))?.trim(), "All passed");
        const top = (sel: string) => page.locator(sel).first().evaluate((e) => e.getBoundingClientRect().top);
        const [st, none, mv] = [await top(".rt-stamp"), await top(".ins-none"), await top("#move")];
        assert.ok(st < none && none < mv, `the stamp, then what it means for you, then the move (tops ${st}, ${none}, ${mv})`);
        // The plate: what it is about, one reading, a segment per test, and no line when nothing needs you.
        assert.match((await page.textContent(".rt-plate-band")) || "", /^Last run · 4 tests/, "what the plate is about, and how many tests the bar stands for");
        assert.match((await page.textContent(".rt-read")) || "", /^(\d)of \1 passed$/);
        assert.equal(await page.locator(".rt-seg").count(), 4);
        assert.equal(await page.locator(".rt-call").count(), 0, "no line when nothing needs you");
        // No bar of segments that all look the same; it stays only to show a test that was not run.
        assert.equal(await page.locator(".rt-segs:visible").count(), (await page.locator(".rt-seg.none").count()) ? 1 : 0, "the bar only when it says something");
        assert.equal(await page.locator('[data-part="marks"]:visible').count(), 0, "the screen's counts, said by the plate instead");
        await page.close();
        // Something broke.
        ({ page } = await open(browser, "broken"));
        assert.equal((await page.textContent(".rt-stamp"))?.trim(), "Broke");
        const failed = await page.locator('a.tcard[data-status="failed"]').count();
        assert.ok(failed > 0);
        assert.equal(await page.locator(".rt-seg.broke").count(), failed, "a red segment for each test that broke");
        const calls = await page.locator(".rt-call").allInnerTexts();
        assert.equal(calls.length, await page.locator(".rt-seg:not(.held):not(.none)").count(), `a line from each test that needs you to its name and what happened (${calls.join(" | ")})`);
        // Each line names the test and says what happened in the run's own words, never the caption under its frame again.
        const verdict = ((await page.textContent(".card.loud .ct, .verdict-name")) || "").replace(/^[✓✕△]\s*/, "").trim();
        for (const c of calls) if (c !== verdict) assert.match(c, /^[^:]+: \S/, `a test's name and what happened (${c})`);
        assert.ok(calls.includes(verdict), `the verdict's own test is named only, the verdict says what happened (${calls.join(" | ")}; verdict ${verdict})`);
        // Where the run says why it broke, the line says so, never the caption under its frame again.
        const pay = calls.find((c) => c.startsWith("Pay"));
        if (pay) assert.doesNotMatch(pay, /broke at step/i, `the reason, not the caption (${pay})`);
        // Lines never cross a label: every line's x sits outside each label on a row above its own.
        const crossed = await page.evaluate(() => {
          const els = [...document.querySelectorAll(".rt-call")].map((c) => ({ r: c.getBoundingClientRect(), row: +getComputedStyle(c).getPropertyValue("--row") || 0, line: (c.previousElementSibling as HTMLElement).getBoundingClientRect() }));
          return els.some((p) => els.some((q) => q !== p && q.row > p.row && q.line.left >= p.r.left && q.line.left <= p.r.right));
        });
        assert.equal(crossed, false, "no line runs through another test's label");
        await page.close();
      } finally { await browser.close(); }
    });

    for (const width of [1440, 390]) test(`at ${width}, a run going: it says what it is checking and the last run's numbers as the last run's`, { timeout: 60_000 }, async () => {
      const browser = await chromium.launch({ headless: true });
      try {
        const { page, errors } = await open(browser, "working", width);
        const words = await seen(page);
        assert.doesNotMatch(words, /Nothing needs you/, "never “Nothing needs you” while a run goes");
        assert.ok(await page.locator(".ins-what-now .ins-now:visible").count(), "what is being checked is on screen");
        // "Checking Book a room…": the CHECKING label says the verb, the line under it the test.
        assert.equal(await page.locator(".rt-stamp").count(), 0, "no stamp on a verdict not reached yet");
        assert.equal(await page.locator(".rt-checking:visible").count(), 1, "the CHECKING label instead");
        assert.match((await page.textContent(".rt-plate-band")) || "", /^Now · checking/, "the plate is this run's, as it goes");
        assert.match((await page.textContent(".rt-read")) || "", /^0of 4 checked$/, "how many it has checked, filling as tests finish");
        assert.equal(await page.locator(".rt-plate-foot:visible").count(), 0, "no Took while it goes");
        assert.equal(await page.locator(".rt-seg.going").count(), 1, "the test being checked, marked on the bar");
        assert.deepEqual(errors, []);
      } finally { await browser.close(); }
    });
  }

  for (const scheme of ["light", "dark"] as const) for (const width of [1440, 390]) test(`at ${width} on a ${scheme} page: the run is on film, its holes cut through to the page`, { timeout: 60_000 }, async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const { page, errors } = await open(browser, "broken", width, scheme);
      // A frame playing under the pointer stays in its strip.
      const box = await page.locator('a.tcard[data-journey="book"]').boundingBox();
      await page.locator('a.tcard[data-journey="book"]').hover();
      await page.waitForTimeout(400);
      const moved = await page.locator('a.tcard[data-journey="book"]').boundingBox();
      assert.deepEqual([moved!.width, moved!.height].map(Math.round), [box!.width, box!.height].map(Math.round), "the frame playing does not grow out of the strip");
      await page.mouse.move(2, 2);
      const f = await page.evaluate(() => {
        const cards = [...document.querySelectorAll(".home .cards .tcard")] as HTMLElement[];
        const page = getComputedStyle(document.body).backgroundColor;
        return {
          cards: cards.length,
          holes: cards.filter((c) => getComputedStyle(c, "::before").content !== "none" && getComputedStyle(c, "::after").content !== "none").length,
          hole: getComputedStyle(cards[0], "::before").backgroundColor,
          film: getComputedStyle(cards[0]).backgroundColor, page,
          rows: new Set(cards.map((c) => Math.round(c.getBoundingClientRect().top))).size,
          gaps: cards.slice(1).filter((c, i) => Math.round(c.getBoundingClientRect().top) === Math.round(cards[i].getBoundingClientRect().top) && Math.round(c.getBoundingClientRect().left - cards[i].getBoundingClientRect().right) !== 0).length,
        };
      });
      assert.equal(f.holes, f.cards, "every frame carries its piece of the strip, holes top and bottom (or down the sides)");
      const lum = (c: string) => { const [r, g, b] = (c.match(/[\d.]+/g) || []).map(Number); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      // The holes are lighter than the film, so light comes through them: the page itself on paper, a lit grey on a dark page.
      const lit = lum(f.hole) - lum(f.film);
      assert.ok(lit > 40, `light comes through the holes (they are ${lit.toFixed(1)} lighter than the film)`);
      if (scheme === "light") assert.equal(f.hole, f.page, "on paper the holes are the paper, cut through the film");
      else assert.ok(lum(f.film) < lum(f.page), "on a dark page the film is darker than the page, never a grey slab");
      assert.equal(f.gaps, 0, "frames side by side join into one strip");
      if (width === 390) assert.equal(f.rows, f.cards, "on a phone the strip runs down, one frame under the other");
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });
}
