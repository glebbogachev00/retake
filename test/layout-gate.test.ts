/* The layout gate (1 Jan): Gleb was shown pages whose columns did not line up, text squeezed to the left, marks that
   missed what they marked. No page gets to him like that again: this opens every page of a real window, on a
   workspace made here, and fails the build on any of

     the column      a wide page's content sits on the header's own edges; a narrow one is one centred column
     poking out      no visible block runs past the column's edges
     squeezed text   no paragraph averages under 35 characters a line while its column could hold more
     dead gaps       no gap over 80px between consecutive blocks in a page's top
     the rail        Screening's rail, with 8 stops or fewer, sits centred in the column
     marks           a change mark is inside its picture with the same room on every side (within 1px): 4px clear
                     inside its ring, less only in a tight parent and then wholly inside it; its outline meets no
                     other line of text, and the caption says what it marks
     Decided         its list one column with the header; each row's pictures inside their stage, the stage, its
                     arrows and its caption in the slider's first view, one height per slider, no ring left on an
                     arrow after a click, no count, what to look at shown, a round's Try them live

   at 1440, 1920 and 390, dark. RETAKE_MODEL=none; a window of its own on a free port.

     RETAKE_UI=http://127.0.0.1:9 RETAKE_MODEL=none ./node_modules/.bin/tsx --test test/layout-gate.test.ts */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { chromium, type Page } from "playwright";
import { encodePng, type Snapshot } from "../src/watch/compare.js";
import { writeRun, type RunRecord } from "../src/watch/journey-store.js";
import { writeMeta, writeSteps, type StepRecord } from "../src/watch/session.js";
import { addItem, sendDecisions } from "../src/approve/store.js";
import { buildFixShare } from "../src/watch/fix-share.js";
import { LAYOUT_FAULTS as FAULTS, MARK_FAULTS, RAIL_FAULTS } from "../src/approve/layout.js";

const R = path.join(import.meta.dirname, "..");
/** A list meant to be one column with the item: its edges on the header's own (within 2px) at a laptop's width,
    inside the column on a phone. Run in the page with the list's selector. */
const ON_COLUMN = String.raw`(sel) => {
  const e = document.querySelector(sel), top = document.querySelector('.rt-top');
  if (!e || !top) return [sel + ' is not on the page'];
  const cs = getComputedStyle(top), L = parseFloat(cs.paddingLeft), R = innerWidth - parseFloat(cs.paddingRight), r = e.getBoundingClientRect();
  if (innerWidth > 760 && (Math.abs(r.left - L) > 2 || Math.abs(r.right - R) > 2)) return ['the list is not one column with the header: ' + Math.round(r.left) + '–' + Math.round(r.right) + ', the header ' + Math.round(L) + '–' + Math.round(R) + ' (its middle ' + Math.round((r.left + r.right) / 2) + ', the window’s ' + Math.round(innerWidth / 2) + ')'];
  if (r.left < L - 2 || r.right > R + 2) return ['the list runs past the column: ' + Math.round(r.left) + '–' + Math.round(r.right)];
  return [];
}`;
const freePort = () => new Promise<number>((ok) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(p)); }); });
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

// ---------- a page drawn for real: a list card with rows, each row's lines dark bars where its words are ----------
const W0 = 640, H0 = 400;
type Bx = { x: number; y: number; width: number; height: number };
/** The list: rows 36px tall in a card; `extra` puts one more row at index 1 (the one the fix adds). */
function page(extra: boolean) {
  const data = new Uint8Array(W0 * H0 * 4);
  const fill = (x: number, y: number, w: number, h: number, c: [number, number, number]) => { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) data.set([...c, 255], (yy * W0 + xx) * 4); };
  fill(0, 0, W0, H0, [246, 246, 250]);
  const card = { x: 20, y: 80, width: 600, height: 0 };
  const names = extra ? ["Hiring sync", "Design review", "1:1 with Sam", "Roadmap"] : ["Hiring sync", "1:1 with Sam", "Roadmap"];
  card.height = names.length * 36;
  fill(card.x, card.y, card.width, card.height, [255, 255, 255]);
  const items: { text: string; box: Bx; row: Bx & { r: number }; card: Bx & { r: number } }[] = [];
  names.forEach((t, i) => {
    const ry = card.y + i * 36;
    if (i) fill(card.x, ry, card.width, 1, [232, 232, 238]);
    fill(card.x, ry + 4, 4, 28, [80, 160, 110]);
    const tb = { x: card.x + 20, y: ry + 12, width: 90, height: 12 };
    fill(tb.x, tb.y, tb.width, tb.height, [60, 60, 70]);
    const row = { x: card.x, y: ry, width: card.width, height: 36, r: 0 };
    const share = (b: Bx) => ({ x: b.x / W0, y: b.y / H0, width: b.width / W0, height: b.height / H0 });
    items.push({ text: t, box: share(tb), row: { ...share(row), r: 0 }, card: { ...share(card), r: 12 } });
  });
  // the heading over the card
  fill(20, 30, 180, 20, [40, 40, 50]);
  return { png: encodePng({ width: W0, height: H0, data }), items, heading: { text: "Your bookings", box: { x: 20 / W0, y: 30 / H0, width: 180 / W0, height: 20 / H0 } } };
}

