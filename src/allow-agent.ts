/**
 * `retake install --allow-agent`: let Claude Code run Retake's own commands and tools in this project
 * without asking each time. Only when the person said yes to that one question; never silently.
 *
 * A first session used to ask the person about forty times in ten minutes, one prompt per `retake …`
 * command. The rules go in the project's own `.claude/settings.local.json` (the person's, not shared in
 * git), name only Retake, and `--allow-agent off` takes out exactly these and nothing else.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

/** Exactly what is added: Retake's command, and Retake's MCP tools. Nothing else is touched. */
export const AGENT_RULES = ["Bash(retake:*)", "mcp__retake", "mcp__retake__*"];

/** The project Claude Code is working in: the one it says, else the git repository around `cwd`, else `cwd`. */
export function agentProject(cwd: string, env: NodeJS.ProcessEnv = process.env): string {
  if (env.CLAUDE_PROJECT_DIR && fs.existsSync(env.CLAUDE_PROJECT_DIR)) return path.resolve(env.CLAUDE_PROJECT_DIR);
  const git = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8" });
  if (git.status === 0 && git.stdout.trim()) return git.stdout.trim();
  return cwd;
}

export const settingsFile = (project: string) => path.join(project, ".claude", "settings.local.json");

type Settings = { permissions?: { allow?: string[]; [k: string]: unknown }; [k: string]: unknown };

function read(file: string): Settings {
  if (!fs.existsSync(file)) return {};
  const raw = fs.readFileSync(file, "utf8");
  if (!raw.trim()) return {};
  try { return JSON.parse(raw) as Settings; } catch { throw new Error(`${file} is not valid JSON, so it was left as it is. Fix it, then run this again.`); }
}

/** Add (on) or remove (off) Retake's rules. Returns what changed, rule by rule, and the file. */
export function allowAgent(project: string, on: boolean): { file: string; added: string[]; removed: string[] } {
  const file = settingsFile(project);
  const s = read(file);
  const allow = [...(s.permissions?.allow ?? [])];
  const added: string[] = [], removed: string[] = [];
  if (on) { for (const r of AGENT_RULES) if (!allow.includes(r)) { allow.push(r); added.push(r); } }
  else for (const r of AGENT_RULES) { const i = allow.indexOf(r); if (i >= 0) { allow.splice(i, 1); removed.push(r); } }
  if (!added.length && !removed.length) return { file, added, removed };
  const next: Settings = { ...s, permissions: { ...(s.permissions ?? {}), allow } };
  if (!allow.length) delete next.permissions!.allow;
  if (next.permissions && !Object.keys(next.permissions).length) delete next.permissions;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(next, null, 2) + "\n");
  return { file, added, removed };
}
