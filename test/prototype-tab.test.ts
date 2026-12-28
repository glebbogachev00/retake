/**
 * The window's Prototype tab: the third area beside Watch and Demos. Its page of rounds: an open round
 * first, large, with the one next move; a decided round folded to its pictures and how it ended, in the
 * person's words; rounds whose files are gone behind "Other rounds". Try them (the same as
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
import { earlierRounds, keptOf, listScreens, markOpened, readLine, readPicks, readTaste, roundName, triedOf, verdictOf, whereItDiffers } from "../src/ui/prototype-tab.js";
import { appendTaste, tasteEntry } from "../src/prototype/taste.js";
import { versionSteps } from "../src/prototype/open.js";
import { WORDS, fixSpelling } from "../src/ui/spelling.js";
import { loadPrototype, parsePrototype, roundKey, versionLabel } from "../src/prototype/versions.js";
import { withAliases } from "../src/areas.js";

const REPO = path.resolve(import.meta.dirname, "..");
const TASTE = path.join(REPO, "test", "fixtures", "prototype-tab", "taste.md");
const tsx = createRequire(import.meta.url).resolve("tsx/cli");
// The rounds the fixture's taste is about: Watch's run as cards (Current kept) and its first look (none kept).
const FILES = ["watch-concepts-2.json", "watch-concepts.json"];
const OPEN = { screen: "Watch · a round still open", url: "http://localhost:9/watch", versions: { current: { idea: "The screen as it is." }, wide: { name: "Wide", idea: "Everything on one wide page.", card: "Everything on one wide page" }, narrow: { name: "Narrow", idea: "One narrow column." } } };

/** A workspace: two decided rounds (their address made one nothing answers at, so they open on the window
    itself), one open round, a screen of an app nobody is running, the fixed taste file, and Larkspur. */
