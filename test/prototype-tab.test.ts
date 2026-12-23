/**
 * The window's Prototype tab: the third area beside Watch and Demos, its page of screens with versions,
 * Try them (the same as `retake prototype <file> <url>`, from the window), the page with nothing yet, and
 * the taste file shown in the person's own words. The real window, on a workspace of its own.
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
import { keptOf, readLine, readTaste, triedOf } from "../src/ui/prototype-tab.js";
import { loadPrototype, versionLabel } from "../src/prototype/versions.js";
import { withAliases } from "../src/areas.js";

const REPO = path.resolve(import.meta.dirname, "..");
const tsx = createRequire(import.meta.url).resolve("tsx/cli");
const FILES = ["watch-left.json", "watch-concepts-2.json", "watch-concepts.json"].filter((f) => fs.existsSync(path.join(REPO, "prototype", f)));

/** A workspace with this branch's prototype files (their address made one nothing answers at, so a try opens
    on the window itself), a copy of taste.md, and Larkspur's journeys as its one Watch project. */
function workspace(o: { empty?: boolean } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-prototype-tab-"));
  if (!o.empty) {
    fs.mkdirSync(path.join(root, "prototype"));
    FILES.forEach((f, i) => {
      const p = JSON.parse(fs.readFileSync(path.join(REPO, "prototype", f), "utf8"));
      p.url = "http://localhost:9/watch";
      fs.writeFileSync(path.join(root, "prototype", f), JSON.stringify(p, null, 2));
      const t = new Date(Date.now() - i * 3600_000);
      fs.utimesSync(path.join(root, "prototype", f), t, t);
    });
    // A screen of some other app, not running: said so, and nothing to press.
    fs.writeFileSync(path.join(root, "prototype", "checkout.json"), JSON.stringify({ screen: "The checkout", url: "http://localhost:9/checkout", versions: { current: {}, a: { name: "One page", idea: "Everything on one page." } } }));
    fs.utimesSync(path.join(root, "prototype", "checkout.json"), new Date(0), new Date(0));
    fs.copyFileSync(path.join(REPO, "taste.md"), path.join(root, "taste.md"));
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

test("taste.md is read entry by entry, newest first, every line in the person's own words", () => {
  const root = workspace();
  try {
    const entries = readTaste(root);
    const text = fs.readFileSync(path.join(root, "taste.md"), "utf8");
    const headings = [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());
    assert.deepEqual(entries.map((e) => e.heading), headings.reverse(), "every entry, the newest (the bottom of the file) first");
    const bullets = text.split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2));
    assert.deepEqual(entries.flatMap((e) => [...e.lines].reverse()).sort(), [...bullets].sort(), "every line, word for word");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("what was kept is read from taste.md only when it is about that file's versions; when it was tried, from the session a try left", () => {
  const root = workspace();
  try {
    const taste = readTaste(root);
    const load = (f: string) => loadPrototype(path.join(root, "prototype", f));
    // Round 2 (watch-concepts-2.json) kept the current screen; the six concepts' "Kept" was the switcher, not a version.
    if (FILES.includes("watch-concepts-2.json")) {
      const k = keptOf(load("watch-concepts-2.json"), taste);
      assert.equal(k?.id, "current");
      assert.match(k?.words ?? "", /^Current · /);
    }
    if (FILES.includes("watch-concepts.json")) assert.equal(keptOf(load("watch-concepts.json"), taste), null);
    // A pick of a version by its name, as a try writes it.
    const p = load(FILES[0]);
    const v = p.versions[1];
    assert.deepEqual(keptOf(p, [{ heading: `24 Dec 2026, 10:00 · ${p.screen}`, lines: [`Kept: ${versionLabel(v)} (${v.spectrum}) — “yes”`] }]), { id: v.id, words: `${versionLabel(v)} (${v.spectrum})` });
    // Tried: a session folder of this file's versions, as src/prototype/open.ts leaves it when there were notes.
    const dir = path.join(root, "outputs", "watch", "s-1");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "session.json"), JSON.stringify({ id: "s-1", title: `${p.screen} · versions`, startedAt: "2026-12-23T10:00:00.000Z", endedAt: null, video: null }));
    fs.writeFileSync(path.join(dir, "steps.json"), JSON.stringify(p.versions.map((x, i) => ({ n: i + 1, intent: versionLabel(x) }))));
    assert.equal(triedOf(p, path.join(root, "outputs", "watch")), "2026-12-23T10:00:00.000Z");
    if (FILES[1]) assert.equal(triedOf(load(FILES[1]), path.join(root, "outputs", "watch")), null, "another file of the same screen was not tried");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("a taste line is read apart without changing a word: what it is on, what was kept, the words, where they were said", () => {
  const root = workspace();
  try {
    for (const e of readTaste(root)) for (const raw of e.lines) {
      const l = readLine(raw);
      assert.ok(raw.includes(l.words), `the words as written: ${raw}`);
      if (l.kept) assert.ok(raw.startsWith(`Kept: ${l.kept}`));
      if (l.on) assert.ok(raw.startsWith(`On ${l.on}: `));
      if (l.note) assert.ok(raw.endsWith(`(${l.note})`));
    }
    assert.deepEqual(readLine("Kept: Current · the run as proper cards — “the first one” (said in chat)"), { raw: "Kept: Current · the run as proper cards — “the first one” (said in chat)", on: null, kept: "Current · the run as proper cards", words: "“the first one”", note: "said in chat" });
    assert.deepEqual(readLine("On the left side (headline, the card): “just here” (said in chat, with a screenshot)"), { raw: "On the left side (headline, the card): “just here” (said in chat, with a screenshot)", on: "the left side (headline, the card)", kept: null, words: "“just here”", note: "said in chat, with a screenshot" });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("`retake prototype` is the command's own name; `retake watch prototype` still works", () => {
  assert.deepEqual(withAliases(["node", "retake", "prototype", "prototype/x.json", "http://localhost:1/watch"]), ["node", "retake", "watch", "prototype", "prototype/x.json", "http://localhost:1/watch"]);
  assert.deepEqual(withAliases(["node", "retake", "watch", "prototype", "prototype/x.json"]), ["node", "retake", "watch", "prototype", "prototype/x.json"]);
});

let browser: Browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(async () => { await browser?.close(); });

test("the window: the tab on every page, its screens as cards, Try them opens the versions, the taste in their words, no sideways scroll", async () => {
  const root = workspace(), port = 4406;
  const ui = await window(root, port);
  try {
    const base = `http://localhost:${port}`;
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      const errs: string[] = [];
      page.on("pageerror", (e) => errs.push(String(e)));
      // The tab is on every area's page, and the current one only on its own.
      for (const at of ["/watch", "/demos", "/prototype"]) {
        await page.goto(base + at);
        const tab = page.locator('nav[aria-label="Areas"] a[href="/prototype"]:visible').first();
        await tab.waitFor({ timeout: 10_000 });
        assert.equal(await tab.textContent(), "Prototype", `${at} at ${w}`);
        assert.equal(await tab.getAttribute("aria-current"), at === "/prototype" ? "page" : null, `${at} at ${w}`);
        if (at !== "/prototype") assert.equal(await page.locator('nav[aria-label="Areas"] a[aria-current="page"]:visible').count(), 1, `one area is current on ${at}`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${at} scrolls sideways at ${w}`);
      }
      // A card per file, the newest first; its one next move in ink; the app nobody is running, said.
      await page.locator(".pcard").first().waitFor();
      assert.equal(await page.locator(".pcard").count(), FILES.length + 1);
      assert.equal(await page.locator(".pcard").first().getAttribute("data-file"), `prototype/${FILES[0]}`);
      assert.equal(await page.locator(".rt-btn.go").count(), 1, "one obvious next move");
      assert.equal(await page.locator(".rt-btn.go").textContent(), "Try them");
      const away = page.locator('.pcard[data-file="prototype/checkout.json"]');
      assert.match(await away.locator(".why").textContent() ?? "", /Nothing is running at localhost:9/);
      assert.ok(await away.locator("button").isDisabled());
      // Each card: a frame per version, named under it, the kept one marked; its stills as they land.
      const first = loadPrototype(path.join(root, "prototype", FILES[0]));
      const card1 = page.locator(".pcard").first();
      assert.deepEqual(await card1.locator(".vf figcaption span").allTextContents(), first.versions.map((v) => v.id === "current" ? "Current" : v.name));
      if (FILES.includes("watch-concepts-2.json")) {
        const kept = page.locator('.pcard[data-file="prototype/watch-concepts-2.json"] .vf.kept');
        assert.equal(await kept.count(), 1);
        assert.equal(await kept.getAttribute("data-version"), "current");
        assert.equal(await kept.locator("figcaption b").textContent(), "Kept");
      }
      // The stills are taken by the window itself, headless, the first time the page is shown.
      await card1.locator(".vf .pic img").first().waitFor({ timeout: 90_000 });
      const src = await card1.locator(".vf .pic img").first().getAttribute("src");
      const r = await fetch(base + src);
      assert.equal(r.headers.get("content-type"), "image/jpeg");
      assert.ok((await r.arrayBuffer()).byteLength > 10_000, "a real picture of the screen");
      // Your taste: a card per entry, the newest three; the first words exactly as written; more opens the rest in place.
      const taste = readTaste(root);
      assert.equal(await page.locator(".tcard").count(), Math.min(3, taste.length));
      const lines = taste[0].lines.map(readLine).sort((a, b) => Number(!!b.kept) - Number(!!a.kept));
      const tc = page.locator(".tcard").first();
      if (lines[0].words) assert.equal(await tc.locator(".q").first().textContent(), lines[0].words);
      if (lines.length > 1) {
        await tc.locator(".more").click();
        assert.deepEqual(await tc.locator(".rest .q").allTextContents(), lines.slice(1).map((l) => l.words).filter(Boolean));
      }
      assert.equal(await page.locator(".tcard h3, .tcard .q, .tcard .note").filter({ hasText: /^#|\(said in chat\)/ }).count(), 0, "no raw headings or tags in the reading");
      if (taste.length > 3) { await page.locator("#earlier").click(); assert.equal(await page.locator(".tcard").count(), taste.length); }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Prototype scrolls sideways at ${w}`);
      assert.deepEqual(errs, []);
      await page.close();
    }

    // Try them: the versions open in a browser of their own, as the command opens them; the card says so.
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(base + "/prototype");
    await page.locator(".rt-btn.go").click();
    await page.locator(".pcard.open").waitFor({ timeout: 10_000 });
    assert.equal(await page.locator(".pcard.open").getAttribute("data-file"), `prototype/${FILES[0]}`);
    assert.equal(await page.locator(".pcard.open button").textContent(), "Open in its own window");
    assert.ok(await page.locator('.pcard:not(.open) [data-try]').first().isDisabled(), "one try at a time");
    // The command's own session folder, for this screen's versions.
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

test("the window with no versions yet: one sentence and the line to give an agent, no empty grid", async () => {
  const root = workspace({ empty: true }), port = 4407;
  const ui = await window(root, port);
  try {
    for (const w of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width: w, height: 844 } });
      await page.goto(`http://localhost:${port}/prototype`);
      await page.locator(".none").waitFor();
      assert.equal(await page.locator(".pcard, .shelf").count(), 0);
      assert.match(await page.locator(".none p").textContent() ?? "", /^No screen has versions yet\./);
      assert.match(await page.locator("#askLine").textContent() ?? "", /Retake Prototype/);
      assert.ok(await page.locator("#copyAsk").isVisible());
      assert.ok(await page.locator("#taste").isHidden(), "no taste yet: nothing shown for it");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `scrolls sideways at ${w}`);
      await page.close();
    }
  } finally {
    ui.kill("SIGTERM");
    fs.rmSync(root, { recursive: true, force: true });
  }
});
