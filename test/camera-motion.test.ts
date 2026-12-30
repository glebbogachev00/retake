import { test } from "node:test";
import assert from "node:assert/strict";
import { applyManifest, cameraAt, cameraKeys } from "../src/render.js";
import type { Take } from "../src/record.js";
import type { Manifest } from "../src/manifest.js";

type Entry = Take["timeline"][number];
const W = 1920, H = 1080;

function take(timeline: Entry[], duration = 10): Take {
  return {
    timeline,
    duration,
    trimBefore: 0,
    screenshots: [],
    startedAt: "2026-09-18T00:00:00.000Z",
    finishedAt: "2026-09-18T00:00:10.000Z",
    ok: true,
    quality: { preset: "post-landscape", width: W, height: H, scale: 1, fps: 30 },
  };
}

const scene = (label: string, start: number, camera?: NonNullable<Entry["camera"]>): Entry => ({
  index: start, action: "scene", summary: `scene: ${label}`, label, start, end: start, ok: true, camera,
});
const step = (action: Entry["action"], start: number, summary = `${action} #elsewhere`): Entry => ({
  index: start, action, summary, start, end: start + 0.3, ok: true,
});

const cam = (x: number, more: Partial<NonNullable<Entry["camera"]>> = {}, y = 300) => ({
  zoom: 1.3,
  box: { x, y, width: 180, height: 100 },
  focus: `#target-${x}`,
  ...more,
});

/** The camera as the video has it, sampled every frame. */
const at = (t: Take, s: number) => cameraAt(cameraKeys(structuredClone(t), W, H).keys, s, W, H);
const zoomBetween = (t: Take, from: number, to: number) => {
  const out: number[] = [];
  for (let s = from; s <= to; s += 1 / 30) out.push(at(t, s).z);
  return out;
};
const moves = (t: Take) => {
  const { keys } = cameraKeys(structuredClone(t), W, H);
  const m: { start: number; end: number }[] = [];
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (a.z !== b.z || Math.abs(a.cx - b.cx) > 0.5 || Math.abs(a.cy - b.cy) > 0.5) m.push({ start: a.t, end: b.t });
  }
  return m;
};

test("a focused scene stays in for the whole scene, then returns to wide before the next section", () => {
  const t = take([scene("focus", 1, cam(200)), scene("wide", 8)], 14);
  assert.ok(zoomBetween(t, 2.2, 6.5).every((z) => z > 1.25), "no release a second into the scene");
  const { keys } = cameraKeys(structuredClone(t), W, H);
  assert.equal(keys[0].z, 1, "starts wide");
  assert.equal(keys.at(-1)?.z, 1, "returns wide instead of locking zoom");
  assert.ok((keys.at(-1)?.t ?? 99) <= 8 + 1e-9, "is wide by the time the next section starts");
});

test("a short quiet gap between focused scenes is held, not zoomed out and back in", () => {
  const t = take([scene("first", 1, cam(200)), scene("gap", 4), step("wait", 4, "wait 800ms"), scene("second", 5, cam(1500, {}, 700)), scene("wide", 9)], 14);
  assert.ok(zoomBetween(t, 2.2, 7.5).every((z) => z > 1.25), "stays in across the gap");
  assert.equal(moves(t).filter((m) => m.end > 2.2 && m.start < 7.5).length, 1, "one pan to the second target, nothing else");
});

test("a long unfocused stretch, or one where the demo acts, goes wide", () => {
  const long = take([scene("first", 1, cam(200)), scene("rest", 4), scene("second", 8, cam(1500)), scene("wide", 11)], 14);
  assert.ok(zoomBetween(long, 4.8, 7.8).every((z) => z === 1), "a 4 s rest is wide");
  const click = take([scene("first", 1, cam(200)), scene("open", 4.5), step("click", 4.5), scene("second", 5.5, cam(1500)), scene("wide", 10)], 14);
  assert.equal(at(click, 4.5).z, 1, "wide by the moment the click happens, so it is seen");
});

test("auto focus lets go before the scene acts somewhere else; a focus the person chose holds", () => {
  const auto = take([scene("focus", 1, cam(200)), step("wait", 1), step("click", 6), scene("wide", 9)], 12);
  assert.ok(at(auto, 4).z > 1.25, "in while nothing happens");
  assert.equal(at(auto, 6).z, 1, "wide when the click lands elsewhere");
  const onFocus = take([scene("focus", 1, cam(200)), step("click", 6, "click #target-200"), scene("wide", 9)], 12);
  assert.ok(at(onFocus, 6).z > 1.25, "a click on the focus itself is in the frame already");
  const chosen = take([scene("focus", 1, cam(200, { focusSet: true })), step("type", 6), scene("wide", 9)], 12);
  assert.ok(at(chosen, 6).z > 1.25, "the person's own focus stays");
  const tooSoon = take([scene("focus", 1, cam(200)), step("click", 1.5), scene("wide", 9)], 12);
  assert.ok(zoomBetween(tooSoon, 0, 12).every((z) => z === 1), "no zoom in just to come straight out");
});

