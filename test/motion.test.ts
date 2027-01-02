/* Retake's motion (src/ui/motion.js): one set of timings for every replay that shows a person what a run
   did, the Fix review, Watch's replay and Vandal's ledger. The numbers are the practice exercises' (Gleb's
   pick, 30 Dec 2026), held in one place; the arrow is Gold (assets/cursor-arrow.png, picked 1 Jan 2027); pause
   holds both arrows where they are and resume goes on from there; a new demonstration cancels the last;
   and with reduced motion everything lands in its final state with no travel, ring or fade. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { chromium, type Page } from "playwright";

const UI = path.join(import.meta.dirname, "..", "src", "ui");
const SRC = fs.readFileSync(path.join(UI, "motion.js"), "utf8");
type Motion = { T: Record<string, any>; css: () => string }; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = (): Motion => { const win: Record<string, unknown> = {}; vm.runInNewContext(SRC, { window: win }); return win.RetakeMotion as Motion; };

test("the timings: one place, the exercises' numbers", () => {
  const { T, css } = load();
  assert.equal(T.glide, 650); assert.equal(T.glideEase, "cubic-bezier(.3,.7,.2,1)");
  assert.equal(T.settle, 135);
  // Gold's press, as the round drew it: the dip to 86% at 35%, at the tip; a bold ring that holds for 300 of 640 ms.
  assert.deepEqual([T.press, T.pressScale, T.pressAt, T.pressOrigin], [340, 0.86, 0.35, "7.1875% 7.1875%"]);
  assert.deepEqual([T.ring, T.ringSize, T.ringStroke, T.ringColor, T.ringFrom, T.ringTo, T.ringOpacity, T.ringHold], [640, 38, 4, "#e8b04b", 0.3, 1.15, 1, 300]);
  assert.equal(T.lookColor, "#dda547", "the focus brackets keep the amber they were picked in");
  // The brackets only once the ring has gone, and the next state (a change outline) only once they have locked.
  assert.deepEqual([T.outlineAfter, T.nextAfter], [640, 300]);
  assert.ok(T.outlineAfter >= T.ring, "the brackets never close in while the press ring shows");
  assert.ok(T.nextAfter > T.focus.ms, "the next state never comes while the brackets are still closing in");
  assert.deepEqual([T.splitHold, T.splitGlide, T.splitAfter], [120, 510, 85]);
  assert.deepEqual([T.read, T.readHold], [500, 460]);
  assert.deepEqual({ ...T.fade }, { tabs: 210, versions: 255, ledger: 245, frames: 230 });
  assert.deepEqual([T.fadeEase, T.framesEase, T.heightExtra, T.heightEase], ["cubic-bezier(.35,0,.25,1)", "ease", 55, "cubic-bezier(.32,0,.22,1)"]);
  assert.deepEqual({ ...T.arrow }, { wide: 32, narrow: 27, phone: 26 });
  assert.deepEqual([...T.hotspot], [2.3 / 32, 2.3 / 32], "the tip at (2.3, 2.3) of the 32 px box");
  assert.deepEqual({ ...T.breakpoints }, { narrow: 740, phone: 370 });
  assert.ok(Object.isFrozen(T), "nothing changes them at run time");
  const c = css();
  for (const want of [".scursor{position:absolute;left:0;top:0;width:calc(32px * var(--rm-scale,1))", "transform:translate(-7.1875%,-7.1875%)", "width:calc(38px * var(--rm-scale,1));height:calc(38px * var(--rm-scale,1))", "border:calc(4px * var(--rm-scale,1)) solid #e8b04b",
    "box-shadow:0 0 0 calc(1px * var(--rm-scale,1)) rgba(37,39,32,.28),inset 0 0 0 calc(1px * var(--rm-scale,1)) rgba(37,39,32,.28)", "z-index:-1",
    "@keyframes rm-down{0%,100%{transform:scale(1)}35%{transform:scale(0.86)}}", "rm-down 340ms linear;transform-origin:7.1875% 7.1875%",
    "rm-ring 640ms cubic-bezier(.5,1,.89,1),rm-ring-fade 640ms linear", "@keyframes rm-ring-fade{0%,46.875%{opacity:1}100%{opacity:0}}",
    "scale(0.3)", "scale(1.15)", "@media(max-width:740px){.scursor{width:calc(27px * var(--rm-scale,1))}}", "@media(max-width:370px){.scursor{width:calc(26px * var(--rm-scale,1))}}", "pointer-events:none!important",
    ".acted,.rm-focus{--rm-c:#dda547", "pointer-events:none;background:none;animation:none}"])
    assert.ok(c.includes(want), `the look carries ${want}`);
  assert.match(c, /@media\(prefers-reduced-motion:reduce\)\{[^@]*animation:none!important/, "reduced motion: no ring, no dip");
});

test("every replay takes its motion from the module, and draws only Gold", () => {
  const watch = fs.readFileSync(path.join(UI, "watch.html"), "utf8");
  const share = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "watch", "fix-share.ts"), "utf8");
  const vandal = fs.readFileSync(path.join(UI, "vandal.js"), "utf8");
  assert.match(watch, /<script src="\/motion\.js"><\/script>/, "the window loads it");
  assert.match(watch, /RetakeMotion\.stage\(L\)/, "Watch's replay presses with it");
  assert.match(share, /<script>\$\{motionSource\(\)\}<\/script>/, "an exported review inlines it");
  assert.match(share, /RetakeMotion\.stage\(\$\('stage'\)/, "the review presses with it");
  assert.match(vandal, /Mo\.ghost\(root, .*?, Mo\.T\.fade\.ledger/, "Vandal fades into the ledger with it");
  for (const [name, src] of [["watch.html", watch], ["fix-share.ts", share], ["vandal.js", vandal]] as const) {
    assert.doesNotMatch(src, /\.scursor\s*\{|\.mk-cur\b|@keyframes (ring|mkring)\b/, `${name} keeps no cursor look of its own`);
    assert.doesNotMatch(src, /cubic-bezier\(\.3,\.7,\.2,1\)/, `${name} copies no glide`);
    assert.doesNotMatch(src, /#E8A33D/i, `${name} draws no pointer of its own colour`);
  }
  // The arrow is Gold, drawn from assets/cursor-arrow.svg: square, 32 CSS px at 4×.
  const png = fs.readFileSync(path.join(import.meta.dirname, "..", "assets", "cursor-arrow.png"));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [128, 128], "128 × 128: 32 CSS px square at 4×");
  const svg = fs.readFileSync(path.join(import.meta.dirname, "..", "assets", "cursor-arrow.svg"), "utf8");
  for (const want of ['stop-color="#f1c263"', 'stop-color="#d99a2b"', 'stroke="#252720" stroke-width="1.9"', 'd="M2 2V21.2L6.9 16.7L10.1 23.9L13.4 22.5L10.3 15.5H16.9Z"'])
    assert.ok(svg.includes(want), `Gold as picked: ${want}`);
});

/** A stage with two windows side by side (or stacked), the module loaded from its file. */
async function stagePage(page: Page, o: { stacked?: boolean } = {}) {
  await page.setContent(`<!doctype html><style>body{margin:0}#stage{position:relative;width:900px;height:${o.stacked ? 700 : 400}px;display:grid;grid-template-columns:${o.stacked ? "1fr" : "1fr 1fr"};gap:20px;padding:20px;box-sizing:border-box}.w{background:#eee;position:relative}</style>
    <div id="stage"><div class="w" id="a"></div><div class="w" id="b"></div></div>`);
  await page.addScriptTag({ content: SRC });
  // tsx names the functions it compiles with a helper the page does not have.
  await page.evaluate("window.__name = (f) => f");
  await page.evaluate(() => {
    const W = window as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const M = W.RetakeMotion, stage = document.getElementById("stage")!;
    const mk = () => { const c = document.createElement("span"); c.className = "scursor"; c.innerHTML = '<img alt=""><i class="ripple"></i>'; stage.appendChild(c); return c; };
    W.S = M.stage(stage, { sides: [mk(), mk()] });
    W.trace = [];
    // `keep`: the next action of the same demonstration, which goes on from where the arrows are.
    W.go = (pts: { left: number; top: number }[], keep?: boolean) => {
      const t = W.S.begin(keep ? { keep: true } : undefined), t0 = performance.now();
      const seam = pts.length > 1 ? W.S.seam(document.getElementById("a"), document.getElementById("b"), pts) : null;
      W.seam = seam;
      return W.S.press(pts.map((at, side) => ({ at, side })), t, { seam, outline: () => W.trace.push(["outline", Math.round(performance.now() - t0)]) })
        .then(() => W.trace.push(["done", Math.round(performance.now() - t0)]), (e: unknown) => W.trace.push(["stopped", String(e)]));
    };
    W.where = () => [W.S.single, ...W.S.sides].map((c: HTMLElement) => ({ on: c.classList.contains("on"), x: Math.round(parseFloat(getComputedStyle(c).left)), y: Math.round(parseFloat(getComputedStyle(c).top)), click: c.classList.contains("click") }));
  });
}