/** Vandal's pictures: a card with a text box (where it broke) over a green banner whose outlined button is the press,
    10px of banner above and below it (a tight parent), or `tight`: 3px, less room than the ring and its clear space need.
    `pressed`: a picture with the banner; else the one where it broke. */
function vandalPic(pressed: boolean, tight = false) {
  const W = 640, H = 400, data = new Uint8Array(W * H * 4);
  const fill = (x: number, y: number, w: number, h: number, c: [number, number, number]) => { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) data.set([...c, 255], (yy * W + xx) * 4); };
  fill(0, 0, W, H, [238, 239, 232]);
  fill(120, 40, 400, 120, [200, 200, 196]); fill(121, 41, 398, 118, [250, 250, 246]);
  if (pressed && tight) { fill(120, 203, 400, 30, [47, 93, 63]); fill(440, 206, 70, 24, [165, 184, 168]); fill(441, 207, 68, 22, [47, 93, 63]); fill(460, 214, 30, 8, [240, 240, 240]); }
  else if (pressed) { fill(120, 196, 400, 44, [47, 93, 63]); fill(440, 206, 70, 24, [165, 184, 168]); fill(441, 207, 68, 22, [47, 93, 63]); fill(460, 214, 30, 8, [240, 240, 240]); }
  return encodePng({ width: W, height: H, data });
}
const share = (x: number, y: number, w: number, h: number) => ({ x: x / 640, y: y / 400, width: w / 640, height: h / 400 });

function workspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-layout-gate-"));
  fs.mkdirSync(path.join(root, "watch", "shop"), { recursive: true });
  fs.writeFileSync(path.join(root, "watch", "shop", "project.json"), JSON.stringify({ name: "Shop" }));
  fs.writeFileSync(path.join(root, "watch", "shop", "book.mjs"), "export const title = 'Book a room';\nexport const url = 'http://127.0.0.1:9';\nexport default async (page, w) => { await w.step('Save the booking', 'It is listed'); await page.fill('#what', 'x'); await w.result(true, ''); };\n");
  const runOf = (id: string, at: string, pass: boolean): RunRecord => {
    const dir = path.join(root, "outputs", "watch", id);
    fs.mkdirSync(path.join(dir, "snapshots"), { recursive: true });
    const pg = page(pass);
    fs.writeFileSync(path.join(dir, "snapshots", "step-01.png"), pg.png);
    const steps: StepRecord[] = [{ n: 1, scenario: null, intent: "Save the booking", expect: "your bookings, with the new one", result: pass ? "pass" : "fail", note: pass ? "Saved and listed" : "The new booking is not in the list", startedAt: at, endedAt: at, t: 1000, tEnd: 1800, url: "http://shop.test/", screenshot: null }];
    const lines: { text: string; box: Bx; row?: Bx & { r: number }; card?: Bx & { r: number } }[] = [pg.heading, ...pg.items];
    const snaps: Snapshot[] = [{ n: 1, scenario: null, intent: "Save the booking", result: pass ? "pass" : "fail", url: "http://shop.test/", text: lines.map((l) => l.text), shot: "snapshots/step-01.png", masks: [], width: W0, height: H0, t: 1000, tEnd: 1800,
      items: lines.map((l) => ({ box: l.box, ...(l.row ? { row: l.row, card: l.card } : {}) })), view: { width: W0, height: H0 } }];
    writeSteps(dir, steps);
    fs.writeFileSync(path.join(dir, "snapshots.json"), JSON.stringify(snaps));
    writeMeta(dir, { id, title: "Book a room", startedAt: at, endedAt: at, video: null, journey: "book.mjs" });
    const rec: RunRecord = { journey: "book", title: "Book a room", at, session: id, dir, status: pass ? "unchanged" : "failed", scheduled: false, error: null, steps: 1, changes: [] } as unknown as RunRecord;
    writeRun(root, rec);
    return rec;
  };
  runOf("book-1", "2026-12-30T10:00:00.000Z", false);
  runOf("book-2", "2026-12-31T10:00:00.000Z", true);
  // Screening: six things waiting, each with a picture.
  const pic = path.join(root, "pic.png"); fs.writeFileSync(pic, page(true).png);
  // The first has two pictures: a slider, with its arrows.
  addItem(root, { title: "Two pictures", short: "Two", what: "Two pictures: a laptop still and another, one at a time in the slider, with its arrows.", look: ["What to look at"], media: [{ path: pic, caption: "the first" }, { path: pic, caption: "the second" }] }, new Date(Date.UTC(2027, 0, 1, 8, 59)));
  for (const [i, t] of ["A new look", "Every action shown", "Film", "Sessions", "Vandal", "Activity"].entries())
    addItem(root, { title: t, short: t.split(" ")[0], what: `${t}: what changed, in one plain sentence that is long enough to wrap on a phone and show its lines.`, look: ["What to look at"], media: [{ path: pic, caption: `${t}, on a laptop` }] }, new Date(Date.UTC(2027, 0, 1, 9, i)));
  // A question over a page he can use (a round of versions): Try them live, the choices, then its still.
  const round = path.join(root, "round"); fs.mkdirSync(round); fs.writeFileSync(path.join(round, "index.html"), "<!doctype html><h1>The round</h1>");
  addItem(root, { title: "Which header next?", short: "Header", what: "A round of header versions, each working in the real window: five to try, one to keep.", look: ["Switch between the versions at the top of the live page."],
    media: [{ path: round, caption: "the round, as it opens", still: pic }], ask: { question: "Which header should Retake use next?", choices: ["One menu", "Tab menu", "Quiet line", "Area row", "Area bar"] } }, new Date(Date.UTC(2027, 0, 1, 9, 10)));
  // Decided: two items already sent. One with pictures of every shape in one slider (a laptop's still, a phone's tall
  // still 780 × 1688, a wide strip), the other a round of versions over a page; each with what to look at.
  const still = (w: number, h: number, name: string) => { const d = new Uint8Array(w * h * 4); for (let i = 0; i < d.length; i += 4) { const y = Math.floor(i / 4 / w); d.set(y < 60 ? [40, 40, 50, 255] : [236, 236, 240, 255], i); } const f = path.join(root, name); fs.writeFileSync(f, encodePng({ width: w, height: h, data: d })); return f; };
  const shapes = addItem(root, { title: "Cleaner screens", short: "Cleaner", what: "Cleaner screens: one outline per change, one main button per screen, and pictures never cut off.", look: ["Watch's first screen: one main button.", "Screening on a phone: its dots in one line."],
    media: [{ path: still(1440, 900, "laptop.png"), caption: "Watch's first screen" }, { path: still(1440, 900, "laptop2.png"), caption: "Screening on a laptop" }, { path: still(780, 1688, "phone.png"), caption: "Screening on a phone" }, { path: still(1440, 620, "strip.png"), caption: "The site's first strip" }] }, new Date(Date.UTC(2027, 0, 1, 8, 0)));
  const round2 = path.join(root, "round2"); fs.mkdirSync(round2); fs.writeFileSync(path.join(round2, "index.html"), "<!doctype html><h1>The round</h1>");
  const asked = addItem(root, { title: "Which header now?", short: "Header now", what: "A round of header versions, each working in the real window: two to try, one to keep.", look: ["Press Try them live and switch between the versions at its top."],
    media: [{ path: round2, caption: "the round, as it opens", still: still(1440, 900, "round-still.png") }], ask: { question: "Which header should Retake use now?", choices: ["One menu", "Tab menu"] } }, new Date(Date.UTC(2027, 0, 1, 8, 1)));
  sendDecisions(root, [{ id: shapes.id, verdict: "approved" }, { id: asked.id, verdict: "approved", choice: "Tab menu" }]);
  // Vandal: one go, done, that broke once; its Before has the press in a tight banner.
  const vd = path.join(root, "outputs", "vandal", "shop"), run = "20270101-090000";
  fs.mkdirSync(path.join(vd, run, "01-reload-midway"), { recursive: true });
  fs.writeFileSync(path.join(vd, run, "01-reload-midway", "still@2x.png"), vandalPic(false));
  fs.writeFileSync(path.join(vd, run, "01-reload-midway", "before@2x.png"), vandalPic(true));
  // and the same finding on two tests: said once; its pictures press a button in a banner tighter than the ring
  for (const k of ["02-impatient", "03-impatient"]) { fs.mkdirSync(path.join(vd, run, k), { recursive: true }); fs.writeFileSync(path.join(vd, run, k, "still@2x.png"), vandalPic(true, true)); }
  const early = "Every press went through before the page was ready: check nothing went early.";
  const look = (n: number, journey: string, title: string) => ({ n, journey, title, shape: "impatient", words: "Pressing everything before the page says it’s ready", verdict: "look", note: early, moment: "end", at,
    still: `${run}/0${n}-impatient/still@2x.png`, width: 640, height: 400, press: share(440, 206, 70, 24), pressFrom: "last" });
  const at = "2027-01-01T09:00:00.000Z";
  fs.writeFileSync(path.join(vd, "state.json"), JSON.stringify({ project: "shop", name: "Shop", run, startedAt: at, endedAt: at, phase: "done", now: null, next: [], tally: { held: 0, broke: 1, look: 2 }, skipped: [], notTried: [],
    attempts: [{ n: 1, journey: "book", title: "Book a room", shape: "reload-midway", words: "Reloading while “Undo” is still thinking", verdict: "broke", note: "After the reload, step 1 broke. It promised “It is listed” and showed this: The words should be back in the box.", moment: "fail", at,
      still: `${run}/01-reload-midway/still@2x.png`, width: 640, height: 400, beforeStill: `${run}/01-reload-midway/before@2x.png`,
      beforePress: share(440, 206, 70, 24), where: { ...share(120, 40, 400, 120), r: 0 } }, look(2, "book", "Book a room"), look(3, "cancel", "Cancel a booking")] }));
  // Activity: one line of what the agent did.
  fs.mkdirSync(path.join(root, "outputs", "activity"), { recursive: true });
  fs.writeFileSync(path.join(root, "outputs", "activity", "agent.jsonl"), JSON.stringify({ e: "start", id: "a1", at: "2027-01-01T09:00:00.000Z", tool: "watch", what: "Running Watch", project: "shop" }) + "\n" + JSON.stringify({ e: "end", id: "a1", at: "2027-01-01T09:00:20.000Z", ok: true, line: "Ran Book a room: it passed" }) + "\n");
  markedProject(root, "capture", "Capture", false);
  markedProject(root, "board", "Board", true);
  return root;
}

