/**
 * Retake keeps itself up to date (src/update.ts, src/update-clone.ts,
 * src/update-health.ts).
 *
 * On the owner's own Mac every agent ran a Retake seven versions old for
 * weeks: the command was an npm link to an old clone, the MCP server pointed
 * at that clone, the skill was from August, and a shell alias named retake
 * shadowed the command. Nobody noticed. These pin down each part of the fix,
 * against a fake registry on a local port, fake npm and claude commands, and
 * temporary folders: nothing here touches a real global install, the real
 * ~/.claude.json, or a real shell rc file.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), `retake-up-${p}-`));
// Every state write in this file goes to a folder of its own, never ~/.config/retake.
const STATE = tmp("state");
process.env.RETAKE_STATE_DIR = STATE;
delete process.env.RETAKE_NO_UPDATE;
delete process.env.CI;

const { busyRuns, markBusy } = await import("../src/busy.js");
const U = await import("../src/update.js");
const { updateClone } = await import("../src/update-clone.js");
const Hl = await import("../src/update-health.js");
const { VERSION, PKG_ROOT } = await import("../src/paths.js");

const fresh = () => tmp("s");

/** Listen on the first free port of ours (4401-4408): another process may hold one for a moment. */
async function listenOurs(server: http.Server): Promise<number> {
  for (let port = 4401; port <= 4408; port++) {
    const ok = await new Promise<boolean>((done) => {
      server.once("error", () => done(false));
      server.listen(port, "127.0.0.1", () => done(true));
    });
    if (ok) return port;
  }
  throw new Error("ports 4401-4408 are all taken");
}

/** A registry that answers like npm's, on a port of ours, counting the asks. */
async function fakeRegistry(_port: number, doc: () => object) {
  const asks: { url: string; headers: http.IncomingHttpHeaders }[] = [];
  const server = http.createServer((q, r) => {
    asks.push({ url: q.url ?? "", headers: q.headers });
    r.writeHead(200, { "content-type": "application/json" });
    r.end(JSON.stringify(doc()));
  });
  const port = await listenOurs(server);
  return { url: `http://127.0.0.1:${port}`, asks, close: () => new Promise<void>((ok) => server.close(() => ok())) };
}
const released = (...v: string[]) => ({ "dist-tags": { latest: v.at(-1) }, versions: Object.fromEntries(v.map((x) => [x, {}])) });

// ---------- the daily check ----------

test("the check is due at most once a day, and the one request says nothing about the person", async () => {
  const reg = await fakeRegistry(4401, () => released("0.1.0", "9.0.0"));
  try {
    const dir = fresh();
    const install = { kind: "npx" } as const;
    const t0 = Date.parse("2026-12-29T10:00:00Z");
    assert.equal(await U.checkNow({ dir, install, version: "0.1.0", registry: reg.url, now: () => t0 }), "newer");
    assert.equal(reg.asks.length, 1);
    assert.equal(U.readState(dir).latest, "9.0.0");
    // Asked again an hour later, and then 23 hours later: not again.
    for (const h of [1, 23]) await U.checkNow({ dir, install, version: "0.1.0", registry: reg.url, now: () => t0 + h * 3600_000 });
    assert.equal(reg.asks.length, 1, "checked once a day, not once a command");
    assert.equal(U.due(U.readState(dir), install, "0.1.0", t0 + 23 * 3600_000).check, false);
    await U.checkNow({ dir, install, version: "0.1.0", registry: reg.url, now: () => t0 + 25 * 3600_000 });
    assert.equal(reg.asks.length, 2, "a day later it asks again");
    // The request: the package's name and nothing else. No query, no identifiers.
    for (const a of reg.asks) {
      assert.equal(a.url, "/retake-demos");
      for (const h of Object.keys(a.headers)) assert.ok(!/cookie|authorization|x-|referer/i.test(h), `sent ${h}`);
    }
  } finally { await reg.close(); }
});

test("offline, the check stays quiet and fast, and still counts as the day's check", async () => {
  const dir = fresh();
  const t = Date.now();
  // Port 4409 has nothing listening.
  assert.equal(await U.checkNow({ dir, install: { kind: "npx" }, version: "0.1.0", registry: "http://127.0.0.1:4409" }), "offline");
  assert.ok(Date.now() - t < 5000);
  assert.ok(U.readState(dir).checkedAt, "an offline machine is not asked again on every command");
});

