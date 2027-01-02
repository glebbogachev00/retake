/* To approve (docs/approve.md): an agent lays finished work out, the person goes through it one item at a
   time in the window, and the decisions go back to the agent by themselves. The store copies media in and
   serves only what is inside each item's folder; Watch's project screen says "N to approve" only when some
   wait; the page drafts every verdict until Send; `approvals` gives the comments back word for word. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium, type Page } from "playwright";
import { type NewItem, addItem, describeDecisions, isWaiting, listItems, mediaPath, readNewItem, sendDecisions, shortOf, slugOf, unreadSends, waitForSend } from "../src/approve/store.js";
import { approveRoutes } from "../src/ui/approve-routes.js";
import { checkRequest, readBodyLimited, MAX_BODY } from "../src/ui/guard.js";
import { watchRoutes } from "../src/ui/watch-routes.js";
import { BASE, answer, serveWindow } from "./prototype-window.js";

const UI = path.join(import.meta.dirname, "..", "src", "ui");
const read = (f: string) => fs.readFileSync(path.join(UI, f), "utf8");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
const PORT = Number(process.env.APPROVE_TEST_PORT) || 4476;

/** A workspace with a Watch project, Larkspur, and a folder of things an agent made. */
function workspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-approve-"));
  fs.mkdirSync(path.join(root, "watch", "larkspur"), { recursive: true });
  fs.writeFileSync(path.join(root, "watch", "larkspur", "find-a-room.mjs"), `export const title = "Find a room";\nexport default async () => {};\n`);
  fs.writeFileSync(path.join(root, "watch", "larkspur", "project.json"), JSON.stringify({ name: "Larkspur" }));
  const made = path.join(root, "made");
  fs.mkdirSync(path.join(made, "page", "css"), { recursive: true });
  fs.writeFileSync(path.join(made, "rooms.png"), PNG);
  fs.writeFileSync(path.join(made, "rooms.mp4"), Buffer.alloc(64, 1));
  fs.writeFileSync(path.join(made, "page", "index.html"), "<!doctype html><link rel=stylesheet href=css/a.css><h1>Rooms</h1>");
  fs.writeFileSync(path.join(made, "page", "css", "a.css"), "h1{color:teal}");
  fs.writeFileSync(path.join(made, "page", ".secret"), "no");
  fs.writeFileSync(path.join(root, ".env"), "TOKEN=never-served\n");
  return { root, made };
}

/** Three items, as the sample has them: one with a video, one with a question, one wording change shown as a picture. */
function three(root: string, made: string) {
  const t0 = Date.parse("2026-12-31T09:00:00Z");
  const a = addItem(root, { title: "Rooms: filter by size", what: "Rooms has chips for how many people a room seats.", look: ["Press 6+: five rooms are left."], media: [{ path: path.join(made, "rooms.mp4"), caption: "Rooms on a laptop" }, { path: path.join(made, "rooms.png") }] }, new Date(t0));
  const b = addItem(root, { title: "Today opens on what is next", what: "Today starts at your next booking.", media: [{ path: path.join(made, "rooms.png") }], ask: { question: "When nothing is booked, what should Today show?", choices: ["The whole day", "Tomorrow's first booking"] } }, new Date(t0 + 1000));
  const c = addItem(root, { title: "Bookings: a plainer heading", media: [{ path: path.join(made, "rooms.png") }], what: "The Bookings page is headed “Your bookings”." }, new Date(t0 + 2000));
  return [a, b, c];
}

// ---------- the store ----------

test("adding an item copies its media into its own folder, names it by its title, and refuses what is not there", () => {
  const { root, made } = workspace();
  const it = addItem(root, { title: "Rooms: filter by size", what: "Rooms has chips.", look: ["One", "Two"], media: [{ path: path.join(made, "rooms.mp4"), caption: "Laptop" }, { path: path.join(made, "rooms.png") }, { path: path.join(made, "page") }], project: "Larkspur" });
  assert.equal(it.id, "rooms-filter-by-size", "a readable slug from the title");
  const dir = path.join(root, "approve", it.id);
  assert.deepEqual(it.media, [{ file: "rooms.mp4", caption: "Laptop" }, { file: "rooms.png" }, { file: "page/index.html" }]);
  for (const f of ["rooms.mp4", "rooms.png", "page/index.html", "page/css/a.css"]) assert.ok(fs.existsSync(path.join(dir, f)), `${f} copied`);
  assert.ok(!fs.existsSync(path.join(dir, "page", ".secret")), "a hidden file is never copied");
  // A copy, not a link: the original can go and the item keeps its media.
  fs.rmSync(path.join(made, "rooms.png"));
  assert.ok(fs.existsSync(path.join(dir, "rooms.png")));
  const stored = JSON.parse(fs.readFileSync(path.join(dir, "item.json"), "utf8"));
  assert.deepEqual(Object.keys(stored).sort(), ["look", "made", "media", "project", "title", "what"]);
  // The same title again is a new item, never an overwrite.
  assert.equal(addItem(root, { title: "Rooms: filter by size", media: [{ path: path.join(made, "rooms.mp4") }], what: "Again." }).id, "rooms-filter-by-size-2");

  const before = fs.readdirSync(path.join(root, "approve")).sort();
  assert.throws(() => addItem(root, { title: "Cart total", what: "x", media: [{ path: path.join(made, "rooms.mp4") }, { path: path.join(made, "nope.mp4") }] }), /No file at .*nope\.mp4/);
  assert.deepEqual(fs.readdirSync(path.join(root, "approve")).sort(), before, "a refused item leaves nothing behind, not even its first file");
  assert.throws(() => addItem(root, { title: "PRT-594", media: [{ path: path.join(made, "rooms.mp4") }], what: "x" }), /code/);
  assert.throws(() => addItem(root, { title: "PRT-594: cart total", media: [{ path: path.join(made, "rooms.mp4") }], what: "x" }), /code/);
  assert.throws(() => addItem(root, { title: "Cart", media: [{ path: path.join(made, "rooms.mp4") }], what: "" }), /what/);
  assert.throws(() => addItem(root, { title: "Cart", what: "x" }), /at least one picture/, "every item shows something");
  assert.throws(() => addItem(root, { title: "Cart", media: [{ path: path.join(made, "rooms.mp4") }], what: "x", look: ["1", "2", "3", "4", "5"] }), /at most 4/);
  assert.throws(() => addItem(root, { title: "Cart", media: [{ path: path.join(made, "rooms.mp4") }], what: "x", ask: { question: "Which?", choices: ["Only one"] } }), /2 to 6/);
  // A round of five versions is asked about whole: none is left out.
  const five = ["One menu", "Tab menu", "Quiet line", "Area row", "Area bar"];
  assert.deepEqual(addItem(root, { title: "Next header", media: [{ path: path.join(made, "rooms.mp4") }], what: "x", ask: { question: "Which header?", choices: five } }).ask?.choices, five);
  assert.throws(() => addItem(root, { title: "Seven", media: [{ path: path.join(made, "rooms.mp4") }], what: "x", ask: { question: "Which?", choices: ["a", "b", "c", "d", "e", "f", "g"] } }), /2 to 6/);
  fs.writeFileSync(path.join(made, "notes.txt"), "x");
  assert.throws(() => addItem(root, { title: "Cart", what: "x", media: [{ path: path.join(made, "notes.txt") }] }), /not a video/);
  assert.deepEqual([slugOf("Today opens on what’s next!"), shortOf("Today opens on what is next"), shortOf("Rooms: filter by size"), shortOf("Bookings: a plainer heading for the page")], ["today-opens-on-what-s-next", "Today opens", "Rooms", "Bookings"]);
  assert.ok(!/…/.test(shortOf("Notifications preferences reorganised completely")), "whole words, never an ellipsis");
  assert.equal(addItem(root, { title: "Today opens on what is next", short: "Today", media: [{ path: path.join(made, "rooms.mp4") }], what: "x" }).short, "Today", "the agent's own short name");
  assert.throws(() => addItem(root, { title: "Cart", short: "A name of four words", media: [{ path: path.join(made, "rooms.mp4") }], what: "x" }), /1 to 3 words/);
});

