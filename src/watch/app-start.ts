/**
 * Starting a project's app before its tests run, so nobody starts it by hand.
 *
 * A project may know how its app starts: `start` in watch/<project>/project.json,
 *
 *   { "name": "Capture", "start": { "dir": "/Users/me/capture", "command": "npm run dev", "url": "http://localhost:3000" } }
 *
 * the app's folder, the command that starts it, and the address it answers on. Retake fills it in
 * whenever it learns it: the window's "Find out how" (the folder's own start script, found by
 * startOffer), an agent's `start_app` for that address, and `retake watch start`. A project kept
 * directly in watch/ (no folder), or one not made yet, keeps it by its address in
 * .retake/watch-starts.json until it has a folder.
 *
 * Before a run (Check again, the nightly run, `retake watch run`), a project on this computer whose
 * address does not answer is started (prepareApps), the run is told so ("Starting Capture… then
 * checking 3 tests"), and it is stopped afterwards only when Retake started it. When it cannot be
 * started, its tests are not run at all: each is kept as "not checked" (notChecked), never as broke.
 *
 * Never a secret: a command that sets a token, a key or a password is refused, never stored.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { answers, startApp, startedApps, stopApp } from "../appserver.js";
import { journeyOrigin } from "./deploys.js";
import { journeysDir, listJourneys, writeRun, type RunRecord } from "./journey-store.js";
import { listProjects, projectForSite, type Project } from "./projects.js";
import { readJson, sessionId, writeFlagsIn, writeJson, writeMeta, writeSteps } from "./session.js";

export type AppStart = { dir: string; command: string; url: string };
/** The last time Retake tried to start a project's app, for the window: why it could not, and its log. */
export type StartAttempt = { at: string; ok: boolean; why?: string; log?: string; unknown?: boolean };

const dotRetake = (root: string) => path.join(root, ".retake");
const storeFile = (root: string) => path.join(dotRetake(root), "watch-starts.json");
const attemptsFile = (root: string) => path.join(dotRetake(root), "watch-start-attempts.json");
export const startLogFile = (root: string, project: string) => path.join(dotRetake(root), "app-logs", `${project}.log`);

/** An address on this very computer: the only kind Retake can start. (A 192.168.x address is another machine.) */
export function startable(origin: string | null | undefined): boolean {
  if (!origin) return false;
  try {
    const h = new URL(origin).hostname.toLowerCase().replace(/^\[|\]$/g, "");
    return h === "localhost" || h.endsWith(".localhost") || h === "::1" || /^127\.\d+\.\d+\.\d+$/.test(h) || h === "0.0.0.0";
  } catch { return false; }
}

/** One app on this computer, however its address is written: localhost:3000, 127.0.0.1:3000 and app.localhost:3000 are one. */
export function sameApp(a: string, b: string): boolean {
  try {
    const x = new URL(a), y = new URL(b);
    if (x.origin === y.origin) return true;
    const port = (u: URL) => u.port || (u.protocol === "https:" ? "443" : "80");
    return startable(x.origin) && startable(y.origin) && port(x) === port(y);
  } catch { return false; }
}

/** Whether the app answers. *.localhost is asked as localhost: browsers resolve it there, Node may not. */
export async function appAnswers(origin: string, ms = 2500): Promise<boolean> {
  let u = origin;
  try { const x = new URL(origin); if (x.hostname.endsWith(".localhost")) { x.hostname = "localhost"; u = x.toString(); } } catch { /* asked as it is */ }
  return answers(u, ms);
}

/** A command that sets a secret on its own line (TOKEN=…, --password …) is never stored. */
const SECRET_IN_COMMAND = /\b[A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|PASS|API_?KEY|PRIVATE_?KEY|AUTH|CREDENTIALS?)[A-Z0-9_]*=|--(?:password|token|secret|api-key)\b/i;
export function checkStart(s: Partial<AppStart>): string | null {
  if (!s.dir || !s.command || !s.url) return "a start needs the app's folder, its command and its address";
  const dir = path.resolve(s.dir.replace(/^~/, os.homedir()));
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return `there is no folder at ${s.dir}`;
  if (SECRET_IN_COMMAND.test(s.command)) return "that command carries a secret, and Retake never keeps one: put it in the app's own .env and give the command without it";
  if (s.command.length > 400 || /[\n\r]/.test(s.command)) return "give the start command as one short line";
  if (!startable(s.url)) return `${s.url} is not on this computer, so Retake cannot start it`;
  return null;
}
const clean = (s: AppStart): AppStart => ({ dir: path.resolve(s.dir.replace(/^~/, os.homedir())), command: s.command.trim(), url: new URL(s.url).origin });
const valid = (v: unknown): v is AppStart => !!v && typeof v === "object" && typeof (v as AppStart).dir === "string" && typeof (v as AppStart).command === "string" && typeof (v as AppStart).url === "string";

