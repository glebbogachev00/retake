/**
 * The browser inside an agent's sandbox (2 Jan: inside Codex's sandbox on a Mac every Retake command that opened
 * the browser crashed, and `retake doctor` still said the browser was fine because the file was there). The sandbox
 * refuses the macOS service Chromium's own processes meet through. Every command and tool now says so in one plain
 * sentence, and doctor really starts the browser before it says ✓.
 *
 * The real checks run the browser under macOS's sandbox-exec with the narrowest profile that stops it the same way
 * Codex's does; they skip off macOS and where the browser is not downloaded.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Browser } from "playwright";
import { BROWSERS, BrowserSandboxed, browserPart, browserStarts, launchChromium } from "../src/browser-home.js";
import { BROWSER_SANDBOXED, browserSandboxed, plainError } from "../src/plain-error.js";

const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TSX = path.join(R, "node_modules", ".bin", "tsx");

/** What Playwright 1.62.1 said, word for word, when Chromium 151's headless shell ran under a Codex-shaped profile
    (pid and path shortened). */
const CRASHED = [
  "browserType.launch: Target page, context or browser has been closed",
  "Browser logs:",
  "",
  "<launching> /…/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell --disable-field-trial-config --headless --no-sandbox --remote-debugging-pipe --no-startup-window",
  "<launched> pid=64829",
  "[pid=64829][err] [0102/133549.204473:ERROR:base/power_monitor/thermal_state_observer_mac.mm:140] ThermalStateObserverMac unable to register to power notifications. Result: 9",
  "[pid=64829][err] [0102/133549.208905:FATAL:base/apple/mach_port_rendezvous_mac.cc:159] Check failed: kr == KERN_SUCCESS. bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer.64829: Permission denied (1100)",
  "Call log:",
  "  - [pid=64829] <process did exit: exitCode=null, signal=SIGTRAP>",
].join("\n");
/** Its helpers refused instead: the browser starts but never opens a page. */
const HELPERS_REFUSED = "[pid=65147][err] [0102/133611.126227:ERROR:base/apple/mach_port_rendezvous_mac.cc:256] bootstrap_look_up org.chromium.Chromium.MachPortRendezvousServer.65147: Permission denied (1100)";

/** The narrowest profile that stops Chromium the way Codex's does: it may not register its own service. */
const PROFILE = '(version 1)(allow default)(deny mach-register (global-name-regex #"^org\\.chromium\\."))';
const canSandbox = process.platform === "darwin" && fs.existsSync("/usr/bin/sandbox-exec") && !!browserPart("shell");
const why = process.platform !== "darwin" ? "sandbox-exec is macOS only" : !browserPart("shell") ? "the browser is not downloaded" : false;

/** PATH without any folder that holds another `retake`, so doctor speaks only of this one. */
const pathWithoutRetake = () => {
  // node alone in a folder of its own, then the system's: no other `retake` is on it.
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "retake-node-"));
  fs.symlinkSync(process.execPath, path.join(bin, "node"));
  return [bin, "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(path.delimiter);
};
const env = (home: string) => {
  const e: NodeJS.ProcessEnv = { ...process.env, PATH: pathWithoutRetake(), HOME: home, PLAYWRIGHT_BROWSERS_PATH: BROWSERS, RETAKE_MODEL: "none", RETAKE_NO_UPDATE: "1", RETAKE_OPEN: "0", RETAKE_REGISTRY: "http://127.0.0.1:9" };
  delete e.CODEX_SANDBOX;
  delete e.NODE_TEST_CONTEXT;
  return e;
};

test("the sandbox's words, whichever way Chromium says them, become the one plain sentence", () => {
  assert.equal(plainError(CRASHED), BROWSER_SANDBOXED);
  assert.equal(plainError(HELPERS_REFUSED), BROWSER_SANDBOXED);
  assert.equal(plainError(BROWSER_SANDBOXED), BROWSER_SANDBOXED, "the sentence passes through as it is");
  assert.ok(browserSandboxed(`The run could not be recorded: ${BROWSER_SANDBOXED}`));
  // A browser that closed for any other reason is still said as before.
  assert.equal(plainError("browserType.launch: Target page, context or browser has been closed"), "The browser closed before this step finished.");
  assert.equal(browserSandboxed("bootstrap_look_up com.apple.something: Permission denied (1100)"), false);
  assert.doesNotMatch(BROWSER_SANDBOXED, /playwright|chromium|mach|bootstrap|\n/i);
});

