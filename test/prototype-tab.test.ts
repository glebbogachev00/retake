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
import { earlierRounds, keptOf, listScreens, markOpened, readLine, readPicks, readTaste, roundName, triedOf, verdictOf, howItDiffers, whereItDiffers } from "../src/ui/prototype-tab.js";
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
const OPEN = { screen: "Watch · a round still open", url: "http://localhost:9/watch", task: "Open a test and read how it went.", versions: { current: { idea: "The screen as it is." }, wide: { name: "Wide", idea: "Everything on one wide page.", card: "Everything on one wide page" }, narrow: { name: "Narrow", idea: "One narrow column." } } };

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
    // His own rounds, as they were in this checkout (one renamed on 28 Dec, after it was decided: it says when it was
    // made). Round 2's file was deleted once it was decided; decided-round-2.json keeps it, word for word, for this.
    fs.copyFileSync(path.join(REPO, "test", "fixtures", "prototype-tab", "decided-round-2.json"), path.join(root, "prototype", "watch-concepts-2.json"));
    fs.copyFileSync(path.join(REPO, "prototype", "watch-concepts.json"), path.join(root, "prototype", "watch-concepts.json"));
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
      await page.waitForSelector(".card");
      // The overview: what is waiting counted, in plain words; each prototype waiting a big card with its
      // real screen, its name, its task, Test live and a quiet Compare; the decided ones under Kept.
      assert.equal((await page.locator("#say").textContent())?.replace(/\u00a0/g, " "), "2 prototypes to try.");
      assert.equal(await page.locator("#sub").textContent(), "Test a screen live or compare its layouts.");
      assert.deepEqual(await page.locator(".card").evaluateAll((els) => els.map((e) => e.getAttribute("data-file"))), ["prototype/open.json", "prototype/checkout.json"]);
      const open = page.locator('.card[data-file="prototype/open.json"]');
      assert.equal(await open.locator(".name").textContent(), "A round still open");
      assert.equal(await open.locator(".task").textContent(), "Open a test and read how it went.");
      assert.equal(await open.locator("[data-compare]").textContent(), "Compare 3 layouts");
      assert.ok(await open.locator("[data-live]").isEnabled());
      assert.ok(await open.locator(".pic").evaluate((e) => !!e.querySelector("img, .taking")), "its picture, or the frame saying it is being taken");
      const checkout = page.locator('.card[data-file="prototype/checkout.json"]');
      assert.match(await checkout.locator(".why").textContent() ?? "", /Nothing is running at localhost:9/);
      assert.ok(await checkout.locator("[data-live]").isDisabled());
      assert.equal(await checkout.locator(".pic .taking").count(), 0, "a screen nothing answers at is never taken");
      assert.equal(await page.locator("#keptN").textContent(), "2");
      const kept = await page.locator(".keptCard").evaluateAll((els) => els.map((e) => [e.getAttribute("data-file"), e.querySelector(".kept")!.textContent, e.querySelector(".words")?.textContent ?? ""]));
      assert.deepEqual(kept.map((k) => k.slice(0, 2)), [["prototype/watch-concepts-2.json", "Kept “Current”"], ["prototype/watch-concepts.json", "Kept “the camera's left side”"]]);
      assert.equal(kept[0][2], "“the first one is still the only good looking one”", "his words, spelt as he meant them");
      // New prototype: what to ask an agent, with Copy.
      await page.locator("#newBtn").click();
      assert.match(await page.locator("#ask .rt-ask-words").textContent() ?? "", /Retake Prototype/);
      assert.ok(await page.locator("#ask .rt-ask-copy").isVisible(), "the same line as every page's agent way in");
      // Other rounds: the entries about no file here, one line each, behind one link.
      assert.ok(await page.locator("#old").isHidden());
      await page.locator("#earlierBtn").click();
      assert.deepEqual(await page.locator(".oldr h3").allTextContents(), ["Prototype · switcher, a stepper on the right edge, the bar back at the bottom", "Prototype · switcher, a strip of versions along the bottom"]);
      assert.equal(await page.locator(".oldr .k").first().textContent(), "Kept: the stepper on the right and the bar at the bottom");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `the overview scrolls sideways at ${w}`);

      // The review page: the task as the headline, the layouts named in a row above the working app.
      await open.locator("[data-compare]").click();
      await page.locator("#review").waitFor();
      assert.equal(await page.locator("#pick").inputValue(), "prototype/open.json");
      assert.equal(await page.locator("#left").textContent(), "1 left to review");
      assert.equal((await page.locator("#task").textContent())?.replace(/\u00a0/g, " "), "Open a test and read how it went.");
      assert.deepEqual(await page.locator("#layouts button").allTextContents(), ["Current", "Wide", "Narrow"]);
      assert.equal(await page.locator('#layouts [aria-checked="true"]').textContent(), "Wide", "it opens on something different");
      // A screen of this window itself, framed and switched by the existing contract.
      const frame = page.locator("#stage iframe");
      assert.equal(await frame.getAttribute("src"), "/watch");
      await page.waitForFunction(() => localStorage.getItem("retake.version") === "wide");
      await page.locator("#layouts button", { hasText: "Narrow" }).click();
      await page.waitForFunction(() => localStorage.getItem("retake.version") === "narrow");
      assert.equal(await page.frameLocator("#stage iframe").locator("html").getAttribute("data-concept"), "narrow", "the app redrew itself on the event, in place");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `the review scrolls sideways at ${w}`);
      // Test live: the layout full size, nothing of the review around it; Esc comes back.
      await page.locator("#liveBtn").click();
      await page.locator("#livebar").waitFor();
      assert.equal(await page.locator("#livebar b").textContent(), "A round still open · Narrow");
      const sb = (await page.locator("#stage").boundingBox())!;
      assert.ok(sb.x === 0 && sb.width === w && sb.y <= (w < 600 ? 72 : 64) && sb.y + sb.height >= h - 1, `full size: ${JSON.stringify(sb)}`);
      assert.ok(await page.locator("#layouts").evaluate((e) => getComputedStyle(e).visibility === "hidden"), "no review controls over it");
      await page.keyboard.press("Escape");
      await page.locator("#livebar").waitFor({ state: "hidden" });
      assert.ok(await page.locator("#review").isVisible(), "back where it started");
      // Leaving the review puts back what this window's storage had.
      await page.locator("#back").click();
      await page.locator("#overview").waitFor();
      assert.equal(await page.evaluate(() => localStorage.getItem("retake.version")), null);
      // A screen nothing answers at: its pictures, and one line on why; no Test live.
      await checkout.locator("[data-compare]").click();
      await page.locator("#review").waitFor();
      assert.match(await page.locator("#stage .say").textContent() ?? "", /Nothing is running at localhost:9/);
      assert.ok(await page.locator("#liveBtn").isDisabled());
      await page.locator("#back").click();
      // Test live straight from the overview, and Exit test goes back to it.
      await open.locator("[data-live]").click();
      await page.locator("#livebar").waitFor();
      await page.locator("#exitTest").click();
      await page.locator("#overview").waitFor();
      // Part of a layout kept: its review says it in the same words as its card.
      await page.locator('.keptCard[data-file="prototype/watch-concepts.json"] [data-pick]').click();
      await page.locator("#keptView .keptView").waitFor();
      assert.equal((await page.locator("#task").textContent())?.replace(/\u00a0/g, " "), "You kept “the camera's left side”.");
      await page.locator("#changeBtn").click();
      assert.equal(await page.locator("#layouts .k").textContent(), "Kept: the camera's left side");
      assert.equal(await page.locator("#keepBtn").textContent(), "Keep my pick");
      await page.locator("#back").click();
      // A kept one: Review pick says what was kept as its headline; Change my pick opens its layouts.
      await page.locator('.keptCard[data-file="prototype/watch-concepts-2.json"] [data-pick]').click();
      await page.locator("#keptView .keptView").waitFor();
      assert.equal((await page.locator("#task").textContent())?.replace(/\u00a0/g, " "), "You kept “Current”.");
      assert.match(await page.locator("#keptView .words").textContent() ?? "", /the only good looking one/);
      assert.ok(await page.locator("#keptView .kept-frame").isVisible());
      await page.locator("#changeBtn").click();
      await page.locator("#cmp").waitFor();
      assert.equal(await page.locator('#layouts [aria-checked="true"]').textContent(), "CurrentKept");
      assert.ok(await page.locator("#reviewPick").isVisible());
      await page.locator("#back").click();
      assert.deepEqual(errs, []);
      await page.close();
    }

    // Keep my pick, with a note: recorded as a try records it, in taste.md (its round named) and to the agent.
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(base + "/prototype#review=prototype%2Fopen.json&v=narrow");
    await page.locator("#review").waitFor();
    await page.locator("#noteBtn").click();
    await page.locator("#noteText").fill("One column reads faster.");
    await page.locator("#noteSave").click();
    await page.waitForFunction(() => document.getElementById("noteBtn")!.textContent === "Edit note");
    await page.locator("#keepBtn").click();
    await page.locator("#keptView .keptView").waitFor();
    assert.equal((await page.locator("#task").textContent())?.replace(/\u00a0/g, " "), "You kept “Narrow”.");
    const taste = fs.readFileSync(path.join(root, "taste.md"), "utf8");
    assert.match(taste, new RegExp(`· Watch · a round still open\n<!-- round ${roundKey(parsePrototype(OPEN))} -->\n\n- Kept: Narrow — “One column reads faster.”\n$`));
    const watchDir = path.join(root, "outputs", "watch");
    const session = fs.readdirSync(watchDir).find((d) => fs.existsSync(path.join(watchDir, d, "fix-request.md")) && /· versions$/.test(JSON.parse(fs.readFileSync(path.join(watchDir, d, "session.json"), "utf8")).title));
    assert.ok(session, "the note went to the agent as a fix request");
    assert.match(fs.readFileSync(path.join(watchDir, session!, "fix-request.md"), "utf8"), /One column reads faster\./);
    // The next one waiting is one press away; the overview counts one waiting now, and three kept.
    assert.equal(await page.locator("#nextBtn").textContent(), "Next: The checkout");
    await page.locator("#back").click();
    await page.waitForFunction(() => document.getElementById("say")!.textContent!.replace(/\u00a0/g, " ") === "1 prototype to try.");
    assert.equal(await page.locator("#keptN").textContent(), "3");
    // A note alone, left in a review, goes to the agent and leaves the round waiting.
    await page.locator('.card[data-file="prototype/checkout.json"] [data-compare]').click();
    await page.locator("#noteBtn").click();
    await page.locator("#noteText").fill("Too long.");
    await page.locator("#noteSave").click();
    await page.waitForFunction(() => document.getElementById("noteBtn")!.textContent === "Edit note");
    const done = page.waitForRequest((q) => q.url().endsWith("/api/prototype/done"));
    await page.locator("#back").click();
    await done;
    await page.waitForTimeout(500);
    assert.match(fs.readFileSync(path.join(root, "taste.md"), "utf8"), /- On A · One page: “Too long\.”\n$/);
    await page.reload();
    await page.waitForSelector(".card");
    assert.equal(await page.locator('.card[data-file="prototype/checkout.json"]').count(), 1, "still waiting");
    await page.close();
  } finally {
    ui.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 1500));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the window with no versions yet: the sample, Room search, to try right there, working; its decisions last only while the page is open", async () => {
  const root = workspace({ empty: true }), port = 4407;
  const ui = await window(root, port);
  try {
    for (const w of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width: w, height: 844 } });
      const errs: string[] = [];
      page.on("pageerror", (e) => errs.push(String(e)));
      await page.goto(`http://localhost:${port}/prototype`);
      await page.locator(".card").waitFor();
      assert.equal((await page.locator("#say").textContent())?.replace(/\u00a0/g, " "), "1 prototype to try.");
      assert.equal(await page.locator("#sub").textContent(), "Test a screen with sample data or compare its layouts.");
      assert.equal(await page.locator(".card .name").textContent(), "Room search");
      // One prototype alone uses the whole width.
      // The overview redraws every few seconds; measure once both boxes are on screen together.
      let cw = 0, gw = 0;
      for (let i = 0; i < 20 && !(cw && gw); i++) {
        const c = await page.locator("#waiting .card").boundingBox(), g = await page.locator("#waiting").boundingBox();
        if (c && g) { cw = c.width; gw = g.width; } else await page.waitForTimeout(100);
      }
      assert.ok(Math.abs(cw - gw) < 2, `a lone card is the grid's width: ${cw} of ${gw}`);
      assert.equal(await page.locator(".card .task").textContent(), "Book a room with a screen.");
      assert.equal(await page.locator(".card [data-compare]").textContent(), "Compare 4 layouts");
      assert.match(await page.locator("#hubFoot").textContent() ?? "", /^Larkspur sample\. Your choices last until you close or reload this page\.$/);
      // Its picture is the sample itself, small, untouchable, in a sandboxed frame.
      assert.equal(await page.locator(".card .pic.mini iframe").getAttribute("sandbox"), "allow-scripts");
      assert.ok(await page.locator("#earlier").isHidden());
      // Compare: the four layouts named; the working sample framed, sandboxed, switched in place.
      await page.locator(".card [data-compare]").click();
      await page.locator("#review").waitFor();
      assert.deepEqual(await page.locator("#layouts button").allTextContents(), ["Current", "One room, picked for you", "Cards by floor", "The day at a glance"]);
      assert.match(await page.locator("#stage iframe").getAttribute("sandbox") ?? "", /^allow-scripts/);
      const f = page.frameLocator("#stage iframe");
      await f.locator(".pick").waitFor();
      // Every layout can do the task: the one that picks, picks a free room with a screen.
      assert.match(await f.locator(".pick .k").textContent() ?? "", /^Free now, with a screen$/);
      assert.match(await f.locator(".pick h2").textContent() ?? "", /^Fern$/);
      // The layout's hint stands under the row of layouts, above the app, in sight.
      const hb = (await page.locator("#hint").boundingBox())!, stb = (await page.locator("#stage").boundingBox())!;
      assert.ok(hb.y + hb.height <= stb.y, "the hint is above the app");
      // On a phone, Add note and Keep my pick sit above the app too.
      if (w === 390) assert.ok((await page.locator("#keepBtn").boundingBox())!.y < stb.y, "Keep my pick above the app on a phone");
      await page.locator("#layouts button", { hasText: "Current" }).click();
      await f.locator("table").waitFor();
      await f.locator("#q").fill("screen");
      await f.locator('[data-book="Fern"]').click();
      await page.locator("#layouts button", { hasText: "One room" }).click();
      await f.locator(".pick").waitFor();
      assert.equal(await f.locator("#q").inputValue(), "screen", "the search stays through a switch");
      assert.match(await f.locator(".pick").textContent() ?? "", /Fern/, "the booked room is the one it shows");
      assert.equal(await page.locator("#hint").textContent(), "Book the room it picks, then see the others.");
      assert.ok(await page.locator("#resetBtn").isVisible());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `scrolls sideways at ${w}`);
      // Test live, and Esc from inside the sample comes back.
      await page.locator("#liveBtn").click();
      await page.locator("#livebar").waitFor();
      assert.equal(await page.locator("#liveHint").textContent(), "Sample only. Nothing is sent.");
      // (On the page, not in the search box: Esc in a search box clears it, as browsers do.)
      await f.locator("#title").click();
      await page.keyboard.press("Escape");
      await page.locator("#livebar").waitFor({ state: "hidden" });
      assert.equal(await f.locator("#q").inputValue(), "screen", "the test kept its state");
      // Keep my pick: kept in the page only; nothing is written.
      await page.locator("#keepBtn").click();
      await page.locator("#keptView .keptView").waitFor();
      assert.equal((await page.locator("#task").textContent())?.replace(/\u00a0/g, " "), "You kept “One room, picked for you”.");
      assert.match(await page.locator("#rsub").textContent() ?? "", /^Only kept in this sample while it’s open\./);
      await page.locator("#back").click();
      await page.locator(".keptCard").waitFor();
      assert.equal((await page.locator("#say").textContent())?.replace(/\u00a0/g, " "), "No prototypes to try.");
      assert.equal(await page.locator(".keptCard .kept").textContent(), "Kept “One room, picked for you”");
      assert.ok(!fs.existsSync(path.join(root, "taste.md")), "a sample's pick is written nowhere");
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
    // The brackets: the panel that changed is one box; the same picture says it is the same; a rebuild has none.
    const d = await howItDiffers(browser, cur, part);
    assert.equal(d.same, false);
    assert.equal(d.boxes.length, 1, JSON.stringify(d));
    const b = { x: d.boxes[0].x * 1440, y: d.boxes[0].y * 900, w: d.boxes[0].w * 1440, h: d.boxes[0].h * 900 };
    assert.ok(Math.abs(b.x - 1000) < 30 && Math.abs(b.y - 560) < 30 && Math.abs(b.w - 300) < 40 && Math.abs(b.h - 200) < 40, JSON.stringify(b));
    assert.deepEqual(await howItDiffers(browser, cur, cur), { same: true, boxes: [] }, "the same picture: said so");
    assert.deepEqual(await howItDiffers(browser, cur, all), { same: false, boxes: [] }, "a rebuild: no brackets");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a new round nobody has opened opens itself straight into its working layouts, once", async () => {
  const root = workspace({ fresh: true }), port = 4408;
  const ui = await window(root, port);
  try {
    const base = `http://localhost:${port}`;
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    let tried = false;
    page.on("request", (q) => { if (q.url().endsWith("/api/prototype/try")) tried = true; });
    const opened = page.waitForRequest((q) => q.url().endsWith("/api/prototype/opened"));
    await page.goto(base + "/prototype");
    // Not a list to choose from: its review, its working screen framed here, on the first layout that is not the current one.
    await page.locator("#review").waitFor();
    assert.deepEqual(JSON.parse((await opened).postData() ?? "{}"), { file: "prototype/open.json" });
    assert.equal(await page.locator('#layouts [aria-checked="true"]').textContent(), "Wide");
    assert.equal(tried, false, "a screen of this window opens here, not in a window of its own");
    const token = fs.readFileSync(path.join(root, ".drafts", "ui-token"), "utf8").trim();
    const api = await fetch(`${base}/api/prototype`, { headers: { "x-retake-token": token } }).then((r) => r.json()) as { screens: { file: string; fresh: boolean; tried: string | null }[] };
    const r = api.screens.find((x) => x.file === "prototype/open.json")!;
    assert.equal(r.fresh, false, "opened once, it is no longer new");
    assert.equal(r.tried, null, "opened is not tried");
    // Back on the overview it stays waiting, and does not open itself again.
    await page.locator("#back").click();
    await page.locator("#overview").waitFor();
    await page.reload();
    await page.locator(".card").first().waitFor();
    await page.waitForTimeout(1500);
    assert.ok(await page.locator("#overview").isVisible());
    assert.equal(await page.locator('.card[data-file="prototype/open.json"]').count(), 1);
    await page.close();
  } finally {
    ui.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 1500));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
