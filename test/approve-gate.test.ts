/* The gate in front of Screening (docs/approve.md, src/approve/gate.ts): stills taken from an address instead of a
   recording, a first-time look by a model with no context (faked here: never the real `claude`), a still put against
   the one the person kept, the person's notes written into taste.md, a release's lines screened before it ships,
   the queue grouped by app and by release, and no "switch your agents" from a throwaway copy. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";
import { describeDecisions, getItem, isWaiting, keptStill, listItems, sendDecisions } from "../src/approve/store.js";
import { firstLook, firstLookPrompt, layOut, readingOf, refuseAddress, type Shooter } from "../src/approve/gate.js";
import { ffmpegBin } from "../src/media-bin.js";
import { lineTitle, lineWhat, releaseStatus, reviewRelease, statusSentence } from "../src/approve/release.js";
import { encodePng, decodePng } from "../src/watch/compare.js";
import { markSpace } from "../src/watch/spaces.js";
import { approveRoutes } from "../src/ui/approve-routes.js";
import { checkRequest, readBodyLimited, MAX_BODY } from "../src/ui/guard.js";
import { offersSwitch, updateRoutes } from "../src/ui/update-routes.js";
import { VERSION } from "../src/paths.js";

process.env.RETAKE_MODEL = "none";
const REPO = path.join(import.meta.dirname, "..");
const UI = path.join(REPO, "src", "ui");
const PORT = Number(process.env.APPROVE_GATE_TEST_PORT) || 4487; // its own: autostart.test.ts has 4477, and the files run side by side

function workspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-gate-test-"));
  fs.mkdirSync(path.join(root, "watch", "larkspur"), { recursive: true });
  fs.writeFileSync(path.join(root, "watch", "larkspur", "find-a-room.mjs"), `export const title = "Find a room";\nexport default async () => {};\n`);
  fs.writeFileSync(path.join(root, "watch", "larkspur", "project.json"), JSON.stringify({ name: "Larkspur" }));
  return root;
}

/** A picture of one colour, with a block of another where `mark` says. */
function picture(w: number, h: number, rgb: [number, number, number], mark?: { x: number; y: number; size: number; rgb: [number, number, number] }) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4, inMark = mark && x >= mark.x && x < mark.x + mark.size && y >= mark.y && y < mark.y + mark.size;
    const c = inMark ? mark!.rgb : rgb;
    data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
  }
  return encodePng({ width: w, height: h, data });
}

/** A shooter that never opens a browser: it writes the picture the test hands it and names the page. */
function fakeShooter(next: () => Buffer, calls: string[] = []): Shooter {
  return async ({ url, width, out }) => { calls.push(`${url}@${width}`); fs.writeFileSync(out, next()); return { title: "Rooms · Larkspur" }; };
}

// ---------- 1. pictures without recording ----------

test("a mark on a still is kept as parts of its picture: from the page's pixels at that width, or given as parts; one outside is refused", async () => {
  const root = workspace();
  const shoot: Shooter = async ({ out, width, height }) => { fs.writeFileSync(out, picture(width, height, [240, 240, 240])); return { title: "Rooms" }; };
  const { item } = await layOut(root, { title: "Rooms: the chips", what: "Rooms has chips for size.", media: [{ url: "localhost:4999/rooms", width: 1440, mark: { x: 360, y: 90, w: 144, h: 45 } }, { url: "localhost:4999/rooms", width: 390, mark: { x: 0.1, y: 0.2, w: 0.3, h: 0.1, kind: "broke" } }] }, { shoot });
  assert.deepEqual(item.media[0].mark, { x: 0.25, y: 0.1, w: 0.1, h: 0.05 });
  assert.deepEqual(item.media[1].mark, { x: 0.1, y: 0.2, w: 0.3, h: 0.1, kind: "broke" });
  assert.deepEqual(getItem(root, item.id)!.media[0].mark, { x: 0.25, y: 0.1, w: 0.1, h: 0.05 }, "kept in the item");
  await assert.rejects(layOut(root, { title: "Rooms: off", what: "x", media: [{ url: "localhost:4999/rooms", width: 1440, mark: { x: 1500, y: 0, w: 10, h: 10 } }] }, { shoot }), /outside its picture/);
});

test("a still can be taken with the Mac in dark: the shooter is told, the caption says so, and it is kept apart from the light one", async () => {
  const root = workspace();
  const asked: (string | undefined)[] = [];
  const shoot: Shooter = async ({ out, scheme }) => { asked.push(scheme); fs.writeFileSync(out, picture(390, 300, scheme === "dark" ? [20, 20, 20] : [240, 240, 240])); return { title: "Rooms · Larkspur" }; };
  const { item } = await layOut(root, { title: "Rooms in the dark", what: "Rooms reads on a dark Mac.", media: [{ url: "localhost:4999/rooms", width: 390, scheme: "dark" }, { url: "localhost:4999/rooms", width: 390 }] }, { shoot });
  assert.deepEqual(asked, ["dark", undefined], "dark when asked; as before otherwise");
  assert.deepEqual(item.media.map((m) => [m.scheme ?? null, m.caption]), [["dark", "Rooms · Larkspur, on a phone, dark"], [null, "Rooms · Larkspur, on a phone"]]);
  assert.equal(getItem(root, item.id)!.media[0].scheme, "dark", "kept in the item");
});

