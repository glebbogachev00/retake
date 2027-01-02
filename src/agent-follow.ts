/**
 * What the person's coding agent is doing for the page they asked from, in one sentence.
 *
 * Every page that offers "Or ask your coding agent" used to stay exactly as it was after the person pasted the
 * words into their agent: nothing said the agent had started, what it was doing or that it had finished. The
 * agent's work is already written down (src/activity-log.ts: each tool it calls, with its progress and the line
 * it leaves), and the quick reads that leave no line are passed to the window as they happen ("touches"). This
 * reads both for one page: since the page was opened, only what belongs to that page's kind of work, and says
 * where it has got to: waiting, on it (what now, how far), needs you, ready (and where to see it), or stopped
 * (in plain words).
 */
import { readCalls, plain, humanName, type Call } from "./activity-log.js";
import { plainError } from "./plain-error.js";

/** Which page asked: Show's new demo, Watch's add an app, Watch's how it starts, Vandal, Prototype. */
export type FollowKind = "demo" | "test" | "start" | "vandal" | "prototype";
/** A quick read the agent made through Retake that leaves no line in Activity (the routine, a look at the app). */
export type Touch = { at: number; tool: string };
export type Follow = {
  state: "idle" | "working" | "needs" | "ready" | "stopped";
  /** The one sentence: "Your agent is on it". Empty while idle. */
  say: string;
  /** What it is doing now, in a person's words: "Recording". */
  stage: string;
  step?: number;
  total?: number;
  /** When the agent's first thing for this page began (ms): the page's clock counts from it. */
  startedAt?: number;
  /** Where the result is, and the button's words. */
  href?: string;
  button?: string;
  /** What stopped it, in plain words. */
  error?: string;
};

// ---------- which tools belong to which page ----------

const SHARED = new Set(["about", "ports", "start_app", "wait_for_url", "login", "secrets", "ask", "env", "read_project", "scout", "doctor", "install", "ui"]);
const DEMO = new Set(["routine", "routine_apply", "style", "intent", "look_reference", "plan", "plan_set", "plan_mark", "list_demos", "read_manifest", "write_manifest",
  "draft", "new", "describe", "validate", "edit", "dry", "run", "render", "verify", "sense", "sweep", "check", "stitch", "destroy", "flag", "fixed", "unflag", "done", "receipts", "notes", "ideas", "calibrate", "heal", "share"]);
const TEST = new Set(["watch_suggest", "watch_write", "watch", "watch_spot", "watch_share", "to_approve"]);
const belongs = (kind: FollowKind, tool: string): boolean => {
  if (SHARED.has(tool) || kind === "prototype") return true;
  if (kind === "demo") return DEMO.has(tool);
  if (kind === "test" || kind === "start") return TEST.has(tool);
  if (kind === "vandal") return tool === "vandal" || TEST.has(tool);
  return false;
};

// ---------- a person's words for what it is doing ----------

export function stageOf(tool: string, label?: string): string {
  switch (tool) {
    case "run": return label === "Rendering the video" ? "Making the video" : "Recording";
    case "render": case "stitch": return "Making the video";
    case "draft": case "new": case "describe": case "write_manifest": case "edit": case "validate": case "routine_apply": case "plan_set": return "Writing the demo’s steps";
    case "dry": case "destroy": return "Trying each step";
    case "verify": case "sense": case "sweep": case "check": case "fixed": case "flag": case "unflag": return "Checking the video";
    case "routine": case "style": case "intent": case "look_reference": case "plan": case "list_demos": case "read_manifest": case "notes": return "Reading how your demos should look";
    case "read_project": case "scout": return "Looking at your app";
    case "start_app": case "wait_for_url": return "Starting your app";
    case "login": return "Waiting for you to sign in";
    case "secrets": return "Waiting for a value from you";
    case "ask": return "Waiting for your answer";
    case "watch_suggest": return "Looking around your app for tests";
    case "watch_write": return "Writing the tests";
    case "watch": return "Running the tests";
    case "watch_spot": return "Reading what Watch spotted";
    case "watch_share": return "Making a page to send";
    case "vandal": return "Trying to break your app";
    case "to_approve": return "Adding to Screening";
    case "done": return "Finishing";
    default: return "Getting ready";
  }
}

/** Where a finished call's result is, when it is one a person would go and see. */
function resultOf(c: Call): { say: string; href: string; button: string } | null {
  const r = c.ref ?? {};
  const demo = r.demo && /^[a-z0-9][a-z0-9-]*$/.test(r.demo) ? r.demo : null;
  if ((c.tool === "run" || c.tool === "render" || c.tool === "done") && c.ok && demo) return { say: "Your demo is ready", href: `/demos#demo=${demo}`, button: "Watch it" };
  if (c.tool === "watch" && r.sessions?.length) return { say: plain(c.line), href: r.sessions.length === 1 ? `/watch/${encodeURIComponent(r.sessions[0])}` : "/watch/sessions", button: "Watch the run" };
  if (c.tool === "watch_write" && c.ok && r.journeys?.length) return { say: plain(c.line), href: r.journeys.length === 1 ? `/watch/j/${encodeURIComponent(r.journeys[0])}` : "/watch", button: r.journeys.length === 1 ? "See the test" : "See the tests" };
  if (c.tool === "vandal" && r.vandal?.project) return { say: plain(c.line), href: `/watch/vandal?project=${encodeURIComponent(r.vandal.project)}`, button: "See what happened" };
  if (c.tool === "to_approve" && c.ok) return { say: plain(c.line), href: "/watch/screening", button: "Open Screening" };
  return null;
}

