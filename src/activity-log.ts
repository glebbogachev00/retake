/**
 * What your agent does through Retake, written down as it happens.
 *
 * Retake's MCP server sees every tool the agent calls. Each one a person would
 * care about becomes a line in outputs/activity/agent.jsonl: when it started,
 * how far along it is (for the long ones), when it ended, and one sentence in
 * a person's words ("Ran Watch: 3 of 4 passed"). The window's Activity reads
 * it back, a line per thing, and shows the one still going as it goes.
 *
 * Only summaries are ever written: never a tool's arguments, never what was
 * typed into a form, never a value from the workspace's .env. Pure reads that
 * mean nothing to a person (which ports listen, a manifest read back) are not
 * written at all.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { readEnvFile } from "./env.js";

/** What a line opens and shows: the window turns these into a picture and a link. */
export type Ref = {
  demo?: string;
  /** Watch sessions a run made. */
  sessions?: string[];
  /** Tests that were written. */
  journeys?: string[];
  vandal?: { project: string; run?: string };
  /** Screening items laid out. */
  screening?: string[];
  /** Screening, as a place (decisions read). */
  decisions?: boolean;
};
export type Progress = { step?: number; total?: number; label?: string };
type StartEv = { e: "start"; id: string; at: string; tool: string; what: string; project?: string; pid: number; fold?: string };
type ProgressEv = { e: "progress"; id: string; at: string } & Progress;
type EndEv = { e: "end"; id: string; at: string; ok: boolean; line: string; ref?: Ref; project?: string; fold?: string; drop?: boolean };
type Ev = StartEv | ProgressEv | EndEv;

/** One thing the agent did (or is doing), as read back. */
export type Call = {
  id: string; tool: string; startedAt: string; endedAt: string | null;
  /** What it is doing, for the live line ("Running Watch"). */
  what: string;
  /** What it did, once it ended ("Ran Watch: 3 of 4 passed"). */
  line: string;
  ok: boolean; project: string | null; ref: Ref; fold: string | null;
  progress: (Progress & { at: string }) | null;
  /** Still going: started, not ended, and the server that started it is alive. */
  running: boolean;
  /** How many calls this line stands for, once folded. */
  count: number;
};

export const logFile = (out: string) => path.join(out, "activity", "agent.jsonl");

// ---------- plain words, nothing secret ----------

const KEYISH = /\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|xox[abpr]|glpat|AKIA)[-_A-Za-z0-9]{8,}\b/g;
const LONG = /\b[A-Za-z0-9+/_=-]{32,}\b/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const URL_SECRET = /([?&](?:token|key|secret|password|pass|auth|code|sig)=)[^&\s]+/gi;

/** The values in the workspace's .env, so none of them is ever written down. */
export function secretsOf(root: string): string[] {
  try { return Object.values(readEnvFile(root)).map((v) => v.trim()).filter((v) => v.length >= 4); } catch { return []; }
}

/** One line a person reads: on one line, short, with anything secret-looking taken out. */
export function plain(s: string, secrets: string[] = []): string {
  let t = String(s ?? "").replace(/\s+/g, " ").trim();
  for (const v of [...secrets].sort((a, b) => b.length - a.length)) if (v && t.includes(v)) t = t.split(v).join("•••");
  t = t.replace(URL_SECRET, "$1•••").replace(KEYISH, "•••").replace(LONG, "•••").replace(EMAIL, "an e-mail address");
  return t.length > 140 ? t.slice(0, 139).trimEnd() + "…" : t;
}

/** "book-a-room" → "Book a room". */
export const humanName = (name: string) => { const t = String(name || "").replace(/[-_]+/g, " ").trim(); return t ? t[0].toUpperCase() + t.slice(1) : ""; };
const count = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
/** The app an address is, as a person says it: an address on this computer is "your app", a site its name
    ("larkspur.app"), never a port (names, not codes). */
