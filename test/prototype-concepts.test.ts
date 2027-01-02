/* The check every concept must pass (docs/prototype.md, "Concepts"). It runs over every concept named in
   prototype/watch-concepts.json, the round still open (or PROTOTYPE=prototype/<file>.json), or only CONCEPT=<id>:

     RETAKE_UI=http://127.0.0.1:9 RETAKE_MODEL=none ./node_modules/.bin/tsx --test test/prototype-concepts.test.ts
     CONCEPT=camera RETAKE_UI=http://127.0.0.1:9 RETAKE_MODEL=none ./node_modules/.bin/tsx --test test/prototype-concepts.test.ts

   A concept is a look over the project screen, never other data or other wiring. So, in it, after the last run
   and while a run is going: every control of the screen is there, visible and pressable; the main button and a
   test's link do what they do on the screen as kept; nothing covers Retake's bar or stepper, and nothing of the
   screen is under the stepper at a laptop's width; nothing
   scrolls sideways at 1440 or 390; switching to it and back keeps the place (the scroll, an open share box and
   what is ticked in it); its page throws nothing; and every rule in its stylesheet is scoped to it. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Locator, type Page } from "playwright";
import { loadPrototype } from "../src/prototype/versions.js";
import { switcherScript } from "../src/prototype/switcher.js";
import { BASE, CONTROLS, CONTROL_SELECTORS, TEST_LINKS, serveWindow } from "./prototype-window.js";

// The round still open: prototype/watch-concepts.json (round 2 was decided, and its files deleted), or another
// file with PROTOTYPE=prototype/<file>.json.
const FILE = path.resolve(import.meta.dirname, "..", process.env.PROTOTYPE?.trim() || "prototype/watch-concepts.json");
const P = loadPrototype(FILE, `${BASE}/watch`);
const ALL = P.versions.map((v) => v.id).filter((id) => id !== "current");
const ONLY = process.env.CONCEPT?.trim();
const IDS = ONLY ? ALL.filter((id) => id === ONLY) : ALL;
if (ONLY && !IDS.length) throw new Error(`there is no concept "${ONLY}" in ${path.relative(process.cwd(), FILE)}; it has ${ALL.join(", ")}`);
const CSS_DIR = path.join(import.meta.dirname, "..", "src", "ui", "concepts");

/** A selector list split at its own commas, never at those inside :is(…), :where(…) or [attr="a,b"]. */
function topLevel(list: string): string[] {
  const out: string[] = [];
  let depth = 0, quote = "", cur = "";
  for (const ch of list) {
    if (quote) { if (ch === quote) quote = ""; cur += ch; continue; }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === "," && depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = ""; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Every style rule in a concept's stylesheet starts at html[data-concept="<id>"] (or [data-concept="<id>"]). */
export function unscoped(css: string, id: string): string[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const scope = [`html[data-concept="${id}"]`, `[data-concept="${id}"]`, `html[data-concept='${id}']`, `[data-concept='${id}']`];
  const bad: string[] = [];
  let i = 0, start = 0;
  const skip = (from: number) => { let d = 0; for (let k = from; k < text.length; k++) { if (text[k] === "{") d++; else if (text[k] === "}") { d--; if (!d) return k + 1; } } return text.length; };
  while (i < text.length) {
    const c = text[i];
    if (c === "{") {
      const prelude = text.slice(start, i).trim();
      if (/^@(media|supports|container|layer)\b/.test(prelude)) { i++; start = i; continue; }
      if (prelude.startsWith("@")) { i = skip(i); start = i; continue; }   // @keyframes, @font-face, @property: no selectors
      for (const sel of topLevel(prelude)) if (!scope.some((s) => sel.startsWith(s))) bad.push(sel);
      i = skip(i); start = i; continue;
    }
    if (c === "}" || c === ";") { i++; start = i; continue; }
    i++;
  }
  return bad;
}

async function open(browser: Browser, o: { id: string; working: boolean; width: number; start?: "current" | "concept" }) {
  const page = await browser.newPage({ viewport: { width: o.width, height: o.width < 600 ? 844 : 900 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const posts = await serveWindow(page, { working: o.working });
  await page.exposeBinding("__retakeProtoAct", () => {});
  await page.addInitScript(switcherScript(P));
  if (o.start !== "current") await page.addInitScript((id) => { if (!sessionStorage.getItem("set")) { localStorage.setItem("retake.version", id); sessionStorage.setItem("set", "1"); } }, o.id);
  await page.goto(`${BASE}/watch`);
  await page.waitForSelector(".card");
  await page.waitForTimeout(250);   // the concept's own stylesheet and page
  return { page, errors, posts };
}
/** Wait until the element has finished fading (or any finite animation or transition of its own), so visibility is
    judged on where it comes to rest, never mid-fade: under load a check caught a control at opacity 0.05 on its way
    in. Two frames first, so a transition that scrolling into view just set off has begun; no sleeps. */
const settled = (el: Locator) => el.evaluate(async (e) => {
  // (No named functions in here: the runner's helpers around them do not exist in the page.)
  for (let round = 0; round < 12; round++) {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null))));
    const moving = e.getAnimations().filter((a) => a.playState === "running" && Number.isFinite(Number(a.effect?.getComputedTiming().endTime ?? Infinity)));
    if (!moving.length) return;
    await Promise.all(moving.map((a) => a.finished.catch(() => null)));
  }
});
const swap = (page: Page, id: string) => page.evaluate((v) => { localStorage.setItem("retake.version", v); dispatchEvent(new CustomEvent("retake:version", { detail: v })); }, id);

for (const id of IDS) {
  test(`concept "${id}": its stylesheet is scoped to it`, () => {
    const f = path.join(CSS_DIR, `${id}.css`);
    if (!fs.existsSync(f)) return;   // not built yet: the screen as it is
    const bad = unscoped(fs.readFileSync(f, "utf8"), id);
    assert.deepEqual(bad, [], `every rule starts with html[data-concept="${id}"]; these do not: ${bad.join(" | ")}`);
  });

  for (const working of [false, true]) {
    const moment = working ? "while a run is going" : "after the last run";
    test(`concept "${id}", ${moment}: every control is there, visible and pressable; nothing covers the bar or the stepper, or sits under the stepper; nothing scrolls sideways`, { timeout: 90_000 }, async () => {
      const browser = await chromium.launch({ headless: true });
      try {
        // The kept screen's controls, by what they do: the concept must have the same.
        const base = await open(browser, { id, working, width: 1440, start: "current" });
        const want = await base.page.evaluate(CONTROLS);
        // A control the kept screen leaves out at this moment (what was spotted, while a run goes) is left out here too.
        const kept = new Set<string>();
        for (const [, sel] of CONTROL_SELECTORS) if (await base.page.locator(sel).count()) kept.add(sel);
        await base.page.close();
        for (const width of [1440, 390]) {
          const { page, errors } = await open(browser, { id, working, width });
          assert.equal(await page.getAttribute("html", "data-concept"), id);
          assert.deepEqual(await page.evaluate(CONTROLS), want, `${width}: the same controls, the same words, the same links`);
          for (const [what, sel] of CONTROL_SELECTORS) {
            if (width < 760 && sel.startsWith("#h")) continue;   // on a phone the header's links are in its second row
            if (!kept.has(sel)) continue;
            const n = await page.locator(sel).count();
            assert.ok(n > 0, `${width}: ${what} (${sel}) is missing`);
            for (let k = 0; k < n; k++) {
              const el = page.locator(sel).nth(k);
              await el.evaluate((e) => e.scrollIntoView({ block: "center", inline: "nearest" }));
              await settled(el);
              const hit = await el.evaluate((e) => {
                const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
                if (!r.width || !r.height || cs.visibility === "hidden" || Number(cs.opacity) < 0.1) return "it is not visible";
                const x = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1), y = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1);
                const at = document.elementFromPoint(x, y);
                return at && (at === e || e.contains(at)) ? "" : `something else is on top of it (${at ? at.tagName.toLowerCase() + "." + String(at.className) : "nothing"})`;
              });
              assert.equal(hit, "", `${width}: ${what} #${k + 1}: ${hit}`);
            }
          }
          // Each test opens its moment: on the kept screen through its card, in a concept through whatever it draws
          // for that test (a card, a point, a clip) carrying data-journey="<name>"; at least one, visible and pressable.
          for (const [journey, href] of TEST_LINKS) {
            const all = page.locator(`[data-journey="${journey}"]`);
            const n = await all.count();
            let ok = "", why = n ? "" : "nothing carries its data-journey";
            for (let k = 0; k < n && !ok; k++) {
              const el = all.nth(k);
              const own = await el.getAttribute("href");
              if (own !== null && own !== href) { why = `it links to ${own}, not to ${href}`; continue; }
              await el.evaluate((e) => e.scrollIntoView({ block: "center", inline: "nearest" }));
              await settled(el);
              const hit = await el.evaluate((e) => {
                const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
                if (!r.width || !r.height || cs.visibility === "hidden" || Number(cs.opacity) < 0.1) return "it is not visible";
                const at = document.elementFromPoint(Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1), Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1));
                return at && (at === e || e.contains(at)) ? "" : "something else is on top of it";
              });
              if (hit) why = hit; else ok = "yes";
            }
            assert.ok(ok, `${width}: the test "${journey}" cannot be opened: ${why}`);
          }
          assert.ok(await page.evaluate("document.documentElement.scrollWidth <= innerWidth"), `${width}: the page scrolls sideways`);
          // Retake's bar along the foot and its stepper on the right edge: nothing of the page is drawn over
          // either; and at a laptop's width the stepper stands in the margin, with nothing of the screen under it.
          // (A string, not a function: the runner's helpers around named functions do not exist in the page.)
          const clash = await page.evaluate(`(() => {
            const host = document.querySelector('[data-retake="prototype"]');
            const named = (e) => e ? \`\${e.tagName.toLowerCase()}.\${String(e.className)}\` : "nothing";
            const parts = [...host.shadowRoot.querySelectorAll(".bar, .stepper")]
              .filter((e) => e.getClientRects().length && getComputedStyle(e).display !== "none")
              .map((e) => [e.classList.contains("bar") ? "the bar" : "the stepper", e.getBoundingClientRect()]);
            for (const [what, r] of parts) for (const [fx, fy] of [[0.05, 0.5], [0.5, 0.1], [0.5, 0.5], [0.5, 0.9], [0.95, 0.5]]) {
              const at = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy);
              if (at !== host) return \`the page draws over \${what} (\${named(at)})\`;
            }
            const step = parts.find(([w]) => w === "the stepper");
            if (step && innerWidth >= 1280) {
              const s = step[1];
              // What shows on the page: the smallest things (no element inside them), and every control.
              for (const e of document.querySelectorAll("body *")) {
                if (e === host || host.contains(e) || (e.firstElementChild && !e.matches("a, button"))) continue;
                const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
                if (!r.width || !r.height || cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) continue;
                if (r.right > s.left && r.left < s.right && r.bottom > s.top && r.top < s.bottom) return \`\${named(e)} is under the stepper (it spans \${Math.round(r.left)}–\${Math.round(r.right)}, the stepper starts at \${Math.round(s.left)})\`;
              }
            }
            return "";
          })()`) as string;
          assert.equal(clash, "", `${width}: ${clash}`);
          assert.deepEqual(errors, [], `${width}: the concept's page threw`);
          await page.close();
        }
      } finally { await browser.close(); }
    });

    test(`concept "${id}", ${moment}: the main button and a test's link do what they do on the kept screen`, { timeout: 60_000 }, async () => {
      const browser = await chromium.launch({ headless: true });
      try {
        const { page, posts } = await open(browser, { id, working, width: 1440 });
        await page.click("#move", { timeout: 5000 }).catch(() => assert.fail("the main button on the card cannot be pressed"));
        await page.waitForTimeout(400);
        assert.ok(posts.includes("/api/watch/s3/flag") && posts.includes("/api/watch/s3/fix"), `Tell your agent sent the failure to the agent (it posted ${posts.join(", ") || "nothing"})`);
        assert.match(await page.textContent("#said") ?? "", /Saving it for your agent/);   // saved, never "sent": nothing is sure to have received it
        // What the concept draws for a test opens that test's moment, as its card does on the kept screen.
        const href = "/watch/run#2";
        const row = page.locator('[data-journey="book"]:visible').first();
        await row.click({ timeout: 5000 }).catch(() => assert.fail("a test's link cannot be pressed"));
        await page.waitForURL(`**${href}`);
        await page.close();
      } finally { await browser.close(); }
    });

    test(`concept "${id}", ${moment}: switching to it and back keeps the place: the scroll, an open share box and what is ticked in it`, { timeout: 60_000 }, async () => {
      const browser = await chromium.launch({ headless: true });
      try {
        const { page } = await open(browser, { id, working, width: 1440, start: "current" });
        await page.click("#hshare");
        await page.check("#shnotes");
        await page.mouse.move(700, 500);
        await page.mouse.wheel(0, 400);
        await page.waitForTimeout(200);
        const place = () => page.evaluate(() => [Math.round(scrollY), !!document.getElementById("shnotes"), (document.getElementById("shnotes") as HTMLInputElement | null)?.checked ?? false]);
        const before = await place();
        await swap(page, id);
        await page.waitForTimeout(250);
        assert.deepEqual(await place(), before, "into the concept");
        await swap(page, "current");
        await page.waitForTimeout(100);
        assert.deepEqual(await place(), before, "and back");
        await page.close();
      } finally { await browser.close(); }
    });
  }
}