test("a target already well inside the frame is not chased", () => {
  const t = take([scene("first", 1, cam(400)), scene("near", 4, cam(700)), scene("wide", 8)], 12);
  const first = at(t, 3.5), later = at(t, 6);
  assert.equal(later.cx, first.cx);
  assert.equal(later.cy, first.cy);
  assert.equal(moves(t).length, 2, "in once, out once");
});

test("the zoom stays steady across a stretch and changes only when a target will not fit", () => {
  const steady = take([scene("a", 1, cam(200)), scene("b", 4, cam(1500, {}, 800)), scene("c", 7, cam(200, {}, 800)), scene("wide", 10)], 13);
  const zs = zoomBetween(steady, 2.2, 8.5);
  assert.ok(zs.every((z) => Math.abs(z - 1.3) < 1e-6), "pans at one zoom");
  const big = take([scene("a", 1, cam(200)), scene("big", 4, { zoom: 1.3, box: { x: 100, y: 100, width: 1500, height: 600 }, focus: "#big" }), scene("wide", 8)], 12);
  const inBig = at(big, 6.2);
  assert.ok(inBig.z < 1.25 && inBig.z > 1.1, "zooms out just enough for the big target");
  const x0 = inBig.cx - W / (2 * inBig.z);
  assert.ok(x0 <= 100 - 20 && x0 + W / inBig.z >= 1600 + 20, "and the whole target is in frame");
});

test("moves are slow, never overlap, and the camera rests between them", () => {
  const t = take([scene("a", 1, cam(200)), scene("b", 3, cam(1500, {}, 800)), scene("c", 4, cam(200, {}, 800)), scene("d", 5, cam(1500)), scene("wide", 9)], 12);
  const m = moves(t);
  for (const x of m) assert.ok(x.end - x.start >= 0.6 - 1e-9, `a move of ${(x.end - x.start).toFixed(2)} s is too quick to follow`);
  for (let i = 1; i < m.length; i++) assert.ok(m[i].start >= m[i - 1].end + 0.8 - 1e-9, "a rest between moves");
});

test("the person's own camera values still win", () => {
  // zoom
  const zoomed = take([scene("a", 1, cam(200)), scene("closer", 4, cam(900, { zoom: 1.8, zoomSet: true })), scene("wide", 9)], 12);
  assert.ok(Math.abs(at(zoomed, 7).z - 1.8) < 1e-6, "an asked zoom is used, even mid-shot");
  // easeMs
  const quick = take([scene("a", 1, cam(200, { easeMs: 400 })), scene("wide", 6)], 9);
  const { keys } = cameraKeys(structuredClone(quick), W, H);
  assert.ok(Math.abs(keys[1].t - keys[0].t - 0.4) < 1e-6, "an asked ease sets the move");
  // holdMs: hold that long, then back out, even with a long scene left
  const held = take([scene("a", 1, cam(200, { holdMs: 1400 })), scene("wide", 9)], 12);
  assert.ok(at(held, 3).z > 1.25, "holds");
  assert.equal(at(held, 5).z, 1, "then lets go as asked");
  // camera: static in a short gap
  const still = take([scene("a", 1, cam(200)), Object.assign(scene("still", 4), { cameraStatic: true }), scene("b", 5, cam(1500)), scene("wide", 9)], 12);
  assert.equal(at(still, 4.2).z, 1, "a scene the person made static is wide");
});

test("applyManifest marks what the person set for the camera", () => {
  const m = {
    steps: [
      { action: "scene", label: "a", camera: { zoom: 1.6 } },
      { action: "scene", label: "b", camera: { focus: "#x" } },
      { action: "scene", label: "c", camera: "static" },
    ],
    trim: {},
  } as unknown as Manifest;
  const out = applyManifest(m, take([scene("a", 1, cam(200)), scene("b", 3, cam(400)), scene("c", 5, cam(600))]));
  const [a, b, c] = out.timeline;
  assert.equal(a.camera?.zoomSet, true);
  assert.equal(a.camera?.zoom, 1.6);
  assert.equal(b.camera?.focusSet, true);
  assert.equal(c.camera, undefined);
  assert.equal(c.cameraStatic, true);
});

