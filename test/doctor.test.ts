/**
 * `retake doctor`, reworked (0.24.3). What the person saw before: ✓ for files that were only on disk, three red ✗
 * under "Mac apps" for someone who never records one, and fixes that were terminal commands for the person. Now:
 * a one-line verdict first; ✓ only for what was really done (a page opened, a 1-second clip recorded and encoded);
 * Mac apps only when they matter; every problem says who fixes it; and a browser whose first page never opens is
 * given up on in time, never waited on for good.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Browser } from "playwright";
import { BROWSERS, BrowserNoPage, BrowserSandboxed, NO_PAGE, browserPart, inSandbox, launchChromium } from "../src/browser-home.js";
import { BROWSER_SANDBOXED } from "../src/plain-error.js";
import { browserLines, describeDoctor, doctorReport, macQuiet, printed, realCheck, verdict, type RealCheck, type Said } from "../src/doctor.js";
import { healthLines } from "../src/update-health.js";
import { nativeDoctor, describeNative, type Probes } from "../src/drivers/native-doctor.js";

process.env.RETAKE_REGISTRY = "http://127.0.0.1:9";   // never the real registry from a test
const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TSX = path.join(R, "node_modules", ".bin", "tsx");
const hasBrowser = !!browserPart("shell");
const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), `retake-doc-${p}-`));

const OK: RealCheck = { browser: { ok: true }, video: { ok: true } };
/** PATH without any folder that holds another `retake`: a spawned doctor then speaks only of this one. */
const pathWithoutRetake = () => {
  // node alone in a folder of its own, then the system's: no other `retake` is on it.
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "retake-node-"));
  fs.symlinkSync(process.execPath, path.join(bin, "node"));
  return [bin, "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(path.delimiter);
};

// ---------- the verdict ----------

test("the first line is the verdict, in plain words", () => {
  const ok: Said = { state: "ok", text: "Node 22" }, quiet: Said = { state: "quiet", text: "Mac apps: not set up" };
  assert.equal(verdict([ok, quiet]), "Ready to test and record.");
  assert.equal(verdict([ok, { state: "bad", name: "recording", text: "x" }]), "One thing missing: recording.");
  assert.equal(verdict([{ state: "bad", name: "recording", text: "x" }, { state: "bad", name: "Node 20 or newer", text: "y" }, { state: "bad", name: "recording Mac apps", text: "" }]),
    "3 things missing: recording, Node 20 or newer and recording Mac apps.");
  const out = describeDoctor({ lines: [ok, { state: "bad", name: "recording", text: "The 1-second test video couldn’t be made: x.", fix: "Fix: run `retake doctor --fix` yourself." }], mac: null });
  assert.equal(out[0], "One thing missing: recording.");
  assert.equal(out[1], "");
  assert.deepEqual(out.slice(2), ["✓ Node 22", "✗ The 1-second test video couldn’t be made: x.\n  Fix: run `retake doctor --fix` yourself."]);
});