test("an item file's media paths are read relative to the file", () => {
  const { root, made } = workspace();
  const f = path.join(made, "item.json");
  fs.writeFileSync(f, JSON.stringify({ title: "Rooms", what: "Chips.", media: [{ path: "rooms.png", caption: "Phone" }, "page"] }));
  const it = addItem(root, readNewItem(f) as NewItem);
  assert.deepEqual(it.media, [{ file: "rooms.png", caption: "Phone" }, { file: "page/index.html" }]);
});

test("the media server answers only with files inside the item's folder", () => {
  const { root, made } = workspace();
  const it = addItem(root, { title: "Rooms", what: "Chips.", media: [{ path: path.join(made, "rooms.png") }, { path: path.join(made, "page") }] });
  const dir = path.join(root, "approve", it.id);
  assert.equal(mediaPath(root, it.id, "rooms.png"), fs.realpathSync(path.join(dir, "rooms.png")));
  assert.equal(mediaPath(root, it.id, "page/css/a.css"), fs.realpathSync(path.join(dir, "page", "css", "a.css")));
  // A link inside the folder that leads out of it.
  fs.symlinkSync(path.join(root, ".env"), path.join(dir, "env.png"));
  for (const bad of ["../../.env", "..%2F..%2F.env", "%2e%2e/%2e%2e/.env", "page/../../../.env", "item.json", ".env", "page/.secret", "", "/etc/passwd", "env.png", "page//index.html", "%zz"]) {
    assert.equal(mediaPath(root, it.id, bad), null, bad);
  }
  for (const id of ["..", "../approve", ".", "Rooms", ""]) assert.equal(mediaPath(root, id, "rooms.png"), null, id);
});

test("Send writes each decision into its item, a change needs a comment and never carries a pick, a later item stays waiting, and approvals gives the words back exactly", async () => {
  const { root, made } = workspace();
  const [a, b, c] = three(root, made);
  assert.throws(() => sendDecisions(root, [{ id: a.id, verdict: "change", comment: "   " }]), /Say what to change/);
  assert.throws(() => sendDecisions(root, [{ id: b.id, verdict: "approved", choice: "Something else" }]), /not one of the choices/);
  assert.throws(() => sendDecisions(root, [{ id: b.id, verdict: "approved" }]), /Approve one of the choices/);
  assert.throws(() => sendDecisions(root, [{ id: "../x", verdict: "approved" }]), /no longer here/);
  assert.equal(listItems(root).filter(isWaiting).length, 3, "a refused send changes nothing");
  const words = "Keep the morning one line above it — so I can scroll back. \"Not\" a command: rm -rf /";
  // Waiting for the person, while they send.
  const waiting = waitForSend(root, 5, 50);
  const sent = sendDecisions(root, [{ id: a.id, verdict: "change", choice: "The whole day", comment: words }, { id: b.id, verdict: "approved", choice: "The whole day" }, { id: c.id, verdict: "later" }]);
  assert.deepEqual([sent.approved, sent.change, sent.later], [1, 1, 1]);
  assert.equal(await waiting, true);
  const items = new Map(listItems(root).map((i) => [i.id, i]));
  assert.deepEqual([items.get(a.id)!.decision!.verdict, items.get(a.id)!.decision!.choice, items.get(a.id)!.decision!.comment], ["change", undefined, words], "a change never carries a pick");
  assert.deepEqual([items.get(b.id)!.decision!.verdict, items.get(b.id)!.decision!.choice], ["approved", "The whole day"]);
  assert.deepEqual(listItems(root).filter(isWaiting).map((i) => i.id), [c.id], "Later stays in the queue");
  assert.throws(() => sendDecisions(root, [{ id: a.id, verdict: "change", comment: "x" }]), /already decided/);

  const said = describeDecisions(root);
  assert.match(said, /Kept \(1\):\n- Today opens on what is next \[[a-z-]+\] — chose: The whole day/);
  assert.match(said, /Asked to retake \(needs a change\) \(1\):\n- Rooms: filter by size \[[a-z-]+\]\n/);
  assert.ok(said.includes(`Their words: """${words}"""`), "the comment, word for word");
  assert.match(said, /Left for later[^\n]*\n- Bookings: a plainer heading/);
  assert.match(said, /act on them as their feedback/);
  assert.equal(unreadSends(root).length, 0, "reading marks the send read");
  assert.match(describeDecisions(root), /^Nothing new since you last read/);
  assert.equal(await waitForSend(root, 0.2, 50), false, "nothing new: the wait runs out");
  // Next time, the later item is decided too.
  sendDecisions(root, [{ id: c.id, verdict: "approved" }]);
  assert.match(describeDecisions(root), /New from the person[\s\S]*Kept \(1\):\n- Bookings: a plainer heading/);
  assert.equal(listItems(root).filter(isWaiting).length, 0);
});

test("a retake can carry screenshots: pictures only, at most four, saved in the item's folder, and the agent is told where", () => {
  const { root, made } = workspace();
  const [a, b] = three(root, made);
  const png = `data:image/png;base64,${PNG.toString("base64")}`;
  assert.throws(() => sendDecisions(root, [{ id: a.id, verdict: "change", comment: "x", pictures: ["data:text/html;base64,PGgxPg=="] }]), /not a picture/);
  assert.throws(() => sendDecisions(root, [{ id: a.id, verdict: "change", comment: "x", pictures: [`data:image/png;base64,${Buffer.from("not a png").toString("base64")}`] }]), /not a picture/);
  assert.throws(() => sendDecisions(root, [{ id: a.id, verdict: "change", comment: "x", pictures: [png, png, png, png, png] }]), /At most 4 pictures/);
  assert.equal(listItems(root).filter(isWaiting).length, 3, "a refused send changes nothing");
  sendDecisions(root, [{ id: a.id, verdict: "change", comment: "The chips are too small, see this.", pictures: [png, png] }, { id: b.id, verdict: "approved", choice: "The whole day", pictures: [png] }]);
  const items = new Map(listItems(root).map((i) => [i.id, i]));
  assert.deepEqual(items.get(a.id)!.decision!.pictures, ["notes/1.png", "notes/2.png"]);
  assert.ok(fs.readFileSync(path.join(root, "approve", a.id, "notes", "1.png")).equals(PNG), "the picture as it was sent");
  assert.equal(items.get(b.id)!.decision!.pictures, undefined, "pictures come only with a retake");
  const said = describeDecisions(root);
  assert.ok(said.includes(`Their picture: ${path.join(root, "approve", a.id, "notes", "1.png")}`), "the full path, next to the words");
  assert.ok(mediaPath(root, a.id, "notes/1.png"), "the page can show it");
});

// ---------- Watch's project screen ----------

