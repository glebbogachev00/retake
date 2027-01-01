/**
 * The front door: `npx retake-demos https://your.app` with nothing set up.
 * It has to tell an address from a command or a file, make the workspace
 * quietly in one decided place, and open the window at "Add an app".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import net from "node:net";
import { addAppPath, asAddress, firstRun, frontDoorLine, isWorkspace, viaNpx, workspaceFor } from "../src/first-run.js";

test("an address is told apart from a command, a flag or a file", () => {
  assert.equal(asAddress("https://app.example.com/x"), "https://app.example.com/x");
  assert.equal(asAddress("app.example.com"), "https://app.example.com/");
  assert.equal(asAddress("localhost:3000"), "http://localhost:3000/");
  assert.equal(asAddress("127.0.0.1:5173/admin"), "http://127.0.0.1:5173/admin");
  for (const not of ["run", "watch", "demo", "--help", "-V", "demos/x.yaml", "notes.md", "outputs/x", "two words", "", undefined]) {
    assert.equal(asAddress(not as string), null, String(not));
  }
});

test("the workspace is this folder when it already is one, otherwise the one decided place", () => {
  const here = fs.mkdtempSync(path.join(os.tmpdir(), "retake-fr-"));
  const home = path.join(here, "home-Retake");
  assert.equal(isWorkspace(here), false);
  assert.equal(workspaceFor(here, home), home);
  fs.mkdirSync(path.join(here, "watch"));
  assert.equal(workspaceFor(here, home), here);
  fs.rmSync(here, { recursive: true, force: true });
});

test("the window opens at Add an app, with the address when there is one", () => {
  assert.equal(addAppPath(null), "/watch/add");
  assert.equal(addAppPath("https://a.example/"), "/watch/add?url=https%3A%2F%2Fa.example%2F");
  assert.equal(viaNpx({ npm_command: "exec" }), true);
  assert.equal(viaNpx({ npm_command: "run-script" }), false);
  assert.equal(viaNpx({}), false);
});

test("a test run never counts as the front door, however it was started", () => {
  assert.deepEqual(frontDoorLine(["node", "retake"], { npm_command: "exec" }), { address: null });
  assert.deepEqual(frontDoorLine(["node", "retake", "https://a.example/"], {}), { address: "https://a.example/" });
  for (const ctx of ["child", "child-v8"]) {
    assert.equal(viaNpx({ npm_command: "exec", NODE_TEST_CONTEXT: ctx }), false);
    assert.equal(frontDoorLine(["node", "retake"], { npm_command: "exec", NODE_TEST_CONTEXT: ctx }), null);
    assert.equal(frontDoorLine(["node", "retake", "https://a.example/"], { NODE_TEST_CONTEXT: ctx }), null);
  }
});

test("`retake` with nothing, from a test under npx, prints the help and opens no window", async () => {
  // A free port for the window it must NOT open.
  const port = await new Promise<number>((done) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as net.AddressInfo).port; s.close(() => done(p)); }); });
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "retake-fr-home-"));
  const tsx = path.resolve("node_modules/.bin/tsx");
  const env = { ...process.env, npm_command: "exec", HOME: home, RETAKE_PORT: String(port), RETAKE_NO_UPDATE: "1", RETAKE_MODEL: "none" };
  assert.ok((env as NodeJS.ProcessEnv).NODE_TEST_CONTEXT, "node --test sets this for the test and all it starts");
  for (const args of [[], ["https://app.example.com"]]) {
    const r = spawnSync(tsx, [path.resolve("src/cli.ts"), ...args], { cwd: home, env, encoding: "utf8", timeout: 60_000 });
    assert.notEqual(r.signal, "SIGTERM", "it returned on its own, with no window to keep open");
    assert.doesNotMatch(r.stdout + r.stderr, /Retake is open at/);
    assert.equal(fs.existsSync(path.join(home, "Retake")), false, "no workspace was made");
  }
  const free = await new Promise<boolean>((done) => { const s = net.createServer().once("error", () => done(false)).listen(port, "127.0.0.1", () => s.close(() => done(true))); });
  assert.ok(free, "nothing is listening where the window would be");
  fs.rmSync(home, { recursive: true, force: true });
});

test("a first run makes the workspace quietly and opens the window it started", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "retake-fr-"));
  const cwd = path.join(tmp, "somewhere"), home = path.join(tmp, "Retake");
  fs.mkdirSync(cwd);
  const said: string[] = [];
  let inited = "";
  // A stand-in window: answers like Retake's for a moment, then closes.
  const fake = `const port=+process.argv[process.argv.indexOf("--port")+1];require("http").createServer((q,r)=>{r.setHeader("x-retake-version","test");r.end("ok")}).listen(port,"127.0.0.1");setTimeout(()=>process.exit(0),1500);`;
  process.env.RETAKE_NO_OPEN = "1";
  await firstRun("https://app.example.com/", {
    init: (root) => { inited = root; },
    cli: { command: process.execPath, args: ["-e", fake, "--"] },
    browser: { present: () => true, install: () => true },
    say: (l) => said.push(l),
    port: 47310 + Math.floor(Math.random() * 500),
  }, cwd, home);
  assert.equal(inited, home, "the workspace is made in the decided place");
  assert.ok(fs.existsSync(path.join(home, "watch")));
  assert.match(said[0], /^Retake is open at http:\/\/localhost:\d+\/watch\/add\?url=https%3A%2F%2Fapp\.example\.com%2F$/);
  assert.match(said[1], /Your workspace is .*Retake\./);
  assert.equal(said.length, 2, "nothing else is said");
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("a first run with no browser fetches only the one recording needs, and says its size once", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "retake-fr-"));
  const said: string[] = [];
  let installs = 0;
  process.env.RETAKE_NO_OPEN = "1";
  const fake = `const port=+process.argv[process.argv.indexOf("--port")+1];require("http").createServer((q,r)=>{r.setHeader("x-retake-version","test");r.end("ok")}).listen(port,"127.0.0.1");setTimeout(()=>process.exit(0),800);`;
  await firstRun(null, {
    init: () => {},
    cli: { command: process.execPath, args: ["-e", fake, "--"] },
    browser: { present: () => false, install: () => { installs++; return true; } },
    say: (l) => said.push(l),
    port: 47820 + Math.floor(Math.random() * 100),
  }, path.join(tmp, "x"), path.join(tmp, "Retake"));
  assert.equal(installs, 1);
  assert.equal(said[0], "Getting the browser Retake records with: a one-time download of about 100 MB (220 MB on disk). It takes a minute or so. The window opens when it is done.");
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("a failed first download says what to do in plain words, with no other command", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "retake-fr-"));
  await assert.rejects(firstRun(null, {
    init: () => {}, cli: { command: process.execPath, args: [] },
    browser: { present: () => false, install: () => false }, say: () => {},
  }, path.join(tmp, "x"), path.join(tmp, "Retake")), /^Error: Retake could not download its browser\. Check the internet connection, then run the same command again\.$/);
  fs.rmSync(tmp, { recursive: true, force: true });
});
