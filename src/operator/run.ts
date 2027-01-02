/**
 * Operator sessions: the signed-in coding agent driving Retake, fenced to
 * Retake's MCP tools, narrating to the UI, asking only when stuck.
 *
 * One session = one "make me a demo" request. The agent's shell is denied;
 * its only hands are src/operator/tools.ts. Approvals (start the app) and
 * questions come back here as pending items the UI shows, and the tool call
 * blocks until the person answers.
 */
import fs from "node:fs";
import path from "node:path";
import { execFile, execFileSync, spawn, type ChildProcess } from "node:child_process";
import { entry } from "../paths.js";

export type Pending = { id: string; kind: "question" | "approve"; text: string; detail?: string; answered: boolean; answer?: string; at: number };
export type Session = {
  id: string;
  proc: ChildProcess | null;
  lines: string[];
  pending: Pending[];
  done: boolean;
  code: number | null;
  summary?: string;
  /** The agent stopped because its sign-in expired: which one to sign in. */
  signIn?: "claude-code" | "codex";
  demo?: string;
  lastMessage?: string;
  lastDemo?: string;
  usedTools?: boolean;
  cost?: number;
  turns?: number;
  onDemo?: (demo: string) => void;
  startedAt: number;
  listeners: Set<(ev: { type: string; data: unknown }) => void>;
};

const sessions = new Map<string, Session>();
export const getSession = (id: string) => sessions.get(id);
/** Agents still working in this window. */
export const liveSessions = () => [...sessions.values()].filter((s) => !s.done && s.proc).length;

function push(s: Session, type: string, data: unknown) {
  // Keep everything a person might want to re-read; the UI decides what to show.
  if (type === "line") s.lines.push(String(data));
  else if (type === "tool") s.lines.push(`→ ${String(data)}`);
  else if (type === "thought") s.lines.push(`  ${String(data)}`);
  for (const l of s.listeners) l({ type, data });
}

/** What the operator is told it is, and how to behave. Short on purpose: the
    tools carry their own instructions, and rules beat prose. */
export function brief(input: { describe: string; url?: string; app?: string; project?: string; name?: string }): string {
  return [
    "You are Retake's operator. A person wants a demo video of their web app. You have Retake's tools and nothing else — no shell.",
    "",
    `What they want: ${input.describe}`,
    input.app
      ? `Their app is the Mac app "${input.app}", not a web page. Record it as an app demo: \`app: ${input.app}\` in place of \`url:\`. Call scout with \`app\` first and use only the role=…[name="…"] targets it returns; write the manifest yourself with write_manifest (draft is for web pages). Then dry, then run, as for the web. If scout says Mac app recording is not set up, stop and tell the person exactly what it listed.`
      : input.url ? `Their app is at: ${input.url}` : "They did not give a URL.",
    input.project ? `Their app's source is in: ${input.project}` : "No source folder was given.",
    input.name ? `Use the demo name: ${input.name}` : "Pick a short kebab-case demo name from what they asked for.",
    "",
    "How to work — the order that wins:",
    "1. If you have a folder, read_project first. It tells you routes, the start command, sign-in fields, selectors, and what animates forever.",
    "2. Make sure the app answers: scout the URL. If it refuses, check ports — dev servers often come up one port over. If it is really down and you have the folder and its start command, start_app immediately; a request made inside Retake already authorizes starting that selected project. If you cannot tell which app or port is meant, ask — one question, with what you found.",
    "3. draft the manifest from the sentence (or write_manifest yourself if you know better). Read the returned YAML. Make sure its recorded steps actually perform every requested interaction — scene and wait steps only narrate/pause and never substitute for clicks, typing, or navigation. Fix it with write_manifest or edit: wait for results not timers, unique selectors, logins under auth.setup with ${ENV} placeholders and secret: true, reducedMotion if things animate forever, scroll to long forms.",
    "4. dry. Always before run. Fix what it reports and dry again. Do not run a manifest whose dry run fails.",
    "5. Run once with preview=true. Read the receipts and look at the payoff. This is the only browser capture unless a capture-relevant step is wrong.",
    "6. If the story or framing needs work, make all render-only edits together. Then call render once with preset: post-landscape and no_master: true. It reuses the preview take and produces the final-quality file without opening the browser again. Read receipts and confirm the workflow is finalized before calling done. Do not call run with preview=false for final quality.",
    "",
    "Rules:",
    "- Every manifest carries `mode:`. `demo` is the default and covers almost everything — it proves how the thing works and keeps everything but the product out of the frame. `mode: launch` is only for a video that presents the product in public (a launch, a post, an ad); it is the one mode where title cards, music, a callout and a branded ending belong, and it must end with THEIR product, never Retake. Decide from the audience, not the subject: a client walkthrough is a demo. Never upgrade a demo to a launch on your own.",
    "- A caption earns its place only by saying what the screen cannot. Do not narrate a visible click. Hold the payoff in ONE frame instead of touring its parts.",
    "- `check: pass` proves the file is sound, not that the demo is good. Use `look` on the payoff and judge it as a viewer before `done`.",
    "- Never add voiceover. It needs a continuous script and a person who has heard it.",
    "- Never type real passwords into a manifest; use ${ENV_VAR} and secret: true, and tell the person which variable to set.",
    "- Never invent selectors; use what scout/read_project returned.",
    "- Never accept a static manifest for an interactive request. It must perform the requested actions after setup, not merely describe them with scenes and waits.",
    "- Narrate nothing yourself — the tools already tell the person what is happening. Your text is for thinking; keep it short.",
    "- If the backend is unavailable, prefer a stub: block in the manifest over giving up; say so in done.",
  ].join("\n");
}

