/**
 * The agent side of an update, and what `retake doctor` catches.
 *
 * An update is only half done when Retake's files are new: the coding agents
 * reach Retake through an MCP registration and a skill that were copied at
 * install time, and a person reaches it through a `retake` typed into a shell
 * that may not run Retake at all. Each of those went stale on the owner's own
 * Mac for weeks without anyone noticing, so each is checked here, said in one
 * plain line, and fixed by one press:
 *
 *   - the MCP registration points at a different Retake than this one
 *   - the installed skill is older than this Retake
 *   - `retake` in the person's shell is an alias or a function, or runs a
 *     different Retake than this one
 *
 * Nothing here edits a shell's rc file unless the person pressed the button
 * (or said yes in their own terminal), and then it keeps a backup and shows
 * the line before and after.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { PKG_ROOT, VERSION, entry } from "./paths.js";
import { stateDir } from "./busy.js";
import { askRegistry, changeState, installKind, newer, readState, updatesBehind, updatesOff, versionAt, type Install } from "./update.js";

const real = (p: string) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
const tilde = (p: string, home = os.homedir()) => (p === home || p.startsWith(home + path.sep) ? "~" + p.slice(home.length) : p);

// ---------- the MCP registration ----------

export type McpEntry = { command: string; args: string[]; env?: Record<string, string> };

/** Claude Code's own config file, where `claude mcp add --scope user` writes. */
export const claudeConfigFile = (env: NodeJS.ProcessEnv = process.env, home = os.homedir()) =>
  env.CLAUDE_CONFIG_DIR ? path.join(env.CLAUDE_CONFIG_DIR, ".claude.json") : path.join(home, ".claude.json");

/** The `retake` server registered for every project (user scope), or null. Read only. */
export function registeredRetake(file = claudeConfigFile()): McpEntry | null {
  try {
    const d = JSON.parse(fs.readFileSync(file, "utf8")) as { mcpServers?: Record<string, McpEntry> };
    const e = d.mcpServers?.retake;
    return e && typeof e.command === "string" && Array.isArray(e.args) ? e : null;
  } catch { return null; }
}

const toolsFileIn = (e: McpEntry) => e.args.find((a) => /operator[\\/]tools\.(?:js|ts)$/.test(a)) ?? null;
/** dist/operator/tools.js (or src/operator/tools.ts) → the Retake folder. */
export const rootOfTools = (file: string) => path.resolve(path.dirname(file), "..", "..");

export type McpCheck =
  | { state: "none" }                                   // not registered with Claude Code
  | { state: "same" }
  | { state: "missing"; file: string }                  // registered, but what it points at is gone
  | { state: "other"; root: string; version: string | null };

export function mcpCheck(o: { file?: string; root?: string } = {}): McpCheck {
  const e = registeredRetake(o.file);
  if (!e) return { state: "none" };
  const tools = toolsFileIn(e);
  if (!tools) return { state: "none" };
  if (!fs.existsSync(tools) || (path.isAbsolute(e.command) && !fs.existsSync(e.command))) return { state: "missing", file: tools };
  const theirs = rootOfTools(tools);
  if (real(theirs) === real(o.root ?? PKG_ROOT)) return { state: "same" };
  return { state: "other", root: theirs, version: versionAt(theirs) };
}

/** This Retake's own MCP entry, keeping the registered entry's env (its workspace and window). */
export function ourEntry(keep?: Record<string, string>): McpEntry {
  const t = entry("operator/tools");
  return { command: t.command, args: t.args, env: keep ?? {} };
}

