/**
 * The window, actually loaded, actually clicked.
 *
 * `chat.html` is one long script block. In a single day it broke four separate
 * ways and every one reached a running window:
 *
 *   · `const st` redeclared in the same scope — a syntax error, blank page
 *   · `RUNNING` declared inside a block the library code could not see
 *   · `liveFromDisk` in a different scope from the ticker that reads it
 *   · `display = ''` to show an element the stylesheet sets to `display:none`
 *
 * Every one was found by a person opening the page and looking. None would
 * have been caught by a unit test, and all four would have been caught by
 * this: boot the real server, load the real page, click the things a person
 * clicks, and fail on any console error.
 */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, type Browser } from "playwright";

const PORT = Number(process.env.UI_SMOKE_PORT) || 4403;
let ui: ChildProcess, browser: Browser, token = "", OUT = "", ROOT = "";

/**
 * A finished recording, planted.
 *
 * This ran against whatever happened to be in the developer's own `outputs/`,
 * so on a machine with real takes it exercised the whole panel and on a fresh
 * checkout it clicked a demo that had never been recorded and asserted against
 * an empty string. It passed here and failed the first time CI could run it.
 */
function plant(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "smoke-root-"));
  const out = path.join(root, "outputs");
  const demos = path.join(root, "demos");
  const dir = path.join(out, "example");
  fs.mkdirSync(demos, { recursive: true });
  fs.mkdirSync(path.join(dir, "stills"), { recursive: true });
  fs.writeFileSync(path.join(demos, "example.yaml"), [
    "name: example",
    "title: Planted demo",
    "url: https://example.com",
    "steps:",
    "  - action: scene",
    "    label: a",
    "",
  ].join("\n"));
  execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "color=c=#edefe8:s=320x180:d=1", "-pix_fmt", "yuv420p", path.join(dir, "demo.mp4")], { stdio: "ignore" });
  execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "color=c=#edefe8:s=320x180:d=1", "-frames:v", "1", path.join(dir, "stills", "01-a-end.png")], { stdio: "ignore" });
  const video = path.join(dir, "demo.mp4");
  const finishedAt = new Date(1000).toISOString();
  fs.writeFileSync(path.join(dir, "take.json"), JSON.stringify({
    timeline: [{ index: 1, action: "scene", label: "a", summary: "scene a", ok: true, start: 0, end: 1 }],
    duration: 1, trimBefore: 0, startedAt: new Date(0).toISOString(), finishedAt,
    ok: true, video, captureHash: "planted", screenshots: ["stills/01-a-end.png"],
    quality: { preset: "post-landscape", width: 1920, height: 1080, scale: 2, fps: 30 },
  }));
  fs.writeFileSync(path.join(dir, "preview.json"), JSON.stringify({
    version: 2, takeFinishedAt: finishedAt, captureHash: "planted", rawVideo: video,
    previewPreset: "preview-fast", captureCount: 1, renderCount: 1, correctionsUsed: 0,
    renders: [{ kind: "initial", preset: "preview-fast", seconds: 1, finishedAt }],
    captureSec: 1, renderSec: 1, totalSec: 2, targetSec: 180, withinTarget: true,
    overTargetSec: 0, updatedAt: finishedAt,
  }));
  // So the review area has something to say. Its labels are the ones the
  // contrast test measures.
  fs.writeFileSync(path.join(dir, "checks.json"), JSON.stringify({
    verify: { at: new Date(2000).toISOString(), takeFinishedAt: new Date(1000).toISOString(), ok: true, count: 1, summary: "1 answered yes" },
    sweep: { at: new Date(2000).toISOString(), takeFinishedAt: new Date(1000).toISOString(), ok: null, count: 0, summary: "nothing on 1 frame" },
  }));
  return root;
}

test.before(async () => {
  ROOT = plant();
  OUT = path.join(ROOT, "outputs");
  ui = spawn(process.execPath, [path.resolve("dist/cli.js"), "ui", "--port", String(PORT)], {
    cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, RETAKE_OPEN: "0", RETAKE_ROOT: ROOT, RETAKE_OUT: OUT },
  });
  // Wait for it to answer rather than sleeping a guessed number of seconds.
  const until = Date.now() + 30_000;
  for (;;) {
    try { if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) break; } catch { /* not yet */ }
    if (Date.now() > until) throw new Error("the window never came up");
    await new Promise((r) => setTimeout(r, 300));
  }
  const { readFileSync } = await import("node:fs");
  token = readFileSync(path.join(ROOT, ".drafts", "ui-token"), "utf8").trim();
  browser = await chromium.launch();
});

test.after(async () => { await browser?.close(); ui?.kill(); if (ROOT) fs.rmSync(ROOT, { recursive: true, force: true }); });