test("the whole report, with a browser and a clip that worked: ready, calm, no paths", async () => {
  const root = tmp("ws");
  fs.mkdirSync(path.join(root, "demos"));
  const rep = await doctorReport({ native: false, root, check: async () => OK });
  const out = describeDoctor(rep).join("\n");
  if (hasBrowser) assert.match(out, /^Ready to test and record\.|^One thing missing|^\d things missing/);
  if (hasBrowser) {
    assert.match(out, /^✓ The browser Retake records with opens a page$/m);
    assert.match(out, /^✓ Recording works: a 1-second test video, recorded and encoded$/m);
  }
  assert.doesNotMatch(out, new RegExp(BROWSERS.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "no browser paths");
  assert.doesNotMatch(out, /gifski|brew install/, "nothing the person doesn't need");
});

// ---------- the real check ----------

test("the real check records a clip and encodes it; a failing ffmpeg makes it ✗, and nothing is left behind", { skip: !hasBrowser && "the browser is not downloaded", timeout: 90_000 }, async () => {
  const dir = tmp("ff");
  const where = tmp("where");
  // An ffmpeg that starts and then refuses to encode, as a broken one does.
  const fake = path.join(dir, "ffmpeg");
  fs.writeFileSync(fake, "#!/bin/sh\n[ \"$1\" = \"-version\" ] && exit 0\necho 'Unknown encoder libx264' >&2\nexit 1\n", { mode: 0o755 });
  const bad = await realCheck({ ffmpeg: () => fake, clipMs: 300, tmpDir: where });
  assert.deepEqual(bad.browser, { ok: true });
  assert.deepEqual(bad.video, { ok: false, why: "Retake’s video tool stopped (Unknown encoder libx264)" });
  const lines = browserLines(true, bad, true);
  const rec = lines.find((l) => l.name === "recording")!;
  assert.equal(printed(rec), "✗ The 1-second test video couldn’t be made: Retake’s video tool stopped (Unknown encoder libx264).\n  Fix: run `retake doctor --fix` yourself: it fetches Retake’s video parts again.");
  assert.equal(verdict(lines), "One thing missing: recording.");
  // The real one, Retake's own ffmpeg: ✓, in a few seconds.
  const t0 = Date.now();
  const good = await realCheck({ clipMs: 1000, tmpDir: where });
  assert.deepEqual(good, { browser: { ok: true }, video: { ok: true } });
  assert.ok(Date.now() - t0 < 30_000, `took ${Date.now() - t0} ms`);
  assert.deepEqual(fs.readdirSync(where), [], "its temporary folder is removed");
});

test("doctor itself, with a failing ffmpeg: the verdict names recording, exit 1", { skip: !hasBrowser && "the browser is not downloaded", timeout: 120_000 }, () => {
  const home = tmp("home"), work = tmp("work"), t = tmp("t");
  fs.mkdirSync(path.join(work, "demos"));
  const fake = path.join(home, "ffmpeg");
  fs.writeFileSync(fake, "#!/bin/sh\n[ \"$1\" = \"-version\" ] && exit 0\necho boom >&2\nexit 1\n", { mode: 0o755 });
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, TMPDIR: t, FFMPEG_BIN: fake, PLAYWRIGHT_BROWSERS_PATH: BROWSERS, RETAKE_REGISTRY: "http://127.0.0.1:9", RETAKE_NO_UPDATE: "1", RETAKE_MODEL: "none", RETAKE_CUA_DRIVER: path.join(home, "none"), PATH: pathWithoutRetake() };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(TSX, [path.join(R, "src", "cli.ts"), "doctor"], { cwd: work, env, encoding: "utf8", timeout: 100_000 });
  const lines = r.stdout.split("\n");
  assert.equal(lines[0], "One thing missing: recording.", r.stdout + r.stderr);
  assert.ok(lines.includes("✗ The 1-second test video couldn’t be made: Retake’s video tool stopped (boom)."), r.stdout);
  assert.ok(lines.includes("  Fix: run `retake doctor --fix` yourself: it fetches Retake’s video parts again."), r.stdout);
  assert.equal(r.status, 1);
  assert.deepEqual(fs.readdirSync(t).filter((n) => n.startsWith("retake-doctor-")), [], "the clip's folder is removed");
});

// ---------- Mac apps ----------

test("Mac apps: one quiet line unless they matter; never a red line by default", async () => {
  const root = tmp("nomac");
  fs.mkdirSync(path.join(root, "demos"));
  fs.writeFileSync(path.join(root, "demos", "site.yaml"), "name: site\nurl: http://localhost:3000\nsteps: []\n");
  const saved = process.env.RETAKE_CUA_DRIVER;
  process.env.RETAKE_CUA_DRIVER = path.join(root, "no-cua-driver");
  try {
    const quiet = await doctorReport({ native: false, root, check: async () => OK });
    assert.equal(quiet.mac, null, "no Mac apps block");
    const out = describeDoctor(quiet);
    assert.ok(out.includes(process.platform === "darwin" ? "· Mac apps: not set up (only needed to record a Mac app)" : "· Mac apps: recording one needs a Mac"), out.join("\n"));
    assert.ok(!quiet.lines.some((l) => l.name === "recording Mac apps"), "not counted as missing");
    assert.ok(!out.some((l) => /cua-driver|window recorder/.test(l)));
    // A demo here records a Mac app: the block is shown, and what it lacks is counted.
    fs.writeFileSync(path.join(root, "demos", "notes.yaml"), "name: notes\napp: TextEdit\nsteps: []\n");
    const app = await doctorReport({ native: false, root, check: async () => OK });
    assert.ok(app.mac && /^Mac apps — /.test(app.mac[0]), "the Mac apps block, because a demo records an app");
    // Asked for: shown.
    fs.rmSync(path.join(root, "demos", "notes.yaml"));
    const asked = await doctorReport({ native: true, root, check: async () => OK });
    assert.ok(asked.mac && /^Mac apps — /.test(asked.mac[0]), "shown with --native");
  } finally { if (saved === undefined) delete process.env.RETAKE_CUA_DRIVER; else process.env.RETAKE_CUA_DRIVER = saved; }
  // Set up already: still one quiet line.
  assert.deepEqual(macQuiet({ cua: true, recorderBuilt: true, platform: "darwin" }), { state: "quiet", text: "Mac apps: set up (checked in full only when you record one)" });
});