/** A project whose tests' last runs changed, each line of a card marked on its own (2 Jan: nested boxes stacked on
    one spot on every card); `down`: then its app was not running, so its cards show that last picture, not checked. */
function markedProject(root: string, id: string, name: string, down: boolean) {
  const W = 1280, H = 800;
  const proj = path.join(root, "watch", id); fs.mkdirSync(proj, { recursive: true });
  fs.writeFileSync(path.join(proj, "project.json"), JSON.stringify({ name }));
  const d = new Uint8Array(W * H * 4);
  const fill = (x: number, y: number, w: number, h: number, c: number[]) => { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) d.set([...c, 255], (yy * W + xx) * 4); };
  fill(0, 0, W, H, [247, 246, 241]); fill(60, 110, 360, 620, [236, 234, 226]); fill(80, 130, 150, 22, [60, 60, 60]);
  fill(80, 180, 320, 110, [255, 255, 255]); fill(100, 200, 260, 14, [70, 70, 70]); fill(100, 224, 200, 14, [70, 70, 70]); fill(300, 650, 100, 36, [45, 90, 60]);
  const png = encodePng({ width: W, height: H, data: d });
  const sh = (x: number, y: number, w: number, h: number) => ({ x: x / W, y: y / H, width: w / W, height: h / H });
  const lines: [string, Bx][] = [["UNSORTED 11", sh(80, 130, 150, 22)], ["call the printer people about the broken tray", sh(100, 200, 260, 14)], ["tomorrow", sh(100, 224, 200, 14)],
    ["call the printer people", sh(80, 180, 320, 110)], ["Sort now", sh(300, 650, 100, 36)], ["Sort now again", sh(296, 646, 108, 44)]];
  let t = Date.parse("2026-12-31T09:00:00.000Z");
  for (const [n, title] of [["undo-a-capture", "Undo a capture"], ["search-the-board", "Search the board"]]) {
    const journey = `${id}-${n}`;
    fs.writeFileSync(path.join(proj, `${journey}.mjs`), `export const title = ${JSON.stringify(title)};\nexport const url = "http://127.0.0.1:9/";\nexport default async () => {};\n`);
    const at = new Date(t += 60_000).toISOString(), sid = `${journey}-good`, dir = path.join(root, "outputs", "watch", sid);
    fs.mkdirSync(path.join(dir, "snapshots"), { recursive: true }); fs.writeFileSync(path.join(dir, "snapshots", "step-01.png"), png);
    writeSteps(dir, [{ n: 1, scenario: null, intent: "Open the board", expect: "", result: "pass", note: "", startedAt: at, endedAt: at, t: 0, tEnd: 900, url: "http://127.0.0.1:9/", screenshot: "snapshots/step-01.png" }] as StepRecord[]);
    fs.writeFileSync(path.join(dir, "snapshots.json"), JSON.stringify([{ n: 1, scenario: null, intent: "Open the board", result: "pass", url: "http://127.0.0.1:9/", text: lines.map((l) => l[0]), shot: "snapshots/step-01.png", masks: [], width: W, height: H, t: 0, tEnd: 900, items: lines.map((l) => ({ box: l[1] })), view: { width: W, height: H } }]));
    writeMeta(dir, { id: sid, title, startedAt: at, endedAt: at, video: null, journey: `${journey}.mjs` });
    const rec = { journey, title, at, session: sid, dir, status: "changed", scheduled: false, error: null, steps: 1,
      changes: [{ n: 1, scenario: null, intent: "Open the board", kinds: ["text"], text: { added: lines.map((l) => l[0]), removed: [] }, before: null, after: "snapshots/step-01.png", t: 0 }] } as unknown as RunRecord;
    fs.writeFileSync(path.join(dir, "journey.json"), JSON.stringify(rec));
    writeRun(root, rec);
    if (!down) continue;
    const at2 = new Date(t += 60_000).toISOString(), sid2 = `${journey}-down`, dir2 = path.join(root, "outputs", "watch", sid2);
    fs.mkdirSync(dir2, { recursive: true });
    const error = "The app wasn’t running at http://127.0.0.1:9, so this test was not checked.";
    writeMeta(dir2, { id: sid2, title, startedAt: at2, endedAt: at2, video: null, problem: error, journey: `${journey}.mjs` });
    writeSteps(dir2, []); fs.writeFileSync(path.join(dir2, "snapshots.json"), "[]");
    writeRun(root, { journey, title, at: at2, session: sid2, dir: dir2, status: "failed", scheduled: false, error, steps: 0, changes: [], notChecked: true } as unknown as RunRecord);
  }
}