export const appOf = (u: string) => {
  try {
    const h = new URL(/^[a-z]+:\/\//i.test(u) ? u : `http://${u}`).hostname.replace(/^www\./, "");
    return !h || /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/i.test(h) || /\.localhost$/i.test(h) ? "your app" : h;
  } catch { return "your app"; }
};

/** A demo's title as written in its manifest, else its name in words. */
export function demoTitle(demosDir: string, name: string, yaml?: string): string {
  const from = (src: string) => { try { const t = (YAML.parse(src) as { title?: unknown } | null)?.title; return typeof t === "string" && t.trim() ? t.trim() : null; } catch { return null; } };
  if (yaml) { const t = from(yaml); if (t) return t; }
  try { const t = from(fs.readFileSync(path.join(demosDir, `${name}.yaml`), "utf8")); if (t) return t; } catch { /* not written yet */ }
  return humanName(name);
}

// ---------- which tools are worth a line, and their words ----------

type Args = Record<string, unknown>;
type Words = { what: string; line: string; project?: string; fold?: string; ref?: Ref };
type Ctx = { demos: string; root?: string };

/** The words for a call before it has a result: what the live line says, and the line it leaves when nothing more
    precise was said. Null: not worth a line (a pure read, or nothing a person would recognise). */
export function wordsFor(tool: string, a: Args, ctx: Ctx): Words | null {
  const s = (k: string) => (typeof a[k] === "string" ? (a[k] as string) : "");
  const demo = () => demoTitle(ctx.demos, s("name"), tool === "write_manifest" ? s("yaml") : undefined);
  const project = s("project") || undefined;
  switch (tool) {
    case "start_app": return { what: "Starting your app", line: "Started your app" };
    case "secrets": { const n = Array.isArray(a.names) ? a.names.length : 1; return { what: `Waiting for you to fill in ${count(n, "value")}`, line: `Asked you for ${count(n, "value")}` }; }
    case "login": return { what: `Waiting for a sign-in to ${appOf(s("url"))}`, line: `Asked you to sign in to ${appOf(s("url"))}` };
    case "ask": return { what: "Waiting for your answer", line: "Asked you a question" };
    case "plan_set": { const n = Array.isArray(a.items) ? a.items.length : 0; return { what: "Planning demos", line: n ? `Planned ${count(n, "demo")}` : "Made a plan" }; }
    case "write_manifest": return { what: `Writing a demo: ${demo()}`, line: `Wrote a demo: ${demo()}`, fold: `demo:${s("name")}`, ref: { demo: s("name") } };
    case "draft": return { what: `Drafting a demo: ${humanName(s("name"))}`, line: `Drafted a demo: ${humanName(s("name"))}`, fold: `demo:${s("name")}`, ref: { demo: s("name") } };
    case "edit": return { what: `Changing a demo: ${demo()}`, line: `Changed a demo: ${demo()}`, fold: `demo:${s("name")}`, ref: { demo: s("name") } };
    case "dry": return { what: `Checking every step of ${demo()}`, line: `Checked every step of ${demo()}`, fold: `dry:${s("name")}`, ref: { demo: s("name") } };
    case "run": return { what: `Recording a demo: ${demo()}`, line: `Recorded a demo: ${demo()}`, ref: { demo: s("name") } };
    case "render": return { what: `Rendering ${demo()}`, line: `Rendered ${demo()}`, fold: `render:${s("name")}`, ref: { demo: s("name") } };
    case "stitch": return { what: "Joining videos into one", line: "Joined videos into one" };
    case "verify": return { what: `Checking ${demo()} looks right`, line: `Checked ${demo()} looks right`, ref: { demo: s("name") } };
    case "sense": return { what: `Checking ${demo()} adds up`, line: `Checked ${demo()} adds up`, ref: { demo: s("name") } };
    case "sweep": return { what: `Looking at every frame of ${demo()}`, line: `Looked at every frame of ${demo()}`, ref: { demo: s("name") } };
    case "destroy": return { what: `Trying ways to break ${demo()}`, line: `Tried ways to break ${demo()}`, ref: { demo: s("name") } };
    case "flag": return { what: `Flagging something on ${demo()}`, line: `Flagged on ${demo()}: ${s("expect")}`, ref: { demo: s("name") } };
    case "fixed": return { what: `Checking what was flagged on ${demo()}`, line: `Checked what was flagged on ${demo()}`, ref: { demo: s("name") } };
    case "unflag": return { what: `Taking a flag off ${demo()}`, line: `Stopped watching a flag on ${demo()}`, ref: { demo: s("name") } };
    case "heal": return a.apply === true ? { what: "Putting back recordings", line: "Put back recordings the window could not show" } : null;
    case "share": { const n = Array.isArray(a.demos) ? a.demos.length : 1; return { what: "Making a page to share", line: `Made a page to share: ${count(n, "recording")}` }; }
    case "watch_share": return { what: "Making a page to send", line: a.fix === true ? "Made a page that shows a fix" : "Made a page to send about the tests" };
    case "watch": {
      if (!a.run) return null;
      // Run by its project's name, it is that project's from its first line.
      const own = ctx.root && /^[a-z0-9][a-z0-9-]*$/.test(s("run")) && fs.existsSync(path.join(ctx.root, "watch", s("run"))) ? s("run") : undefined;
      return { what: "Running Watch", line: "Ran Watch", project: own };
    }
    case "watch_suggest": return { what: `Looking around ${appOf(s("url"))} for tests worth writing`, line: `Looked around ${appOf(s("url"))} for tests worth writing` };
    case "watch_write": return { what: "Writing tests", line: "Wrote tests" };
    case "vandal": return a.fix_all === true
      ? { what: "Saving what Vandal broke for a fix", line: "Saved what Vandal broke as one fix request", project, ref: { vandal: { project: s("project") } } }
      : a.retry === true
        ? { what: `Trying again what broke in ${humanName(s("project"))}`, line: `Tried again what broke in ${humanName(s("project"))}`, project, ref: { vandal: { project: s("project") } } }
        : { what: `Vandal is loose in ${humanName(s("project"))}`, line: `Vandal ran in ${humanName(s("project"))}`, project, ref: { vandal: { project: s("project") } } };
    case "watch_spot": return { what: "Reading what Watch spotted", line: a.send_all === true ? "Sent what Watch spotted as one fix request" : "Read what Watch spotted" };
    case "taste_shape": return { what: "Shaping a screen to your taste", line: "Shaped a screen to your taste" };
    case "to_approve": return { what: `Adding to Screening: ${s("title")}`, line: `Added to Screening: ${s("title")}`, project, fold: "screening" };
    case "approvals": return { what: a.wait === true ? "Waiting for your Screening decisions" : "Reading your Screening decisions", line: "Read your Screening decisions", fold: "decisions", ref: { decisions: true } };
    case "done": return { what: "Finishing", line: s("summary") ? `Done: ${s("summary")}` : "Done", ref: s("demo") ? { demo: s("demo") } : undefined };
    default: return null;
  }
}

/** The line a run of folded calls leaves: four Screening items are one line. */
export function foldLine(fold: string, calls: Call[]): string {
  if (fold === "screening") {
    // Only what was really added is counted as added; what could not be is said beside it.
    const added = calls.filter((c) => c.ok), not = calls.length - added.length;
    if (calls.length === 1) return calls[0].line;
    const head = added.length === 1 ? added[0].line : added.length ? `Added ${added.length} things to Screening` : "";
    const tail = not ? `${not} could not be added` : "";
    return head && tail ? `${head}; ${tail}` : head || `${not} things could not be added to Screening`;
  }
  return calls[calls.length - 1].line;
}

// ---------- writing ----------

let seq = 0;
const newId = () => `${Date.now().toString(36)}${process.pid.toString(36)}${(seq++).toString(36)}`;

function append(out: string, ev: Ev): void {
  const f = logFile(out);
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.appendFileSync(f, JSON.stringify(ev) + "\n");
  } catch { /* the work matters more than its line */ }
}