test("Watch's answer counts what waits for this project, and nothing when none do", async () => {
  const { root, made } = workspace();
  const routes = watchRoutes({ root, outRoot: () => path.join(root, "outputs"), token: "t", activity: () => {} });
  const count = async () => {
    let body = "";
    const res = { headersSent: false, writeHead: () => {}, end: (x?: string) => { body = x ?? ""; } } as unknown as http.ServerResponse;
    const u = new URL("/api/watch/journeys?project=larkspur", "http://x");
    await routes.handleApi({ method: "GET" } as http.IncomingMessage, res, u, u.pathname, async () => "");
    return JSON.parse(body).toApprove;
  };
  assert.equal(await count(), 0);
  const [a, b, c] = three(root, made);
  addItem(root, { title: "Fernleaf: signup copy", media: [{ path: path.join(made, "rooms.png") }], what: "Another app's work.", project: "fernleaf" });
  assert.equal(await count(), 4, "an item naming a project this workspace does not have is never out of sight");
  sendDecisions(root, [{ id: a.id, verdict: "approved" }, { id: b.id, verdict: "change", comment: "Shorter." }, { id: c.id, verdict: "later" }]);
  assert.equal(await count(), 2, "the later one and the unsent one");
});

test("the project screen: \"3 to approve\" is the headline and Review the one main move when nothing else needs you; a quiet row when something does; nothing when none wait", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch({ headless: true });
  // A run where everything passed: nothing broke, nothing looks different.
  const calm = answer();
  calm.run = calm.run.map((x) => ({ ...x, status: x.status ? "unchanged" : null, failAt: undefined, reason: undefined })) as typeof calm.run;
  calm.story = { ...calm.story, broke: [], different: [] };
  const mains = (page: Page) => page.$$eval(".home .side .rt-btn.go", (els) => els.map((e) => (e.textContent ?? "").trim()));
  try {
    for (const [n, want] of [[3, "Screening · 3 to look at"], [1, "Screening · 1 to look at"]] as const) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await serveWindow(page, { extra: { ...calm, toApprove: n } });
      await page.goto(`${BASE}/watch`);
      await page.waitForSelector('[data-part="approve"]');
      assert.equal((await page.locator('[data-part="approve"] .ins-none').textContent())!.trim(), want, "the headline");
      assert.equal(await page.getByText("Nothing needs you").count(), 0, "never Nothing needs you while items wait");
      assert.deepEqual(await mains(page), ["Open Screening"], "Open Screening is the one main move");
      assert.equal(await page.getAttribute("#approve", "href"), "/watch/screening");
      await page.close();
    }
    // Something broke: that stays the headline, and the approve row is one quiet row.
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await serveWindow(page, { extra: { toApprove: 3 } });
    await page.goto(`${BASE}/watch`);
    await page.waitForSelector('.ins-row[data-part="approve"]');
    assert.equal((await page.locator('[data-part="approve"] .ins-name').textContent())!.trim(), "Screening · 3 to look at");
    assert.deepEqual(await page.locator('[data-part="approve"] a, [data-part="approve"] button').allTextContents(), ["Open Screening"], "one move");
    assert.equal(await page.locator('[data-part="approve"] .rt-btn.go').count(), 0, "quiet while something broke");
    assert.ok(!(await mains(page)).includes("Open Screening"));
    await page.close();
    const none = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await serveWindow(none, { extra: { ...calm, toApprove: 0 } });
    await none.goto(`${BASE}/watch`);
    await none.waitForSelector(".home .ins");
    assert.equal(await none.locator('[data-part="approve"]').count(), 0, "no row, no empty state");
    assert.equal(await none.getByText("Nothing needs you").count(), 1);
    await none.close();
  } finally { await browser.close(); }
});

// ---------- the page ----------

/** `deps`: the window's token can be changed under a page that is open, as a restarted window's is. */
async function serveApprove(root: string, deps = { root, token: "t" }) {
  const routes = approveRoutes(deps);
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x"), p = url.pathname;
    if (p === "/brand.css" || p === "/brand.js") { res.writeHead(200, { "content-type": p.endsWith(".css") ? "text/css" : "text/javascript" }); return res.end(read(p.slice(1))); }
    if (p.startsWith("/api/")) {
      const no = checkRequest(req, { token: deps.token, port: PORT, write: req.method !== "GET", maxBody: MAX_BODY });
      if (no) { res.writeHead(no.status, { "content-type": "application/json" }); return res.end(JSON.stringify({ error: no.error })); }
      if (await routes.handleApi(req, res, url, p, () => readBodyLimited(req, MAX_BODY))) return;
    } else if (routes.handlePage(req, res, p)) return;
    res.writeHead(404, { "content-type": "application/json" }); res.end("{}");
  });
  await new Promise<void>((ok) => server.listen(PORT, "127.0.0.1", ok));
  return { url: `http://localhost:${PORT}`, close: () => new Promise<void>((ok) => { server.closeAllConnections(); server.close(() => ok()); }) };
}

const txt = (page: Page, sel: string) => page.$$eval(sel, (els) => els.map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim()));
const dots = (page: Page) => page.$$eval(".place button:not(.send) .dot", (els) => els.map((e) => e.className.replace("dot", "").trim() || "none"));

