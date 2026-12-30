import { test } from "node:test";
import assert from "node:assert/strict";
import { applyManifest, cameraAt, cameraKeys, cameraView, readablePx } from "../src/render.js";
import { Manifest, resolve } from "../src/manifest.js";
import type { Take } from "../src/record.js";

type Entry = Take["timeline"][number];
const W = 1920, H = 1080;
/** As a 1080p video shows a recording made at its own size. */
const VIEW = { scale: 1, readPx: readablePx(1920, 1080) };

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
const landing = (action: Entry["action"], start: number, lands?: { x: number; y: number; width: number; height: number }, textPx?: number, scrolled?: number): Entry => ({
  ...step(action, start, `${action} #at-${start}`), ...(lands ? { lands } : {}), ...(textPx ? { textPx } : {}), ...(scrolled === undefined ? {} : { scrolled }),
});
/** A focus whose words are `textPx` tall in the recording (small = needs a zoom at 1080p). */
const cam = (x: number, textPx = 14, more: Partial<NonNullable<Entry["camera"]>> = {}, y = 300) => ({
  zoom: 1.25, box: { x, y, width: 300, height: 120 }, focus: `#target-${x}`, textPx, ...more,
});

type View = typeof VIEW | null;
const keysOf = (t: Take, view: View = VIEW) => cameraKeys(structuredClone(t), W, H, view ?? undefined).keys;
const at = (t: Take, s: number, view: View = VIEW) => cameraAt(keysOf(t, view), s, W, H);
const zoomBetween = (t: Take, from: number, to: number) => {
  const k = keysOf(t), out: number[] = [];
  for (let s = from; s <= to; s += 1 / 30) out.push(cameraAt(k, s, W, H).z);
  return out;
};
const moves = (t: Take, view: View = VIEW) => {
  const keys = keysOf(t, view), m: { start: number; end: number; from: number; to: number }[] = [];
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (a.z !== b.z || Math.abs(a.cx - b.cx) > 0.5 || Math.abs(a.cy - b.cy) > 0.5) m.push({ start: a.t, end: b.t, from: a.z, to: b.z });
  }
  return m;
};
const cycles = (t: Take, view: View = VIEW) => moves(t, view).filter((m) => m.from === 1 && m.to > 1).length;

test("readable text needs no zoom at all", () => {
  // 30 px words in a 1080p video read fine (the bar is about 21 px).
  const t = take([scene("form", 1, cam(200, 30)), landing("click", 3, { x: 800, y: 600, width: 120, height: 40 }, 30), scene("wide", 9)], 12);
  assert.deepEqual(keysOf(t), []);
  // A small button whose label is readable is not zoomed on either.
  const button = take([scene("b", 1, { zoom: 1.25, box: { x: 900, y: 500, width: 60, height: 24 }, focus: "#ok", textPx: 24 }), scene("wide", 9)], 12);
  assert.deepEqual(keysOf(button), []);
});

test("the same page needs a zoom in a vertical video, and not in a landscape one", () => {
  const m = (preset: string) => Manifest.parse({ name: "p", title: "p", url: "https://example.com", preset, camera: "auto", steps: [{ action: "scene", label: "a", caption: "A" }] });
  const land = resolve(m("post-landscape")), vert = resolve(m("post-vertical"));
  // 14 px text, recorded at each preset's own size.
  const shot = (q: typeof land) => {
    const k = q.scale, w = q.viewport.width, h = q.viewport.height;
    const t: Take = { ...take([scene("form", 1, { zoom: 1.25, box: { x: w * 0.3, y: h * 0.3, width: w * 0.3, height: h * 0.15 }, focus: "#f", textPx: 14 * k }), scene("wide", 10)], 13), quality: { preset: q.name, width: w, height: h, scale: k, fps: 30 } };
    return cameraKeys(t, w, h, cameraView(q, t)).keys;
  };
  assert.deepEqual(shot(land), [], "1080p landscape: 28 px words, readable");
  const v = shot(vert);
  assert.ok(v.length > 0, "1080×1920 vertical: the same words need a zoom");
  const depth = Math.max(...v.map((k) => k.z));
  assert.ok(depth > 1.1 && depth < 1.3, `only as deep as reading needs (${depth.toFixed(2)})`);
  assert.equal(Math.round(readablePx(1920, 1080)), 21);
  assert.equal(Math.round(readablePx(1080, 1920)), 33);
});