test("RETAKE_NO_UPDATE and CI turn it off; a run never starts a check", () => {
  assert.equal(U.updatesOff({ RETAKE_NO_UPDATE: "1" }), "asked");
  assert.equal(U.updatesOff({ CI: "true" }), "ci");
  assert.equal(U.updatesOff({ CI: "false" }), null);
  assert.equal(U.updatesOff({}), null);
  const dir = fresh();
  const install = { kind: "global", prefix: "/nowhere" } as const;
  assert.equal(U.maybeCheckLater({ dir, install, env: { ...process.env, RETAKE_NO_UPDATE: "1" } }), false);
  assert.equal(U.maybeCheckLater({ dir, install, env: { ...process.env, CI: "1" } }), false);
  for (const argv of [["node", "retake", "demo", "run", "demos/a.yaml"], ["node", "retake", "watch", "run", "all"], ["node", "retake", "render", "outputs/a"]]) {
    assert.equal(U.isRunCommand(argv), true, argv.join(" "));
    assert.equal(U.maybeCheckLater({ dir, install, argv }), false, argv.join(" "));
  }
  assert.equal(U.isRunCommand(["node", "retake", "doctor"]), false);
  // Checked an hour ago: nothing to start.
  U.writeState(dir, { checkedAt: new Date(Date.now() - 3600_000).toISOString() });
  assert.equal(U.maybeCheckLater({ dir, install: { kind: "npx" }, argv: ["node", "retake", "doctor"] }), false);
});

// ---------- never under a run ----------

test("an update waits while anything records or runs, anywhere on this computer", async () => {
  const dir = fresh();
  let npmRan = false;
  const release = markBusy("recording", dir);
  try {
    assert.deepEqual(busyRuns(dir), [process.pid]);
    assert.equal(await U.checkNow({ dir, install: { kind: "global", prefix: "/nowhere" }, version: "0.1.0", registry: "http://127.0.0.1:4409" }), "busy");
    assert.equal(U.readState(dir).checkedAt, undefined, "not even the check runs during a run");
    const r = await U.installGlobal("/nowhere", "9.0.0", { dir, version: "0.1.0", npm: "/bin/false", afterInstall: () => { npmRan = true; } });
    assert.equal(r.ok, false);
    assert.equal(r.busy, true);
    assert.equal(npmRan, false);
    assert.equal(U.maybeCheckLater({ dir, install: { kind: "global", prefix: "/nowhere" }, argv: ["node", "retake", "doctor"] }), false);
  } finally { release(); }
  assert.deepEqual(busyRuns(dir), [], "the mark goes when the run ends");
  // A mark left by a process that is gone counts for nothing.
  const dead = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout;
  fs.mkdirSync(path.join(dir, "busy"), { recursive: true });
  fs.writeFileSync(path.join(dir, "busy", dead), "{}");
  assert.deepEqual(busyRuns(dir), []);
  assert.equal(fs.existsSync(path.join(dir, "busy", dead)), false, "and it is cleared");
});

test("a recording's lock marks the run busy until it is released", async () => {
  const { acquireLock, releaseLock } = await import("../src/record.js");
  const out = tmp("out");
  acquireLock(out);
  assert.ok(busyRuns(STATE).includes(process.pid));
  releaseLock(out);
  assert.ok(!busyRuns(STATE).includes(process.pid));
});

// ---------- how it was installed ----------