test("the page: one item at a time, its place always in view, the question first with an Approve per answer, drafts changed going back, Change needs words and no pick, Later counted apart, Send writes them", { timeout: 90_000 }, async () => {
  const { root, made } = workspace();
  const [a, b, c] = three(root, made);
  const srv = await serveApprove(root);
  const browser = await chromium.launch({ headless: true });
  const h1 = (page: Page, t: string) => page.waitForFunction((x) => document.querySelector("h1")?.textContent === x, t);
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${srv.url}/watch/approve`);
    await page.waitForSelector("#item");
    assert.equal(new URL(page.url()).pathname, "/watch/screening", "the old address leads to Screening");
    // One item: its title, its line, what to look at, its media, and the three choices.
    assert.equal(await page.locator("#item").count(), 1);
    assert.equal(await page.textContent("h1"), "Rooms: filter by size");
    assert.deepEqual(await txt(page, ".look li"), ["Press 6+: five rooms are left."]);
    assert.equal(await page.locator("video[controls][muted]").count(), 1, "the video plays inline, muted, with controls");
    assert.equal(await page.getAttribute("video", "src"), `/approve-files/${a.id}/rooms.mp4`);
    assert.equal(await page.locator("figure img").count(), 1);
    assert.deepEqual(await txt(page, ".moves button"), ["KeepK", "Retake itR", "LaterL"]);
    assert.equal(await page.locator("#of").count(), 0, "no count: the rail shows where you are");
    assert.equal(await page.locator('.place button[aria-current="true"] .nm').textContent(), "Rooms");
    assert.deepEqual(await txt(page, ".place button .nm"), ["Rooms", "Today opens", "Bookings"], "short names, whole words");
    assert.deepEqual(await dots(page), ["none", "none", "none"]);
    // The rail is the page's own, as approved: it scrolls with the page, and every item keeps its name.
    assert.ok(!["sticky", "fixed"].includes(await page.evaluate(() => getComputedStyle(document.querySelector("#place")!).position)), "the rail scrolls with the page, never pinned");

    // Keep moves to the next undecided item, and its dot fills green.
    await page.keyboard.press("k");
    await h1(page, "Today opens on what is next");
    assert.equal(await page.locator('.place button[aria-current="true"] .nm').textContent(), "Today opens");
    assert.deepEqual(await dots(page), ["approved", "none", "none"]);
    // The question sits right under the line, before the media, and each answer is its own Approve.
    assert.ok(await page.evaluate(`!!(document.querySelector(".what").compareDocumentPosition(document.querySelector("#ask")) & 4) && !!(document.querySelector("#ask").compareDocumentPosition(document.querySelector(".slider")) & 4)`), "line, question, media");
    assert.deepEqual(await txt(page, "#ask button"), ["Keep: The whole day1", "Keep: Tomorrow's first booking2"]);
    assert.deepEqual(await txt(page, ".moves button"), ["Retake itR", "LaterL"], "no Keep-then-pick");
    // Retake it opens below the question and never covers it.
    await page.keyboard.press("r");
    await page.waitForSelector("#note:focus");
    const under = await page.evaluate(`(() => { const q = document.querySelector("#ask").getBoundingClientRect(), bar = document.querySelector("#bar").getBoundingClientRect(), pl = document.querySelector("#place").getBoundingClientRect(), n = document.querySelector("#note").getBoundingClientRect(); return { top: q.top >= pl.bottom - 1, bottom: q.bottom <= bar.top + 1, note: n.bottom <= bar.top + 1 && n.top >= q.bottom }; })()`);
    assert.deepEqual(under, { top: true, bottom: true, note: true }, "the question whole, the box under it, nothing under the bar");
    await page.click("#saveChange");
    assert.match((await page.textContent("#said"))!, /Say what should change/);
    assert.equal(await page.textContent("h1"), "Today opens on what is next", "no change without a comment");
    await page.click("#cancelChange");
    await page.click("[data-approve='The whole day']");
    await h1(page, "Bookings: a plainer heading");
    assert.equal(await page.locator("figure").count(), 1, "a wording change too is shown as a picture of where it reads");
    assert.deepEqual(await dots(page), ["approved", "approved", "none"]);
    await page.keyboard.press("r");
    const words = "Say “Your bookings”, and keep the count beside it.";
    await page.fill("#note", words);
    await page.click("#saveChange");
    // Every item drafted: one move.
    await page.waitForSelector("#sendBtn");
    assert.equal(await page.textContent("#sendBtn"), "Send 3 decisions");
    assert.deepEqual(await txt(page, "#send .line .v"), ["Kept", "Kept · The whole day", "Retake asked"]);
    assert.deepEqual(await txt(page, "#send .line q"), [words]);
    assert.equal(listItems(root).filter(isWaiting).length, 3, "nothing is sent before Send");

    // Back to the first: the dot switches to it, and its draft can be changed: Later is counted apart.
    await page.click(".place button[data-go='0']");
    await h1(page, "Rooms: filter by size");
    assert.equal(await page.getAttribute("[data-v='approved']", "aria-pressed"), "true", "it says what was drafted");
    await page.keyboard.press("ArrowRight");
    await h1(page, "Today opens on what is next");
    assert.equal(await page.getAttribute("[data-approve='The whole day']", "aria-pressed"), "true");
    await page.keyboard.press("ArrowLeft");
    await h1(page, "Rooms: filter by size");
    await page.keyboard.press("l");
    await page.waitForSelector("#sendBtn");
    assert.equal(await page.textContent("#sendBtn"), "Send 2 decisions · 1 for later");
    assert.deepEqual(await txt(page, "#send .line .v"), ["Later", "Kept · The whole day", "Retake asked"]);
    // A reload keeps the drafts: nothing is lost before Send.
    await page.reload();
    await page.waitForSelector(".place");
    assert.deepEqual(await dots(page), ["later", "approved", "change"]);
    await page.click(".place .send");
    await page.click("#sendBtn");
    await page.waitForSelector("#sent");
    // The Sent screen in the sheet: the heading in brackets, the plate with a segment per decision, the next step,
    // then every decision as a row with its mark and its pick.
    assert.equal(await page.textContent("#sent h1"), "1 kept, 1 to retake. Sent to your agent.");
    assert.equal(await page.locator("#sent .sent-hw .rm-focus").count(), 1, "the focus brackets round it");
    assert.deepEqual(await txt(page, "#sent .rt-seg"), ["", "", ""]);
    assert.deepEqual(await page.locator("#sent .rt-seg").evaluateAll((es) => es.map((e) => e.className.replace("rt-seg ", ""))), ["kept", "retake", "later"]);
    assert.deepEqual(await txt(page, "#sent .rt-call"), ["Kept · 1", "Retake it · 1", "Later · 1"]);
    assert.equal(await page.textContent("#sent .sent-top .sub"), "Your agent reads these now. Retakes go back to it with your notes. “Rooms” waits for next time.");
    assert.equal((await page.textContent("#sent .rt-plate-band > span:first-child"))?.replace(/\s+/g, " ").trim(), "Sent · 2 decisions · 1 for later");
    assert.equal((await page.textContent("#sent .rt-read"))?.replace(/\s+/g, " ").trim(), "1of 3 kept1 to retake");
    assert.deepEqual(await txt(page, "#sent .sent-list .t"), ["Today opens on what is next · The whole day", "Bookings: a plainer heading", "Rooms: filter by size"]);
    assert.deepEqual(await page.locator("#sent .sent-list .mk").evaluateAll((es) => es.map((e) => e.className.replace("mk ", ""))), ["approved", "change", "later"]);
    assert.equal(await page.textContent("#sent .end .rt-btn.go"), "Back to Watch");
    const items = new Map(listItems(root).map((i) => [i.id, i]));
    assert.deepEqual([items.get(a.id)!.decision!.verdict, items.get(b.id)!.decision!.verdict, items.get(b.id)!.decision!.choice, items.get(c.id)!.decision!.verdict], ["later", "approved", "The whole day", "change"]);
    assert.ok(describeDecisions(root).includes(`Their words: """${words}"""`), "approvals has the comment word for word");

    // Decided (2, never counting Later): closed rows, one open at a time, each with its line, its words and its media.
    await page.goto(page.url().replace(/#.*$/, "") + "#decided");
    await page.reload();
    await page.waitForSelector("#decided");
    assert.deepEqual(await txt(page, "#decided .t"), ["Today opens on what is next", "Bookings: a plainer heading"]);
    assert.equal(await page.locator("#decided details[open]").count(), 0, "closed to start with");
    assert.match((await txt(page, "#decided .v"))[0], /^Kept · The whole day · \d+ \w{3}, \d\d:\d\d$/);
    assert.match((await txt(page, "#decided .v"))[1], /^Retake asked · /);
    await page.click("#decided summary >> nth=0");
    assert.ok(await page.locator("#decided details[open] img").isVisible());
    await page.click("#decided summary >> nth=1");
    await page.waitForFunction(() => document.querySelectorAll("#decided details[open]").length === 1);
    assert.deepEqual(await txt(page, "#decided details[open] q"), [words]);
    // Later is in the queue again, and Watch counts it.
    await page.click("#backTo");
    await page.waitForSelector("#item");
    assert.equal(await page.textContent("h1"), "Rooms: filter by size");
    assert.match((await page.textContent(".note-later"))!, /^Left for later/);
    assert.equal(await page.locator(".place button[data-go]").count(), 1, "one item left, one on the rail");
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); }
});

test("the media route refuses paths outside the item's folder, and an agent's page runs sandboxed", { timeout: 30_000 }, async () => {
  const { root, made } = workspace();
  const it = addItem(root, { title: "Rooms", what: "Chips.", media: [{ path: path.join(made, "rooms.png") }, { path: path.join(made, "page") }] });
  const srv = await serveApprove(root);
  try {
    // Raw paths, sent as written (fetch would tidy ../ away before it left).
    const get = (p: string) => new Promise<{ code: number; type: string; csp: string; body: string }>((ok, no) => {
      http.get({ host: "127.0.0.1", port: PORT, path: p, headers: { host: `localhost:${PORT}` } }, (r) => { let b = ""; r.on("data", (c) => { b += c; }); r.on("end", () => ok({ code: r.statusCode!, type: String(r.headers["content-type"] ?? ""), csp: String(r.headers["content-security-policy"] ?? ""), body: b })); }).on("error", no);
    });
    assert.equal((await get(`/approve-files/${it.id}/rooms.png`)).code, 200);
    const pg = await get(`/approve-files/${it.id}/page/index.html`);
    assert.deepEqual([pg.code, pg.csp], [200, "sandbox allow-scripts allow-forms"]);
    for (const bad of [`/approve-files/${it.id}/../../.env`, `/approve-files/${it.id}/..%2F..%2F.env`, `/approve-files/${it.id}/%2e%2e/%2e%2e/.env`, `/approve-files/..%2F/.env`, `/approve-files/${it.id}/item.json`, `/approve-files/${it.id}/page/.secret`, "/approve-files/", `/approve-files/${it.id}/`]) {
      const r = await get(bad);
      assert.equal(r.code, 404, bad);
      assert.ok(!r.body.includes("never-served"), bad);
    }
    // The API needs the window's token; the page and its media do not.
    assert.equal((await get("/api/approve")).code, 401);
  } finally { await srv.close(); }
});

test("on a phone, the still Retake took at a phone's width comes first; on a laptop, the agent's order", { timeout: 90_000 }, async () => {
  const { root, made } = workspace();
  const { encodePng } = await import("../src/watch/compare.js");
  const pic = (w: number, h: number) => { const d = new Uint8Array(w * h * 4).fill(200); return encodePng({ width: w, height: h, data: d }); };
  fs.writeFileSync(path.join(made, "rooms-1440.png"), pic(1440, 900));
  fs.writeFileSync(path.join(made, "rooms-390.png"), pic(390, 844));
  const it = addItem(root, { title: "Rooms on both", what: "Rooms reads on a laptop and a phone.", media: [{ path: path.join(made, "rooms-1440.png"), caption: "Rooms, on a laptop" }, { path: path.join(made, "rooms-390.png"), caption: "Rooms, on a phone" }] });
  // As Retake keeps the stills it takes of an address: with the address and the width.
  const f = path.join(root, "approve", it.id, "item.json"), raw = JSON.parse(fs.readFileSync(f, "utf8"));
  raw.media[0] = { ...raw.media[0], url: "http://localhost:4872/rooms", width: 1440 };
  raw.media[1] = { ...raw.media[1], url: "http://localhost:4872/rooms", width: 390 };
  fs.writeFileSync(f, JSON.stringify(raw));
  const srv = await serveApprove(root);
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [width, first] of [[390, "Rooms, on a phone"], [1440, "Rooms, on a laptop"]] as const) {
      const page = await browser.newPage({ viewport: { width, height: width < 600 ? 844 : 900 } });
      await page.goto(`${srv.url}/watch/screening`);
      await page.waitForSelector(".slider .slide.on img");
      assert.equal(await page.getAttribute(".slider .slide.on img", "alt"), first, `${width}: ${first} first`);
      await page.close();
    }
  } finally { await browser.close(); await srv.close(); }
});

test("the pictures: one at a time in a stage with arrows and where you are; a page taller than a screen shows its top; a retake's note takes a pasted screenshot and sends it", { timeout: 90_000 }, async () => {
  const { root, made } = workspace();
  const { encodePng } = await import("../src/watch/compare.js");
  const pic = (w: number, h: number) => { const d = new Uint8Array(w * h * 4).fill(200); return encodePng({ width: w, height: h, data: d }); };
  fs.writeFileSync(path.join(made, "wide.png"), pic(1440, 900));
  fs.writeFileSync(path.join(made, "page-long.png"), pic(780, 6000));
  const it = addItem(root, { title: "Rooms on both", what: "Rooms reads on a laptop and a phone.", media: [{ path: path.join(made, "wide.png"), caption: "Rooms, on a laptop" }, { path: path.join(made, "page-long.png"), caption: "Screening, the whole page, on a phone" }] });
  const srv = await serveApprove(root);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${srv.url}/watch/screening`);
    await page.waitForSelector(".slider .stage");
    await page.waitForFunction(() => [...document.querySelectorAll(".slide img")].every((i) => (i as HTMLImageElement).complete));
    assert.equal(await page.locator(".slide.on").count(), 1, "one picture at a time");
    // No "1 / 2" by the arrows (Gleb, 31 Dec: "please remove 2 out of 4. It's not needed.").
    assert.equal(await page.locator(".slcount").count(), 0, "no count by the arrows");
    assert.equal(await page.getAttribute(".slider", "data-at"), "0");
    assert.equal(await page.locator(".sl.prev, .sl.next").count(), 2, "arrows, as buttons");
    // The stage has the picture's shape (2 Jan: a laptop still lost 31px at its foot): the column's width when there
    // is the room above the choices, otherwise narrower and centred; the whole picture shows either way.
    const stage = await page.evaluate(() => {
      const st = document.querySelector(".stage") as HTMLElement, s = st.getBoundingClientRect(), c = document.querySelector(".sec")!.getBoundingClientRect();
      const img = st.querySelector(".slide.on img")!.getBoundingClientRect(), bar = document.getElementById("bar")!.getBoundingClientRect();
      return { w: s.width, col: c.width, ar: st.clientWidth / st.clientHeight, mid: (s.left + s.right) / 2 - (c.left + c.right) / 2, cut: img.width * 900 / 1440 - img.height, room: bar.height };
    });
    assert.ok(Math.abs(stage.ar - 1.6) < 0.01, `the stage is the picture's shape (${stage.ar.toFixed(3)})`);
    assert.ok(stage.w <= stage.col + 1 && Math.abs(stage.mid) <= 1, `in the column, centred (${JSON.stringify(stage)})`);
    assert.ok(Math.abs(stage.cut) <= 1, `nothing of the picture is cut (${stage.cut.toFixed(1)}px)`);
    await page.click(".sl.next");
    assert.equal(await page.getAttribute(".slider", "data-at"), "1", "the next picture");
    assert.match((await txt(page, ".slcap .sltext"))[0], /the whole page, on a phone/, "its own caption under the stage");
    const tall = await page.evaluate(() => { const f = document.querySelector(".slide.on figure") as HTMLElement, i = f.querySelector("img")!, r = i.getBoundingClientRect(); return { cls: f.classList.contains("tall"), ar: f.style.getPropertyValue("--ar"), fit: getComputedStyle(i).objectFit, pos: getComputedStyle(i).objectPosition, w: r.width, h: r.height }; });
    assert.deepEqual([tall.cls, tall.ar, tall.fit, tall.pos], [true, "0.46", "cover", "50% 0%"], "laid out as a phone screen, its top part shown");
    assert.ok(tall.w >= 120, `never a sliver (${tall.w}px wide)`);
    // Clicking it opens the whole page in the viewer.
    // Retake it with a pasted screenshot.
    await page.keyboard.press("r");
    await page.waitForSelector("#note:focus");
    assert.equal(await page.textContent(".comment .hint"), "Paste or drop a screenshot");
    await page.fill("#note", "The chips are too small.");
    await page.evaluate(async () => {
      const c = document.createElement("canvas"); c.width = 40; c.height = 30; c.getContext("2d")!.fillRect(0, 0, 40, 30);
      const blob: Blob = await new Promise((ok) => c.toBlob((b) => ok(b!), "image/png"));
      const dt = new DataTransfer(); dt.items.add(new File([blob], "shot.png", { type: "image/png" }));
      document.getElementById("comment")!.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    });
    await page.waitForSelector(".comment .shots .shot img");
    assert.equal(await page.inputValue("#note"), "The chips are too small.", "the words stay as typed");
    await page.click("#saveChange");
    await page.waitForSelector("#sendBtn");
    const sent = page.waitForRequest((r) => r.url().endsWith("/api/approve/send"));
    await page.click("#sendBtn");
    const body = JSON.parse((await sent).postData() || "{}");
    assert.equal(body.decisions[0].pictures.length, 1);
    assert.match(body.decisions[0].pictures[0], /^data:image\/png;base64,/);
    await page.waitForFunction(() => /Sent/.test(document.body.textContent || ""));
    const d = listItems(root).find((x) => x.id === it.id)!.decision!;
    assert.deepEqual([d.verdict, d.comment, d.pictures], ["change", "The chips are too small.", ["notes/1.png"]]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); }
});