test("the take always ends wide, even when its last scene is focused", () => {
  for (const len of [3, 4, 6]) {
    const t = take([scene("intro", 0), scene("last", 10 - len, cam(1500, {}, 800))], 10);
    const { keys } = cameraKeys(structuredClone(t), W, H);
    assert.ok(keys.length === 0 || (keys.at(-1)!.z === 1 && keys.at(-1)!.t <= 10 + 1e-9), `ends wide (${len} s scene)`);
    assert.equal(at(t, 10).z, 1);
  }
  const explicit = take([scene("last", 1, cam(500, { holdMs: 30_000 }))], 8);
  assert.equal(at(explicit, 8).z, 1, "even a long asked hold lets go by the end");
});

test("every frame on the way stays inside the picture", () => {
  const t = take([scene("corner", 1, cam(0, {}, 0)), scene("far", 4, cam(1740, {}, 980)), scene("big", 7, { zoom: 1.3, box: { x: 0, y: 0, width: 1600, height: 700 }, focus: "#b" }), scene("wide", 10)], 13);
  for (let s = 0; s <= 13; s += 1 / 30) {
    const c = at(t, s);
    const vw = W / c.z, vh = H / c.z;
    assert.ok(c.cx - vw / 2 >= -0.01 && c.cx + vw / 2 <= W + 0.01 && c.cy - vh / 2 >= -0.01 && c.cy + vh / 2 <= H + 0.01, `in frame at ${s.toFixed(2)}`);
  }
});

test("camera scenes removed by head trim cannot lock the retained video zoomed", () => {
  const source = take([scene("trimmed-focus", 1, cam(200)), scene("trimmed-wide", 2), scene("retained-wide", 6)], 10);
  source.trimBefore = 5;
  const motion = cameraKeys(source, W, H);
  assert.equal(motion.count, 0, "does not choreograph camera shots outside the retained timeline");
  assert.deepEqual(motion.keys, []);
});

test("an explicit hold inside adjacent focused scenes does not pump back to wide", () => {
  const t = take([scene("first", 1, cam(200, { holdMs: 1200 })), scene("second", 3, cam(900)), scene("wide", 7)], 10);
  assert.ok(zoomBetween(t, 2.2, 5.5).every((z) => z > 1), "stays focused through the adjacent shot");
  assert.equal(cameraKeys(structuredClone(t), W, H).keys.at(-1)?.z, 1, "releases only after the grouped shot ends");
});

const landing = (action: Entry["action"], start: number, lands?: { x: number; y: number; width: number; height: number }, scrolled?: number): Entry => ({
  ...step(action, start), ...(lands ? { lands } : {}), ...(scrolled === undefined ? {} : { scrolled }),
});

test("inside a shot, a step the take placed is followed, not a reason to go wide", () => {
  const shot = (acts: Entry[]) => take([scene("a", 1, cam(200)), ...acts, scene("b", 6, cam(1650, {}, 850)), scene("wide", 10)], 13);
  // In frame already: nothing moves.
  const inFrame = shot([landing("click", 3.5, { x: 300, y: 350, width: 120, height: 40 })]);
  assert.ok(zoomBetween(inFrame, 2.2, 8.5).every((z) => z > 1.25), "stays in");
  assert.equal(moves(inFrame).filter((m) => m.start > 2.2 && m.start < 8.5).length, 1, "only the pan to b");
  // Near but outside: a pan at the same zoom, never out and back in.
  const near = shot([landing("click", 3.5, { x: 1600, y: 900, width: 120, height: 40 })]);
  assert.ok(zoomBetween(near, 2.2, 8.5).every((z) => z > 1.25), "stays in while it pans");
  assert.ok(at(near, 5).cx > at(near, 3).cx + 100, "and goes to where the click lands");
  // A small scroll leaves the shot alone; a big one, or a click the take did not place, needs wide.
  assert.ok(zoomBetween(shot([landing("scroll", 3.5, undefined, 40)]), 2.2, 8.5).every((z) => z > 1.25), "a small scroll is ignored");
  assert.equal(at(shot([landing("scroll", 4.8, undefined, 600)]), 4.8).z, 1, "a big scroll goes wide");
  assert.equal(at(shot([step("click", 4.8)]), 4.8).z, 1, "an older take's click, not placed, still goes wide");
});