test("an address becomes a still kept in the item; an address off this computer is refused unless it is a test space", async () => {
  const root = workspace();
  const calls: string[] = [];
  const shoot = fakeShooter(() => picture(390, 300, [240, 240, 240]), calls);
  const { item, notes } = await layOut(root, { title: "Rooms: filter by size", what: "Rooms has chips for size.", media: [{ url: "localhost:4999/rooms", width: 390 }, { url: "http://127.0.0.1:4999/rooms" }] }, { shoot });
  assert.deepEqual(calls, ["http://localhost:4999/rooms@390", "http://127.0.0.1:4999/rooms@1440"], "a phone at 390, a laptop at 1440 by default");
  assert.equal(item.media.length, 2);
  assert.deepEqual([item.media[0].url, item.media[0].width, item.media[0].caption], ["http://localhost:4999/rooms", 390, "Rooms · Larkspur, on a phone"]);
  assert.equal(item.media[1].caption, "Rooms · Larkspur, on a laptop");
  for (const m of item.media) assert.ok(fs.existsSync(path.join(root, "approve", item.id, m.file)), `${m.file} is inside the item`);
  assert.deepEqual(item.firstLook, { state: "none", why: "first-time looks are off here (RETAKE_MODEL=none)" });
  assert.ok(notes.includes("Not checked by a first-time look: first-time looks are off here (RETAKE_MODEL=none)."));

  // Not on this computer: refused before any browser is opened, and nothing is left behind.
  const before = calls.length;
  await assert.rejects(layOut(root, { title: "Pricing", what: "x", media: [{ url: "https://example.com/pricing" }] }, { shoot }), /example\.com is not on this computer and not marked as a test space/);
  assert.equal(calls.length, before);
  assert.equal(listItems(root).length, 1);
  assert.match(refuseAddress(root, "file:///etc/passwd")!, /not a web address/);
  // Said to be a test space in Watch: then it may be pictured.
  markSpace(root, "https://staging.example.com", true);
  assert.equal(refuseAddress(root, "https://staging.example.com/pricing"), null);
  await assert.rejects(layOut(root, { title: "Pricing", what: "x", media: [{ url: "http://localhost:1/x", width: 100 }] }, { shoot }), /320 to 2560/);
  await assert.rejects(layOut(root, { title: "Pricing", what: "x", media: [] }, { shoot }), /at least one picture/);
});

test("a real still: Retake opens a page on this computer headlessly, at a phone's width, and an agent's HTML page is shown as a still", { timeout: 60_000 }, async () => {
  const root = workspace();
  const server = http.createServer((req, res) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(`<!doctype html><title>Rooms · Larkspur</title><body style="margin:0;background:#fff"><h1 style="font:30px sans-serif">Rooms</h1>`); });
  await new Promise<void>((ok) => server.listen(PORT, "127.0.0.1", ok));
  try {
    const page = path.join(root, "made", "empty");
    fs.mkdirSync(page, { recursive: true });
    fs.writeFileSync(path.join(page, "index.html"), "<!doctype html><title>Empty</title><h1>No room fits</h1>");
    const { item } = await layOut(root, { title: "Rooms on a phone", what: "Rooms reads on a phone.", media: [{ url: `http://127.0.0.1:${PORT}/rooms`, width: 390 }, { path: page }] });
    const still = decodePng(fs.readFileSync(path.join(root, "approve", item.id, item.media[0].file)));
    assert.deepEqual([still.width, still.height], [780, 1688], "390 × 844 at twice the pixels");
    assert.equal(item.media[0].caption, "Rooms · Larkspur, on a phone", "named by the page's own title");
    assert.equal(item.media[1].file, "empty/index.html");
    assert.ok(item.media[1].still && fs.existsSync(path.join(root, "approve", item.id, item.media[1].still)), "the page has a still of itself");
  } finally { server.close(); }
});

// ---------- 3. it doesn't look off ----------