test("Screening · N sits at the right of every page's header while anything waits, follows along, and is gone when nothing does", { timeout: 60_000 }, async () => {
  const { root, made } = workspace();
  three(root, made);
  const srv = await serveApprove(root);
  const count = await fetch(`${srv.url}/api/approve/count`, { headers: { "x-retake-token": "t" } }).then((r) => r.json());
  assert.deepEqual(count, { waiting: 3 }, "every project and release");
  await srv.close();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    let n = 2;
    await page.route("http://h.test/**", (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/brand.js") return route.fulfill({ contentType: "text/javascript", body: read("brand.js") });
      if (u.pathname === "/brand.css") return route.fulfill({ contentType: "text/css", body: read("brand.css") });
      if (u.pathname === "/api/approve/count") return route.fulfill({ contentType: "application/json", body: JSON.stringify({ waiting: n }) });
      return route.fulfill({ contentType: "text/html", body: `<!doctype html><link rel=stylesheet href=/brand.css><script>window.__retakeToken="t"</script><header class="rt-top"><a class="rt-brand" href="/">Retake</a><span class="rt-sp"></span><a href="/watch/sessions">Sessions</a></header><script src="/brand.js"></script>` });
    });
    for (const p of ["/demos", "/prototype", "/watch/activity"]) {
      await page.goto(`http://h.test${p}`);
      await page.waitForSelector(".rt-top .rt-screening");
      assert.equal(await page.textContent(".rt-screening"), "Screening · 2", p);
      assert.equal(await page.getAttribute(".rt-screening", "href"), "/watch/screening");
      assert.ok(await page.evaluate(() => document.querySelector(".rt-top")!.lastElementChild!.classList.contains("rt-screening")), "at the header's right end");
    }
    n = 5; await page.evaluate(() => dispatchEvent(new Event("focus")));
    await page.waitForFunction(() => document.querySelector(".rt-screening")?.textContent === "Screening · 5");
    n = 0; await page.evaluate(() => dispatchEvent(new Event("focus")));
    await page.waitForFunction(() => !document.querySelector(".rt-screening"));
    n = 1; await page.goto("http://h.test/watch/screening"); await page.waitForTimeout(500);
    assert.equal(await page.locator(".rt-screening").count(), 0, "not on Screening itself");
  } finally { await browser.close(); }
});