test("Split Click: one arrow to the seam, two from it, pressed together; pause holds both, resume goes on, a new start cancels", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
    await stagePage(page);
    const pts = [{ left: 200, top: 200 }, { left: 640, top: 220 }];
    await page.evaluate((p) => { (window as any).go(p); }, pts); // eslint-disable-line @typescript-eslint/no-explicit-any
    // One arrow first, above the seam, held, then gliding to it.
    await page.waitForTimeout(60);
    let w = await page.evaluate("where()") as { on: boolean; x: number; y: number; click: boolean }[];
    const seam = await page.evaluate("seam") as { left: number; top: number };
    assert.equal(Math.round(seam.left), 450, "the seam is the gap between the two windows");
    assert.equal(Math.round(seam.top), 210, "level with the two targets");
    assert.deepEqual([w[0].on, w[1].on, w[2].on], [true, false, false], "one arrow comes in");
    assert.deepEqual([w[0].x, w[0].y], [450 - 28, 210 - 72]);
    // Halfway through the split glide: pause. Nothing moves while paused.
    await page.waitForTimeout(120 + 200);
    await page.evaluate("S.pause()");
    const a = await page.evaluate("where()") as typeof w;
    await page.waitForTimeout(600);
    const b = await page.evaluate("where()") as typeof w;
    assert.deepEqual(b, a, "paused mid-glide, the arrow stands still");
    assert.ok(a[0].x > 422 && a[0].x < 450, `it was on its way (${a[0].x})`);
    await page.evaluate("S.resume()");
    // Resumed, it reaches the seam, splits there, and both go on to their own targets and press.
    await page.waitForFunction("where()[1].on && where()[2].on", null, { timeout: 2000 });
    w = await page.evaluate("where()") as typeof w;
    await page.waitForFunction("trace.some((x) => x[0] === 'outline')", null, { timeout: 3000 });
    w = await page.evaluate("where()") as typeof w;
    assert.deepEqual([w[1].x, w[1].y, w[2].x, w[2].y], [200, 200, 640, 220], "each arrow on its own window's target");
    assert.deepEqual([w[0].on, w[1].click, w[2].click], [false, true, true], "the one arrow became two, and both pressed");
    await page.waitForFunction("trace.some((x) => x[0] === 'done')", null, { timeout: 2000 });
    const trace = await page.evaluate("trace") as [string, number][];
    const outlineAt = trace.find((x) => x[0] === "outline")![1], doneAt = trace.find((x) => x[0] === "done")![1];
    // 120 + 510 + 85 + 650 + 135 + 640 = 2140 ms of motion before the outline (once the ring has faded), plus the 600 ms it was paused.
    assert.ok(outlineAt > 2140 + 600 - 40 && outlineAt < 2140 + 600 + 250, `the outline came ${outlineAt} ms in`);
    assert.ok(doneAt - outlineAt >= 295 && doneAt - outlineAt < 420, `the next state ${doneAt - outlineAt} ms after the outline`);
    // The pair stays for the next press: no second split.
    await page.evaluate(`trace = []; go([{ left: 260, top: 300 }, { left: 700, top: 300 }], true); 0`);
    await page.waitForTimeout(80);
    w = await page.evaluate("where()") as typeof w;
    assert.deepEqual([w[0].on, w[1].on, w[2].on], [false, true, true], "the two go on together");
    // A new demonstration (a step chosen, a restart, a replay) cancels it: nothing stale goes on.
    await page.waitForTimeout(200);
    await page.evaluate("S.cancel()");
    await page.waitForFunction("trace.some((x) => x[0] === 'stopped')", null, { timeout: 1000 });
    w = await page.evaluate("where()") as typeof w;
    assert.deepEqual(w.map((x) => x.on), [false, false, false]);
    assert.equal(await page.evaluate("document.getAnimations().filter((a) => a.playState === 'running' && !(a instanceof CSSTransition)).length"), 0, "no glide or press left running (the arrows only fade out)");
    // Stacked windows (a phone): the seam is between them, above and below.
    await stagePage(page, { stacked: true });
    await page.evaluate(`go([{ left: 300, top: 150 }, { left: 300, top: 500 }]); 0`);
    await page.waitForTimeout(30);
    const s2 = await page.evaluate("seam") as { left: number; top: number };
    assert.equal(Math.round(s2.top), 350, "between the stacked windows");
    assert.equal(Math.round(s2.left), 300);
  } finally { await browser.close(); }
});

