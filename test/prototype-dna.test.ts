/* The DNA round of Watch's project screen (prototype/watch-dna.json): One sentence, The spec sheet and The dial.
   First the check every concept passes (test/prototype-concepts.test.ts, run over this round); then, in each
   version and in each of the screen's four states, the control that state is about does what it does on the
   screen as kept:

     quiet      Check again starts a run, and Watch the run opens the run
     broken     Tell your agent saves the failure for the agent (in the shared check)
     different  That's expected accepts the change
     fixed      Show the fix makes the page that shows the fix
     every one  a test's card plays its video under the pointer, and the project switcher opens and switches

     RETAKE_UI=http://127.0.0.1:9 RETAKE_MODEL=none ./node_modules/.bin/tsx --test test/prototype-dna.test.ts
     CONCEPT=sheet …   one version only */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { loadPrototype } from "../src/prototype/versions.js";
import { switcherScript } from "../src/prototype/switcher.js";
import { BASE, answer, serveWindow } from "./prototype-window.js";

process.env.PROTOTYPE ||= "prototype/watch-dna.json";
await import("./prototype-concepts.test.js");

const FILE = path.resolve(import.meta.dirname, "..", process.env.PROTOTYPE);
const P = loadPrototype(FILE, `${BASE}/watch`);
const ONLY = process.env.CONCEPT?.trim();
const IDS = ["current", ...P.versions.map((v) => v.id).filter((id) => id !== "current")].filter((id) => !ONLY || id === ONLY);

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