test("a still whose layout looks off holds the item back, tells the agent, and the same item laid out again takes its place", async () => {
  const root = workspace();
  let off = ["the page scrolls sideways: 620px wide in a 390px window"];
  const shoot: Shooter = async ({ out, width, height }) => { fs.writeFileSync(out, picture(width, height, [240, 240, 240])); return { title: "Rooms", faults: off }; };
  const first = await layOut(root, { title: "Rooms on a phone", what: "Rooms reads on a phone.", media: [{ url: "localhost:4999/rooms", width: 390 }] }, { shoot });
  assert.deepEqual(first.item.looksOff, ["Rooms, on a phone: the page scrolls sideways: 620px wide in a 390px window"]);
  assert.equal(isWaiting(getItem(root, first.item.id)!), false, "held back: the person does not see it");
  assert.ok(first.notes.some((n) => /^Held back: the person won't see it until it is laid out again\. Looks off: Rooms, on a phone: the page scrolls sideways/.test(n)), first.notes.join("\n"));
  assert.match(describeDecisions(root), /Looks off \(1\), held back from the person until it is laid out again[^]*- Rooms on a phone \[rooms-on-a-phone\]: Rooms, on a phone: the page scrolls sideways/);
  // fixed, and laid out again under the same title: it takes the held item's place, and now waits for the person
  off = [];
  const again = await layOut(root, { title: "Rooms on a phone", what: "Rooms reads on a phone.", media: [{ url: "localhost:4999/rooms", width: 390 }] }, { shoot });
  assert.equal(again.item.id, first.item.id);
  assert.equal(again.item.looksOff, undefined);
  assert.equal(listItems(root).length, 1);
  assert.equal(isWaiting(getItem(root, again.item.id)!), true);
  assert.doesNotMatch(describeDecisions(root), /Looks off/);
});

test("a real still is checked in the page as it is taken: a page wider than the phone, text squeezed to one side", { timeout: 60_000 }, async () => {
  const root = workspace();
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(req.url === "/wide" ? `<!doctype html><title>Wide</title><body style="margin:0"><div style="width:620px;height:40px;background:#ddd"></div>`
      : `<!doctype html><title>Fine</title><body style="margin:0;padding:16px"><h1 style="font:24px sans-serif">Rooms</h1><p style="font:16px sans-serif">Every room in the building, with what it has and when it is free.</p>`);
  });
  await new Promise<void>((ok) => server.listen(PORT, "127.0.0.1", ok));
  try {
    const wide = await layOut(root, { title: "Wide", what: "x", media: [{ url: `http://127.0.0.1:${PORT}/wide`, width: 390 }] });
    assert.ok(wide.item.looksOff?.some((l) => /the page scrolls sideways: 620px wide in a 390px window/.test(l)), JSON.stringify(wide.item.looksOff));
    const fine = await layOut(root, { title: "Fine", what: "x", media: [{ url: `http://127.0.0.1:${PORT}/fine`, width: 390 }] });
    assert.equal(fine.item.looksOff, undefined, JSON.stringify(fine.item.looksOff));
  } finally { server.close(); }
});

// ---------- 2. a stranger gets it ----------

test("the first-time look: one fixed question with the pictures, the reading kept, a contradiction marked and told to the agent", async () => {
  const root = workspace();
  const shoot = fakeShooter(() => picture(400, 300, [250, 250, 250]));
  const asked: { prompt: string; images: string[] }[] = [];
  const reader = (answer: string) => async (prompt: string, images: string[]) => { asked.push({ prompt, images }); return answer; };
  const { item, notes } = await layOut(root, { title: "Rooms: filter by size", what: "Rooms has chips for size.", media: [{ url: "http://localhost:4999/rooms" }] }, { shoot, read: reader("") });
  assert.deepEqual(item.firstLook, { state: "pending" }, "left for after the answer: adding is never slowed by it");
  assert.match(notes.at(-1)!, /A first-time look is reading it now/);

  const f = await firstLook(root, item.id, { read: reader('{"screen":"a list of meeting rooms","would_do":"pick a size to narrow the list","contradicts":false}') });
  assert.deepEqual(f, { state: "read", reading: "A list of meeting rooms. Pick a size to narrow the list.", unclear: false });
  assert.equal(asked.length, 1, "one call per item");
  assert.equal(asked[0].prompt, firstLookPrompt("Rooms has chips for size."), "the fixed question");
  assert.ok(asked[0].prompt.indexOf("Rooms has chips") > asked[0].prompt.indexOf("what a first-time person would do"), "the reading is asked for before the item's own words");
  assert.equal(asked[0].images.length, 1);
  assert.deepEqual(getItem(root, item.id)!.firstLook, f, "kept on the item");

  const b = (await layOut(root, { title: "Bookings heading", what: "Bookings is headed Your bookings.", media: [{ url: "http://localhost:4999/bookings" }] }, { shoot, read: reader("") })).item;
  const g = await firstLook(root, b.id, { read: reader('Sure! {"screen":"a sign-in form","would_do":"type an e-mail and a password","contradicts":true}') });
  assert.equal(g?.state === "read" && g.unclear, true);
  assert.match(describeDecisions(root), /Unclear to a first-time look \(1\)[\s\S]*- Bookings heading \[bookings-heading\]: it read it as “A sign-in form\. Type an e-mail and a password\.”/);
  // A model that fails says so plainly; RETAKE_MODEL=none with no reader never asks.
  const c = (await layOut(root, { title: "Today", what: "Today opens on what is next.", media: [{ url: "http://localhost:4999/today" }] }, { shoot, read: reader("") })).item;
  assert.equal((await firstLook(root, c.id, { read: async () => { throw new Error("not signed in"); } }))?.state, "none");
  assert.deepEqual(await firstLook(root, c.id), { state: "none", why: "first-time looks are off here (RETAKE_MODEL=none)" });
});

