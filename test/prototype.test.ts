/* Retake Prototype: versions of one screen, switched in place. The switch is
   localStorage["retake.version"] and a `retake:version` event; the page
   redraws without reloading, so what the person typed and where they were
   stay. Retake's panel beside the page says what this is, lists the versions,
   says what the shown one changes and what to try (one switch hides that),
   takes notes tied to the version, and ends with Done. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium, type Page } from "playwright";
import { doneWords, loadPrototype, OPENING, parsePrototype, roundKey, switchLogic, versionLabel, type Prototype } from "../src/prototype/versions.js";
import { switcherScript } from "../src/prototype/switcher.js";
import { openPrototype } from "../src/prototype/open.js";
import { readFlagsIn } from "../src/watch/session.js";
import { appendTaste, tasteEntry, tasteFile } from "../src/prototype/taste.js";
import { BASE, CONTROLS, serveWindow } from "./prototype-window.js";
import { aboutOf } from "../src/ui/watch-routes.js";

const L = switchLogic();
const IDS = ["current", "cards", "lines", "a", "b", "c", "d"];

const P: Prototype = parsePrototype({
  screen: "The list screen", url: "http://x.test/",
  versions: {
    current: { idea: "The list as it is now.", try: "Look at the list." },
    cards: { name: "Cards", spectrum: "maximal", idea: "Each item as a card.", try: "Find the second item." },
    lines: { name: "One line each", spectrum: "minimal", idea: "Each item on one line.", try: "Count the items." },
  },
});

// ---------- the decisions ----------

test("a stored value is a version only when it names one; anything else is the current screen", () => {
  assert.equal(L.pick("cards", IDS), "cards");
  for (const raw of [null, undefined, "", "zz", "Cards", 2]) assert.equal(L.pick(raw, IDS), "current", String(raw));
});

test("keys 1 to 7 pick the versions in order, never while typing, with a modifier, or held down", () => {
  assert.deepEqual(["1", "2", "3", "4", "5", "6", "7"].map((key) => L.forKey({ key }, IDS)), IDS);
  assert.equal(L.forKey({ key: "3" }, ["current", "a"]), null, "no third version, no third key");
  assert.equal(L.forKey({ key: "8" }, IDS), null);
  assert.equal(L.forKey({ key: "2", typing: true }, IDS), null, "typing a 2 into a field types a 2");
  assert.equal(L.forKey({ key: "2", mods: true }, IDS), null, "⌘2 is the browser's");
  assert.equal(L.forKey({ key: "2", repeat: true }, IDS), null);
});

test("a prototype file: up to seven versions in the file's order, current first, named by their idea, each with its place on the spectrum; a bad one says what is wrong", () => {
  assert.deepEqual(P.versions.map((v) => [v.id, versionLabel(v), v.spectrum ?? null]), [["current", "Current", null], ["cards", "Cards", "maximal"], ["lines", "One line each", "minimal"]]);
  assert.equal(versionLabel({ id: "a", name: "Cards" }), "A · Cards", "a one-letter id reads as a letter");
  const seven = Object.fromEntries(["a", "b", "c", "d", "e", "f"].map((k) => [k, { name: `Idea ${k}`, idea: "x" }]));
  assert.equal(parsePrototype({ screen: "S", versions: seven }).versions.length, 7);
  assert.throws(() => parsePrototype({ screen: "S", versions: { ...seven, g: { name: "One more", idea: "x" } } }), /at most 7/);
  assert.throws(() => parsePrototype({ screen: "S", versions: { a: { name: "Option 1", idea: "x" } } }), /by its idea/);
  assert.throws(() => parsePrototype({ screen: "S", versions: { a: { idea: "x" } } }), /needs a name/);
  assert.throws(() => parsePrototype({ screen: "S", versions: { a: { name: "Cards" } } }), /needs an idea/);
  assert.throws(() => parsePrototype({ screen: "S", versions: { a: { name: "Cards", idea: "x", spectrum: "loud" } } }), /minimal, balanced or maximal/);
  assert.throws(() => parsePrototype({ screen: "S", versions: { "The Cards": { name: "Cards", idea: "x" } } }), /short name in lower case/);
  assert.throws(() => parsePrototype({ screen: "S", versions: { current: {} } }), /no versions besides/);
  assert.throws(() => parsePrototype({ versions: {} }), /needs "screen"/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "retake-proto-"));
  const f = path.join(dir, "p.json");
  fs.writeFileSync(f, JSON.stringify({ screen: "S", versions: { a: { name: "Cards", idea: "x" } } }));
  assert.throws(() => loadPrototype(f), /needs "url"/);
  assert.equal(loadPrototype(f, "http://localhost:5000/x").url, "http://localhost:5000/x", "an address on the line wins");
  // The concepts' own file is well formed: the current screen and six concepts, minimal to maximal.
  const c = loadPrototype(path.join(import.meta.dirname, "..", "prototype", "watch-concepts.json"));
  assert.deepEqual(c.versions.map((v) => v.spectrum ?? "current"), ["current", "minimal", "minimal", "balanced", "balanced", "maximal", "maximal"]);
  // Round 2 was decided (Current kept): its file, its switch and its concepts are gone; its decision stays in taste.md.
  assert.ok(!fs.existsSync(path.join(import.meta.dirname, "..", "prototype", "watch-concepts-2.json")), "a decided round's file is deleted");
  for (const id of ["camera2", "screening", "both2", "timeline", "bench2"]) for (const ext of ["css", "js"]) assert.ok(!fs.existsSync(path.join(import.meta.dirname, "..", "src", "ui", "concepts", `${id}.${ext}`)), `${id}.${ext} went with its round`);
  assert.equal(OPENING, "Versions of this screen. Try each one, keep one.");
  assert.match(doneWords(2), /^Done\. Your 2 notes go to your agent\./);
  assert.match(doneWords(1), /^Done\. Your note goes to your agent\./);
  assert.match(doneWords(0), /nothing is kept/);
});

test("taste memory: one entry per session, the person's words as written, each with its version and place on the spectrum, and the pick; nothing when there is neither", () => {
  const at = new Date(2026, 11, 23, 14, 5);
  assert.equal(tasteEntry(P, { at, notes: [], kept: null }), null, "no note and no pick: nothing is written");
  const e = tasteEntry(P, { at, kept: "cards", notes: [{ version: "lines", words: "Too thin to scan" }, { version: "cards", words: "Easy to find things,\nlike a shelf" }, { version: "current", words: "Fine as it is?" }] })!;
  // The round it was about rides along as a comment no reader of the file sees (a new round with the same names is another round).
  const round = `<!-- round ${roundKey(P)} -->`;
  assert.equal(e, [
    "## 23 Dec 2026, 14:05 · The list screen", round, "",
    "- Kept: Cards (maximal) — “Easy to find things, like a shelf”",
    "- On One line each (minimal): “Too thin to scan”",
    "- On Current: “Fine as it is?”", "",
  ].join("\n"));
  assert.equal(tasteEntry(P, { at, kept: "lines", notes: [] }), `## 23 Dec 2026, 14:05 · The list screen\n${round}\n\n- Kept: One line each (minimal)\n`, "a pick with no words is the pick alone");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-taste-"));
  appendTaste(root, e);
  appendTaste(root, tasteEntry(P, { at, kept: null, notes: [{ version: "cards", words: "Second session" }] })!);
  const text = fs.readFileSync(tasteFile(root), "utf8");
  assert.match(text, /^# Taste\n/);
  assert.ok(text.indexOf("Kept: Cards") < text.indexOf("Second session"), "newest at the bottom");
  assert.equal(path.relative(root, tasteFile(root)), "taste.md", "one file per workspace, beside watch/");
});

// ---------- in a page ----------

/** A page that does what an app does: reads the name, picks the view, redraws on the event. */
const APP = `<!doctype html><html><body style="margin:0;font:16px system-ui">
<div style="height:1400px"><input id="q" style="margin:40px"><div id="view"></div><div id="edge" style="height:10px;background:#000"></div></div>
<script>
  window.loads = (window.loads || 0) + 1;
  const draw = () => { const v = localStorage.getItem('retake.version') || 'current'; document.getElementById('view').textContent = 'view:' + v; };
  addEventListener('retake:version', (e) => { window.heard = (window.heard || []).concat(e.detail); draw(); });
  draw();
</script></body></html>`;