/** A failed call the agent is likely still fixing is said as it is for this long; after it, it stopped. */
export const STOPPED_AFTER_MS = 90_000;
/** Nothing new for this long, with nothing running and no result: the agent has paused. */
export const PAUSED_AFTER_MS = 3 * 60_000;
/** A call still running is followed even when it began before the page was opened, up to this long before. */
const RUNNING_FROM_MS = 65 * 60_000;

/** Where the agent has got to for one page. `calls` newest first (readCalls), `touches` any order. */
export function follow(calls: Call[], touches: Touch[], o: { since: number; kind: FollowKind; now?: number }): Follow {
  const now = o.now ?? Date.now();
  const at = (iso: string | null) => (iso ? Date.parse(iso) : 0);
  const mine = calls.filter((c) => belongs(o.kind, c.tool) && (at(c.startedAt) >= o.since || (c.running && now - at(c.startedAt) < RUNNING_FROM_MS)));
  const quick = touches.filter((t) => t.at >= o.since && belongs(o.kind, t.tool));
  if (!mine.length && !quick.length) return { state: "idle", say: "", stage: "" };
  const startedAt = Math.min(...mine.map((c) => at(c.startedAt)), ...quick.map((t) => t.at));
  const base = { startedAt };
  // What is going on now: the newest call still running wins over anything quick around it.
  const running = mine.filter((c) => c.running).sort((a, b) => at(b.startedAt) - at(a.startedAt))[0];
  if (running) {
    const p = running.progress ?? null;
    const needs = running.tool === "login" || running.tool === "secrets" || running.tool === "ask" || (running.tool === "approvals");
    // A sign-in it waits on: the one button to the form. Show opens it over its own page (again, after Not now);
    // Watch keeps it in Activity.
    const signIn = running.tool === "login" ? { href: o.kind === "demo" ? "/demos#sign-in" : "/watch/activity", button: "Sign in" } : {};
    return { ...base, state: needs ? "needs" : "working", say: needs ? "Your agent needs you" : "Your agent is on it", stage: stageOf(running.tool, p?.label),
      ...(p && p.step && p.total ? { step: p.step, total: p.total } : {}), ...signIn };
  }
  // Else the newest thing it did, ended or quick.
  const ended = mine.filter((c) => c.endedAt).sort((a, b) => at(b.endedAt) - at(a.endedAt))[0];
  const touch = [...quick].sort((a, b) => b.at - a.at)[0];
  const lastAt = Math.max(ended ? at(ended.endedAt) : 0, touch ? touch.at : 0);
  if (touch && (!ended || touch.at > at(ended.endedAt))) {
    const quiet = now - touch.at > PAUSED_AFTER_MS;
    return { ...base, state: "working", say: quiet ? "Your agent has paused" : "Your agent is on it", stage: stageOf(touch.tool) };
  }
  const c = ended!;
  const res = resultOf(c);
  if (res) return { ...base, state: "ready", say: res.say, stage: "", href: res.href, button: res.button };
  if (c.tool === "start_app" && c.ok && o.kind === "start") return { ...base, state: "ready", say: plain(c.line), stage: "" };
  if (c.tool === "watch_suggest" && c.ok && o.kind === "test") return { ...base, state: "needs", say: "Your agent has tests to suggest", stage: "Pick the ones you want in its chat" };
  if (!c.ok) {
    // By the app's name when the call names its project, else "your app": never its address.
    const said = plainError(plain(c.line), { app: c.project ? humanName(c.project) : null });
    if (now - lastAt > STOPPED_AFTER_MS) return { ...base, state: "stopped", say: "Your agent stopped", stage: "", error: said };
    return { ...base, state: "working", say: "Your agent is on it", stage: said };
  }
  if (now - lastAt > PAUSED_AFTER_MS) return { ...base, state: "working", say: "Your agent has paused", stage: plain(c.line) };
  return { ...base, state: "working", say: "Your agent is on it", stage: stageOf(c.tool) };
}

/** The same, read off disk: this workspace's Activity (outputs/activity/agent.jsonl). */
export function followNow(out: string, touches: Touch[], o: { since: number; kind: FollowKind; now?: number }): Follow {
  return follow(readCalls(out, { days: 1, now: o.now }), touches, o);
}

export const isFollowKind = (k: unknown): k is FollowKind => k === "demo" || k === "test" || k === "start" || k === "vandal" || k === "prototype";
