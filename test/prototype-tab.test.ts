/**
 * The window's Prototype tab: the third area beside Watch and Demos. Its page of rounds: an open round
 * first, large, with the one next move; a decided round folded to its pictures and how it ended, in the
 * person's words; rounds whose files are gone behind "Earlier rounds". Try them (the same as
 * `retake prototype <file> <url>`, from the window), the page with nothing yet, and the header the same on
 * every tab. The real window, on a workspace of its own, with a fixed taste file (never the repo's own,
 * which grows with the person's words).
 */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { chromium, type Browser } from "playwright";
import { earlierRounds, keptOf, readLine, readPicks, readTaste, roundName, triedOf, verdictOf } from "../src/ui/prototype-tab.js";
import { loadPrototype, parsePrototype, versionLabel } from "../src/prototype/versions.js";
import { withAliases } from "../src/areas.js";

const REPO = path.resolve(import.meta.dirname, "..");
const TASTE = path.join(REPO, "test", "fixtures", "prototype-tab", "taste.md");
const tsx = createRequire(import.meta.url).resolve("tsx/cli");
// The rounds the fixture's taste is about: Watch's run as cards (Current kept) and its first look (none kept).
const FILES = ["watch-concepts-2.json", "watch-concepts.json"];
const OPEN = { screen: "Watch · a round still open", url: "http://localhost:9/watch", versions: { current: { idea: "The screen as it is." }, wide: { name: "Wide", idea: "Everything on one wide page." }, narrow: { name: "Narrow", idea: "One narrow column." } } };

/** A workspace: two decided rounds (their address made one nothing answers at, so they open on the window
    itself), one open round, a screen of an app nobody is running, the fixed taste file, and Larkspur. */
function workspace(o: { empty?: boolean } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-prototype-tab-"));
  if (!o.empty) {
    fs.mkdirSync(path.join(root, "prototype"));
    const put = (f: string, p: unknown, ageH: number) => {
      fs.writeFileSync(path.join(root, "prototype", f), JSON.stringify(p, null, 2));
      const t = new Date(Date.now() - ageH * 3600_000);
      fs.utimesSync(path.join(root, "prototype", f), t, t);
    };
    FILES.forEach((f, i) => put(f, { ...JSON.parse(fs.readFileSync(path.join(REPO, "test", "fixtures", "prototype-tab", f), "utf8")), url: "http://localhost:9/watch" }, i + 1));
    put("open.json", OPEN, 3);
    put("checkout.json", { screen: "The checkout", url: "http://localhost:9/checkout", versions: { current: {}, a: { name: "One page", idea: "Everything on one page." } } }, 48);
    fs.copyFileSync(TASTE, path.join(root, "taste.md"));
    fs.mkdirSync(path.join(root, "docs"));
    fs.copyFileSync(path.join(REPO, "test", "fixtures", "prototype-tab", "design.md"), path.join(root, "docs", "design.md"));
  }
  const proj = path.join(root, "watch", "larkspur");
  fs.mkdirSync(proj, { recursive: true });
  const FIX = path.join(REPO, "test", "fixtures", "larkspur", "watch");
  for (const f of fs.readdirSync(FIX)) fs.copyFileSync(path.join(FIX, f), path.join(proj, f));
  return root;
}

async function window(root: string, port: number): Promise<ChildProcess> {
  const ui = spawn(process.execPath, [tsx, path.join(REPO, "src", "cli.ts"), "ui", "--port", String(port)], {
    cwd: root, stdio: "ignore",
    env: { ...process.env, RETAKE_OPEN: "0", RETAKE_ROOT: root, RETAKE_OUT: "", RETAKE_UI: "http://127.0.0.1:9", RETAKE_MODEL: "none", RETAKE_PROTOTYPE_HEADLESS: "1" },
  });
  const until = Date.now() + 40_000;
  for (;;) {
    try { if ((await fetch(`http://127.0.0.1:${port}/prototype`)).ok) return ui; } catch { /* not yet */ }
    if (Date.now() > until) throw new Error("the window never came up");
    await new Promise((r) => setTimeout(r, 300));
  }
}

const load = (root: string, f: string) => loadPrototype(path.join(root, "prototype", f));