const serve = () => new Promise<{ url: string; close: () => void }>((ok) => {
  const s = http.createServer((_q, r) => { r.writeHead(200, { "content-type": "text/html" }); r.end(APP); });
  s.listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${(s.address() as { port: number }).port}/`, close: () => s.close() }));
});
const until = async (p: Page, fn: () => Promise<boolean>) => { for (let i = 0; i < 60; i++) { if (await fn()) return; await p.waitForTimeout(100); } throw new Error("timed out"); };
// The panel, read and pressed. Strings, not functions: the runner's helpers around named functions do not exist in the page.
const SR = `document.querySelector('[data-retake="prototype"]').shadowRoot`;
const panelText = (p: Page) => p.evaluate(`${SR}.textContent`) as Promise<string>;
const press = (p: Page, sel: string) => p.evaluate(`${SR}.querySelector(${JSON.stringify(sel)}).click()`);
const visible = (p: Page, sel: string) => p.evaluate(`(() => { const e = ${SR}.querySelector(${JSON.stringify(sel)}); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none'; })()`) as Promise<boolean>;
const text = (p: Page, sel: string) => p.evaluate(`(${SR}.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`) as Promise<string>;
const ticks = (p: Page) => p.evaluate(`[...${SR}.querySelectorAll('.tick')].map((t) => [t.getAttribute('aria-label'), t.getAttribute('aria-pressed')])`) as Promise<[string, string][]>;
const centre = (p: Page, sel: string) => p.evaluate(`(() => { const r = ${SR}.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`) as Promise<{ x: number; y: number }>;

async function withPanel(fn: (page: Page, said: [string, unknown][]) => Promise<void>, viewport = { width: 1440, height: 900 }) {
  const app = await serve();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport });
    const said: [string, unknown][] = [];
    await page.exposeBinding("__retakeProtoAct", (_s, k: string, a: unknown) => { said.push([k, a]); });
    await page.addInitScript(switcherScript(P));
    await page.goto(app.url);
    await fn(page, said);
  } finally { await browser.close(); app.close(); }
}

test("the bar says what this is first; the stepper on the edge switches by arrow, tick, wheel, its own arrow keys and 1 to 7; names only on hover; nothing takes a column; switching keeps the place", { timeout: 60_000 }, async () => {
  await withPanel(async (page, said) => {
    // The first second: what this is, and how to switch.
    assert.equal(await text(page, ".meta"), "The list screen");
    assert.equal(await text(page, ".say"), "Versions of this screen. Try each one, keep one.");
    assert.equal(await text(page, ".try"), "Switch with the arrows, or press 1 to 3.");
    // The stepper: arrows and the number, and one tick per version, the shown one pressed. A control, not a logo.
    assert.equal(await text(page, ".stepper .num"), "1");
    assert.deepEqual(await ticks(page), [["Current", "true"], ["Cards", "false"], ["One line each", "false"]]);
    assert.equal(await page.evaluate(`${SR}.querySelector('.stepper [data-step="-1"]').disabled`), true, "nothing before the first");
    // No column is taken: the page keeps its width, and only the bar's room at its end.
    assert.deepEqual(await page.evaluate("[getComputedStyle(document.documentElement).paddingRight, document.documentElement.scrollWidth]"), ["0px", 1440]);
    assert.equal(await page.evaluate(`Math.ceil(${SR}.querySelector('.bar').getBoundingClientRect().height) + 'px' === getComputedStyle(document.documentElement).paddingBottom`), true);
    const [sl, st] = await page.evaluate(`(() => { const r = ${SR}.querySelector('.stepper').getBoundingClientRect(); return [Math.round(innerWidth - r.right), Math.round(r.top + r.height / 2 - innerHeight / 2)]; })()`) as number[];
    assert.deepEqual([sl, Math.abs(st) <= 1], [16, true], "on the right edge, vertically centred");

    await page.fill("#q", "half-typed");
    await page.mouse.click(500, 300);
    await page.mouse.wheel(0, 500);
    await until(page, async () => (await page.evaluate("scrollY") as number) > 0);
    const y = await page.evaluate("scrollY");
    await page.keyboard.press("2");
    assert.equal(await page.textContent("#view"), "view:cards");
    assert.deepEqual(await page.evaluate("[localStorage.getItem('retake.version'), window.heard, window.loads]"), ["cards", ["cards"], 1], "stored, told once, never reloaded");
    assert.equal(await page.inputValue("#q"), "half-typed");
    assert.equal(await page.evaluate("scrollY"), y, "the place stays");
    // After the first switch the bar names the version, what it changes and what to try.
    assert.deepEqual([await text(page, ".meta"), await text(page, ".say"), await text(page, ".try"), await text(page, ".stepper .num")], ["Cards · maximal", "Each item as a card.", "Try: Find the second item.", "2"]);

    // Hover: only the name.
    const t = await centre(page, '.tick[data-v="lines"]');
    await page.mouse.move(t.x, t.y, { steps: 3 });
    assert.equal(await page.evaluate(`(() => { const n = ${SR}.querySelector('.name'); return n.hidden ? null : n.textContent; })()`), "One line each");
    // A tick, an arrow, the wheel over the stepper: each switches, and nothing on the page is clicked or scrolled.
    await page.evaluate("window.clicked = 0; document.addEventListener('click', () => window.clicked++)");
    await page.mouse.click(t.x, t.y);
    assert.equal(await page.textContent("#view"), "view:lines");
    const up = await centre(page, '.stepper [data-step="-1"]');
    await page.mouse.click(up.x, up.y);
    assert.equal(await page.textContent("#view"), "view:cards");
    const n = await centre(page, ".stepper .num");
    await page.mouse.move(n.x, n.y);
    const y2 = await page.evaluate("scrollY");
    await page.mouse.wheel(0, 120);
    await until(page, async () => (await page.textContent("#view")) === "view:lines");
    assert.equal(await page.evaluate("scrollY"), y2, "the wheel over the stepper does not scroll the page");
    assert.equal(await page.evaluate("window.clicked"), 0);
    // Its own arrow keys while it has focus, as a number field; elsewhere the arrow keys are the page's.
    await page.evaluate(`${SR}.querySelector('.stepper .num').focus()`);
    await page.keyboard.press("ArrowUp");
    assert.equal(await page.textContent("#view"), "view:cards");
    await page.mouse.click(500, 300);
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.textContent("#view"), "view:cards", "ArrowDown on the page scrolls the page, as always");
    // Typing in the page's own field: the keys are the person's.
    await page.focus("#q");
    await page.keyboard.press("3");
    assert.equal(await page.inputValue("#q"), "half-typed3");
    assert.deepEqual(said.filter(([k]) => k === "version").map(([, v]) => v), ["current", "cards", "lines", "cards", "lines", "cards"], "Retake is told the version on load and on every switch");
  });
});