test("reduced motion: the right state at once, with no travel, ring or fade", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 800 }, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await stagePage(page);
    await page.evaluate(`go([{ left: 200, top: 200 }, { left: 640, top: 220 }]); 0`);
    await page.waitForTimeout(40);
    assert.equal(await page.evaluate("document.getAnimations().length"), 0, "nothing travels");
    await page.waitForFunction("trace.some((x) => x[0] === 'done')", null, { timeout: 1500 });
    const trace = await page.evaluate("trace") as [string, number][];
    assert.ok(trace.find((x) => x[0] === "done")![1] < 900, "no long beats either");
    assert.equal(trace[0][0], "outline", "the pressed control is still outlined");
    const w = await page.evaluate("where()") as { on: boolean; x: number; y: number }[];
    assert.deepEqual([w[1].x, w[1].y, w[2].x, w[2].y], [200, 200, 640, 220], "the arrows are where they pressed");
    assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.scursor .ripple')].map((r) => getComputedStyle(r).animationName)`), ["none", "none", "none"], "no ring");
    // A picture changing, and a part of the page: drawn at once, nothing fading.
    const swapped = await page.evaluate(async () => {
      const W = window as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
      const img = document.createElement("img"); img.src = "data:image/gif;base64,R0lGODlhAQABAAAAACw="; document.body.appendChild(img);
      await W.RetakeMotion.swap(img, "data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs=");
      const box = document.createElement("div"); box.innerHTML = "<p>old</p>"; document.body.appendChild(box);
      W.RetakeMotion.ghost(box, () => { box.innerHTML = "<p>new</p>"; });
      return [img.getAttribute("src")!.length > 30, box.innerHTML, document.getAnimations().length, document.querySelectorAll("body > img").length];
    });
    assert.deepEqual(swapped, [true, "<p>new</p>", 0, 1], "no copy fading over it, no animation");
    await ctx.close();
  } finally { await browser.close(); }
});