test("taste.md is read entry by entry, newest first, every line in the person's own words", () => {
  const root = workspace();
  try {
    const entries = readTaste(root);
    const text = fs.readFileSync(TASTE, "utf8");
    assert.deepEqual(entries.map((e) => e.heading), [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim()).reverse());
    assert.deepEqual(entries.flatMap((e) => e.lines).sort(), text.split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2)).sort());
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("how a round ended, as his record says: a version kept whole, part of one, or something that is no version", () => {
  const root = workspace();
  try {
    const taste = readTaste(root), picks = readPicks(root);
    assert.deepEqual(picks, [{ version: "the camera", part: "its left side", words: "I actually quite prefer the menu on the left that shows the time… I think we can keep it." }]);
    const two = load(root, "watch-concepts-2.json"), one = load(root, "watch-concepts.json");
    assert.deepEqual(keptOf(two, taste), { id: "current", words: "Current · the run as proper cards" });
    assert.equal(keptOf(one, taste), null, "the six concepts kept no version whole");
    assert.deepEqual(verdictOf(taste.find((e) => e.heading.includes("round 2 (proper cards"))!, two, picks),
      { date: "23 Dec 2026", items: [{ text: "Current · the run as proper cards", versionId: "current", whole: true }], words: "“the first one is still the only good looking one”" });
    // The stepper and the bar (taste.md), and the camera's left side (design.md, found by his own words).
    const v1 = verdictOf(taste.find((e) => e.heading.includes("six concepts"))!, one, picks);
    assert.deepEqual(v1.items, [{ text: "the stepper on the right and the bar at the bottom", versionId: null, whole: false }, { text: "the camera's left side", versionId: "camera", whole: false }]);
    assert.match(v1.words, /^“I actually quite prefer the menu on the left/);
    // Without the pick in design.md, nothing about the camera is claimed.
    assert.deepEqual(verdictOf(taste.find((e) => e.heading.includes("six concepts"))!, one, []).items.map((i) => i.text), ["the stepper on the right and the bar at the bottom"]);
    // A later pick in the same session replaces an earlier one.
    const later = verdictOf({ heading: "24 Dec 2026 · x", lines: ["Kept: Current (as it is) — “keep that”", `Kept: ${one.versions[1].name} (${one.versions[1].spectrum}) as the left side — “this one”`] }, one, []);
    assert.deepEqual(later.items, [{ text: `${one.versions[1].name} (${one.versions[1].spectrum}) as the left side`, versionId: one.versions[1].id, whole: true }]);
    assert.equal(later.words, "“this one”");
    // An entry about no file, and nothing kept: his words alone, no claim.
    assert.deepEqual(verdictOf(taste.find((e) => e.heading.includes("switcher"))!, null, picks), { date: "23 Dec 2026", items: [], words: "“I think it's a little bit too crowded now, or maybe not visually clean.”" });
    // A pick of a version by its name, as a try writes it.
    const v = two.versions[1];
    assert.deepEqual(keptOf(two, [{ heading: `24 Dec 2026, 10:00 · ${two.screen}`, lines: [`Kept: ${versionLabel(v)} (${v.spectrum}) — “yes”`] }]), { id: v.id, words: `${versionLabel(v)} (${v.spectrum})` });
    // Tried: a session folder of this file's versions, as src/prototype/open.ts leaves it when there were notes.
    const dir = path.join(root, "outputs", "watch", "s-1");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "session.json"), JSON.stringify({ id: "s-1", title: `${two.screen} · versions`, startedAt: "2026-12-23T10:00:00.000Z", endedAt: null, video: null }));
    fs.writeFileSync(path.join(dir, "steps.json"), JSON.stringify(two.versions.map((x, i) => ({ n: i + 1, intent: versionLabel(x) }))));
    assert.equal(triedOf(two, path.join(root, "outputs", "watch")), "2026-12-23T10:00:00.000Z");
    assert.equal(triedOf(one, path.join(root, "outputs", "watch")), null, "another file was not tried");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("a round is named by what it tried, in one scheme", () => {
  assert.equal(roundName("23 Dec 2026 · Watch's project screen · round 5 (the run as cards with video)"), "Watch · the run as cards with video");
  assert.equal(roundName("23 Dec 2026 · Watch's project screen · the left side (current, the list, one at a time, the instrument)"), "Watch · the left side");
  assert.equal(roundName("23 Dec 2026 · Prototype's switcher · round 3 (a side panel replacing the bottom)"), "Prototype · switcher, a side panel replacing the bottom");
  assert.equal(roundName("23 Dec 2026 · Watch's project screen · round 2 (proper cards; camera, screening room)"), "Watch · proper cards");
});

test("a round whose file is gone folds into Earlier rounds, with its kept picture from the copy kept with the pictures", () => {
  const root = workspace(), out = path.join(root, "outputs");
  try {
    // The round's file goes once it is decided; its pictures and a copy of it stay in outputs/prototype/.
    const gone = path.join(out, "prototype", "watch-concepts-2");
    fs.mkdirSync(gone, { recursive: true });
    fs.renameSync(path.join(root, "prototype", "watch-concepts-2.json"), path.join(gone, "prototype.json"));
    fs.writeFileSync(path.join(gone, "current.jpg"), "jpeg");
    const here = ["watch-concepts.json", "open.json", "checkout.json"].map((f) => load(root, f));
    const e = earlierRounds(root, out, readTaste(root), here, readPicks(root));
    assert.deepEqual(e.map((r) => r.title), ["Watch · the run as cards", "Prototype · switcher, a strip of versions along the bottom"], "every round about no file here, newest first, once; a note on a page is no round");
    assert.match(e[0].still ?? "", /^\/prototype-stills\/watch-concepts-2\/current\.jpg\?v=\d+$/);
    assert.deepEqual(e[0].verdict.items.map((i) => i.text), ["Current · the run as proper cards"]);
    assert.equal(e[1].still, null, "no pictures were ever taken of it");
    assert.ok(parsePrototype(JSON.parse(fs.readFileSync(path.join(gone, "prototype.json"), "utf8"))));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("a taste line is read apart without changing a word", () => {
  for (const raw of fs.readFileSync(TASTE, "utf8").split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2))) {
    const l = readLine(raw);
    assert.ok(raw.includes(l.words), raw);
    if (l.kept) assert.ok(raw.startsWith(`Kept: ${l.kept}`));
    if (l.on) assert.ok(raw.startsWith(`On ${l.on}: `));
    if (l.note) assert.ok(raw.endsWith(`(${l.note})`));
  }
  assert.deepEqual(readLine("On the left side (headline, the card): “just here” (said in chat, with a screenshot)"), { raw: "On the left side (headline, the card): “just here” (said in chat, with a screenshot)", on: "the left side (headline, the card)", kept: null, words: "“just here”", note: "said in chat, with a screenshot" });
});

test("`retake prototype` is the command's own name; `retake watch prototype` still works", () => {
  assert.deepEqual(withAliases(["node", "retake", "prototype", "prototype/x.json", "http://localhost:1/watch"]), ["node", "retake", "watch", "prototype", "prototype/x.json", "http://localhost:1/watch"]);
  assert.deepEqual(withAliases(["node", "retake", "watch", "prototype", "prototype/x.json"]), ["node", "retake", "watch", "prototype", "prototype/x.json"]);
});

let browser: Browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(async () => { await browser?.close(); });

test("the window: the tab on every page, the same header on every tab, the open round first with the one next move, decided rounds with their verdict, real pictures", async () => {
  const root = workspace(), port = 4406;
  const ui = await window(root, port);
  try {
    const base = `http://localhost:${port}`;
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      const errs: string[] = [];
      page.on("pageerror", (e) => errs.push(String(e)));
      // The tab on every area's page, current only on its own; at 390 the tabs stand in the same place on all three.
      const at: Record<string, { x: number; y: number }> = {};
      for (const where of ["/watch", "/demos", "/prototype"]) {
        await page.goto(base + where);
        const tab = page.locator('nav[aria-label="Areas"] a[href="/prototype"]:visible').first();
        await tab.waitFor({ timeout: 10_000 });
        assert.equal(await tab.getAttribute("aria-current"), where === "/prototype" ? "page" : null, `${where} at ${w}`);
        assert.equal(await page.locator('nav[aria-label="Areas"] a[aria-current="page"]:visible').count(), 1, `one area is current on ${where}`);
        const first = page.locator('nav[aria-label="Areas"] a[href="/watch"]:visible').first();
        await first.waitFor({ timeout: 10_000 });
        const b = (await first.boundingBox())!;
        at[where] = { x: Math.round(b.x), y: Math.round(b.y) };
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where} scrolls sideways at ${w}`);
      }
      for (const where of ["/demos", "/prototype"]) {
        assert.ok(Math.abs(at[where].x - at["/watch"].x) <= 2 && Math.abs(at[where].y - at["/watch"].y) <= 3, `the tabs stand still from Watch to ${where}: ${JSON.stringify(at)}`);
      }
      await page.waitForSelector(".round");
      // The real state in one sentence; the open rounds first; the one next move, dark, on the first.
      assert.match(await page.locator("h1").textContent() ?? "", /^2 rounds are waiting for you\./);
      const rounds = await page.locator(".round").evaluateAll((els) => els.map((e) => [e.getAttribute("data-file"), e.classList.contains("decided")]));
      assert.deepEqual(rounds, [["prototype/open.json", false], ["prototype/checkout.json", false], ["prototype/watch-concepts-2.json", true], ["prototype/watch-concepts.json", true]]);
      assert.equal(await page.locator(".rt-btn.go").count(), 1);
      assert.equal(await page.locator('.round[data-file="prototype/open.json"] .rt-btn.go').textContent(), "Try them");
      assert.match(await page.locator('.round[data-file="prototype/checkout.json"] .why').textContent() ?? "", /Nothing is running at localhost:9/);
      // A decided round: its pictures, its verdict in their words, a quiet Try again; no button of its own.
      const two = page.locator('.round[data-file="prototype/watch-concepts-2.json"]');
      // Kept said once: the frame and its tag, and the line gives only his words.
      assert.equal(await two.locator(".verdict").textContent(), "“the first one is still the only good looking one”");
      assert.equal(await two.locator(".vc.kept").getAttribute("data-version"), "current");
      assert.equal(await two.locator(".vc.kept .nm b").textContent(), "Kept");
      assert.equal(await two.locator(".th .again").textContent(), "Try again", "Try again on the title row");
      assert.equal(await two.locator(".rt-btn").count(), 0);
      // Part of a version, and things that are no version, said in words; the camera framed, with no tag.
      const one = page.locator('.round[data-file="prototype/watch-concepts.json"]');
      assert.match(await one.locator(".verdict").textContent() ?? "", /^Kept: the stepper on the right and the bar at the bottom; the camera's left side — “I actually quite prefer/);
      assert.equal(await one.locator(".vc.kept").getAttribute("data-version"), "camera");
      assert.equal(await one.locator(".vc.kept .nm b").count(), 0);
      assert.equal(await one.locator(".th .again").count(), 1);
      // Each version a card, named under its picture, every name whole.
      const ver = loadPrototype(path.join(root, "prototype", "watch-concepts-2.json"));
      assert.deepEqual(await two.locator(".vc .nm span").allTextContents(), ver.versions.map((v) => v.id === "current" ? "Current" : v.name));
      for (const el of await page.locator(".vc .nm span").all()) assert.ok(await el.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), "a name is never cut");
      // Big enough to choose between; one per row on a phone.
      // One picture size on the whole page, never smaller on a laptop than on a phone; the rows scroll inside their card.
      const openCards = page.locator('.round[data-file="prototype/open.json"] .vc');
      const widths = await page.locator(".round .vc").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
      assert.equal(new Set(widths).size, 1, `one size: ${widths}`);
      assert.ok(w === 1440 ? widths[0] === 320 : widths[0] >= 260 && widths[0] <= 320, `${widths[0]} wide at ${w}`);
      // A cut verdict says it opens, opens, and closes again.
      if (w === 390) {
        const more = one.locator(".more");
        assert.equal(await more.textContent(), "more");
        await more.click();
        assert.equal(await more.textContent(), "less");
        assert.ok(!(await one.locator(".verdict").evaluate((e) => e.classList.contains("cut"))));
        await more.click();
        assert.equal(await more.textContent(), "more");
      }
      // Nothing repeated, no tags or labels in the reading.
      const text = await page.locator("main").textContent() ?? "";
      for (const gone of ["Said in chat", "(said in chat", "Your taste", "Your agents build by it"]) assert.ok(!text.includes(gone), gone);
      // The pictures: taken by the window itself, headless, the first time the page is shown.
      await page.locator(".vc .pic img").first().waitFor({ timeout: 120_000 });
      const src = await page.locator(".vc .pic img").first().getAttribute("src");
      const r = await fetch(base + src);
      assert.equal(r.headers.get("content-type"), "image/jpeg");
      assert.ok((await r.arrayBuffer()).byteLength > 10_000, "a real picture of the screen");
      // Earlier rounds: the entries about no file here, one line each, behind one link.
      assert.ok(await page.locator("#old").isHidden());
      await page.locator("#earlierBtn").click();
      assert.deepEqual(await page.locator(".oldr h3").allTextContents(), ["Prototype · switcher, a strip of versions along the bottom"]);
      await page.locator(".oldr [data-open]").click();
      assert.equal(await page.locator(".oldr .words").textContent(), "“I think it's a little bit too crowded now, or maybe not visually clean.”");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Prototype scrolls sideways at ${w}`);
      if (w === 1440) {
        // A card previews itself: it lifts as one and says its idea.
        const c = openCards.nth(1);
        await c.hover();
        await page.waitForTimeout(350);
        assert.match(await c.evaluate((e) => getComputedStyle(e).transform), /matrix\(1\.05/);
        assert.equal(await c.locator(".idea").evaluate((e) => getComputedStyle(e).opacity), "1");
        assert.equal(await c.locator(".idea").textContent(), "Everything on one wide page.");
      }
      assert.deepEqual(errs, []);
      await page.close();
    }

    // Pressing a version's picture opens the versions in a browser of their own, as the command does, starting on it.
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(base + "/prototype");
    const sent = page.waitForRequest((q) => q.url().endsWith("/api/prototype/try"));
    await page.locator('.round[data-file="prototype/open.json"] .vc[data-version="wide"]').click();
    assert.deepEqual(JSON.parse((await sent).postData() ?? "{}"), { file: "prototype/open.json", version: "wide" });
    await page.locator(".round.open").waitFor({ timeout: 10_000 });
    assert.equal(await page.locator(".round.open").getAttribute("data-file"), "prototype/open.json");
    assert.match(await page.locator(".round.open .why").textContent() ?? "", /^Open in its own window/);
    assert.ok(await page.locator('.round:not(.open) [data-try]').first().isDisabled(), "one try at a time");
    const watchDir = path.join(root, "outputs", "watch");
    const until = Date.now() + 30_000;
    let session: string | undefined;
    while (!session && Date.now() < until) {
      session = (fs.existsSync(watchDir) ? fs.readdirSync(watchDir) : []).find((d) => /· versions$/.test(JSON.parse(fs.readFileSync(path.join(watchDir, d, "session.json"), "utf8")).title));
      if (!session) await new Promise((r) => setTimeout(r, 300));
    }
    assert.ok(session, "the versions were opened, as `retake prototype` opens them");
    await page.close();
  } finally {
    ui.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 1500));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the window with no versions yet: one sentence and the line to give an agent, nothing else", async () => {
  const root = workspace({ empty: true }), port = 4407;
  const ui = await window(root, port);
  try {
    for (const w of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width: w, height: 844 } });
      await page.goto(`http://localhost:${port}/prototype`);
      await page.locator(".none").waitFor();
      assert.equal(await page.locator(".round").count(), 0);
      assert.match(await page.locator(".none p").textContent() ?? "", /^No screen has versions yet\./);
      assert.match(await page.locator("#askLine").textContent() ?? "", /Retake Prototype/);
      assert.ok(await page.locator("#copyAsk").isVisible());
      assert.ok(await page.locator("#earlier").isHidden());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `scrolls sideways at ${w}`);
      await page.close();
    }
  } finally {
    ui.kill("SIGTERM");
    fs.rmSync(root, { recursive: true, force: true });
  }
});