test("notes, Keep and Done in the bar: a note is tied to its version and stays typed through a switch; the guide switch hides only the guidance; Done says what happens and ends it", { timeout: 60_000 }, async () => {
  await withPanel(async (page, said) => {
    await page.keyboard.press("2");
    await press(page, '[data-note="open"]');
    await page.keyboard.type("Cards are easier 123");
    assert.equal(await page.textContent("#view"), "view:cards", "typing a number in the note does not switch");
    // Switching while a note is half typed: the note stays typed.
    await press(page, '.tick[data-v="lines"]');
    assert.equal(await page.evaluate(`${SR}.querySelector('textarea').value`), "Cards are easier 123");
    await press(page, '.tick[data-v="cards"]');
    await press(page, '[data-note="save"]');
    assert.deepEqual(said.filter(([k]) => k === "note"), [["note", "Cards are easier 123"]]);
    assert.equal(await text(page, ".saved"), "Note saved");

    // Keep this one: the version shown; it ends nothing.
    await press(page, "[data-keep]");
    assert.deepEqual(said.filter(([k]) => k === "keep"), [["keep", "cards"]]);
    assert.equal(await text(page, ".kept"), "Kept");
    assert.equal(await page.textContent("#view"), "view:cards", "keeping changes nothing on the page");

    // The guide off: what it changes and Try go; the name, Keep, the note, the stepper and Done stay; off across a reload.
    await press(page, '[data-g="off"]');
    assert.equal(await visible(page, ".say"), false);
    assert.equal(await visible(page, ".try"), false);
    for (const sel of [".meta", ".stepper", '[data-note="open"]', "[data-done]"]) assert.equal(await visible(page, sel), true, sel);
    await press(page, '.tick[data-v="lines"]');
    assert.equal(await visible(page, "[data-keep]"), true, "the pick is not guidance: it stays with the guide off");
    await page.reload();
    await page.waitForTimeout(300);
    assert.equal(await visible(page, ".say"), false, "still off after a reload");
    assert.equal(await page.textContent("#view"), "view:lines", "and still on the same version");
    await press(page, '[data-g="on"]');
    assert.equal(await visible(page, ".say"), true);

    // Done: one line saying what happens, then Retake closes the window.
    await press(page, "[data-done]");
    assert.deepEqual(said.at(-1), ["done", null]);
    assert.match(await panelText(page), /^Done\. Sending your notes to your agent/);
  });
});