test("the install kind is read from where Retake sits: global, npx, a clone or an npm link to one, or a project's", () => {
  const t = tmp("kinds");
  const mk = (p: string) => { fs.mkdirSync(p, { recursive: true }); fs.writeFileSync(path.join(p, "package.json"), '{"version":"1.0.0"}'); return p; };
  // npm install -g: <prefix>/lib/node_modules/retake-demos, the command in <prefix>/bin.
  const prefix = path.join(t, "prefix");
  const g = mk(path.join(prefix, "lib", "node_modules", "retake-demos"));
  fs.mkdirSync(path.join(prefix, "bin"));
  fs.symlinkSync(path.join(g, "dist", "cli.js"), path.join(prefix, "bin", "retake"));
  assert.deepEqual(U.installKind(g, "darwin"), { kind: "global", prefix });
  assert.equal(U.globalPackageDir(prefix, "darwin"), g);
  // npx: npm's own cache.
  assert.deepEqual(U.installKind(mk(path.join(t, "cache", "_npx", "ab12", "node_modules", "retake-demos")), "darwin"), { kind: "npx" });
  // A clone, and an npm link to it (node runs the link's real path).
  const clone = mk(path.join(t, "Retake"));
  fs.mkdirSync(path.join(clone, ".git"));
  assert.deepEqual(U.installKind(clone, "darwin"), { kind: "clone", dir: clone });
  const linked = path.join(t, "prefix2", "lib", "node_modules", "retake-demos");
  fs.mkdirSync(path.dirname(linked), { recursive: true });
  fs.symlinkSync(clone, linked);
  assert.deepEqual(U.installKind(fs.realpathSync(linked), "darwin"), { kind: "clone", dir: fs.realpathSync(clone) });
  // A worktree's .git is a file, and it is still a clone.
  const wt = mk(path.join(t, "Retake-wt"));
  fs.writeFileSync(path.join(wt, ".git"), "gitdir: elsewhere\n");
  assert.equal(U.installKind(wt, "darwin").kind, "clone");
  // A dependency of somebody's project: not ours to update.
  assert.deepEqual(U.installKind(mk(path.join(t, "app", "node_modules", "retake-demos")), "darwin"), { kind: "other" });
  // This checkout itself is a clone.
  assert.equal(U.installKind().kind, "clone");
});

// ---------- the global update ----------

/** A stand-in npm: records its arguments, and installs (writes the version) or fails as told. */
function fakeNpm(dir: string, behaviour: "ok" | "eacces" | "offline") {
  const log = path.join(dir, "npm-args.json");
  const f = path.join(dir, "npm");
  fs.writeFileSync(f, `#!${process.execPath}
const fs = require("fs"), path = require("path");
const a = process.argv.slice(2);
fs.writeFileSync(${JSON.stringify(log)}, JSON.stringify(a));
const b = ${JSON.stringify(behaviour)};
if (b === "eacces") { console.error("npm error code EACCES\\nnpm error syscall mkdir\\nnpm error Error: EACCES: permission denied, mkdir '/usr/local/lib/node_modules/retake-demos'"); process.exit(243); }
if (b === "offline") { console.error("npm error code ENOTFOUND\\nnpm error network request to https://registry.npmjs.org/retake-demos failed"); process.exit(1); }
const prefix = a[a.indexOf("--prefix") + 1], v = a[2].split("@").pop();
const d = path.join(prefix, "lib", "node_modules", "retake-demos");
fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(d, "package.json"), JSON.stringify({ name: "retake-demos", version: v }));
`, { mode: 0o755 });
  return { npm: f, args: () => JSON.parse(fs.readFileSync(log, "utf8")) as string[] };
}

test("a global install updates itself with npm, the way it was installed, and says so once", async () => {
  if (process.platform === "win32") return;
  const reg = await fakeRegistry(4402, () => released("1.0.0", "1.1.0", "1.2.0"));
  try {
    const dir = fresh(), t = tmp("global"), prefix = path.join(t, "prefix");
    const npm = fakeNpm(t, "ok");
    let after = "";
    const r = await U.checkNow({ dir, install: { kind: "global", prefix }, version: "1.0.0", registry: reg.url, npm: npm.npm, afterInstall: (p) => { after = p; } });
    assert.equal(r, "updated");
    const args = npm.args();
    assert.deepEqual(args.slice(0, 5), ["install", "-g", "retake-demos@1.2.0", "--prefix", prefix], "the same package, globally, into the same prefix");
    assert.ok(args.includes("--registry") && args.includes(reg.url));
    assert.equal(U.readState(dir).updated?.to, "1.2.0");
    assert.equal(after, path.join(prefix, "lib", "node_modules", "retake-demos"), "the new Retake brings its own agent side in step");
    // The next command, now 1.2.0, says it once, with the headline and where to read more.
    const root = tmp("root");
    fs.mkdirSync(path.join(root, "site"));
    fs.writeFileSync(path.join(root, "site", "releases.json"), JSON.stringify({ releases: [{ version: "1.2.0", headline: "Retake keeps itself up to date" }] }));
    const line = U.cliNotice(dir, "1.2.0", root);
    assert.equal(line, `Retake updated to 1.2.0 · Retake keeps itself up to date. What's new: ${U.WHATS_NEW}`);
    assert.equal(U.cliNotice(dir, "1.2.0", root), null, "once");
  } finally { await reg.close(); }
});