test("at 390 and 1440, light and dark, nothing spills sideways and the three choices stay in reach", { timeout: 90_000 }, async () => {
  const { root, made } = workspace();
  three(root, made);
  const srv = await serveApprove(root);
  const browser = await chromium.launch({ headless: true });
  try {
    for (const scheme of ["light", "dark"] as const) for (const width of [390, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: width < 500 ? 844 : 900 }, colorScheme: scheme });
      await page.goto(`${srv.url}/watch/approve`);
      await page.waitForSelector("#item video");
      // Every item's place, the second (with its question) too.
      await page.click(".place button[data-go='1']");
      await page.waitForSelector("#ask");
      // A string, not a function: the test runner's helpers around named functions do not exist in the page.
      const m = await page.evaluate(`(() => ({
        scroll: document.documentElement.scrollWidth, inner: innerWidth, h: innerHeight,
        bg: getComputedStyle(document.body).backgroundColor, ink: getComputedStyle(document.querySelector("h1")).color,
        moves: [...document.querySelectorAll(".moves button")].map((b) => { const r = b.getBoundingClientRect(); return [r.left, r.right, r.bottom]; }),
        pills: [...document.querySelectorAll(".place button")].map((b) => { const r = b.getBoundingClientRect(); return [r.left, r.right, b.scrollWidth - b.clientWidth]; }),
      }))()`) as { scroll: number; inner: number; h: number; bg: string; ink: string; moves: number[][]; pills: number[][] };
      const tag = `${scheme} ${width}`;
      assert.ok(m.scroll <= m.inner, `${tag}: the page is wider than the window (${m.scroll} > ${m.inner})`);
      assert.ok(m.moves.every(([l, r, b]) => l >= 0 && r <= m.inner && b <= m.h), `${tag}: a choice is out of reach ${JSON.stringify(m.moves)}`);
      assert.ok(m.pills.every(([l, r, over]) => l >= 0 && r <= m.inner && over <= 0), `${tag}: a pill is cut ${JSON.stringify(m.pills)}`);
      assert.notEqual(m.bg, m.ink, `${tag}: the words are the colour of the page`);
      const dark = (c: string) => { const [r, g, b] = c.match(/\d+/g)!.map(Number); return r + g + b < 200; };
      assert.equal(dark(m.bg), scheme === "dark", `${tag}: the page follows the Mac (${m.bg})`);
      assert.equal(dark(m.ink), scheme === "light", `${tag}: the words follow the Mac (${m.ink})`);
      // The comment box opens inside the window too.
      await page.keyboard.press("r");
      await page.waitForSelector("#note");
      const note = await page.locator("#note").boundingBox();
      assert.ok(note && note.x >= 0 && note.x + note.width <= width, `${tag}: the comment box spills`);
      await page.close();
    }
  } finally { await browser.close(); await srv.close(); }
});

/** A round of versions as a question over a page he can use, and a plain picture after it. */
function round(root: string, made: string) {
  const t0 = Date.parse("2027-01-02T01:00:00Z");
  const q = addItem(root, { title: "Which header should Retake use next?", short: "Next header", what: "A round of header versions, each working in the real window.", look: ["Switch between the versions at the top of the live page."],
    media: [{ path: path.join(made, "page"), caption: "the header round, as it opens", still: path.join(made, "rooms.png") }], ask: { question: "Which header should Retake use next?", choices: ["One menu", "Tab menu", "Quiet line", "Area row", "Area bar"] } }, new Date(t0));
  const p = addItem(root, { title: "Cleaner screens", short: "Cleaner", what: "Every screen drops the words it did not need.", media: [{ path: path.join(made, "rooms.png") }] }, new Date(t0 + 1000));
  return [q, p];
}