// ---------- who fixes it ----------

/** Every fix is either the agent's ("Fix: … run `…` yourself") or the person's ("For the person: …", no command). */
function assertWho(l: { fix?: string; who?: string }) {
  const f = l.who ?? l.fix;
  if (!f) return;
  if (f.startsWith("For the person: ")) assert.doesNotMatch(f, /`/, `a command for the person: ${f}`);
  else assert.match(f, /^Fix: .*run `[^`]+` yourself/, `not phrased for the agent: ${f}`);
}

test("each problem says who fixes it: the agent runs the safe ones itself; the person gets one plain sentence, never a command", () => {
  const checks: RealCheck[] = [
    { browser: { ok: false, sandboxed: false, noPage: true, why: NO_PAGE }, video: null },
    { browser: { ok: false, sandboxed: false, why: "It crashed." }, video: null },
    { browser: { ok: true }, video: { ok: false, why: "boom" } },
  ];
  for (const c of checks) for (const l of browserLines(true, c, true)) assertWho(l);
  for (const l of browserLines(false, null, false)) assertWho(l);
  // The sandbox's sentence already tells the agent to ask the person once.
  const sb = browserLines(true, { browser: { ok: false, sandboxed: true, why: BROWSER_SANDBOXED }, video: null }, true);
  assert.equal(sb[0].text, BROWSER_SANDBOXED);
  assert.equal(sb.length, 1, "nothing else about a browser that can't start");
  // Shell, tools, skill.
  const h = healthLines({ shell: { kind: "alias", body: "cd ~/R" }, definition: { file: "/h/.zshrc", line: 3, before: "alias retake='cd ~/R'", after: "alias cdretake='cd ~/R'", newName: "cdretake" } as never, otherCommand: { root: "/x/Retake", version: "0.1.0" }, mcp: { state: "missing", file: "/x/tools.js" }, skill: "old" }, "/h");
  assert.equal(h.length, 4);
  for (const l of h) assertWho(l);
  assert.equal(h[0].fix, "For the person: press Rename it in the Retake window. A copy of the file is kept first.");
  // A copy elsewhere on the same version is nothing to fix.
  assert.deepEqual(healthLines({ shell: { kind: "file", path: "/x" }, definition: null, otherCommand: { root: "/x/Retake", version: "99.0.0" }, mcp: { state: "other", root: "/x/Retake", version: "99.0.0" }, skill: "same" }, "/h"), []);
  // Mac apps, every line that can go wrong.
  const broken: Probes = { platform: "darwin", macos: () => "14.0", cuaBin: () => "/x/cua-driver", cua: (_b, a) => a[0] === "status" ? { status: 1, out: "" } : a[0] === "telemetry" ? { status: 0, out: '{"enabled":true}' } : { status: 0, out: "cua-driver 0.0.1" }, capture: () => ({ built: true, screenRecording: false }) };
  const missing: Probes = { ...broken, macos: () => "26.0", cuaBin: () => null, capture: () => ({ built: false }) };
  for (const p of [broken, missing]) for (const l of nativeDoctor(p).lines) assertWho(l);
  const text = describeNative(nativeDoctor(broken)).join("\n");
  assert.match(text, /For the person: in System Settings → Privacy & Security → Screen & System Audio Recording, turn on the app you run Retake from/);
  assert.match(text, /Fix: run `cua-driver telemetry disable` yourself\./);
  assert.doesNotMatch(text, /fix: /, "no bare command left for whoever reads it");
});

// ---------- the first page's time limit ----------

const fakeBrowser = (page: () => Promise<unknown>) => ({ newPage: page, newContext: async () => ({ newPage: page }), close: async () => {} }) as unknown as Browser;
const deps = (b: Browser, sandboxed: boolean) => ({ launch: async () => b, present: () => true, install: async () => true, say: () => {}, sandboxed: () => sandboxed, firstPageMs: 200 });

test("a browser whose first page never opens is given up on in time, in plain words, on every way a page is opened", async () => {
  const hang = () => new Promise(() => {});
  const t0 = Date.now();
  await assert.rejects((await launchChromium({ headless: true }, { deps: deps(fakeBrowser(hang), false) })).newPage(), (e: Error) => e instanceof BrowserNoPage && e.message === "The browser started but couldn’t open a page.");
  const ctx = await (await launchChromium({ headless: true }, { deps: deps(fakeBrowser(hang), false) })).newContext();
  await assert.rejects(ctx.newPage(), BrowserNoPage);
  await assert.rejects((await launchChromium({ headless: true }, { deps: deps(fakeBrowser(hang), true) })).newPage(), (e: Error) => e instanceof BrowserSandboxed && e.message === BROWSER_SANDBOXED);
  assert.ok(Date.now() - t0 < 5000);
  // A page that opens is left alone, and so is every page after it.
  let n = 0;
  const b = await launchChromium({ headless: true }, { deps: deps(fakeBrowser(async () => ++n), false) });
  assert.equal(await b.newPage(), 1);
  assert.equal(await b.newPage(), 2);
});

const canSandbox = process.platform === "darwin" && fs.existsSync("/usr/bin/sandbox-exec");
const STRICT = "(version 1)(allow default)(deny mach-lookup)";

test("a sandbox that denies the browser anything is found from inside it", { skip: !canSandbox && "sandbox-exec is macOS only" }, () => {
  assert.equal(inSandbox({}), false, "not in one here");
  const script = `import { inSandbox } from ${JSON.stringify(path.join(R, "src", "browser-home.ts"))}; console.log(inSandbox({}) ? "IN" : "OUT");`;
  const dir = tmp("sb");
  fs.writeFileSync(path.join(dir, "probe.mts"), script);
  const r = spawnSync("/usr/bin/sandbox-exec", ["-p", STRICT, TSX, path.join(dir, "probe.mts")], { encoding: "utf8", timeout: 60_000, env: { ...process.env, NODE_TEST_CONTEXT: "" } });
  assert.match(r.stdout, /^IN$/m, r.stdout + r.stderr);
});

test("under a stricter sandbox (mach-lookup denied) the browser starts, its page never opens, and Retake says the sandbox's sentence in time", { skip: (!canSandbox && "sandbox-exec is macOS only") || (!hasBrowser && "the browser is not downloaded"), timeout: 90_000 }, () => {
  const dir = tmp("strict");
  fs.writeFileSync(path.join(dir, "open.mts"), [
    `import { launchChromium } from ${JSON.stringify(path.join(R, "src", "browser-home.ts"))};`,
    `const t0 = Date.now();`,
    `try { const b = await launchChromium({ headless: true }); await b.newPage(); await b.close(); console.log("OPENED"); }`,
    `catch (e) { console.log("SAID " + JSON.stringify({ name: e.name, message: e.message, ms: Date.now() - t0 })); }`,
    `process.exit(0);`,
  ].join("\n"));
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: dir, PLAYWRIGHT_BROWSERS_PATH: BROWSERS, RETAKE_FIRST_PAGE_MS: "4000", RETAKE_NO_UPDATE: "1", RETAKE_MODEL: "none" };
  delete env.CODEX_SANDBOX; delete env.NODE_TEST_CONTEXT;
  const r = spawnSync("/usr/bin/sandbox-exec", ["-p", STRICT, TSX, path.join(dir, "open.mts")], { cwd: dir, env, encoding: "utf8", timeout: 80_000 });
  const said = /^SAID (.*)$/m.exec(r.stdout)?.[1];
  assert.ok(said, `no answer:\n${r.stdout}\n${r.stderr}`);
  const s = JSON.parse(said) as { name: string; message: string; ms: number };
  assert.deepEqual({ name: s.name, message: s.message }, { name: "BrowserSandboxed", message: BROWSER_SANDBOXED });
  assert.ok(s.ms < 40_000, `it took ${s.ms} ms`);
});