test("the zoom goes only as deep as the words need", () => {
  const t = take([scene("form", 1, cam(200, 15)), scene("wide", 10)], 13);
  const z = Math.max(...keysOf(t).map((k) => k.z));
  assert.ok(Math.abs(z - VIEW.readPx / 15) < 0.02, `zoom ${z.toFixed(2)} makes 15 px words ${(15 * z).toFixed(1)} px`);
});

test("camera: static, and a camera demo, record as they should", () => {
  const m = (camera: unknown) => Manifest.parse({ name: "p", title: "p", url: "https://example.com", preset: "post-landscape", camera, steps: [{ action: "scene", label: "a", caption: "A" }] });
  const still = resolve(m("static")), auto = resolve(m("auto"));
  const preset = resolve({ ...m("static"), preset: "post-landscape" });
  assert.equal(still.scale, 2, "a static demo records exactly as before");
  assert.equal(still.viewport.width, 1920);
  assert.deepEqual(preset.viewport, still.viewport);
  assert.equal(auto.viewport.width / auto.scale, still.viewport.width / still.scale, "the same page layout");
  assert.ok(auto.viewport.width >= still.viewport.width * 1.5, "with more pixels, so a zoom stays crisp");
  assert.equal(auto.cursor && still.cursor && auto.cursor.size / still.cursor.size, 1.5, "and the cursor looks the same size");
});

test("moves are slow: in about 1.8 s, out about 2.3 s, pans 1.5 to 2.5 s", () => {
  const t = take([scene("a", 1, cam(200, 18)), landing("click", 6, { x: 1600, y: 600, width: 120, height: 40 }, 18), scene("wide", 14)], 17);
  const m = moves(t);
  const inMove = m.find((x) => x.from === 1)!, outMove = m.find((x) => x.to === 1)!, pans = m.filter((x) => x.from > 1 && x.to > 1);
  assert.ok(inMove.end - inMove.start >= 1.6 && inMove.end - inMove.start <= 2, "in");
  assert.ok(outMove.end - outMove.start >= 2 && outMove.end - outMove.start <= 2.5, "out");
  assert.ok(pans.length >= 1);
  for (const p of pans) assert.ok(p.end - p.start >= 1.5 && p.end - p.start <= 2.5, `pan ${(p.end - p.start).toFixed(2)} s`);
  for (let i = 1; i < m.length; i++) assert.ok(m[i].start >= m[i - 1].end + 0.8 - 1e-9, "a rest between moves");
});

test("needs close in time share one shot that holds and pans", () => {
  const t = take([
    scene("a", 1, cam(200, 14)), landing("click", 4, { x: 700, y: 450, width: 120, height: 40 }, 14),
    scene("b", 6, cam(600, 14, {}, 500)), landing("type", 9, { x: 400, y: 650, width: 300, height: 40 }, 14),
    scene("wide", 14),
  ], 17);
  assert.equal(cycles(t), 1, "in once");
  assert.ok(zoomBetween(t, 3, 11).every((z) => z > 1.2), "and stays in across all of it");
});

test("at most one zoom cycle per 15 s", () => {
  // Two needs 8 s apart with a navigation between them: they cannot share a shot, and a second cycle so soon is not made.
  const t = take([scene("a", 1, cam(200, 14)), scene("away", 8), step("navigate", 8), scene("b", 12, cam(1500, 14, {}, 700)), scene("wide", 20)], 24);
  assert.equal(cycles(t), 1);
  // Far enough apart, both get their shot.
  const later = take([scene("a", 1, cam(200, 14)), scene("away", 8), step("navigate", 8), scene("b", 18, cam(1500, 14, {}, 700)), scene("wide", 26)], 30);
  assert.equal(cycles(later), 2);
});