// ---------- 3. it doesn't change what you kept ----------

test("a kept still is the reference for its address and width: the next one that differs carries it beside the new one", async () => {
  const root = workspace();
  let next = picture(400, 300, [250, 250, 250]);
  const shoot = fakeShooter(() => next);
  const first = (await layOut(root, { title: "Rooms", what: "Rooms lists every room.", media: [{ url: "http://localhost:4999/rooms" }, { url: "http://localhost:4999/rooms", width: 390 }] }, { shoot })).item;
  assert.equal(first.changes, undefined, "nothing kept yet");
  assert.equal(keptStill(root, "http://localhost:4999/rooms", 1440), null);
  sendDecisions(root, [{ id: first.id, verdict: "approved" }], new Date("2026-12-30T10:00:00Z"));
  const kept = keptStill(root, "http://localhost:4999/rooms#top", 1440);
  assert.ok(kept && kept.at === "2026-12-30T10:00:00.000Z", "kept, its #part never counting");
  assert.ok(fs.existsSync(path.join(root, "approve", "kept", "index.json")));

  // The same picture: no change. A shift of one pixel's worth of noise: no change.
  const same = (await layOut(root, { title: "Rooms again", what: "Rooms lists every room.", media: [{ url: "http://localhost:4999/rooms" }] }, { shoot })).item;
  assert.equal(same.changes, undefined);
  // A block gone grey at the top: it changes what was kept.
  next = picture(400, 300, [250, 250, 250], { x: 20, y: 20, size: 60, rgb: [30, 30, 30] });
  const { item: moved, notes } = await layOut(root, { title: "Rooms with a banner", what: "Rooms shows a banner.", media: [{ url: "http://localhost:4999/rooms" }, { url: "http://localhost:4999/rooms", width: 900 }] }, { shoot });
  assert.equal(moved.changes?.length, 1, "only the width that was kept is compared");
  const c = moved.changes![0];
  assert.equal(c.file, moved.media[0].file);
  assert.equal(c.approved, "2026-12-30T10:00:00.000Z");
  assert.ok(fs.existsSync(path.join(root, "approve", moved.id, c.kept)), "the kept picture is copied into the item, so the page serves only the item's folder");
  assert.match(notes[0], /changes something the person kept on 30 Dec: http:\/\/localhost:4999\/rooms at 1440/);
  // A later keep moves the reference on.
  sendDecisions(root, [{ id: moved.id, verdict: "approved" }]);
  assert.equal((await layOut(root, { title: "Rooms, same banner", what: "Same.", media: [{ url: "http://localhost:4999/rooms" }] }, { shoot })).item.changes, undefined);
});

// ---------- 4. your words are remembered ----------

