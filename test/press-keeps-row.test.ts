/** Show's camera around a press: the pressed row stays whole. A first user's Ledgerly take pressed "Mark as paid"
    and the app, as it should, put "Marked as paid." at the top and a new line in the payments: the page grew above
    the buttons, and the video ended on the "Mark as paid / Undo / Reopen" row cut off at the bottom. This app does
    the same on a tall page, and every recorded frame from the press's settling on must hold the row whole; the
    notice, where it cannot fit beside it, goes out whole rather than cut in half. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { FRAME_SCRIPT, bringIntoView, record } from "../src/record.js";
import { loadManifest } from "../src/manifest.js";
import { ffmpegBin } from "../src/media-bin.js";

const PORT = 4423;
// The pressed row is magenta and the notice green, edge to edge, so a frame says where each is by its colour alone.
const PAGE = `<!doctype html><title>Ledger</title><body style="margin:0;font:16px system-ui;background:#fff">
<header style="height:56px;background:#eee;display:flex;align-items:center;padding:0 24px">Ledger</header>
<main style="padding:24px">
  <div id="notices"></div>
  <h1 style="margin:0 0 16px;height:40px;font-size:28px">Invoice 1002</h1>
  <table id="list" style="width:100%;border-collapse:collapse"><tr style="height:40px"><td>Payment</td><td>$400.00</td></tr></table>
  <div style="height:230px;background:#f6f6f3;margin:16px 0">Invoice total, paid, outstanding</div>
  <div id="row" style="display:flex;gap:10px;align-items:center;height:56px;padding:0 12px;background:#ff00ff">
    <button id="go" style="height:36px">Mark as paid</button><button style="height:36px">Undo</button><button style="height:36px">Reopen</button>
  </div>
  <p style="height:120px">All invoices</p>
</main>
<script>
document.getElementById('go').onclick = () => setTimeout(() => {
  document.getElementById('notices').innerHTML = '<div role="status" style="height:48px;margin-bottom:12px;background:#00c000;color:#fff;display:flex;align-items:center;padding:0 12px">Marked as paid.</div>';
  document.getElementById('list').insertAdjacentHTML('beforeend', '<tr style="height:40px"><td>Marked as paid</td><td>$800.00</td></tr>');
}, 60);
</script></body>`;
const server = http.createServer((_q, r) => { r.writeHead(200, { "content-type": "text/html" }); r.end(PAGE); });

test.before(() => new Promise<void>((ok) => server.listen(PORT, "127.0.0.1", ok)));
test.after(() => new Promise<void>((ok) => { server.close(() => ok()); }));

/** One column of the video, frame by frame: for each frame, the rows (px) that are magenta and that are green. */
function bands(video: string, from: number, x: number, w: number, h: number): { t: number; row: number[]; notice: number[] }[] {
  const fps = 15;
  const raw = execFileSync(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-ss", from.toFixed(3), "-i", video,
    "-vf", `fps=${fps},scale=${w}:${h},crop=1:${h}:${x}:0`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 64 * 1024 * 1024 });
  const out: { t: number; row: number[]; notice: number[] }[] = [];
  for (let f = 0; (f + 1) * h * 3 <= raw.length; f++) {
    const row: number[] = [], notice: number[] = [];
    for (let y = 0; y < h; y++) {
      const i = (f * h + y) * 3, r = raw[i], g = raw[i + 1], b = raw[i + 2];
      if (r > 190 && g < 90 && b > 190) row.push(y);
      if (g > 150 && r < 90 && b < 90) notice.push(y);
    }
    out.push({ t: from + f / fps, row, notice });
  }
  return out;
}