function workspace(o: { empty?: boolean; fresh?: boolean } = {}) {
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
    // The open round was opened before, so the page stays on the rounds (a fresh one opens itself: its own test).
    if (!o.fresh) markOpened(path.join(root, "outputs"), path.join(root, "prototype", "open.json"), roundKey(parsePrototype(OPEN)));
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
  const until = Date.now() + 90_000;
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
      { date: "23 Dec 2026", items: [{ text: "Current · the run as proper cards", versionId: "current", whole: true }], words: "“the first one is still the only good loking on”" });
    // The camera's left side (design.md, found in this round by his own words); the stepper and the bar were
    // the switcher's round, said there, and are no part of this one.
    const v1 = verdictOf(taste.find((e) => e.heading.includes("six concepts"))!, one, picks);
    assert.deepEqual(v1.items, [{ text: "the camera's left side", versionId: "camera", whole: false }]);
    assert.match(v1.words, /^“I actually quite prefer the menu on the left/);
    // Without the pick in design.md, nothing is claimed: his words alone.
    assert.deepEqual(verdictOf(taste.find((e) => e.heading.includes("six concepts"))!, one, []).items, []);
    // The switcher's round: something kept that is no version, said in words.
    assert.deepEqual(verdictOf(taste.find((e) => e.heading.includes("round 4 (a stepper"))!, null, picks).items, [{ text: "the stepper on the right and the bar at the bottom", versionId: null, whole: false }]);
    // A later pick in the same session replaces an earlier one.
    const later = verdictOf({ heading: "24 Dec 2026 · x", lines: ["Kept: Current (as it is) — “keep that”", `Kept: ${one.versions[1].name} (${one.versions[1].spectrum}) as the left side — “this one”`] }, one, []);
    assert.deepEqual(later.items, [{ text: `${one.versions[1].name} (${one.versions[1].spectrum}) as the left side`, versionId: one.versions[1].id, whole: true }]);
    assert.equal(later.words, "“this one”");
    // An entry about no file, and nothing kept: his words alone, no claim.
    assert.deepEqual(verdictOf(taste.find((e) => e.heading.includes("round 2 (a strip"))!, null, picks), { date: "23 Dec 2026", items: [], words: "“I think it's a little bit too crowded now, or maybe not visually clean.”" });
    // A pick of a version by its name, as a try writes it.
    const v = two.versions[1];
    assert.deepEqual(keptOf(two, [{ heading: `24 Dec 2026, 10:00 · ${two.screen}`, lines: [`Kept: ${versionLabel(v)} (${v.spectrum}) — “yes”`] }]), { id: v.id, words: `${versionLabel(v)} (${v.spectrum})` });
    // Tried: a session folder of this file's versions, as src/prototype/open.ts leaves it when there were notes.
    const dir = path.join(root, "outputs", "watch", "s-1");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "session.json"), JSON.stringify({ id: "s-1", title: `${two.screen} · versions`, startedAt: "2026-12-23T10:00:00.000Z", endedAt: "2026-12-23T10:05:00.000Z", video: null }));
    fs.writeFileSync(path.join(dir, "steps.json"), JSON.stringify(versionSteps(two, "2026-12-23T10:00:00.000Z", two.url)));
    assert.equal(triedOf(two, path.join(root, "outputs", "watch")), "2026-12-23T10:00:00.000Z");
    assert.equal(triedOf(one, path.join(root, "outputs", "watch")), null, "another file was not tried");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("a decision belongs to its round: a new round reusing the versions' names starts undecided", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-rounds-")), out = path.join(root, "outputs");
  try {
    fs.mkdirSync(path.join(root, "prototype"));
    const file = path.join(root, "prototype", "checkout.json");
    const round = (ideas: [string, string]) => ({ screen: "The checkout", url: "http://localhost:9/checkout", versions: { current: { idea: ideas[0] }, a: { name: "One page", idea: ideas[1] } } });
    const write = (raw: unknown, at: Date) => { fs.writeFileSync(file, JSON.stringify(raw)); fs.utimesSync(file, at, at); };
    const screen = async () => (await listScreens(root, out, 1, null, { shoot: false }))[0];
    const hourAgo = new Date(Date.now() - 3600_000);

    // Round 1, tried: "One page" kept, as a try writes it.
    write(round(["The checkout as it is.", "Everything on one page."]), new Date(hourAgo.getTime() - 60_000));
    const one = loadPrototype(file);
    appendTaste(root, tasteEntry(one, { at: hourAgo, kept: "a", notes: [{ version: "a", words: "yes, this" }] })!);
    // The try's session, as src/prototype/open.ts leaves it when there were notes.
    const s1 = path.join(out, "watch", "s-1");
    fs.mkdirSync(s1, { recursive: true });
    fs.writeFileSync(path.join(s1, "session.json"), JSON.stringify({ id: "s-1", title: "The checkout · versions", startedAt: hourAgo.toISOString(), endedAt: new Date(hourAgo.getTime() + 60_000).toISOString(), video: null }));
    fs.writeFileSync(path.join(s1, "steps.json"), JSON.stringify(versionSteps(one, hourAgo.toISOString(), one.url)));
    let s = await screen();
    assert.deepEqual(s.verdict?.items, [{ text: "A · One page", versionId: "a", whole: true }]);
    assert.equal(s.tried, hourAgo.toISOString());

    // Round 2: the same file, the same ids and names, new ideas. It inherits nothing: no Kept, no Tried.
    write(round(["The checkout as it is now.", "Everything on one page, the total first."]), new Date());
    s = await screen();
    assert.equal(s.verdict, null, "round 2 shows no decision of round 1");
    assert.equal(s.tried, null, "nor round 1's try");
    assert.equal(keptOf(loadPrototype(file), readTaste(root)), null);
    // Round 1's decision is not lost: it is an earlier round now.
    const earlier = earlierRounds(root, out, readTaste(root), [loadPrototype(file)], []);
    assert.deepEqual(earlier.map((r) => [r.title, r.verdict.items.map((i) => i.text)]), [["The checkout", ["A · One page"]]]);

    // Round 2 decided in its turn: its own decision, on it.
    const two = loadPrototype(file);
    appendTaste(root, tasteEntry(two, { at: new Date(), kept: "current", notes: [] })!);
    s = await screen();
    assert.deepEqual(s.verdict?.items.map((i) => i.versionId), ["current"]);

    // An entry from before entries named their round says when it was written: a round changed after it is newer.
    fs.writeFileSync(path.join(root, "taste.md"), fs.readFileSync(path.join(root, "taste.md"), "utf8").replace(/<!-- round [a-f0-9]+ -->\n/g, ""));
    const legacy = readTaste(root).at(-1)!;
    assert.equal(legacy.round, undefined);
    const p1 = loadPrototype(file);
    assert.equal(keptOf(p1, [legacy], Date.now()), null, "an old pick is not a newer round's");
    assert.deepEqual(keptOf(p1, [legacy], hourAgo.getTime() - 60_000), { id: "a", words: "A · One page" }, "and still its own round's");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("a never-opened round whose names match an old hand-written entry starts undecided, and opens itself; old rounds keep theirs", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-rounds-"));
  try {
    fs.mkdirSync(path.join(root, "prototype"));
    fs.copyFileSync(TASTE, path.join(root, "taste.md"));
    // His own decided rounds, as they are in this checkout (one renamed on 28 Dec, after it was decided: it says when it was made).
    for (const f of FILES) fs.copyFileSync(path.join(REPO, "prototype", f), path.join(root, "prototype", f));
    // A new round, written today, reusing the names 23 Dec's round 2 was decided on.
    fs.writeFileSync(path.join(root, "prototype", "new.json"), JSON.stringify({ screen: "Watch · the camera again", url: `http://localhost:${4409}/watch`,
      versions: { current: { idea: "The screen as it is." }, camera: { name: "The camera", idea: "A clock and one monitor." }, screening: { name: "The screening room", idea: "A big screen in a dark room." } } }));
    const screens = await listScreens(root, path.join(root, "outputs"), 4409, null, { shoot: false });
    const by = (f: string) => screens.find((x) => x.file === `prototype/${f}`)!;
    assert.equal(by("new.json").verdict, null, "23 Dec's “the first one is still the only good looking one” is not this round's");
    assert.equal(by("new.json").fresh, true, "nobody has opened it: it opens itself");
    assert.equal(screens[0].file, "prototype/new.json", "the open round first");
    // His real rounds still carry their own endings.
    assert.deepEqual(by("watch-concepts-2.json").verdict?.items.map((i) => i.versionId), ["current"]);
    assert.ok(by("watch-concepts.json").verdict, "the six concepts keep how they ended");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("a round is named by what it tried, in one scheme", () => {
  assert.equal(roundName("23 Dec 2026 · Watch's project screen · round 5 (the run as cards with video)"), "Watch · the run as cards with video");
  assert.equal(roundName("23 Dec 2026 · Watch's project screen · the left side (current, the list, one at a time, the instrument)"), "Watch · the left side");
  assert.equal(roundName("23 Dec 2026 · Prototype's switcher · round 3 (a side panel replacing the bottom)"), "Prototype · switcher, a side panel replacing the bottom");
  assert.equal(roundName("23 Dec 2026 · Watch's project screen · round 2 (proper cards; camera, screening room)"), "Watch · proper cards");
  // Named only by a count, its versions listed as letters: named by what it kept.
  const root = workspace();
  try {
    const e = earlierRounds(root, path.join(root, "outputs"), [{ heading: "23 Dec 2026 · Watch's project screen · round 1 (Current, A, B)", lines: ["Kept: B · Status beside the run — “about 80% there”"] }], []);
    assert.equal(e[0].title, "Watch · status beside the run");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("his words in the window: the spelling fixed, never a word changed, added or removed, punctuation kept", () => {
  const cases: [string, string][] = [
    ["“the first one is still the only good loking on”", "“the first one is still the only good looking one”"],
    // Unsure ("la theing", "seisng"): left as typed.
    ["“no, are ou reiding la theing i am telling bout the seisng ? the re is no viuslas to look at the bottom of it is. ajumbled mess of text which is not porpelt framed, oike what is oging on”",
      "“no, are you reading la theing I am telling about the seisng ? there is no visuals to look at the bottom of it is. a jumbled mess of text which is not properly framed, like what is going on”"],
    ["“actually we cna use this one for the side menu but we need o tmake it scrollabe not only be srocbal just ad the vieo section tisefl”",
      "“actually we can use this one for the side menu but we need to make it scrollable not only be scrollable just ad the video section itself”"],
    ["“I don't like anhy of you desing they dont look plaeast”", "“I don't like any of you design they don't look pleasant”"],
    ["“nahh, just kepe that design, you create rirction for me”", "“nahh, just keep that design, you create friction for me”"],
  ];
  for (const [typed, shown] of cases) assert.equal(fixSpelling(typed), shown);
  // He meant only the video section scrolls: "ad" is never made "add", which would change what he asked for.
  assert.ok(fixSpelling("just ad the vieo section tisefl").startsWith("just ad the video section itself"));
  assert.ok(!fixSpelling("just ad the vieo section tisefl").includes("add"));
  // Not on the list: as typed. Already right: untouched.
  assert.equal(fixSpelling("“nahh, qwzx the menu on the right, is really good.”"), "“nahh, qwzx the menu on the right, is really good.”");
  assert.equal(fixSpelling("Ou the camera"), "Ou the camera", "a word is fixed only in the phrase it was typed in");
  // Every correction on the list is one word for one word, or a slip across a space: never a word more or less in meaning.
  for (const [typed, meant] of Object.entries(WORDS)) assert.ok(meant.split(" ").length <= 2 && !/[^a-z' ]/i.test(meant), `${typed} → ${meant}`);
  // Every quote in the fixture keeps its punctuation, mark for mark.
  for (const q of fs.readFileSync(TASTE, "utf8").match(/“[^”]*”/g)!) assert.equal(fixSpelling(q).replace(/[A-Za-z' ]/g, ""), q.replace(/[A-Za-z' ]/g, ""));
});

test("a round whose file is gone folds into Other rounds, with its kept picture from the copy kept with the pictures", () => {
  const root = workspace(), out = path.join(root, "outputs");
  try {
    // The round's file goes once it is decided; its pictures and a copy of it stay in outputs/prototype/.
    const gone = path.join(out, "prototype", "watch-concepts-2");
    fs.mkdirSync(gone, { recursive: true });
    fs.renameSync(path.join(root, "prototype", "watch-concepts-2.json"), path.join(gone, "prototype.json"));
    fs.writeFileSync(path.join(gone, "current.jpg"), "jpeg");
    const here = ["watch-concepts.json", "open.json", "checkout.json"].map((f) => load(root, f));
    const e = earlierRounds(root, out, readTaste(root), here, readPicks(root));
    assert.deepEqual(e.map((r) => r.title), ["Watch · the run as cards", "Prototype · switcher, a stepper on the right edge, the bar back at the bottom", "Prototype · switcher, a strip of versions along the bottom"], "every round about no file here, newest first, once; a note on a page is no round");
    assert.match(e[0].still ?? "", /^\/prototype-stills\/watch-concepts-2\/current\.jpg\?v=\d+$/);
    assert.deepEqual(e[0].verdict.items.map((i) => i.text), ["Current · the run as proper cards"]);
    assert.equal(e[2].still, null, "no pictures were ever taken of it");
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
      const at: Record<string, { x: number; y: number }> = {}, gaps: Record<string, string> = {};
      for (const where of ["/watch", "/demos", "/prototype"]) {
        await page.goto(base + where);
        const tab = page.locator('nav[aria-label="Areas"] a[href="/prototype"]:visible').first();
        await tab.waitFor({ timeout: 10_000 });
        assert.equal(await tab.getAttribute("aria-current"), where === "/prototype" ? "page" : null, `${where} at ${w}`);
        assert.equal(await page.locator('nav[aria-label="Areas"] a[aria-current="page"]:visible').count(), 1, `one area is current on ${where}`);
        // Measured once the project switcher is drawn, as a person sees the header.
        await page.waitForFunction(() => !!document.querySelector("#proj")?.textContent?.trim(), null, { timeout: 30_000 });
        if (w === 390 && where === "/watch") assert.ok((await page.locator("nav.subnav").boundingBox())!.height <= 44, "Watch's row is one line at 390");
        if (w === 390) gaps[where] = await page.locator('nav[aria-label="Areas"]:visible').first().evaluate((e) => getComputedStyle(e).columnGap);
        const first = page.locator('nav[aria-label="Areas"] a[href="/watch"]:visible').first();
        await first.waitFor({ timeout: 10_000 });
        const b = (await first.boundingBox())!;
        at[where] = { x: Math.round(b.x), y: Math.round(b.y) };
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where} scrolls sideways at ${w}`);
      }
      for (const where of ["/demos", "/prototype"]) {
        assert.ok(Math.abs(at[where].x - at["/watch"].x) <= 2 && Math.abs(at[where].y - at["/watch"].y) <= 3, `the tabs stand still from Watch to ${where}: ${JSON.stringify(at)}`);
      }
      if (w === 390) assert.equal(new Set(Object.values(gaps)).size, 1, `the same gaps on every tab: ${JSON.stringify(gaps)}`);
      await page.waitForSelector(".round");
      // A picture not taken yet says so in its frame; a screen nothing answers at is never taken, so says nothing.
      assert.ok(await page.locator('.round[data-file="prototype/open.json"] .pic').evaluateAll((els) => els.every((e) => e.querySelector("img, .taking"))));
      assert.equal(await page.locator('.round[data-file="prototype/checkout.json"] .pic .taking').count(), 0);
      // The real state in one sentence, in plain words; the open rounds first; the one next move, dark, on the first.
      assert.equal((await page.locator("h1").textContent())?.replace(/\u00a0/g, " "), "2 rounds of new versions to try.");
      assert.ok(await page.locator("#sub").isHidden(), "something is waiting: no line on getting more");
      const rounds = await page.locator(".round").evaluateAll((els) => els.map((e) => [e.getAttribute("data-file"), e.classList.contains("decided")]));
      assert.deepEqual(rounds, [["prototype/open.json", false], ["prototype/checkout.json", false], ["prototype/watch-concepts-2.json", true], ["prototype/watch-concepts.json", true]]);
      assert.equal(await page.locator(".rt-btn.go").count(), 1);
      assert.equal(await page.locator('.round[data-file="prototype/open.json"] .rt-btn.go').textContent(), "Try them");
      assert.match(await page.locator('.round[data-file="prototype/checkout.json"] .why').textContent() ?? "", /Nothing is running at localhost:9/);
      // A round is named by its screen in plain words, the round's own name small under it.
      const open = page.locator('.round[data-file="prototype/open.json"]');
      assert.equal(await open.locator(".where").textContent(), "Watch screen");
      assert.equal(await open.locator(".rname").textContent(), "a round still open");
      // A decided round, folded to how it ended: the screen and the day, what was kept as its headline, his words.
      const two = page.locator('.round[data-file="prototype/watch-concepts-2.json"]');
      assert.equal(await two.locator(".where").textContent(), "Watch screen, 23 Dec");
      assert.equal(await two.locator("h2").textContent(), "You kept: Current");
      assert.equal(await two.locator(".verdict").textContent(), "“the first one is still the only good looking one”", "spelt as he meant it; taste.md keeps it as typed");
      assert.equal(await two.locator(".again").textContent(), "Open these versions again", "named for what it does");
      assert.equal(await two.locator(".rt-btn").count(), 0);
      // Its versions behind one quiet word, in a grid that wraps, never a strip.
      assert.ok(await two.locator(".grid").isHidden());
      const ver = loadPrototype(path.join(root, "prototype", "watch-concepts-2.json"));
      const seeAll = two.locator("[data-all]");
      assert.equal(await seeAll.textContent(), `See all ${ver.versions.length} versions`);
      // Part of a version, said in words: "You kept: the camera's left side"; and what he said of all of them, too.
      const one = page.locator('.round[data-file="prototype/watch-concepts.json"]');
      assert.equal(await one.locator("h2").textContent(), "You kept: the camera's left side");
      assert.match(await one.locator(".verdict").textContent() ?? "", /^“I actually quite prefer/);
      // Under what was kept, only his words on it; what he said of all of them waits with the versions, in full.
      assert.equal(await one.locator(".dec .also").count(), 0);
      assert.ok(await one.locator(".allv .also").isHidden());
      assert.match(await one.locator(".allv .also").textContent() ?? "", /^On all of them: “I don't find any of them interesting\. They change very little things\..*not a list\.” “But the options themselves, they just don't seem that interesting to me\.”$/);
      // Up to three lines it shows whole, with no "more"; past them it stops at the line's end, "more" under it.
      if (w === 1440) assert.ok(await one.locator(".vwrap .more").isHidden(), "the kept quote is short enough to show whole");
      else if (await one.locator(".vwrap .more").isVisible()) { const q = (await one.locator(".verdict").boundingBox())!, m = (await one.locator(".vwrap .more").boundingBox())!; assert.ok(m.y >= q.y + q.height - 1, "more stands under the quote, never over it"); }
      // A cut verdict says it opens, opens, and closes again.
      if (w === 390 && await one.locator(".vwrap .more").isVisible()) {
        const more = one.locator(".vwrap .more");
        assert.equal(await more.textContent(), "more");
        await more.click();
        assert.equal(await more.textContent(), "less");
        assert.ok(!(await one.locator(".verdict").evaluate((e) => e.classList.contains("cut"))));
        await more.click();
        assert.equal(await more.textContent(), "more");
      }
      // Nothing repeated, no tags or labels in the reading.
      const text = await page.locator("main").textContent() ?? "";
      for (const gone of ["Said in chat", "(said in chat", "Your taste", "Your agents build by it", "Try again", "Nothing is waiting"]) assert.ok(!text.includes(gone), gone);
      // The pictures: taken by the window itself, headless, the first time the page is shown.
      await open.locator(".vc .pic img").first().waitFor({ timeout: 120_000 });
      const src = await open.locator(".vc .pic img").first().getAttribute("src");
      const r = await fetch(base + src);
      assert.equal(r.headers.get("content-type"), "image/jpeg");
      assert.ok((await r.arrayBuffer()).byteLength > 10_000, "a real picture of the screen");
      // See all: every version in view, 3 a row on a laptop and 1 on a phone, each named, the kept one framed; then back.
      await seeAll.click();
      await two.locator(".grid").waitFor();
      const cells = await two.locator(".grid .vc").evaluateAll((els) => els.map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.right)]; }));
      assert.equal(cells.length, ver.versions.length);
      assert.equal(new Set(cells.filter((c) => c[1] === cells[0][1]).map((c) => c[0])).size, w === 1440 ? 3 : 1, `a row: ${JSON.stringify(cells)}`);
      const rb = (await two.boundingBox())!;
      assert.ok(cells.every((c) => c[2] <= rb.x + rb.width), "no card past the round's edge");
      assert.deepEqual(await two.locator(".grid .vc .nm span").allTextContents(), ver.versions.map((v) => v.id === "current" ? "Current" : v.name));
      for (const el of await two.locator(".grid .vc .nm span").all()) assert.ok(await el.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), "a name is never cut");
      assert.equal(await two.locator(".grid .vc.kept").getAttribute("data-version"), "current");
      assert.equal(await two.locator(".vc.kept").count(), 1, "the kept picture once on the page");
      assert.equal(await two.locator("[data-all]").textContent(), "Hide the versions");
      await two.locator("[data-all]").click();
      await page.waitForFunction(() => !!document.querySelector('.round[data-file="prototype/watch-concepts-2.json"] .allv[hidden]'));
      // A part kept that names its side: the kept picture shows that side.
      const keptImg = one.locator(".dec .keptpic img");
      if (await keptImg.count()) assert.match(await keptImg.getAttribute("style") ?? "", /width:200%;left:0%;top:0%/);
      // Other rounds: the entries about no file here, one line each, behind one link.
      assert.ok(await page.locator("#old").isHidden());
      await page.locator("#earlierBtn").click();
      // Other rounds: each its ending in front, in his words.
      assert.deepEqual(await page.locator(".oldr h3").allTextContents(), ["Prototype · switcher, a stepper on the right edge, the bar back at the bottom", "Prototype · switcher, a strip of versions along the bottom"]);
      assert.equal(await page.locator(".oldr .k").first().textContent(), "Kept: the stepper on the right and the bar at the bottom");
      assert.equal(await page.locator(".oldr .k").nth(1).textContent(), "“I think it's a little bit too crowded now, or maybe not visually clean.”");
      await page.locator(".oldr [data-open]").first().click();
      assert.equal(await page.locator(".oldr .words").first().textContent(), "“the menu on the right, is really good. At the bottom is great.”");
      // Opened, one layout: the head on its own line under the title, at the row's inner edge.
      await page.locator(".oldr [data-open]").nth(1).click();
      const tb = (await page.locator(".oldr h3").nth(1).boundingBox())!, kb = (await page.locator(".oldr .k").nth(1).boundingBox())!;
      assert.ok(kb.y >= tb.y + tb.height - 1 && Math.abs(kb.x - tb.x) < 1, `under the title: ${JSON.stringify({ tb, kb })}`);
      if (w === 390) assert.equal(await page.locator(".old").evaluate((e) => getComputedStyle(e).paddingLeft), "19px");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Prototype scrolls sideways at ${w}`);
      // The open round's versions: a grid in view, its name and one line read without a hover; a card lifts as one.
      const openCards = open.locator(".vc");
      const oc = await openCards.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().right)));
      const ob = (await open.boundingBox())!;
      assert.ok(oc.every((x) => x <= ob.x + ob.width), "every version of the open round in view");
      if (w === 1440) {
        await page.evaluate(() => scrollTo(0, 0));
        const c = openCards.nth(1);
        assert.equal(await c.locator(".ln").textContent(), "Everything on one wide page");
        assert.ok(await c.locator(".ln").isVisible());
        assert.equal(await openCards.nth(2).locator(".ln").textContent(), "One narrow column.", "with no line of its own, its idea");
        await c.hover();
        await page.waitForFunction(() => { const e = document.querySelector('.round[data-file="prototype/open.json"] .vc:nth-child(2) .in'); return !!e && /matrix\(1\.05/.test(getComputedStyle(e).transform); }, null, { timeout: 3000 }).catch(() => {});
        assert.match(await c.locator(".in").evaluate((e) => getComputedStyle(e).transform), /matrix\(1\.05/);
        // Nothing laid over the picture: the line is under the name, one line.
        const line = (await c.locator(".ln").boundingBox())!, pic = (await c.locator(".pic").boundingBox())!;
        assert.ok(line.y >= pic.y + pic.height && line.height <= 22, `${JSON.stringify(line)} under ${JSON.stringify(pic)}`);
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

test("the window with no versions yet: a sample round to try right there, working, and one line on getting your own", async () => {
  const root = workspace({ empty: true }), port = 4407;
  const ui = await window(root, port);
  try {
    for (const w of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width: w, height: 844 } });
      const errs: string[] = [];
      page.on("pageerror", (e) => errs.push(String(e)));
      await page.goto(`http://localhost:${port}/prototype`);
      await page.locator(".sample").waitFor();
      assert.equal(await page.locator(".round:not(.sample)").count(), 0);
      assert.equal(await page.locator("#askLine").count(), 0, "no line to copy in front of the sample");
      // The sample, in a sandboxed frame of its own: its storage is not the window's, so no version leaks into Watch.
      const frame = page.locator(".live iframe");
      assert.equal(await frame.getAttribute("src"), "/prototype/sample");
      assert.equal(await frame.getAttribute("sandbox"), "allow-scripts");
      const f = page.frameLocator(".live iframe");
      // Retake's own bar on it, saying what this is, and its stepper (flat in the bar on a narrow frame).
      // Said once, in the page's headline: no box title, no opening sentence in the bar.
      assert.equal((await page.locator("h1").textContent())?.replace(/\u00a0/g, " "), "Try four versions of a sample screen.");
      assert.equal(await page.locator(".sample h2").count(), 0);
      await f.getByText("A table of every room.").waitFor();
      assert.equal(await f.getByText("Versions of this screen").count(), 0);
      // Never a bare number: the stepper says "1 of 4", the bar the version's name.
      assert.match(await f.locator(".of:visible").first().textContent() ?? "", /^of 4$/);
      assert.equal(await f.locator(".meta").textContent(), "Current");
      assert.equal(await f.locator('[data-note="open"]').isVisible(), false, "a sample's note would go to nobody");
      assert.equal(await f.locator("[data-g]").isVisible(), false, "no guide to turn off in a sample");
      assert.ok(await f.getByRole("button", { name: "Done" }).isVisible(), "a way out");
      // It works: a search typed, a room booked, then a switch in place keeps both.
      assert.equal(await f.locator("#q").getAttribute("placeholder"), "Search rooms", "short enough to show whole");
      await f.locator("#q").fill("screen");
      assert.match(await f.locator("#count").textContent() ?? "", /^2 free now/);
      await f.locator('[data-book="Fern"]').click();
      assert.match(await f.locator("[data-book=Fern]").textContent() ?? "", /Booked/);
      assert.match(await f.locator("#count").textContent() ?? "", /^1 free now/, "a room booked is no longer free");
      await f.locator('[data-step="1"]:visible').first().click();
      await f.getByText("The best free room, large; the others behind one button.").waitFor();
      assert.equal(await f.locator("#q").inputValue(), "screen", "the search stays through a switch");
      assert.match(await f.locator(".pick").textContent() ?? "", /Fern/, "the booked room is the one it shows");
      for (let i = 0; i < 2; i++) await f.locator('[data-step="1"]:visible').first().click();
      await f.getByText("The day at a glance · maximal").waitFor();
      assert.ok(await f.locator(".track").first().isVisible(), "every version fully works: the maximal one too");
      // Its counts and its pick are true after the booking: Fern is yours, not "free the longest".
      const stats = await f.locator(".stats").textContent() ?? "";
      assert.match(stats, /1free now, of 3/);
      assert.doesNotMatch(stats, /Fern/);
      assert.match(stats, /1booked by you today/);
      // Done: the bar says what a sample's end is, once; the page does not say it again.
      // (The bar is fixed inside the frame, so the page is scrolled to the frame first, as a person would.)
      await frame.evaluate((e) => e.scrollIntoView({ block: "end" }));
      await f.getByRole("button", { name: "Done" }).click();
      await f.getByText("That was the sample.", { exact: true }).waitFor();
      assert.equal((await page.locator("main").innerText()).match(/the same way/g)?.length, 1);
      // It never starts again by itself: only on its quiet Try it again.
      await page.waitForTimeout(w === 1440 ? 5500 : 300);
      assert.ok(await f.getByText("That was the sample.", { exact: true }).isVisible(), "still at its end");
      await f.getByRole("button", { name: "Try it again" }).click();
      await f.getByText("A table of every room.").waitFor();
      // One line on how to get your own, with what to ask.
      assert.match(await page.locator(".own").textContent() ?? "", /^Your own screens: ask your agent for versions of one\. They open here the same way\./);
      assert.ok(await page.locator("#copyAsk").isVisible());
      assert.ok(await page.locator("#earlier").isHidden());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `scrolls sideways at ${w}`);
      // Nothing of the sample reached the window's own storage.
      assert.equal(await page.evaluate(() => localStorage.getItem("retake.version")), null);
      assert.deepEqual(errs, []);
      await page.close();
    }
  } finally {
    ui.kill("SIGTERM");
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a version's picture shows where it differs from the current one", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "retake-focus-"));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const shot = async (name: string, html: string) => { await page.setContent(`<body style="margin:0;background:#fff;font:16px sans-serif">${html}</body>`); const f = path.join(dir, `${name}.jpg`); fs.writeFileSync(f, await page.screenshot({ type: "jpeg", quality: 72 })); return f; };
    const base = `<div style="position:absolute;left:40px;top:40px;width:600px;height:60px;background:#223">Header</div>`;
    const cur = await shot("current", base);
    // One part changed: a panel at the right, low down.
    const part = await shot("part", base + `<div style="position:absolute;left:1000px;top:560px;width:300px;height:200px;background:#d84">A new panel</div>`);
    const all = await shot("all", `<div style="position:absolute;inset:0;background:#123"></div>`);
    await page.close();
    const f = (await whereItDiffers(browser, cur, part))!;
    assert.ok(f, "a part changed: its picture shows that part");
    // The part fills the frame: its whole panel inside, in the picture's own shape.
    const px = { x: f.x * 1440, y: f.y * 900, w: f.w * 1440, h: f.w * 900 };
    assert.ok(px.x <= 1000 && px.x + px.w >= 1300 && px.y <= 560 && px.y + px.h >= 760, JSON.stringify(px));
    assert.ok(f.w < 0.6, `zoomed in on it: ${f.w}`);
    assert.equal(await whereItDiffers(browser, cur, cur), null, "nothing differs: the whole picture");
    assert.equal(await whereItDiffers(browser, cur, all), null, "everything differs (a rebuild): the whole picture");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a new round nobody has opened opens itself straight into its versions, once", async () => {
  const root = workspace({ fresh: true }), port = 4408;
  const ui = await window(root, port);
  try {
    const base = `http://localhost:${port}`;
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    // The window's answer held back a moment: the round is drawn opening from the first paint, never with its Try them first.
    let flashed = false;
    await page.route("**/api/prototype/try", async (r) => { await new Promise((ok) => setTimeout(ok, 1200)); await r.continue(); });
    await page.exposeFunction("__sawTry", () => { flashed = true; });
    await page.addInitScript(() => { new MutationObserver(() => { if (document.querySelector('.round .rt-btn.go, .round [data-try]:not([disabled])')) (window as unknown as { __sawTry(): void }).__sawTry(); }).observe(document, { subtree: true, childList: true }); });
    const sent = page.waitForRequest((q) => q.url().endsWith("/api/prototype/try"));
    await page.goto(base + "/prototype");
    // Not a list to choose from: the versions open, on the first one that is not the current screen.
    assert.deepEqual(JSON.parse((await sent).postData() ?? "{}"), { file: "prototype/open.json", version: "wide", auto: true });
    await page.locator(".round.open").waitFor({ timeout: 10_000 });
    assert.equal(await page.locator(".round.open").getAttribute("data-file"), "prototype/open.json");
    assert.equal(flashed, false, "no Try them before it opened");
    // Opened by itself is not tried: it says only when it was made, and stays waiting.
    await page.waitForTimeout(4500);
    assert.doesNotMatch(await page.locator('.round[data-file="prototype/open.json"]').innerText(), /Tried/);
    assert.match((await page.locator("h1").textContent() ?? "").replace(/\u00a0/g, " "), /new versions to try\.$/i, "it stays waiting");
    const token = fs.readFileSync(path.join(root, ".drafts", "ui-token"), "utf8").trim();
    const api = await fetch(`${base}/api/prototype`, { headers: { "x-retake-token": token } }).then((r) => r.json()) as { screens: { file: string; fresh: boolean }[] };
    assert.equal(api.screens.find((x) => x.file === "prototype/open.json")?.fresh, false, "opened once, it is no longer new");
    // The window remembers: asked to open it by itself again, it says no.
    const again = await fetch(`${base}/api/prototype/try`, { method: "POST", headers: { "x-retake-token": token, "content-type": "application/json" }, body: JSON.stringify({ file: "prototype/open.json", auto: true }) });
    assert.equal(again.status, 409);
    await page.close();
  } finally {
    ui.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 1500));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