const projectJson = (root: string, id: string) => path.join(journeysDir(root), id, "project.json");
const hasFolder = (root: string, id: string) => /^[a-z0-9][a-z0-9-]*$/.test(id) && fs.existsSync(path.join(journeysDir(root), id)) && fs.statSync(path.join(journeysDir(root), id)).isDirectory();

/** The address a project's tests are about: the first on this computer, else the first. */
export function projectOrigin(root: string, p: Project): string | null {
  const all = listJourneys(root);
  const origins = p.journeys.map((n) => all.find((j) => j.name === n)).filter((j): j is NonNullable<typeof j> => !!j).map((j) => journeyOrigin(root, j)).filter((o): o is string => !!o);
  return origins.find(startable) ?? origins[0] ?? null;
}

/** How a project's app starts, when Retake knows. */
export function readStart(root: string, projectId: string): AppStart | null {
  if (hasFolder(root, projectId)) {
    const p = readJson<{ start?: unknown }>(projectJson(root, projectId), {});
    if (valid(p.start)) return p.start;
  }
  const p = listProjects(root).find((x) => x.id === projectId);
  const origin = p ? projectOrigin(root, p) : null;
  if (!origin) return null;
  const kept = Object.entries(readJson<Record<string, unknown>>(storeFile(root), {})).find(([k, v]) => valid(v) && sameApp(k, origin))?.[1];
  return valid(kept) ? kept : null;
}

/** Keep how an app starts: in its project's project.json when it has a folder (the project given, else the one whose
    tests use that address), else by its address until a project has it. Returns the project it went to, if any. */
export function rememberStart(root: string, s: AppStart, projectId?: string | null): { project: string | null } {
  const bad = checkStart(s);
  if (bad) throw new Error(bad);
  const start = clean(s);
  const id = projectId ?? projectForSite(root, start.url).existing?.id
    ?? listProjects(root).find((p) => { const o = projectOrigin(root, p); return !!o && sameApp(o, start.url); })?.id ?? null;
  if (id && hasFolder(root, id)) {
    const f = projectJson(root, id);
    const p = readJson<Record<string, unknown>>(f, {});
    writeJson(f, { ...p, start });
    return { project: id };
  }
  fs.mkdirSync(dotRetake(root), { recursive: true });
  writeJson(storeFile(root), { ...readJson<Record<string, unknown>>(storeFile(root), {}), [start.url]: start });
  return { project: id };
}

/** A project made for an address: the start kept by that address moves into its project.json. */
export function adoptStart(root: string, projectId: string, origin: string): void {
  try {
    const kept = Object.entries(readJson<Record<string, unknown>>(storeFile(root), {})).find(([k, v]) => valid(v) && sameApp(k, origin))?.[1];
    if (valid(kept) && hasFolder(root, projectId) && !valid(readJson<{ start?: unknown }>(projectJson(root, projectId), {}).start)) rememberStart(root, kept, projectId);
  } catch { /* nothing kept */ }
}

export const readAttempt = (root: string, projectId: string): StartAttempt | null => readJson<Record<string, StartAttempt>>(attemptsFile(root), {})[projectId] ?? null;
function writeAttempt(root: string, projectId: string, a: StartAttempt | null) {
  fs.mkdirSync(dotRetake(root), { recursive: true });
  const all = readJson<Record<string, StartAttempt>>(attemptsFile(root), {});
  if (a) all[projectId] = a; else delete all[projectId];
  writeJson(attemptsFile(root), all);
}

/** Why a start failed, in words a person reads: never a flag, an exit code or a command. */
export function plainWhy(why: string | undefined): string {
  const w = String(why ?? "");
  if (/command exited/.test(w)) return "its start command stopped with an error";
  if (/nothing opened a port/.test(w)) return "nothing answered within 45 seconds of starting it";
  if (/never finished building/.test(w)) return "it started, but never finished building its first page";
  if (/answered somewhere else|another address/.test(w)) return w;
  if (/not responding|did not stop|could not be stopped/.test(w)) return "an old copy of it is stuck and would not stop";
  return w ? w.replace(/\s+—\s+(?:see|check) the log$/, "") : "it did not start";
}

export type Prepared = {
  /** Journeys whose app could not be started: none of them runs, each is kept as not checked. */
  down: Map<string, { app: string; origin: string }>;
  /** Stop what Retake started for this run. */
  stop: () => void;
};