/** Old lines go: a fortnight is kept, and the progress of what has ended is dropped. */
export function tidy(out: string, now = Date.now(), maxBytes = 1_000_000): void {
  const f = logFile(out);
  try { if (fs.statSync(f).size < maxBytes) return; } catch { return; }
  const evs = readEvents(out);
  const ended = new Set(evs.filter((e) => e.e === "end").map((e) => e.id));
  const keep = evs.filter((e) => now - Date.parse(e.at) < 14 * 864e5 && !(e.e === "progress" && ended.has(e.id)));
  const tmp = f + ".tmp";
  fs.writeFileSync(tmp, keep.map((e) => JSON.stringify(e)).join("\n") + (keep.length ? "\n" : ""));
  fs.renameSync(tmp, f);
}

/** A call being written down: started now, said as it goes, ended once. */
export type Logged = {
  id: string;
  /** How far along it is. Written only when it moved (a new step, a new label), at most every second. */
  progress(p: Progress): void;
  /** What it did, in the handler's own words, when it knows better than the default. */
  say(line: string, more?: { ref?: Ref; project?: string; ok?: boolean }): void;
  /** Nothing happened a person would want a line for (it was refused, or there was nothing to do): the line goes. */
  drop(): void;
  end(ok: boolean): void;
};

export function startCall(o: { out: string; root: string; tool: string; words: Words; now?: () => number; onWrite?: (ev: Ev) => void }): Logged {
  const now = o.now ?? Date.now;
  const secrets = secretsOf(o.root);
  const id = newId();
  const w = o.words;
  const write = (ev: Ev) => { append(o.out, ev); o.onWrite?.(ev); };
  tidy(o.out);
  write({ e: "start", id, at: new Date(now()).toISOString(), tool: o.tool, what: plain(w.what, secrets), ...(w.project ? { project: w.project } : {}), pid: process.pid, ...(w.fold ? { fold: w.fold } : {}) });
  let last = { key: "", at: 0 };
  let said: { line?: string; ref?: Ref; project?: string; ok?: boolean; drop?: boolean } = {};
  let ended = false;
  return {
    id,
    progress(p) {
      if (ended) return;
      const label = p.label ? plain(p.label, secrets) : undefined;
      const key = `${p.step ?? ""}/${p.total ?? ""}/${label ?? ""}`;
      const t = now();
      if (key === last.key || t - last.at < 1000) return;
      last = { key, at: t };
      write({ e: "progress", id, at: new Date(t).toISOString(), ...(p.step !== undefined ? { step: p.step } : {}), ...(p.total !== undefined ? { total: p.total } : {}), ...(label ? { label } : {}) });
    },
    say(line, more = {}) { said = { ...said, line, ...more }; },
    drop() { said = { ...said, drop: true }; },
    end(ok) {
      if (ended) return;
      ended = true;
      const project = said.project ?? w.project;
      const ref = { ...(w.ref ?? {}), ...(said.ref ?? {}) };
      write({ e: "end", id, at: new Date(now()).toISOString(), ok: said.ok ?? ok, line: plain(said.line ?? (ok ? w.line : `${w.line}: it did not finish`), secrets),
        ...(Object.keys(ref).length ? { ref } : {}), ...(project ? { project } : {}), ...(w.fold ? { fold: w.fold } : {}), ...(said.drop ? { drop: true } : {}) });
    },
  };
}