// ---------- the window ----------

test("the window: nothing extra when all is well; when something is missing, the verdict, a plain sentence and one button", async () => {
  const { windowHealth } = await import("../src/doctor.js");
  assert.equal(windowHealth(true, OK), null);
  assert.equal(windowHealth(false, null), null, "not downloaded yet is not wrong: the first recording fetches it");
  const rec = windowHealth(true, { browser: { ok: true }, video: { ok: false, why: "boom" } })!;
  assert.equal(rec.line, "One thing missing: recording. Retake couldn’t make a 1\u2011second test video.");
  assert.equal(rec.fixable, true);
  const sb = windowHealth(true, { browser: { ok: false, sandboxed: true, why: BROWSER_SANDBOXED }, video: null })!;
  assert.equal(sb.fixable, false);
  for (const w of [rec, sb]) assert.doesNotMatch(w.line, /`|retake |--/, "no command for the person");
  assert.match(rec.prompt, /Run `retake doctor` yourself/);
  // Through the window's server: the line under the header, and the Bug? box's answer.
  const http = await import("node:http");
  const { updateRoutes } = await import("../src/ui/update-routes.js");
  let check: RealCheck = { browser: { ok: true }, video: { ok: false, why: "boom" } };
  const routes = updateRoutes({ quiet: () => null, restart: () => {}, dir: tmp("state"), switchable: false, health: { shell: { kind: "none" }, definition: null, otherCommand: null, mcp: { state: "same" }, skill: "same" } as never, check: async () => ({ check, shell: true, at: Date.now() }), fix: async () => {} });
  const server = http.createServer((req, res) => {
    const json = (r: typeof res, code: number, v: unknown) => { r.writeHead(code, { "content-type": "application/json" }); r.end(JSON.stringify(v)); };
    const body = () => new Promise<string>((ok) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => ok(b)); });
    void routes.handleApi(req, res, new URL(req.url!, "http://x").pathname, body, json).then((done) => { if (!done) { res.writeHead(404); res.end(); } });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => ok()));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    let n: { notice: { id: string; line: string; button?: { label: string }; copy?: { label: string } } | null } = { notice: null };
    for (let i = 0; i < 50 && !n.notice; i++) { n = await (await fetch(`${base}/api/update`)).json(); if (!n.notice) await new Promise((d) => setTimeout(d, 20)); }
    assert.equal(n.notice?.id, "health");
    assert.equal(n.notice?.line, "One thing missing: recording. Retake couldn’t make a 1\u2011second test video.");
    assert.equal(n.notice?.button?.label, "Fix it");
    assert.equal(n.notice?.copy?.label, "Ask your agent to fix it");
    const h = await (await fetch(`${base}/api/health`)).json() as { ok: boolean; line: string };
    assert.equal(h.ok, false);
    // Fix it tried and still missing: the agent's button is the one left.
    const tried = await (await fetch(`${base}/api/update`, { method: "POST", body: JSON.stringify({ action: "health" }) })).json() as { ok: boolean; message: string; notice: { button?: unknown; copy?: { label: string } } };
    assert.equal(tried.ok, false);
    assert.equal(tried.message, "Retake couldn’t fix it by itself. Your agent can.");
    assert.equal(tried.notice.button, undefined);
    assert.equal(tried.notice.copy?.label, "Ask your agent to fix it");
    // All well again: nothing is said.
    check = OK;
    const fixed = await (await fetch(`${base}/api/update`, { method: "POST", body: JSON.stringify({ action: "health" }) })).json() as { ok: boolean; message: string; notice: unknown };
    assert.deepEqual({ ok: fixed.ok, message: fixed.message, notice: fixed.notice }, { ok: true, message: "Fixed. Ready to test and record.", notice: null });
    assert.deepEqual(await (await fetch(`${base}/api/health`)).json(), { ok: true, line: "Ready to test and record.", copy: null });
  } finally { server.close(); }
});