test("init leaves a new workspace empty so onboarding can start", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-init-"));
  try {
    execFileSync(process.execPath, [path.resolve("dist/cli.js"), "init"], { cwd: root, stdio: "pipe" });
    assert.ok(fs.existsSync(path.join(root, "demos")));
    assert.deepEqual(fs.readdirSync(path.join(root, "demos")), [], "a starter demo would hide first-run onboarding");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("Show and Watch the run play with one player: Retake's own (brand.js), never one of their own or the browser's", () => {
  const ui = (f: string) => fs.readFileSync(path.resolve("src/ui", f), "utf8");
  assert.match(ui("brand.js"), /window\.retakePlayer = function retakePlayer\(/);
  for (const page of ["chat.html", "watch.html"]) {
    assert.match(ui(page), /retakePlayer\(\$\('(vplayer|player)'\)/, `${page} plays with Retake's player`);
    assert.doesNotMatch(ui(page), /function runPlayer\(/, `${page} keeps no player of its own`);
  }
  assert.doesNotMatch(ui("chat.html"), /<video id="vid"[^>]*\bcontrols\b/, "Show's take has no browser controls");
});

test("the create flow uses the receipt-producing preview command", () => {
  const source = fs.readFileSync(path.resolve("src/ui/server.ts"), "utf8");
  assert.match(source, /"run", file, "--preview", "--out", outRoot\(\)/);
  assert.doesNotMatch(source, /"run", file, "--preset", "preview-fast"/);
});

/** Load the page and hand back everything the browser complained about. */
async function visit(width: number, run: (p: import("playwright").Page) => Promise<void>) {
  const p = await browser.newPage({ viewport: { width, height: 900 } });
  const errs: string[] = [];
  p.on("pageerror", (e) => errs.push("pageerror: " + String(e)));
  p.on("console", (m) => { if (m.type() === "error") errs.push("console: " + m.text()); });
  const failed: string[] = [];
  p.on("response", (r) => { if (r.url().includes(`:${PORT}/`) && r.status() >= 400) failed.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  await p.goto(`http://127.0.0.1:${PORT}/demos`, { waitUntil: "domcontentloaded" });
  await p.locator("#demos").waitFor({ state: "visible" });
  await p.waitForTimeout(1500);
  await run(p);
  await p.close();
  return { errs, failed };
}

test("the window loads and opens a demo without a single console error", async () => {
  const { errs, failed } = await visit(1440, async (p) => {
    for (const d of await p.locator("#demos details").all()) await d.evaluate((e) => ((e as HTMLDetailsElement).open = true));
    await p.waitForTimeout(400);
    const rows = p.locator("#demos .nm");
    assert.ok(await rows.count(), "the planted recording must be listed");
    {
      await rows.first().click({ force: true });
      await p.waitForTimeout(2000);
      // The parts most often broken by a scope mistake.
      assert.ok(await p.locator("#vidState").innerText(), "a take must state its own condition");
      assert.ok(await p.locator("#review").isVisible(), "the optional review area must render");
    }
  });
  assert.deepEqual(errs, []);
  assert.deepEqual(failed, []);
});

/** Every request the page makes to the API that changes something, as "METHOD path?query". */
function changes(p: import("playwright").Page): string[] {
  const seen: string[] = [];
  p.on("request", (r) => { const u = new URL(r.url()); if (u.pathname.startsWith("/api/") && r.method() !== "GET") seen.push(`${r.method()} ${u.pathname}${u.search}`); });
  return seen;
}

test("the playback speed only changes how fast it plays here; the download is re-made only when asked", async () => {
  const { errs } = await visit(1440, async (p) => {
    const seen = changes(p);
    // Nothing is rendered for real here: the window's answer is enough to know what was asked.
    const asked: { path: string; body: unknown }[] = [];
    await p.route(/\/api\/(run\/example|demos\/example\/settings)/, (r) => { asked.push({ path: new URL(r.request().url()).pathname + new URL(r.request().url()).search, body: r.request().postDataJSON() }); return r.fulfill({ status: 200, contentType: "application/json", body: "{}" }); });
    await p.locator("#vidState").waitFor({ state: "visible" });
    assert.ok(await p.locator("#speedOffer").isHidden(), "at its own speed, nothing to offer");
    await p.locator("#vidSpeed").selectOption("1.3");
    await p.waitForTimeout(1500);
    // The bug: this used to PATCH the demo's tempo and start a render at once, unasked.
    assert.deepEqual(seen, [], "changing the playback speed must not change or render anything");
    assert.equal(await p.locator("#vid").evaluate((v) => (v as HTMLVideoElement).playbackRate), 1.3);
    assert.ok(await p.locator("#speedOffer").isVisible(), "it says the download is at another speed");
    assert.match(await p.locator("#speedSay").innerText(), /Playing at 1\.3× here\. The download is at 1×\./);
    assert.equal(await p.locator("#speedMake").innerText(), "Make the download at 1.3×");
    // Back to the download's own speed: the offer goes, and still nothing was asked.
    await p.locator("#vidSpeed").selectOption("1");
    assert.ok(await p.locator("#speedOffer").isHidden());
    assert.deepEqual(seen, []);
    // Only the button makes the download at the new speed: the demo's tempo, then a render from the same take.
    await p.locator("#vidSpeed").selectOption("1.5");
    await p.locator("#speedMake").click();
    await p.waitForFunction(() => document.getElementById("speedMake")!.textContent!.startsWith("Making"));
    await p.waitForTimeout(800);
    assert.deepEqual(asked, [{ path: "/api/demos/example/settings", body: { tempo: 1.5 } }, { path: "/api/run/example?mode=render", body: null }]);
  });
  assert.deepEqual(errs, []);
});

test("a demo's screen: the recording first, Edit and Download beside it, the optional checks folded under it", async () => {
  const { errs } = await visit(1440, async (p) => {
    await p.locator("#vidState").waitFor({ state: "visible" });
    const video = (await p.locator("#vid").boundingBox())!, review = (await p.locator("#review").boundingBox())!;
    // The room it may take: as wide as the space beside the library (the planted take is small, so it shows at its own size).
    assert.equal(await p.locator(".col-main").evaluate((e) => getComputedStyle(e).maxWidth), "1000px");
    assert.equal(await p.locator(".col-main > :not([style*='none']):not(.live)").first().getAttribute("id"), "pin", "the recording is the first thing");
    assert.ok(review.y > video.y + video.height, "the checks come after the recording");
    for (const id of ["#vidEdit", "#vidDl"]) assert.ok(await p.locator(id).isVisible(), `${id} is on the demo's screen`);
    // The take plays in Retake's own player, the one Watch the run plays in: never the browser's controls, one line
    // under the video (play, the timeline, the clock, the speed, full screen), and Edit and Download under that.
    assert.equal(await p.locator("#vid").evaluate((v) => (v as HTMLVideoElement).controls), false, "no browser controls");
    for (const sel of ["#vstage .pl-big", ".pl-ctrl .pl-pp", ".pl-ctrl .pl-track", ".pl-ctrl .pl-clock", ".pl-ctrl #vidSpeed", ".pl-ctrl .pl-fs"]) assert.equal(await p.locator(sel).count(), 1, sel);
    const line = (await p.locator(".pl-ctrl").boundingBox())!, win = (await p.locator(".vwin").boundingBox())!, acts = (await p.locator("#vidEdit").boundingBox())!;
    assert.ok(line.y >= win.y + win.height && line.y < win.y + win.height + 24, `the line sits right under the video (${line.y} after ${win.y + win.height})`);
    assert.ok(Math.abs(line.x - win.x) < 1 && Math.abs(line.width - win.width) < 1, "as wide as the video's window");
    assert.ok(acts.y > line.y + line.height, "Edit and Download stay under it");
    assert.match(await p.locator(".pl-clock").innerText(), /^0:00 \/ 0:01$/);
    // Folded: one line with each check's mark; what they found only when opened. Never the poster tray up front.
    assert.equal(await p.locator("#review").evaluate((d) => (d as HTMLDetailsElement).open), false);
    assert.ok(await p.locator("#checked").isHidden());
    // In plain words, never the tools' names: what ran, with its mark, and what did not.
    const marks = await p.locator("#checkMarks").innerText();
    assert.match(marks, /looks right ✓/);
    assert.match(marks, /every frame looked at/);
    assert.match(marks, /not run yet: steps add up/);
    assert.doesNotMatch(marks, /\b(verify|sweep|sense|fixed)\b/);
    assert.ok(await p.locator("#stills").isHidden(), "the frames are behind Edit");
    await p.locator("#review summary").click();
    assert.match(await p.locator("#checked").innerText(), /1 answered yes/);
    assert.match(await p.locator("#review .rhint").innerText(), /complete without them/);
    // Edit: the ends and the poster; a new video only on its one button, from the same take.
    const asked: { path: string; body: unknown }[] = [];
    await p.route(/\/api\/(run\/example|demos\/example\/(trim|scene))/, (r) => { const u = new URL(r.request().url()); asked.push({ path: u.pathname + u.search, body: r.request().postDataJSON() }); return r.fulfill({ status: 200, contentType: "application/json", body: "{}" }); });
    await p.locator("#vidEdit").click();
    assert.ok(await p.locator("#edit").isVisible());
    assert.equal(await p.locator("#vidEdit").getAttribute("aria-expanded"), "true");
    assert.ok(await p.locator("#stills img").first().isVisible(), "the poster's frames are in Edit");
    assert.match(await p.locator("#posterSay").innerText(), /Click a frame to make it the poster/, "said because there are frames");
    assert.ok(await p.locator("#editMake").isDisabled(), "nothing changed, nothing to make");
    await p.locator("#trimHead").fill("0.5");
    assert.ok(await p.locator("#editMake").isEnabled());
    await p.locator("#editMake").click();
    await p.waitForTimeout(800);
    assert.deepEqual(asked, [{ path: "/api/demos/example/trim", body: { head: 0.5, tail: 0 } }, { path: "/api/run/example?mode=render", body: null }]);
  });
  assert.deepEqual(errs, []);
});

test("New demo opens the first-recording wizard beside the library, on the app being looked at, with a way back", async () => {
  const { errs } = await visit(1440, async (p) => {
    await p.locator("#vidState").waitFor({ state: "visible" });
    assert.ok(await p.locator("#newDemo").isVisible(), "a demo can always be made from the library");
    await p.locator("#newDemo").click();
    assert.ok(await p.locator("#onboarding").isVisible());
    assert.ok(await p.locator("#newDemo").isDisabled(), "while the wizard is open, New demo is the thing already chosen");
    assert.ok(await p.locator("#lib").isVisible(), "the library stays beside it");
    assert.ok(await p.locator("#pin").isHidden(), "one thing at a time: the wizard, not the recording under it");
    assert.equal(await p.locator("#onboard-url").inputValue(), "https://example.com", "the address of the demo being looked at, already filled in");
    assert.ok(await p.locator('.ob-step[data-step="1"]').isVisible());
    await p.locator("#onboard-cancel").click();
    await p.locator("#vidState").waitFor({ state: "visible" });
    assert.ok(await p.locator("#onboarding").isHidden());
    // And again, after the first card was used: a fresh wizard each time, its controls wired.
    await p.route("**/api/brand", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
    await p.locator("#newDemo").click();
    await p.locator("#onboard-url").fill("https://example.org");
    await p.locator("#onboard-next").click();
    assert.ok(await p.locator('.ob-step[data-step="2"]').isVisible(), "Continue works on the fresh card");
    // A demo in the library is a way out too.
    await p.locator("#demos .nm").first().click({ force: true });
    await p.locator("#vidState").waitFor({ state: "visible" });
    assert.ok(await p.locator("#onboarding").isHidden());
  });
  assert.deepEqual(errs, []);
});

test("Show: while a demo records, the ring leaves New demo; the agent's line follows the address typed; on a phone Back and Continue cover no words", async () => {
  // A recording going on, as the window hears it.
  const { errs } = await visit(1440, async (p) => {
    await p.locator("#vidState").waitFor({ state: "visible" });
    assert.equal(await p.locator("#newDemo").evaluate((e) => e.classList.contains("calm")), false, "nothing records: New demo is the one move");
    await p.route("**/api/running", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ running: [{ demo: "example", phase: "recording", step: 2, of: 5, label: "Open the page" }] }) }));
    await p.waitForFunction(() => document.getElementById("newDemo")!.classList.contains("calm"), null, { timeout: 6000 });
    assert.equal(await p.locator("#newDemo").evaluate((e) => getComputedStyle(e).boxShadow), "none", "no amber ring while something records");
    assert.equal(await p.textContent("#vidState"), "Last take", "the take under it is the one before: never \"Recording complete\" beside a recording going on");
    await p.unroute("**/api/running");
    await p.route("**/api/running", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ running: [] }) }));
    await p.waitForFunction(() => !document.getElementById("newDemo")!.classList.contains("calm"), null, { timeout: 6000 });
    assert.equal(await p.textContent("#vidState"), "Recording complete", "its own words again once nothing records");
    // New demo: the agent's way in, quietly under the card, with the address once it is typed.
    await p.locator("#newDemo").click();
    assert.equal(await p.locator("#newDemo").evaluate((e) => getComputedStyle(e).boxShadow), "none", "the wizard open: its Continue is the one move, not New demo");
    await p.locator("#onboard-url").fill("https://larkspur.test/");
    assert.equal(await p.textContent("#ob-agentway .rt-ask-words"), "Record a short demo of larkspur.test with Retake.");
    assert.equal(await p.textContent("#ob-agentway .rt-ask-lead"), "Or ask your coding agent:");
  });
  assert.deepEqual(errs, []);
  const phone = await browser.newPage({ viewport: { width: 390, height: 700 } });
  await phone.goto(`http://127.0.0.1:${PORT}/demos`, { waitUntil: "domcontentloaded" });
  await phone.locator("#newDemo").click();
  await phone.locator("#onboarding").waitFor({ state: "visible" });
  assert.equal(await phone.locator(".ob-actions").evaluate((e) => getComputedStyle(e).position), "static", "Back and Continue come after the step's words, never held over them");
  await phone.close();
});