test("an update that can't run says plainly why, and waits a day before trying by itself again", async () => {
  if (process.platform === "win32") return;
  const dir = fresh(), t = tmp("fail");
  const r = await U.installGlobal("/usr/local", "1.2.0", { dir, version: "1.0.0", npm: fakeNpm(t, "eacces").npm });
  assert.equal(r.ok, false);
  assert.equal(r.why, "this computer doesn't let Retake write to /usr/local");
  const s = U.readState(dir);
  assert.equal(s.failed?.to, "1.2.0");
  s.latest = "1.2.0";
  assert.equal(U.due(s, { kind: "global", prefix: "/usr/local" }, "1.0.0").install, false, "not retried on every command");
  assert.equal(U.due(s, { kind: "global", prefix: "/usr/local" }, "1.0.0", Date.now() + 25 * 3600_000).install, true);
  const off = await U.installGlobal("/usr/local", "1.2.0", { dir, version: "1.0.0", npm: fakeNpm(tmp("off"), "offline").npm });
  assert.equal(off.why, "it couldn't reach the npm registry; check the internet connection");
  assert.equal(U.plainWhy("", "/p", true), "the update took longer than ten minutes and was stopped");
  assert.equal(U.plainWhy("npm error code ENOSPC", "/p"), "there isn't enough free disk space");
});

