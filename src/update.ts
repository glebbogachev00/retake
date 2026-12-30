/**
 * Retake keeps itself up to date.
 *
 * Once a day at most, in the background, one GET asks the npm registry which
 * versions of retake-demos exist. Nothing about the person is sent: no id, no
 * workspace, no version of theirs in the request. Offline, it says nothing.
 *
 * What happens next depends on how this Retake was installed:
 *
 *   global (npm install -g)   it updates itself the same way, with npm, into
 *                             the same prefix, when no run is going anywhere.
 *                             The next command, and the window, say so once.
 *   npx                       nothing to do: `npx retake-demos@latest` asks the
 *                             registry every time it starts.
 *   clone (or npm link)       a developer's copy is never moved by itself. The
 *                             window and `retake doctor` say how many updates
 *                             behind it is, with an Update button that only
 *                             fast-forwards when that cannot lose anything.
 *   other                     a dependency of someone's project: theirs to update.
 *
 * RETAKE_NO_UPDATE=1 turns all of it off; so does CI.
 */
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { PKG_ROOT, VERSION, entry } from "./paths.js";
import { busyRuns, stateDir, stateWritable } from "./busy.js";

export const PACKAGE = "retake-demos";
export const DAY = 24 * 60 * 60 * 1000;
export const REGISTRY = "https://registry.npmjs.org";
/** Where "what's new" is, outside the window. */
export const WHATS_NEW = "https://github.com/glebbogachev00/retake/releases";

// ---------- versions ----------

const parse = (v: string) => {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec(v.trim());
  return m ? { n: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ?? "" } : null;
};
/** Ordinary version order; a prerelease sorts before its release. Unreadable sorts first. */
export function compareVersions(a: string, b: string): number {
  const x = parse(a), y = parse(b);
  if (!x || !y) return x ? 1 : y ? -1 : 0;
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] - y.n[i];
  if (x.pre === y.pre) return 0;
  return !x.pre ? 1 : !y.pre ? -1 : x.pre < y.pre ? -1 : 1;
}
export const newer = (a: string | undefined, b: string | undefined) => !!a && !!b && compareVersions(a, b) > 0;
const stable = (v: string) => /^\d+\.\d+\.\d+$/.test(v);

/** How many released versions came out after `mine`, up to `latest`. */
export function updatesBehind(mine: string, released: string[], latest: string): number {
  return released.filter((v) => stable(v) && newer(v, mine) && !newer(v, latest)).length;
}

// ---------- what this Retake is ----------

export type Install =
  | { kind: "global"; prefix: string }
  | { kind: "npx" }
  | { kind: "clone"; dir: string }
  | { kind: "other" };

const present = (p: string) => { try { fs.lstatSync(p); return true; } catch { return false; } };

/** How the Retake at `root` was installed, from where it sits. `npm link`
    resolves to the clone it links to, so it reads as a clone, which it is. */
export function installKind(root = PKG_ROOT, platform = process.platform): Install {
  if (present(path.join(root, ".git"))) return { kind: "clone", dir: root };
  if (root.split(/[\\/]/).includes("_npx")) return { kind: "npx" };
  const nm = path.dirname(root);
  if (path.basename(root) === PACKAGE && path.basename(nm) === "node_modules") {
    const above = path.dirname(nm);
    // npm puts global packages in <prefix>/lib/node_modules with the command in
    // <prefix>/bin (on Windows: <prefix>/node_modules, command beside it).
    if (platform === "win32") { if (present(path.join(above, "retake.cmd"))) return { kind: "global", prefix: above }; }
    else if (path.basename(above) === "lib" && present(path.join(path.dirname(above), "bin", "retake"))) return { kind: "global", prefix: path.dirname(above) };
  }
  return { kind: "other" };
}

/** Where a global install of Retake lives inside its prefix. */
export const globalPackageDir = (prefix: string, platform = process.platform) =>
  platform === "win32" ? path.join(prefix, "node_modules", PACKAGE) : path.join(prefix, "lib", "node_modules", PACKAGE);

/** The version of the Retake at `root`, read from disk now (not when this process started). */
export function versionAt(root: string): string | null {
  try { return (JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as { version?: string }).version ?? null; } catch { return null; }
}

/** Updates off: asked for, or a CI machine. */
export function updatesOff(env: NodeJS.ProcessEnv = process.env): "asked" | "ci" | null {
  if (env.RETAKE_NO_UPDATE && env.RETAKE_NO_UPDATE !== "0") return "asked";
  if (env.CI && env.CI !== "0" && env.CI !== "false") return "ci";
  return null;
}