test("a Retake it with a note is written into taste.md in the person's words, marked as from Screening; nothing else is", async () => {
  const root = workspace();
  fs.writeFileSync(path.join(root, "taste.md"), "# Taste\n\nWhat the person called good.\n\n## 23 Dec 2026 · Watch\n\n- “keep it calm”\n");
  const shoot = fakeShooter(() => picture(400, 300, [250, 250, 250]));
  const a = (await layOut(root, { title: "Rooms: filter by size", what: "Chips.", media: [{ url: "http://localhost:4999/rooms" }], project: "Larkspur" }, { shoot })).item;
  const b = (await layOut(root, { title: "Today", what: "Today.", media: [{ url: "http://localhost:4999/today" }] }, { shoot })).item;
  const words = "The chips are too small,\nand “6+” reads like a code.";
  sendDecisions(root, [{ id: a.id, verdict: "change", comment: words }, { id: b.id, verdict: "approved" }], new Date(2026, 11, 31, 12, 5));
  const t = fs.readFileSync(path.join(root, "taste.md"), "utf8");
  assert.ok(t.startsWith("# Taste\n\nWhat the person called good.\n\n## 23 Dec 2026 · Watch\n\n- “keep it calm”\n"), "what was there stays word for word");
  assert.ok(t.endsWith("\n## 31 Dec 2026, 12:05 · Rooms: filter by size · Larkspur\n\n- Asked to retake it: “The chips are too small, and “6+” reads like a code.” (from Screening)\n"), t);
  assert.equal((t.match(/^## /gm) ?? []).length, 2, "a keep writes nothing");
});

// ---------- 5. release review ----------

test("a release's lines are screened one by one, each waiting for its still, and publishing refuses until every one is kept", async () => {
  const root = workspace();
  const notes = path.join(root, "site", "releases.json");
  fs.mkdirSync(path.dirname(notes), { recursive: true });
  fs.writeFileSync(notes, JSON.stringify({ releases: [{ version: "9.1.0", date: "2026-12-31", headline: "x", notes: [
    "Vandal: press Let Vandal loose on a project and Retake does what people really do. It ends on a receipt.",
    "When your agent finishes things for you, it lays them out in Retake. Review shows them one at a time.",
  ] }, { version: "9.0.0", notes: ["Old."] }] }));
  assert.deepEqual([lineTitle("Vandal: press it. Then more."), lineTitle("When your agent finishes things for you, it lays them out."), lineTitle("Your decisions go straight to your agent, your words exactly.")], ["Vandal", "When your agent finishes things for you", "Your decisions go straight to your agent"]);
  assert.equal(lineWhat("Vandal: press it. Then more."), "Vandal: press it.");

  assert.match(statusSentence(releaseStatus(root, { file: notes, version: "9.1.0" })), /^9\.1\.0 can't be published yet: its release note hasn't been screened/);
  assert.equal(releaseStatus(root, { file: notes, version: "8.0.0" }).ok, true, "no note, nothing to screen");
  const r = reviewRelease(root, { file: notes });
  assert.equal(r.version, "9.1.0", "the newest by default");
  assert.deepEqual(r.added.map((i) => [i.title, i.release, i.media.length]), [["Vandal", "9.1.0", 0], ["When your agent finishes things for you", "9.1.0", 0]]);
  assert.equal(reviewRelease(root, { file: notes }).added.length, 0, "again: nothing twice");
  assert.equal(listItems(root).filter(isWaiting).length, 0, "a line with no still yet waits for the agent, never for the person");
  assert.equal(statusSentence(releaseStatus(root, { file: notes, version: "9.1.0" })), "9.1.0 can't be published yet: 2 still need a picture (“Vandal”, “When your agent finishes things for you”).");

  // The agent attaches a still to a line: the same title, under the same release.
  const shoot = fakeShooter(() => picture(400, 300, [250, 250, 250]));
  const v = (await layOut(root, { title: "Vandal", what: "Vandal breaks things on purpose and ends on a receipt.", media: [{ url: "http://localhost:4999/vandal" }], release: "9.1.0" }, { shoot })).item;
  assert.equal(v.id, r.added[0].id, "it fills the line");
  assert.equal(listItems(root).filter((i) => i.release === "9.1.0").length, 2);
  const w = (await layOut(root, { title: "When your agent finishes things for you", what: "They wait in Screening.", media: [{ url: "http://localhost:4999/screening" }], release: "9.1.0" }, { shoot })).item;
  sendDecisions(root, [{ id: v.id, verdict: "approved" }, { id: w.id, verdict: "change", comment: "Show the dots." }]);
  assert.equal(statusSentence(releaseStatus(root, { file: notes, version: "9.1.0" })), "9.1.0 can't be published yet: 1 was sent back to retake (“When your agent finishes things for you”).");
  // Laid out again after the retake, and kept: the line stands for its newest.
  const w2 = (await layOut(root, { title: "When your agent finishes things for you", what: "They wait in Screening, with dots.", media: [{ url: "http://localhost:4999/screening" }], release: "9.1.0" }, { shoot })).item;
  assert.notEqual(w2.id, w.id);
  const cli = (args: string[]) => spawnSync(path.join(REPO, "node_modules", ".bin", "tsx"), [path.join(REPO, "src", "cli.ts"), ...args], { cwd: root, encoding: "utf8", env: { ...process.env, RETAKE_NO_UPDATE: "1", RETAKE_MODEL: "none" } });
  const gate = cli(["release", "status", "9.1.0", "--gate"]);
  assert.equal(gate.status, 1);
  assert.equal(gate.stderr.trim(), "9.1.0 can't be published yet: 1 waits in Screening (“When your agent finishes things for you”).", "one plain sentence naming what is left");
  sendDecisions(root, [{ id: w2.id, verdict: "approved" }]);
  const ok = cli(["release", "status", "9.1.0", "--gate"]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout.trim(), "9.1.0: all 2 kept in Screening.");
  const st = cli(["release", "status", "9.1.0"]);
  assert.match(st.stdout, /^9\.1\.0 · Screening before release\n✓ Kept: Vandal\n✓ Kept: When your agent finishes things for you\n/);
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO, "package.json"), "utf8")) as { scripts: Record<string, string> };
  assert.match(pkg.scripts.prepublishOnly, /release status --gate/, "npm publish runs the gate");
});

