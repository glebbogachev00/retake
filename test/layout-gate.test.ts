/* The layout gate (1 Jan): Gleb was shown pages whose columns did not line up, text squeezed to the left, marks that
   missed what they marked. No page gets to him like that again: this opens every page of a real window, on a
   workspace made here, and fails the build on any of

     the column      a wide page's content sits on the header's own edges; a narrow one is one centred column
     poking out      no visible block runs past the column's edges
     squeezed text   no paragraph averages under 35 characters a line while its column could hold more
     dead gaps       no gap over 80px between consecutive blocks in a page's top
     the rail        Screening's rail, with 8 stops or fewer, sits centred in the column
     marks           a change mark is inside its picture, keeps 2px of room (none only at its card's edge), its
                     outline and tag meet no other line of text, and a word not drawn on a tag is in the caption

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
import { addItem } from "../src/approve/store.js";
import { buildFixShare } from "../src/watch/fix-share.js";

const R = path.join(import.meta.dirname, "..");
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
  for (const [i, t] of ["A new look", "Every action shown", "Film", "Sessions", "Vandal", "Activity"].entries())
    addItem(root, { title: t, short: t.split(" ")[0], what: `${t}: what changed, in one plain sentence that is long enough to wrap on a phone and show its lines.`, look: ["What to look at"], media: [{ path: pic, caption: `${t}, on a laptop` }] }, new Date(Date.UTC(2027, 0, 1, 9, i)));
  // Activity: one line of what the agent did.
  fs.mkdirSync(path.join(root, "outputs", "activity"), { recursive: true });
  fs.writeFileSync(path.join(root, "outputs", "activity", "agent.jsonl"), JSON.stringify({ e: "start", id: "a1", at: "2027-01-01T09:00:00.000Z", tool: "watch", what: "Running Watch", project: "shop" }) + "\n" + JSON.stringify({ e: "end", id: "a1", at: "2027-01-01T09:00:20.000Z", ok: true, line: "Ran Book a room: it passed" }) + "\n");
  return root;
}

/** What is wrong with the page's layout, as sentences; [] when nothing is. `kind`: wide (the header's column) or narrow. */
const FAULTS = String.raw`(kind) => {
  const out = [];
  const W = innerWidth, top = document.querySelector('.rt-top, header');
  const cs = top ? getComputedStyle(top) : null;
  const colL = cs ? parseFloat(cs.paddingLeft) : 0, colR = cs ? W - parseFloat(cs.paddingRight) : W;
  const skip = (e) => e.closest('.rt-top, nav.subnav, .rt-tabs, header, .rt-self, .place, dialog, [hidden], .rt-menu, .vd-view, .vd-share');
  const shown = (e) => { if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false; const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight * 3; };
  const boxy = (e) => { const st = getComputedStyle(e); return !e.children.length || /^(IMG|VIDEO|BUTTON|INPUT|TEXTAREA|SELECT)$/.test(e.tagName) || st.borderTopWidth !== '0px' || (st.backgroundColor !== 'rgba(0, 0, 0, 0)' && st.backgroundColor !== 'transparent'); };
  let L = Infinity, Rr = -Infinity;
  for (const e of document.body.querySelectorAll('*')) {
    if (skip(e) || !shown(e) || !boxy(e)) continue;
    // a mark, a picture inside a zoomed frame, a fill: drawn inside its picture, judged there
    if (e.closest('.rm-mark, .zoomer, .vd-frm, .slide, .stage .pair .appbody, .scursor')) continue;
    const r = e.getBoundingClientRect();
    if (r.width >= W - 2) continue;
    if (r.left < colL - 2 || r.right > colR + 2) out.push('pokes out of the column (' + Math.round(colL) + '–' + Math.round(colR) + '): ' + (e.className || e.tagName) + ' at ' + Math.round(r.left) + '–' + Math.round(r.right));
    L = Math.min(L, r.left); Rr = Math.max(Rr, r.right);
  }
  if (isFinite(L)) {
    if (kind === 'wide' && (Math.abs(L - colL) > 2 || Math.abs(Rr - colR) > 2)) out.push('not on the column: content ' + Math.round(L) + '–' + Math.round(Rr) + ', column ' + Math.round(colL) + '–' + Math.round(colR));
    if (kind === 'narrow' && W > 760 && Math.abs((L + Rr) / 2 - W / 2) > 2) out.push('narrow column not centred: ' + Math.round(L) + '–' + Math.round(Rr));
  }
  // squeezed text
  for (const e of document.body.querySelectorAll('p, h1, h2, li, dd')) {
    if (skip(e) || !shown(e) || e.closest('.rm-mark, .zoomer, .vd-frm, .slide')) continue;
    const t = (e.textContent || '').replace(/\s+/g, ' ').trim(); if (t.length < 60) continue;
    const st = getComputedStyle(e), lh = parseFloat(st.lineHeight) || parseFloat(st.fontSize) * 1.4, r = e.getBoundingClientRect();
    const lines = Math.max(1, Math.round(r.height / lh));
    const room = (e.parentElement || e).getBoundingClientRect().width;
    if (lines > 1 && t.length / lines < 35 && r.width < room * 0.6) out.push('squeezed: "' + t.slice(0, 40) + '…" ' + Math.round(t.length / lines) + ' characters a line');
  }
  // dead gaps in the top of the page: between one block and the next below it
  const blocks = [...document.querySelectorAll('main > *, #app > *, #app > * > *, main > * > *')].filter((e) => !skip(e) && shown(e)).map((e) => e.getBoundingClientRect()).filter((r) => r.top < 700 && r.height > 4).sort((a, b) => a.top - b.top);
  for (let i = 1; i < blocks.length; i++) {
    const above = blocks.slice(0, i).reduce((m, r) => Math.max(m, r.bottom), -Infinity);
    const gap = blocks[i].top - above;
    if (gap > 80) out.push('a dead gap of ' + Math.round(gap) + 'px at y ' + Math.round(above));
  }
  // the rail
  const rail = document.querySelector('.place');
  if (rail && shown(rail) && rail.querySelectorAll('button').length <= 8) { const r = rail.getBoundingClientRect(); if (Math.abs((r.left + r.right) / 2 - (colL + colR) / 2) > 2) out.push('rail not centred: ' + Math.round(r.left) + '–' + Math.round(r.right)); }
  return out;
}`;