test("signing in by hand waits on the one more download: how far it is, and Cancel, which brings the form back saying it comes next time", async () => {
  const { errs } = await visit(1440, async (p) => {
    let percent = 12, stopped = false;
    let release: () => void = () => {};
    await p.route("**/api/browser", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ready: false, note: "One more download, once: the browser that opens for you, about 190 MB. It takes a minute or so, then the window opens by itself.", progress: { percent, placing: false } }) }));
    await p.route("**/api/browser/stop", (r) => { stopped = true; release(); return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ stopped: true, said: "Stopped. The download starts again the next time a window opens for you." }) }); });
    // The window's answer to "by hand" waits while it downloads, and is refused once stopped.
    await p.route("**/api/logins/lsmoke/by-hand", async (r) => { await new Promise<void>((ok) => { release = ok; }); return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Stopped. The download starts again the next time a window opens for you." }) }); });
    await p.evaluate(`askLogin({ id: "lsmoke", site: "larkspur.test", url: "https://larkspur.test/", why: "", asker: "window" })`);
    await p.locator("[data-hand]").click();
    await p.locator("#loginFetch .rt-fetch").waitFor({ state: "visible" });
    assert.equal(await p.textContent("#loginFetch .rt-fetch-n"), "12%");
    percent = 55;
    await p.waitForFunction(() => document.querySelector("#loginFetch .rt-fetch-n")?.textContent === "55%", null, { timeout: 5000 });
    assert.ok(await p.locator("#loginForm").isHidden(), "the form waits while it downloads");
    await p.locator("#loginFetch .rt-fetch-stop").click();
    await p.locator("#loginForm").waitFor({ state: "visible" });
    assert.ok(stopped);
    assert.equal(await p.textContent("[data-why]"), "Stopped. The download starts again the next time a window opens for you.");
    assert.equal(await p.textContent("#loginTitle"), "Sign in to larkspur.test", "never \"Could not open a browser\"");
    assert.ok(await p.locator("#loginFetch").isHidden());
    await p.locator("[data-no]").click();
  });
  assert.deepEqual(errs.filter((e) => !/500 \(Internal Server Error\)/.test(e)), []);
});