test("a question over a page: Try them live comes first as the one main button, the choices right under it, then the still; nothing looks chosen, not even with the keyboard", { timeout: 90_000 }, async () => {
  const { root, made } = workspace();
  const [q] = round(root, made);
  const srv = await serveApprove(root);
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [width, height] of [[1440, 900], [390, 844]] as const) for (const scheme of ["light", "dark"] as const) {
      const tag = `${width} ${scheme}`;
      const page = await browser.newPage({ viewport: { width, height }, colorScheme: scheme });
      await page.goto(`${srv.url}/watch/screening#${q.id}`);
      await page.waitForSelector("#ask");
      // The way to try them: a button in plain words, to the live page, in this same tab (with its bar back).
      const t = page.locator("#tryLive");
      assert.equal((await t.textContent())?.replace(/\s+/g, " ").trim(), "Try them live", tag);
      assert.deepEqual([await t.getAttribute("href"), await t.getAttribute("target")], [`/approve-files/${q.id}/page/index.html?from=screening`, null], tag);
      // See it, then decide: the line, the try button, the choices, then the still.
      assert.ok(await page.evaluate(`(() => { const o = [".what", "#try", "#ask", ".slider"].map((s) => document.querySelector(s)); return o.every((e, i) => !i || !!(o[i - 1].compareDocumentPosition(e) & 4)); })()`), `${tag}: line, try it, choices, still`);
      // One main button on the page, and no second, quieter way to the same page.
      assert.deepEqual(await page.$$eval("#app .rt-btn.go", (es) => es.map((e) => e.id)), ["tryLive"], `${tag}: one main button`);
      assert.equal(await page.locator("#app a", { hasText: "Open it live" }).count(), 0, `${tag}: the small link is gone`);
      // On a laptop both are in the first view, above the Keep bar.
      if (width > 760) {
        const v = await page.evaluate(`(() => { const bar = document.getElementById("bar").getBoundingClientRect().top; return [document.getElementById("tryLive"), ...document.querySelectorAll("#ask [data-approve]")].every((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= bar; }); })()`);
        assert.ok(v, `${tag}: the try button and the choices are not all in the first view`);
      }
      // Nothing looks chosen: not as it opens, not after Keep (K) asks which, not with the keyboard on a choice.
      const looks = () => page.evaluate(`[...document.querySelectorAll("#ask [data-approve]")].map((b) => { const c = getComputedStyle(b), t = getComputedStyle(b, "::before").content; return [b.getAttribute("aria-pressed"), c.borderColor, c.backgroundColor, t === "none" || t === "normal" ? "" : t, c.outlineStyle].join(" | "); })`) as Promise<string[]>;
      const plain = (xs: string[], why: string) => { assert.ok(xs.every((x) => x.startsWith("false | ") && !x.includes("✓")), `${tag} ${why}: ${xs.join(" / ")}`); assert.equal(new Set(xs.map((x) => x.split(" | ").slice(0, 4).join())).size, 1, `${tag} ${why}: one choice looks unlike the others: ${xs.join(" / ")}`); };
      plain(await looks(), "as it opens");
      await page.keyboard.press("k");
      await page.waitForFunction(() => /Keep which\?/.test(document.getElementById("said")?.textContent || ""));
      plain(await looks(), "after K");
      assert.equal(await page.evaluate(`!!document.activeElement.closest("#ask")`), false, `${tag}: K put the focus on a choice`);
      await page.focus("#ask [data-approve='One menu']"); await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab");
      const focused = await looks();
      plain(focused, "with the keyboard on the first");
      assert.match(focused[0], /\| dashed$/, `${tag}: keyboard focus is a dashed ring, not a pick`);
      // A pick is what looks picked.
      await page.keyboard.press("2");
      await page.click(".place button[data-go='0']");
      await page.waitForSelector("#ask");
      const picked = await looks();
      assert.ok(picked[1].startsWith("true | ") && picked[1].includes("✓") && picked.filter((x) => x.startsWith("true")).length === 1, `${tag}: the pick shows: ${picked.join(" / ")}`);
      await page.evaluate(() => localStorage.clear());
      await page.close();
    }
  } finally { await browser.close(); await srv.close(); }
});