/**
 * The environment the person's coding agent runs in: theirs, minus what
 * would point it at someone else's sign-in. Inside another Claude Code
 * session the inherited CLAUDE_ and ANTHROPIC_ variables do that (describe.ts
 * strips the same). It used to be HOME and PATH alone — and on a Mac the
 * Keychain entry holding the sign-in is found by USER, so every draft failed
 * with "OAuth session expired" for a person who was signed in all along.
 */
export function agentEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(CLAUDE|ANTHROPIC)/i.test(k)) env[k] = v;
  env.PATH ??= "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin";
  return env;
}

export function startOperator(input: { describe: string; url?: string; app?: string; project?: string; name?: string; ui: string; root: string; provider: "claude-code" | "codex"; onDemo?: (demo: string) => void }): Session {
  const id = "op" + Date.now().toString(36);
  const s: Session = { id, proc: null, lines: [], pending: [], done: false, code: null, onDemo: input.onDemo, startedAt: Date.now(), listeners: new Set() };
  sessions.set(id, s);

  const tools = entry("operator/tools");
  const toolEnv = { RETAKE_ROOT: input.root, RETAKE_UI: input.ui, RETAKE_SESSION: id, RETAKE_OUT: process.env.RETAKE_OUT ?? "", RETAKE_PROJECT: input.project ?? "" };
  const mcpConfig = { mcpServers: { retake: { command: tools.command, args: tools.args, env: toolEnv } } };
  const cfgPath = path.join(input.root, ".drafts", `mcp-${id}.json`);
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, JSON.stringify(mcpConfig));

  const env = agentEnv();
  let catalogPath: string | null = null;

  let proc: ChildProcess;
  if (input.provider === "claude-code") {
    proc = spawn("claude", [
      "-p", "--output-format", "stream-json", "--verbose",
      ...(process.env.RETAKE_CLAUDE_MODEL ? ["--model", process.env.RETAKE_CLAUDE_MODEL] : []),
      "--mcp-config", cfgPath, "--strict-mcp-config",
      // The fence: Retake's tools are allowed, the shell and editors are not.
      "--allowedTools", "mcp__retake__*",
      "--disallowedTools", "Bash", "Edit", "Write", "NotebookEdit", "WebFetch", "WebSearch", "Agent", "Task",
      "--max-turns", "60",
    ], { env, cwd: input.root, stdio: ["pipe", "pipe", "pipe"] });
  } else {
    // Codex installations share ~/.codex/models_cache.json, so a newer app or
    // extension can leave a cache schema an older CLI cannot deserialize. Use
    // the catalog bundled with the exact binary Retake launches instead. The
    // official model_catalog_json override keeps this invocation independent
    // from that mutable shared cache.
    const codex = execFileSync("which", ["codex"], { encoding: "utf8", env }).trim() || "codex";
    catalogPath = path.join(input.root, ".drafts", `codex-models-${id}.json`);
    const catalog = execFileSync(codex, ["debug", "models", "--bundled"], { encoding: "utf8", env, timeout: 15_000, maxBuffer: 4e6 });
    JSON.parse(catalog); // fail before spawning with a corrupt/partial catalog
    fs.writeFileSync(catalogPath, catalog);
    // Codex: MCP servers come from config; pass ours inline via -c and use read-only sandbox (our tools do the writing).
    proc = spawn(codex, [
      "-a", "never", "exec", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", "--ignore-rules", "-s", "read-only", "--color", "never", "--json",
      "-c", `model_catalog_json=${JSON.stringify(catalogPath)}`,
      ...(process.env.RETAKE_CODEX_MODEL ? ["-m", process.env.RETAKE_CODEX_MODEL] : []),
      ...(process.env.RETAKE_CODEX_REASONING ? ["-c", `model_reasoning_effort=${JSON.stringify(process.env.RETAKE_CODEX_REASONING)}`] : []),
      "-c", `mcp_servers.retake.command=${JSON.stringify(tools.command)}`,
      "-c", `mcp_servers.retake.args=${JSON.stringify(tools.args)}`,
      "-c", `mcp_servers.retake.env={${Object.entries(toolEnv).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join(",")}}`,
      "-c", "mcp_servers.retake.required=true",
      "-",
    ], { env, cwd: input.root, stdio: ["pipe", "pipe", "pipe"] });
  }
  s.proc = proc;
  proc.stdin?.write(brief(input));
  proc.stdin?.end();

  let buf = "";
  proc.stdout?.on("data", (chunk: Buffer) => {
    buf += chunk.toString();
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith("{")) continue;
      try { handle(s, JSON.parse(line)); } catch { /* ignore */ }
    }
  });
  proc.stderr?.on("data", (c: Buffer) => { const t = c.toString().trim(); if (t && !/SessionEnd hook|hook_/.test(t)) push(s, "line", `· ${t.slice(0, 200)}`); });
  proc.on("close", (code) => {
    const tail = buf.trim();
    if (tail.startsWith("{")) { try { handle(s, JSON.parse(tail)); } catch { /* ignore */ } }
    s.done = true;
    s.code = code;
    if (!s.demo && s.lastDemo) { s.demo = s.lastDemo; s.onDemo?.(s.demo); }
    if (!s.summary) {
      // Say why, in the words the person can act on. The window shows only
      // this summary when a run fails, so "the details above" pointed at
      // nothing — while the real reason was an expired sign-in.
      const said = [...s.lines].reverse().map((l) => String(l).replace(/^[·✓✗→\s]+/, "").trim()).find(Boolean) ?? "";
      s.summary = s.lastMessage || (code === 0
        ? "The operator finished without creating a demo. Please try the request again."
        : operatorFailure(input.provider, said));
      if (code !== 0 && needsSignIn(said)) s.signIn = input.provider;
    }
    // A task that used Retake but never called `done` is incomplete, even if
    // the agent process itself happened to exit cleanly.
    if (s.code === 0 && s.usedTools && !s.demo) s.code = 2;
    push(s, "done", { code: s.code, summary: s.summary, demo: s.demo, cost: s.cost, turns: s.turns, signIn: s.signIn });
    fs.rmSync(cfgPath, { force: true });
    if (catalogPath) fs.rmSync(catalogPath, { force: true });
  });
  return s;
}