// ---------- 6. the page: what was checked, grouped by app and release ----------

async function serve(root: string) {
  const routes = approveRoutes({ root, token: "t" });
  const read = (f: string) => fs.readFileSync(path.join(UI, f), "utf8");
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x"), p = url.pathname;
    if (p === "/brand.css" || p === "/brand.js") { res.writeHead(200, { "content-type": p.endsWith(".css") ? "text/css" : "text/javascript" }); return res.end(read(p.slice(1))); }
    if (p.startsWith("/api/")) {
      const no = checkRequest(req, { token: "t", port: PORT, write: req.method !== "GET", maxBody: MAX_BODY });
      if (no) { res.writeHead(no.status, { "content-type": "application/json" }); return res.end(JSON.stringify({ error: no.error })); }
      if (await routes.handleApi(req, res, url, p, () => readBodyLimited(req, MAX_BODY))) return;
    } else if (routes.handlePage(req, res, p)) return;
    res.writeHead(404, { "content-type": "application/json" }); res.end("{}");
  });
  await new Promise<void>((ok) => server.listen(PORT, "127.0.0.1", ok));
  return { url: `http://localhost:${PORT}`, close: () => new Promise<void>((ok) => { server.closeAllConnections(); server.close(() => ok()); }) };
}

test("the page: each check is one line under See it, a kept still sits beside the new one, and the queue is grouped by app and by release with the rail as it was", { timeout: 90_000 }, async () => {
  const root = workspace();
  let next = picture(600, 380, [245, 245, 245]);
  const shoot = fakeShooter(() => next);
  const t0 = Date.parse("2026-12-31T09:00:00Z");
  const a = (await layOut(root, { title: "Rooms: filter by size", short: "Room filter", what: "Rooms has chips.", media: [{ url: "http://localhost:4999/rooms" }], project: "Larkspur" }, { shoot, now: new Date(t0) })).item;
  sendDecisions(root, [{ id: a.id, verdict: "approved" }], new Date("2026-12-30T10:00:00Z"));
  next = picture(600, 380, [245, 245, 245], { x: 30, y: 30, size: 80, rgb: [20, 20, 20] });
  const b = (await layOut(root, { title: "Rooms: a banner on top", short: "Banner", what: "Rooms shows a banner.", media: [{ url: "http://localhost:4999/rooms" }], project: "Larkspur" }, { shoot, read: async () => "", now: new Date(t0 + 1000) })).item;
  await firstLook(root, b.id, { read: async () => '{"screen":"a list of rooms","would_do":"pick one","contradicts":false}' });
  const e = (await layOut(root, { title: "Fernleaf: a calmer sign-up", short: "Sign-up", what: "Sign-up asks for less.", media: [{ url: "http://localhost:4999/signup" }], project: "Fernleaf" }, { shoot, read: async () => "", now: new Date(t0 + 2000) })).item;
  await firstLook(root, e.id, { read: async () => '{"screen":"a checkout","would_do":"pay","contradicts":true}' });
  const v = (await layOut(root, { title: "Vandal", what: "Vandal ends on a receipt.", media: [{ url: "http://localhost:4999/vandal" }], release: "0.24.0" }, { shoot, now: new Date(t0 + 3000) })).item;
  const c = (await layOut(root, { title: "Bookings: plainer heading", short: "Bookings", what: "Bookings is headed Your bookings.", media: [{ url: "http://localhost:4999/bookings" }] }, { shoot, now: new Date(t0 + 4000) })).item;
  // A release line still needing its still: never on the page.
  fs.mkdirSync(path.join(root, "site"), { recursive: true });
  fs.writeFileSync(path.join(root, "site", "releases.json"), JSON.stringify({ releases: [{ version: "0.24.0", notes: ["Vandal: it ends on a receipt.", "Calendar sync: bookings show in your calendar."] }] }));
  reviewRelease(root, { file: path.join(root, "site", "releases.json") });
  const srv = await serve(root);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors: string[] = [];
    page.on("pageerror", (x) => errors.push(x.message));
    await page.goto(`${srv.url}/watch/screening`);
    await page.waitForSelector("#item");
    assert.equal(await page.textContent(".intro .rt-label"), "Screening");
    assert.equal(await page.textContent(".intro p"), "This is what’s done. Keep what’s right, and retake what isn’t. Nothing reaches your agent until you send.");
    // Each app's items next to each other, then the release: the rail is the same pills in that order, and nothing else.
    assert.deepEqual(await page.$$eval(".place button .nm", (x) => x.map((n) => n.textContent)), ["Banner", "Bookings", "Sign-up", "Vandal"]);
    assert.equal(await page.locator(".place .grp, .place p").count(), 0, "the rail stays exactly as it is");
    assert.equal((await page.textContent(".intro h2"))!, "4 things to check", "several apps or a release: just the count; each group is named on its own rule");
    assert.equal(await page.textContent("#grp"), "Larkspur");
    // What was checked, one short line each, under See it: the change from what was kept, then the first-time look.
    assert.deepEqual(await page.$$eval("#checks .check", (x) => x.map((n) => (n.textContent ?? "").trim())), ["Changes something you kept on 30 Dec. What you kept comes first in the pictures.", "A first-time look: A list of rooms. Pick one."]);
    // What was kept comes first in the item's one slider, then how it is now: one big picture at a time.
    assert.equal(await page.locator(".kept-pair").count(), 0, "no separate pair: every picture is in the slider");
    assert.deepEqual(await page.$$eval("#item .slide", (x) => x.map((n) => ((n as HTMLElement).dataset.cap || "").replace(/<[^>]+>/g, ""))), ["What you kept, 30 Dec", "Now · Rooms · Larkspur, on a laptop"]);
    assert.equal(await page.locator(".slcount").count(), 0, "no count by the arrows: he asked for it gone");
    // The picture fills the stage's width and is in view without scrolling.
    const st = await page.locator("#item .stage").boundingBox(), img = await page.locator("#item .slide.on img").boundingBox();
    assert.ok(st && img && Math.abs(img.width - st.width) < 4, `the picture fills the stage (${JSON.stringify({ st, img })})`);
    assert.ok(st && st.y < 900, `the stage starts in view (${JSON.stringify(st)})`);
    await page.keyboard.press("k");
    await page.waitForFunction(() => document.querySelector("h1")?.textContent === "Bookings: plainer heading");
    assert.equal(await page.textContent("#grp"), "Larkspur", "no project: this project's");
    assert.deepEqual(await page.$$eval("#checks .check", (x) => x.map((n) => (n.textContent ?? "").trim())), ["Not checked by a first-time look"]);
    await page.keyboard.press("l");
    await page.waitForFunction(() => document.querySelector("h1")?.textContent === "Fernleaf: a calmer sign-up");
    assert.equal(await page.textContent("#grp"), "Fernleaf");
    assert.deepEqual(await page.$$eval("#checks .check.warn b", (x) => x.map((n) => n.textContent)), ["Unclear to a first-time look."]);
    await page.keyboard.press("r");
    await page.waitForSelector("#note:focus");
    assert.equal(await page.textContent("#saveChange"), "Retake it with this note⌘↵");
    await page.keyboard.type("Say what it is.");
    await page.keyboard.press("Meta+Enter");
    await page.waitForFunction(() => document.querySelector("h1")?.textContent === "Vandal");
    assert.equal(await page.textContent("#grp"), "0.24.0 · Screening before release");
    await page.keyboard.press("k");
    await page.waitForSelector("#sendBtn");
    assert.deepEqual(await page.$$eval("#send .grp", (x) => x.map((n) => n.textContent)), ["Larkspur", "Fernleaf", "0.24.0 · Screening before release"]);
    assert.deepEqual(errors, []);
    void c; void v;
  } finally { await browser.close(); await srv.close(); }
});