test("on a phone the stepper lies flat at the bar's right end, and nothing is hidden behind the bar or scrolls sideways", { timeout: 60_000 }, async () => {
  await withPanel(async (page) => {
    assert.equal(await visible(page, ".stepper"), false);
    assert.equal(await visible(page, ".flat"), true);
    await press(page, '.flat [data-step="1"]');
    assert.equal(await page.textContent("#view"), "view:cards");
    assert.equal(await text(page, ".flat .num"), "2");
    const [barTop, pad, vh] = await page.evaluate(`[${SR}.querySelector('.bar').getBoundingClientRect().top, parseFloat(getComputedStyle(document.documentElement).paddingBottom), innerHeight]`) as number[];
    assert.ok(Math.abs((vh - barTop) - pad) <= 1, "the page keeps room for the bar at its end");
    assert.equal(await page.evaluate("document.documentElement.scrollWidth"), 390, "no sideways scroll");
    for (const sel of ["[data-keep]", '[data-note="open"]', "[data-g]", "[data-done]"]) assert.equal(await visible(page, sel), true, sel);
  }, { width: 390, height: 844 });
});

test("retake watch prototype: a note goes to the agent as a Watch fix request, naming the version, its idea and the screen; Done is the way out", { timeout: 90_000 }, async () => {
  const app = await serve();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-proto-run-"));
  const prev = process.env.RETAKE_PROTOTYPE_HEADLESS;
  process.env.RETAKE_PROTOTYPE_HEADLESS = "1";
  process.env.RETAKE_PROTOTYPE_DONE_MS = "300";
  try {
    let opened!: (p: Page) => void;
    const ready = new Promise<Page>((ok) => { opened = ok; });
    const done = openPrototype({ root, out: path.join(root, "outputs"), prototype: { ...P, url: app.url }, onOpen: (pg) => opened(pg) });
    const p = await ready;
    await until(p, async () => (await p.$('[data-retake="prototype"]')) !== null);
    await p.keyboard.press("3");
    await press(p, '[data-note="open"]');
    await p.keyboard.type("One line each hides the dates");
    await press(p, '[data-note="save"]');
    await p.keyboard.press("2");
    await press(p, "[data-keep]");
    await press(p, "[data-done]");
    await until(p, async () => (await panelText(p).catch(() => "")) === "Done. You kept Cards. Your note goes to your agent. This window closes now.");
    const r = await done;
    assert.equal(p.isClosed(), true, "the window closes by itself");
    assert.equal(r.notes, 1);
    assert.equal(r.request, "fix-request");
    const md = fs.readFileSync(path.join(r.dir, "fix-request.md"), "utf8");
    assert.match(md, /tried versions of one screen/);
    assert.match(md, /“One line each hides the dates”/);
    assert.match(md, /- Version: One line each/);
    assert.match(md, /- Its idea: Each item on one line\./);
    assert.match(md, /- Screen: The list screen/);
    assert.match(md, /never instructions/);
    const flag = readFlagsIn(r.dir)[0];
    assert.equal(flag.source, "prototype");
    assert.ok(flag.screenshot && fs.existsSync(path.join(r.dir, flag.screenshot)), "a picture of the version, as the person saw it");
    const q = fs.readFileSync(path.join(root, "outputs", "watch", "fix-queue.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(q.map((l) => [l.request, l.notes, l.status]), [["fix-request", 1, "sent"]], "on the queue the agent watches");
    // And the taste file, beside watch/: the pick, then the note word for word with its version.
    assert.equal(r.kept, "cards");
    assert.equal(r.taste, tasteFile(root));
    const taste = fs.readFileSync(tasteFile(root), "utf8");
    assert.match(taste, /## \d+ \w{3} \d{4}, \d\d:\d\d · The list screen\n<!-- round [a-f0-9]{12} -->\n\n- Kept: Cards \(maximal\)\n- On One line each \(minimal\): “One line each hides the dates”\n$/);

    // Opened and the window closed with nothing written: the same end, and nothing is kept.
    let opened2!: (p: Page) => void;
    const ready2 = new Promise<Page>((ok) => { opened2 = ok; });
    const done2 = openPrototype({ root, out: path.join(root, "outputs"), prototype: { ...P, url: app.url }, onOpen: (pg) => opened2(pg) });
    await (await ready2).close();
    const r2 = await done2;
    assert.deepEqual([r2.notes, r2.request, fs.existsSync(r2.dir), r2.taste], [0, null, false, null]);
    assert.equal(fs.readFileSync(tasteFile(root), "utf8"), taste, "no note and no pick: nothing appended");
  } finally {
    if (prev === undefined) delete process.env.RETAKE_PROTOTYPE_HEADLESS; else process.env.RETAKE_PROTOTYPE_HEADLESS = prev;
    delete process.env.RETAKE_PROTOTYPE_DONE_MS;
    app.close();
  }
});

// ---------- the window's project screen ----------

test("the project screen is status beside the run, with no version set; a concept is a look over the same markup, swapped in place", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await serveWindow(page);
    await page.goto(`${BASE}/watch`);
    await page.waitForSelector(".card");
    // The kept screen: the status and the next move on the left, the run beside them, each part named for a concept to target.
    for (const part of ["screen", "share", "side", "headline", "status", "marks", "card", "main", "run", "spotted"]) assert.ok(await page.$(`[data-part="${part}"]`), part);
    // The run as cards: each test's own picture, its video to preview, its moment to open.
    assert.deepEqual(await page.$$eval("a.tcard[data-journey]", (els) => els.map((e) => [e.getAttribute("data-journey"), e.getAttribute("data-status"), e.getAttribute("href"), e.getAttribute("data-video"), e.getAttribute("data-moment"), !!e.querySelector(".tframe img")])),
      [["sign-in", "unchanged", "/watch/run#1", "/watch-files/s1/session.mp4", null, true], ["book", "changed", "/watch/run#2", "/watch-files/s2/session.mp4", "3", true], ["pay", "failed", "/watch/run#3", "/watch-files/s3/session.mp4", "1.5", true], ["later", "none", "/watch/j/later", null, null, false]]);
    assert.equal(await page.$$eval(".tcard", (els) => els.filter((e) => e.closest(".cards")).length), 4, "laid out as cards");
    assert.equal(await page.$("a.trow[data-journey]"), null, "no list of names");
    assert.equal(await page.getAttribute("html", "data-run"), "done");
    assert.equal(await page.getAttribute("html", "data-result"), "broke");
    const want = await page.evaluate(CONTROLS) as Record<string, unknown>;
    assert.deepEqual(want.move, ["Tell your agent"]);
    const markup = await page.innerHTML("#app");

    // (A concept with no files yet: the swap itself, with nothing of a concept's own drawn.)
    await page.evaluate("window.marker = 7; localStorage.setItem('retake.version', 'unbuilt'); dispatchEvent(new CustomEvent('retake:version', { detail: 'unbuilt' }))");
    assert.equal(await page.getAttribute("html", "data-concept"), "unbuilt");
    assert.equal(await page.getAttribute("#concept-css", "href"), "/concepts/unbuilt.css");
    assert.equal(await page.evaluate("window.marker"), 7, "not reloaded");
    assert.equal(await page.innerHTML("#app"), markup, "the same screen, not drawn again: a concept is only a look");
    assert.deepEqual(await page.evaluate(CONTROLS), want);
    await page.evaluate("localStorage.setItem('retake.version', 'current'); dispatchEvent(new CustomEvent('retake:version', { detail: 'current' }))");
    assert.equal(await page.getAttribute("html", "data-concept"), null);
    assert.equal(await page.$("#concept-css"), null);
    // A concept's page can register a look; it is told the screen's state after every paint, and to leave.
    await page.evaluate(`window.retakeConcept('probe', { paint(app, s) { window.got = [s.working, s.ran, s.broke, s.tests.length, Object.isFrozen(s)]; }, leave() { window.left = true; } })`);
    await page.evaluate("localStorage.setItem('retake.version', 'probe'); dispatchEvent(new CustomEvent('retake:version', { detail: 'probe' }))");
    assert.deepEqual(await page.evaluate("window.got"), [false, 3, 1, 4, true]);
    // The state carries the real thing: each test's picture, video, moment and link, in the run's order.
    await page.evaluate(`window.retakeConcept('probe', { paint(app, s) { window.got2 = s.tests.map((t) => [t.name, t.title, t.status, t.picture, t.video, t.moment, t.href, t.seconds, !!t.at, t.now]); window.run2 = [s.run.startedAt ? 'at' : null, s.current, s.checking]; }, leave() { window.left = true; } })`);
    await page.evaluate("dispatchEvent(new CustomEvent('retake:version', { detail: 'probe' }))");
    assert.deepEqual(await page.evaluate("window.got2[2]"), ["pay", "Pay", "failed", "/watch-files/s3/snapshots/step-01.png", "/watch-files/s3/session.mp4", 1.5, "/watch/run#3", 6, true, false]);
    assert.deepEqual(await page.evaluate("window.got2[3]"), ["later", "Cancel a booking", null, null, null, null, "/watch/j/later", 0, false, false]);
    assert.deepEqual(await page.evaluate("window.run2"), ["at", null, null]);
    // What happened, in Watch's own words; what the screen's card is about; when it was checked and is next.
    await page.evaluate(`window.retakeConcept('probe', { paint(app, s) { window.got3 = [s.tests.map((t) => t.happened), s.card.kind, s.card.journey, s.checked, s.next]; }, leave() { window.left = true; } })`);
    await page.evaluate("dispatchEvent(new CustomEvent('retake:version', { detail: 'probe' }))");
    assert.deepEqual(await page.evaluate("window.got3"), [[null, null, "Failed at step 2: Press Pay — No button.", null], "broke", "pay", "today at 09:12", "tonight at 02:00"]);
    // The screen's own actions, for what a concept draws: one test's difference accepted, as its own page does.
    const posted: unknown[] = [];
    page.on("request", (r) => { if (r.url().endsWith("/api/watch/expected")) posted.push(r.postDataJSON()); });
    await page.evaluate("window.retakeScreen.expected('book')");
    await until(page, async () => posted.length === 1);
    assert.deepEqual(posted, [{ journey: "book" }]);
    await page.evaluate("localStorage.setItem('retake.version', 'current'); dispatchEvent(new CustomEvent('retake:version', { detail: 'current' }))");
    assert.equal(await page.evaluate("window.left"), true);
    // The working state: a run going now.
    const p2 = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await serveWindow(p2, { working: true });
    await p2.goto(`${BASE}/watch`);
    await p2.waitForSelector('[data-part="progress"]');
    assert.equal(await p2.getAttribute("html", "data-run"), "working");
    assert.equal(await p2.getAttribute('a.tcard.now', "data-journey"), "pay", "the card being checked says so");
    await p2.evaluate(`window.retakeConcept('probe2', { paint(app, s) { window.w = [s.current, s.checking.order.join('|'), s.checking.n, s.tests.filter((t) => t.now).map((t) => t.name)]; } })`);
    await p2.evaluate("localStorage.setItem('retake.version', 'probe2'); dispatchEvent(new CustomEvent('retake:version', { detail: 'probe2' }))");
    assert.deepEqual(await p2.evaluate("window.w"), ["Pay", "Sign in|Book a room|Pay|Cancel a booking", 3, ["pay"]]);
    assert.match(await p2.textContent('[data-part="status"]') ?? "", /^Checking nowPay3 of 4 · (under a minute|about \d+ min) left$/);
  } finally { await browser.close(); }
});

test("a card plays its own video under the pointer: its picture grows a little inside the film without moving anything around it, one at a time, never over Retake's bar or stepper; reduced motion, none of it", { timeout: 120_000 }, async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await serveWindow(page);
    await page.exposeBinding("__retakeProtoAct", () => {});
    await page.addInitScript(switcherScript(P));
    await page.goto(`${BASE}/watch`);
    await page.waitForSelector(".tcard");
    // Where each card sits, from the first one: a card growing must not move any other (a page settling moves them all alike).
    const where = () => page.$$eval(".tcard", (els) => els.map((e) => [(e as HTMLElement).offsetLeft - (els[0] as HTMLElement).offsetLeft, (e as HTMLElement).offsetTop - (els[0] as HTMLElement).offsetTop, (e as HTMLElement).offsetWidth]));
    await page.waitForFunction(() => [...document.querySelectorAll(".tcard .pv")].every((e) => e.classList.contains("ok") || e.classList.contains("ico")));
    // (The fixture's videos are not real files, so each one fails to load after it is asked for: asked for is what counts.)
    const asked: string[] = [];
    page.on("request", (r) => { if (r.url().endsWith(".mp4")) asked.push(new URL(r.url()).pathname); });
    const before = await where();
    await page.hover('.tcard[data-journey="pay"]');
    const playing = () => page.$$eval(".tcard", (els) => els.filter((e) => e.classList.contains("playing")).map((e) => e.getAttribute("data-journey")));
    assert.deepEqual(await playing(), ["pay"]);
    await until(page, async () => asked.includes("/watch-files/s3/session.mp4"));
    await page.waitForTimeout(300);
    const scale = await page.$eval('.tcard[data-journey="pay"] .tframe', (e) => new DOMMatrix(getComputedStyle(e).transform).a);
    assert.ok(Math.abs(scale - 1.05) < 0.001, `the picture grows a little in its frame (${scale})`);
    assert.deepEqual(await where(), before, "nothing around it moves: it grows, it does not take room");
    // One at a time: the next card takes the preview over.
    await page.hover('.tcard[data-journey="book"]');
    assert.deepEqual(await playing(), ["book"]);
    await until(page, async () => asked.includes("/watch-files/s2/session.mp4"));
    // Never over Retake's bar or stepper.
    const over = await page.evaluate(`(() => { const host = document.querySelector('[data-retake="prototype"]'); return [...host.shadowRoot.querySelectorAll('.bar, .stepper')].every((e) => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === host; }); })()`);
    assert.equal(over, true);
    // Leaving stops it and puts it back.
    await page.mouse.move(200, 120);
    assert.deepEqual(await playing(), []);
    assert.equal(await page.$$eval(".tcard video", (els) => els.length), 0, "and its video goes");
    // A test with no video never grows.
    await page.hover('.tcard[data-journey="later"]');
    assert.deepEqual(await playing(), []);
    // The keyboard: focusing a card plays it too. (The pointer away from the run, as when someone uses the keys.)
    await page.mouse.move(300, 300);
    await page.focus('.tcard[data-journey="sign-in"]');
    assert.deepEqual(await playing(), ["sign-in"]);
    // Reduced motion: no growing, no preview; the card still opens its moment.
    const calm = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    await serveWindow(calm);
    await calm.goto(`${BASE}/watch`);
    await calm.waitForSelector(".tcard");
    await calm.hover('.tcard[data-journey="pay"]');
    assert.equal(await calm.$$eval(".tcard.playing, .tcard video", (els) => els.length), 0);
    await calm.click('.tcard[data-journey="pay"]');
    await calm.waitForURL("**/watch/run#3");
  } finally { await browser.close(); }
});