/** Turn the CLI's event stream into plain lines for the page. */
function handle(s: Session, d: Record<string, unknown>) {
  const type = d.type as string;
  if (type === "assistant") {
    const content = ((d.message as { content?: { type: string; text?: string; name?: string; input?: Record<string, unknown> }[] })?.content) ?? [];
    for (const c of content) {
      if (c.type === "tool_use") {
        const name = String(c.name ?? "").replace(/^mcp__retake__/, "");
        const inp = c.input ?? {};
        const what = name === "dry" || name === "run" || name === "render" || name === "receipts" || name === "read_manifest" ? `${name} ${inp.name ?? ""}${inp.preview === false ? " (final)" : ""}` : name === "scout" ? `scout ${inp.url ?? ""}` : name === "read_project" ? `read ${inp.dir ?? ""}` : name === "edit" ? `edit ${inp.name ?? ""} (${(inp.edits as unknown[] | undefined)?.length ?? 0} change${((inp.edits as unknown[] | undefined)?.length ?? 0) === 1 ? "" : "s"})` : name;
        push(s, "tool", what);
      } else if (c.type === "text" && c.text && c.text.trim()) {
        push(s, "thought", c.text.trim().slice(0, 300));
      }
    }
  } else if (type === "result") {
    s.cost = Number(d.total_cost_usd ?? 0) || undefined;
    s.turns = Number(d.num_turns ?? 0) || undefined;
    if (d.subtype && d.subtype !== "success") push(s, "line", `✗ operator stopped: ${d.subtype}`);
  } else if (type === "item" || type === "event" || type === "item.started" || type === "item.completed") {
    // Current Codex JSONL uses item.started/item.completed. Keep the older
    // names too so Retake works across CLI upgrades.
    const it = d.item as {
      type?: string;
      text?: string;
      tool?: string;
      arguments?: Record<string, unknown>;
      status?: string;
      error?: { message?: string } | null;
    } | undefined;
    if (it?.type === "mcp_tool_call") {
      s.usedTools = true;
      const name = String(it.tool ?? "tool").replace(/^mcp__retake__/, "");
      const inp = it.arguments ?? {};
      if (type === "item.started" || type === "item") {
        const what = name === "dry" || name === "run" || name === "render" || name === "receipts" || name === "read_manifest"
          ? `${name} ${inp.name ?? ""}${inp.preview === false ? " (final)" : ""}`
          : name === "scout" ? `scout ${inp.url ?? ""}`
          : name === "read_project" ? `read ${inp.dir ?? ""}`
          : name === "edit" ? `edit ${inp.name ?? ""} (${(inp.edits as unknown[] | undefined)?.length ?? 0} change${((inp.edits as unknown[] | undefined)?.length ?? 0) === 1 ? "" : "s"})`
          : name;
        push(s, "tool", what);
      }
      if (type === "item.completed" && it.error?.message) push(s, "line", `✗ ${name}: ${it.error.message}`);
      if (type === "item.completed" && name === "run" && it.status === "completed" && typeof inp.name === "string") s.lastDemo = inp.name;
    } else if (type === "item.completed" && it?.type === "agent_message" && it.text?.trim()) {
      s.lastMessage = it.text.trim();
      push(s, "thought", s.lastMessage.slice(0, 500));
    } else if (it?.text) {
      push(s, "thought", it.text.slice(0, 300));
    }
  } else if (type === "turn.failed" || type === "error") {
    const err = d.error as { message?: string } | string | undefined;
    const message = typeof err === "string" ? err : err?.message;
    push(s, "line", `✗ ${message || "The operator failed."}`);
  }
}

