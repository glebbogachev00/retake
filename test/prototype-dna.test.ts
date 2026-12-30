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

type State = "quiet" | "different" | "fixed";
/** The same project of four tests in another state, with a second project for the switcher. */
function stateOf(state: State) {
  const J = answer(false) as ReturnType<typeof answer> & Record<string, unknown>;
  const today = new Date().toISOString();
  J.projects = [{ id: "p", name: "Larkspur", loud: 0 }, { id: "q", name: "Fernleaf", loud: 0 }];
  J.spotted = null;
  for (const x of J.run as Record<string, unknown>[]) {
    if (x.name === "pay") { x.status = "unchanged"; delete x.failAt; delete x.reason; }
    if (x.name === "book") x.status = state === "different" ? "changed" : "unchanged";
    if (x.name === "book" && state === "fixed") x.fixed = { since: today, at: "09:10" };
  }
  J.story = { sentence: "", what: state === "different" ? "the price now says £40 an hour" : "", broke: [], different: state === "different" ? ["book"] : [], closeup: null, each: {} };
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
  await page.waitForSelector(".card");
  await page.waitForTimeout(300);
  return { page, posts, errors };
}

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
      await (await pressable(page, "#projBtn")).click();
      const other = await pressable(page, '#projMenu [data-p="q"]');
      await other.click();
      assert.equal(await page.evaluate(() => localStorage.getItem("retake-project")), "q", "picking Fernleaf switches the project");
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });
}