/** What is wrong with the page's change marks. */
const MARK_FAULTS = String.raw`() => {
  const out = [];
  const cap = (document.getElementById('caption') || {}).textContent || '';
  for (const e of document.querySelectorAll('.rm-mark')) {
    const host = e.offsetParent; if (!host) continue;
    const r = e.getBoundingClientRect(), h = host.getBoundingClientRect(), st = getComputedStyle(e);
    if (r.left < h.left - 1 || r.right > h.right + 1 || r.top < h.top - 1 || r.bottom > h.bottom + 1) out.push('a mark outside its picture: ' + e.className);
    const pads = ['Top', 'Right', 'Bottom', 'Left'].map((k) => parseFloat(st['padding' + k]) || 0);
    // the same room on every side: 4px clear inside the ring (its width on top), as it is drawn
    const ring = parseFloat(st.getPropertyValue('--rm-w')) || 2, zoom = r.width / (e.offsetWidth || r.width);
    if (!e.classList.contains('gap') && (new Set(pads.map((p) => p.toFixed(2))).size > 1 || Math.abs((pads[0] - ring) * zoom - 4) > 0.6)) out.push('a mark without 4px clear on every side: ' + pads.map((p) => p.toFixed(1)).join(' '));
    // its word: on a tag that is shown, or in the caption
    const word = e.dataset.word;
    if (word && !e.classList.contains('rm-quiet')) {
      const says = { Missing: 'missing', New: 'new', Fixed: 'works', Broke: 'broke', Changed: 'changed', Pressed: 'pressed' }[word] || word.toLowerCase();
      if (document.getElementById('caption') && !cap.toLowerCase().includes(says)) out.push('the caption does not say what "' + word + '" marks');
    }
  }
  // its outline meets no other line of text (the fix page knows each picture's lines)
  if (typeof V !== 'undefined' && V.steps) {
    for (const k of ['before', 'after']) {
      const marksEl = document.getElementById(k + 'Marks'); if (!marksEl) continue;
      const W = marksEl.clientWidth, H = marksEl.clientHeight, i = V.steps.findIndex((s) => s[k] && s[k].marks && s[k].marks.length);
      const d = i >= 0 ? V.steps[i][k] : null; if (!d || !d.texts) continue;
      for (const e of marksEl.querySelectorAll('.rm-mark:not(.gap)')) {
        const pc = (v) => (parseFloat(v) || 0) / 100, st = getComputedStyle(e);
        const T = { x: pc(e.style.left) * W, y: pc(e.style.top) * H, w: pc(e.style.width) * W, h: pc(e.style.height) * H };
        const P = { x: T.x - parseFloat(st.paddingLeft), y: T.y - parseFloat(st.paddingTop), w: T.w + parseFloat(st.paddingLeft) + parseFloat(st.paddingRight), h: T.h + parseFloat(st.paddingTop) + parseFloat(st.paddingBottom) };
        for (const t of d.texts) { const b = { x: t[0] * W, y: t[1] * H, w: t[2] * W, h: t[3] * H };
          const inT = b.x >= T.x - 1 && b.y >= T.y - 1 && b.x + b.w <= T.x + T.w + 1 && b.y + b.h <= T.y + T.h + 1;
          const meets = b.x < P.x + P.w && b.x + b.w > P.x && b.y < P.y + P.h && b.y + b.h > P.y;
          if (meets && !inT) out.push('a mark\u2019s outline meets a line of text it does not mark'); }
      }
    }
  }
  return out;
}`;