test("the sign-in form's words fit a test and a demo; after Save, the window shows what waits on it: a demo's line here, a test's on Watch's page", async () => {
  const { errs } = await visit(1440, async (p) => {
    await p.route("**/api/logins/lshow/save", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) }));
    await p.evaluate(`askLogin({ id: "lshow", site: "larkspur.test", url: "https://larkspur.test/", why: "The demo “Book a room” starts behind the sign-in. Use a test account.", asker: "agent", area: "demos" })`);
    // The form puts the cursor in its first field a moment after it opens: typed before that, the password lands there.
    await p.waitForFunction(() => document.activeElement?.id === "loginUser");
    const words = await p.locator("#loginForm").innerText();
    assert.match(words, /for every test and demo of this site\. Never sent to the agent or anywhere else\. Use a test account\./);
    assert.doesNotMatch(words, /demo account|the result is a video/, "nothing that assumes Show");
    await p.fill("#loginUser", "tester@larkspur.test");
    await p.fill("#loginPass", "pw");
    await p.locator("#loginForm button[type=submit]").click();
    await p.locator("#live").waitFor({ state: "visible" });
    assert.deepEqual([await p.textContent("#liveWho"), await p.textContent("#liveWhat")], ["Saved.", "Your agent starts the recording now…"], "never a blank page while the agent starts");
    // A test's sign-in answered here: its progress is on Watch's page, so the window goes there.
    await p.route("**/api/logins/lwatch/save", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) }));
    await p.evaluate(`askLogin({ id: "lwatch", site: "fernleaf.test", url: "https://fernleaf.test/", why: "The test “Pay” signs in first. Use a test account.", asker: "agent", area: "watch" })`);
    await p.waitForFunction(() => document.activeElement?.id === "loginUser");
    await p.fill("#loginUser", "tester@fernleaf.test");
    await p.fill("#loginPass", "pw");
    await Promise.all([p.waitForURL(/\/watch(\?|$)/), p.locator("#loginForm button[type=submit]").click()]);
  });
  assert.deepEqual(errs, []);
});

test("take API exposes fast-path state and render-only artifacts advance its stamp", async () => {
  const headers = { "x-retake-token": token };
  const before = await fetch(`http://127.0.0.1:${PORT}/api/take/example`, { headers }).then((r) => r.json()) as { preview: { captureCount: number; renderCount: number }; stamp: number };
  assert.equal(before.preview.captureCount, 1);
  assert.equal(before.preview.renderCount, 1);
  await new Promise((resolve) => setTimeout(resolve, 20));
  fs.writeFileSync(path.join(OUT, "example", "facts.json"), JSON.stringify({ timings: { render: 1 } }));
  const after = await fetch(`http://127.0.0.1:${PORT}/api/take/example`, { headers }).then((r) => r.json()) as { stamp: number };
  assert.ok(after.stamp > before.stamp, "a render-only artifact must wake UI polling without touching take.json");
});