// ---------- the call going on now, for the handler's code ----------

const current = new AsyncLocalStorage<Logged>();
/** Run `work` as this call: progress() and said() inside it reach its line. */
export const withCall = <T>(c: Logged, work: () => Promise<T>) => current.run(c, work);
/** How far along the call going on now is. */
export const progressNow = (p: Progress) => current.getStore()?.progress(p);
/** What the call going on now did, in words a person reads. */
export const said = (line: string, more?: { ref?: Ref; project?: string; ok?: boolean }) => current.getStore()?.say(line, more);
/** The call going on now leaves no line. */
export const dropped = () => current.getStore()?.drop();

// ---------- reading ----------

function readEvents(out: string): Ev[] {
  let raw = "";
  try { raw = fs.readFileSync(logFile(out), "utf8"); } catch { return []; }
  const evs: Ev[] = [];
  for (const l of raw.split("\n")) {
    if (!l.trim()) continue;
    try { const e = JSON.parse(l) as Ev; if (e && typeof e.id === "string" && typeof e.at === "string") evs.push(e); } catch { /* a torn line */ }
  }
  return evs;
}

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; } };
/** Longer than any tool takes (a take's own ceiling is an hour): it was dropped. */
const GONE_MS = 65 * 60_000;

/** Every call written, newest first, within `days`. A call whose server is gone is ended where it stopped. */
export function readCalls(out: string, o: { days?: number; now?: number; isAlive?: (pid: number) => boolean } = {}): Call[] {
  const now = o.now ?? Date.now(), isAlive = o.isAlive ?? alive;
  const by = new Map<string, Call & { pid: number; lastAt: string }>();
  for (const e of readEvents(out)) {
    if (e.e === "start") {
      by.set(e.id, { id: e.id, tool: e.tool, startedAt: e.at, endedAt: null, what: e.what, line: e.what, ok: true, project: e.project ?? null, ref: {}, fold: e.fold ?? null, progress: null, running: true, count: 1, pid: e.pid, lastAt: e.at });
      continue;
    }
    const c = by.get(e.id);
    if (!c) continue;
    c.lastAt = e.at;
    if (e.e === "progress") c.progress = { at: e.at, ...(e.step !== undefined ? { step: e.step } : {}), ...(e.total !== undefined ? { total: e.total } : {}), ...(e.label ? { label: e.label } : {}) };
    else if (e.drop) by.delete(e.id);
    else { c.endedAt = e.at; c.line = e.line; c.ok = e.ok; c.ref = e.ref ?? {}; c.project = e.project ?? c.project; c.fold = e.fold ?? c.fold; c.running = false; c.progress = null; }
  }
  const out2: Call[] = [];
  for (const c of by.values()) {
    if (c.running && (!isAlive(c.pid) || now - Date.parse(c.lastAt) > GONE_MS)) {
      // Its server went away before it ended: ended where it was last heard from.
      c.running = false; c.endedAt = c.lastAt; c.ok = false; c.line = `${c.what}: it stopped before it finished`; c.progress = null;
    }
    if (now - Date.parse(c.startedAt) > (o.days ?? 14) * 864e5) continue;
    const { pid: _p, lastAt: _l, ...rest } = c;
    out2.push(rest);
  }
  return out2.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

/** Calls that say the same thing one after another (four items laid out in Screening, three edits to one demo) are
    one line. Newest first in, newest first out. */
export function foldCalls(calls: Call[], gapMs = 20 * 60_000): Call[] {
  const res: Call[] = [];
  let run: Call[] = [];
  const flush = () => {
    if (!run.length) return;
    const newest = run[0], oldest = run[run.length - 1];
    const asc = [...run].reverse();
    const ref: Ref = {};
    for (const c of asc) {
      for (const k of ["sessions", "journeys", "screening"] as const) if (c.ref[k]) ref[k] = [...(ref[k] ?? []), ...c.ref[k]!];
      if (c.ref.demo) ref.demo = c.ref.demo;
      if (c.ref.vandal) ref.vandal = c.ref.vandal;
      if (c.ref.decisions) ref.decisions = true;
    }
    res.push({ ...newest, startedAt: oldest.startedAt, line: run.length > 1 && newest.fold ? foldLine(newest.fold, asc) : newest.line, ok: run.every((c) => c.ok) || newest.ok, ref, count: run.reduce((a, c) => a + c.count, 0) });
    run = [];
  };
  for (const c of calls) {
    const prev = run[run.length - 1];
    if (prev && !c.running && !prev.running && c.fold && c.fold === prev.fold && Date.parse(prev.startedAt) - Date.parse(c.endedAt ?? c.startedAt) < gapMs) { run.push(c); continue; }
    flush();
    if (c.running) res.push(c); else run = [c];
  }
  flush();
  return res;
}
