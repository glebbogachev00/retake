/** What a first-time person's agent hit, each pinned: the window outlives the agent's session and is
    reused, the agent can be let run Retake without a prompt per command (only when asked, and undone
    exactly), a journey to start from, names cut at a word, a failure in plain words with the rest of
    the test said as not run, and a share from a drifted shell. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { execFile, spawnSync } from "node:child_process";
import { AGENT_RULES, allowAgent } from "../src/allow-agent.js";
import { cutAtWord, renderReport, slugify } from "../src/watch/session.js";
import { writeSkeleton } from "../src/watch/skeleton.js";
import { runJourney } from "../src/watch/journeys.js";

const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const cli = path.resolve("dist/cli.js");
const freePort = () => new Promise<number>((ok, no) => { const s = net.createServer().once("error", no).listen(0, "127.0.0.1", () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(p)); }); });

test("--allow-agent adds only Retake's rules, keeps the rest of the file, says what it added, and off takes exactly those out", () => {
  const project = tmp("retake-allow-");
  fs.mkdirSync(path.join(project, ".claude"));
  const file = path.join(project, ".claude", "settings.local.json");
  fs.writeFileSync(file, JSON.stringify({ permissions: { allow: ["Bash(npm test)"], deny: ["Bash(rm:*)"] }, model: "x" }));
  const on = allowAgent(project, true);
  assert.deepEqual(on.added, AGENT_RULES);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { permissions: { allow: ["Bash(npm test)", ...AGENT_RULES], deny: ["Bash(rm:*)"] }, model: "x" });
  assert.deepEqual(allowAgent(project, true).added, [], "twice is once");
  const off = allowAgent(project, false);
  assert.deepEqual(off.removed, AGENT_RULES);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { permissions: { allow: ["Bash(npm test)"], deny: ["Bash(rm:*)"] }, model: "x" });
  // From the command, in a project with no settings yet; off, and nothing else of the person's is touched.
  const fresh = tmp("retake-allow-cli-");
  const env = { ...process.env, CLAUDE_PROJECT_DIR: fresh };
  const r = spawnSync(process.execPath, [cli, "install", "--allow-agent", "off"], { cwd: fresh, env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /nothing of Retake's was in/);
  assert.ok(!fs.existsSync(path.join(fresh, "demos")), "off only takes the rules out");
});

test("names are cut at a word, never mid-word and never on a dash", () => {
  assert.equal(slugify("Invoice – $30 partial payment survives Undo and Reopen"), "invoice-30-partial-payment-survives-undo-and");
  assert.equal(cutAtWord("watch-invoice-30-partial-payment-survives-undo-and-reo-20270101-2314", 64), "watch-invoice-30-partial-payment-survives-undo-and-reo-20270101");
  assert.equal(cutAtWord("short-", 64), "short");
});

test("report.md: a failure in plain words with the tool's own after it, and the steps that did not run said as not run", () => {
  const md = renderReport({ id: "s", title: "Invoice", startedAt: new Date(2027, 0, 1).toISOString(), endedAt: null, video: null, notRun: [{ n: 6, intent: "Mark as paid again" }, { n: 7, intent: "Reopen" }] },
    [{ n: 5, scenario: null, intent: "Undo", expect: "$70.00 outstanding", result: "fail", note: "page.waitForFunction: Timeout 15000ms exceeded.", startedAt: "", endedAt: null, t: 0, tEnd: null, url: "", screenshot: null } as never], []);
  assert.match(md, /- fail: Undo — expected: \$70\.00 outstanding — What this step waits for didn’t appear within 15 seconds\. \(page\.waitForFunction: Timeout 15000ms exceeded\.\)/);
  assert.match(md, /## Not run\n\nStep 5 failed, so these steps did not run\. They are not checked this time:\n\n- not run: Mark as paid again\n- not run: Reopen/);
});

test("`retake watch new` writes a journey that runs as it is, and is listed in watch --help", { timeout: 120_000 }, async () => {
  const server = http.createServer((_, res) => { res.setHeader("content-type", "text/html"); res.end("<!doctype html><title>x</title><h1>Hello</h1>"); });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => ok()));
  const url = `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`;
  const root = tmp("retake-new-");
  try {
    const file = writeSkeleton(root, "create-invoice", url);
    assert.equal(file, path.join(root, "watch", "create-invoice.mjs"));
    const src = fs.readFileSync(file, "utf8");
    for (const part of ["export const url", "export const changesData", "export const makes", "signIn", "w.step(", "w.result(", "w.beat()", "w.mask(", "w.ignore(", "retake watch run create-invoice"]) assert.ok(src.includes(part), part);
    // The two slips that made a first user's first run fail on a working app, or "changed" on every rerun.
    assert.match(src, /innerText keeps the gaps/, "a row is read as a person reads it, not with its cells run together");
    assert.match(src, /never by a value that changes every run/);
    assert.throws(() => writeSkeleton(root, "create-invoice", url), /already there/);
    // Its first line is what the window shows on the test's card: a sentence, never a command.
    const { aboutOf } = await import("../src/ui/watch-routes.js");
    assert.equal(aboutOf(file), "Checks create invoice from start to end.");
    const r = await runJourney({ root, name: "create-invoice", file, out: path.join(root, "outputs"), ui: false });
    assert.equal(r.status, "unchanged", r.error ?? "");
    const help = spawnSync(process.execPath, [cli, "watch", "--help"], { encoding: "utf8" }).stdout;
    assert.match(help, /^ {2}new <name> <url>/m);
    // A journey that changes data: skipped until the person's word, then run with it.
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("export const changesData = false;", "export const changesData = true;"));
    const env = { ...process.env, RETAKE_NO_UPDATE: "1", RETAKE_NO_NOTIFY: "1", RETAKE_NO_OPEN: "1" };
    // Not spawnSync: the app answers from this process, so it must keep running while the command does.
    const run = (args: string[]) => new Promise<{ status: number | null; stdout: string; stderr: string }>((ok) => { const c = execFile(process.execPath, [cli, ...args], { cwd: root, env, timeout: 90_000 }, (e, stdout, stderr) => ok({ status: e ? (typeof e.code === "number" ? e.code : 1) : 0, stdout, stderr })); void c; });
    const skipped = await run(["watch", "run", "create-invoice"]);
    assert.match(skipped.stdout, /skipped: it changes data, and 127\.0\.0\.1:\d+ is not marked as a test space/);
    assert.match(skipped.stdout, /If the person already said this app is a test space .* run it again with --test-space\. Never decide it yourself\./);
    const ran = await run(["watch", "run", "create-invoice", "--test-space"]);
    assert.doesNotMatch(ran.stdout, /skipped/, ran.stdout + ran.stderr);
    assert.equal(ran.status, 0, ran.stdout + ran.stderr);
  } finally { server.close(); }
});

test("`retake demo new` writes a demo that validates and dry-runs as it is", { timeout: 120_000 }, async () => {
  const server = http.createServer((_, res) => { res.setHeader("content-type", "text/html"); res.end("<!doctype html><title>x</title><h1>Hello</h1>"); });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => ok()));
  const url = `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`;
  const root = tmp("retake-demo-new-");
  try {
    const { writeDemoSkeleton } = await import("../src/demo-skeleton.js");
    const file = writeDemoSkeleton(root, "First invoice", url);
    assert.equal(file, path.join(root, "demos", "first-invoice.yaml"));
    assert.throws(() => writeDemoSkeleton(root, "first-invoice", url), /already there/);
    const { loadManifest } = await import("../src/manifest.js");
    const { manifest } = loadManifest(file);
    const { dryRun } = await import("../src/dryrun.js");
    const r = await dryRun(manifest, path.dirname(file), () => {}, { outRoot: path.join(root, "outputs") });
    assert.equal(r.ok, true, r.lines.join("\n"));
  } finally { server.close(); }
});

test("a share from a shell that drifted out of the workspace finds the workspace", () => {
  const root = tmp("retake-drift-");
  fs.mkdirSync(path.join(root, "watch", "sub"), { recursive: true });
  const r = spawnSync(process.execPath, [cli, "watch", "share", "nothing-by-this-name"], { cwd: path.join(root, "watch", "sub"), encoding: "utf8" });
  // From inside it, the workspace is the folder above that holds watch/: the answer is about the journey, not the folder.
  assert.doesNotMatch(r.stdout + r.stderr, /this folder has no watch/);
});

test("`retake ui` starts the window on its own, a second one reuses it, and --stop closes it", { timeout: 60_000 }, async () => {
  const root = tmp("retake-ui-");
  fs.mkdirSync(path.join(root, "demos"));
  const port = await freePort();
  const env = { ...process.env, RETAKE_ROOT: root, RETAKE_WINDOW_IN_TEST: "1", RETAKE_NO_OPEN: "1", RETAKE_NO_UPDATE: "1", RETAKE_NO_NOTIFY: "1" };
  const first = spawnSync(process.execPath, [cli, "ui", "--detach", "--port", String(port)], { cwd: root, env, encoding: "utf8", timeout: 40_000 });
  try {
    assert.equal(first.status, 0, first.stdout + first.stderr);
    assert.match(first.stdout, new RegExp(`retake ui → http://localhost:${port}\\n`));
    assert.match(first.stdout, /keeps running on its own/);
    const w = JSON.parse(fs.readFileSync(path.join(root, ".retake", "window.json"), "utf8"));
    assert.equal(w.port, port, "the window recorded its port");
    const again = spawnSync(process.execPath, [cli, "ui", "--detach"], { cwd: root, env, encoding: "utf8", timeout: 20_000 });
    assert.match(again.stdout, new RegExp(`retake ui → http://localhost:${port} \\(already running for this workspace\\)`));
  } finally {
    const stop = spawnSync(process.execPath, [cli, "ui", "--stop"], { cwd: root, env, encoding: "utf8" });
    assert.match(stop.stdout, /closed/);
  }
});