test("a far place that needs the zoom: pull back slowly, travel, push in; never all the way out and back", () => {
  const t = take([
    scene("a", 1, cam(80, 13, {}, 80)), landing("click", 7, { x: 1700, y: 950, width: 150, height: 40 }, 13),
    scene("wide", 16),
  ], 19);
  const m = moves(t);
  assert.equal(cycles(t), 1);
  const back = m.find((x) => x.from > 1 && x.to < x.from - 0.1);
  assert.ok(back, "pulls back to a wider shot");
  assert.ok(back!.end - back!.start >= 2, "slowly");
  assert.ok(m.some((x) => x.start >= back!.end && x.to > back!.to + 0.1), "then pushes in on the far place");
  assert.ok(zoomBetween(t, 3, 12).every((z) => z > 1), "never back to wide in between");
});

test("a far place that needs no zoom ends the shot, once", () => {
  const t = take([
    scene("a", 1, cam(80, 13, {}, 80)), landing("click", 8, { x: 1700, y: 950, width: 150, height: 40 }, 30),
    scene("more", 10), step("wait", 10, "wait 5000ms"), scene("end", 15),
  ], 18);
  assert.equal(cycles(t), 1);
  assert.equal(at(t, 8).z, 1, "wide by the time the demo acts there");
  assert.equal(moves(t).filter((x) => x.to === 1).length, 1, "one move out");
});

test("a shot that cannot hold 2.5 s is not made, and the camera stays out 3 s after one", () => {
  const short = take([scene("a", 1, cam(200, 14)), scene("rest", 5), step("navigate", 5)], 12);
  assert.deepEqual(keysOf(short), [], "1.8 s in, 2.5 s held, 2.3 s out do not fit in 4 s");
  const t = take([scene("a", 1, cam(200, 14)), scene("x", 8.5), step("navigate", 8.5), scene("b", 25, cam(1500, 14)), scene("wide", 33)], 36);
  const m = moves(t);
  for (let i = 1; i < m.length; i++) if (m[i - 1].to === 1 && m[i].from === 1) assert.ok(m[i].start >= m[i - 1].end + 3 - 1e-9);
});

test("placed steps are followed in a shot; what the take did not place needs the wide shot", () => {
  const shot = (acts: Entry[]) => take([scene("a", 1, cam(200, 14)), ...acts, scene("wide", 14)], 17);
  assert.ok(zoomBetween(shot([landing("click", 6, { x: 300, y: 330, width: 100, height: 40 })]), 3, 10).every((z) => z > 1.2), "in frame: stays");
  assert.ok(zoomBetween(shot([landing("scroll", 6, undefined, undefined, 40)]), 3, 10).every((z) => z > 1.2), "a small scroll: stays");
  assert.equal(at(shot([step("click", 8)]), 8).z, 1, "an unplaced click: wide by then");
  assert.equal(at(shot([landing("scroll", 8, undefined, undefined, 600)]), 8).z, 1, "a big scroll: wide by then");
});

test("the framing takes in the next control before it is pressed", () => {
  const t = take([
    scene("note", 1, { zoom: 1.25, box: { x: 700, y: 520, width: 400, height: 80 }, focus: "#note", textPx: 15 }),
    landing("click", 4, { x: 700, y: 640, width: 120, height: 40 }, 15),
    scene("wide", 11),
  ], 14);
  const c = at(t, 3.5), vh = H / c.z;
  assert.ok(c.z > 1.2);
  assert.ok(c.cy - vh / 2 <= 620 && c.cy + vh / 2 >= 700, "Save is in frame before the click");
  assert.equal(moves(t).length, 2, "no pan needed for it: in, then out");
});

test("the person's own camera values win over readability and the budget", () => {
  const asked = take([scene("a", 1, cam(200, 40, { zoom: 1.8, zoomSet: true })), scene("wide", 10)], 13);
  assert.ok(Math.abs(Math.max(...keysOf(asked).map((k) => k.z)) - 1.8) < 1e-6, "an asked zoom is used though the words are readable");
  const quick = take([scene("a", 1, cam(200, 14, { easeMs: 400 })), scene("wide", 9)], 12);
  const k = keysOf(quick);
  assert.ok(Math.abs(k[1].t - k[0].t - 0.4) < 1e-6, "an asked ease");
  const held = take([scene("a", 1, cam(200, 14, { holdMs: 2600 })), scene("wide", 14)], 16);
  assert.ok(at(held, 4).z > 1.2 && at(held, 8.5).z === 1, "an asked hold, then out");
  const still = take([scene("a", 1, cam(200, 14)), Object.assign(scene("still", 7), { cameraStatic: true }), scene("b", 8, cam(260, 14)), scene("wide", 14)], 16);
  assert.equal(at(still, 7.2).z, 1, "a scene the person made static is wide");
});