test("the guide is available in the window and copies a complete agent prompt", async () => {
  const { errs } = await visit(1440, async (p) => {
    await p.locator("#guideBtn").click();
    const guide = p.locator("[data-retake-guide]");
    await guide.waitFor({ state: "visible" });
    const text = await guide.innerText();
    assert.match(text, /Choose a recording type/i);
    assert.match(text, /Voice and pace/i);
    assert.match(text, /Music/i);
    assert.match(text, /Format/i);
    assert.match(text, /Audience and depth/i);
    assert.match(text, /assume no prior knowledge/i);
    assert.match(text, /split dense topics into short parts/i);
    assert.match(text, /Privacy and safety/i);
    assert.match(text, /One browser capture/i);
    assert.match(text, /Complete copy-paste template/i);
    const fullPrompt = await p.locator("#guideFullPrompt").innerText();
    assert.match(fullPrompt, /Safety stops:/i);
    assert.match(fullPrompt, /one viewer problem to solve/i);
    assert.match(fullPrompt, /Knowledge level:/i);
    assert.match(fullPrompt, /define each control or term when it first appears/i);
    assert.match(fullPrompt, /cursor moves toward its control/i);
    assert.match(fullPrompt, /show the result before the line ends/i);
    assert.match(fullPrompt, /Review the exact final MP4/i);
    await p.locator("#guideCopy").click();
    assert.match(await p.locator("#guideCopy").innerText(), /Copied/i);
    await p.keyboard.press("Escape");
    assert.equal(await p.locator("[data-retake-guide]").count(), 0, "Escape must close the guide");
  });
  assert.deepEqual(errs, []);
});

test("what's new opens, expands, and closes", async () => {
  const { errs } = await visit(1440, async (p) => {
    await p.locator("#newsBtn").click();
    await p.waitForTimeout(500);
    assert.equal(await p.locator(".rel").count(), 1, "it opens on the newest release only");
    const all = p.locator("#newsAll");
    if (await all.count()) { await all.click(); await p.waitForTimeout(300); assert.ok((await p.locator(".rel").count()) > 1); }
    await p.locator("#newsClose").click();
    await p.waitForTimeout(200);
    assert.equal(await p.locator(".veil").count(), 0, "closing must remove it");
    // And with the key. The Escape handler called a `shut()` that does not
    // exist in that scope — copied from a dialog that had one — so the key
    // threw and left the modal sitting there. The button was tested; the key
    // was not.
    await p.locator("#newsBtn").click();
    await p.waitForTimeout(400);
    assert.equal(await p.locator(".veil").count(), 1);
    await p.keyboard.press("Escape");
    await p.waitForTimeout(200);
    assert.equal(await p.locator(".veil").count(), 0, "Escape must close it too");
  });
  assert.deepEqual(errs, []);
});

test("the small print in the review area is readable", async () => {
  // Every label here is 11.5-12.5px, which WCAG calls normal text and wants at
  // 4.5:1. They sat between 3.62 and 4.19 — the part of the window that says
  // what has and has not been checked was the hardest part of it to read.
  const { errs } = await visit(1440, async (p) => {
    // Passed as source, not a function: tsx compiles named inner functions
    // with a `__name` helper that does not exist inside the page, so an
    // ordinary arrow const here throws a ReferenceError in the browser.
    const worst = (await p.evaluate(`(() => {
      const lum = (c) => { const ch = (c.match(/\\d+/g) || []).slice(0,3).map((n) => { const x = Number(n)/255; return x <= 0.03928 ? x/12.92 : Math.pow((x+0.055)/1.055, 2.4); }); return 0.2126*ch[0] + 0.7152*ch[1] + 0.0722*ch[2]; };
      const bg = (el) => { let n = el; while (n) { const b = getComputedStyle(n).backgroundColor; if (b && !/rgba\\(0, 0, 0, 0\\)|transparent/.test(b)) return b; n = n.parentElement; } return 'rgb(255,255,255)'; };
      let low = 99;
      for (const sel of ['.rhead', '.rhint', '.checked', '.checked .why', '.checked .c']) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const a = lum(getComputedStyle(el).color), b = lum(bg(el));
        low = Math.min(low, (Math.max(a,b) + 0.05) / (Math.min(a,b) + 0.05));
      }
      return low;
    })()`)) as number;
    assert.ok(worst < 99, "the review area was not on screen, so nothing was measured");
    assert.ok(worst >= 4.5, `the quietest label measures ${worst.toFixed(2)}:1, under AA`);
  });
  assert.deepEqual(errs, []);
});

test("nothing scrolls sideways on a phone, and the pills keep their shape", async () => {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errs: string[] = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto(`http://127.0.0.1:${PORT}/demos`, { waitUntil: "networkidle" });
  await p.waitForTimeout(1200);
  // A pill that wraps inside its own border is taller than one line of it.
  const h = await p.locator(".chip").first().evaluate((e) => e.getBoundingClientRect().height);
  assert.ok(h <= 40, `a header pill wrapped inside itself (${Math.round(h)}px tall)`);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false);
  // The header's buttons stay in reach: on a phone they sit behind one More in the row under the header, inside the screen.
  const more = p.locator(".rt-tabs .rt-more");
  assert.ok(await more.isVisible(), "More is on the phone's row");
  const mb = (await more.boundingBox())!;
  assert.ok(mb.x >= 0 && mb.x + mb.width <= 390, `More ends at ${Math.round(mb.x + mb.width)}px, inside 390`);
  assert.equal(await p.locator(".rt-top [data-rt-row]:visible").count(), 0, "not in the header too");
  await more.click();
  for (const name of ["Guide", "Routine", "What's new", "Bug?"]) {
    const b = p.locator(".rt-tabs .rt-menu button", { hasText: name });
    assert.ok(await b.isVisible(), `${name} is in More`);
    const box = (await b.boundingBox())!;
    assert.ok(box.x >= 0 && box.x + box.width <= 390, `${name} ends at ${Math.round(box.x + box.width)}px, inside 390`);
  }
  // Pressing one does what the header's button does.
  await p.locator(".rt-tabs .rt-menu button", { hasText: "Guide" }).click();
  await p.locator("[data-retake-guide]").waitFor();
  assert.deepEqual(errs, []);
  await p.close();
});