async function open(browser: Browser, id: string, state: State | "broken", width = 1440) {
  const page = await browser.newPage({ viewport: { width, height: width < 600 ? 844 : 900 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const J = state === "broken" ? { ...answer(false), projects: [{ id: "p", name: "Larkspur", loud: 1 }, { id: "q", name: "Fernleaf", loud: 0 }] } : stateOf(state);
  const posts = await serveWindow(page, { answer: J, more: { "/api/watch/share/fixes": { fixes: [{ journey: "book", title: "Book a room" }] } } });
  await page.exposeBinding("__retakeProtoAct", () => {});
  await page.addInitScript(switcherScript(P));
  await page.addInitScript((v) => { if (!sessionStorage.getItem("set")) { localStorage.setItem("retake.version", v); sessionStorage.setItem("set", "1"); } }, id);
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

for (const id of IDS) {
  for (const width of [1440, 390]) {
    test(`"${id}" at ${width}, nothing needs you: Check again starts a run, Watch the run opens it`, { timeout: 60_000 }, async () => {
      const browser = await chromium.launch({ headless: true });
      try {
        const { page, posts, errors } = await open(browser, id, "quiet", width);
        assert.equal(await page.evaluate(() => document.documentElement.dataset.concept || "current"), id);
        assert.match((await page.textContent("#move")) || "", /Watch the run/);
        assert.equal(await (await pressable(page, "#move")).getAttribute("href"), "/watch/run");
        await (await pressable(page, "[data-checkagain]")).click();
        await page.waitForTimeout(300);
        assert.ok(posts.includes("/api/watch/run"), `Check again started a run (it posted ${posts.join(", ") || "nothing"})`);
        assert.deepEqual(errors, []);
      } finally { await browser.close(); }
    });

    test(`"${id}" at ${width}, something looks different: That's expected accepts it`, { timeout: 60_000 }, async () => {
      const browser = await chromium.launch({ headless: true });
      try {
        const { page, posts, errors } = await open(browser, id, "different", width);
        const mv = await pressable(page, "#move");
        assert.match((await mv.textContent()) || "", /That’s expected/);
        await mv.click();
        await page.waitForTimeout(300);
        assert.ok(posts.includes("/api/watch/expected"), `That's expected was sent (it posted ${posts.join(", ") || "nothing"})`);
        assert.deepEqual(errors, []);
      } finally { await browser.close(); }
    });

    test(`"${id}" at ${width}, just fixed: Show the fix makes the page that shows it`, { timeout: 60_000 }, async () => {
      const browser = await chromium.launch({ headless: true });
      try {
        const { page, posts, errors } = await open(browser, id, "fixed", width);
        const b = await pressable(page, "[data-showfix]");
        assert.match((await b.textContent()) || "", /Show the fix/);
        await b.click();
        await page.waitForTimeout(500);
        assert.ok(posts.includes("/api/watch/share/fix"), `Show the fix made the page (it posted ${posts.join(", ") || "nothing"})`);
        assert.deepEqual(errors, []);
      } finally { await browser.close(); }
    });
  }

  test(`"${id}", something broke: a test's card plays its video under the pointer, and the project switcher switches`, { timeout: 60_000 }, async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const { page, errors } = await open(browser, id, "broken");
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

  if (id !== "current") {
    test(`"${id}": each state says its one thing once, in its own words`, { timeout: 90_000 }, async () => {
      const browser = await chromium.launch({ headless: true });
      try {
        // Something looks different: the test is named in the verdict, its row that would only repeat it is folded, one way to watch.
        let { page } = await open(browser, id, "different");
        const head = (await page.textContent(".dna-h"))?.trim() || "";
        assert.match(head, /^Book a room/, `the verdict names the test (it says “${head}”)`);
        assert.equal(await page.locator('.ins-row.chg:visible').count(), 0, "the row that repeats the verdict is folded away");
        assert.equal(await page.locator('[data-part="side"] a:visible:text-is("Watch it")').count(), 0, "one way to watch, the card's own");
        if (id === "dial") assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".card .ct")!).textTransform), "none", "the page's own words keep their case");
        if (id === "sheet") assert.match((await page.textContent(".sh-stamp")) || "", /^Looks different/);
        await page.close();
        // Just fixed: the verdict says what passes again, with no time in it.
        ({ page } = await open(browser, id, "fixed"));
        const fixed = (await page.textContent(".dna-h"))?.trim() || "";
        assert.match(fixed, /passes again\.$/i, `the fixed verdict (it says “${fixed}”)`);
        assert.equal(times(fixed), 0, "no time in the verdict");
        if (id === "sheet") { assert.match((await page.textContent(".sh-stamp")) || "", /^FixedSeen in the run$/); assert.equal(times(await seen(page)), 1, "the time is said once, on the plate"); }
        await page.close();
        // Nothing needs you.
        ({ page } = await open(browser, id, "quiet"));
        if (id === "sheet") assert.match((await page.textContent(".sh-stamp")) || "", /^All held/);
        if (id === "sentence") assert.equal(times(await seen(page)), 0, "the time is the run's, said over the run only");
        await page.close();
        // Something broke.
        ({ page } = await open(browser, id, "broken"));
        if (id === "sheet") assert.match((await page.textContent(".sh-stamp")) || "", /^Broke/);
        if (id === "dial") assert.equal(await page.locator('[data-part="marks"] > div:visible').count(), 2, "the counts leave out Broke, which the dial and the verdict say");
        await page.close();
      } finally { await browser.close(); }
    });

    for (const width of [1440, 390]) test(`"${id}" at ${width}, a run going: it says what it is checking and the last run's numbers as the last run's`, { timeout: 60_000 }, async () => {
      const browser = await chromium.launch({ headless: true });
      try {
        const { page, errors } = await open(browser, id, "working", width);
        const words = await seen(page);
        assert.doesNotMatch(words, /Nothing needs you/, "never “Nothing needs you” while a run goes");
        assert.ok(await page.locator(".ins-what-now .ins-now:visible").count(), "what is being checked is on screen");
        // "Checking Book a room…": the sheet says the verb on its CHECKING label, the others in the line itself.
        if (id !== "sheet") assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".ins-what-now .ins-now")!, "::before").content), '"Checking "');
        if (id === "sheet") {
          assert.equal(await page.locator(".sh-stamp").count(), 0, "no stamp on a verdict not reached yet");
          assert.equal(await page.locator(".sh-checking:visible").count(), 1, "the CHECKING label instead");
          assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-part="marks"]')!, "::before").content), '"Last run"');
        } else {
          assert.match((await page.textContent(".dna-last")) || "", /^Last run: 3 passed$/);
          assert.doesNotMatch(words.replace(/Last run: 3 passed/i, ""), /3 passed/i, "the numbers are only said as the last run's");
        }
        if (id === "dial") {
          assert.equal(await page.locator(".dl-dial text.big").count(), 0, "no number in the dial that reads as needing you");
          assert.match((await page.textContent(".dl-dial")) || "", /Checking\s*1 of 4/);
        }
        assert.deepEqual(errors, []);
      } finally { await browser.close(); }
    });
  }
}