/** Point Claude Code's `retake` tools at this Retake, through Claude Code's own CLI. */
export function reRegister(o: { file?: string; claude?: string } = {}): { ok: boolean; why?: string } {
  const claude = o.claude ?? process.env.RETAKE_CLAUDE_BIN ?? "claude";
  const keep = registeredRetake(o.file)?.env;
  const json = JSON.stringify(ourEntry(keep));
  spawnSync(claude, ["mcp", "remove", "retake", "--scope", "user"], { stdio: "ignore", timeout: 30_000 });
  const r = spawnSync(claude, ["mcp", "add-json", "retake", json, "--scope", "user"], { encoding: "utf8", timeout: 30_000 });
  if (r.error && (r.error as NodeJS.ErrnoException).code === "ENOENT") return { ok: false, why: "Claude Code's command isn't on this computer, so Retake can't change its tools" };
  if (r.status !== 0) return { ok: false, why: `Claude Code refused: ${(r.stderr || r.stdout || "").trim().split("\n").pop() || "no reason given"}` };
  return { ok: true };
}

// ---------- the skill ----------

export const skillFile = (home = os.homedir()) => path.join(home, ".claude", "skills", "recording-product-demos", "SKILL.md");

/** "none" when it was never installed (that is the person's choice, kept). */
export function skillCheck(home = os.homedir(), root = PKG_ROOT): "none" | "same" | "old" {
  const dst = skillFile(home), src = path.join(root, "skill", "SKILL.md");
  if (!fs.existsSync(dst) || !fs.existsSync(src)) return "none";
  return fs.readFileSync(dst, "utf8") === fs.readFileSync(src, "utf8") ? "same" : "old";
}

export function refreshSkill(home = os.homedir(), root = PKG_ROOT): boolean {
  const src = path.join(root, "skill", "SKILL.md");
  if (!fs.existsSync(src)) return false;
  fs.mkdirSync(path.dirname(skillFile(home)), { recursive: true });
  fs.copyFileSync(src, skillFile(home));
  return true;
}

// ---------- after any update ----------

/** What `retake install` set up, brought in step with this Retake: the skill
    refreshed when it is installed and older, the MCP registration re-pointed
    when what it pointed at is gone. A registration that points at another
    Retake that still exists is left alone: that is the person's call, and the
    window and doctor ask. (No AGENTS.md is copied anywhere at install; the one
    agents read ships inside the package and is new with it.) */
export function bringAgentSideInStep(o: { home?: string; file?: string; claude?: string; root?: string; dir?: string; version?: string } = {}): string[] {
  const did: string[] = [];
  const home = o.home ?? os.homedir();
  if (skillCheck(home, o.root) === "old" && refreshSkill(home, o.root)) did.push("skill refreshed");
  const m = mcpCheck({ file: o.file ?? claudeConfigFile(process.env, home), root: o.root });
  if (m.state === "missing" && reRegister({ file: o.file ?? claudeConfigFile(process.env, home), claude: o.claude }).ok) did.push("tools re-registered");
  changeState(o.dir ?? stateDir(), (x) => { x.agentSide = o.version ?? VERSION; });
  return did;
}

// ---------- what `retake` means in the person's shell ----------

export type ShellSays =
  | { kind: "alias"; body: string }
  | { kind: "function" }
  | { kind: "file"; path: string }
  | { kind: "none" }
  | { kind: "unknown" };