test("a first-time user can describe one demo and make an honest narration choice", async () => {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errs: string[] = [];
  const requested: string[] = [];
  const sent: { body: Record<string, unknown> | null; answer: Record<string, unknown> | null } = { body: null, answer: null };
  let answered = false;
  let demoExists = false;
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  p.on("request", (r) => requested.push(r.url()));
  await p.route("**/api/demos", async (r) => r.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(demoExists ? [{ name: "first-project", title: "First project", file: "demos/first-project.yaml" }] : []),
  }));
  await p.route("**/api/operator", async (r) => {
    sent.body = r.request().postDataJSON();
    demoExists = true;
    await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: "onboarding-test", provider: "codex" }) });
  });
  await p.route("**/api/operator/onboarding-test/answer", async (r) => {
    sent.answer = r.request().postDataJSON();
    answered = true;
    await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
  });
  await p.route("**/api/operator/onboarding-test/stream*", async (r) => {
    const event = answered
      ? `event: done\ndata: ${JSON.stringify({ code: 0, summary: "The first draft is ready.", demo: "first-project" })}\n\n`
      : `retry: 50\nevent: pending\ndata: ${JSON.stringify({ id: "q-login", kind: "question", text: "Which demo account should Retake use?", detail: "Sign in before recording." })}\n\n`;
    await r.fulfill({ status: 200, contentType: "text/event-stream", body: event });
  });
  // The site's brand, read and shown back before anything else is asked.
  let kept: Record<string, unknown> | null = null;
  await p.route("**/api/brand", async (r) => r.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ name: "example", title: "Example", brand: { ground: "#f2efe6", ink: "#191d19", matte: "#191d19", orb: "#f1e6d0", accent: "#e8b04b" }, logo: null, shot: null }),
  }));
  await p.route("**/api/brand/keep", async (r) => {
    kept = r.request().postDataJSON();
    await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ use: "example" }) });
  });
  await p.route("**/api/take/first-project", async (r) => r.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ files: [] }),
  }));
  await p.goto(`http://127.0.0.1:${PORT}/demos`, { waitUntil: "networkidle" });

  assert.ok(await p.locator("#onboarding").isVisible(), "an empty library should open the first-run flow");
  assert.equal(await p.locator("[data-voice]").count(), 4, "silent, Edge, Aiden, and Kokoro should be visible choices");
  assert.match(await p.locator("[data-voice=aiden]").innerText(), /about 2\.4 GB, once/i);
  assert.match(await p.locator("[data-voice=kokoro]").innerText(), /about 0\.9 GB, once/i);
  // A local voice is spoken on this Mac, which the card says plainly.
  assert.match(await p.locator("[data-voice=kokoro]").innerText(), /never leaves/i);
  assert.match(await p.locator("[data-voice=edge]").innerText(), /online/i);
  assert.match(await p.locator("[data-voice=silent]").innerText(), /No voiceover/i);

  await p.locator("#onboard-url").fill("https://example.com");
  await p.locator("#onboard-next").click();
  await p.locator(".ob-frame").first().waitFor();
  assert.match(await p.locator("[data-step='2']").innerText(), /in your colours/i, "the owner sees their own brand before anything else is asked");
  assert.equal(await p.locator(".ob-shape[aria-checked='true']").getAttribute("data-style"), "showcase", "showcase is chosen until they pick another");
  await p.locator(".ob-shape[data-style='mobile']").click();
  assert.equal(await p.locator("#onboard-next").innerText(), "Looks right");
  assert.equal(await p.locator(".ob-frame").first().evaluate((e) => getComputedStyle(e).backgroundColor), "rgb(242, 239, 230)");
  await p.locator("#onboard-next").click();
  assert.deepEqual(kept, { name: "example", style: "mobile" }, "Looks right keeps the brand and the chosen shape as the product's routine");
  await p.locator("#onboard-describe").fill("Show how a visitor creates their first project");
  await p.locator("#onboard-next").click();
  // Samples come from the website the first time. Offline, the box says so in plain words, with Try again,
  // and the voice is chosen anyway.
  await p.route("**/voice-samples/edge.mp4*", (r) => r.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
  await p.locator("[data-voice=edge]").click();
  await p.locator("#voice-demo-off").waitFor({ state: "visible" });
  // The browser's own note of the failed request we made fail: expected here, and only here.
  const offline = errs.findIndex((e) => /status of 503/.test(e));
  if (offline >= 0) errs.splice(offline, 1);
  assert.equal(await p.locator("#voice-demo-off p").innerText(), "The Online voices sample couldn’t load. Check the internet connection, then try again. You can still choose Online voices.");
  assert.ok(await p.locator("[data-voice=edge]").evaluate((e) => e.classList.contains("selected")), "the voice is chosen even when its sample cannot load");
  assert.equal(await p.locator("#voice-demo-video").isVisible(), false);
  await p.unroute("**/voice-samples/edge.mp4*");
  await p.locator("#voice-demo-retry").click();
  assert.match(await p.locator("#voice-demo-video").getAttribute("src") || "", /^\/voice-samples\/edge\.mp4\?try=1$/, "Try again asks for it again");
  assert.equal(await p.locator("#voice-demo-off").isVisible(), false);
  await p.locator("[data-voice=aiden]").click();
  assert.ok(await p.locator("#voice-demo").isVisible(), "the chosen voice should play on the Capture example before commitment");
  assert.match(await p.locator("#voice-demo-video").getAttribute("src") || "", /^\/voice-samples\/aiden\.mp4$/);
  assert.ok(await p.locator("#voice-consent").isVisible(), "a local model must explain its download before continuing");
  assert.equal(await p.locator("#onboard-next").isDisabled(), true, "Aiden cannot continue without explicit download consent");
  await p.locator("#voice-consent input").check();
  await p.locator("#onboard-next").click();
  assert.ok(await p.locator("#onboard-review").isVisible());
  assert.match(await p.locator("#onboard-review").innerText(), /first draft stays silent/i);

  await p.locator("#onboard-back").click();
  assert.ok(await p.locator("[data-voice=aiden]").evaluate((e) => e.classList.contains("selected")), "Back should preserve the choice");
  await p.locator("#onboard-next").click();
  await p.locator("#onboard-submit").click();
  assert.equal(sent.body?.url, "https://example.com");
  assert.equal(sent.body?.describe, "Show how a visitor creates their first project");
  assert.equal(sent.body?.narration, "aiden");
  assert.equal(requested.some((u) => /huggingface|model|download/i.test(u)), false, "selecting Aiden must not download anything");
  await p.locator(".ob-success").waitFor();
  assert.match(await p.locator("#onboarding").innerText(), /making the first draft/i);
  await p.locator("[data-operator-answer]").waitFor();
  assert.match(await p.locator("#onboarding").innerText(), /Which demo account/i, "a blocking operator question must be visible");
  await p.evaluate(() => (window as typeof window & { drawDemos: () => Promise<void> }).drawDemos());
  assert.ok(await p.locator("#onboarding").isVisible(), "creating the manifest must not hide an active onboarding session");
  assert.match(await p.locator("#onboarding").innerText(), /Which demo account/i, "a library refresh must preserve the active operator question");
  await p.locator("[data-operator-input]").fill("Use the public demo account");
  const answerResponse = p.waitForResponse((r) => r.url().includes("/api/operator/onboarding-test/answer"));
  await p.locator("[data-operator-answer]").click();
  await answerResponse;
  assert.equal(sent.answer?.id, "q-login");
  assert.equal(sent.answer?.answer, "Use the public demo account");
  await p.locator("[data-operator-done]").waitFor({ timeout: 5_000 });
  assert.match(await p.locator("#onboarding").innerText(), /first draft is ready/i, "operator completion must return to onboarding");
  await p.evaluate(() => (window as typeof window & { drawDemos: () => Promise<void> }).drawDemos());
  assert.match(await p.locator("#onboarding").innerText(), /first draft is ready/i, "a library refresh must preserve the operator result");
  await p.locator("[data-open-first]").click();
  await p.locator("#lib").waitFor({ state: "visible" });
  assert.ok(await p.locator("#lib").isVisible(), "the completion action should hand the user into the library");
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false);
  assert.deepEqual(errs, []);
  await p.close();
});