// --- pending questions / approvals ------------------------------------------

export function addPending(s: Session, kind: Pending["kind"], text: string, detail?: string): Pending {
  const p: Pending = { id: "q" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), kind, text, detail, answered: false, at: Date.now() };
  s.pending.push(p);
  push(s, "pending", p);
  return p;
}
export function answerPending(s: Session, id: string, answer: string): boolean {
  const p = s.pending.find((x) => x.id === id);
  if (!p) return false;
  p.answered = true; p.answer = answer;
  push(s, "answered", { id, answer });
  return true;
}
/** Why the agent stopped, as something to do about it. */
export const needsSignIn = (said: string) => /authenticat|oauth|sign(ed)? ?in|log(ged)? ?in|unauthori[sz]ed|\b401\b|token.*(expired|refresh)|session expired/i.test(said);

export function operatorFailure(provider: "claude-code" | "codex", said: string): string {
  const agent = provider === "codex" ? "Codex" : "Claude Code";
  if (needsSignIn(said)) {
    return `${agent} needs you to sign in again — its login has expired. Open a terminal, run \`${provider === "codex" ? "codex login" : "claude auth login"}\` and sign in, then press Try again.`;
  }
  if (/rate.?limit|usage limit|quota|\b429\b/i.test(said)) return `${agent} has hit its usage limit. Try again when it resets.`;
  return said ? `${agent} stopped before the demo was ready: ${said.slice(0, 240)}` : `${agent} stopped before the demo was ready, without saying why. Press Try again.`;
}