// ---------- what Retake remembers ----------

export type UpdateState = {
  /** When the registry was last asked (asked, not necessarily answered). */
  checkedAt?: string;
  latest?: string;
  released?: string[];
  /** The version each surface last knew, so "updated" is said once on each. */
  seen?: { cli?: string; window?: string };
  /** The version whose agent side (MCP registration, skill) was last brought in step. */
  agentSide?: string;
  updated?: { from: string; to: string; at: string };
  failed?: { to: string; at: string; why: string };
};

const stateFile = (dir: string) => path.join(dir, "update.json");
export function readState(dir = stateDir()): UpdateState {
  try { return JSON.parse(fs.readFileSync(stateFile(dir), "utf8")) as UpdateState; } catch { return {}; }
}
export function writeState(dir: string, s: UpdateState): void {
  if (!stateWritable()) return;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${stateFile(dir)}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(s, null, 1) + "\n");
    fs.renameSync(tmp, stateFile(dir));
  } catch { /* nothing to remember with; the next check simply happens sooner */ }
}
export function changeState(dir: string, f: (s: UpdateState) => void): UpdateState {
  const s = readState(dir);
  f(s);
  writeState(dir, s);
  return s;
}

// ---------- the one request ----------

/** Every released version and the latest, from the registry: one GET of the
    abbreviated document (about 16 KB). Null on any failure, quickly. */