test("a short unfocused stretch with a placed click is held and followed", () => {
  const t = take([scene("a", 1, cam(200)), scene("open", 4.5), landing("click", 4.6, { x: 700, y: 360, width: 200, height: 40 }), scene("b", 5.4, cam(800, {}, 500)), scene("wide", 10)], 13);
  assert.ok(zoomBetween(t, 2.2, 8.5).every((z) => z > 1.25), "no out and back in for the click that opens the next screen");
});

test("after going out, the camera stays out at least 3 s before going in again", () => {
  const t = take([scene("a", 1, cam(200)), step("click", 4.2), scene("b", 5, cam(1500)), scene("c", 8, cam(1500)), scene("wide", 12)], 14);
  const m = moves(t);
  for (let i = 1; i < m.length; i++) {
    const out = cameraKeys(structuredClone(t), W, H).keys.find((k) => Math.abs(k.t - m[i - 1].end) < 1e-9)!;
    if (out.z === 1) assert.ok(m[i].start >= m[i - 1].end + 3 - 1e-9, `back in ${(m[i].start - m[i - 1].end).toFixed(2)} s after going out`);
  }
  for (let s = 0; s < 14; s += 0.1) {
    // never out-then-in within 3 s: a wide frame between two zoomed ones spans at least 3 s
    if (at(t, s).z > 1.01 && at(t, s + 1.5).z === 1) assert.ok(zoomBetween(t, s + 1.5, s + 4.5).every((z) => z < 1.25), `in again too soon after ${s.toFixed(1)} s`);
  }
});

test("a last scene too short to hold about 2 s before the end is not zoomed", () => {
  const short = take([scene("intro", 0), scene("last", 7, cam(1500, {}, 800))], 10);
  assert.deepEqual(cameraKeys(structuredClone(short), W, H).keys, [], "3 s: in, 2 s, out does not fit");
  const long = take([scene("intro", 0), scene("last", 4, cam(1500, {}, 800))], 10);
  assert.ok(at(long, 7).z > 1.25, "6 s: room to hold");
  assert.equal(at(long, 10).z, 1);
});

test("a camera focus is grown to the whole block of text it sits in", async () => {
  const { chromium } = await import("playwright");
  const { textBlockOf } = await import("../src/record.js");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
    await page.setContent(`<style>body{margin:0;font:16px sans-serif} li{display:flex;justify-content:space-between;width:900px;padding:8px} button{width:120px}</style>
      <ul style="margin:0;padding:20px"><li><span>Book a room</span><a id="link" href="#">Changed last night</a></li></ul>
      <div style="display:flex;gap:8px"><button id="btn">Accept as normal</button><button>Open the session</button></div>
      <p style="width:400px">A long paragraph that wraps over more than one line, with <b id="phrase">a phrase</b> in the middle of it and more words after.</p>
      <section style="width:1000px;height:110px"><div id="panel" style="width:300px;height:100px">Panel</div></section>`);
    const link = await page.locator("#link").evaluate(textBlockOf);
    const row = await page.locator("li").evaluate((e) => e.getBoundingClientRect().toJSON());
    assert.ok(link.x <= row.x + 0.5 && link.width >= row.width - 1, "a link grows to its row, so the row's words stay in frame");
    const btn = await page.locator("#btn").evaluate(textBlockOf);
    assert.ok(Math.abs(btn.width - 120) < 1, "a button is whole already");
    const phrase = await page.locator("#phrase").evaluate(textBlockOf);
    assert.ok(Math.abs(phrase.width - 400) < 1, "a phrase grows to its paragraph");
    const panel = await page.locator("#panel").evaluate(textBlockOf);
    assert.ok(Math.abs(panel.width - 300) < 1, "a block is whole already");
  } finally {
    await browser.close();
  }
});

test("while the demo keeps acting on placed steps the shot goes on, however long the stretch", () => {
  // As Fieldbook records it: the form is focused for a moment, then scenes with no focus of their own fill, select, type and save in it.
  const form = { zoom: 1.2, box: { x: 498, y: 96, width: 434, height: 301 }, focus: "#f" };
  const t = take([
    scene("lead", 0.7, form), landing("fill", 0.72, { x: 498, y: 119, width: 420, height: 40 }),
    scene("status", 1.9), landing("select", 1.93, { x: 498, y: 194, width: 420, height: 37 }),
    scene("note", 2.65), landing("type", 2.67, { x: 498, y: 265, width: 420, height: 70 }), landing("click", 5.48, { x: 498, y: 357, width: 101, height: 40 }),
    scene("read", 7.4), step("wait", 7.4, "wait 3500ms"),
  ], 12);
  t.quality = { ...t.quality!, width: 960, height: 464 };
  const m = cameraKeys(structuredClone(t), 960, 464);
  const zs: number[] = [];
  for (let s = 1.9; s <= 5.9; s += 1 / 15) zs.push(cameraAt(m.keys, s, 960, 464).z);
  assert.ok(zs.every((z) => z > 1.15), "in from the form through the Save click");
  const ins = m.keys.filter((k, i) => i > 0 && m.keys[i - 1].z === 1 && k.z > 1).length;
  assert.equal(ins, 1, "one shot: in once");
  assert.equal(m.keys.at(-1)!.z, 1, "and out once");
});

