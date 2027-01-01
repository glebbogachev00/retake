/* A recorded run in a Screening item (docs/approve.md, src/approve/run.ts): a flow a person clicks through, recorded
   by Retake itself with its own recorder, outlined where the change lands, and laid out after the item's stills. A
   run is checked before anything opens (at most 12 steps, only what a person does, only an address on this computer
   or a test space), and one that fails is never added as a broken video. RETAKE_MODEL=none; the real recording below
   is served by the test on its own port. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { getItem, listItems, readNewItem } from "../src/approve/store.js";
import { layOut, type Shooter } from "../src/approve/gate.js";
import { checkRun, endRest, endScript, wideRest, runCaption, runFailure, runManifest, startRest, RUN_SECONDS, RUN_STEPS, type Runner } from "../src/approve/run.js";
import { encodePng, decodePng } from "../src/watch/compare.js";
import { markSpace } from "../src/watch/spaces.js";
import { ffmpegBin, probe } from "../src/media-bin.js";
import type { Take } from "../src/record.js";

process.env.RETAKE_MODEL = "none";
// Its own: autostart 4477, approve 4476, approve-gate 4487, watch-app-address 4494.
const PORT = Number(process.env.APPROVE_RUN_TEST_PORT) || 4489;

const workspace = () => fs.mkdtempSync(path.join(os.tmpdir(), "retake-run-test-"));
const click = (selector: string) => ({ action: "click", selector });

function grey(w: number, h: number) {
  const data = new Uint8Array(w * h * 4).fill(235);
  return encodePng({ width: w, height: h, data });
}
const shoot: Shooter = async ({ out, width, height }) => { fs.writeFileSync(out, grey(width, height)); return { title: "Guests" }; };

/** A runner that records nothing: it writes a small file where the video goes, or fails as told. */
function fakeRunner(calls: string[] = [], fail?: string): Runner {
  return async (_root, run, dir) => {
    calls.push(`${run.url} ${run.steps.length}`);
    if (fail) throw new Error(fail);
    const video = path.join(dir, "run.mp4"), poster = path.join(dir, "run-poster.jpg");
    fs.writeFileSync(video, "not really a video");
    fs.writeFileSync(poster, "not really a picture");
    return { video, poster, title: "Guests · Larkspur", seconds: 6.2 };
  };
}

// ---------- checked before anything opens ----------

test("a run is checked before anything opens: its address, its steps (at most 12, only what a person does), its size and what it shows", () => {
  const root = workspace();
  const url = "http://127.0.0.1:4999/guests";
  const ok = checkRun(root, { url: "127.0.0.1:4999/guests", steps: [click("#add"), { action: "type", selector: "#name", text: "Ada" }], show: "#saved" });
  assert.equal(ok.url, url, "the address gets its scheme");
  assert.deepEqual([ok.width, ok.height, ok.show, ok.steps.length], [1440, 900, "#saved", 2], "a laptop by default");
  assert.deepEqual([checkRun(root, { url, steps: [click("#a")], width: 390 }).height], [844], "a phone is 844 tall");

  assert.throws(() => checkRun(root, { url: "", steps: [click("#a")] }), /A run needs `url`/);
  assert.throws(() => checkRun(root, { url: "https://example.com/x", steps: [click("#a")] }), /example\.com is not on this computer and not marked as a test space/);
  markSpace(root, "https://staging.example.com", true);
  assert.equal(checkRun(root, { url: "https://staging.example.com/x", steps: [click("#a")] }).url, "https://staging.example.com/x", "a test space may be run");
  assert.throws(() => checkRun(root, { url, steps: [] }), /A run needs its `steps`/);
  const many = Array.from({ length: RUN_STEPS + 1 }, (_, i) => click(`#b${i}`));
  assert.throws(() => checkRun(root, { url, steps: many }), new RegExp(`at most ${RUN_STEPS} steps, and this one has ${RUN_STEPS + 1}`));
  assert.doesNotThrow(() => checkRun(root, { url, steps: many.slice(0, RUN_STEPS) }), "12 is still a run");
  assert.throws(() => checkRun(root, { url, steps: [click("#a"), { action: "evaluate", script: "1" }] }), /Step 2 of the run runs a script in the page \(evaluate\)\. A run shows what a person does/);
  assert.throws(() => checkRun(root, { url, steps: [{ action: "stub", url: "/api" }] }), /Step 1 of the run changes what the app answers/);
  assert.throws(() => checkRun(root, { url, steps: [{ action: "tap", selector: "#a" }] }), /Step 1 of the run is not a step Retake knows/);
  assert.throws(() => checkRun(root, { url, steps: [{ action: "click", selector: "#a", colour: "red" }] }), /Step 1 of the run is not a step Retake knows/, "a key Retake does not know is a mistake");
  assert.throws(() => checkRun(root, { url, steps: [{ action: "navigate", url: "https://example.com/" }] }), /Step 1 of the run goes to https:\/\/example\.com\/: example\.com is not on this computer/);
  assert.equal((checkRun(root, { url, steps: [{ action: "navigate", url: "/done" }] }).steps[0] as { url: string }).url, "http://127.0.0.1:4999/done", "a path goes on from where the run starts");
  assert.throws(() => checkRun(root, { url, steps: [click("#a")], width: 100 }), /320 to 2560/);
  assert.throws(() => checkRun(root, { url, steps: [click("#a")], show: "  " }), /`show` is a selector for where the change lands/);
});