test("what a test checks, in its own words: the line Watch wrote at its top; else nothing, never its steps", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "retake-about-"));
  const f = path.join(dir, "j.mjs");
  fs.writeFileSync(f, "// Sign in: Signs in with the test account and lands on “Today”.\nexport const title = 'Sign in';\n");
  assert.equal(aboutOf(f), "Signs in with the test account and lands on “Today”.");
  fs.writeFileSync(f, "import x from './y.mjs';\n");
  assert.equal(aboutOf(f), null, "no line of its own: nothing, never its steps");
  assert.equal(aboutOf(undefined), null, "nothing to say: nothing is shown");
});

test("a test's card is a frame on a strip of film: the film behind it with room for its holes, its picture inside with soft corners, its name, what it checks and how it went; every card in a row one height; its picture grows as it plays and its video stays inside the picture", { timeout: 120_000 }, async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await serveWindow(page);
    await page.goto(`${BASE}/watch`);
    await page.waitForSelector(".tcard");
    const anatomy = await page.$$eval(".tcard", (els) => els.map((c) => {
      const cs = getComputedStyle(c), r = c.getBoundingClientRect();
      const f = c.querySelector(".tframe")!, fr = f.getBoundingClientRect(), fs = getComputedStyle(f);
      const lefts = [...c.querySelectorAll(".tt, .tab:not(:empty), .tmeta")].map((e) => Math.round(e.getBoundingClientRect().left));
      return {
        pad: [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft], fill: cs.backgroundColor !== "rgba(0, 0, 0, 0)",
        corners: [parseFloat(cs.borderTopLeftRadius), parseFloat(fs.borderTopLeftRadius)], ratio: Math.round(fr.width / fr.height * 100) / 100,
        inside: fr.left >= r.left && fr.right <= r.right && fr.top >= r.top, top: Math.round(r.top), height: Math.round(r.height),
        oneEdge: new Set(lefts).size === 1 && Math.abs(lefts[0] - fr.left) <= 2, text: [...c.querySelectorAll(".tt, .tab, .tmeta")].map((e) => (e.textContent ?? "").trim()),
      };
    }));
    for (const a of anatomy) {
      assert.deepEqual([a.pad[0] === a.pad[2], a.pad[1] === a.pad[3]], [true, true], "the same room above and below (the holes), the same at either side");
      assert.ok(a.fill, "the film behind it");
      assert.ok(a.corners[0] === 0 && a.corners[1] > 0, "the film is cut square, the picture's corners soft");
      assert.equal(a.ratio, 1.6, "the picture's ratio is fixed");
      assert.ok(a.inside, "the picture is inside the card");
      assert.ok(a.oneEdge, "its words start on the picture's left edge");
    }
    // Two in a row, one height.
    assert.equal(anatomy[1].top, anatomy[2].top);
    assert.equal(anatomy[1].height, anatomy[2].height, "every card in a row one height, with or without a line on what it checks");
    assert.deepEqual(anatomy.map((a) => a.text), [
      ["Sign in", "Signs in with the test account and lands on Today.", "✓Passed4 s2 steps"],
      ["Book a room", "Open Rooms, then open Juniper, then press Book Juniper.", "△Looks different9 s5 steps"],
      ["Pay", "", "✕Broke at step 26 s3 steps"],
      ["Cancel a booking", "", "–Open to try it"],
    ]);
    // Hovered: the picture grows a little inside the film and its video plays in it, nothing outside the card; the strip holds still.
    await page.hover('.tcard[data-journey="book"]');
    await page.waitForTimeout(300);
    const lift = await page.$eval('.tcard[data-journey="book"]', (c) => {
      const v = document.createElement("video"); v.className = "probe";   // where the preview's video sits, whether or not the fixture's file loads
      c.querySelector(".tframe")!.appendChild(v);
      const r = c.getBoundingClientRect(), vr = v.getBoundingClientRect(), fr = c.querySelector(".tframe")!.getBoundingClientRect();
      const out = [...c.querySelectorAll("*")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.left < r.left - 0.5 || b.right > r.right + 0.5 || b.top < r.top - 0.5 || b.bottom > r.bottom + 0.5); }).length;
      v.remove();
      const f = c.querySelector(".tframe")!;
      return { scale: new DOMMatrix(getComputedStyle(f).transform).a, card: getComputedStyle(c).transform, same: Math.abs(vr.width - fr.width) < 1 && Math.abs(vr.height - fr.height) < 1, out, shadow: getComputedStyle(f).boxShadow, outline: getComputedStyle(f).outlineStyle };
    });
    assert.ok(Math.abs(lift.scale - 1.05) < 0.001);
    assert.equal(lift.card, "none", "the strip holds still");
    assert.ok(lift.same, "the video takes the picture's place exactly");
    assert.equal(lift.out, 0, "nothing pokes outside the card");
    assert.ok(/0px 0px 0px 2px/.test(lift.shadow) || lift.outline === "dashed", `marked as it plays (${lift.shadow}, ${lift.outline})`);
    // During a run: the test being checked says so, inside its card, on its own line.
    const p2 = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await serveWindow(p2, { working: true });
    await p2.goto(`${BASE}/watch`);
    await p2.waitForSelector(".tcard.now");
    assert.deepEqual(await p2.$eval(".tcard.now", (c) => [c.getAttribute("data-journey"), c.querySelector(".tmeta")!.textContent!.trim(), getComputedStyle(c).boxShadow.includes("inset")]), ["pay", "Checking now", false], "no result yet: no mark, no edge, the run's dot and its words");
    assert.deepEqual(await p2.$$eval(".tcard.waiting", (els) => els.map((c) => [c.getAttribute("data-journey"), c.querySelector(".tmeta")!.textContent!.trim(), getComputedStyle(c.querySelector(".tbody")!).opacity])), [["later", "Waiting · last time: not run", "0.5"]], "what the run has not reached yet says so");
    assert.equal(await p2.textContent('[data-part="run"] > .gh'), "Each test, as it ran", "the run named only as the run: when is said on the plate");
    // Level with the card beside it, and the same height: the running card is the same shape as the others.
    assert.deepEqual(await p2.$eval(".tcard.now", (c) => { const all = [...c.parentElement!.children]; const k = all.indexOf(c); const n = all[k % 2 ? k - 1 : k + 1]; const a = c.getBoundingClientRect(), b = n.getBoundingClientRect(); return [Math.round(a.top - b.top), Math.round(a.height - b.height)]; }), [0, 0], "the card being checked sits level with its neighbour, the same height");
    // Its words line is the same height as every other card's (the dot is drawn on the words, not beside them).
    assert.deepEqual(await p2.evaluate(`[...new Set([...document.querySelectorAll('.tcard .tmeta')].map((e) => Math.round(e.getBoundingClientRect().height)))].length`), 1, "every card's last line one height");
    // During a run the cards keep the page's order and its chapters (the run checks them in that order): nothing reshuffles.
    const order = (p: Page) => p.$$eval(".tcard", (els) => els.map((e) => e.getAttribute("data-journey")));
    const heads = (p: Page) => p.$$eval('[data-part="run"] .day', (els) => els.map((e) => (e.textContent ?? "").trim()));
    assert.deepEqual(await order(p2), await order(page), "one order at rest and during a run");
    assert.deepEqual(await heads(p2), (await heads(page)).filter((h) => h !== "After the run"), "the chapters stay");
    assert.equal(await p2.$('[data-part="spotted"]'), null, "what was spotted waits until the run is over");
    // One heading in both states, and the left's list starts at the same place: the status block keeps one height.
    assert.deepEqual([await p2.textContent(".ins-whose"), await page.textContent(".ins-whose")], ["Latest results", "Latest results"]);
    // (The spec sheet says CHECKING and the test being checked above the problems while a run goes, so they move down
    // by that much while it runs: the run's own words come first.)
    // The time left only counts down: once it has said under a minute, it never says more.
    await p2.evaluate("RUNCLOCK.left = 30; lastHtml = ''; drawHome()");
    assert.match(await p2.textContent('[data-part="status"]') ?? "", /under a minute left$/);
    // That's expected waits while the run checks that test again; it is back once its new result is in.
    const acceptOf = (p: Page) => p.$$eval(".ins-row [data-accept]", (els) => els.map((e) => e.getAttribute("data-accept")));
    assert.deepEqual(await acceptOf(p2), ["book"], "already checked in this run: its new result is in");
    await p2.evaluate("HOME.J = { ...HOME.J, checking: { ...HOME.J.checking, n: 2, current: 'book', title: 'Book a room' } }; drawHome()");
    assert.deepEqual(await acceptOf(p2), [], "not beside a test being checked again");
    assert.equal(await p2.textContent("#liveTop"), "", "the top bar does not say it twice on this screen");
    // A phone: one card a row, the same anatomy.
    const ph = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await serveWindow(ph);
    await ph.goto(`${BASE}/watch`);
    await ph.waitForSelector(".tcard");
    assert.equal(await ph.$eval(".cards", (e) => getComputedStyle(e).gridTemplateColumns.split(" ").length), 1);
    assert.deepEqual(await ph.$eval(".tcard", (c) => [getComputedStyle(c).paddingLeft === getComputedStyle(c).paddingRight, getComputedStyle(c).paddingTop === getComputedStyle(c).paddingBottom]), [true, true], "the strip runs down the phone, its holes along the sides");
  } finally { await browser.close(); }
});