/** Read what `type retake` printed, in zsh, bash or fish. */
export function readType(out: string, name = "retake"): ShellSays {
  const t = out.trim();
  const first = t.split(/\r?\n/)[0] ?? "";
  const n = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let m = new RegExp(`^${n} is an alias for (.*)$`).exec(first);                       // zsh
  if (m) return { kind: "alias", body: m[1] };
  m = new RegExp(`^${n} is aliased to [\`'‘](.*)['’]$`).exec(first);                     // bash
  if (m) return { kind: "alias", body: m[1] };
  m = new RegExp(`alias ${n}=(.+?)['"]?$`, "m").exec(t);                                // fish's alias is a function that says so
  if (m && /is a function/.test(first)) return { kind: "alias", body: m[1].replace(/^['"]|['"]$/g, "") };
  if (new RegExp(`^${n} is a (?:shell )?function`).test(first)) return { kind: "function" };
  m = new RegExp(`^${n} is (?:hashed \\()?(\\/[^)]+?)\\)?$`).exec(first);
  if (m) return { kind: "file", path: m[1] };
  if (!t || /not found/i.test(t)) return { kind: "none" };
  return { kind: "unknown" };
}

/** Ask the person's own login shell what `retake` is, the way their terminal
    (and an agent's shell, which loads the same rc files) would. */
export function shellType(o: { shell?: string; name?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv } = {}): Promise<ShellSays> {
  const shell = o.shell ?? process.env.SHELL;
  const name = o.name ?? "retake";
  if (!shell || process.platform === "win32") return Promise.resolve({ kind: "unknown" });
  return new Promise((done) => {
    // stdout is the answer; stderr carries an interactive shell's chatter
    // ("no job control in this shell") and, in bash, "not found".
    let out = "", err = "";
    let child: ReturnType<typeof spawn>;
    try { child = spawn(shell, ["-ic", `type ${name}`], { stdio: ["ignore", "pipe", "pipe"], env: { ...(o.env ?? process.env), RETAKE_NO_UPDATE: "1" } }); }
    catch { return done({ kind: "unknown" }); }
    const t = setTimeout(() => { child.kill("SIGKILL"); done({ kind: "unknown" }); }, o.timeoutMs ?? 5000);
    child.stdout?.on("data", (b) => { out += b; });
    child.stderr?.on("data", (b) => { err += b; });
    child.on("error", () => { clearTimeout(t); done({ kind: "unknown" }); });
    child.on("close", () => { clearTimeout(t); done(out.trim() ? readType(out, name) : /not found/i.test(err) ? { kind: "none" } : { kind: "unknown" }); });
  });
}

/** The Retake a `retake` command file runs, from its link. */
export function rootOfCommand(file: string): string | null {
  try {
    const target = real(file);                    // …/retake-demos/dist/cli.js (or src/cli.ts)
    if (!/[\\/]cli\.(?:js|ts)$/.test(target)) return null;
    const root = path.resolve(path.dirname(target), "..");
    return versionAt(root) ? root : null;
  } catch { return null; }
}

// ---------- the line that defines it, and renaming it ----------

export type Definition = { file: string; line: number; before: string; after: string; newName: string };

const RC = [".zshrc", ".zprofile", ".zshenv", ".zlogin", ".bashrc", ".bash_profile", ".bash_aliases", ".bash_login", ".profile", ".aliases", path.join(".config", "fish", "config.fish")];

/** Where `retake` is defined as an alias or a function in the person's rc
    files, and what the line would read renamed. Read only. */
export function findDefinition(home = os.homedir(), env: NodeJS.ProcessEnv = process.env, name = "retake"): Definition[] {
  const files = [...new Set([...(env.ZDOTDIR ? [".zshrc", ".zprofile", ".zshenv"].map((f) => path.join(env.ZDOTDIR!, f)) : []), ...RC.map((f) => path.join(home, f))])];
  const out: Definition[] = [];
  const n = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const shapes = [
    new RegExp(`^(\\s*alias\\s+(?:-g\\s+)?)${n}(=)(.*)$`),           // alias retake='…'
    new RegExp(`^(\\s*alias\\s+)${n}(\\s+)(.*)$`),                    // fish: alias retake '…'
    new RegExp(`^(\\s*function\\s+)${n}()(?=[\\s({;]|$)(.*)$`),       // function retake { … }
    new RegExp(`^(\\s*)${n}(\\s*\\(\\s*\\))(.*)$`),                   // retake() { … }
  ];
  for (const file of files) {
    let text: string;
    try { text = fs.readFileSync(file, "utf8"); } catch { continue; }
    text.split("\n").forEach((line, i) => {
      for (const re of shapes) {
        const m = re.exec(line);
        if (!m) continue;
        const body = m[3].replace(/^['"]|['"]\s*$/g, "").trim();
        const newName = /^cd\s/.test(body) ? `cd${name}` : `${name}-old`;
        out.push({ file, line: i + 1, before: line, after: m[1] + newName + m[2] + m[3], newName });
        break;
      }
    });
  }
  return out;
}

/** Rename the definition, after a backup of the whole file. Refuses when the
    line is no longer what the person was shown. */
export function renameDefinition(d: Definition, now = new Date()): { backup: string } {
  const text = fs.readFileSync(d.file, "utf8");
  const ls = text.split("\n");
  if (ls[d.line - 1] !== d.before) throw new Error(`line ${d.line} of ${tilde(d.file)} changed since Retake read it; nothing was renamed`);
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\..*$/, "").replace("T", "-");
  const backup = `${d.file}.retake-backup-${stamp}`;
  fs.copyFileSync(d.file, backup);
  ls[d.line - 1] = d.after;
  const mode = fs.statSync(d.file).mode;
  fs.writeFileSync(d.file, ls.join("\n"), { mode });
  return { backup };
}

// ---------- all of it, for doctor and the window ----------

export type Health = {
  shell: ShellSays;
  /** Where the alias or function is set, when found in one place. */
  definition: Definition | null;
  /** `retake` in the shell runs another Retake. */
  otherCommand: { root: string; version: string | null } | null;
  mcp: McpCheck;
  skill: "none" | "same" | "old";
};

export async function health(o: { home?: string; env?: NodeJS.ProcessEnv; shell?: string; file?: string; root?: string } = {}): Promise<Health> {
  const home = o.home ?? os.homedir();
  const env = o.env ?? process.env;
  const shell = await shellType({ shell: o.shell, env });
  const defs = shell.kind === "alias" || shell.kind === "function" ? findDefinition(home, env) : [];
  let otherCommand: Health["otherCommand"] = null;
  if (shell.kind === "file") {
    const root = rootOfCommand(shell.path);
    if (root && real(root) !== real(o.root ?? PKG_ROOT)) otherCommand = { root, version: versionAt(root) };
  }
  return {
    shell,
    definition: defs.length === 1 ? defs[0] : null,
    otherCommand,
    mcp: mcpCheck({ file: o.file ?? claudeConfigFile(env, home), root: o.root }),
    skill: skillCheck(home, o.root),
  };
}

/** One line of `retake doctor`: ✓ (ok), ✗ (bad: something missing, counted in its verdict by `name`), or · (quiet:
    worth knowing, nothing to do). `fix` says who fixes it: "Fix: run `…` yourself." for what the agent can safely
    run, "For the person: …" for what only the person can do, never a command for the person. */
export type Said = { state: "ok" | "bad" | "quiet"; text: string; name?: string; fix?: string };

/** The fix the agent runs itself. */
export const agentFix = (cmd: string, why?: string) => `Fix: run \`${cmd}\` yourself${why ? `: ${why}` : ""}.`;
/** What only the person can do, in one plain sentence. */
export const personFix = (sentence: string) => `For the person: ${sentence}`;

/** One plain line for each thing that is wrong, and who fixes it (`command retake` gets past an alias). A copy
    elsewhere on the same or a newer version is nothing to fix. */
export function healthLines(h: Health, home = os.homedir()): { bad: boolean; line: string; name: string; fix: string }[] {
  const out: { bad: boolean; line: string; name: string; fix: string }[] = [];
  const where = (root: string, v: string | null) => `${v ? `Retake ${v}` : "a Retake"} in ${tilde(root, home)}`;
  const older = (v: string | null) => !v || newer(VERSION, v);
  if (h.shell.kind === "alias" || h.shell.kind === "function") {
    const what = h.shell.kind === "alias" ? `an alias for “${h.shell.body}”` : "a shell function";
    const at = h.definition ? ` (${tilde(h.definition.file, home)}, line ${h.definition.line})` : "";
    out.push({ bad: true, name: "a working retake command", line: `In your shell, \`retake\` is ${what}${at}, so typing retake never reaches Retake.`,
      fix: personFix(h.definition ? "press Rename it in the Retake window. A copy of the file is kept first." : "rename it where it is set. Retake didn’t find the line in the shell’s usual files.") });
  }
  if (h.otherCommand && older(h.otherCommand.version)) out.push({ bad: true, name: "the newest Retake in your shell", line: `\`retake\` in your shell runs ${where(h.otherCommand.root, h.otherCommand.version)}, older than this one (${VERSION}).`, fix: agentFix("command retake update", "it updates that copy") });
  if (h.mcp.state === "other" && older(h.mcp.version)) out.push({ bad: true, name: "the newest Retake for your agents' tools", line: `Your agents' Retake tools run ${where(h.mcp.root, h.mcp.version)}, older than this one (${VERSION}).`, fix: agentFix("retake doctor --fix", "it points them at this Retake") });
  if (h.mcp.state === "missing") out.push({ bad: true, name: "your agents' Retake tools", line: `Your agents' Retake tools point at ${tilde(h.mcp.file, home)}, which is gone.`, fix: agentFix("retake doctor --fix", "it points them at this Retake") });
  if (h.skill === "old") out.push({ bad: true, name: "your agents' up-to-date skill", line: "Your agents' Retake skill is from an older Retake.", fix: agentFix("retake doctor --fix", "it copies this Retake's skill") });
  return out;
}

// ---------- `retake doctor`: the update lines ----------


/** Doctor's lines about updates. It asks the registry now (doctor is asked
    for), with the same short timeout, and says so plainly when it can't. */
export async function updateLines(o: { dir?: string; install?: Install; version?: string; registry?: string } = {}): Promise<Said[]> {
  const dir = o.dir ?? stateDir();
  const install = o.install ?? installKind();
  const version = o.version ?? VERSION;
  const off = updatesOff();
  const got = await askRegistry(o.registry);
  if (got) changeState(dir, (x) => { x.checkedAt = new Date().toISOString(); x.latest = got.latest; x.released = got.released; });
  const s = readState(dir);
  const latest = got?.latest ?? s.latest;
  const out: Said[] = [];
  if (off) out.push({ state: "quiet", text: `Retake doesn't update itself here: ${off === "ci" ? "CI is set" : "RETAKE_NO_UPDATE is set"}.` });
  if (!latest) { out.push({ state: "quiet", text: `Retake ${version}. Couldn't reach the npm registry to see whether a newer one is out.` }); return out; }
  if (!newer(latest, version)) { out.push({ state: "ok", text: `Retake ${version}, the newest` }); return out; }
  const n = updatesBehind(version, got?.released ?? s.released ?? [], latest) || 1;
  const behind = `${n} update${n === 1 ? "" : "s"} behind the released version (${latest})`;
  if (install.kind === "global") {
    if (s.failed && s.failed.to === latest) out.push({ state: "bad", name: `Retake ${latest}`, text: `Retake couldn't update itself to ${latest}: ${s.failed.why}.`, fix: agentFix("command retake update") });
    else out.push({ state: "quiet", text: `Retake ${version}; ${latest} is out. It updates itself the next time nothing is running, or run \`command retake update\` yourself now.` });
  } else if (install.kind === "clone") {
    out.push({ state: "bad", name: `Retake ${latest}`, text: `This copy of Retake is ${behind}.`, fix: agentFix("command retake update", "it fast-forwards this copy, only when that is safe") });
  } else if (install.kind === "npx") {
    out.push({ state: "quiet", text: `This Retake (${version}) came through npx, and ${latest} is out. \`npx retake-demos@latest\` always starts the newest.` });
  } else {
    out.push({ state: "quiet", text: `This Retake is ${behind}. It is part of the project in ${tilde(path.resolve(PKG_ROOT, "..", ".."))}; update retake-demos there.` });
  }
  return out;
}
