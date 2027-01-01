/** Gold (src/cursor.ts), Retake's one pointer: where it presses, the look it hands the video recorder, and the ring
    and dip ffmpeg draws for it. Picked 1 Jan 2027 from a round of six. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";
import { AIM_SCRIPT, ARROW_PNG, GOLD, aimPoint, aimShares, goldDipFilters, goldLook, goldRingFilters, dipWindows, hotAt } from "../src/cursor.js";
import { ffmpegBin } from "../src/media-bin.js";

const ROOT = path.join(import.meta.dirname, "..");

test("it presses near the lower right, inside and clear of the edge; a small thing at its middle", () => {
  assert.deepEqual(aimShares(120, 40), [108 / 120, 0.78], "a button: 12 px in from the right, a fifth of the way up");
  assert.deepEqual(aimShares(20, 20), [0.5, 0.5], "an icon or a checkbox: its middle");
  assert.deepEqual(aimShares(140, 18), [128 / 140, 0.5], "a line of link text: along it, at its middle height");
  const [fx, fy] = aimShares(30, 30);
  assert.ok(30 - fx * 30 >= 7.5 - 1e-9 && 30 - fy * 30 >= 7.5 - 1e-9, "kept off the edge of a small box");
  const p = aimPoint({ x: 100, y: 200, width: 1000, height: 600 });
  assert.deepEqual([p.x, p.y], [1100 - 12, 800 - 12], "a big box: 12 px in from its corner");
});

test("the window's replays aim the same way (motion.js), and the recorder's copy of the aim is word for word", () => {
  const win: Record<string, unknown> = {};
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "src", "ui", "motion.js"), "utf8"), { window: win });
  const M = win.RetakeMotion as { aim: (b: object) => { left: number; top: number } };
  for (const [w, h] of [[120, 40], [20, 20], [140, 18], [30, 30], [600, 300]]) {
    const a = M.aim({ left: 10, top: 20, width: w, height: h }), b = aimPoint({ x: 10, y: 20, width: w, height: h });
    assert.deepEqual([a.left, a.top], [b.x, b.y], `${w} × ${h}`);
  }
  const patch = fs.readFileSync(path.join(ROOT, "scripts", "patch-testreel.mjs"), "utf8");
  assert.ok(patch.includes("const AIM = `" + AIM_SCRIPT + "`;"), "scripts/patch-testreel.mjs carries AIM_SCRIPT unchanged");
});

test("in a page, the aim reaches the element itself, never a control nested in its corner", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await page.setContent(`<style>body{margin:0;font:14px sans-serif}</style>
      <button id="send" style="position:absolute;left:40px;top:40px;width:130px;height:40px">Send invoice</button>
      <div id="card" style="position:absolute;left:40px;top:120px;width:300px;height:160px;background:#eee">A card
        <button id="del" style="position:absolute;right:0;bottom:0;width:120px;height:70px">Delete</button></div>
      <input id="box" type="checkbox" style="position:absolute;left:40px;top:320px">
      <div id="under" style="position:absolute;left:40px;top:380px;width:200px;height:60px;background:#ddd"></div>
      <div style="position:absolute;left:40px;top:380px;width:200px;height:60px;background:rgba(0,0,0,.1)"></div>`);
    const aim = (sel: string) => page.$eval(sel, new Function("return " + AIM_SCRIPT)() as (el: Element) => [number, number]);
    assert.deepEqual(await aim("#send"), [118 / 130, 0.78]);
    const card = await aim("#card");
    assert.ok(card[0] < 288 / 300 || card[1] < 148 / 160, `the card's own corner holds a button: it comes in (${card})`);
    const at = await page.$eval("#card", (el, f) => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.left + f[0] * r.width, r.top + f[1] * r.height)?.id; }, card);
    assert.equal(at, "card", "and what it presses is the card");
    assert.deepEqual(await aim("#box"), [0.5, 0.5], "a checkbox: its middle");
    assert.deepEqual(await aim("#under"), [0.5, 0.5], "covered everywhere: its middle, as it always was");
  } finally { await browser.close(); }
});

test("a video is pressed at its middle, off its player's bar, and the press plays it", { timeout: 60_000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gold-video-"));
  const clip = path.join(dir, "v.webm");
  const made = spawnSync(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=25:duration=3", "-c:v", "libvpx", "-b:v", "200k", clip]);
  assert.equal(made.status, 0, String(made.stderr));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await page.route("http://screening.test/**", (r) => r.request().url().endsWith(".webm")
      ? r.fulfill({ body: fs.readFileSync(clip), contentType: "video/webm" })
      : r.fulfill({ body: `<body style="margin:0"><video id="v" src="/v.webm" controls muted playsinline loop style="position:absolute;left:40px;top:40px;width:640px;height:360px"></video></body>`, contentType: "text/html" }));
    await page.goto("http://screening.test/");
    await page.waitForFunction(() => (document.getElementById("v") as HTMLVideoElement).readyState >= 2);
    const f = await page.$eval("#v", new Function("return " + AIM_SCRIPT)() as (el: Element) => [number, number]);
    assert.deepEqual(f, [0.5, 0.5], "its middle, never the lower right where its bar is");
    await page.mouse.click(40 + f[0] * 640, 40 + f[1] * 360);
    await page.waitForFunction(() => !(document.getElementById("v") as HTMLVideoElement).paused, null, { timeout: 5000 });
  } finally { await browser.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("the look handed to the recorder: Gold's arrow, tip and ring at the video's size, the manifest's ring still honoured", () => {
  const L = goldLook(64);
  assert.equal(L.image, ARROW_PNG);
  assert.ok(fs.existsSync(L.image));
  assert.deepEqual(L.hot, { x: 2.3 / 32, y: 2.3 / 32 });
  assert.deepEqual(hotAt(64), { x: 4.6, y: 4.6 });
  assert.ok(L.ring);
  assert.deepEqual([L.ring.d, L.ring.stroke, L.ring.rim, L.ring.ms, L.ring.hold, L.ring.from, L.ring.to], [76, 8, 2, 640, 300, 0.3, 1.15], "38 / 4 / 1 px at 2x");
  assert.deepEqual([L.ring.rgb, L.ring.alpha, L.ring.rimRgb, L.ring.rimAlpha], [[232, 176, 75], 1, [37, 39, 32], 0.28]);
  assert.deepEqual({ ...L.dip }, { ...GOLD.press });
  assert.equal(L.linger, 900, "idle after a press, it stays while the ring plays out");
  assert.deepEqual(goldLook(32, { rippleColor: "rgba(43, 119, 255, 0.5)" }).ring?.rgb, [43, 119, 255], "a manifest's colour");
  assert.deepEqual(goldLook(32, { rippleColor: "#2B77FF" }).ring?.rgb, [43, 119, 255], "as #rrggbb too");
  assert.equal(goldLook(32, { rippleSize: 0 }).ring, null, "rippleSize 0: no ring");
  assert.ok(Math.abs((goldLook(32, { rippleSize: 46 }).ring?.d ?? 0) * 1.15 - 92) < 1e-9, "rippleSize: how far it reaches, fully open");
});

test("ffmpeg draws the ring under the arrow and the dip at its tip", { timeout: 60_000 }, () => {
  const L = goldLook(64), presses = [{ t: 0.3, x: 200, y: 150 }];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gold-ring-"));
  const graph = [
    "[1:v]scale=64:64:flags=lanczos,split=2[arw][arwd]",
    ...goldRingFilters(L.ring!, presses, "0:v", "ringed"),
    `[ringed][arw]overlay=x=${200 - 4.6}:y=${150 - 4.6}:enable='1-(${dipWindows(L, presses)})'[glided]`,
    ...goldDipFilters(L, 64, presses, "arwd", "glided", "out"),
  ].join(";");
  // A still half way through the hold: the ring's edge, 38 px across at 2x opening past 0.8 of its size.
  const frame = path.join(dir, "f.png");
  const r = spawnSync(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=white:s=400x300:d=1:r=60", "-i", ARROW_PNG, "-filter_complex", graph, "-map", "[out]", "-ss", "0.5", "-frames:v", "1", frame], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const raw = spawnSync(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-i", frame, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1e7 });
  const px = (x: number, y: number) => [...raw.stdout.subarray((y * 400 + x) * 3, (y * 400 + x) * 3 + 3)];
  // Left of the tip, on the ring's edge (the arrow is to the lower right of the tip): amber.
  const e = 1 - (1 - 0.2 / 0.64) ** 2, k = 0.3 + 0.85 * e, rad = Math.round(38 * k - 4 * k);
  const amber = px(200 - rad, 150);
  assert.ok(amber[0] > 200 && amber[1] > 140 && amber[1] < 200 && amber[2] < 120, `the ring's edge is amber (${amber})`);
  assert.ok(px(10, 10).every((v) => v >= 250), "nothing else changes");
});