test("a screen change: the new picture ready underneath, the old one fading out over it", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(`<div id="box" style="position:relative;width:200px"><img id="pic" style="display:block;width:100%"><img id="over" style="position:absolute;inset:0;opacity:0;width:100%"></div>`);
    await page.addScriptTag({ content: SRC });
    const red = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10" fill="red"/></svg>');
    const blue = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10" fill="blue"/></svg>');
    await page.evaluate((r) => { (document.getElementById("pic") as HTMLImageElement).src = r; }, red);
    await page.waitForFunction(() => (document.getElementById("pic") as HTMLImageElement).complete);
    await page.evaluate((b) => { const W = window as unknown as Record<string, any>; W.done = false; W.RetakeMotion.swap(document.getElementById("pic"), b, { over: document.getElementById("over") }).then(() => { W.done = true; }); }, blue); // eslint-disable-line @typescript-eslint/no-explicit-any
    await page.waitForFunction((b) => document.getElementById("pic")!.getAttribute("src") === b, blue, { timeout: 2000 });
    const mid = await page.evaluate(() => [document.getElementById("over")!.getAttribute("src")!.includes("red"), Number(getComputedStyle(document.getElementById("over")!).opacity)]);
    assert.equal(mid[0], true, "the old picture is over the new one");
    assert.ok((mid[1] as number) > 0, "and fading");
    await page.waitForFunction("done", null, { timeout: 2000 });
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("over")!).opacity), "0");
  } finally { await browser.close(); }
});
