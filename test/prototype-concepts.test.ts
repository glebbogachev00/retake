/* The check every concept must pass (docs/prototype.md, "Concepts"). It runs over every concept named in
   prototype/watch-concepts.json, or only CONCEPT=<id>:

     RETAKE_UI=http://127.0.0.1:9 RETAKE_MODEL=none ./node_modules/.bin/tsx --test test/prototype-concepts.test.ts
     CONCEPT=camera RETAKE_UI=http://127.0.0.1:9 RETAKE_MODEL=none ./node_modules/.bin/tsx --test test/prototype-concepts.test.ts

   A concept is a look over the project screen, never other data or other wiring. So, in it, after the last run
   and while a run is going: every control of the screen is there, visible and pressable; the main button and a
   test's link do what they do on the screen as kept; nothing covers Retake's panel or slips under it; nothing
   scrolls sideways at 1440 or 390; switching to it and back keeps the place (the scroll, an open share box and
   what is ticked in it); its page throws nothing; and every rule in its stylesheet is scoped to it. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { loadPrototype } from "../src/prototype/versions.js";
import { switcherScript } from "../src/prototype/switcher.js";
import { BASE, CONTROLS, CONTROL_SELECTORS, serveWindow } from "./prototype-window.js";

const FILE = path.join(import.meta.dirname, "..", "prototype", "watch-concepts.json");
const P = loadPrototype(FILE, `${BASE}/watch`);
const ALL = P.versions.map((v) => v.id).filter((id) => id !== "current");
const ONLY = process.env.CONCEPT?.trim();
const IDS = ONLY ? ALL.filter((id) => id === ONLY) : ALL;
if (ONLY && !IDS.length) throw new Error(`there is no concept "${ONLY}" in ${path.relative(process.cwd(), FILE)}; it has ${ALL.join(", ")}`);
const CSS_DIR = path.join(import.meta.dirname, "..", "src", "ui", "concepts");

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
      for (const sel of prelude.split(",").map((x) => x.trim()).filter(Boolean)) if (!scope.some((s) => sel.startsWith(s))) bad.push(sel);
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
    test(`concept "${id}", ${moment}: every control is there, visible and pressable; nothing covers the panel or slips under it; nothing scrolls sideways`, { timeout: 90_000 }, async () => {
      const browser = await chromium.launch({ headless: true });
      try {
        // The kept screen's controls, by what they do: the concept must have the same.
        const base = await open(browser, { id, working, width: 1440, start: "current" });
        const want = await base.page.evaluate(CONTROLS);
        await base.page.close();
        for (const width of [1440, 390]) {
          const { page, errors } = await open(browser, { id, working, width });
          assert.equal(await page.getAttribute("html", "data-concept"), id);
          assert.deepEqual(await page.evaluate(CONTROLS), want, `${width}: the same controls, the same words, the same links`);
          for (const [what, sel] of CONTROL_SELECTORS) {
            if (width < 760 && sel.startsWith("#h")) continue;   // on a phone the header's links are in its second row
            const n = await page.locator(sel).count();
            assert.ok(n > 0, `${width}: ${what} (${sel}) is missing`);
            for (let k = 0; k < n; k++) {
              const el = page.locator(sel).nth(k);
              await el.evaluate((e) => e.scrollIntoView({ block: "center", inline: "nearest" }));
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
          assert.ok(await page.evaluate("document.documentElement.scrollWidth <= innerWidth"), `${width}: the page scrolls sideways`);
          // Retake's panel is its own column (a sheet on a phone): nothing of the page is over it, or under it.
          const clash = await page.evaluate(() => {
            const host = document.querySelector('[data-retake="prototype"]')!;
            const panel = host.shadowRoot!.querySelector(".panel")!.getBoundingClientRect();
            for (const [fx, fy] of [[0.1, 0.1], [0.5, 0.5], [0.9, 0.9], [0.5, 0.95]]) {
              const at = document.elementFromPoint(panel.left + panel.width * fx, panel.top + panel.height * fy);
              if (at !== host) return `the page draws over the panel (${at ? at.tagName.toLowerCase() + "." + String(at.className) : "nothing"})`;
            }
            if (innerWidth >= 900) for (const e of document.querySelectorAll("body *")) {
              if (e === host || host.contains(e)) continue;
              const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
              if (r.width && r.height && cs.visibility !== "hidden" && cs.display !== "none" && r.right > panel.left + 1 && r.left < innerWidth) return `${e.tagName.toLowerCase()}.${String(e.className)} reaches under the panel (right edge ${Math.round(r.right)}, panel at ${Math.round(panel.left)})`;
            }
            return "";
          });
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
        assert.match(await page.textContent("#said") ?? "", /Sending to your agent/);
        const row = page.locator('a.trow[data-journey="book"]');
        const href = await row.getAttribute("href");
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
