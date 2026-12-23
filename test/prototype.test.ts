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
import { doneWords, loadPrototype, OPENING, parsePrototype, switchLogic, versionLabel, type Prototype } from "../src/prototype/versions.js";
import { switcherScript } from "../src/prototype/switcher.js";
import { openPrototype } from "../src/prototype/open.js";
import { readFlagsIn } from "../src/watch/session.js";
import { appendTaste, tasteEntry, tasteFile } from "../src/prototype/taste.js";
import { BASE, CONTROLS, serveWindow } from "./prototype-window.js";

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
  assert.equal(OPENING, "Versions of this screen. Try each one, keep one.");
  assert.match(doneWords(2), /^Done\. Your 2 notes go to your agent\./);
  assert.match(doneWords(1), /^Done\. Your note goes to your agent\./);
  assert.match(doneWords(0), /nothing is kept/);
});

test("taste memory: one entry per session, the person's words as written, each with its version and place on the spectrum, and the pick; nothing when there is neither", () => {
  const at = new Date(2026, 11, 23, 14, 5);
  assert.equal(tasteEntry(P, { at, notes: [], kept: null }), null, "no note and no pick: nothing is written");
  const e = tasteEntry(P, { at, kept: "cards", notes: [{ version: "lines", words: "Too thin to scan" }, { version: "cards", words: "Easy to find things,\nlike a shelf" }, { version: "current", words: "Fine as it is?" }] })!;
  assert.equal(e, [
    "## 23 Dec 2026, 14:05 · The list screen", "",
    "- Kept: Cards (maximal) — “Easy to find things, like a shelf”",
    "- On One line each (minimal): “Too thin to scan”",
    "- On Current: “Fine as it is?”", "",
  ].join("\n"));
  assert.equal(tasteEntry(P, { at, kept: "lines", notes: [] }), "## 23 Dec 2026, 14:05 · The list screen\n\n- Kept: One line each (minimal)\n", "a pick with no words is the pick alone");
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
const rows = (p: Page) => p.evaluate(`[...${SR}.querySelectorAll('.row')].map((r) => [r.querySelector('.nm').textContent, r.querySelector('.sp').textContent, r.classList.contains('on')])`) as Promise<[string, string, boolean][]>;
const visible = (p: Page, sel: string) => p.evaluate(`(() => { const e = ${SR}.querySelector(${JSON.stringify(sel)}); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none'; })()`) as Promise<boolean>;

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

test("the panel: beside the page, never over it; says what this is; every version on its own line with its place on the spectrum, the shown one marked; switching redraws in place, keeping the scroll and typed text", { timeout: 60_000 }, async () => {
  await withPanel(async (page, said) => {
    assert.equal(await page.evaluate(`${SR}.querySelector('.what').textContent`), "Versions of this screen. Try each one, keep one.");
    assert.deepEqual(await rows(page), [["Current", "", true], ["Cards", "maximal", false], ["One line each", "minimal", false]]);
    // Its own column: the page narrows beside it, so nothing of the page is under it.
    const [panelLeft, pageRight] = await page.evaluate(`[${SR}.querySelector('.panel').getBoundingClientRect().left, document.getElementById('edge').getBoundingClientRect().right]`) as [number, number];
    assert.equal(panelLeft, 1120);
    assert.ok(pageRight <= panelLeft, `the page ends at ${pageRight}, the panel starts at ${panelLeft}`);
    assert.equal(await page.evaluate("document.documentElement.scrollWidth"), 1440, "no sideways scroll");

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
    assert.deepEqual((await rows(page)).map(([, , on]) => on), [false, true, false]);
    // Under the shown version only: what it changes and what to try.
    assert.match(await page.evaluate(`${SR}.querySelector('.row.on').textContent`) as string, /Each item as a card\.Try: Find the second item\.Keep this oneLeave a note/);
    // Clicking a name switches, and nothing on the page is clicked.
    await page.evaluate("window.clicked = 0; document.addEventListener('click', () => window.clicked++)");
    await press(page, '[data-v="lines"]');
    assert.equal(await page.textContent("#view"), "view:lines");
    assert.equal(await page.evaluate("window.clicked"), 0);
    // Typing in the page's own field: the keys are the person's.
    await page.focus("#q");
    await page.keyboard.press("2");
    assert.equal(await page.inputValue("#q"), "half-typed2");
    assert.equal(await page.textContent("#view"), "view:lines");
    assert.deepEqual(said.filter(([k]) => k === "version").map(([, v]) => v), ["current", "cards", "lines"], "Retake is told the version on load and on every switch");
  });
});

test("notes in the panel: tied to the version, kept through a switch while typing; the guide switch hides only the guidance; Done says what happens and ends it", { timeout: 60_000 }, async () => {
  await withPanel(async (page, said) => {
    await press(page, '[data-v="cards"]');
    await press(page, '[data-note="open"]');
    await page.keyboard.type("Cards are easier 123");
    assert.equal(await page.textContent("#view"), "view:cards", "typing a number in the note does not switch");
    // Switching while a note is half typed: the note stays typed, under the new version.
    await press(page, '[data-v="lines"]');
    assert.equal(await page.evaluate(`${SR}.querySelector('textarea').value`), "Cards are easier 123");
    await press(page, '[data-v="cards"]');
    await press(page, '[data-note="save"]');
    assert.deepEqual(said.filter(([k]) => k === "note"), [["note", "Cards are easier 123"]]);
    assert.match(await panelText(page), /Note saved/);

    // Keep this one: the version shown, once; the list says which; it ends nothing.
    assert.equal(await visible(page, "[data-keep]"), true);
    await press(page, "[data-keep]");
    assert.deepEqual(said.filter(([k]) => k === "keep"), [["keep", "cards"]]);
    assert.match(await page.evaluate(`${SR}.querySelector('.row.on').textContent`) as string, /maximal · kept.*Kept/);
    assert.equal(await page.textContent("#view"), "view:cards", "keeping changes nothing on the page");

    // The guide off: what it changes and Try go; the list, the note and Done stay; off across a reload.
    await press(page, '[data-g="off"]');
    assert.equal(await visible(page, ".idea"), false);
    assert.equal(await visible(page, ".try"), false);
    for (const sel of ['[data-v="lines"]', '[data-note="open"]', "[data-done]"]) assert.equal(await visible(page, sel), true, sel);
    await press(page, '[data-v="lines"]');
    assert.equal(await visible(page, "[data-keep]"), true, "the pick is not guidance: it stays with the guide off");
    await press(page, '[data-v="cards"]');
    await page.reload();
    await page.waitForTimeout(300);
    assert.equal(await visible(page, ".idea"), false, "still off after a reload");
    assert.equal(await page.textContent("#view"), "view:cards", "and still on Cards");
    await press(page, '[data-g="on"]');
    assert.equal(await visible(page, ".idea"), true);

    // Done: one line saying what happens, then Retake closes the window.
    await press(page, "[data-done]");
    assert.deepEqual(said.at(-1), ["done", null]);
    assert.match(await panelText(page), /^Done\. Sending your notes to your agent/);
  });
});

test("on a phone the panel is a sheet along the bottom: the shown version, Change for the rest, and nothing hidden behind it", { timeout: 60_000 }, async () => {
  await withPanel(async (page) => {
    assert.deepEqual(await page.evaluate(`[...${SR}.querySelectorAll('.row')].filter((r) => r.getClientRects().length && getComputedStyle(r).display !== 'none').map((r) => r.querySelector('.nm').textContent)`), ["Current"]);
    assert.equal(await visible(page, ".row.on .chg"), true);
    await press(page, '[data-v="current"]');   // Change: the list opens
    assert.equal((await page.evaluate(`[...${SR}.querySelectorAll('.row')].filter((r) => getComputedStyle(r).display !== 'none').length`)), 3);
    await press(page, '[data-v="lines"]');
    assert.equal(await page.textContent("#view"), "view:lines");
    const [sheetTop, pad, vh] = await page.evaluate(`[${SR}.querySelector('.panel').getBoundingClientRect().top, parseFloat(getComputedStyle(document.documentElement).paddingBottom), innerHeight]`) as number[];
    assert.equal(Math.round(vh - sheetTop), Math.round(pad), "the page keeps room for the sheet at its end");
    assert.equal(await page.evaluate("document.documentElement.scrollWidth"), 390, "no sideways scroll");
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
    assert.match(taste, /## \d+ \w{3} \d{4}, \d\d:\d\d · The list screen\n\n- Kept: Cards \(maximal\)\n- On One line each \(minimal\): “One line each hides the dates”\n$/);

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
    assert.deepEqual(await page.$$eval("a.trow[data-journey]", (els) => els.map((e) => [e.getAttribute("data-journey"), e.getAttribute("data-status")])), [["sign-in", "unchanged"], ["book", "changed"], ["pay", "failed"], ["later", "none"]]);
    assert.equal(await page.getAttribute("html", "data-run"), "done");
    assert.equal(await page.getAttribute("html", "data-result"), "broke");
    const want = await page.evaluate(CONTROLS) as Record<string, unknown>;
    assert.deepEqual(want.move, ["Tell your agent"]);
    const markup = await page.innerHTML("#app");

    await page.evaluate("window.marker = 7; localStorage.setItem('retake.version', 'camera'); dispatchEvent(new CustomEvent('retake:version', { detail: 'camera' }))");
    assert.equal(await page.getAttribute("html", "data-concept"), "camera");
    assert.equal(await page.getAttribute("#concept-css", "href"), "/concepts/camera.css");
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
    await page.evaluate("localStorage.setItem('retake.version', 'current'); dispatchEvent(new CustomEvent('retake:version', { detail: 'current' }))");
    assert.equal(await page.evaluate("window.left"), true);
    // The working state: a run going now.
    const p2 = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await serveWindow(p2, { working: true });
    await p2.goto(`${BASE}/watch`);
    await p2.waitForSelector('[data-part="progress"]');
    assert.equal(await p2.getAttribute("html", "data-run"), "working");
    assert.match(await p2.textContent('[data-part="status"]') ?? "", /Checking now: 3 of 4, Pay/);
  } finally { await browser.close(); }
});
