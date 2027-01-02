/**
 * The agent's shell commands, in Activity too.
 *
 * An agent in the session that installed Retake has no Retake tools yet, so it types `retake demo …` and
 * `retake watch …`. Those used to leave nothing in the window: the page the person asked from stayed as it was
 * while the agent wrote, tried and recorded. Each command now says so the way the tools do (src/activity-log.ts):
 * the long ones as a line that starts, moves and ends, the quick ones as a touch the open pages hear.
 *
 * Only while a window is open for this workspace, never from a command Retake itself started (a window's own
 * draft, a schedule), and never a value typed: the same summaries as the tools'.
 */
import path from "node:path";
import type { Command } from "commander";
import { startCall, wordsFor, type Logged } from "./activity-log.js";
import { read as readProgress } from "./progress.js";
import { readToken, readWindow } from "./ui/guard.js";

/** Set for every process a Retake command starts: those are Retake's own, not the agent's. */
const OWN = "RETAKE_FROM_CLI";
const SKIP = new Set(["mcp", "ui", "update", "init", "build-native", "agent", "secret", "signin"]);

const bare = (f: unknown) => path.basename(String(f ?? "")).replace(/\.(ya?ml|json)$/i, "");

/** The tool a command is the same as, with the arguments its words need. Null: a quick read, a touch only. */
export function toolFor(name: string, parent: string, args: unknown[], opts: Record<string, unknown>): { tool: string; a: Record<string, unknown>; dir?: string } | { touch: string } | null {
  if (SKIP.has(name) && parent === "retake") return null;
  if (parent === "watch") {
    if (name === "suggest") return { tool: "watch_suggest", a: { url: args[0] } };
    if (name === "add") return { tool: "watch_write", a: {} };
    if (name === "run") return { tool: "watch", a: { run: args[0] } };
    if (name === "vandal") return { tool: "vandal", a: { project: args[0] } };
    return { touch: `watch_${name}` };
  }
  if (parent === "routine") return { touch: name === "apply" ? "routine_apply" : "routine" };
  if (name === "watch" && parent === "retake") return { touch: "watch_list" };
  if (name === "new" || name === "describe") return { tool: "draft", a: { name: args[0] } };
  if (name === "dry") return { tool: "dry", a: { name: bare(args[0]) } };
  if (name === "run") { const n = typeof opts.name === "string" ? opts.name : bare(args[0]); return { tool: "run", a: { name: n }, dir: path.resolve(String(opts.out ?? "outputs"), n) }; }
  if (name === "render") return { tool: "render", a: { name: bare(args[0]) }, dir: path.resolve(String(args[0] ?? "")) };
  if (name === "verify" || name === "sense" || name === "sweep") return { tool: name, a: { name: bare(args[0]) } };
  if (name === "login") return { tool: "login", a: { url: args[0] } };
  return { touch: name };
}

/** Hooks the program's commands. `root` is the workspace a command works in (Watch's may be another), `out` where its outputs go. */
export function followCommands(program: Command, o: { root: (watch: boolean) => string; out: (root: string) => string }): void {
  const own = !!process.env[OWN] || !!process.env.RETAKE_SESSION;
  process.env[OWN] = "1";
  if (own) return;
  let call: Logged | null = null, timer: NodeJS.Timeout | null = null;
  const end = (ok: boolean) => { if (timer) clearInterval(timer); timer = null; call?.end(ok); call = null; };
  program.hook("preAction", async (_root, cmd) => {
    const parent = cmd.parent?.name() ?? "retake";
    const t = toolFor(cmd.name(), parent, cmd.processedArgs ?? cmd.args, cmd.opts());
    if (!t) return;
    const root = o.root(parent === "watch");
    const ui = readWindow(root);
    if (!ui) return;
    const headers = { "content-type": "application/json", "x-retake-token": readToken(root) ?? "" };
    const push = (ev: unknown) => fetch(`${ui}/api/activity`, { method: "POST", headers, body: JSON.stringify({ agent: ev }), signal: AbortSignal.timeout(800) }).catch(() => {});
    const words = "tool" in t ? wordsFor(t.tool, t.a, { demos: path.join(root, "demos"), root }) : null;
    if (!("tool" in t) || !words) { await push({ e: "touch", tool: "touch" in t ? t.touch : t.tool }); return; }
    call = startCall({ out: o.out(root), root, tool: t.tool, words, onWrite: (ev) => void push(ev) });
    // A take or a render writes where it is (src/progress.ts): its line moves with it.
    if (t.dir) {
      const dir = t.dir;
      timer = setInterval(() => {
        const p = readProgress(dir);
        if (!p || !call) return;
        call.progress(p.phase === "rendering" || p.phase === "finishing" ? { label: "Rendering the video" } : p.step && p.of ? { step: p.step, total: p.of } : {});
      }, 1000);
      timer.unref();
    }
    process.once("exit", (code) => end(code === 0 && !process.exitCode));
  });
  program.hook("postAction", () => end(!process.exitCode));
}