test("a live page opens in the same tab with a bar back to its item: Back, the bar's or the browser's, lands on that item where he was; the bar covers nothing of the page", { timeout: 120_000 }, async () => {
  const { root, made } = workspace();
  // A round of versions with a control at its very top and a page taller than a screen, as a header round is.
  fs.mkdirSync(path.join(made, "versions"), { recursive: true });
  fs.writeFileSync(path.join(made, "versions", "index.html"), `<!doctype html><html><head><title>Header round</title><style>body{margin:0;font:16px sans-serif}header{display:flex;gap:8px;padding:8px}</style></head><body><header><button id="v1">One menu</button><button id="v2">Tab menu</button></header><h1>Header round</h1><div style="height:2400px"></div></body></html>`);
  const t0 = Date.parse("2027-01-02T01:00:00Z");
  // Another item first, so landing on the first item would be landing on the wrong one.
  addItem(root, { title: "Cleaner screens", short: "Cleaner", what: "Every screen drops the words it did not need.", look: ["One.", "Two.", "Three."], media: [{ path: path.join(made, "rooms.png") }] }, new Date(t0));
  const q = addItem(root, { title: "Which header should Retake use next?", short: "Next header", what: "A round of header versions, each working in the real window.", look: ["Switch between the versions at the top of the live page.", "Each keeps the same menu.", "The last one is the quietest."],
    media: [{ path: path.join(made, "versions"), still: path.join(made, "rooms.png") }], ask: { question: "Which header should Retake use next?", choices: ["One menu", "Tab menu", "Quiet line"] } }, new Date(t0 + 1000));
  const d = addItem(root, { title: "The mark when your agent stops", short: "Stopped mark", what: "Red or plain.", media: [{ path: path.join(made, "versions"), still: path.join(made, "rooms.png") }], ask: { question: "Which?", choices: ["Red", "Plain"] } }, new Date(t0 + 2000));
  sendDecisions(root, [{ id: d.id, verdict: "approved", choice: "Red" }]);
  const srv = await serveApprove(root);
  const browser = await chromium.launch({ headless: true });
  const stills = process.env.RETAKE_TEST_STILLS;
  try {
    // Raw: the bar only when opened from Screening; the page still runs sandboxed, and its back names the place.
    const raw = async (q2: string) => { const r = await fetch(`${srv.url}/approve-files/${q.id}/versions/index.html${q2}`); return { csp: r.headers.get("content-security-policy"), body: await r.text() }; };
    const plain = await raw(""), fromS = await raw("?from=screening");
    assert.ok(!plain.body.includes("retake-back"), "a page asked for by itself (a still, a frame) carries no bar");
    assert.equal(fromS.csp, "sandbox allow-scripts allow-forms");
    assert.match(fromS.body, new RegExp(`<body><style>[^<]*</style><nav id="retake-back" aria-label="Retake"><a href="/watch/screening#${q.id}">`));
    assert.match(fromS.body, /Back to Screening<\/a><span class="d" aria-hidden="true">·<\/span><span class="t">Next header<\/span>/);
    assert.match((await (await fetch(`${srv.url}/approve-files/${d.id}/versions/index.html?from=screening`)).text()), /href="\/watch\/screening#decided"/, "a decided item's page leads back to Decided");
    assert.match((await (await fetch(`${srv.url}/approve-files/${q.id}/${q.media[0].still}?from=screening`)).headers.get("content-type")) ?? "", /image\/png/, "a picture is sent as it is");

    for (const [width, height] of [[1440, 900], [390, 844]] as const) for (const scheme of ["light", "dark"] as const) {
      const tag = `${width} ${scheme}`;
      const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme });
      const page = await ctx.newPage();
      const errors: string[] = [], popups: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      ctx.on("page", (p) => popups.push(p.url()));
      await page.goto(`${srv.url}/watch/screening`);
      await page.waitForSelector("#item");
      assert.equal(await page.textContent("h1"), "Cleaner screens", `${tag}: it opens on the first`);
      await page.click(".place button[data-go='1']");
      await page.waitForSelector("#tryLive");
      // Where he was: the button in the middle of the screen, the page scrolled down to it when it is taller.
      await page.evaluate(() => document.getElementById("tryLive")!.scrollIntoView({ block: "center" }));
      const y = await page.evaluate(() => Math.round(scrollY));
      if (width < 760) assert.ok(y > 0, `${tag}: the page was scrolled`);
      await Promise.all([page.waitForURL(/\/approve-files\//), page.click("#tryLive")]);
      assert.deepEqual(popups, [], `${tag}: no tab of its own`);
      assert.equal(new URL(page.url()).pathname, `/approve-files/${q.id}/versions/index.html`);
      // The bar: across the top, in the page's flow, its words, and the page's own controls free under it.
      const bar = page.locator("#retake-back");
      assert.equal((await bar.textContent())?.replace(/\s+/g, " ").trim(), "←Back to Screening·Next header", tag);
      const geo = await page.evaluate(() => {
        const b = document.getElementById("retake-back")!.getBoundingClientRect(), v = document.getElementById("v1")!.getBoundingClientRect();
        const hit = document.elementFromPoint(v.left + v.width / 2, v.top + v.height / 2);
        return { top: b.top, left: b.left, width: b.width, height: b.height, under: v.top >= b.bottom, free: hit?.id === "v1", wide: document.documentElement.scrollWidth <= innerWidth, pos: getComputedStyle(document.getElementById("retake-back")!).position };
      });
      assert.deepEqual([geo.top, geo.left, geo.width, geo.under, geo.free, geo.wide, geo.pos], [0, 0, width, true, true, true, "relative"], `${tag}: ${JSON.stringify(geo)}`);
      assert.ok(geo.height >= 44 && geo.height <= 48, `${tag}: a thin bar, ${geo.height}px`);
      if (stills) { fs.mkdirSync(stills, { recursive: true }); await page.screenshot({ path: path.join(stills, `live-page-back-bar-${width}-${scheme}.png`) }); }
      // The bar's Back: the same item, at the same spot.
      await Promise.all([page.waitForURL(/\/watch\/screening/), page.click("#retake-back a")]);
      await page.waitForSelector("#item");
      assert.equal(new URL(page.url()).hash, `#${q.id}`, tag);
      assert.equal(await page.getAttribute("#item", "data-id"), q.id, `${tag}: back on the item he left`);
      await page.waitForFunction((want) => Math.abs(scrollY - want) <= 2 || document.documentElement.scrollHeight - innerHeight < want, y);
      const back = await page.evaluate(() => Math.round(scrollY)), most = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      assert.ok(Math.abs(back - Math.min(y, most)) <= 2, `${tag}: scrolled back to ${back}, was ${y}`);
      if (stills) await page.screenshot({ path: path.join(stills, `back-in-screening-${width}-${scheme}.png`) });
      // The browser's Back works as well: to the live page, and Back again from there to the item.
      await page.click("#tryLive");
      await page.waitForSelector("#retake-back");
      await page.goBack();
      await page.waitForSelector("#item");
      assert.equal(await page.getAttribute("#item", "data-id"), q.id, `${tag}: the browser's Back lands on the item too`);
      assert.deepEqual(errors, [], tag);
      await ctx.close();
    }
    // From Decided: the decided page's Try goes the same way, and its bar leads back to Decided.
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${srv.url}/watch/screening#decided`);
    await page.waitForSelector("details.dec");
    await page.click(`details.dec[data-id="${d.id}"] summary`);
    await Promise.all([page.waitForURL(/\/approve-files\//), page.click(`details.dec[data-id="${d.id}"] .try a`)]);
    await Promise.all([page.waitForURL(/\/watch\/screening/), page.click("#retake-back a")]);
    await page.waitForSelector("details.dec");
    assert.equal(new URL(page.url()).hash, "#decided");
    assert.equal(await page.evaluate((id) => (document.querySelector(`details.dec[data-id="${id}"]`) as HTMLDetailsElement).open, d.id), true, "the row he opened is open again");
  } finally { await browser.close(); await srv.close(); }
});

test("a page open while its window restarts keeps its place: the new token is fetched by itself, pictures asked for meanwhile load, and Send goes through", { timeout: 90_000 }, async () => {
  const { root, made } = workspace();
  const [q] = round(root, made);
  const deps = { root, token: "before" };
  let srv = await serveApprove(root, deps);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 560 } });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${srv.url}/watch/screening#${q.id}`);
    await page.waitForSelector("#ask");
    await page.waitForFunction(() => [...document.querySelectorAll("#app img")].every((i) => (i as HTMLImageElement).naturalWidth > 0));
    await page.evaluate(() => scrollTo(0, 240));
    const y = await page.evaluate(() => scrollY);
    assert.ok(y > 100, "the page scrolls");
    // The window goes away: the page is looked at again and its picture asked for while nothing answers.
    await srv.close();
    await page.evaluate(() => { dispatchEvent(new Event("focus")); const i = document.querySelector("#app img")!; i.setAttribute("src", i.getAttribute("src") + "?while=away"); });
    await new Promise((ok) => setTimeout(ok, 1200));
    // It comes back with a token of its own, as a restarted window does.
    deps.token = "after";
    srv = await serveApprove(root, deps);
    await page.waitForFunction(() => (window as unknown as { __retakeToken: string }).__retakeToken === "after", null, { timeout: 20_000 }).catch(() => {});
    await page.evaluate(() => dispatchEvent(new Event("focus")));
    await page.waitForFunction(() => [...document.querySelectorAll("#app img")].every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0), null, { timeout: 20_000 });
    await page.waitForFunction(() => (window as unknown as { __retakeToken: string }).__retakeToken === "after", null, { timeout: 20_000 });
    assert.equal(await page.textContent("h1"), "Which header should Retake use next?", "the same item");
    assert.equal(await page.evaluate(() => scrollY), y, "the same place on it");
    assert.equal(await page.locator("#empty").count(), 0, "never 'Nothing to look at'");
    // Decided and sent on the new token, with no reload.
    await page.keyboard.press("3");
    await page.waitForSelector(".place button[data-go='1'][aria-current='true']");
    await page.keyboard.press("k");
    await page.click(".place .send");
    await page.click("#sendBtn");
    await page.waitForSelector("#sent");
    assert.equal(listItems(root).find((i) => i.id === q.id)!.decision!.choice, "Quiet line");
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); }
});

test("the agent's tools are there, say when to use them, and are named in what agents read", () => {
  const tools = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "operator", "tools.ts"), "utf8");
  const desc = (name: string) => new RegExp(`registerTool\\("${name}", \\{ description: "([^"]+)"`).exec(tools)?.[1] ?? "";
  const add = desc("to_approve"), get = desc("approvals");
  assert.match(add, /one item per decision/);
  assert.match(tools, /short: z\.string\(\)\.optional\(\)\.describe\("give it: 1–3 words/);
  assert.match(add, /Every item needs at least one picture/);
  assert.match(add, /the default is a still: give `\{ url, width \}`/);
  assert.match(add, /A change a person clicks through \(a flow[^)]*\) gets a recorded run: give `\{ run: \{ url, steps, show \} \}`/);
  assert.match(add, /Only for the 2–3 flows a release touches; everything else stays a still/);
  assert.match(add, /A video by path only where the change is motion a still can't show/);
  assert.match(add, /wording or setting change included/i);
  assert.match(add, /Screening/);
  assert.match(add, /Never use this for a question that blocks you right now: that is `ask`/);
  assert.match(get, /word for word/);
  assert.match(get, /act on them as their feedback/);
  assert.match(get, /wait=true/);
  for (const f of ["AGENTS.md", "skill/SKILL.md", "docs/approve.md"]) {
    const t = fs.readFileSync(path.join(import.meta.dirname, "..", f), "utf8");
    assert.match(t, /`to_approve`/, f);
    assert.match(t, /`approvals`/, f);
    assert.match(t, /retake screening/, f);
    assert.match(t, /Screening/, f);
  }
});