test("auto focus comes from fill and select too", async () => {
  const { autoFocus } = await import("../src/record.js");
  const steps = [
    { action: "scene", label: "a" }, { action: "fill", selector: "#lead", text: "x" },
    { action: "scene", label: "b" }, { action: "select", selector: "#status", value: "Active" },
    { action: "scene", label: "c" },
  ] as unknown as import("../src/manifest.js").Step[];
  assert.equal(autoFocus(steps, 2), "#lead");
  assert.equal(autoFocus(steps, 4), "#status");
  assert.equal(autoFocus(steps, 0), undefined);
});

test("a shot that cannot hold about 2.5 s is not made", () => {
  const short = take([scene("a", 1, cam(200)), scene("rest", 4.5), step("wait", 4.5, "wait 5000ms")], 12);
  assert.deepEqual(cameraKeys(structuredClone(short), W, H).keys, [], "1.1 s in, 2.5 s held and 1.4 s out do not fit in 3.5 s");
  const long = take([scene("a", 1, cam(200)), scene("rest", 6.5), step("wait", 6.5, "wait 5000ms")], 12);
  const k = cameraKeys(structuredClone(long), W, H).keys;
  assert.ok(k.length > 0);
  const hold = k[2].t - k[1].t;
  assert.ok(hold >= 2.5 - 1e-9, `held ${hold.toFixed(2)} s`);
});

test("the framing takes in the next control before it is pressed", () => {
  // The focus is the note field; Save sits just below it and is pressed 3 s later.
  const t = take([
    scene("note", 1, { zoom: 1.3, box: { x: 700, y: 600, width: 400, height: 80 }, focus: "#note" }),
    landing("click", 4, { x: 700, y: 800, width: 120, height: 40 }),
    scene("wide", 9),
  ], 12);
  const before = at(t, 3.5);
  const vh = H / before.z;
  assert.ok(before.cy - vh / 2 <= 800 - 20 && before.cy + vh / 2 >= 840 + 20, "Save is in frame before the click");
  assert.equal(moves(t).length, 2, "no pan needed for it: in, then out");
});

test("frame edges sit between lines of text, never through one", async () => {
  const { place } = await import("../src/render.js");
  const box = { x: 800, y: 530, width: 200, height: 60 };
  const rows: number[][] = [];
  for (let y = 0; y < 1080; y += 60) rows.push([0, y + 4, 1920, y + 34]); // a list: 30 px rows, 30 px apart
  const plain = place(box, 1.3, undefined, W, H);
  const vh = H / 1.3;
  const cut = (cy: number) => rows.filter((r) => (r[1] < cy - vh / 2 - 0.5 && r[3] > cy - vh / 2 + 0.5) || (r[1] < cy + vh / 2 - 0.5 && r[3] > cy + vh / 2 + 0.5)).length;
  assert.ok(cut(plain.cy) > 0, "centring alone cuts a row");
  const safe = place(box, 1.3, rows, W, H);
  assert.equal(cut(safe.cy), 0, "placed, no row is cut at the top or bottom");
  assert.ok(safe.cy - vh / 2 <= box.y && safe.cy + vh / 2 >= box.y + box.height, "and the target stays in frame");
});

test("recording notes the lines on screen for the camera's edges", async () => {
  const { chromium } = await import("playwright");
  const { linesOnScreen } = await import("../src/record.js");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 400 } });
    await page.setContent(`<style>body{margin:0}li{height:30px}</style><ul style="margin:0"><li><span>One</span></li><li><span>Two</span></li></ul><button>Save</button><div style="height:2000px"></div><p>Far below</p>`);
    const ls = await page.evaluate(linesOnScreen);
    assert.ok(ls.some((l) => l[1] === 0 && l[3] === 30), "a list row");
    assert.ok(ls.length >= 4 && ls.every((l) => l[1] < 400), "rows, words and the button on screen; nothing off screen");
  } finally {
    await browser.close();
  }
});