test("an expired agent sign-in is one button, and the draft starts again by itself", async () => {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errs: string[] = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  let starts = 0;
  let polls = 0;
  let loginStarted = false;
  await p.route("**/api/demos", async (r) => r.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
  await p.route("**/api/brand", async (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ name: "example", brand: null }) }));
  await p.route("**/api/operator", async (r) => { starts++; await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: `run${starts}`, provider: "claude-code" }) }); });
  await p.route("**/api/operator/run1/stream*", async (r) => r.fulfill({
    status: 200, contentType: "text/event-stream",
    body: `event: done\ndata: ${JSON.stringify({ code: 1, summary: "Claude Code needs you to sign in again.", signIn: "claude-code" })}\n\n`,
  }));
  await p.route("**/api/operator/run2/stream*", async (r) => r.fulfill({ status: 200, contentType: "text/event-stream", body: "retry: 5000\n\n" }));
  await p.route("**/api/signin*", async (r) => {
    if (r.request().method() === "POST") loginStarted = true; else polls++;
    await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ signedIn: polls >= 2, waiting: polls < 2, failed: false }) });
  });
  await p.goto(`http://127.0.0.1:${PORT}/demos`, { waitUntil: "networkidle" });
  await p.locator("#onboard-url").fill("https://example.com");
  await p.locator("#onboard-next").click();
  await p.waitForFunction(() => /could not be read/.test(document.getElementById("brand-lead")?.textContent || ""));
  await p.locator("#onboard-next").click();
  await p.locator("#onboard-describe").fill("Show a visitor creating the first project");
  await p.locator("#onboard-next").click();
  await p.locator("#onboard-next").click();
  await p.locator("#onboard-submit").click();
  await p.locator("[data-signin]").waitFor();
  assert.match(await p.locator("#onboarding").innerText(), /Sign in to Claude Code/);
  assert.match(await p.locator("#onboarding").innerText(), /never sees your password/i);
  await p.locator("[data-signin]").click();
  await p.waitForFunction(() => /making the first draft/i.test(document.getElementById("onboarding")?.innerText || ""), undefined, { timeout: 15_000 });
  assert.equal(loginStarted, true, "the agent's own login was started");
  assert.equal(starts, 2, "the same draft started again by itself once signed in");
  // Signed in and still refused: say where the problem is, not the same button again.
  await p.route("**/api/operator/run3/stream*", async (r) => r.fulfill({
    status: 200, contentType: "text/event-stream",
    body: `event: done\ndata: ${JSON.stringify({ code: 1, summary: "Claude Code needs you to sign in again.", signIn: "claude-code" })}\n\n`,
  }));
  await p.evaluate(() => { (window as typeof window & { finishOnboardingOperator: (d: unknown) => void }).finishOnboardingOperator({ code: 1, signIn: "claude-code" }); });
  assert.match(await p.locator("#onboarding").innerText(), /signed in, but not from here/i);
  assert.equal(await p.locator("[data-signin]").count(), 0);
  assert.deepEqual(errs, []);
  await p.close();
});

test("an agent that is not signed in is asked to sign in first, never told the draft is being made", async () => {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errs: string[] = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  const seen: string[] = [];
  await p.route("**/api/demos", async (r) => r.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
  await p.route("**/api/brand", async (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ name: "example", brand: null }) }));
  await p.route("**/api/operator", async (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ signIn: "claude-code" }) }));
  await p.goto(`http://127.0.0.1:${PORT}/demos`, { waitUntil: "networkidle" });
  await p.exposeFunction("__seen", (t: string) => { seen.push(t); });
  await p.evaluate(() => new MutationObserver(() => (window as unknown as { __seen: (t: string) => void }).__seen(document.getElementById("onboarding")?.innerText || "")).observe(document.getElementById("onboarding")!, { childList: true, subtree: true, characterData: true }));
  await p.locator("#onboard-url").fill("https://example.com");
  await p.locator("#onboard-next").click();
  await p.waitForFunction(() => /could not be read/.test(document.getElementById("brand-lead")?.textContent || ""));
  await p.locator("#onboard-next").click();
  await p.locator("#onboard-describe").fill("Show a visitor creating the first project");
  await p.locator("#onboard-next").click();
  await p.locator("#onboard-next").click();
  await p.locator("#onboard-submit").click();
  await p.locator("[data-signin]").waitFor();
  assert.match(await p.locator("#onboarding").innerText(), /Sign in to Claude Code/);
  assert.ok(!seen.some((t) => /making the first draft/i.test(t)), "never said the draft was being made");
  // the card is centred on the page
  const box = (await p.locator(".ob-card").boundingBox())!;
  assert.ok(Math.abs(box.x + box.width / 2 - 720) <= 2, `the card is centred: ${box.x}–${box.x + box.width}`);
  assert.deepEqual(errs, []);
  await p.close();
});