test("a first-time look on its way shows on the page once it is ready, without moving anything else", { timeout: 60_000 }, async () => {
  const root = workspace();
  const shoot = fakeShooter(() => picture(600, 380, [245, 245, 245]));
  const it = (await layOut(root, { title: "Rooms", what: "Rooms.", media: [{ url: "http://localhost:4999/rooms" }] }, { shoot, read: async () => "" })).item;
  const srv = await serve(root);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(`${srv.url}/watch/screening`);
    await page.waitForSelector("#checks");
    assert.equal((await page.textContent("#checks"))!.trim(), "A first-time look is on its way…");
    await firstLook(root, it.id, { read: async () => '{"screen":"a list of rooms","would_do":"pick one","contradicts":false}' });
    await page.waitForFunction(() => /A first-time look: A list of rooms/.test(document.querySelector("#checks")?.textContent ?? ""), null, { timeout: 15_000 });
  } finally { await browser.close(); await srv.close(); }
});

// ---------- 7. no "switch your agents" from a throwaway copy ----------

test("only the Retake the person runs offers to switch the agents to it; a worktree or a temp copy says the line with Close only", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "retake-kind-"));
  fs.mkdirSync(path.join(tmp, "main", ".git"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "tree"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "tree", ".git"), "gitdir: /x/.git/worktrees/tree\n");
  assert.equal(offersSwitch("/opt/x", { kind: "global" }), true);
  assert.equal(offersSwitch(path.join(tmp, "main"), { kind: "clone" }), false, "anything in the temp folder is a throwaway");
  assert.equal(offersSwitch(path.join(tmp, "tree"), { kind: "clone" }), false);
  assert.equal(offersSwitch("/opt/x", { kind: "npx" }), false);
  const home = fs.mkdtempSync(path.join(REPO, ".kind-"));
  try {
    fs.mkdirSync(path.join(home, ".git"));
    assert.equal(offersSwitch(home, { kind: "clone" }), true, "their own checkout");
    fs.rmSync(path.join(home, ".git"), { recursive: true });
    fs.writeFileSync(path.join(home, ".git"), "gitdir: elsewhere\n");
    assert.equal(offersSwitch(home, { kind: "clone" }), false, "a git worktree");
  } finally { fs.rmSync(home, { recursive: true, force: true }); }

  const notice = async (o: { switchable: boolean; version: string | null; noUpdate?: boolean; skill?: "old" | "same" }) => {
    const was = process.env.RETAKE_NO_UPDATE;
    if (o.noUpdate) process.env.RETAKE_NO_UPDATE = "1"; else delete process.env.RETAKE_NO_UPDATE;
    try {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "retake-upd-"));
      fs.writeFileSync(path.join(dir, "update.json"), JSON.stringify({ latest: VERSION, seen: { window: VERSION } }));
      const routes = updateRoutes({ quiet: () => null, restart: () => {}, dir, switchable: o.switchable, health: { shell: { kind: "unknown" }, definition: null, otherCommand: null, mcp: { state: "other", root: "/x/Retake", version: o.version }, skill: o.skill ?? "same" } as never });
      let out: { notice: { id: string; button?: { label: string }; closable?: boolean } | null } | null = null;
      const res = {} as http.ServerResponse;
      await routes.handleApi({ method: "GET" } as http.IncomingMessage, res, "/api/update", async () => "", (_r, _c, v) => { out = v as typeof out; });
      return out!.notice;
    } finally { if (was === undefined) delete process.env.RETAKE_NO_UPDATE; else process.env.RETAKE_NO_UPDATE = was; }
  };
  const theirs = await notice({ switchable: true, version: "0.1.0" });
  assert.deepEqual([theirs?.id, theirs?.button?.label], ["tools", "Switch your agents to this one"]);
  const throwaway = await notice({ switchable: false, version: "0.1.0" });
  assert.deepEqual([throwaway?.id, throwaway?.button, throwaway?.closable], ["tools", undefined, true], "the line, with Close only");
  assert.equal(await notice({ switchable: true, version: VERSION }), null, "the same version elsewhere is no news");
  assert.equal(await notice({ switchable: true, version: "0.1.0", noUpdate: true }), null, "a test or sample window never offers it");
  assert.equal(await notice({ switchable: true, version: VERSION, noUpdate: true, skill: "old" }), null, "nor the skill");
  assert.equal((await notice({ switchable: true, version: VERSION, skill: "old" }))?.id, "skill");
});