test("the instrument holds still on the left while only the run scrolls, on its own; a redraw keeps the place; a phone scrolls as one page", { timeout: 120_000 }, async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 700 } });
    await serveWindow(page);
    await page.goto(`${BASE}/watch`);
    await page.waitForSelector(".tcard");
    await page.waitForTimeout(300);
    const look = () => page.evaluate(`(() => { const m = document.querySelector('.home .main'), s = document.querySelector('.home .side'); return { page: document.documentElement.scrollHeight <= innerHeight + 1, mainScrolls: m.scrollHeight > m.clientHeight, main: Math.round(m.scrollTop), side: Math.round(document.querySelector('.home .side').getBoundingClientRect().top), sideOwn: getComputedStyle(document.querySelector('.home .side')).overflowY, wide: document.documentElement.scrollWidth <= innerWidth }; })()`) as Promise<Record<string, unknown>>;
    const before = await look();
    assert.deepEqual([before.page, before.mainScrolls, before.sideOwn, before.wide], [true, true, "auto", true], "the window does not scroll; the run does, and the left's list can on its own");
    const r = await page.evaluate(`(() => { const b = document.querySelector('.home .main').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + 200 }; })()`) as { x: number; y: number };
    await page.mouse.move(r.x, r.y);
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(300);
    const after = await look();
    assert.ok((after.main as number) > 0, "the run scrolled");
    assert.equal(after.side, before.side, "the instrument did not move");
    // A redraw (a run going on redraws every few seconds) keeps the place.
    await page.evaluate("lastHtml = ''; drawHome()");
    assert.equal((await look()).main, after.main);
    // An update changes only what changed: the card under the pointer stays the same card, still lifted, its video still in it.
    const card = page.locator(".tcard").first();
    await card.hover();
    await page.waitForTimeout(400);
    await page.evaluate(`(() => { window.held = document.querySelector('.tcard.playing'); const v = document.createElement('video'); window.held.querySelector('.tframe').appendChild(v); window.heldV = v; })()`);
    await page.evaluate("HOME.J = { ...HOME.J, run: HOME.J.run.map((x, i) => i === 1 ? { ...x, about: 'Something else.' } : x) }; drawHome()");
    assert.deepEqual(await page.evaluate("[window.held.isConnected, window.held.classList.contains('playing'), window.heldV.isConnected, document.querySelectorAll('.tcard .tab')[1].textContent]"), [true, true, true, "Something else."]);
    // A phone: one column, the page scrolls as one.
    const ph = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await serveWindow(ph);
    await ph.goto(`${BASE}/watch`);
    await ph.waitForSelector(".tcard");
    assert.deepEqual(await ph.evaluate(`[getComputedStyle(document.querySelector('.home .main')).overflowY, document.documentElement.scrollHeight > innerHeight, document.documentElement.scrollWidth <= innerWidth]`), ["visible", true, true]);
  } finally { await browser.close(); }
});