test("a failed first draft retries without asking for the request again", async () => {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errs: string[] = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  await p.route("**/api/demos", async (r) => r.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
  await p.route("**/api/operator", async (r) => r.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ id: "retry-test", provider: "codex" }),
  }));
  await p.route("**/api/operator/retry-test/stream*", async (r) => r.fulfill({
    status: 200,
    contentType: "text/event-stream",
    body: `event: done\ndata: ${JSON.stringify({ code: 1, summary: "The app did not start." })}\n\n`,
  }));
  // A site whose colours cannot be read still goes on — in Retake's own.
  await p.route("**/api/brand", async (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ name: "example", brand: null }) }));
  await p.goto(`http://127.0.0.1:${PORT}/demos`, { waitUntil: "networkidle" });
  await p.locator("#onboard-url").fill("https://example.com");
  await p.locator("#onboard-next").click();
  await p.waitForFunction(() => /could not be read/.test(document.getElementById("brand-lead")?.textContent || ""));
  await p.locator("#onboard-next").click();
  await p.locator("#onboard-describe").fill("Show a visitor creating the first project");
  await p.locator("#onboard-next").click();
  await p.locator("#onboard-next").click();
  await p.locator("#onboard-submit").click();
  await p.locator("[data-operator-retry]").waitFor();
  await Promise.all([
    p.waitForNavigation({ waitUntil: "networkidle" }),
    p.locator("[data-operator-retry]").click(),
  ]);
  assert.ok(await p.locator("#onboard-review").isVisible(), "retry should return to the completed review, not step one");
  assert.match(await p.locator("#onboard-review").innerText(), /https:\/\/example\.com/);
  assert.match(await p.locator("#onboard-review").innerText(), /creating the first project/i);
  assert.deepEqual(errs, []);
  await p.close();
});

test("one bad video seek does not take the window down", async () => {
  // The crash that read as "Retake keeps disconnecting": a player asking for
  // bytes past the end of a video — a seek in a demo just re-recorded shorter
  // — made createReadStream throw AFTER the 206 head was sent. The catch-all
  // then tried to answer 500 on top of it, and that second writeHead was the
  // uncaught throw that killed the whole process. Twice in one evening.
  const bad = await fetch(`http://127.0.0.1:${PORT}/out/example/demo.mp4`, { headers: { range: "bytes=99999999-" } });
  assert.equal(bad.status, 416, "an unsatisfiable range is refused, not served");
  // The window must still be alive — this is the assertion that matters.
  const alive = await fetch(`http://127.0.0.1:${PORT}/`);
  assert.equal(alive.status, 200, "the server died answering a bad range");
  // And an ordinary seek still works.
  const good = await fetch(`http://127.0.0.1:${PORT}/out/example/demo.mp4`, { headers: { range: "bytes=0-99" } });
  assert.equal(good.status, 206);
  assert.equal((await good.arrayBuffer()).byteLength, 100);
});

test("the API still refuses what it should, on the real routes", async () => {
  const call = (h: Record<string, string>, body = "{}") =>
    fetch(`http://127.0.0.1:${PORT}/api/start`, { method: "POST", headers: h, body }).then((r) => r.status);
  assert.equal(await call({ "content-type": "application/json" }), 401, "no token");
  assert.equal(await call({ "content-type": "application/json", "x-retake-token": token, origin: "https://evil.example" }), 403, "hostile origin");
  assert.equal(await call({ "content-type": "text/plain", "x-retake-token": token }), 415, "unpreflighted type");
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/api/demos`)).status, 401, "guarded GET");
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/api/demos`, { headers: { "x-retake-token": token } })).status, 200);
});

test("someone who types a Mac app gets its setup card, and the draft starts with the app", async () => {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errs: string[] = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  let ready = false, brandAsked = false, sent: Record<string, unknown> | null = null;
  await p.route("**/api/demos", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
  await p.route("**/api/brand", (r) => { brandAsked = true; return r.fulfill({ status: 500, body: "{}" }); });
  await p.route("**/api/native/doctor", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ready
    ? { ready: true, lines: [{ ok: true, text: "cua-driver telemetry is off" }] }
    : { ready: false, lines: [{ ok: true, text: "macOS 26.5.1" }, { ok: false, text: "cua-driver telemetry is on", fix: "cua-driver telemetry disable" }, { ok: false, text: "<img src=x onerror=alert(1)>" }] }) }));
  await p.route("**/api/operator", async (r) => { sent = r.request().postDataJSON(); await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: "app-test", provider: "codex" }) }); });
  await p.route("**/api/operator/app-test/stream*", (r) => r.fulfill({ status: 200, contentType: "text/event-stream", body: "retry: 1000\n\n" }));
  await p.goto(`http://127.0.0.1:${PORT}/demos`, { waitUntil: "networkidle" });

  await p.locator("#onboard-url").fill("TextEdit");
  await p.locator("#onboard-next").click();
  await p.locator(".ob-native").waitFor();
  assert.match(await p.locator("#brand-title").innerText(), /Set up recording Mac apps/);
  assert.match(await p.locator("#ob-brand").innerText(), /cua-driver telemetry disable/);
  assert.equal(await p.locator("#ob-brand img").count(), 0, "the check's words are text, never markup");
  assert.ok(await p.locator("#onboard-next").isDisabled(), "Continue waits until the Mac is ready");
  ready = true;
  await p.locator("#ob-brand .ob-retry").click();
  await p.locator(".ob-native li.ok").first().waitFor();
  await p.waitForFunction(() => !(document.getElementById("onboard-next") as HTMLButtonElement).disabled);
  assert.match(await p.locator("#brand-lead").innerText(), /Only its window is filmed/);
  await p.locator("#onboard-next").click();
  await p.locator("#onboard-describe").fill("Write a note and save it");
  await p.locator("#onboard-next").click();
  await p.locator("#onboard-next").click();
  assert.match(await p.locator("#review-url").innerText(), /TextEdit \(Mac app\)/);
  await p.locator("#onboard-submit").click();
  await p.waitForFunction(() => document.querySelector(".ob-success") !== null);
  const body = sent as Record<string, unknown> | null;
  assert.equal(body?.app, "TextEdit");
  assert.equal(body?.url, undefined);
  assert.equal(brandAsked, false, "an app has no website colours to read");
  assert.deepEqual(errs, []);
  await p.close();
});