test("a command says 'updated' once, and a fresh install says nothing", () => {
  const dir = fresh();
  assert.equal(U.cliNotice(dir, "1.0.0"), null, "first run: nothing to announce");
  assert.equal(U.cliNotice(dir, "1.0.0"), null);
  const line = U.cliNotice(dir, "1.1.0");
  assert.match(line ?? "", /^Retake updated to 1\.1\.0\. What's new: https:\/\//);
  assert.equal(U.cliNotice(dir, "1.1.0"), null);
});

test("versions compare the ordinary way, and 'behind' counts released versions", () => {
  assert.ok(U.newer("0.10.0", "0.9.9"));
  assert.ok(U.newer("1.0.0", "1.0.0-rc.1"));
  assert.ok(!U.newer("0.22.0", "0.22.0"));
  assert.equal(U.updatesBehind("0.15.0", ["0.14.3", "0.16.0", "0.17.0", "0.18.0", "0.21.0", "0.22.0", "0.23.0-rc.1"], "0.22.0"), 5);
});

// ---------- a developer's copy ----------

const git = (cwd: string, ...a: string[]) => {
  const r = spawnSync("git", a, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
/** An upstream with one release, a clone of it, and a second release upstream. */
function twoReleases(more: (work: string) => void = () => {}) {
  const t = tmp("clone");
  const up = path.join(t, "up.git"), work = path.join(t, "work"), mine = path.join(t, "mine");
  git(t, "init", "-q", "--bare", "-b", "main", up);
  git(t, "clone", "-q", up, work);
  const pkg = (v: string) => JSON.stringify({ name: "retake-demos", version: v, scripts: { build: "node -e \"require('fs').writeFileSync('built.txt', require('./package.json').version)\"" } }, null, 2) + "\n";
  fs.writeFileSync(path.join(work, "package.json"), pkg("1.0.0"));
  fs.writeFileSync(path.join(work, "README.md"), "one\n");
  fs.writeFileSync(path.join(work, ".gitignore"), "built.txt\nsecret.txt\n");
  git(work, "add", "-A"); git(work, "commit", "-qm", "1.0.0"); git(work, "push", "-q", "origin", "main");
  git(t, "clone", "-q", up, mine);
  // The release after: a new version, README changed, a new file.
  fs.writeFileSync(path.join(work, "README.md"), "two\n");
  fs.writeFileSync(path.join(work, "NEW.md"), "new\n");
  more(work);
  git(work, "add", "-A"); git(work, "commit", "-qm", "1.1.0"); git(work, "push", "-q", "origin", "main");
  return { mine, head: () => git(mine, "rev-parse", "HEAD") };
}
// package.json changes between the releases in real life; here only `build` runs, so the version moves in a file of its own.
const sameDeps = (work: string) => fs.writeFileSync(path.join(work, "VERSION"), "1.1.0\n");

test("a clone fast-forwards and rebuilds when nothing of the person's is in the way, and keeps their own edits", async () => {
  const { mine, head } = twoReleases(sameDeps);
  fs.writeFileSync(path.join(mine, ".gitignore"), "built.txt\nsecret.txt\nmine.txt\n");   // a local edit the update doesn't touch
  const before = head();
  const r = await updateClone(mine, { stateDir: fresh() });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.notEqual(head(), before);
  assert.equal(fs.readFileSync(path.join(mine, "README.md"), "utf8"), "two\n");
  assert.equal(fs.readFileSync(path.join(mine, "built.txt"), "utf8"), "1.0.0", "rebuilt after the fast-forward");
  assert.match(fs.readFileSync(path.join(mine, ".gitignore"), "utf8"), /mine\.txt/, "their own change is still there");
});

test("a clone with a local change to a file the update changes is left alone, and says which file", async () => {
  const { mine, head } = twoReleases(sameDeps);
  fs.writeFileSync(path.join(mine, "README.md"), "my own words\n");
  const before = head();
  const r = await updateClone(mine, { stateDir: fresh() });
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.why : "", /You have changes of your own in README\.md, and the update changes that file too/);
  assert.equal(head(), before);
  assert.equal(fs.readFileSync(path.join(mine, "README.md"), "utf8"), "my own words\n");
});

test("a clone with an untracked or ignored file where the update adds one is left alone", async () => {
  for (const name of ["NEW.md", "secret.txt"]) {
    const { mine, head } = twoReleases((w) => { sameDeps(w); if (name === "secret.txt") { fs.writeFileSync(path.join(w, ".gitignore"), "built.txt\n"); fs.writeFileSync(path.join(w, "secret.txt"), "theirs\n"); } });
    fs.writeFileSync(path.join(mine, name), "mine, not committed\n");
    const before = head();
    const r = await updateClone(mine, { stateDir: fresh() });
    assert.equal(r.ok, false, name);
    assert.match(!r.ok ? r.why : "", new RegExp(`${name.replace(".", "\\.")} is in this folder but not part of the copy`), name);
    assert.equal(head(), before);
    assert.equal(fs.readFileSync(path.join(mine, name), "utf8"), "mine, not committed\n", `${name} kept`);
  }
});

test("a clone with commits of its own, or not on a branch, or a run going, is never moved", async () => {
  {
    const { mine, head } = twoReleases(sameDeps);
    fs.writeFileSync(path.join(mine, "LOCAL.md"), "x\n");
    git(mine, "add", "-A"); git(mine, "commit", "-qm", "mine");
    const before = head();
    const r = await updateClone(mine, { stateDir: fresh() });
    assert.match(!r.ok ? r.why : "", /This copy has 1 commit of its own that origin\/main doesn't have/);
    assert.equal(head(), before);
  }
  {
    const { mine, head } = twoReleases(sameDeps);
    git(mine, "checkout", "-q", "--detach");
    const r = await updateClone(mine, { stateDir: fresh() });
    assert.match(!r.ok ? r.why : "", /isn't on a branch/);
    assert.ok(head());
  }
  {
    const { mine, head } = twoReleases(sameDeps);
    const dir = fresh();
    const release = markBusy("recording", dir);
    const before = head();
    const r = await updateClone(mine, { stateDir: dir });
    release();
    assert.match(!r.ok ? r.why : "", /A recording or a run is going/);
    assert.equal(head(), before);
  }
});

// ---------- the agent side ----------

test("the MCP tools say once that Retake was updated, and the server reports its own version", () => {
  assert.equal(U.mcpVersionNote("0.22.0", "0.23.0"), "Retake was updated; restart this agent session to use the new tools.");
  assert.equal(U.mcpVersionNote("0.23.0", "0.23.0"), null);
  assert.equal(U.mcpVersionNote("0.23.0", null), null);
  const src = fs.readFileSync("src/operator/tools.ts", "utf8");
  assert.match(src, /new McpServer\(\{ name: "retake", version: VERSION \}, \{ instructions: mcpInstructions\(\) \}\)/);
  assert.match(src, /mcpVersionNote\(VERSION, versionAt\(PKG_ROOT\)\)/, "compared with the version on disk at each call, not at start");
  assert.match(src, /if \(updated\) \{ staleTold = true;/, "once");
});

/** A stand-in `claude` that keeps its MCP config in a file of ours. */
function fakeClaude(dir: string, config: string) {
  const f = path.join(dir, "claude");
  fs.writeFileSync(f, `#!${process.execPath}
const fs = require("fs"); const a = process.argv.slice(2);
const d = JSON.parse(fs.readFileSync(${JSON.stringify(config)}, "utf8"));
if (a[0] === "mcp" && a[1] === "remove") { delete (d.mcpServers || {})[a[2]]; }
if (a[0] === "mcp" && a[1] === "add-json") { d.mcpServers = d.mcpServers || {}; d.mcpServers[a[2]] = JSON.parse(a[3]); }
fs.writeFileSync(${JSON.stringify(config)}, JSON.stringify(d));
`, { mode: 0o755 });
  return f;
}

test("after an update the agent side is brought in step: a gone MCP path re-pointed, an old skill refreshed, another Retake left to the person", () => {
  if (process.platform === "win32") return;
  const home = tmp("home"), t = tmp("cfg");
  const config = path.join(home, ".claude.json");
  // Registered at a Retake that is gone, with the person's own workspace in its env.
  fs.writeFileSync(config, JSON.stringify({ mcpServers: { retake: { command: process.execPath, args: [path.join(t, "gone", "dist", "operator", "tools.js")], env: { RETAKE_ROOT: "/their/workspace", RETAKE_UI: "http://localhost:4310" } } } }));
  fs.mkdirSync(path.dirname(Hl.skillFile(home)), { recursive: true });
  fs.writeFileSync(Hl.skillFile(home), "the skill from August\n");
  const claude = fakeClaude(t, config);
  const dir = fresh();
  assert.equal(Hl.mcpCheck({ file: config }).state, "missing");
  assert.equal(Hl.skillCheck(home), "old");
  const did = Hl.bringAgentSideInStep({ home, file: config, claude, dir, version: "9.9.9" });
  assert.deepEqual(did, ["skill refreshed", "tools re-registered"]);
  assert.equal(Hl.skillCheck(home), "same");
  const now = Hl.registeredRetake(config)!;
  assert.equal(Hl.mcpCheck({ file: config }).state, "same");
  assert.deepEqual(now.env, { RETAKE_ROOT: "/their/workspace", RETAKE_UI: "http://localhost:4310" }, "their workspace and window kept");
  assert.equal(U.readState(dir).agentSide, "9.9.9");
  // Pointing at another Retake that still exists: said, and left for the person to press.
  const other = path.join(t, "Retake");
  fs.mkdirSync(path.join(other, "dist", "operator"), { recursive: true });
  fs.writeFileSync(path.join(other, "package.json"), '{"version":"0.15.0"}');
  fs.writeFileSync(path.join(other, "dist", "operator", "tools.js"), "");
  fs.writeFileSync(config, JSON.stringify({ mcpServers: { retake: { command: process.execPath, args: [path.join(other, "dist", "operator", "tools.js")] } } }));
  assert.deepEqual(Hl.mcpCheck({ file: config }), { state: "other", root: other, version: "0.15.0" });
  assert.deepEqual(Hl.bringAgentSideInStep({ home, file: config, claude, dir }), []);
  assert.equal(Hl.registeredRetake(config)!.args[0], path.join(other, "dist", "operator", "tools.js"));
  // A skill never installed stays not installed.
  assert.equal(Hl.skillCheck(tmp("nohome")), "none");
});

// ---------- the shell ----------

test("what `type retake` says is read for zsh, bash and fish", () => {
  assert.deepEqual(Hl.readType("retake is an alias for cd ~/Documents/Retake\n"), { kind: "alias", body: "cd ~/Documents/Retake" });
  assert.deepEqual(Hl.readType("retake is aliased to `cd ~/Documents/Retake'\n"), { kind: "alias", body: "cd ~/Documents/Retake" });
  assert.deepEqual(Hl.readType("retake is a function with definition\n# Defined via `source`\nfunction retake --wraps='cd ~/R' --description 'alias retake=cd ~/R'\n  cd ~/R $argv\nend\n"), { kind: "alias", body: "cd ~/R" });
  assert.deepEqual(Hl.readType("retake is a shell function from /Users/x/.zshrc\n"), { kind: "function" });
  assert.deepEqual(Hl.readType("retake is /Users/x/.npm-global/bin/retake\n"), { kind: "file", path: "/Users/x/.npm-global/bin/retake" });
  assert.deepEqual(Hl.readType("retake is hashed (/usr/local/bin/retake)\n"), { kind: "file", path: "/usr/local/bin/retake" });
  assert.deepEqual(Hl.readType("retake not found\n"), { kind: "none" });
});

test("an alias that shadows retake is found through the person's own interactive shell", { skip: !fs.existsSync("/bin/bash") && "no bash here" }, async () => {
  const home = tmp("bashhome");
  fs.writeFileSync(path.join(home, ".bashrc"), "export X=1\nalias retake='cd ~/Documents/Retake'\n");
  const env = { PATH: process.env.PATH, HOME: home, TERM: "dumb" } as NodeJS.ProcessEnv;
  const sh = await Hl.shellType({ shell: "/bin/bash", env });
  assert.deepEqual(sh, { kind: "alias", body: "cd ~/Documents/Retake" });
  const h = await Hl.health({ home, env, shell: "/bin/bash", file: path.join(home, ".claude.json") });
  assert.equal(h.definition?.file, path.join(home, ".bashrc"));
  assert.equal(h.definition?.line, 2);
  const lines = Hl.healthLines(h, home);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].line, "In your shell, `retake` is an alias for “cd ~/Documents/Retake” (~/.bashrc, line 2), so typing retake never reaches Retake.");
  assert.equal(lines[0].fix, "For the person: press Rename it in the Retake window. A copy of the file is kept first.");
  // Nothing was edited by looking.
  assert.equal(fs.readFileSync(path.join(home, ".bashrc"), "utf8"), "export X=1\nalias retake='cd ~/Documents/Retake'\n");
  // With no alias: nothing to say.
  const plain = tmp("plainhome");
  fs.writeFileSync(path.join(plain, ".bashrc"), "export X=1\n");
  assert.equal((await Hl.shellType({ shell: "/bin/bash", env: { ...env, HOME: plain, PATH: "/usr/bin:/bin" } })).kind, "none");
});

test("renaming the alias keeps a backup, changes only that line, and refuses when the line has changed", () => {
  const home = tmp("rc");
  const rc = path.join(home, ".zshrc");
  fs.writeFileSync(rc, "# mine\nalias retake='cd ~/Documents/Retake'\nalias ll='ls -l'\n", { mode: 0o600 });
  const [d] = Hl.findDefinition(home, {});
  assert.deepEqual({ line: d.line, before: d.before, after: d.after }, { line: 2, before: "alias retake='cd ~/Documents/Retake'", after: "alias cdretake='cd ~/Documents/Retake'" });
  const { backup } = Hl.renameDefinition(d, new Date("2026-12-29T10:11:12Z"));
  assert.equal(path.basename(backup), ".zshrc.retake-backup-20261229-101112");
  assert.equal(fs.readFileSync(backup, "utf8"), "# mine\nalias retake='cd ~/Documents/Retake'\nalias ll='ls -l'\n");
  assert.equal(fs.readFileSync(rc, "utf8"), "# mine\nalias cdretake='cd ~/Documents/Retake'\nalias ll='ls -l'\n");
  assert.equal(fs.statSync(rc).mode & 0o777, 0o600);
  assert.throws(() => Hl.renameDefinition(d), /changed since Retake read it/);
  // Functions too, and a longer name that only starts with retake is not it.
  fs.writeFileSync(rc, "retake() { cd ~/R; }\nfunction retake-old { :; }\nalias retakeX=y\n");
  const found = Hl.findDefinition(home, {});
  assert.equal(found.length, 1);
  assert.equal(found[0].after, "retake-old() { cd ~/R; }");
});

test("doctor names the Retake the agents' tools run when it isn't this one", () => {
  const h: import("../src/update-health.js").Health = { shell: { kind: "file", path: "/x/bin/retake" }, definition: null, otherCommand: { root: "/x/Retake", version: "0.15.0" }, mcp: { state: "other", root: "/x/Retake", version: "0.15.0" }, skill: "old" };
  const lines = Hl.healthLines(h, "/home").map((l) => `${l.line} ${l.fix}`);
  assert.deepEqual(lines, [
    `\`retake\` in your shell runs Retake 0.15.0 in /x/Retake, older than this one (${VERSION}). Fix: run \`command retake update\` yourself: it updates that copy.`,
    `Your agents' Retake tools run Retake 0.15.0 in /x/Retake, older than this one (${VERSION}). Fix: run \`retake doctor --fix\` yourself: it points them at this Retake.`,
    "Your agents' Retake skill is from an older Retake. Fix: run `retake doctor --fix` yourself: it copies this Retake's skill.",
  ]);
  // The `retake` file's own Retake is found through its link.
  assert.equal(Hl.rootOfCommand(path.join(PKG_ROOT, "src", "cli.ts")), PKG_ROOT);
});

// ---------- the window's line ----------

test("the window says one thing at a time: behind with Update, then updated once", async () => {
  const { updateRoutes } = await import("../src/ui/update-routes.js");
  const dir = fresh();
  const routes = updateRoutes({ quiet: () => null, restart: () => {}, dir });
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const body = () => new Promise<string>((ok) => { let b = ""; req.on("data", (c) => { b += c; }); req.on("end", () => ok(b)); });
    const json = (r: http.ServerResponse, code: number, v: unknown) => { r.writeHead(code, { "content-type": "application/json" }); r.end(JSON.stringify(v)); };
    if (!(await routes.handleApi(req, res, url.pathname, body, json))) json(res, 404, {});
  });
  const port = await listenOurs(server);
  const get = async () => ((await (await fetch(`http://127.0.0.1:${port}/api/update`)).json()) as { notice: { id: string; line: string; button?: { label: string } } | null }).notice;
  try {
    // This checkout is a clone; the registry has a newer release.
    U.writeState(dir, { latest: "99.0.0", released: [VERSION, "99.0.0"], seen: { window: VERSION } });
    const behind = await get();
    assert.equal(behind?.id, "behind");
    assert.equal(behind?.line, "This Retake is 1 update behind the released version.");
    assert.equal(behind?.button?.label, "Update");
    // Up to date, and just updated to this version: said once.
    U.writeState(dir, { latest: VERSION, updated: { from: "0.0.1", to: VERSION, at: new Date().toISOString() } });
    const updated = await get();
    assert.equal(updated?.id, "updated");
    assert.match(updated?.line ?? "", new RegExp(`^Retake updated to ${VERSION.replace(/\./g, "\\.")}`));
    assert.equal(await get(), null, "once");
  } finally { await new Promise<void>((ok) => server.close(() => ok())); }
});

test("the window and the docs start npx at @latest, and the opt-out is one documented line", () => {
  for (const f of ["README.md", "AGENTS.md", "site/index.html", "site/docs/index.html", "site/docs/watch.html"]) {
    const s = fs.readFileSync(f, "utf8");
    const bare = [...s.matchAll(/npx retake-demos(?!@latest)[^\n<`]*/g)].map((m) => m[0]);
    assert.deepEqual(bare, [], `${f} starts npx without @latest, so an old copy can be reused`);
    assert.ok(!/npx retake ui/.test(s), `${f}: \`npx retake\` is another package`);
  }
  assert.match(fs.readFileSync("README.md", "utf8"), /RETAKE_NO_UPDATE=1/);
  assert.match(fs.readFileSync("AGENTS.md", "utf8"), /RETAKE_NO_UPDATE=1/);
});

// The worker is spawned by every command: it must start from the built and the source tree alike.
test("the background worker runs and exits quietly with updates off", () => {
  const w = spawnSync(process.execPath, [path.join(PKG_ROOT, "node_modules", "tsx", "dist", "cli.mjs"), "src/update-worker.ts", "--check"], { encoding: "utf8", env: { ...process.env, RETAKE_NO_UPDATE: "1" }, timeout: 60_000 });
  assert.equal(w.status, 0, w.stderr);
  assert.equal(w.stdout + w.stderr, "");
});