test("a run is recorded from a small manifest: its steps, then the outline and a 1.5 s hold, capped at 25 s; a phone at twice the pixels", () => {
  const root = workspace();
  const m = runManifest(checkRun(root, { url: "http://127.0.0.1:4999/", steps: [click("#add")], width: 390, show: "#saved" }));
  assert.deepEqual(m.steps.map((s) => s.action), ["hover", "click", "hover", "evaluate", "wait"], "the arrow comes in from its rest, and goes back to it before the outline");
  assert.equal((m.steps[1] as { timeout?: number }).timeout, 5000, "a missing target fails inside the cap");
  assert.match((m.steps[3] as { script: string }).script, /rm-focus rm-mark pass[^]*placeMark/, "Retake's own change outline");
  assert.equal((m.steps[4] as { ms: number }).ms, 1500);
  assert.equal(m.maxSeconds, RUN_SECONDS);
  assert.deepEqual([m.viewport, m.scale, m.captions, m.camera], [{ width: 780, height: 1688 }, 2, false, "static"]);
  assert.deepEqual(runManifest(checkRun(root, { url: "http://127.0.0.1:4999/", steps: [click("#add")] })).steps.map((s) => s.action), ["hover", "click", "hover", "wait"], "no outline without show, still the hold");
});

test("what went wrong with a run, in plain words: the step that failed, what it was to show, too long", () => {
  const root = workspace();
  const run = checkRun(root, { url: "http://127.0.0.1:4999/", steps: [click("#add"), click("#save")], show: "#saved" });
  const take = (timeline: Partial<Take["timeline"][number]>[], more: Partial<Take> = {}) => ({ timeline, ok: timeline.every((e) => e.ok), video: "/nowhere.webm", ...more }) as unknown as Take;
  const ok = (index: number) => ({ index, ok: true });
  assert.equal(runFailure(run, take([ok(0), ok(1), { index: 2, ok: false, error: "locator.click: Timeout 5000ms exceeded.\nCall log: …" }])), "Step 2 of the run (click #save) did not work: “#save” didn’t appear within 5 seconds.");
  assert.match(runFailure(run, take([ok(0), ok(1), ok(2), ok(3), { index: 4, ok: false, error: "locator.waitFor: Timeout 5000ms exceeded." }]))!, /^The run worked, but what it was to show \(#saved\) was not on the page at the end/);
  assert.match(runFailure(run, take([ok(0), ok(1)], { ok: false, partial: "stopped: the take passed 25s (the maxSeconds cap) at step 1 of 6" }))!, /^The run took longer than 25 seconds, so it was stopped after step 1 of 2\./);
  assert.equal(runFailure(run, take([ok(0), ok(1), ok(2), ok(3), ok(4), ok(5)])), "The run made no video.");
  assert.equal(runCaption(undefined, { video: "", poster: null, title: "Guests", seconds: 3 }, run), "Recorded run: Guests, on a laptop");
  assert.equal(runCaption("adding a guest", { video: "", poster: null, title: "", seconds: 3 }, run), "Recorded run: adding a guest");
});

test("the arrow starts a short way off the first thing pressed, and ends just beside the last, clear of what changed", () => {
  const chip = { x: 699, y: 170, width: 42, height: 36 }, list = { x: 248, y: 220, width: 943, height: 356 };
  assert.deepEqual(startRest(chip, 1440, 900).slice(0, 4), [{ x: 880, y: 188 }, { x: 560, y: 188 }, { x: 960, y: 188 }, { x: 880, y: 298 }], "a short way off it, its own line first, inside the window");
  assert.deepEqual(startRest(null, 1440, 900), [{ x: 864, y: 495 }]);
  assert.deepEqual(endRest(chip, list, 1440, 900)[0], { x: 720, y: 128 }, "above the chip: right of it or left of it would touch the list");
  assert.deepEqual(endRest(chip, null, 1440, 900)[0], { x: 720, y: 128 });
  const save = { x: 600, y: 150, width: 120, height: 40 };
  assert.deepEqual(endRest(save, { x: 0, y: 100, width: 1440, height: 40 }, 1440, 900)[0], { x: 660, y: 198 }, "above is too near the top and to its side is by the outline: below it");
  // More places than the four beside it, best first, for the page to pick the first on empty space; none on the
  // outline round what changed (its 6 px and room beyond) or on the thing pressed.
  const spots = endRest(chip, list, 1440, 900);
  assert.ok(spots.length >= 3, `places further off too: ${spots.length}`);
  const hit = (p: { x: number; y: number }, b: { x: number; y: number; width: number; height: number }, m: number) => p.x < b.x + b.width + m && p.x + 24 > b.x - m && p.y < b.y + b.height + m && p.y + 34 > b.y - m;
  assert.ok(spots.every((p) => !hit(p, list, 12) && !hit(p, chip, 0)), "never on the outline or the chip");
  assert.deepEqual(endRest({ x: 0, y: 0, width: 1440, height: 900 }, null, 1440, 900), [], "nowhere clear: it stays");
});

test("at the end the arrow rests on empty space: never on the words beside what it pressed, nor on the outline", { timeout: 60_000 }, async () => {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    // A button with a line of words right above it and right beside it: the nearest places are on text.
    await page.setContent(`<body style="margin:0;font:16px sans-serif"><p style="position:absolute;left:560px;top:250px;margin:0;width:320px">Words right above the button, a whole line of them</p>
      <button id="b" style="position:absolute;left:600px;top:300px;width:120px;height:40px">Save</button>
      <span style="position:absolute;left:730px;top:306px">and words beside it</span><div id="s" style="position:absolute;left:600px;top:420px;width:300px;height:60px;background:#e8f2ea"></div></body>`);
    const b = (await page.locator("#b").boundingBox())!, s = (await page.locator("#s").boundingBox())!;
    const spots = endRest(b, s, 1440, 900);
    const at = (await page.evaluate(endScript(spots))) as { x: number; y: number } | null;
    assert.ok(at, "somewhere clear");
    assert.notDeepEqual(at, spots[0], "the nearest place (above) is on the words, so not there");
    const onText = await page.evaluate(([x, y]) => { for (const dx of [0, 12, 24]) for (const dy of [0, 17, 34]) { const e = document.elementFromPoint(x + dx, y + dy); if (e && e.tagName !== "BODY" && e.tagName !== "HTML") return e.tagName; } return null; }, [at!.x, at!.y]);
    assert.equal(onText, null, `the arrow's body is on nothing (${JSON.stringify(at)})`);
  } finally { await browser.close(); }
});

// ---------- laid out, or refused ----------

test("a run is laid out after the item's stills, as a video with its first frame and a caption saying it is the run", async () => {
  const root = workspace();
  const calls: string[] = [];
  const { item, notes } = await layOut(root, {
    title: "Guests: add one", short: "Add guest", what: "A guest can be added from the list.",
    media: [{ run: { url: "127.0.0.1:4999/guests", steps: [click("#add"), { action: "type", selector: "#name", text: "Ada" }, click("#save")], show: "#saved" } }, { url: "127.0.0.1:4999/guests", width: 1440 }, { url: "127.0.0.1:4999/guests", width: 390 }],
  }, { shoot, run: fakeRunner(calls) });
  assert.deepEqual(calls, ["http://127.0.0.1:4999/guests 3"]);
  assert.deepEqual(item.media.map((m) => m.caption), ["Guests, on a laptop", "Guests, on a phone", "Recorded run: Guests · Larkspur, on a laptop"], "the run comes after the stills");
  const run = item.media[2];
  assert.equal(run.file, "run.mp4");
  assert.ok(run.poster && fs.existsSync(path.join(root, "approve", item.id, run.poster)), "its first frame is in the item");
  assert.equal(run.url, undefined, "a run is not a still of an address");
  assert.ok(notes.some((n) => n === "Recorded the run of http://127.0.0.1:4999/guests: 3 steps, 6.2 s, ending on #saved outlined. It plays after the stills."), notes.join("\n"));
});

test("a run that fails is not added: the item is refused with what failed, and nothing is left behind", async () => {
  const root = workspace();
  const media = [{ url: "127.0.0.1:4999/guests" }, { run: { url: "127.0.0.1:4999/guests", steps: [click("#add")] } }];
  await assert.rejects(layOut(root, { title: "Guests: add one", what: "x", media }, { shoot, run: fakeRunner([], "Step 1 of the run (click #add) did not work: nothing matching #add was on the page within 5 seconds.") }), /^Error: Step 1 of the run \(click #add\) did not work/);
  assert.equal(listItems(root).length, 0);
  const approve = path.join(root, "approve");
  assert.deepEqual(fs.existsSync(approve) ? fs.readdirSync(approve) : [], [], "no item folder, nothing half-made");
  // refused before anything opens: nothing recorded, no still taken
  const calls: string[] = [];
  let shot = 0;
  const counting: Shooter = async (o) => { shot++; return shoot(o); };
  await assert.rejects(layOut(root, { title: "Guests", what: "x", media: [{ run: { url: "127.0.0.1:4999/", steps: [click("#a")] } }, { run: { url: "127.0.0.1:4999/", steps: [click("#b")] } }] }, { shoot: counting, run: fakeRunner(calls) }), /One run per item/);
  await assert.rejects(layOut(root, { title: "Guests", what: "x", media: [{ url: "127.0.0.1:4999/", run: { url: "127.0.0.1:4999/", steps: [click("#a")] } }] }, { shoot: counting, run: fakeRunner(calls) }), /one of a url, a path or a run, not two/);
  await assert.rejects(layOut(root, { title: "Guests", what: "x", media: [{ url: "127.0.0.1:4999/" }, { run: { url: "127.0.0.1:4999/", steps: Array.from({ length: 13 }, () => click("#a")) } }] }, { shoot: counting, run: fakeRunner(calls) }), /at most 12 steps/);
  assert.deepEqual([calls.length, shot], [0, 0]);
});

test("an item written as a file carries its run", () => {
  const dir = workspace();
  const f = path.join(dir, "item.json");
  fs.writeFileSync(f, JSON.stringify({ title: "Guests", what: "x", media: [{ run: { url: "127.0.0.1:4999/", steps: [click("#a")], show: "#b" }, caption: "adding a guest" }] }));
  assert.deepEqual(readNewItem(f).media, [{ run: { url: "127.0.0.1:4999/", steps: [click("#a")], show: "#b" }, caption: "adding a guest" }]);
});

// ---------- for real ----------

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Guests · Larkspur</title>
<style>body{margin:0;font:16px -apple-system,sans-serif;background:#fafaf7;color:#1d1c1a}main{max-width:520px;margin:80px auto;padding:0 24px}
input{font:inherit;padding:10px 12px;border:1px solid #c9c6bd;border-radius:8px;width:260px}button{font:inherit;padding:10px 18px;border:0;border-radius:8px;background:#1d1c1a;color:#fff;margin-left:8px}
#saved{margin-top:28px;padding:14px 16px;border-radius:10px;background:#e8f2ea}</style></head>
<body><main><h1>Guests</h1><p>Add who is coming.</p><form id="f"><input id="name" placeholder="Name"><button id="save" type="submit">Add guest</button></form><div id="list"></div></main>
<script>document.getElementById('f').onsubmit=(e)=>{e.preventDefault();const d=document.createElement('p');d.id='saved';d.textContent='Added: '+document.getElementById('name').value;document.getElementById('list').append(d);};</script></body></html>`;

test("a real run: Retake records a tiny page on this computer, outlines what changed, and lays the MP4 out after the still", { timeout: 180_000 }, async () => {
  const root = workspace();
  const server = http.createServer((_req, res) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(PAGE); });
  await new Promise<void>((ok) => server.listen(PORT, "127.0.0.1", ok));
  try {
    const url = `http://127.0.0.1:${PORT}/`;
    const { item } = await layOut(root, {
      title: "Guests: add one", what: "A guest can be added from the list.",
      media: [{ url, width: 1440 }, { run: { url, steps: [click("#name"), { action: "type", selector: "#name", text: "Ada" }, click("#save"), { action: "waitFor", selector: "#saved" }], show: "#saved" } }],
    });
    assert.deepEqual(item.media.map((m) => m.caption), ["Guests · Larkspur, on a laptop", "Recorded run: Guests · Larkspur, on a laptop"]);
    assert.equal(getItem(root, item.id)!.looksOff, undefined);
    const video = path.join(root, "approve", item.id, item.media[1].file);
    const p = probe(video);
    assert.deepEqual([p.width, p.height], [1440, 900]);
    assert.ok(p.duration > 2 && p.duration <= RUN_SECONDS, `a short run: ${p.duration} s`);
    assert.ok(item.media[1].poster && fs.existsSync(path.join(root, "approve", item.id, item.media[1].poster)), "its first frame");
    // the last frame holds the green outline round what changed
    const last = path.join(root, "last.png");
    spawnSync(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-y", "-sseof", "-0.3", "-i", video, "-frames:v", "1", last]);
    const img = decodePng(fs.readFileSync(last));
    let green = 0;
    for (let i = 0; i < img.width * img.height; i++) { const [r, g, b] = [img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]]; if (Math.abs(r - 0x23) < 30 && Math.abs(g - 0x93) < 30 && Math.abs(b - 0x4b) < 30) green++; }
    assert.ok(green > 400, `the outline is in the last frame (${green} green pixels)`);

    // the app not up: refused in plain words, and not added
    await assert.rejects(layOut(root, { title: "Guests: remove one", what: "x", media: [{ run: { url: "http://127.0.0.1:9/", steps: [click("#a")] } }] }), /Nothing answers at http:\/\/127\.0\.0\.1:9\/\. Is the app running\? The run was not recorded\./);
    // a step that is not on the page: refused with the step, and not added
    await assert.rejects(layOut(root, { title: "Guests: remove one", what: "x", media: [{ run: { url, steps: [click("#remove")] } }] }), /Step 1 of the run \(click #remove\) did not work: “#remove” didn’t appear within 5 seconds\./);
    assert.equal(listItems(root).length, 1);
  } finally { server.close(); }
});

test("when the last thing pressed went with the press (a dialog's Cancel), the arrow rests on the nearest empty space, not on the words in its place", { timeout: 60_000 }, async () => {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.setContent(`<body style="margin:0;font:16px sans-serif"><div style="position:absolute;left:520px;top:300px;width:400px;height:300px;background:#fff">
      <p style="margin:20px">Saved in a file on this computer that only you can read, for every demo of this site. Never sent to the agent or anywhere else.</p></div></body>`);
    const near = { x: 864, y: 495 };
    const at = (await page.evaluate(endScript(wideRest(near, null, 1440, 900)))) as { x: number; y: number } | null;
    assert.ok(at, "somewhere clear");
    const onText = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x + 4, y + 10); return e?.tagName === "P"; }, [at!.x, at!.y]);
    assert.equal(onText, false, JSON.stringify(at));
    assert.ok(Math.hypot(at!.x - near.x, at!.y - near.y) < 420, "and near where it was");
  } finally { await browser.close(); }
});