test("an older take, without text sizes, zooms its focus as it was recorded", () => {
  const t = take([scene("a", 1, { zoom: 1.25, box: { x: 200, y: 300, width: 300, height: 120 }, focus: "#a" }), scene("wide", 10)], 13);
  assert.ok(Math.abs(Math.max(...keysOf(t, null).map((k) => k.z)) - 1.25) < 1e-6);
});

test("every take ends wide, stays in the picture, and never goes out and in within 3 s", () => {
  const takes = [
    take([scene("a", 1, cam(0, 13, {}, 0)), landing("click", 5, { x: 1700, y: 1000, width: 200, height: 60 }, 13), scene("b", 9, cam(900, 13)), scene("end", 16, cam(1500, 13))], 19),
    take([scene("a", 0.5, cam(200, 13)), scene("x", 3), step("click", 3), scene("b", 4, cam(1500, 13)), scene("c", 9), scene("d", 11, cam(300, 13))], 14),
  ];
  for (const t of takes) {
    const k = keysOf(t);
    if (k.length) assert.equal(k.at(-1)!.z, 1);
    let wideSince = -1, wasIn = false;
    for (let s = 0; s <= t.duration; s += 1 / 30) {
      const c = cameraAt(k, s, W, H), vw = W / c.z, vh = H / c.z;
      assert.ok(c.cx - vw / 2 >= -0.01 && c.cx + vw / 2 <= W + 0.01 && c.cy - vh / 2 >= -0.01 && c.cy + vh / 2 <= H + 0.01);
      if (c.z > 1.0001) { if (wasIn && wideSince >= 0) assert.ok(s - wideSince >= 3, `in again ${(s - wideSince).toFixed(2)} s after going out`); wasIn = true; wideSince = -1; }
      else if (wasIn && wideSince < 0) wideSince = s;
    }
  }
});

test("camera scenes removed by head trim cannot lock the retained video zoomed", () => {
  const source = take([scene("trimmed-focus", 1, cam(200, 14)), scene("trimmed-wide", 2), scene("retained-wide", 6)], 10);
  source.trimBefore = 5;
  assert.deepEqual(cameraKeys(source, W, H, VIEW).keys, []);
});