/* ─── signing the agent in ───────────────────────────────────────────────
   The window makes drafts with the person's own coding agent, signed in to
   their own account. When that sign-in has expired, the agent's OWN login
   runs — it opens the provider's page in the browser. Retake never sees a
   password or a token; it only asks the agent whether it is signed in. */

const SIGN_IN: Record<"claude-code" | "codex", { login: string[]; status: string[]; bin: string }> = {
  "claude-code": { bin: "claude", login: ["auth", "login"], status: ["auth", "status"] },
  codex: { bin: "codex", login: ["login"], status: ["login", "status"] },
};

type Login = { proc: ChildProcess; code: number | null; url?: string };
const logins = new Map<string, Login>();

export function startSignIn(provider: "claude-code" | "codex"): { url?: string } {
  const prev = logins.get(provider);
  if (prev && prev.code === null) return { url: prev.url };
  const c = SIGN_IN[provider];
  const proc = spawn(c.bin, c.login, { stdio: ["ignore", "pipe", "pipe"], env: agentEnv() });
  const login: Login = { proc, code: null };
  // If the agent cannot open the browser itself, it prints the page to open.
  const look = (b: Buffer) => { const m = /https:\/\/[^\s"']+/.exec(b.toString()); if (m && !login.url) login.url = m[0]; };
  proc.stdout?.on("data", look);
  proc.stderr?.on("data", look);
  proc.on("close", (code) => { login.code = code ?? 1; });
  proc.on("error", () => { login.code = 1; });
  logins.set(provider, login);
  return {};
}

export function signedIn(provider: "claude-code" | "codex"): boolean {
  const c = SIGN_IN[provider];
  try {
    const out = execFileSync(c.bin, c.status, { encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "pipe"], env: agentEnv() });
    if (provider === "claude-code") return JSON.parse(out).loggedIn === true;
    return /^\s*logged in/im.test(out);
  } catch { return false; }
}

/** The same question, off the window's thread: asked before a draft starts, so a person who is not
    signed in is told so at once, never first told the draft is being made. */
export function signedInSoon(provider: "claude-code" | "codex"): Promise<boolean> {
  const c = SIGN_IN[provider];
  return new Promise((done) => execFile(c.bin, c.status, { encoding: "utf8", timeout: 10_000, env: agentEnv() }, (_e, out) => {
    const said = String(out || "");
    if (provider === "claude-code") { try { done(JSON.parse(said).loggedIn === true); } catch { done(false); } }
    else done(/^\s*logged in/im.test(said));
  }));
}

export function signInState(provider: "claude-code" | "codex"): { signedIn: boolean; waiting: boolean; url?: string; failed: boolean } {
  const l = logins.get(provider);
  const ok = signedIn(provider);
  return { signedIn: ok && (!l || l.code !== null), waiting: !!l && l.code === null, url: l?.url, failed: !!l && l.code !== null && l.code !== 0 && !ok };
}

export function markDone(s: Session, summary: string, demo?: string) { s.summary = summary; s.demo = demo; if (demo) s.onDemo?.(demo); push(s, "line", `✓ ${summary}`); }
export function stopSession(s: Session) { s.proc?.kill("SIGTERM"); }