export async function askRegistry(registry = process.env.RETAKE_REGISTRY || REGISTRY, timeoutMs = 4000): Promise<{ latest: string; released: string[] } | null> {
  try {
    const r = await fetch(`${registry.replace(/\/+$/, "")}/${PACKAGE}`, {
      headers: { accept: "application/vnd.npm.install-v1+json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) return null;
    const d = (await r.json()) as { "dist-tags"?: { latest?: string }; versions?: Record<string, unknown> };
    const latest = d["dist-tags"]?.latest;
    if (!latest || !parse(latest)) return null;
    const released = Object.keys(d.versions ?? {}).filter(stable).sort(compareVersions);
    return { latest, released };
  } catch { return null; }
}

// ---------- when to look ----------

/** Commands that are a run: no check starts from them (the check never runs
    during a recording or a run, and an update never lands under one). */
const RUN_WORDS = new Set(["run", "record", "render", "stitch", "calibrate", "destroy", "fixed", "try"]);
export const isRunCommand = (argv: readonly string[]) => argv.slice(2).some((a) => RUN_WORDS.has(a));

/** Whether a background check (or an install that is waiting for a quiet
    moment) is due now. */
export function due(s: UpdateState, install: Install, version: string, now = Date.now()): { check: boolean; install: boolean } {
  const checked = s.checkedAt ? Date.parse(s.checkedAt) : 0;
  const check = !(checked && now - checked < DAY && now >= checked);
  const triedLately = !!s.failed && s.failed.to === s.latest && now - Date.parse(s.failed.at) < DAY;
  const install_ = install.kind === "global" && newer(s.latest, version) && !triedLately;
  return { check, install: install_ };
}

/** Start the background check when it is due. Never waits, never prints, and
    never starts from a run, offline machines just stay quiet. */
export function maybeCheckLater(o: { argv?: readonly string[]; dir?: string; install?: Install; version?: string; env?: NodeJS.ProcessEnv } = {}): boolean {
  const env = o.env ?? process.env;
  if (updatesOff(env) || !stateWritable(env)) return false;
  if (o.argv && isRunCommand(o.argv)) return false;
  const dir = o.dir ?? stateDir(env);
  const install = o.install ?? installKind();
  if (install.kind === "other") return false;
  const d = due(readState(dir), install, o.version ?? VERSION);
  if (!d.check && !d.install) return false;
  if (busyRuns(dir).length) return false;
  try {
    const w = entry("update-worker");
    const child = spawn(w.command, [...w.args, "--check"], { detached: true, stdio: "ignore", env: { ...env, RETAKE_STATE_DIR: dir }, cwd: PKG_ROOT });
    child.on("error", () => {});
    child.unref();
    return true;
  } catch { return false; }
}

// ---------- the background check ----------

export type CheckDeps = {
  dir: string;
  install: Install;
  version: string;
  registry?: string;
  npm?: string;
  now?: () => number;
  /** Runs the newly installed Retake's own after-update step. */
  afterInstall?: (pkgDir: string) => void;
};

/** One lock per state folder: two commands started together check once. */
function takeLock(dir: string): (() => void) | null {
  const f = path.join(dir, "update.lock");
  fs.mkdirSync(dir, { recursive: true });
  for (let i = 0; i < 2; i++) {
    try {
      fs.writeFileSync(f, String(process.pid), { flag: "wx" });
      return () => { try { if (fs.readFileSync(f, "utf8") === String(process.pid)) fs.rmSync(f, { force: true }); } catch { /* gone */ } };
    } catch {
      const pid = Number((() => { try { return fs.readFileSync(f, "utf8"); } catch { return "0"; } })());
      let alive = false;
      try { if (pid) { process.kill(pid, 0); alive = true; } } catch (e) { alive = (e as NodeJS.ErrnoException).code === "EPERM"; }
      if (alive) return null;
      try { fs.rmSync(f, { force: true }); } catch { return null; }
    }
  }
  return null;
}

/** What the background worker does: ask the registry when due, and for a
    global install, update when there is something newer and nothing runs. */
export async function checkNow(d: CheckDeps): Promise<"busy" | "locked" | "offline" | "current" | "newer" | "updated" | "failed" | "waiting"> {
  const now = d.now ?? Date.now;
  if (busyRuns(d.dir).length) return "busy";
  const unlock = takeLock(d.dir);
  if (!unlock) return "locked";
  try {
    let s = readState(d.dir);
    if (due(s, d.install, d.version, now()).check) {
      s = changeState(d.dir, (x) => { x.checkedAt = new Date(now()).toISOString(); });
      const got = await askRegistry(d.registry);
      if (!got) return "offline";
      s = changeState(d.dir, (x) => { x.latest = got.latest; x.released = got.released; });
    }
    if (!newer(s.latest, d.version)) return "current";
    if (d.install.kind !== "global") return "newer";
    if (!due(s, d.install, d.version, now()).install) return "waiting";
    const r = await installGlobal(d.install.prefix, s.latest!, d);
    return r.ok ? "updated" : r.busy ? "busy" : "failed";
  } finally { unlock(); }
}

/** The npm that came with this node, else the one on PATH. */
export function npmBin(): string {
  const beside = path.join(path.dirname(process.execPath), process.platform === "win32" ? "npm.cmd" : "npm");
  return fs.existsSync(beside) ? beside : "npm";
}

/** What went wrong with an npm install, in plain words. */
export function plainWhy(said: string, prefix: string, timedOut = false): string {
  if (timedOut) return "the update took longer than ten minutes and was stopped";
  if (/EACCES|EPERM|permission denied/i.test(said)) return `this computer doesn't let Retake write to ${prefix}`;
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|network|socket hang up|offline/i.test(said)) return "it couldn't reach the npm registry; check the internet connection";
  if (/ENOSPC/i.test(said)) return "there isn't enough free disk space";
  if (/ETARGET|notarget/i.test(said)) return "npm doesn't have that version yet";
  if (/ENOENT.*npm|npm: (command )?not found|spawn npm/i.test(said)) return "npm isn't on this computer";
  const line = said.split(/\r?\n/).map((l) => l.replace(/^npm (ERR!|error)\s*/i, "").trim()).filter((l) => l && !/^(code|errno|syscall|path|dest|A complete log|Log files)/i.test(l)).pop();
  return line ? `npm said: ${line}` : "npm stopped without saying why";
}

/** Update a global install with npm, the way it was installed: same package,
    same prefix. Refuses while a run is going. Remembers how it went. */
export async function installGlobal(prefix: string, to: string, d: Pick<CheckDeps, "dir" | "version" | "npm" | "now" | "afterInstall" | "registry">): Promise<{ ok: boolean; busy?: boolean; why?: string }> {
  const now = d.now ?? Date.now;
  if (busyRuns(d.dir).length) return { ok: false, busy: true, why: "a recording or a run is going; Retake updates when it's done" };
  // --prefer-online: npm keeps the package's version list for five minutes, so
  // right after a release its cache may not know the version we just saw.
  const args = ["install", "-g", `${PACKAGE}@${to}`, "--prefix", prefix, "--prefer-online", "--no-fund", "--no-audit", "--loglevel=error"];
  const registry = d.registry ?? process.env.RETAKE_REGISTRY;
  if (registry) args.push("--registry", registry);
  // A parent npm (npm exec, npm run) leaves its own command in the env; the
  // install must not inherit it and think it is part of that one.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^npm_(command|lifecycle_|package_|execpath|node_execpath)/.test(k)));
  env.npm_config_update_notifier = "false";
  const r = await new Promise<{ code: number | null; said: string; timedOut: boolean }>((done) => {
    let said = "", timedOut = false;
    let child: ReturnType<typeof spawn>;
    try { child = spawn(d.npm ?? npmBin(), args, { env, stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32" }); }
    catch (e) { return done({ code: 1, said: String((e as Error).message), timedOut }); }
    const t = setTimeout(() => { timedOut = true; child.kill("SIGTERM"); }, 10 * 60_000);
    child.stdout?.on("data", (b) => { said += b; });
    child.stderr?.on("data", (b) => { said += b; });
    child.on("error", (e) => { clearTimeout(t); done({ code: 1, said: said + String(e.message), timedOut }); });
    child.on("close", (code) => { clearTimeout(t); done({ code, said, timedOut }); });
  });
  const pkgDir = globalPackageDir(prefix);
  const landed = versionAt(pkgDir);
  if (r.code === 0 && landed === to) {
    changeState(d.dir, (x) => { x.updated = { from: d.version, to, at: new Date(now()).toISOString() }; delete x.failed; });
    try { (d.afterInstall ?? runAfterUpdate)(pkgDir); } catch { /* the next command brings the agent side in step instead */ }
    return { ok: true };
  }
  const why = r.code === 0 ? `npm finished, but ${landed ? `Retake ${landed}` : "no Retake"} is installed at ${prefix}` : plainWhy(r.said, prefix, r.timedOut);
  changeState(d.dir, (x) => { x.failed = { to, at: new Date(now()).toISOString(), why }; });
  return { ok: false, why };
}

/** The newly installed Retake brings its own agent side in step (its code, not ours). */
export function runAfterUpdate(pkgDir: string): void {
  const worker = path.join(pkgDir, "dist", "update-worker.js");
  if (!fs.existsSync(worker)) return;
  spawnSync(process.execPath, [worker, "--after-update"], { stdio: "ignore", timeout: 60_000, env: { ...process.env } });
}

// ---------- saying it ----------

export type Release = { version: string; headline?: string; date?: string };
/** The release note headline for a version, from the installed Retake's own list. */
export function headlineFor(version: string, root = PKG_ROOT): string | null {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(root, "site", "releases.json"), "utf8")) as { releases?: Release[] };
    return d.releases?.find((r) => r.version === version)?.headline ?? null;
  } catch { return null; }
}

export const updatedLine = (version: string, headline: string | null) => `Retake updated to ${version}${headline ? ` · ${headline}` : ""}.`;

/** The one line a command says after Retake was updated, once. Null when
    there is nothing to say. Marks it said. */
export function cliNotice(dir = stateDir(), version = VERSION, root = PKG_ROOT): string | null {
  const s = readState(dir);
  const seen = s.seen?.cli;
  const say = seen ? newer(version, seen) : s.updated?.to === version;
  if (seen !== version) changeState(dir, (x) => { x.seen = { ...x.seen, cli: version }; });
  return say ? `${updatedLine(version, headlineFor(version, root))} What's new: ${WHATS_NEW}` : null;
}

/** Whether the agent side has not yet been brought in step with this version. */
export const agentSideDue = (dir = stateDir(), version = VERSION) => readState(dir).agentSide !== version;

/** At the start of every command: say "updated" once, bring the agent side in
    step after any update, and start the daily check when it is due. Cheap: a
    small file read and a few stats. Never throws. */
export function atStart(argv: readonly string[], say: (l: string) => void = (l) => process.stderr.write(l + "\n")): void {
  try {
    if (!stateWritable()) return;
    const dir = stateDir();
    const line = cliNotice(dir);
    if (line) say(line);
    if (agentSideDue(dir) && !updatesOff()) {
      const w = entry("update-worker");
      const child = spawn(w.command, [...w.args, "--after-update"], { detached: true, stdio: "ignore", cwd: PKG_ROOT });
      child.on("error", () => {});
      child.unref();
    }
    maybeCheckLater({ argv, dir });
  } catch { /* updating must never get in the way of the command */ }
}

/** What the MCP tools say, once, when the Retake on disk is newer than the
    one their server started as. Null when it isn't. */
export function mcpVersionNote(running: string, onDisk: string | null): string | null {
  return onDisk && newer(onDisk, running) ? "Retake was updated; restart this agent session to use the new tools." : null;
}