test("after a press that grows the page above it, the pressed row stays whole in the recorded frames", { timeout: 120_000 }, async () => {
  // The press is found in the picture itself (a recorder's clock and the video's differ): the first frame in which
  // the row is no longer where it stood. On a starved machine the recorder can lose the end of the video (see
  // video-start.test.ts); that, and only that, is recorded again, at most twice, and said.
  let frames: ReturnType<typeof bands> = [], moved = -1, h = 0, rowPx = 0;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "press-keeps-row-"));
    const f = path.join(dir, "t.yaml");
    fs.writeFileSync(f, [
      "name: t", `url: http://127.0.0.1:${PORT}/`, "preset: draft", "waitForSelector: \"#go\"",
      "steps:", "  - { action: scene, label: a }", "  - { action: wait, ms: 600 }",
      "  - { action: click, selector: \"#go\" }", "  - { action: waitFor, selector: \"[role=status]\" }", "  - { action: wait, ms: 1800 }",
    ].join("\n"));
    const out = path.join(dir, "out");
    fs.mkdirSync(out);
    const take = await record(loadManifest(f).manifest, { outDir: out, manifestDir: dir, headed: false, log: () => {} });
    assert.ok(take.ok && take.video && fs.existsSync(take.video), `the take was recorded: ${take.timeline.filter((e) => !e.ok).map((e) => `${e.summary}: ${e.error}`).join("; ") || take.partial || "no video"}`);
    h = take.quality.height; rowPx = 56 * take.quality.scale;
    // One column right of the buttons, where nothing but the row's own colour is.
    frames = bands(take.video!, 0, Math.round(take.quality.width * 0.9), take.quality.width, h);
    const painted = frames.findIndex((x) => x.row.length > 0), at0 = frames[painted]?.row[0] ?? -1;
    moved = painted < 0 ? -1 : frames.findIndex((x, i) => i > painted && (x.row[0] === undefined || Math.abs(x.row[0] - at0) > 2));
    if (moved > 0 && frames.length - moved > 20) break;
    process.stderr.write(`# press-keeps-row: attempt ${attempt}: ${frames.length} frames, the press at ${moved}: the recorder was starved; recording again\n`);
  }
  assert.ok(moved > 0 && frames.length - moved > 20, `the press and what followed are in the video (${frames.length} frames, the press at ${moved})`);
  const whole = (ys: number[]) => ys.length >= rowPx - 4 && ys[0] > 0 && ys[ys.length - 1] < h - 1;
  const say = (x: (typeof frames)[number]) => `${x.t.toFixed(2)}s: rows ${x.row[0] ?? "-"}..${x.row.at(-1) ?? "-"} of ${h}`;
  assert.ok(whole(frames[moved - 1].row), `the row is whole at the press (${say(frames[moved - 1])})`);
  // From the moment the page has settled and the camera has followed (under a second, on a busy machine too) to the end.
  const settled = frames.slice(moved).filter((x) => x.t >= frames[moved].t + 0.9);
  assert.ok(settled.length > 8, `frames to look at (${settled.length})`);
  const cut = settled.filter((x) => !whole(x.row));
  assert.equal(cut.length, 0, `the pressed row is cut or gone in ${cut.length} of ${settled.length} frames after the press, first at ${cut[0] ? say(cut[0]) : ""}`);
  // The notice, where it cannot fit beside the row, is out whole: never a strip of it at the top.
  const sliced = settled.filter((x) => x.notice.length > 0 && x.notice.length < 48 * (rowPx / 56) - 4);
  assert.equal(sliced.length, 0, `the notice is cut in half in ${sliced.length} frames`);
});

test("before a press, the row comes into view with the app's notice still above it when both fit", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    await page.setContent(`<body style="margin:0;font:16px system-ui"><main style="padding:24px">
      <div role="status" id="notice" style="height:48px;background:#00c000;color:#fff">Payment recorded.</div>
      <div style="height:380px"></div>
      <div id="row" style="display:flex;gap:10px;height:56px;align-items:center"><label for="amt">Amount</label><input id="amt"><button>Record</button></div>
      <div style="height:1200px"></div></main></body>`);
    await bringIntoView(page, "#amt", 5000);
    const row = (await page.locator("#row").boundingBox())!, notice = (await page.locator("#notice").boundingBox())!;
    assert.ok(row.y >= 0 && row.y + row.height <= 540 - 540 * 0.06 + 1, `the row is whole, clear of the bottom (${row.y}..${row.y + row.height})`);
    assert.ok(notice.y >= 0, `the notice is still whole at the top (${notice.y})`);
  } finally { await browser.close(); }
});

test("a scroll to a part of the page lands a few px off where asked when that keeps a line from being cut at an edge", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    // Lines of text 45px apart, each 24px tall, so a 540px view can have both edges in a gap; an edge at 1012 cuts one.
    await page.setContent(`<body style="margin:0;font:16px/24px system-ui">${Array.from({ length: 80 }, (_, i) => `<p style="position:absolute;top:${i * 45 + 6}px;left:20px;margin:0;height:24px">Line ${i}</p>`).join("")}<div style="height:3400px"></div></body>`);
    await page.evaluate(FRAME_SCRIPT);
    const dy = (await page.evaluate("window.__retakeFrame.snap(1012)")) as number;
    assert.ok(Math.abs(dy - 1012) <= 540 * 0.12, `close to where it was asked (${dy})`);
    const cut = (edge: number) => Array.from({ length: 80 }, (_, i) => i * 45 + 6).some((t) => t < edge + 3 && t + 24 > edge - 3);
    assert.ok(!cut(dy) && !cut(dy + 540), `no line cut at the top (${dy}) or the bottom (${dy + 540})`);
  } finally { await browser.close(); }
});