const fakeBrowser = (page: () => Promise<unknown>) => ({ newPage: page, close: async () => {} }) as unknown as Browser;
const deps = (launch: () => Promise<Browser>) => ({ launch, present: () => true, install: async () => true, say: () => {} });

test("a launch the sandbox stops throws the plain sentence, never Playwright's stack", async () => {
  await assert.rejects(launchChromium({ headless: true }, { deps: deps(async () => { throw new Error(CRASHED); }) }), (e: Error) => {
    assert.ok(e instanceof BrowserSandboxed);
    assert.equal(e.message, BROWSER_SANDBOXED);
    return true;
  });
  // Anything else keeps its own error.
  await assert.rejects(launchChromium({ headless: true }, { deps: deps(async () => { throw new Error("spawn EACCES"); }) }), /spawn EACCES/);
});

test("the start check says ✓ only when a page really opened", async () => {
  const page = { goto: async () => null };
  assert.deepEqual(await browserStarts({ deps: deps(async () => fakeBrowser(async () => page)) }), { ok: true });
  assert.deepEqual(await browserStarts({ deps: deps(async () => { throw new Error(CRASHED); }) }), { ok: false, sandboxed: true, why: BROWSER_SANDBOXED });
  // Started but never opens a page (its helpers refused): it is not waited for.
  const t0 = Date.now();
  const hung = await browserStarts({ timeoutMs: 300, deps: { ...deps(async () => fakeBrowser(() => new Promise(() => {}))), sandboxed: () => false } });
  assert.deepEqual(hung, { ok: false, sandboxed: false, noPage: true, why: "The browser started but couldn’t open a page." });
  // The same, inside a sandbox it finds: the sandbox's sentence.
  const boxed = await browserStarts({ timeoutMs: 300, deps: { ...deps(async () => fakeBrowser(() => new Promise(() => {}))), sandboxed: () => true } });
  assert.deepEqual(boxed, { ok: false, sandboxed: true, why: BROWSER_SANDBOXED });
  assert.ok(Date.now() - t0 < 3000);
});

test("inside a real sandbox, a Retake command says the sentence instead of crashing", { skip: why }, () => {
  assert.ok(canSandbox);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "retake-sandbox-"));
  try {
    const script = path.join(dir, "launch.mts");
    fs.writeFileSync(script, [
      `import { launchChromium } from ${JSON.stringify(path.join(R, "src", "browser-home.ts"))};`,
      `try { const b = await launchChromium({ headless: true, timeout: 20000 }); await b.close(); console.log("STARTED"); }`,
      `catch (e) { console.log("SAID " + JSON.stringify({ name: e.name, message: e.message })); }`,
    ].join("\n"));
    const r = spawnSync("/usr/bin/sandbox-exec", ["-p", PROFILE, TSX, script], { cwd: dir, env: env(dir), encoding: "utf8", timeout: 60_000 });
    const said = /^SAID (.*)$/m.exec(r.stdout)?.[1];
    assert.ok(said, `no answer from the sandboxed launch:\n${r.stdout}\n${r.stderr}`);
    assert.deepEqual(JSON.parse(said), { name: "BrowserSandboxed", message: BROWSER_SANDBOXED });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("doctor starts the browser: ✓ outside the sandbox, ✗ with the sentence inside it", { skip: why }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "retake-doctor-"));
  try {
    const doctor = (sandboxed: boolean) => {
      const cmd = [TSX, path.join(R, "src", "cli.ts"), "doctor"];
      const r = sandboxed ? spawnSync("/usr/bin/sandbox-exec", ["-p", PROFILE, ...cmd], { cwd: dir, env: env(dir), encoding: "utf8", timeout: 90_000 })
        : spawnSync(cmd[0], cmd.slice(1), { cwd: dir, env: env(dir), encoding: "utf8", timeout: 90_000 });
      return { out: r.stdout, code: r.status };
    };
    const outside = doctor(false);
    assert.match(outside.out, /^✓ The browser Retake records with opens a page$/m, outside.out);
    assert.doesNotMatch(outside.out, /sandbox/);
    const inside = doctor(true);
    assert.ok(inside.out.split("\n").includes(`✗ ${BROWSER_SANDBOXED}`), inside.out);
    assert.doesNotMatch(inside.out, /^✓ The browser/m, "never ✓ for a browser that cannot start");
    assert.equal(inside.out.split("\n")[0], "One thing missing: a browser that can start in this sandbox.");
    assert.equal(inside.code, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