/**
 * Before a run: every project in it whose app is on this computer and does not answer is started,
 * when Retake knows how. `say` gets one line as it happens; `starting` is told the app being started,
 * for the window's live line. What cannot be started is said once, and its tests are left out.
 */
export async function prepareApps(o: {
  root: string; journeys: { name: string; file: string }[]; say?: (l: string) => void;
  starting?: (s: { project: string; app: string; total: number } | null) => void; seconds?: number;
}): Promise<Prepared> {
  const say = o.say ?? (() => {});
  const down = new Map<string, { app: string; origin: string }>();
  const ours: string[] = [];
  const before = new Set(startedApps().map((s) => s.key));
  const names = new Set(o.journeys.map((j) => j.name));
  for (const p of listProjects(o.root)) {
    const mine = p.journeys.filter((n) => names.has(n));
    if (!mine.length) continue;
    const origin = projectOrigin(o.root, p);
    if (!origin || !startable(origin)) continue;
    if (await appAnswers(origin)) { if (readAttempt(o.root, p.id)) writeAttempt(o.root, p.id, null); continue; }
    const start = readStart(o.root, p.id);
    const leaveOut = () => { for (const n of mine) down.set(n, { app: p.name, origin }); };
    if (!start) {
      say(`${p.name} isn’t running, and Retake doesn’t know how to start it yet: its ${mine.length === 1 ? "test is" : `${mine.length} tests are`} not checked. Tell it with \`retake watch start ${p.id} --dir <the app's folder> --command "<how it starts>"\`.`);
      writeAttempt(o.root, p.id, { at: new Date().toISOString(), ok: false, unknown: true });
      leaveOut();
      continue;
    }
    say(`Starting ${p.name}… then checking ${mine.length} test${mine.length === 1 ? "" : "s"}`);
    o.starting?.({ project: p.id, app: p.name, total: mine.length });
    const port = Number(new URL(start.url).port || 80);
    // On the address its tests use: a dev server that moved to another port would answer where no test looks.
    const r = await startApp({ dir: start.dir, command: start.command, expectUrl: `http://localhost:${port}`, noRetry: true, seconds: o.seconds ?? 300, onProgress: (l) => say(`  ${l}`) });
    const logTo = startLogFile(o.root, p.id);
    try { fs.mkdirSync(path.dirname(logTo), { recursive: true }); fs.writeFileSync(logTo, r.log || ""); } catch { /* the log is a courtesy */ }
    const up = r.ok && (await appAnswers(origin, 8000));
    for (const s of startedApps()) if (!before.has(s.key) && !ours.includes(s.key)) ours.push(s.key);
    if (up) { say(`  ${p.name} is up.`); writeAttempt(o.root, p.id, { at: new Date().toISOString(), ok: true }); continue; }
    const why = r.ok ? `it answered at ${r.url}, not at ${origin}` : plainWhy(r.why);
    say(`✗ Retake couldn’t start ${p.name}: ${why}. Its tests are not checked. The log: ${path.relative(o.root, logTo) || logTo}`);
    writeAttempt(o.root, p.id, { at: new Date().toISOString(), ok: false, why, log: logTo });
    leaveOut();
  }
  o.starting?.(null);
  return { down, stop: () => { for (const k of ours) stopApp(k); ours.length = 0; } };
}

/** A test its app was not running for: kept as a run that checked nothing, with no browser opened. Watch reads it as
    the app not running (outcome.ts), never as the test breaking. */
export function notChecked(o: { root: string; out: string; journey: { name: string; file: string }; title: string; app: string; origin: string; scheduled?: boolean }): RunRecord {
  const watchRoot = path.join(o.out, "watch");
  fs.mkdirSync(watchRoot, { recursive: true });
  const now = new Date();
  const id = sessionId(o.title, now, (x) => fs.existsSync(path.join(watchRoot, x)));
  const dir = path.join(watchRoot, id);
  fs.mkdirSync(dir, { recursive: true });
  const error = `The app wasn’t running at ${o.origin}, so this test was not checked.`;
  writeMeta(dir, { id, title: o.title, startedAt: now.toISOString(), endedAt: now.toISOString(), video: null, problem: error, journey: path.basename(o.journey.file) });
  writeSteps(dir, []);
  writeFlagsIn(dir, []);
  const rec: RunRecord = { journey: o.journey.name, title: o.title, at: now.toISOString(), session: id, dir, status: "failed", scheduled: !!o.scheduled, error, steps: 0, changes: [], notChecked: true };
  writeRun(o.root, rec);
  return rec;
}