test("every page keeps to one column, no text is squeezed, no dead gaps, the rail centred, every mark on its mark", { timeout: 300_000 }, async () => {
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
    const pages: [string, string, "wide" | "narrow"][] = [
      ["the run's tests", `${U}/watch/tests?project=shop`, "wide"], ["Sessions", `${U}/watch/sessions?project=shop`, "wide"],
      ["Screening", `${U}/watch/screening`, "wide"], ["Prototype", `${U}/prototype`, "wide"],
      ["Activity", `${U}/watch/activity?project=shop`, "narrow"], ["Add an app", `${U}/watch/add`, "narrow"], ["Paste a link", `${U}/watch/loose`, "narrow"],
      ["Vandal before a go", `${U}/watch/vandal?project=shop`, "narrow"],
      ["a fix page", "file://" + path.join(fix.dir, "index.html"), "wide"], ["a run you send", "file://" + share, "wide"],
    ];
    const faults: string[] = [];
    for (const w of [1440, 1920, 390]) {
      for (const [name, url, kind] of pages) {
        const p: Page = await browser.newPage({ viewport: { width: w, height: w < 600 ? 844 : 900 }, colorScheme: "dark" });
        await p.goto(url); await sleep(1500);
        const f = (await p.evaluate(`(${FAULTS})(${JSON.stringify(w < 600 ? "phone" : kind)})`)) as string[];
        faults.push(...f.map((x) => `${name} at ${w}: ${x}`));
        await p.close();
      }
      // the fix page's marks
      {
        const p = await browser.newPage({ viewport: { width: w, height: w < 600 ? 844 : 900 }, colorScheme: "dark" });
        await p.goto("file://" + path.join(fix.dir, "index.html")); await sleep(2500);
        const f = (await p.evaluate(`(${MARK_FAULTS})()`)) as string[];
        faults.push(...f.map((x) => `fix page marks at ${w}: ${x}`));
        await p.close();
      }
    }
    assert.deepEqual(faults, [], faults.join("\n"));
  } finally {
    await browser.close();
    try { process.kill(-ui.pid!, "SIGTERM"); } catch { /* gone */ }
    if (process.env.RETAKE_GATE_KEEP) console.log("kept " + root); else fs.rmSync(root, { recursive: true, force: true });
  }
});