test("while the demo works in a form, the shot goes on and follows it", () => {
  const form = { zoom: 1.2, box: { x: 498, y: 96, width: 434, height: 301 }, focus: "#f", textPx: 13 };
  const t = take([
    scene("lead", 0.7, form), landing("fill", 0.72, { x: 498, y: 119, width: 420, height: 40 }, 13),
    scene("status", 1.9), landing("select", 1.93, { x: 498, y: 194, width: 420, height: 37 }, 13),
    scene("note", 2.65), landing("type", 2.67, { x: 498, y: 265, width: 420, height: 70 }, 13), landing("click", 5.48, { x: 498, y: 357, width: 101, height: 40 }, 13),
    scene("read", 9.5), step("wait", 9.5, "wait 3500ms"),
  ], 14);
  const v = { scale: 1, readPx: 16 };
  const k = cameraKeys(structuredClone(t), 960, 464, v).keys;
  const zs: number[] = [];
  for (let s = 2.6; s <= 6.5; s += 1 / 15) zs.push(cameraAt(k, s, 960, 464).z);
  assert.ok(zs.every((z) => z > 1.15), "in through the typing and the Save click");
  assert.equal(k.filter((x, i) => i > 0 && k[i - 1].z === 1 && x.z > 1).length, 1, "one shot");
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

test("recording measures the size of the words a viewer reads", async () => {
  const { chromium } = await import("playwright");
  const { textSizeOf } = await import("../src/record.js");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(`<form id="f" style="font-size:14px"><label style="font-size:12px">Lead</label><input id="lead" value="Rosa Lindqvist" style="font-size:15px"><p>Most of the words in this form are set at fourteen pixels, like this sentence.</p><small style="font-size:9px">fine print</small></form><button id="b" style="font-size:11px">Save</button>`);
    assert.equal(await page.locator("#f").evaluate(textSizeOf), 14, "the size most of its words are in, not the fine print");
    assert.equal(await page.locator("#lead").evaluate(textSizeOf), 15, "a field: its own text");
    assert.equal(await page.locator("#b").evaluate(textSizeOf), 11);
  } finally {
    await browser.close();
  }
});

test("no placed step lands during a zoom move that does not keep it in frame", () => {
  // Fieldbook at post-vertical, as recorded (1620×2700, words 45 px, shown at two thirds).
  const b = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
  const fieldbook: Take = {
    ...take([
      scene("open", 0), landing("click", 0, b(570, 356, 837, 200), 39),
      scene("lead", 0.76, { zoom: 1.3, box: b(1494, 445, 233, 1025), focus: "#f", textPx: 45 }), landing("fill", 0.78, b(1494, 514, 233, 119), 45),
      scene("status", 1.8, { zoom: 1.3, box: b(1387, 514, 233, 119), focus: "#lead", textPx: 45 }), landing("select", 1.82, b(1387, 738, 233, 112), 45),
      scene("note", 2.58, { zoom: 1.3, box: b(1387, 738, 233, 112), focus: "#status", textPx: 45 }), landing("type", 2.59, b(1387, 1011, 233, 210), 45), landing("click", 5.44, b(1387, 1286, 233, 185), 45),
      scene("history", 6.3, { zoom: 1.3, box: b(1387, 1512, 233, 647), focus: "#ok", textPx: 45 }), landing("scroll", 6.31, undefined, undefined, 240),
      scene("read", 7.23), step("wait", 7.23, "wait 3500ms"),
      scene("settings", 10.73), landing("click", 10.73, b(-65, 639, 486, 107), 45),
      scene("done", 12.01, { zoom: 1.3, box: b(-65, 639, 486, 107), focus: "#nav-settings", textPx: 45 }), step("wait", 12.03, "wait 900ms"),
    ], 13.4),
    quality: { preset: "post-vertical", width: 1620, height: 2700, scale: 3, fps: 30 },
  };
  const others = [
    take([scene("a", 1, cam(80, 13, {}, 80)), landing("click", 7, { x: 1700, y: 950, width: 150, height: 40 }, 13), landing("type", 12, { x: 150, y: 120, width: 300, height: 40 }, 13), scene("wide", 18)], 21),
    take([scene("a", 1, cam(200, 14)), landing("click", 4, { x: 1500, y: 700, width: 120, height: 40 }, 14), landing("click", 8.5, { x: 300, y: 900, width: 120, height: 40 }, 30), scene("wide", 14)], 17),
  ];
  const cases: [Take, number, number, typeof VIEW][] = [[fieldbook, 1620, 2700, { scale: 2 / 3, readPx: readablePx(1080, 1920) }], ...others.map((t) => [t, W, H, VIEW] as [Take, number, number, typeof VIEW])];
  for (const [t, w, h, view] of cases) {
    const keys = cameraKeys(structuredClone(t), w, h, view).keys;
    const inside = (k: { z: number; cx: number; cy: number }, x: NonNullable<Entry["lands"]>) => {
      const vw = w / k.z, vh = h / k.z;
      return x.x >= k.cx - vw / 2 - 0.5 && x.y >= k.cy - vh / 2 - 0.5 && x.x + x.width <= k.cx + vw / 2 + 0.5 && x.y + x.height <= k.cy + vh / 2 + 0.5;
    };
    for (const e of t.timeline) {
      if (!e.lands) continue;
      for (let i = 1; i < keys.length; i++) {
        const a = keys[i - 1], z = keys[i];
        const moving = a.z !== z.z || a.cx !== z.cx || a.cy !== z.cy;
        if (!moving || e.start <= a.t + 1e-9 || e.start >= z.t - 1e-9) continue;
        assert.ok(inside(a, e.lands) && inside(z, e.lands), `${e.summary} at ${e.start} s lands mid-move (${a.t.toFixed(2)}–${z.t.toFixed(2)} s) outside the frame`);
      }
    }
  }
});