test("every page keeps to one column, no text is squeezed, no dead gaps, the rail centred, every mark on its mark", { timeout: 480_000 }, async () => {
  const root = workspace();
  const port = process.env.RETAKE_GATE_PORT ? Number(process.env.RETAKE_GATE_PORT) : await freePort();
  const env = { ...process.env, RETAKE_ROOT: root, RETAKE_MODEL: "none", RETAKE_NO_UPDATE: "1", RETAKE_OPEN: "0", RETAKE_UI: "http://127.0.0.1:9" };
  const ui = spawn(path.join(R, "node_modules", ".bin", "tsx"), [path.join(R, "src", "cli.ts"), "ui", "--port", String(port)], { cwd: root, env, stdio: "ignore", detached: true });
  const browser = await chromium.launch();
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(`http://localhost:${port}/watch`)).ok) break; } catch { /* not yet */ } await sleep(250); }
    const fix = buildFixShare({ root, outRoot: path.join(root, "outputs"), journey: "book" });
    spawnSync(path.join(R, "node_modules", ".bin", "tsx"), [path.join(R, "src", "cli.ts"), "watch", "share", "book-2", "--name", "gate-share"], { cwd: root, env, encoding: "utf8" });
    const share = path.join(root, "outputs", ".shares", "gate-share", "index.html");
    const U = `http://localhost:${port}`;
    const pages: [string, string, "wide" | "narrow" | "start only"][] = [
      ["the run's tests", `${U}/watch/tests?project=shop`, "wide"], ["Sessions", `${U}/watch/sessions?project=shop`, "wide"],
      ["Screening", `${U}/watch/screening`, "wide"], ["Screening's question", `${U}/watch/screening#which-header-next`, "wide"], ["Prototype", `${U}/prototype`, "wide"],
      ["Activity", `${U}/watch/activity?project=shop`, "narrow"], ["Add an app", `${U}/watch/add`, "narrow"], ["Show's first demo", `${U}/demos`, "narrow"], ["Paste a link", `${U}/watch/loose`, "narrow"],
      ["Vandal before a go", `${U}/watch/vandal?project=shop`, "narrow"],
      // cards whose pictures carry marks: merged, at most two, never overlapping; none on a test not checked
      ["a project that changed", `${U}/watch?project=capture`, "wide"], ["a project not checked", `${U}/watch?project=board`, "wide"],
      ["a test's page", `${U}/watch/j/book`, "narrow"], ["Watch the run", `${U}/watch/run?project=shop`, "start only"],
      ["a fix page", "file://" + path.join(fix.dir, "index.html"), "wide"], ["a run you send", "file://" + share, "wide"],
    ];
    const faults: string[] = [];
    // dark at every width, then light
    // Every Watch page starts the same distance under the header (2 Jan: a test's page and Watch the run started
    // nearly twice as far down as the project page): the first thing in its column, under the header and its row.
    const WATCH_PAGES = new Set(["the run's tests", "Sessions", "Activity", "a project that changed", "a test's page", "Watch the run"]);
    const firstOffset = `(() => { const hb = Math.max(...[...document.querySelectorAll('.rt-top, nav.subnav')].filter((e) => e.getBoundingClientRect().height > 1).map((e) => e.getBoundingClientRect().bottom)); const col = [...document.querySelectorAll('.col')].find((c) => c.getBoundingClientRect().height > 2); if (!col) return null; const f = [...col.children].find((e) => { const cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' && e.getBoundingClientRect().height > 1; }); return f ? Math.round(f.getBoundingClientRect().top - hb) : null; })()`;
    for (const [w, scheme] of [[1440, "dark"], [1920, "dark"], [390, "dark"], [1440, "light"], [390, "light"]] as const) {
      const offsets: [string, number | null][] = [];
      for (const [name, url, kind] of pages) {
        const p: Page = await browser.newPage({ viewport: { width: w, height: w < 600 ? 844 : 900 }, colorScheme: scheme });
        await p.goto(url); await sleep(1500);
        if (WATCH_PAGES.has(name)) offsets.push([name, (await p.evaluate(firstOffset)) as number | null]);
        // "start only": a page here for where it starts (its replay is the fix page's and the session's, checked there)
        const f = kind === "start only" ? [] : (await p.evaluate(`(${FAULTS})(${JSON.stringify(w < 600 ? "phone" : kind)})`)) as string[];
        faults.push(...f.map((x) => `${name} at ${w}${scheme === "light" ? " light" : ""}: ${x}`));
        // the two mark pages really show what they are about
        if (name === "a project that changed" && !(await p.locator(".tcard .rm-mark").count())) faults.push(`${name} at ${w}: no marks drawn`);
        if (name === "a project not checked" && !(await p.locator('.tcard[data-status="not-checked"]').count())) faults.push(`${name} at ${w}: no card says not checked`);
        await p.close();
      }
      { const vs = offsets.map(([, v]) => v).filter((v): v is number => v !== null);
        if (offsets.length !== WATCH_PAGES.size || vs.length !== offsets.length || Math.max(...vs) - Math.min(...vs) > 1) faults.push(`Watch pages at ${w} ${scheme} do not start at one distance under the header: ${offsets.map(([n, v]) => `${n} ${v}`).join(", ")}`); }
      // Vandal's marks: the card that broke, and the press in its tight banner (the ring inside it, room even)
      {
        const p = await browser.newPage({ viewport: { width: w, height: w < 600 ? 844 : 900 }, colorScheme: scheme });
        await p.goto(`${U}/watch/vandal?project=shop`); await sleep(2500);
        const f = (await p.evaluate(`(${MARK_FAULTS})()`)) as string[];
        const n = await p.evaluate(() => document.querySelectorAll(".vd-card .rm-mark").length);
        if (n < 4) faults.push(`Vandal at ${w}: its four marks are not drawn (${n})`);
        // the same finding on two tests is said once
        const heads = await p.evaluate(() => [...document.querySelectorAll(".vd-card-h")].map((e) => e.textContent));
        if (heads.filter((h) => /went through before the page was ready/.test(h || "")).length !== 1) faults.push(`Vandal at ${w}: the same finding is not said once: ${JSON.stringify(heads)}`);
        faults.push(...f.map((x) => `Vandal marks at ${w} ${scheme}: ${x}`));
        await p.close();
      }
      // Screening's rail with every mix of verdicts: one kept item and Send (the picture Gleb sent, 2 Jan), pending,
      // kept, retake and later side by side, and all kept with Send the stop you are on. Every mark on the line.
      {
        const p = await browser.newPage({ viewport: { width: w, height: w < 600 ? 844 : 900 }, colorScheme: scheme });
        await p.goto(`${U}/watch/screening`); await p.waitForSelector("#place");
        for (const [mix, on] of [[["approved"], 0], [["approved"], "send"], [["", "approved", "change", "later"], 1], [["approved", "approved", "later"], "send"]] as const) {
          // The page's own state (top-level bindings of its script, so a string, not a function, reaches them).
          await p.evaluate(`(() => {
            localStorage.removeItem("retake-approve-drafts");
            const mix = ${JSON.stringify(mix)}, on = ${JSON.stringify(on)};
            globalThis.__items = globalThis.__items || D.waiting.slice();
            D.waiting = globalThis.__items.slice(0, mix.length);
            mix.forEach((v, i) => { if (v) setDraft(D.waiting[i], { verdict: v, comment: v === "change" ? "Say it plainer" : undefined }); });
            V = on === "send" ? { kind: "send" } : { kind: "item", at: on };
            draw();
          })()`);
          await sleep(400);
          const f = (await p.evaluate(`(${RAIL_FAULTS})(document.getElementById('place'))`)) as string[];
          const n = await p.evaluate(() => document.querySelectorAll("#place button").length);
          if (n !== mix.length + (mix.every(Boolean) ? 1 : 0)) faults.push(`Screening's rail at ${w} ${scheme}: ${n} stops for ${JSON.stringify(mix)}`);
          faults.push(...f.map((x) => `Screening's rail at ${w} ${scheme}, ${JSON.stringify(mix)} on ${on}: ${x}`));
          // the list Send sends: one column on the header's edges, never a narrower one stuck left
          if (on === "send") faults.push(...((await p.evaluate(`(${ON_COLUMN})("#send .lines")`)) as string[]).map((x) => `Screening's Send list at ${w} ${scheme}: ${x}`));
        }
        await p.close();
      }
      // the fix page's marks
      {
        const p = await browser.newPage({ viewport: { width: w, height: w < 600 ? 844 : 900 }, colorScheme: scheme });
        await p.goto("file://" + path.join(fix.dir, "index.html")); await sleep(2500);
        const f = (await p.evaluate(`(${MARK_FAULTS})()`)) as string[];
        faults.push(...f.map((x) => `fix page marks at ${w} ${scheme}: ${x}`));
        await p.close();
      }
    }
    // Screening on a laptop, as it first opens and scrolled a little: nothing sits under "Your call" (2 Jan: the
    // slider's arrows started half under it at 1440 × 900).
    for (const [w, h] of [[1440, 900], [1280, 800]] as const) {
      const p = await browser.newPage({ viewport: { width: w, height: h } });
      await p.goto(`${U}/watch/screening`); await p.waitForSelector(".slider .sl"); await sleep(1500);
      for (const by of [0, 120, 400]) {
        await p.evaluate((y) => scrollTo(0, y), by); await sleep(300);
        const under = await p.evaluate(() => {
          const bar = document.getElementById("bar")!.getBoundingClientRect();
          return [...document.querySelectorAll(".slider .sl")].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.bottom > bar.top && r.top < bar.bottom && r.top < innerHeight).map((r) => `${Math.round(r.top)}–${Math.round(r.bottom)} against ${Math.round(bar.top)}`);
        });
        faults.push(...under.map((x) => `Screening at ${w} × ${h}, scrolled ${by}: an arrow under "Your call" (${x})`));
      }
      await p.close();
    }
    // Decided, at 1440 and 390, light and dark (2 Jan: an 820px list stuck left at 1440; a phone's tall still drawn at
    // 782 × 1700 in a 350px stage, twice its size on a laptop, the arrows and caption two screens down; the stage's
    // height jumping from picture to picture; "Open it live" under a round's still; a dark ring left on an arrow
    // after a click; no "what to look at"; a "1 / 4" count he asked to have gone).
    for (const [w, h] of [[1440, 900], [390, 844]] as const) for (const scheme of ["light", "dark"] as const) {
      const tag = `Decided at ${w} ${scheme}`;
      const p = await browser.newPage({ viewport: { width: w, height: h }, colorScheme: scheme, ...(w < 600 ? { isMobile: true, hasTouch: true } : {}) });
      await p.goto(`${U}/watch/screening#decided`); await p.waitForSelector("#decided details.dec"); await sleep(600);
      faults.push(...((await p.evaluate(`(${ON_COLUMN})("#decided .lines")`)) as string[]).map((x) => `${tag}: ${x}`));
      faults.push(...((await p.evaluate(`(${FAULTS})(${JSON.stringify(w < 600 ? "phone" : "wide")})`)) as string[]).map((x) => `${tag}: ${x}`));
      for (const id of await p.$$eval("#decided details.dec", (ds) => ds.map((d) => (d as HTMLElement).dataset.id!))) {
        const row = `#decided details.dec[data-id="${id}"]`, name = `${tag}, “${await p.textContent(`${row} .t`)}”`;
        await p.click(`${row} > summary`);
        await p.waitForFunction((r) => [...document.querySelectorAll(`${r} img`)].every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0), row);
        await sleep(500);
        faults.push(...((await p.evaluate(`(${FAULTS})(${JSON.stringify(w < 600 ? "phone" : "wide")})`)) as string[]).map((x) => `${name} open: ${x}`));
        if (!(await p.locator(`${row} .body .look li`).count())) faults.push(`${name}: what to look at is not shown`);
        if (await p.locator(`${row} .slcount`).count()) faults.push(`${name}: a "1 / n" count by the arrows`);
        if (id.startsWith("which-header")) {
          if ((await p.locator(`${row} .try .rt-btn.go`, { hasText: "Try them live" }).count()) !== 1) faults.push(`${name}: no Try them live`);
          if (await p.locator(`${row} a`, { hasText: "Open it live" }).count()) faults.push(`${name}: still the small "Open it live" link`);
        }
        // Each picture in turn, the slider's top just under the header: the picture inside its stage, the stage,
        // its arrows and its caption in that first view, and one height for the whole slider.
        const n = await p.locator(`${row} .slide`).count(), heights: number[] = [];
        for (let i = 0; i < n; i++) {
          if (i) { await p.click(`${row} .sl.next`); await sleep(350); }
          const m = await p.evaluate((r) => {
            const sl = document.querySelector(`${r} .slider`)!, hb = document.querySelector(".rt-top")!.getBoundingClientRect().bottom;
            scrollTo(0, sl.getBoundingClientRect().top + scrollY - hb - 8);
            const st = sl.querySelector(".stage")!.getBoundingClientRect(), pic = sl.querySelector(".slide.on img, .slide.on video")!.getBoundingClientRect();
            const seen = [st, ...[...sl.querySelectorAll(".slcap .sl, .slcap .sltext")].map((e) => e.getBoundingClientRect())];
            const out = pic.left < st.left - 1 || pic.right > st.right + 1 || pic.top < st.top - 1 || pic.bottom > st.bottom + 1;
            return { h: Math.round(st.height), out: out ? `${Math.round(pic.width)} × ${Math.round(pic.height)} at ${Math.round(pic.left)}–${Math.round(pic.right)} in a stage at ${Math.round(st.left)}–${Math.round(st.right)}, ${Math.round(st.height)} tall` : "",
              off: seen.filter((r) => r.width && (r.top < hb - 1 || r.bottom > innerHeight + 1)).length, foot: Math.round(Math.max(...seen.map((r) => r.bottom))) };
          }, row);
          heights.push(m.h);
          if (m.out) faults.push(`${name}, picture ${i + 1}: past its stage (${m.out})`);
          if (m.off) faults.push(`${name}, picture ${i + 1}: the stage, its arrows or its caption are not in the first view (down to ${m.foot}px in ${h})`);
        }
        if (new Set(heights).size > 1) faults.push(`${name}: the stage's height jumps from picture to picture (${heights.join(", ")})`);
        // A click on an arrow, the pointer still on it: no ring round it, dark or otherwise (only the keyboard's).
        if (n > 1 && w > 760) {
          await p.mouse.move(0, 0); await sleep(150);
          const b = p.locator(`${row} .sl.next`), rest = await b.evaluate((e) => getComputedStyle(e).borderColor);
          await b.click(); await sleep(250); await b.hover(); await sleep(150);
          const after = await b.evaluate((e) => { const c = getComputedStyle(e); return { outline: c.outlineStyle, border: c.borderColor }; });
          if (after.outline !== "none" || after.border !== rest) faults.push(`${name}: a ring round the arrow after a click (outline ${after.outline}, border ${rest} → ${after.border})`);
          await p.mouse.move(0, 0);
        }
        await p.click(`${row} > summary`); await sleep(200);
      }
      await p.close();
    }
    // Screening on a phone: a laptop's still opens at its own size, to read, Close in view the whole time, and Close
    // brings the item back (2 Jan: laptop stills fitted to a phone's width were too small to read).
    {
      const p = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await p.goto(`${U}/watch/screening`); await p.waitForSelector(".slider .slcap .full"); await sleep(1200);
      await p.locator(".slcap .full").first().tap(); await sleep(800);
      const v = await p.evaluate(() => { const v = document.querySelector(".viewer") as HTMLElement, i = v.querySelector("img")!, c = v.querySelector(".vclose")!.getBoundingClientRect();
        return { open: !v.hidden, pan: v.classList.contains("pan"), w: i.getBoundingClientRect().width, natural: i.naturalWidth, close: c.top >= 0 && c.bottom <= innerHeight && c.right <= innerWidth && c.height >= 40 }; });
      if (!v.open || !v.pan || v.w < v.natural) faults.push(`Screening at 390: a laptop still does not open at its own size (${JSON.stringify(v)})`);
      await p.evaluate(() => document.querySelector(".viewer")!.scrollBy(300, 200)); await sleep(200);
      const still = await p.evaluate(() => { const c = document.querySelector(".viewer .vclose")!.getBoundingClientRect(); return c.top >= 0 && c.bottom <= innerHeight && c.right <= innerWidth; });
      if (!v.close || !still) faults.push("Screening at 390: the way back (Close) is not in view while the still is looked round");
      await p.locator(".viewer .vclose").tap(); await sleep(400);
      if (!(await p.evaluate(() => (document.querySelector(".viewer") as HTMLElement).hidden))) faults.push("Screening at 390: Close does not bring the item back");
      // Every item, first to last: the page never runs wider than the phone (2 Jan: the last stop's name on the rail did).
      const stops = await p.evaluate(() => document.querySelectorAll("#place button").length);
      for (let i = 0; i < stops; i++) {
        const wide = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (wide > 0) faults.push(`Screening at 390, item ${i + 1}: the page is ${wide}px wider than the phone`);
        await p.keyboard.press("ArrowRight"); await sleep(500);
      }
      await p.close();
    }
    assert.deepEqual(faults, [], faults.join("\n"));
  } finally {
    await browser.close();
    try { process.kill(-ui.pid!, "SIGTERM"); } catch { /* gone */ }
    if (process.env.RETAKE_GATE_KEEP) console.log("kept " + root); else fs.rmSync(root, { recursive: true, force: true });
  }
});