test("a first-time look that runs long is cut where a sentence or a word ends, never mid-word", () => {
  const screen = "A testing interface displaying five different header layout variants for version 0.24.2, with side-by-side previews of booking application screens";
  const would = "Click through the numbered tabs to compare how each header style (One menu, Tab menu, Quiet line, Area row, Area bar) looks in the actual interface, and check the test results shown in each preview before choosing one of them";
  const r = readingOf(screen, would);
  assert.ok(r.length <= 320, String(r.length));
  assert.match(r, /(\.|…)$/, r);
  assert.doesNotMatch(r, /resu…?$/, "never a word cut in two");
  assert.equal(readingOf("A list", "pick one"), "A list. Pick one.");
});

test("a video laid out by path opens on its first frame with something on it, not the blank page a replay starts on", { timeout: 60_000 }, async () => {
  const root = workspace();
  const v = path.join(root, "replay.mp4");
  // Two seconds of a white page, then the app.
  const made = spawnSync(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=white:size=640x400:rate=25:duration=2", "-f", "lavfi", "-i", "testsrc=size=640x400:rate=25:duration=4", "-filter_complex", "[0:v][1:v]concat=n=2:v=1[v]", "-map", "[v]", "-pix_fmt", "yuv420p", v]);
  assert.equal(made.status, 0, String(made.stderr));
  const { item } = await layOut(root, { title: "A replay", what: "x", media: [{ path: v }] });
  const poster = path.join(root, "approve", item.id, item.media[0].poster!);
  const raw = spawnSync(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-i", poster, "-vf", "scale=16:10", "-f", "rawvideo", "-pix_fmt", "gray", "-"]).stdout;
  const mean = raw.reduce((a, b) => a + b, 0) / raw.length;
  assert.ok(mean < 230, `the poster is the app, not the white page (mean ${mean.toFixed(0)})`);
});
