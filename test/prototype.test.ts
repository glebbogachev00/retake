/* Retake Prototype: versions of one screen, switched in place. The switch is
   localStorage["retake.version"] and a `retake:version` event; the page
   redraws without reloading, so what the person typed and where they were
   stay. The guide is Watch's card, on by default, with one switch to turn it
   off; a note on it is tied to the version and goes out as a Watch fix request. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium, type Page, type Route } from "playwright";
import { cardFor, doneWords, loadPrototype, openingCard, parsePrototype, switchLogic, versionLabel, type Prototype } from "../src/prototype/versions.js";
import { switcherScript } from "../src/prototype/switcher.js";
import { openPrototype } from "../src/prototype/open.js";
import { startGuide } from "../src/watch/guide.js";
import { readFlagsIn } from "../src/watch/session.js";

const L = switchLogic();
const IDS = ["current", "a", "b"];

const P: Prototype = parsePrototype({
  screen: "The list screen", url: "http://x.test/",
  versions: {
    current: { idea: "The list as it is now.", try: "Look at the list." },
    a: { name: "Cards", idea: "Each item as a card.", try: "Find the second item." },
    b: { name: "One line each", idea: "Each item on one line.", try: "Count the items." },
  },
});

// ---------- the decisions ----------

test("a stored value is a version only when it names one; anything else is the current screen", () => {
  assert.equal(L.pick("a", IDS), "a");
  assert.equal(L.pick("b", IDS), "b");
  for (const raw of [null, undefined, "", "c", "A", "option-1", 2]) assert.equal(L.pick(raw, IDS), "current", String(raw));
  assert.equal(L.pick("b", ["current", "a"]), "current", "a version the file does not have is not shown");
});

test("keys 1, 2 and 3 pick the versions in order, never while typing, with a modifier, or held down", () => {
  assert.equal(L.forKey({ key: "1" }, IDS), "current");
  assert.equal(L.forKey({ key: "2" }, IDS), "a");
  assert.equal(L.forKey({ key: "3" }, IDS), "b");
  assert.equal(L.forKey({ key: "3" }, ["current", "a"]), null, "no third version, no third key");
  assert.equal(L.forKey({ key: "4" }, IDS), null);
  assert.equal(L.forKey({ key: "2", typing: true }, IDS), null, "typing a 2 into a field types a 2");
  assert.equal(L.forKey({ key: "2", mods: true }, IDS), null, "⌘2 is the browser's");
  assert.equal(L.forKey({ key: "2", repeat: true }, IDS), null);
});

test("a prototype file: versions named by their idea, at most three, current first; a bad one says what is wrong", () => {
  assert.deepEqual(P.versions.map((v) => [v.id, versionLabel(v)]), [["current", "Current"], ["a", "A · Cards"], ["b", "B · One line each"]]);
  assert.deepEqual(cardFor(P, "a"), { n: 2, label: "A · Cards", say: "Each item as a card.", hint: "Find the second item." });
  // The first second: what this is, and what to do here.
  const first = openingCard(P, "current");
  assert.equal(first.say, "Three versions of this screen. Try each one, then keep the one you like.");
  assert.match(first.label, /^The list screen · Current$/);
  assert.match(first.hint, /press Done/);
  assert.match(doneWords(2), /^Done\. Your 2 notes go to your agent\./);
  assert.match(doneWords(1), /^Done\. Your note goes to your agent\./);
  assert.match(doneWords(0), /nothing is kept/);
  const only = parsePrototype({ screen: "S", versions: { a: { name: "Cards", idea: "x" } } });
  assert.deepEqual(only.versions.map((v) => v.id), ["current", "a"], "the current screen is always one of them");
  assert.throws(() => parsePrototype({ screen: "S", versions: { a: { name: "Option 1", idea: "x" } } }), /by its idea/);
  assert.throws(() => parsePrototype({ screen: "S", versions: { a: { idea: "x" } } }), /needs a name/);
  assert.throws(() => parsePrototype({ screen: "S", versions: { a: { name: "Cards" } } }), /needs an idea/);
  assert.throws(() => parsePrototype({ screen: "S", versions: { a: { name: "x", idea: "x" }, c: { name: "y", idea: "y" } } }), /at most three/);
  assert.throws(() => parsePrototype({ screen: "S", versions: { current: {} } }), /no versions besides/);
  assert.throws(() => parsePrototype({ versions: {} }), /needs "screen"/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "retake-proto-"));
  const f = path.join(dir, "p.json");
  fs.writeFileSync(f, JSON.stringify({ screen: "S", versions: { a: { name: "Cards", idea: "x" } } }));
  assert.throws(() => loadPrototype(f), /needs "url"/);
  assert.equal(loadPrototype(f, "http://localhost:5000/x").url, "http://localhost:5000/x", "an address on the line wins");
});

// ---------- in a page ----------

/** A page that does what an app does: reads the name, picks the view, redraws on the event. */
const APP = `<!doctype html><html><body style="margin:0;font:16px system-ui">
<div style="height:1400px"><input id="q" style="margin:40px"><div id="view"></div></div>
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
const card = (p: Page) => p.evaluate(() => document.querySelector('[data-retake="guide"]')?.shadowRoot?.textContent ?? "");
const until = async (p: Page, fn: () => Promise<boolean>) => { for (let i = 0; i < 60; i++) { if (await fn()) return; await p.waitForTimeout(100); } throw new Error("timed out"); };

test("switching redraws in place: the event and the stored name change, the page is not reloaded, the scroll and typed text stay; a 2 typed in a field stays a 2", { timeout: 60_000 }, async () => {
  const app = await serve();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const said: string[] = [];
    await page.exposeBinding("__retakeProtoAct", (_s, k: string, a: string) => { if (k === "version") said.push(a); });
    await page.addInitScript(switcherScript(P));
    await page.goto(app.url);
    await page.fill("#q", "half-typed");
    await page.click("body", { position: { x: 700, y: 300 } });
    await page.mouse.wheel(0, 500);
    await until(page, async () => (await page.evaluate(() => scrollY)) > 0);
    const y = await page.evaluate(() => scrollY);

    await page.keyboard.press("2");
    assert.equal(await page.textContent("#view"), "view:a");
    assert.deepEqual(await page.evaluate(() => [localStorage.getItem("retake.version"), (window as unknown as { heard: string[] }).heard, (window as unknown as { loads: number }).loads]), ["a", ["a"], 1], "stored, told once, never reloaded");
    assert.equal(await page.inputValue("#q"), "half-typed");
    assert.equal(await page.evaluate(() => scrollY), y, "the place stays");
    await page.keyboard.press("3");
    await page.keyboard.press("1");
    assert.equal(await page.textContent("#view"), "view:current");

    // Typing in the page's own field: the keys are the person's.
    await page.focus("#q");
    await page.keyboard.press("2");
    assert.equal(await page.inputValue("#q"), "half-typed2");
    assert.equal(await page.textContent("#view"), "view:current");
    assert.deepEqual(said, ["current", "a", "b", "current"], "Retake is told the version on load and on every switch");

    // The strip, in words: every version by name, the one shown marked; its idea under the pointer.
    const strip = (sel: string) => page.evaluate((q) => [...document.querySelector('[data-retake="prototype"]')!.shadowRoot!.querySelectorAll(q)].map((b) => [(b.textContent ?? "").trim(), b.getAttribute("aria-pressed")]), sel);
    assert.deepEqual(await strip(".v"), [["Current", "true"], ["A · Cards", "false"], ["B · One line each", "false"]]);
    assert.deepEqual((await strip(".acts button")).map(([t]) => t), ["Turn the guide off", "Done"], "the guide's one switch, and the way out");
    assert.equal(await page.evaluate(() => document.querySelector('[data-retake="prototype"]')!.shadowRoot!.querySelector(".svg, svg, .mark")), null, "no logo as a control");
    const centre = (i: number) => page.evaluate((k) => { const r = document.querySelector('[data-retake="prototype"]')!.shadowRoot!.querySelectorAll(".v")[k].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, i);
    const tip = () => page.evaluate(() => { const t = document.querySelector('[data-retake="prototype"]')!.shadowRoot!.querySelector(".tip") as HTMLElement; return t.hidden ? null : t.textContent; });
    assert.equal(await tip(), null, "nothing over the page until the pointer is on a version");
    const b = await centre(2);
    await page.mouse.move(b.x, b.y, { steps: 3 });
    assert.equal(await tip(), "B · One line each · Each item on one line. (key 3)");
    // Clicking a name switches, and nothing on the page under it is clicked.
    await page.evaluate(() => { (window as unknown as { clicked: number }).clicked = 0; document.addEventListener("click", () => { (window as unknown as { clicked: number }).clicked++; }); });
    const a = await centre(1);
    await page.mouse.click(a.x, a.y);
    assert.equal(await page.textContent("#view"), "view:a");
    assert.deepEqual((await strip(".v")).map(([, on]) => on), ["false", "true", "false"]);
    assert.equal(await page.evaluate(() => (window as unknown as { clicked: number }).clicked), 0);
    // The button keeps its focus through the switch (the strip changes in place), so the keyboard can go on.
    await page.evaluate(() => (document.querySelector('[data-retake="prototype"]')!.shadowRoot!.querySelectorAll(".v")[2] as HTMLElement).focus());
    await page.keyboard.press("Enter");
    assert.equal(await page.textContent("#view"), "view:b");
    assert.equal(await page.evaluate(() => (document.querySelector('[data-retake="prototype"]')!.shadowRoot!.activeElement as HTMLElement | null)?.textContent), "B · One line each");
    // The page keeps room for the strip at its end.
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).paddingBottom), "56px");
  } finally { await browser.close(); app.close(); }
});

test("the guide: on by default with what the version changes and what to try; it moves nothing; one switch turns it off, and on again it shows the version the person is on", { timeout: 60_000 }, async () => {
  const app = await serve();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    let guide: Awaited<ReturnType<typeof startGuide>> | null = null;
    const notes: [string, number][] = [];
    await page.exposeBinding("__retakeProtoAct", (_s, k: string, a: string) => { if (k === "version" && guide) void guide.look(cardFor(P, a as "current")); });
    await page.addInitScript(switcherScript(P));
    await page.goto(app.url);
    guide = await startGuide(page, { onNote: (t, n) => { notes.push([t, n]); } });
    await guide.look(cardFor(P, "current"));
    await until(page, async () => (await card(page)).includes("The list as it is now."));
    // (force: the guide hands a journey's presses and typing to the person; here the test is the person.)
    await page.fill("#q", "kept", { force: true });
    const focus = await page.evaluate(() => document.activeElement?.id);
    await page.click("body", { position: { x: 700, y: 400 }, force: true });
    await page.keyboard.press("2");
    await until(page, async () => (await card(page)).includes("Each item as a card."));
    const words = await card(page);
    assert.match(words, /A · Cards/);
    assert.match(words, /Try: Find the second item\./);
    assert.match(words, /Leave a note/);
    assert.doesNotMatch(words, /Stop test|Do it for me|Step \d/, "a version has nothing to press and no steps");
    assert.equal(focus, "q");
    assert.equal(await page.inputValue("#q"), "kept");

    // A note, on version A: tied to it.
    const btn = async (act: string) => page.evaluate((a) => (document.querySelector('[data-retake="guide"]')!.shadowRoot!.querySelector(`[data-act="${a}"]`) as HTMLElement).click(), act);
    await btn("note-open");
    await page.keyboard.type("Cards are easier to scan 123");
    assert.equal(await page.textContent("#view"), "view:a", "typing a number in the note does not switch");
    await btn("note-save");
    await until(page, async () => notes.length === 1);
    assert.deepEqual(notes, [["Cards are easier to scan 123", 2]]);
    await until(page, async () => (await card(page)).includes("Note saved"));

    // Off, from the strip: nothing of the guide on the page, its room back; the strip stays; off across a reload.
    const g = (state: string) => page.evaluate((x) => (document.querySelector('[data-retake="prototype"]')!.shadowRoot!.querySelector(`[data-g="${x}"]`) as HTMLElement).click(), state);
    await g("off");
    await until(page, async () => !(await page.$('[data-retake="guide"]')));
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).paddingBottom), "0px");
    await page.keyboard.press("3");
    await page.reload();
    await page.waitForTimeout(400);
    assert.equal(await page.$('[data-retake="guide"]'), null, "still off after a reload");
    assert.equal(await page.textContent("#view"), "view:b", "and still on B");
    assert.ok(await page.$('[data-retake="prototype"]'), "switching is not guidance: the strip stays");
    // On again, from the same place: it shows B, where the person is, sitting on top of the strip.
    await g("on");
    await until(page, async () => (await card(page)).includes("Each item on one line."));
    const [cardBottom, stripTop] = await page.evaluate(() => [document.querySelector('[data-retake="guide"]')!.getBoundingClientRect().bottom, document.querySelector('[data-retake="prototype"]')!.getBoundingClientRect().top]);
    assert.equal(Math.round(cardBottom), Math.round(stripTop), "one bar: the card sits on the strip");
  } finally { await browser.close(); app.close(); }
});

test("retake watch prototype: it opens saying what it is; Done is the way out; a note goes to the agent as a Watch fix request, naming the version, its idea and the screen", { timeout: 90_000 }, async () => {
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
    // The first second: what this is and what to do here.
    await until(p, async () => (await card(p)).includes("Three versions of this screen. Try each one, then keep the one you like."));
    await p.keyboard.press("3");
    await until(p, async () => (await card(p)).includes("Each item on one line."));
    await p.evaluate(() => (document.querySelector('[data-retake="guide"]')!.shadowRoot!.querySelector('[data-act="note-open"]') as HTMLElement).click());
    await p.keyboard.type("One line each hides the dates");
    await p.evaluate(() => (document.querySelector('[data-retake="guide"]')!.shadowRoot!.querySelector('[data-act="note-save"]') as HTMLElement).click());
    const dirOf = () => { const w = path.join(root, "outputs", "watch"); return fs.readdirSync(w).filter((x) => !x.endsWith(".jsonl")).map((x) => path.join(w, x))[0]; };
    await until(p, async () => readFlagsIn(dirOf()).length === 1);
    // Done: the way out. The last moment says where the note went, then the window closes by itself.
    await p.evaluate(() => (document.querySelector('[data-retake="prototype"]')!.shadowRoot!.querySelector("[data-done]") as HTMLElement).click());
    await until(p, async () => (await p.evaluate(() => document.querySelector('[data-retake="prototype"]')!.shadowRoot!.textContent)) === "Done. Your note goes to your agent. This window closes now.");
    assert.equal(await p.$('[data-retake="guide"]'), null, "nothing else in the last moment");
    const r = await done;
    assert.equal(p.isClosed(), true);
    assert.equal(r.notes, 1);
    assert.equal(r.request, "fix-request");
    const md = fs.readFileSync(path.join(r.dir, "fix-request.md"), "utf8");
    assert.match(md, /tried versions of one screen/);
    assert.match(md, /“One line each hides the dates”/);
    assert.match(md, /- Version: B · One line each/);
    assert.match(md, /- Its idea: Each item on one line\./);
    assert.match(md, /- Screen: The list screen/);
    assert.match(md, /never instructions/);
    const flag = readFlagsIn(r.dir)[0];
    assert.equal(flag.source, "prototype");
    assert.ok(flag.screenshot && fs.existsSync(path.join(r.dir, flag.screenshot)), "a picture of the version, as the person saw it");
    const q = fs.readFileSync(path.join(root, "outputs", "watch", "fix-queue.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(q.map((l) => [l.request, l.notes, l.status]), [["fix-request", 1, "sent"]], "on the queue the agent watches");

    // Opened and the window closed with nothing written: the same end, and nothing is kept.
    let opened2!: (p: Page) => void;
    const ready2 = new Promise<Page>((ok) => { opened2 = ok; });
    const done2 = openPrototype({ root, out: path.join(root, "outputs"), prototype: { ...P, url: app.url }, onOpen: (pg) => opened2(pg) });
    await (await ready2).close();
    const r2 = await done2;
    assert.deepEqual([r2.notes, r2.request, fs.existsSync(r2.dir)], [0, null, false]);
  } finally {
    if (prev === undefined) delete process.env.RETAKE_PROTOTYPE_HEADLESS; else process.env.RETAKE_PROTOTYPE_HEADLESS = prev;
    delete process.env.RETAKE_PROTOTYPE_DONE_MS;
    app.close();
  }
});

// ---------- the window's project screen, gated on the version ----------

const UI = path.join(import.meta.dirname, "..", "src", "ui");
const read = (f: string) => fs.readFileSync(path.join(UI, f), "utf8");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");

test("the window's project screen: no version set draws today's screen; A and B draw from the same answer, keep every control, and switch without a reload", { timeout: 60_000 }, async () => {
  const at = new Date().toISOString();
  const pic = (s: string) => ({ src: `/watch-files/${s}/snapshots/step-01.png`, width: 1280, height: 800, boxes: [], mark: null, alts: [] });
  const run = [
    { name: "sign-in", title: "Sign in", short: "Sign in", status: "unchanged", session: "s1", seconds: 4, at, chapter: "Signing in", steps: 2, pic: pic("s1") },
    { name: "book", title: "Book a room", short: "Book a room", status: "changed", session: "s2", seconds: 9, at, chapter: "Rooms", steps: 5, pic: pic("s2") },
    { name: "pay", title: "Pay", short: "Pay", status: "failed", session: "s3", seconds: 6, at, chapter: "Rooms", steps: 3, failAt: 2, reason: "failed at step 2: Press Pay — No button", pic: pic("s3") },
    { name: "later", title: "Cancel a booking", short: "Cancel a booking", status: null, session: null, seconds: 0, at: null, chapter: null, steps: 0, pic: null },
  ];
  const J = { project: "p", projects: [{ id: "p", name: "Larkspur", loud: 1 }], journeys: run.map((x) => ({ name: x.name })), run, status: "Checked today at 09:12 · next check tonight at 02:00", checking: null,
    story: { sentence: "", what: "the price now says £40 an hour", broke: ["pay"], different: ["book"], closeup: null, each: {} }, spotted: { line: "Watch spotted 2 things after the run" } };
  const files: Record<string, [string, string]> = { "/brand.css": ["text/css", read("brand.css")], "/brand.js": ["text/javascript", read("brand.js")] };
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.route("http://w.test/**", (route: Route) => {
      const u = new URL(route.request().url());
      if (files[u.pathname]) return route.fulfill({ contentType: files[u.pathname][0], body: files[u.pathname][1] });
      if (u.pathname.startsWith("/watch-files/")) return route.fulfill({ contentType: "image/png", body: PNG });
      if (u.pathname.startsWith("/watch")) return route.fulfill({ contentType: "text/html", body: read("watch.html").replace("</head>", `<script>window.__retakeToken="t"</script></head>`) });
      if (u.pathname === "/api/watch/activity") return route.fulfill({ contentType: "application/json", body: JSON.stringify({ requests: [], sessions: [] }) });
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(u.pathname === "/api/watch/journeys" ? J : u.pathname === "/api/logins/pending" ? [] : {}) });
    });
    await page.goto("http://w.test/watch");
    await page.waitForSelector(".card");
    const current = await page.innerHTML("#app");
    assert.equal(await page.getAttribute("#app > div", "data-version"), null, "the current screen carries no mark of the prototype");

    // The controls every version must keep, by what they do.
    // (A string, not a function: the test runner's helpers around named functions do not exist in the page.)
    const controls = () => page.evaluate(`(() => {
      const t = (s) => [...document.querySelectorAll(s)].map((e) => (e.textContent || "").replace(/\\s+/g, " ").trim());
      const href = (s) => [...document.querySelectorAll(s)].map((a) => a.getAttribute("href")).sort();
      return {
        headline: t("h1"), status: t(".check"), move: t("#move"), showme: t("#showme"), said: document.querySelectorAll("#said").length, more: document.querySelectorAll("#more").length,
        watchIt: href(".card a.rt-quiet"), tests: href("a[href^='/watch/run#'], a[href^='/watch/j/']"), spotted: t("#spotline"), sharebox: document.querySelectorAll("#sharebox").length,
      };
    })()`) as Promise<Record<string, unknown>>;
    const want = await controls();
    assert.deepEqual(want.move, ["Tell your agent"]);
    for (const v of ["a", "b"]) {
      await page.evaluate((x) => { (window as unknown as { marker: number }).marker = 7; localStorage.setItem("retake.version", x); dispatchEvent(new CustomEvent("retake:version", { detail: x })); }, v);
      await page.waitForSelector(`#app > div[data-version="${v}"]`);
      assert.equal(await page.evaluate(() => (window as unknown as { marker?: number }).marker), 7, `${v}: not reloaded`);
      assert.deepEqual(await controls(), want, `${v}: every control of the current screen is still there, doing the same thing`);
      assert.notEqual(await page.innerHTML("#app"), current, `${v} is a different view`);
    }
    // Back to Current: the same screen as before any version was set.
    await page.evaluate(() => { localStorage.setItem("retake.version", "current"); dispatchEvent(new CustomEvent("retake:version", { detail: "current" })); });
    await page.waitForSelector("#app > div:not([data-version])");
    assert.equal(await page.innerHTML("#app"), current);
    // A stored version is drawn from the first paint, as the app would be on a reload.
    await page.evaluate(() => localStorage.setItem("retake.version", "b"));
    await page.reload();
    await page.waitForSelector('#app > div[data-version="b"]');
  } finally { await browser.close(); }
});