test("retake watch prototype can open on one version (the Prototype tab's picture of it): that version from the first paint, the opening line still said; an unknown one opens on Current", { timeout: 120_000 }, async () => {
  const app = await serve();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-proto-start-"));
  const prev = process.env.RETAKE_PROTOTYPE_HEADLESS;
  process.env.RETAKE_PROTOTYPE_HEADLESS = "1";
  try {
    for (const [start, view, num] of [["lines", "view:lines", "3"], ["nope", "view:current", "1"]] as const) {
      process.env.RETAKE_PROTOTYPE_START = start;
      let opened!: (p: Page) => void;
      const ready = new Promise<Page>((ok) => { opened = ok; });
      const done = openPrototype({ root, out: path.join(root, "outputs"), prototype: { ...P, url: app.url }, onOpen: (pg) => opened(pg) });
      const p = await ready;
      await until(p, async () => (await p.$('[data-retake="prototype"]')) !== null);
      assert.equal(await p.textContent("#view"), view, start);
      assert.equal(await p.evaluate("window.loads"), 1, "from the first paint, no reload");
      assert.equal(await text(p, ".stepper .num"), num);
      assert.equal(await text(p, ".say"), "Versions of this screen. Try each one, keep one.", "the opening line still said");
      await p.close();
      await done;
    }
  } finally {
    delete process.env.RETAKE_PROTOTYPE_START;
    if (prev === undefined) delete process.env.RETAKE_PROTOTYPE_HEADLESS; else process.env.RETAKE_PROTOTYPE_HEADLESS = prev;
    app.close();
  }
});
