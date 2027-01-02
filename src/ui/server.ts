/**
 * `retake ui` — the one-window loop: pick or describe a demo → edit → run →
 * watch → fix → run. A tiny local HTTP server, no framework, no build step.
 *
 *   GET  /                          the page
 *   GET  /api/demos                 [{name,title,file,lastTake}]
 *   GET  /api/demos/:name           { yaml }
 *   PUT  /api/demos/:name           { yaml }  → validate + save
 *   POST /api/demos                 { name, url, describe } → starter manifest
 *   POST /api/describe              { name, url, describe } → scout + model → draft manifest (saved)
 *   GET  /api/provider              { active, available }
 *   GET  /api/presets               [{name, ...}]
 *   GET  /api/releases              what's new, from site/releases.json
 *   GET/PUT/DELETE /api/drafts/:id   an unfinished "new demo" (auto-saved as you go)
 *   DELETE /api/demos/:name         remove a demo (manifest + outputs)
 *   PATCH /api/demos/:name/settings { preset?, layout?, camera?, cursor? } → edits keys, keeps comments
 *   PATCH /api/demos/:name/scene    { label, caption?, camera?, zoom?, holdMs? } → edits one scene in place
 *   PATCH /api/demos/:name/trim     { head, tail } → seconds cut from the finished video
 *   POST /api/run/:name             start a run; returns { runId }
 *   GET  /api/run/:name/stream      SSE: log lines, then `done`
 *   GET  /api/take/:name            outputs/<name>/take.json (+ proof-log text)
 *   GET  /out/:name/<file>          artifacts (mp4/gif/png/md)
 */
import { FETCH_STOPPED, ONE_MORE_DOWNLOAD, browserPart, fetchProgress, stopFetch } from "../browser-home.js";
import { plainError } from "../plain-error.js";
const RAW_ERROR = /net::ERR_|\b(?:page|locator|frame)\.\w+: |Timeout \d+ms exceeded|strict mode violation|ECONNREFUSED|ENOTFOUND/;
import "../self-repair.js";
import { hasLogin, loginStoreWords, saveLogin, siteOf } from "../logins.js";
import { openHandSignIn, sessionAgeHours, sessionPathFor, type HandSignIn } from "../signin.js";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, execFileSync, spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import { Manifest, loadManifest } from "../manifest.js";
import { PRESETS } from "../presets.js";
import { draftManifest, loadDotenv, pickProvider, proposeEdits, providerStatus, scout, suggestIdeas, type Scout } from "../describe.js";
import { applyEdits, receiptsFor } from "../edits.js";
import { dryRun } from "../dryrun.js";
import { startOperator, getSession, addPending, answerPending, markDone, stopSession, liveSessions, signedInSoon } from "../operator/run.js";
import { ffmpegBin, gifskiBin, makeGif } from "../render.js";
import { restorePrevious, type Take } from "../record.js";
import { digest } from "../digest.js";
import { readFlags } from "../ext/flags.js";
import { findOrphans } from "../ext/heal.js";
import { readChecks } from "../ext/checked.js";
import { productName } from "../ext/intent.js";
import { projectForSite } from "../watch/projects.js";
import { hostName } from "../watch/names.js";
import { running } from "../progress.js";
import { followNow, isFollowKind, type Touch } from "../agent-follow.js";
import { MAX_BODY, checkRequest, clearToken, clearWindow, newToken, readBodyLimited, readToken, writeToken, writeWindow } from "./guard.js";
import { updateRoutes } from "./update-routes.js";
import { busyRuns } from "../busy.js";
import { startOffer, startApp, listeningPorts } from "../appserver.js";
import { PKG_ROOT, PROJECT_ROOT, VERSION, entry, isDemoFile } from "../paths.js";
import { SECRET_NAME, missingSecrets, writeEnvFile } from "../env.js";
import { captureMatchesTake, readPreviewReceipt } from "../preview.js";
import { STYLES, VOICES, RoutineSchema, environmentFor, readRoutines, rememberNarration, starter, voiceId, writeRoutines, type Routine } from "../routine.js";
import { loadEnvSpec } from "../recording-env.js";
import { describeSchedule, readSchedule, scheduleLoaded } from "../schedule.js";
import { synthesize, voiceCachePath, LOCAL_VOICE, localModelReady } from "../voice.js";
import { SAMPLE_NAMES, SampleError, sampleOffline, voiceSample as fetchSample, type SampleName } from "../voice-samples.js";
import type { watchRoutes } from "./watch-routes.js";
import { prototypeRoutes } from "./prototype-tab.js";
import { approveRoutes } from "./approve-routes.js";

const ROOT = PROJECT_ROOT;
const DEMOS = path.join(ROOT, "demos");
/** Where takes land. Default outputs/ in the project; changeable in Settings
    (RETAKE_OUT). Read lazily so a settings change applies without a restart. */
function outRoot(): string {
  const v = process.env.RETAKE_OUT?.trim();
  return v ? path.resolve(v.replace(/^~/, os.homedir())) : path.join(ROOT, "outputs");
}
const OUT_DEFAULT = path.join(ROOT, "outputs");
const DRAFTS = path.join(ROOT, ".drafts");
const DEMO_PROJECTS = path.join(DRAFTS, "demo-projects.json");

/** Unfinished "new demo" flows. Saved on every keystroke, so walking away at
    step 4 loses nothing; named "project-N" until the person names it. */
type Draft = { id: string; name: string; url: string; project: string; describe: string; step: number; updated: string };
function listDrafts(): Draft[] {
  if (!fs.existsSync(DRAFTS)) return [];
  return fs.readdirSync(DRAFTS).filter((f) => f.endsWith(".json")).map((f) => { try { return JSON.parse(fs.readFileSync(path.join(DRAFTS, f), "utf8")) as Draft; } catch { return null; } }).filter((d): d is Draft => !!d).sort((a, b) => b.updated.localeCompare(a.updated));
}
function nextProjectName(): string {
  const taken = new Set([...listDrafts().map((d) => d.name), ...(fs.existsSync(DEMOS) ? fs.readdirSync(DEMOS).map((f) => f.replace(/\.ya?ml$/, "")) : [])]);
  for (let i = 1; ; i++) if (!taken.has(`project-${i}`)) return `project-${i}`;
}
const HERE = path.dirname(fileURLToPath(import.meta.url));

type Run = { proc: ChildProcess | null; lines: string[]; done: boolean; code: number | null; listeners: Set<http.ServerResponse>; stage: string; startedAt: number; stageAt: number; estimate: { capture: number; render: number } };

/** Push a line / stage into a run and to everyone streaming it. */
function emit(run: Run, line: string) {
  // A browser's own error in a run's line is said in plain words (src/plain-error.ts); the proof log keeps it raw.
  if (RAW_ERROR.test(line)) { const k = line.indexOf(" — "); line = k > 0 ? line.slice(0, k + 3) + plainError(line.slice(k + 3)) : line.replace(/^(✗\s*)?(.*)$/, (_m, x: string | undefined, rest: string) => (x ?? "") + plainError(rest)); }
  run.lines.push(line);
  for (const res of run.listeners) res.write(`data: ${JSON.stringify(line)}\n\n`);
}
function setStage(run: Run, stage: string) {
  run.stage = stage; run.stageAt = Date.now();
  for (const res of run.listeners) res.write(`event: stage\ndata: ${JSON.stringify({ stage, at: run.stageAt, estimate: run.estimate, startedAt: run.startedAt })}\n\n`);
}
function finish(run: Run, code: number) {
  run.done = true; run.code = code;
  for (const res of run.listeners) { res.write(`event: done\ndata: ${JSON.stringify({ code })}\n\n`); res.end(); }
  run.listeners.clear();
}

/** Deterministic repairs for what a dry run finds — no model needed.
    Strict-mode collision → pick the first visible match. */
function autoRepair(yamlText: string, failures: string[]): { yaml: string; fixes: string[] } {
  const fixes: string[] = [];
  const doc = YAML.parseDocument(yamlText);
  const steps = doc.get("steps") as YAML.YAMLSeq | undefined;
  for (const f of failures) {
    const m = /^✗ \[(\d+)\] \w+ (.+?) — .*strict mode violation/.exec(f);
    if (!m || !steps) continue;
    const n = steps.items[Number(m[1])] as YAML.YAMLMap;
    const sel = n && typeof n.get === "function" ? String(n.get("selector") ?? "") : "";
    if (sel && !/>> nth=/.test(sel)) { n.set("selector", `${sel} >> nth=0`); fixes.push(`step ${m[1]}: "${sel}" matched several — using the first`); }
  }
  return { yaml: doc.toString(), fixes };
}
const runs = new Map<string, Run>();

/** Stream a file out without ever letting it take the process with it.
    A read stream that fails mid-pipe — the file tidied away between stat and
    read, disk trouble, a video request abandoned half-way — emits 'error'
    with no listener, and an unhandled 'error' event is fatal to the whole
    window. Same failure family as the double writeHead below. */
const stream = (f: string, res: http.ServerResponse, opts?: { start: number; end: number }) => {
  const r = opts ? fs.createReadStream(f, opts) : fs.createReadStream(f);
  r.on("error", () => { if (!res.headersSent) res.writeHead(500); res.end(); });
  return r.pipe(res);
};

const json = (res: http.ServerResponse, code: number, body: unknown) => {
  // The catch-all funnels every route error here — including errors thrown
  // AFTER a route has started answering (a stream that broke mid-pipe, a
  // range request that went wrong). Writing a second head there is itself a
  // throw, and that one is outside any catch: one bad request took the whole
  // window down, which read as "Retake keeps disconnecting". If the head is
  // out, the answer is already decided — end the connection, never the
  // process.
  if (res.headersSent) { res.end(); return; }
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};
const readBody = (req: http.IncomingMessage) => readBodyLimited(req, MAX_BODY);
const safeName = (s: string) => /^[a-z0-9-]+$/.test(s);
const MIME: Record<string, string> = { ".mp4": "video/mp4", ".mov": "video/quicktime", ".gif": "image/gif", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf", ".md": "text/markdown", ".json": "application/json", ".html": "text/html", ".yaml": "text/yaml" };

/** Brands read in this window, waiting for the owner to keep one. */
const brandReads = new Map<string, { brand: import("../setup.js").Brand; logo?: string }>();

/** A path as routine.json writes it: relative to the workspace, or ~/. */
const routinePath = (f: string) => path.resolve(ROOT, f.replace(/^~(?=\/|$)/, os.homedir()));

/** What a person needs to see about a routine besides its settings: the
    north star, where finished videos go, what an agent reads first, and
    which app gets recorded. Facts from disk, so a missing file shows. */
function aboutRoutine(r: Routine) {
  const file = (f?: string) => (f ? { path: f, exists: fs.existsSync(routinePath(f)) } : null);
  let environment: { path: string; name?: string; port?: number } | null = null;
  const envFile = environmentFor(DEMOS, r);
  if (envFile) {
    try { const spec = loadEnvSpec(envFile); environment = { path: path.relative(ROOT, envFile), name: spec.name, port: spec.start.port }; }
    catch { environment = { path: path.relative(ROOT, envFile) }; }
  }
  let deliver: { path: string; exists: boolean; videos: number } | null = null;
  if (r.deliver) {
    const d = routinePath(r.deliver);
    const exists = fs.existsSync(d);
    deliver = { path: r.deliver.replace(os.homedir(), "~"), exists, videos: exists ? fs.readdirSync(d).filter((f) => f.endsWith(".mp4")).length : 0 };
  }
  return { reference: file(r.reference), brief: file(r.brief), environment, deliver };
}

/** A short name for "the app at this URL": the last path segment if there
    is one (demo.playwright.dev/todomvc → todomvc), else the host without
    www and TLD (www.saucedemo.com → saucedemo). localhost keeps its port —
    that is the only thing telling two local apps apart. */
function shortGroup(url: string): string {
  if (!url) return "unsorted";
  try {
    const u = new URL(url);
    // One app, one group: the Watch project already watching it, else a name from its address. Never the
    // page it opens on ("login", "orders"): demos of one app start on different pages.
    const watched = (() => { try { return projectForSite(ROOT, u.origin).existing?.name ?? null; } catch { return null; } })();
    if (watched) return watched.slice(0, 24);
    const named = hostName(u.host);
    if (named) return named.slice(0, 24);
    if (u.hostname === "localhost" || u.hostname === "127.0.0.1") return `localhost:${u.port || "80"}`;
    return u.hostname.replace(/^www\./, "").replace(/\.[a-z]{2,}$/i, "").slice(0, 24);
  } catch { return url.replace(/^https?:\/\//, "").slice(0, 24); }
}

function projectKey(project: string): string {
  return path.resolve(project.replace(/^~/, os.homedir()).trim());
}
function demoProjects(): Record<string, string> {
  try { return JSON.parse(fs.readFileSync(DEMO_PROJECTS, "utf8")) as Record<string, string>; }
  catch { return {}; }
}
function assignDemoProject(name: string, project: string) {
  const map = demoProjects();
  map[name] = projectKey(project);
  fs.mkdirSync(DRAFTS, { recursive: true });
  fs.writeFileSync(DEMO_PROJECTS, JSON.stringify(map, null, 2) + "\n");
}
function unassignDemoProject(name: string) {
  const map = demoProjects();
  if (!(name in map)) return;
  delete map[name];
  fs.writeFileSync(DEMO_PROJECTS, JSON.stringify(map, null, 2) + "\n");
}

/** Parsed manifests, keyed by path and invalidated by mtime+size.
    Listing 32 demos meant 64 YAML parses and zod validations per request —
    two seconds, on a call the window makes on load, on every agent event and
    every 30s. Nothing about a file that has not changed can have changed. */
const manifestCache = new Map<string, { key: string; manifest: ReturnType<typeof loadManifest>["manifest"] | null }>();
function cachedManifest(file: string) {
  let key: string;
  try { const st = fs.statSync(file); key = `${st.mtimeMs}:${st.size}`; } catch { manifestCache.delete(file); return null; }
  const hit = manifestCache.get(file);
  if (hit && hit.key === key) return hit.manifest;
  let manifest: ReturnType<typeof loadManifest>["manifest"] | null = null;
  try { manifest = loadManifest(file).manifest; } catch { manifest = null; }
  manifestCache.set(file, { key, manifest });
  return manifest;
}

/** Demos whose flagged list is being answered right now, so the window can
    say so and a second click cannot start a second judge. */
const CHECKING = new Set<string>();

function listDemos(project?: string) {
  if (!fs.existsSync(DEMOS)) return [];
  const wanted = project?.trim() ? projectKey(project) : null;
  const assignments = demoProjects();
  // The precedence for what a demo's folder is called, in one place, because
  // it was three places and the release note described a fourth:
  //
  //   1. a folder you assigned by hand
  //   2. a folder assigned by hand to another demo of the same app
  //   3. the name in this demo's own product note
  //   4. the name in a product note written for another demo of the same app
  //   5. the app's address, which is where this started and helps nobody
  //
  // Four is new. Writing `retake demo intent --demo checkout "# Acme"` named the
  // checkout folder and left the other six Acme demos in a fold called
  // "localhost:3200", which is the exact complaint the naming was added to
  // answer.
  const byUrl = new Map<string, string>();
  const namedByUrl = new Map<string, string>();
  for (const f of fs.readdirSync(DEMOS).filter(isDemoFile)) {
    const mm = cachedManifest(path.join(DEMOS, f));
    if (!mm) continue;
    const asg = assignments[mm.name];
    if (asg && mm.url && !byUrl.has(mm.url)) byUrl.set(mm.url, asg);
    const named = productName(DEMOS, mm.name);
    if (named && mm.url && !namedByUrl.has(mm.url)) namedByUrl.set(mm.url, named);
  }
  const listed = fs
    .readdirSync(DEMOS)
    .filter(isDemoFile)
    .map((f) => {
      const file = path.join(DEMOS, f);
      let title = "", name = f.replace(/\.ya?ml$/, ""), valid = true, url = "", settings: Record<string, unknown> = {};
      try {
        const m = cachedManifest(file);
        if (!m) throw new Error("invalid");
        title = m.title ?? "";
        name = m.name;
        url = m.url;
        settings = {
          preset: m.preset, layout: m.layout ?? "default",
          camera: typeof m.camera === "string" ? m.camera : "auto",
          cursor: m.cursor === false ? "none" : typeof m.cursor === "object" && m.cursor.style === "touch" ? "touch" : "default",
          trim: m.trim,
          tempo: m.tempo ?? 1,
          // Whether the scene lines are painted on the video: the window's Edit offers them only then.
          captions: !!m.captions,
          scenes: m.steps.filter((st) => st.action === "scene").map((st) => ({ label: st.label, caption: st.caption ?? "", holdMs: st.holdMs ?? null, camera: st.camera === "static" ? "static" : typeof st.camera === "object" && st.camera.zoom ? st.camera.zoom : "auto" })),
        };
      } catch {
        valid = false;
      }
      // A demo nobody assigned to a folder inherits the folder of any demo
      // that points at the same app — otherwise an agent's new draft for
      // Capture lands in a second "localhost:3100" fold next to "capture".
      const assigned = assignments[name] ?? (url ? byUrl.get(url) : undefined);
      // A product that has said what it is called is filed under that name.
      // Grouping by URL gave folders like "localhost:3200" — true, and no help
      // to anybody looking for their charter demos.
      const group = assigned ? path.basename(assigned) : (productName(DEMOS, name) ?? (url ? namedByUrl.get(url) : undefined) ?? shortGroup(url));
      // Heal a folder whose run was killed mid-recording: the previous take is
      // in its stash and nothing has put it back yet. The window must never
      // show someone an empty demo when their recording is safe on disk.
      if (!fs.existsSync(path.join(outRoot(), name, "take.json"))) restorePrevious(path.join(outRoot(), name));
      const take = path.join(outRoot(), name, "take.json");
      let lastTake: unknown = null;
      // Does the browser need to run again, or is a re-render enough? The
      // capture hash answers it, so the UI never has to ask the user.
      let needsRecord = true;
      if (fs.existsSync(take)) {
        try {
          const t = JSON.parse(fs.readFileSync(take, "utf8")) as Take;
          lastTake = { finishedAt: t.finishedAt, ok: t.ok, partial: t.partial ?? null, duration: Math.round((t.duration - t.trimBefore) * 10) / 10 };
          const m = loadManifest(file).manifest;
          needsRecord = !captureMatchesTake(t, m, path.dirname(file));
        } catch { /* ignore */ }
      }
      // Its poster, when its take has one: the library shows each demo as a frame on film.
      const poster = fs.existsSync(path.join(outRoot(), name, "thumbnail.png"));
      return { name, file: f, title, url, group, valid, settings, lastTake, needsRecord, poster };
    })
    .filter((demo) => !wanted || assignments?.[demo.name] === wanted);
  return [...listed, ...orphanedRecordings(listed.map((d) => d.name))].filter((demo) => !wanted || assignments?.[demo.name] === wanted);
}

/**
 * Recordings whose demo file is gone, in the shape the library expects.
 * The finding of them lives in src/ext/heal.ts so the window and `retake demo heal`
 * can never disagree about what is hidden.
 */
function orphanedRecordings(known: string[]) {
  return findOrphans(outRoot(), DEMOS)
    // Rendered, not already listed, and not a fragment. A `--from` piece of
    // another demo is iteration scratch — putting it in the library shows two
    // rows that look like failed demos and are not demos at all.
    .filter((o) => o.rendered && !o.fragment && !known.includes(o.name))
    .map((o) => ({
      name: o.name, file: "", title: o.title, url: o.url, group: productName(DEMOS, o.name) ?? shortGroup(o.url),
      valid: true, settings: {} as Record<string, unknown>,
      lastTake: o.finishedAt ? { finishedAt: o.finishedAt, ok: true, partial: null, duration: o.seconds ?? 0 } : null,
      needsRecord: true,
      /** The demo file is gone; `retake demo heal` writes it back. */
      orphan: true,
    }));
}

function starterManifest(name: string, url: string, describe: string): string {
  const doc = {
    name,
    title: describe.trim() || name,
    url,
    preset: "post-landscape",
    steps: [
      { action: "scene", label: "open", caption: describe.trim() ? describe.trim().slice(0, 60) : "Opening shot" },
      { action: "wait", ms: 1500 },
      { action: "click", selector: "TODO — a selector, e.g. button:has-text('Start')", pauseAfter: 800 },
      { action: "scene", label: "result", caption: "What just happened." },
      { action: "wait", ms: 2500 },
    ],
    outputs: { mp4: true, gif: true, thumbnail: { scene: "result" } },
  };
  return (
    `# ${describe.trim() || name}\n# Starter manifest — replace the TODO selector, add scenes. Run to see it.\n` +
    `# Describe mode will draft these steps by scouting ${url} once a model is wired in.\n\n` +
    YAML.stringify(doc)
  );
}

/** How long the last take took, per stage — the progress bar's estimate. */
function estimateFor(name: string): { capture: number; render: number } {
  const dir = path.join(outRoot(), name);
  let capture = 90, render = 45;
  try { const t = JSON.parse(fs.readFileSync(path.join(dir, "take.json"), "utf8")); if (t.captureSec) capture = t.captureSec; } catch { /* default */ }
  try { const f = JSON.parse(fs.readFileSync(path.join(dir, "facts.json"), "utf8")); const sum = Object.values(f.timings ?? {}).reduce((a: number, b) => a + Number(b), 0) as number; if (sum > 0) render = sum + 3; } catch { /* default */ }
  return { capture, render };
}

function startRun(name: string, mode: { preview?: boolean; reuse?: boolean; gif?: boolean; renderOnly?: boolean } = {}): Run {
  const existing = runs.get(name);
  if (existing && !existing.done) return existing;
  const file = fs.readdirSync(DEMOS).find((f) => f.replace(/\.ya?ml$/, "") === name);
  if (!file) throw new Error(`no demos/${name}.yaml`);
  const cli = entry("cli");
  const args = mode.renderOnly
    ? [...cli.args, "render", path.join(outRoot(), name), "--preset", "preview-fast", "--no-master", ...(mode.gif ? ["--gif"] : [])]
    : [...cli.args, "run", path.join(DEMOS, file), "--out", outRoot()];
  if (!mode.renderOnly) {
    if (mode.preview) args.push("--preview");
    else {
      if (mode.reuse) args.push("--reuse");
      if (mode.gif) args.push("--gif");
    }
  }
  const proc: ChildProcess = spawn(cli.command, args, {
    cwd: ROOT,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const est = estimateFor(name);
  if (mode.preview) est.render = Math.min(est.render, 12);
  if (mode.renderOnly) est.capture = 0;
  const run: Run = { proc, lines: [], done: false, code: null, listeners: new Set(), stage: mode.renderOnly ? "render" : "starting", startedAt: Date.now(), stageAt: Date.now(), estimate: est };
  const push = (chunk: Buffer) => {
    for (const raw of chunk.toString().split("\n")) {
      const l = raw.trimEnd();
      if (!l || /^\$ ffmpeg|zoom filter|filter graph|^>/.test(l)) continue;
      const st = /^\[stage\] (\w+)(?: (\w+))?/.exec(l);
      if (st) {
        run.stage = st[2] === "skip" ? `${st[1]}-skip` : st[1];
        run.stageAt = Date.now();
        for (const res of run.listeners) res.write(`event: stage\ndata: ${JSON.stringify({ stage: run.stage, at: run.stageAt, estimate: run.estimate })}\n\n`);
        continue;
      }
      run.lines.push(l);
      for (const res of run.listeners) res.write(`data: ${JSON.stringify(l)}\n\n`);
    }
  };
  proc.stdout?.on("data", push);
  proc.stderr?.on("data", push);
  proc.on("close", (code) => {
    run.done = true;
    run.code = code;
    for (const res of run.listeners) {
      res.write(`event: done\ndata: ${JSON.stringify({ code })}\n\n`);
      res.end();
    }
    run.listeners.clear();
  });
  runs.set(name, run);
  return run;
}

/** Read/write the .env in the project root — only the keys we own. */
function writeEnv(set: Record<string, string | undefined>) { writeEnvFile(ROOT, set); }
function envSummary() {
  return { localUrl: process.env.RETAKE_LOCAL_URL ?? "", localModel: process.env.RETAKE_LOCAL_MODEL ?? "", groq: !!process.env.GROQ_API_KEY, mistral: !!process.env.MISTRAL_API_KEY };
}
function modelSelection() {
  return { claude: process.env.RETAKE_CLAUDE_MODEL ?? "", codex: process.env.RETAKE_CODEX_MODEL ?? "", codexReasoning: process.env.RETAKE_CODEX_REASONING ?? "", groq: process.env.RETAKE_GROQ_MODEL ?? "", mistral: process.env.RETAKE_MISTRAL_MODEL ?? "", local: process.env.RETAKE_LOCAL_MODEL ?? "" };
}

/** A navigation error, said the way a person would say it. */
function unreachable(url: string, e: Error): string {
  const m = e.message;
  if (/ERR_CONNECTION_REFUSED|ECONNREFUSED/.test(m)) {
    const want = Number(new URL(url).port || 80);
    const others = listeningPorts().filter((pt) => pt !== want && pt !== 4310);
    const hint = others.length ? ` Things are running on ${others.slice(0, 6).map((pt) => ":" + pt).join(", ")} — one of those?` : "";
    return `Nothing is running at ${url}.${hint}`;
  }
  if (/ERR_NAME_NOT_RESOLVED|ENOTFOUND/.test(m)) return `Could not find ${new URL(url).host}. Check the address.`;
  if (/Timeout/.test(m)) return `${url} did not finish loading in time. Is it up?`;
  return plainError(m);
}

/** Native folder selection for the local UI. Browsers intentionally hide an
    absolute path, but Retake needs one so its operator can read the app. */
function pickFolder(): Promise<string | null> {
  return new Promise((done, fail) => {
    let command: string, args: string[];
    if (process.platform === "darwin") {
      command = "osascript";
      args = ["-e", "POSIX path of (choose folder with prompt \"Choose the app Retake should record\")"];
    } else if (process.platform === "win32") {
      command = "powershell";
      args = ["-NoProfile", "-Command", "Add-Type -AssemblyName System.Windows.Forms; $d=New-Object System.Windows.Forms.FolderBrowserDialog; if($d.ShowDialog() -eq 'OK'){$d.SelectedPath}"];
    } else {
      command = "zenity";
      args = ["--file-selection", "--directory", "--title=Choose the app Retake should record"];
    }
    execFile(command, args, { encoding: "utf8", maxBuffer: 64_000 }, (error, stdout) => {
      if (error) {
        // Native pickers use a non-zero exit when the person cancels.
        if (String((error as { code?: string | number }).code) === "1") return done(null);
        return fail(error);
      }
      done(stdout.trim().replace(/\/$/, "") || null);
    });
  });
}

const BOOT = Date.now();   // pages compare this and reload themselves after a restart

/** A live view of agent-driven work, so the app is a window and not a folder. */
type Progress = { phase: string; step: number; total: number; label: string; demo?: string; etaSec?: number; since?: number; runStart?: number; clear?: boolean; quietSec?: number };
type Activity = { active: boolean; who: string; demo?: string; lines: string[]; startedAt: number; finishedAt?: number; progress?: Progress };
const activity: Activity = { active: false, who: "", lines: [], startedAt: 0 };
const activityWatchers = new Set<(ev: { type: string; data: unknown }) => void>();
const touches: Touch[] = [];

/** An agent that stops reporting without calling done would otherwise look
    busy forever; ten quiet minutes means it is gone. */
function withStaleness(a: Activity): Activity & { stale?: boolean } {
  const last = a.lines.length ? a.startedAt : 0;
  if (a.active && Date.now() - Math.max(last, a.startedAt) > 10 * 60_000 && !a.lines.length) return { ...a, active: false, stale: true };
  return a;
}

/** An agent asking for credentials BY NAME. The window collects the values
    and they go straight into .env here — the agent only ever learns "set". */
type SecretRequest = { id: string; names: string[]; why: string; filled: boolean; at: number };
/** A demo needs to be signed in to a site. Answered once per site: a saved
    login (Keychain), or a session kept after signing in by hand. */
/** A sign-in asked for. `asker` is who asked: the window itself (a form the person opened), or an
    agent, which is waiting on the person — Watch's "Needs you", and the one Mac notification. `area` is what
    waits on it, a test (watch) or a demo (demos), when the asker said: after Save the window goes where its
    progress shows. */
type LoginRequest = { id: string; url: string; site: string; why: string; filled: false | "login" | "session"; at: number; asker: "agent" | "window"; area?: "watch" | "demos" };
const loginRequests = new Map<string, LoginRequest>();
const openLoginRequests = () => [...loginRequests.values()].filter((r) => !r.filled).map(({ id, url, site, why, at, asker, area }) => ({ id, url, site, why, at, asker, ...(area ? { area } : {}), store: loginStoreWords() }));
/** "Needs you" reaches the person even with the window behind others: one notification per ask.
    Never from a test run, nor with RETAKE_NO_NOTIFY set. */
function notifyNeedsYou(site: string): void {
  if (process.env.NODE_TEST_CONTEXT || process.env.RETAKE_NO_NOTIFY) return;
  import("../schedule.js").then(({ notify }) => notify("Retake", `Your agent needs you: sign in to ${site}`)).catch(() => {});
}
const handSignIns = new Map<string, HandSignIn>();
const secretRequests = new Map<string, SecretRequest>();
const openSecretRequests = () => [...secretRequests.values()].filter((r) => !r.filled).map(({ id, names, why }) => ({ id, names, why }));

function noteActivity(b: { line?: string; demo?: string; done?: boolean; who?: string; progress?: Progress }) {
  if (!activity.active && !b.done) { activity.active = true; activity.startedAt = Date.now(); activity.lines = []; activity.finishedAt = undefined; }
  if (b.who) activity.who = b.who;
  if (b.demo) activity.demo = b.demo;
  if (b.line) { activity.lines.push(b.line); if (activity.lines.length > 200) activity.lines.shift(); }
  if (b.progress) { activity.progress = b.progress.clear ? undefined : { ...b.progress, since: Date.now() }; if (b.progress.demo) activity.demo = b.progress.demo as string; }
  if (b.done) { activity.active = false; activity.finishedAt = Date.now(); activity.progress = undefined; }
  for (const w of activityWatchers) w({ type: b.done ? "finished" : b.progress ? "progress" : "line", data: { ...activity, latest: b.line } });
}

export function serve(port: number) {
  loadDotenv(ROOT);
  // One random token per window. Written where a local process can read it —
  // the MCP servers post progress in from outside — and inlined into the page
  // so the browser has it. A site on the open web can do neither.
  const TOKEN = newToken();
  writeToken(ROOT, TOKEN);
  // After a restart onto a new version, this process only waits for the one
  // that replaced it: the token and the window file are the successor's then.
  let successor: ChildProcess | null = null;
  for (const sig of ["exit", "SIGINT", "SIGTERM"] as const) process.on(sig, () => {
    if (sig !== "exit") successor?.kill(sig);
    if (readToken(ROOT) === TOKEN) clearToken(ROOT);
    clearWindow(ROOT);
    if (sig !== "exit") process.exit(0);
  });
  // Watch mode: a person watching an AI test their app (src/ui/watch-routes.ts).
  // A plug-in: loaded, not linked. Without it the window is Demos alone.
  const watchP: Promise<ReturnType<typeof watchRoutes> | null> = import("./watch-routes.js")
    .then((m) => m.watchRoutes({ root: ROOT, outRoot, token: TOKEN, port, activity: (type, data) => { for (const w of activityWatchers) w({ type, data }); } }))
    .catch((e) => { process.stderr.write(`Watch is not available in this window: ${(e as Error).message.split("\n")[0]}\n`); return null; });
  // Retake itself: updated, behind, or reaching the wrong Retake — one line, one button (src/ui/update-routes.ts).
  const updates = updateRoutes({
    quiet: () => busyRuns().length ? "A recording or a run is going. Restart the window when it has finished."
      : liveSessions() ? "An agent is working in this window. Restart it when the agent has finished." : null,
    restart: () => {
      // The new code on the same port: stop listening, start it, and stay
      // only to pass on its exit (whoever started this window waits on us).
      server.close();
      server.closeAllConnections();
      const cli = entry("cli");
      successor = spawn(cli.command, [...cli.args, "ui", "--port", String(port), "--foreground"], { stdio: "inherit", cwd: process.cwd(), env: process.env });
      successor.on("exit", (code) => process.exit(code ?? 0));
    },
  });
  // Prototype: the screens with versions, and the taste they left (src/ui/prototype-tab.ts).
  const proto = prototypeRoutes({ root: ROOT, outRoot, token: TOKEN, port });
  // Screening (was To approve): finished work an agent laid out, decided one item at a time (src/ui/approve-routes.ts).
  const approve = approveRoutes({ root: ROOT, token: TOKEN });
  // Vandal (src/ext/vandal.ts): let Retake loose on a project's app, keep only what broke. One run at a time, in a
  // process of its own, like a Watch run; the window reads the state it writes and shows the attempt live.
  let vandal: { child: ChildProcess; project: string; at: number } | null = null;
  const vandalApi = async (req: http.IncomingMessage, res: http.ServerResponse, url: URL, p: string): Promise<boolean> => {
    const V = await import("../ext/vandal.js");
    const okProject = (x: unknown): x is string => typeof x === "string" && /^[a-z0-9][a-z0-9-]{0,60}$/.test(x);
    const going = () => !!vandal && vandal.child.exitCode === null && vandal.child.signalCode === null;
    const loose = (args: string[], project: string) => {
      const child = spawn(process.execPath, [...process.execArgv, process.argv[1], "watch", "vandal", ...args], { cwd: ROOT, env: { ...process.env, RETAKE_UI: `http://localhost:${port}` }, stdio: "ignore" });
      vandal = { child, project, at: Date.now() };
      child.on("error", () => { vandal = null; });
    };
    // Paste a link (src/ext/vandal-link.ts): where it goes is decided here, before anything opens it.
    if (p === "/api/vandal/link") {
      const L = await import("../ext/vandal-link.js");
      if (req.method === "GET") {
        const link = going() || vandal ? L.readLink(outRoot()) : null;
        // The tests are written and Vandal has its project now: this window's run is that project's.
        if (link?.project && vandal && !vandal.project) vandal.project = link.project;
        json(res, 200, { link: link && vandal && Date.parse(link.at) >= vandal.at - 1000 ? link : null, going: going() });
        return true;
      }
      if (req.method !== "POST") return false;
      const b = JSON.parse((await readBody(req)) || "{}") as { url?: string; test?: boolean };
      if (going()) { json(res, 409, { error: "Vandal is already loose. One at a time." }); return true; }
      const d = L.decideLink(ROOT, String(b.url ?? ""), typeof b.test === "boolean" ? b.test : undefined);
      if (d.kind === "bad") { json(res, 400, { error: d.why }); return true; }
      if (d.kind === "ask") { json(res, 200, { ask: { host: d.host, question: d.question, why: d.why } }); return true; }
      if (d.kind === "no") { json(res, 200, { no: { host: d.host, line: d.line } }); return true; }
      if (d.kind === "go") { loose([d.project], d.project); json(res, 200, { started: d.project }); return true; }
      fs.rmSync(L.linkFile(outRoot()), { force: true });
      loose(["--link", d.origin], "");
      json(res, 200, { writing: d.host });
      return true;
    }
    if (p === "/api/vandal" && req.method === "GET") {
      const project = url.searchParams.get("project");
      if (!okProject(project)) { json(res, 400, { error: "Which project?" }); return true; }
      // The project screen asks only this: is there anything Vandal could bend here?
      if (url.searchParams.get("can")) { json(res, 200, { project, can: V.canBend(ROOT, project) }); return true; }
      const state = V.readState(outRoot(), project);
      const mine = going() && vandal!.project === project;
      // Pressed, and the run has not written its first line yet: starting.
      // Pressed, and the run has not said it is going yet: starting. Once it has ended (it still draws its
      // receipt for a moment after), it is finished, never starting again.
      const starting = mine && (!state || (state.phase !== "running" && !(state.endedAt && Date.parse(state.endedAt) >= vandal!.at)));
      const { listProjects } = await import("../watch/projects.js");
      const name = listProjects(ROOT).find((x) => x.id === project)?.name ?? project;
      json(res, 200, { project, name, state: starting ? null : state, receipt: state && !starting && state.phase !== "running" && state.attempts.length ? V.receiptView(state) : null, starting, running: mine && !starting && state?.phase === "running", busy: going() && vandal!.project !== project, onlyOnDemos: V.ONLY_ON_DEMOS, onJourneys: V.ON_JOURNEYS });
      return true;
    }
    if (req.method !== "POST") return false;
    const b = JSON.parse((await readBody(req)) || "{}") as { project?: string; n?: number; retry?: boolean };
    if (!okProject(b.project)) { json(res, 400, { error: "Which project?" }); return true; }
    if (p === "/api/vandal") {
      if (going()) { json(res, 409, { error: "Vandal is already loose. One at a time." }); return true; }
      // Retry what broke: only the broken lines of the last run, the same way, after a fix.
      const child = spawn(process.execPath, [...process.execArgv, process.argv[1], "watch", "vandal", b.project, ...(b.retry ? ["--retry"] : [])], { cwd: ROOT, env: { ...process.env, RETAKE_UI: `http://localhost:${port}` }, stdio: "ignore" });
      vandal = { child, project: b.project, at: Date.now() };
      child.on("error", () => { vandal = null; });
      json(res, 200, { started: b.project });
      return true;
    }
    if (p === "/api/vandal/stop") {
      // Only the run this window started, by its own process.
      if (going() && vandal!.project === b.project) vandal!.child.kill("SIGTERM");
      json(res, 200, { stopping: true });
      return true;
    }
    if (p === "/api/vandal/send" && typeof b.n === "number") {
      const r = V.sendToAgent({ root: ROOT, outRoot: outRoot(), project: b.project, n: b.n });
      json(res, "error" in r ? 409 : 200, r);
      return true;
    }
    if (p === "/api/vandal/fix-all") {
      const r = V.fixAll({ root: ROOT, outRoot: outRoot(), project: b.project });
      json(res, "error" in r ? 409 : 200, r);
      return true;
    }
    if (p === "/api/vandal/copy-clip" && typeof b.n === "number") {
      const r = await V.copyClip({ outRoot: outRoot(), project: b.project, n: b.n });
      json(res, "error" in r ? 409 : 200, r);
      return true;
    }
    return false;
  };
  const vandalFile = async (req: http.IncomingMessage, res: http.ServerResponse, p: string): Promise<boolean> => {
    let decoded = p;
    try { decoded = decodeURIComponent(p); } catch { return false; }
    const m = /^\/vandal-files\/([a-z0-9][a-z0-9-]{0,60})\/((?:[A-Za-z0-9._@-]+\/){1,3}[A-Za-z0-9._@-]+)$/.exec(decoded);
    if (!m || m[2].split("/").some((x) => x.startsWith("."))) return false;
    const { vandalRoot } = await import("../ext/vandal.js");
    const f = path.join(vandalRoot(outRoot(), m[1]), m[2]);
    if (!fs.existsSync(f) || !fs.statSync(f).isFile()) { json(res, 404, { error: "not found" }); return true; }
    res.writeHead(200, { "content-type": MIME[path.extname(f)] ?? "application/octet-stream", "content-length": fs.statSync(f).size, "cache-control": "no-store" });
    stream(f, res);
    return true;
  };
  const chatPage = fs.readFileSync(path.join(HERE, "chat.html"), "utf8")
    .replace("</head>", `<script>window.__retakeToken=${JSON.stringify(TOKEN)}</script></head>`);
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://x");
      const p = url.pathname;
      // One boundary, checked before any route runs. Adding a per-route
      // exception here is how a guard stops being one.
      if (p.startsWith("/api/")) {
        const no = checkRequest(req, { token: TOKEN, port, write: req.method !== "GET", maxBody: MAX_BODY });
        if (no) return json(res, no.status, { error: no.error });
        const watch = p.startsWith("/api/watch") ? await watchP : null;
        if (watch && await watch.handleApi(req, res, url, p, () => readBody(req))) return;
        if (p.startsWith("/api/prototype") && await proto.handleApi(req, res, url, p, () => readBody(req))) return;
        if (p.startsWith("/api/approve") && await approve.handleApi(req, res, url, p, () => readBody(req))) return;
        if ((p === "/api/update" || p === "/api/health") && await updates.handleApi(req, res, p, () => readBody(req), json)) return;
        if (p.startsWith("/api/vandal") && await vandalApi(req, res, url, p)) return;
      } else if (p.startsWith("/vandal-files/") && req.method === "GET") { if (await vandalFile(req, res, p)) return; }
      // The area a page belongs to is remembered, so `/` opens the one used last when a workspace has both.
      if (req.method === "GET" && (p === "/demos" || p.startsWith("/watch"))) { const fd = await import("./front-door.js"); const a = fd.areaOf(p); if (a) fd.rememberArea(ROOT, a); }
      if ((p.startsWith("/watch/approve") || p.startsWith("/watch/screening") || p.startsWith("/approve-files/")) && approve.handlePage(req, res, p)) return;
      else if (p.startsWith("/watch")) { const watch = await watchP; if (watch?.handlePage(req, res, p)) return; }
      else if (p.startsWith("/prototype") && proto.handlePage(req, res, p)) return;
      // `/` opens the area the person started with (front-door.ts): Show for a workspace of demos, Watch for
      // one of tests, the one used last when it has both, Watch's "Add an app" when it has nothing yet.
      // Without Watch the window is Show alone, at `/` as it always was.
      if (p === "/" && req.method === "GET" && await watchP) {
        const { frontDoor } = await import("./front-door.js");
        res.writeHead(302, { location: frontDoor(ROOT) + url.search, "cache-control": "no-store" });
        return res.end();
      }
      if ((p === "/" || p === "/demos") && req.method === "GET") {
        // Never cached. The page carries this window's token and whatever the
        // build says today; a browser holding yesterday's copy is how somebody
        // ends up staring at a version that no longer exists and concluding
        // the feature was never built.
        res.writeHead(200, { "content-type": "text/html", "cache-control": "no-store, must-revalidate", "x-retake-version": VERSION });
        return res.end(chatPage);
      }
      if (p === "/landing" && req.method === "GET") {
        const f = path.join(PKG_ROOT, "site", "index.html");
        if (!fs.existsSync(f)) return json(res, 404, { error: "no site/index.html" });
        res.writeHead(200, { "content-type": "text/html" });
        return res.end(fs.readFileSync(f));
      }
      // Both prefixes: the page is served at /landing here and from a site
      // root when deployed, so its asset paths are relative either way.
      // releases.json sits beside index.html when deployed, so the preview
      // has to serve it from the same two prefixes the page might be under.
      // Files that sit at the root of site/ when deployed — releases.json, the
      // photo in the maker note. The preview has to serve them from the same
      // two prefixes the page might be under, or it shows a broken page for a
      // site that is actually fine.
      const mroot = /^(?:\/landing)?\/([A-Za-z0-9._-]+\.(?:json|jpg|jpeg|png|svg|webp|ico|txt))$/.exec(p);
      if (mroot && (req.method === "GET" || req.method === "HEAD")) {
        const f = path.join(PKG_ROOT, "site", mroot[1]);
        // Fall THROUGH when site/ has no such file, rather than 404ing: this
        // pattern also matches things with their own handlers further down.
        // It swallowed /favicon.svg, which is why the tab lost its icon.
        if (!fs.existsSync(f)) { /* not ours — keep going */ } else {
        res.writeHead(200, { "content-type": MIME[path.extname(f)] ?? "application/octet-stream", "content-length": fs.statSync(f).size });
        if (req.method === "HEAD") return res.end();
        return stream(f, res);
        }
      }
      const msite = /^(?:\/landing)?\/(media|logos)\/([A-Za-z0-9._-]+)$/.exec(p);
      if (msite && (req.method === "GET" || req.method === "HEAD")) {
        const f = path.join(PKG_ROOT, "site", msite[1], msite[2]);
        if (!fs.existsSync(f)) return json(res, 404, { error: "not found" });
        res.writeHead(200, { "content-type": MIME[path.extname(f)] ?? "application/octet-stream", "content-length": fs.statSync(f).size });
        if (req.method === "HEAD") return res.end();
        return stream(f, res);
      }
      const voiceSample = /^\/voice-samples\/(edge|aiden|kokoro)\.mp4$/.exec(p);
      if (voiceSample && (req.method === "GET" || req.method === "HEAD")) {
        // Not in the package: the first press fetches it from the website, checked, and keeps it.
        let f: string;
        try { f = await fetchSample(voiceSample[1] as SampleName); }
        catch (e) { return json(res, 503, { error: e instanceof SampleError ? e.message : sampleOffline(SAMPLE_NAMES[voiceSample[1] as SampleName]) }); }
        res.writeHead(200, { "content-type": "video/mp4", "content-length": fs.statSync(f).size, "cache-control": "public, max-age=86400" });
        if (req.method === "HEAD") return res.end();
        return stream(f, res);
      }
      if (p === "/manifest.webmanifest") {
        res.writeHead(200, { "content-type": "application/manifest+json" });
        return res.end(JSON.stringify({ name: "Retake", short_name: "Retake", description: "Video recording for your coding agent.", start_url: "/", scope: "/", display: "standalone", background_color: "#edefe8", theme_color: "#edefe8", icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" }] }));
      }
      if (p === "/sw.js") {
        res.writeHead(200, { "content-type": "application/javascript", "cache-control": "no-store" });
        // Network-first, tiny: the app is local; the SW exists so the browser offers "Install".
        return res.end(`self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(clients.claim()));self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).pathname.startsWith('/api/'))return;e.respondWith(fetch(e.request).catch(()=>caches.match(e.request)))});`);
      }
      const ic = /^\/icon-(192|512)\.png$/.exec(p);
      if (ic) {
        res.writeHead(200, { "content-type": "image/png", "cache-control": "max-age=86400" });
        return res.end(fs.readFileSync(path.join(PKG_ROOT, "assets", `icon-${ic[1]}.png`)));
      }
      // Retake's own look, shared by both areas. Read each time, like the pages.
      if (p === "/brand.css" && req.method === "GET") {
        res.writeHead(200, { "content-type": "text/css; charset=utf-8", "cache-control": "no-store, must-revalidate" });
        return res.end(fs.readFileSync(path.join(HERE, "brand.css")));
      }
      if (p === "/brand.js" && req.method === "GET") {
        res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store, must-revalidate" });
        return res.end(fs.readFileSync(path.join(HERE, "brand.js")));
      }
      // Retake's motion (how a replay's arrow moves, presses and changes screens) and its arrow, shared by every replay.
      if (p === "/motion.js" && req.method === "GET") {
        res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store, must-revalidate" });
        return res.end(fs.readFileSync(path.join(HERE, "motion.js")));
      }
      if (p === "/cursor-arrow.png" && req.method === "GET") {
        res.writeHead(200, { "content-type": "image/png", "cache-control": "max-age=86400" });
        return res.end(fs.readFileSync(path.join(PKG_ROOT, "assets", "cursor-arrow.png")));
      }
      // Vandal's screen in the Watch window, read each time like the pages.
      // Paste a link (vandal-link.js) is its front door, and shares its look.
      const vm = /^\/vandal(-link)?\.(css|js)$/.exec(p);
      if (vm && req.method === "GET" && !(vm[1] && vm[2] === "css")) {
        res.writeHead(200, { "content-type": vm[2] === "css" ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8", "cache-control": "no-store, must-revalidate" });
        return res.end(fs.readFileSync(path.join(HERE, `vandal${vm[1] ?? ""}.${vm[2]}`)));
      }
      // Retake Prototype's concepts: a look over the project screen, one id each (docs/prototype.md, "Concepts").
      // A concept named in a prototype file but not built yet is an empty file: the screen as it is.
      const cm = /^\/concepts\/([a-z][a-z0-9-]{0,23})\.(css|js)$/.exec(p);
      if (cm && req.method === "GET") {
        const f = path.join(HERE, "concepts", `${cm[1]}.${cm[2]}`);
        res.writeHead(200, { "content-type": cm[2] === "css" ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8", "cache-control": "no-store, must-revalidate" });
        return res.end(fs.existsSync(f) ? fs.readFileSync(f) : "");
      }
      if (p === "/favicon.svg") {
        // The tab icon, not the app icon: no tile, following the browser's theme (brand.ts FAVICON_SVG).
        const f = path.join(PKG_ROOT, "assets", "favicon.svg");
        res.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "max-age=86400" });
        return res.end(fs.readFileSync(f));
      }
      if (p === "/api/demos" && req.method === "GET") return json(res, 200, listDemos(url.searchParams.get("project") ?? undefined));
      const mproject = /^\/api\/demos\/([a-z0-9-]+)\/project$/.exec(p);
      if (mproject && req.method === "POST") {
        const b = JSON.parse(await readBody(req)) as { project: string };
        if (!b.project?.trim()) return json(res, 400, { error: "project folder is required" });
        if (!fs.existsSync(path.join(DEMOS, `${mproject[1]}.yaml`))) return json(res, 404, { error: "demo not found" });
        assignDemoProject(mproject[1], b.project);
        return json(res, 200, { ok: true, name: mproject[1], project: projectKey(b.project) });
      }
      if (p === "/api/pick-folder" && req.method === "POST") {
        try { return json(res, 200, { dir: await pickFolder() }); }
        catch (e) { return json(res, 500, { error: `Could not open the folder picker: ${(e as Error).message}` }); }
      }
      if (p === "/api/provider" && req.method === "GET") return json(res, 200, providerStatus());
      // What recording a Mac app needs on this machine, one line per item:
      // the setup card in the first-run flow reads exactly what doctor says.
      if (p === "/api/native/doctor" && req.method === "GET") {
        const { nativeDoctor } = await import("../drivers/native-doctor.js");
        return json(res, 200, nativeDoctor());
      }
      if (p === "/api/releases" && req.method === "GET") {
        // The same site/releases.json the landing page reads — one list, so
        // the window and the page can never disagree about what shipped.
        const f = path.join(PKG_ROOT, "site", "releases.json");
        if (!fs.existsSync(f)) return json(res, 200, { releases: [] });
        try { return json(res, 200, JSON.parse(fs.readFileSync(f, "utf8"))); }
        catch { return json(res, 200, { releases: [] }); }
      }
      // ---------- the routine: the standard, where a person can actually see it ----------
      // These settings were only ever reachable from a terminal or an agent's
      // tool call, which is the same as not existing for someone opening Retake
      // for the first time. The window is where they live now.
      if (p === "/api/routine" && req.method === "GET") {
        const file = readRoutines(DEMOS);
        const routines = file?.routines ?? starter().routines;
        return json(res, 200, {
          exists: !!file,
          use: file?.use ?? "default",
          routines,
          about: Object.fromEntries(Object.entries(routines).map(([n, r]) => [n, aboutRoutine(r)])),
          // Runs with whichever routine is in use, so it belongs to the workspace.
          schedule: (() => { const sc = readSchedule(ROOT); return sc ? { text: describeSchedule(sc), live: scheduleLoaded(sc.label) } : null; })(),
          styles: Object.entries(STYLES).map(([name, st]) => ({ name, ...st })),
          voices: Object.entries(VOICES).map(([name, v]) => ({ name, ...v })),
        });
      }
      if (p === "/api/routine" && req.method === "PUT") {
        const b = JSON.parse(await readBody(req)) as { name?: string; use?: string; patch?: Record<string, unknown> };
        const file = readRoutines(DEMOS) ?? starter();
        const which = b.name ?? b.use ?? file.use;
        if (b.patch) {
          const merged = RoutineSchema.safeParse({ ...(file.routines[which] ?? {}), ...b.patch });
          if (!merged.success) return json(res, 400, { error: merged.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
          file.routines[which] = merged.data;
        }
        if (b.use) {
          if (!file.routines[b.use]) return json(res, 400, { error: `no routine called "${b.use}"` });
          file.use = b.use;
        }
        writeRoutines(DEMOS, file);
        return json(res, 200, { use: file.use, routines: file.routines });
      }
      // ---------- the brand, read off a pasted link and shown back ----------
      // The first thing a new owner sees after pasting their site is their
      // own videos' look: their mark on their colours, their site framed in
      // its colour. Read once, kept in memory until they say it is right.
      if (p === "/api/brand" && req.method === "POST") {
        const b = JSON.parse(await readBody(req)) as { url?: string };
        let target: URL;
        try { target = new URL(String(b.url ?? "")); if (!/^https?:$/.test(target.protocol)) throw new Error(); }
        catch { return json(res, 400, { error: "paste a web address" }); }
        const { readBrand, decideBrand, nameForUrl } = await import("../setup.js");
        const { titleName } = await import("../watch/names.js");
        const name = nameForUrl(target.href);
        const read = await readBrand(target.href, path.join(DEMOS, "brand", `${name}-mark`), { shot: true }).catch(() => null);
        if (!read || !read.facts) return json(res, 200, { name, brand: null, title: read?.title ?? "" });
        const brand = decideBrand(read.facts);
        const logo = read.logo ? path.relative(ROOT, read.logo) : undefined;
        brandReads.set(name, { brand, logo });
        const uri = (f: string | Buffer, type: string) => `data:${type};base64,${(typeof f === "string" ? fs.readFileSync(f) : f).toString("base64")}`;
        return json(res, 200, {
          name,
          title: titleName(read.title || name).slice(0, 60),
          brand: { ground: brand.ground, ink: brand.ink, matte: brand.matte, orb: brand.orb, accent: brand.accent },
          logo: read.logo ? uri(read.logo, read.logo.endsWith(".svg") ? "image/svg+xml" : "image/png") : null,
          shot: read.shot ? uri(read.shot, "image/jpeg") : null,
          phone: read.phone ? uri(read.phone, "image/jpeg") : null,
        });
      }
      if (p === "/api/brand/keep" && req.method === "POST") {
        const b = JSON.parse(await readBody(req)) as { name?: string; style?: string };
        const got = b.name ? brandReads.get(b.name) : undefined;
        if (b.style && !(b.style in STYLES)) return json(res, 400, { error: `shape is one of ${Object.keys(STYLES).join(", ")}` });
        if (!b.name || !got) return json(res, 400, { error: "read the site first" });
        const { brandedRoutine } = await import("../setup.js");
        const file = readRoutines(DEMOS) ?? { use: b.name, routines: {} };
        file.routines[b.name] = brandedRoutine(got.brand, got.logo, file.routines[b.name], b.style as Routine["style"] | undefined);
        file.use = b.name;
        writeRoutines(DEMOS, file);
        return json(res, 200, { use: file.use });
      }
      // Hearing one is the only way to choose one. Synthesized on demand and
      // cached by text+voice+rate, so the second press is instant.
      if (p === "/api/routine/sample" && req.method === "GET") {
        const voice = url.searchParams.get("voice") ?? "";
        const rate = Number(url.searchParams.get("rate") ?? "0");
        if (!voice || voice === "silent") return json(res, 400, { error: "pick a voice" });
        if (!Number.isInteger(rate) || rate < -50 || rate > 50) return json(res, 400, { error: "rate is a whole percent, -50 to 50" });
        const id = voiceId(voice);
        // A local voice is never downloaded just to be previewed (and Aiden is
        // ~30s to speak even when present, which would hold this whole window
        // up): play its recorded sample instead, fetched from the website the first time.
        if (LOCAL_VOICE.test(id) && (id.startsWith("qwen:") || !localModelReady(id))) {
          let f: string;
          const which: SampleName = id.startsWith("qwen:") ? "aiden" : "kokoro";
          try { f = await fetchSample(which); }
          catch (e) { return json(res, 503, { error: e instanceof SampleError ? e.message : sampleOffline(SAMPLE_NAMES[which]) }); }
          res.writeHead(200, { "content-type": "video/mp4", "content-length": fs.statSync(f).size, "cache-control": "no-store" });
          return stream(f, res);
        }
        const line = "This is the voice your demos will use, at the pace they will use it.";
        const out = voiceCachePath(line, id, rate);
        try {
          if (!fs.existsSync(out)) { fs.mkdirSync(path.dirname(out), { recursive: true }); synthesize(line, id, out, rate); }
        } catch (e) {
          return json(res, 400, { error: (e as Error).message });
        }
        res.writeHead(200, { "content-type": "audio/mpeg", "content-length": fs.statSync(out).size, "cache-control": "no-store" });
        return stream(out, res);
      }
      if (p === "/api/presets" && req.method === "GET") return json(res, 200, Object.values(PRESETS));
      if (p === "/api/drafts" && req.method === "GET") return json(res, 200, listDrafts());
      const md = /^\/api\/drafts\/([a-z0-9-]+)$/.exec(p);
      if (md) {
        const file = path.join(DRAFTS, `${md[1]}.json`);
        if (req.method === "GET") return fs.existsSync(file) ? json(res, 200, JSON.parse(fs.readFileSync(file, "utf8"))) : json(res, 404, { error: "no such draft" });
        if (req.method === "PUT") {
          const b = JSON.parse(await readBody(req)) as Partial<Draft>;
          fs.mkdirSync(DRAFTS, { recursive: true });
          const prev: Partial<Draft> = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
          const d: Draft = { id: md[1], name: b.name || prev.name || nextProjectName(), url: b.url ?? prev.url ?? "", project: b.project ?? prev.project ?? "", describe: b.describe ?? prev.describe ?? "", step: b.step ?? prev.step ?? 1, updated: new Date().toISOString() };
          fs.writeFileSync(file, JSON.stringify(d, null, 2));
          return json(res, 200, d);
        }
        if (req.method === "DELETE") { fs.rmSync(file, { force: true }); return json(res, 200, { ok: true }); }
      }
      if (p === "/api/trash" && req.method === "GET") {
        const trash = path.join(ROOT, ".trash");
        const items = fs.existsSync(trash) ? fs.readdirSync(trash).filter((f) => f.endsWith(".yaml")).map((f) => { const m = /^(.+)\.(\d+)\.yaml$/.exec(f); return m ? { name: m[1], at: Number(m[2]) } : null; }).filter((x): x is { name: string; at: number } => !!x).sort((a, b) => b.at - a.at) : [];
        // one row per name — the newest is what restore would bring back
        const seen = new Set<string>();
        return json(res, 200, items.filter((x) => !seen.has(x.name) && seen.add(x.name)));
      }
      // ---------- the poster: any frame, a card, or their own file ----------
      // thumbnail.png IS the poster. Every source here just writes it, so the
      // choice costs no re-render and never touches the video.
      const mcov = /^\/api\/cover\/([a-z0-9-]+)$/.exec(p);
      if (mcov && req.method === "POST") {
        const name = mcov[1];
        const dir = path.join(outRoot(), name);
        const target = path.join(dir, "thumbnail.png");
        if (!fs.existsSync(dir)) return json(res, 404, { error: `no take for ${name}` });
        const b = JSON.parse(await readBody(req)) as { still?: string; at?: number; file?: string; dataUrl?: string; auto?: boolean };
        if (b.auto) { fs.rmSync(path.join(dir, ".poster"), { force: true }); return json(res, 200, { ok: true, poster: "auto — the next render takes it from the thumbnail scene" }); }
        try {
          if (b.still) {
            // A scene still, by its file name under stills/.
            const src = path.join(dir, "stills", path.basename(b.still));
            if (!fs.existsSync(src)) return json(res, 404, { error: `no still ${b.still}` });
            fs.copyFileSync(src, target);
          } else if (b.file) {
            // A candidate already in the take (cover.png, cover-titled.png).
            const src = path.join(dir, path.basename(b.file));
            if (!fs.existsSync(src)) return json(res, 404, { error: `no file ${b.file}` });
            fs.copyFileSync(src, target);
          } else if (typeof b.at === "number") {
            // Any moment of the finished video — usually the best frame is
            // nowhere near a scene marker.
            const mp4 = path.join(dir, "demo.mp4");
            if (!fs.existsSync(mp4)) return json(res, 404, { error: "no demo.mp4" });
            execFileSync(ffmpegBin(), ["-y", "-loglevel", "error", "-ss", Math.max(0, b.at).toFixed(2), "-i", mp4, "-frames:v", "1", target]);
          } else if (b.dataUrl) {
            // Their own image.
            const m2 = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(b.dataUrl);
            if (!m2) return json(res, 400, { error: "expected a png, jpeg or webp data URL" });
            fs.writeFileSync(target, Buffer.from(m2[2], "base64"));
          } else return json(res, 400, { error: "give a still, a file, an `at` time, or a dataUrl" });
        } catch (e) {
          return json(res, 500, { error: (e as Error).message });
        }
        // The choice survives re-renders; "auto" hands it back to the scene default.
        fs.writeFileSync(path.join(dir, ".poster"), JSON.stringify({ ...b, dataUrl: b.dataUrl ? "(uploaded)" : undefined, at: b.at }));
        return json(res, 200, { ok: true, poster: "thumbnail.png" });
      }

      if (p === "/api/trash/clear" && req.method === "POST") {
        const trash = path.join(ROOT, ".trash");
        let n = 0;
        if (fs.existsSync(trash)) for (const f of fs.readdirSync(trash)) if (f.endsWith(".yaml")) { fs.rmSync(path.join(trash, f), { force: true }); n++; }
        return json(res, 200, { ok: true, cleared: n });
      }
      const mres = /^\/api\/demos\/([a-z0-9-]+)\/restore$/.exec(p);
      if (mres && req.method === "POST") {
        // Bring back the most recent trashed manifest with this name.
        const trash = path.join(ROOT, ".trash");
        const cands = fs.existsSync(trash) ? fs.readdirSync(trash).filter((f) => f.startsWith(mres[1] + ".") && f.endsWith(".yaml")).sort() : [];
        if (!cands.length) return json(res, 404, { error: "nothing to restore" });
        const from = path.join(trash, cands[cands.length - 1]);
        fs.mkdirSync(DEMOS, { recursive: true });
        fs.renameSync(from, path.join(DEMOS, `${mres[1]}.yaml`));
        return json(res, 200, { ok: true, name: mres[1] });
      }
      const mdel = /^\/api\/demos\/([a-z0-9-]+)$/.exec(p);
      if (mdel && req.method === "DELETE") {
        const file = path.join(DEMOS, `${mdel[1]}.yaml`);
        const out = path.join(outRoot(), mdel[1]);
        if (fs.existsSync(path.join(out, ".retake-lock"))) return json(res, 409, { error: "a run is using this demo right now — wait for it to finish" });
        // Never delete silently: the manifest goes to .trash/ with a timestamp so a slip is recoverable.
        const trash = path.join(ROOT, ".trash");
        fs.mkdirSync(trash, { recursive: true });
        if (fs.existsSync(file)) fs.renameSync(file, path.join(trash, `${mdel[1]}.${Date.now()}.yaml`));
        if (fs.existsSync(out)) fs.rmSync(out, { recursive: true, force: true });
        unassignDemoProject(mdel[1]);
        return json(res, 200, { ok: true });
      }
      const mg = /^\/api\/gif\/([a-z0-9-]+)$/.exec(p);
      if (mg && req.method === "POST") {
        const out = makeGif(path.join(outRoot(), mg[1]));
        return json(res, 200, { file: path.basename(out), size: fs.statSync(out).size });
      }
      // "Tell Retake what to change": plain English → structured edits → re-render or re-record.
      const mfix = /^\/api\/fix\/([a-z0-9-]+)$/.exec(p);
      if (mfix && req.method === "POST") {
        const b = JSON.parse(await readBody(req)) as { instruction: string; run?: boolean };
        const file = path.join(DEMOS, `${mfix[1]}.yaml`);
        if (!fs.existsSync(file)) return json(res, 404, { error: "not found" });
        const provider = pickProvider();
        if (!provider) return json(res, 400, { error: "no model configured — pick one in Settings" });
        const m = loadManifest(file).manifest;
        const takePath = path.join(outRoot(), mfix[1], "take.json");
        const take = fs.existsSync(takePath) ? (JSON.parse(fs.readFileSync(takePath, "utf8")) as import("../record.js").Take) : null;
        const receipts = receiptsFor(take, m.steps as never);
        const { edits, note } = await proposeEdits({ instruction: b.instruction, yaml: fs.readFileSync(file, "utf8"), receipts, provider });
        if (!edits.length) return json(res, 200, { applied: [], skipped: [], note: note || "Nothing to change for that.", rerecord: false });
        const a = applyEdits(file, edits);
        const m2 = loadManifest(file).manifest;
        const rerecord = a.rerecord || !captureMatchesTake(take, m2, path.dirname(file));
        return json(res, 200, { applied: a.done, skipped: a.skipped, note, rerecord, yaml: a.yaml });
      }

      // "Take it from here": scout → (read project) → draft → dry-run → repair → fast preview.
      if (p === "/api/create" && req.method === "POST") {
        const b = JSON.parse(await readBody(req)) as { url: string; describe: string; project?: string; name?: string };
        if (!/^https?:\/\//.test(b.url)) return json(res, 400, { error: "url must start with http(s)://" });
        if (!b.describe?.trim()) return json(res, 400, { error: "say what the demo should show" });
        const provider = pickProvider();
        if (!provider) return json(res, 400, { error: "no model configured — pick one in Settings" });
        const name = b.name && safeName(b.name) ? b.name : nextProjectName();
        const file = path.join(DEMOS, `${name}.yaml`);
        if (fs.existsSync(file)) return json(res, 409, { error: `"${name}" already exists` });
        const run: Run = { proc: null, lines: [], done: false, code: null, listeners: new Set(), stage: "scouting", startedAt: Date.now(), stageAt: Date.now(), estimate: { capture: 90, render: 12 } };
        runs.set(name, run);
        const project = b.project ? b.project.replace(/^~/, os.homedir()).trim() : undefined;
        (async () => {
          try {
            setStage(run, "scouting");
            let sc: Scout;
            try { sc = await scout(b.url); } catch (e) { emit(run, `✗ ${unreachable(b.url, e as Error)}`); if (/ERR_CONNECTION_REFUSED|ECONNREFUSED/.test((e as Error).message)) emit(run, "__DOWN__"); return finish(run, 2); }
            emit(run, `Found the page — ${sc.elements.length} controls${sc.headings.length ? `, “${sc.headings[0]}”` : ""}`);
            if (project) { try { const d = digest(project); emit(run, `Read ${d.name}: ${d.files} files, ${d.routes.length} routes, ${d.selectors.length} stable selectors`); } catch (e) { emit(run, `Could not read ${project}: ${(e as Error).message}`); } }
            setStage(run, "drafting");
            emit(run, `Drafting with ${provider.name}…`);
            const d = await draftManifest({ name, url: b.url, describe: b.describe, scout: sc, provider, project, demosDir: DEMOS });
            fs.mkdirSync(DEMOS, { recursive: true });
            fs.writeFileSync(file, d.yaml);
            if (project) assignDemoProject(name, project);
            const m = loadManifest(file).manifest;
            emit(run, `Drafted ${m.steps.length} steps, ${m.steps.filter((s) => s.action === "scene").length} scenes`);
            setStage(run, "checking");
            let r = await dryRun(m, DEMOS, () => {});
            if (!r.ok) {
              const rep = autoRepair(fs.readFileSync(file, "utf8"), r.lines);
              if (rep.fixes.length) { fs.writeFileSync(file, rep.yaml); for (const f of rep.fixes) emit(run, `Fixed ${f}`); r = await dryRun(loadManifest(file).manifest, DEMOS, () => {}); }
            }
            if (!r.ok) {
              // One model pass with the evidence, then stop and show the person.
              emit(run, `${r.failures} step(s) would fail — asking ${provider.name} to repair…`);
              const m1 = loadManifest(file).manifest;
              const { edits, note } = await proposeEdits({ instruction: "These steps fail in a dry run. Repair them (usually a different selector, or a wait for something to appear). Failures:\n" + r.lines.join("\n"), yaml: fs.readFileSync(file, "utf8"), receipts: receiptsFor(null, m1.steps as never), provider });
              if (edits.length) { const a = applyEdits(file, edits); for (const x of a.done) emit(run, `Fixed: ${x}`); r = await dryRun(loadManifest(file).manifest, DEMOS, () => {}); }
              else emit(run, note || "No repair proposed.");
            }
            if (!r.ok) { for (const l of r.lines.slice(0, 6)) emit(run, l); emit(run, `✗ Still ${r.failures} step(s) that would fail — open Advanced to fix them, then press Record.`); return finish(run, 3); }
            emit(run, `Checked: all ${m.steps.length} steps resolve on the page`);
            setStage(run, "capture");
            emit(run, "Recording a fast preview…");
            const child = spawn(entry("cli").command, [...entry("cli").args, "run", file, "--preview", "--out", outRoot()], { cwd: ROOT, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
            run.proc = child;
            const push = (chunk: Buffer) => { for (const raw of chunk.toString().split("\n")) { const l = raw.trimEnd(); if (!l || /^\$ ffmpeg|zoom filter|filter graph|^>/.test(l)) continue; const st = /^\[stage\] (\w+)/.exec(l); if (st) { setStage(run, st[1] === "done" ? "done" : st[1]); continue; } emit(run, l); } };
            child.stdout.on("data", push); child.stderr.on("data", push);
            child.on("close", (code) => finish(run, code ?? 1));
          } catch (e) {
            emit(run, `✗ ${(e as Error).message.split("\n")[0]}`);
            finish(run, 1);
          }
        })();
        return json(res, 200, { name, startedAt: run.startedAt, estimate: run.estimate });
      }

      // ---------- what somebody else's agent is doing right now ----------
      // Claude Code or Codex can drive Retake over MCP from their own window.
      // Without this, the app shows nothing until a file lands — so the tools
      // report here, and the page watches, and the person can see the work.
      if (p === "/api/activity" && req.method === "POST") {
        const b = JSON.parse(await readBody(req)) as { line?: string; demo?: string; done?: boolean; who?: string; agent?: unknown };
        // A line of Activity was written (src/activity-log.ts): the pages showing it look again. Nothing else changes.
        if (b.agent) {
          // A quick read that leaves no line (the routine, a look at the app) is kept a while for the pages that follow the agent.
          const ev = b.agent as { e?: string; tool?: unknown };
          if (ev.e === "touch" && typeof ev.tool === "string") { touches.push({ at: Date.now(), tool: ev.tool.slice(0, 40) }); if (touches.length > 100) touches.shift(); }
          for (const w of activityWatchers) w({ type: "agent", data: {} });
          return json(res, 200, { ok: true });
        }
        noteActivity(b);
        return json(res, 200, { ok: true });
      }
      // What is happening right now, read off disk rather than reported. A
      // `retake demo run` in a terminal shows up here exactly like an agent's.
      if (p === "/api/running" && req.method === "GET") return json(res, 200, { running: running(outRoot()) });
      // What the person's agent is doing for the page they asked from (src/agent-follow.ts): "Or ask your coding agent" follows it.
      if (p === "/api/agent/follow" && req.method === "GET") {
        const kind = url.searchParams.get("kind"), since = Number(url.searchParams.get("since")) || Date.now();
        return json(res, 200, followNow(outRoot(), touches, { since, kind: isFollowKind(kind) ? kind : "prototype" }));
      }
      if (p === "/api/activity" && req.method === "GET") return json(res, 200, withStaleness(activity));

      // ---------- logins: one per site, saved in the Keychain or kept as a session ----------
      if (p === "/api/logins/request" && req.method === "POST") {
        const b = JSON.parse(await readBody(req)) as { url?: string; why?: string; asker?: string; area?: string };
        let url: URL;
        try { url = new URL(String(b.url ?? "")); if (!/^https?:$/.test(url.protocol)) throw new Error(); } catch { return json(res, 400, { error: "url must be an http(s) address" }); }
        const site = siteOf(url.href);
        const dup = [...loginRequests.values()].find((x) => !x.filled && x.site === site);
        if (dup) return json(res, 200, { id: dup.id });
        const r: LoginRequest = { id: "l" + Date.now().toString(36), url: url.href, site, why: String(b.why ?? "").slice(0, 300), filled: false, at: Date.now(), asker: b.asker === "window" ? "window" : "agent", ...(b.area === "watch" || b.area === "demos" ? { area: b.area } : {}) };
        loginRequests.set(r.id, r);
        if (r.asker === "agent") notifyNeedsYou(site);
        for (const w of activityWatchers) w({ type: "login", data: openLoginRequests().find((x) => x.id === r.id) });
        return json(res, 200, { id: r.id });
      }
      if (p === "/api/logins/pending" && req.method === "GET") return json(res, 200, openLoginRequests());
      // A window the person uses needs the full browser, which is fetched the first time one opens:
      // the window asks first, so it can say so while it waits instead of sitting on "Opening a browser".
      if (p === "/api/browser" && req.method === "GET") {
        const ready = !!browserPart("full");
        // How far the download is, while one goes on (whichever process fetches it): the line shows it, with Cancel.
        return json(res, 200, { ready, note: ready ? null : ONE_MORE_DOWNLOAD, progress: ready ? null : fetchProgress("full") });
      }
      // Cancel, beside the line: the download stops cleanly and starts again the next time a window opens.
      if (p === "/api/browser/stop" && req.method === "POST") return json(res, 200, { stopped: stopFetch("full"), said: FETCH_STOPPED });
      const mlog = /^\/api\/logins\/(l[a-z0-9]+)(?:\/(save|by-hand|keep|cancel))?$/.exec(p);
      if (mlog) {
        const r = loginRequests.get(mlog[1]);
        if (!r) return json(res, 404, { error: "no such request" });
        const done = (how: "login" | "session") => {
          r.filled = how;
          for (const w of activityWatchers) w({ type: "login-done", data: { id: r.id, filled: how } });
        };
        if (!mlog[2] && req.method === "GET") {
          const session = sessionPathFor(ROOT, r.url);
          return json(res, 200, { filled: r.filled, site: r.site, saved: hasLogin(r.site), session: sessionAgeHours(session) === null ? null : path.relative(ROOT, session) });
        }
        if (req.method !== "POST") return json(res, 405, { error: "POST" });
        if (mlog[2] === "save") {
          const b = JSON.parse(await readBody(req)) as { user?: string; password?: string; totp?: string };
          const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
          if (!str(b.user) || !str(b.password)) return json(res, 400, { error: "a username and a password are both needed" });
          try { saveLogin(r.site, { user: str(b.user), password: str(b.password), totp: str(b.totp) || undefined }); }
          catch (e) { return json(res, 500, { error: String((e as Error).message ?? e) }); }
          done("login");
          return json(res, 200, { ok: true, where: loginStoreWords() });
        }
        if (mlog[2] === "by-hand") {
          if (!handSignIns.has(r.id)) {
            try { handSignIns.set(r.id, await openHandSignIn(r.url, sessionPathFor(ROOT, r.url))); }
            catch (e) { return json(res, 500, { error: String((e as Error).message ?? e) }); }
          }
          return json(res, 200, { ok: true });
        }
        if (mlog[2] === "keep") {
          const w = handSignIns.get(r.id);
          if (!w) return json(res, 409, { error: "no sign-in window is open — press “Sign in by hand” first" });
          handSignIns.delete(r.id);
          try { const kept = await w.keep(); done("session"); return json(res, 200, { ok: true, session: path.relative(ROOT, kept) }); }
          catch (e) { return json(res, 500, { error: String((e as Error).message ?? e) }); }
        }
        if (mlog[2] === "cancel") {
          await handSignIns.get(r.id)?.close();
          handSignIns.delete(r.id);
          return json(res, 200, { ok: true });
        }
      }

      // ---------- secrets: asked for by name, typed into the window, written here ----------
      if (p === "/api/secrets/request" && req.method === "POST") {
        const b = JSON.parse(await readBody(req)) as { names?: string[]; why?: string };
        const names = (b.names ?? []).filter((n) => SECRET_NAME.test(n));
        if (!names.length) return json(res, 400, { error: "names must be like APP_PASSWORD" });
        // The same ask twice is one form, not two stacked ones.
        const dup = [...secretRequests.values()].find((x) => !x.filled && x.names.join() === names.join());
        if (dup) return json(res, 200, { id: dup.id });
        const r: SecretRequest = { id: "s" + Date.now().toString(36), names, why: String(b.why ?? "").slice(0, 300), filled: false, at: Date.now() };
        secretRequests.set(r.id, r);
        for (const w of activityWatchers) w({ type: "secrets", data: { id: r.id, names: r.names, why: r.why } });
        return json(res, 200, { id: r.id });
      }
      if (p === "/api/secrets/pending" && req.method === "GET") return json(res, 200, openSecretRequests());
      if (p === "/api/secrets/fill" && req.method === "POST") {
        const b = JSON.parse(await readBody(req)) as { id: string; values?: Record<string, string> };
        const r = secretRequests.get(b.id);
        if (!r) return json(res, 404, { error: "no such request" });
        const values: Record<string, string> = {};
        for (const [k, v] of Object.entries(b.values ?? {})) if (r.names.includes(k) && typeof v === "string" && v.trim()) values[k] = v;
        if (!Object.keys(values).length) return json(res, 400, { error: "nothing to save" });
        writeEnvFile(ROOT, values);
        if (!missingSecrets(ROOT, r.names).length) r.filled = true;
        for (const w of activityWatchers) w({ type: "secrets-done", data: { id: r.id, filled: r.filled } });
        return json(res, 200, { ok: true, filled: r.filled, set: Object.keys(values) });
      }
      const msec = /^\/api\/secrets\/(s[a-z0-9]+)$/.exec(p);
      if (msec && req.method === "GET") {
        const r = secretRequests.get(msec[1]);
        return r ? json(res, 200, { filled: r.filled, missing: missingSecrets(ROOT, r.names) }) : json(res, 404, { error: "no such request" });
      }
      if (p === "/api/activity/stream" && req.method === "GET") {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
        res.write(`event: state\ndata: ${JSON.stringify({ ...activity, boot: BOOT, secrets: openSecretRequests(), logins: openLoginRequests() })}\n\n`);
        const send = (ev: { type: string; data: unknown }) => res.write(`event: ${ev.type}\ndata: ${JSON.stringify(ev.data)}\n\n`);
        activityWatchers.add(send);
        const beat = setInterval(() => res.write(": ping\n\n"), 25_000);
        req.on("close", () => { activityWatchers.delete(send); clearInterval(beat); });
        return;
      }

      // ---------- the operator: the coding agent drives Retake, fenced to its tools ----------
      // Signing the person's own agent back in: its own login, its own page.
      if (p === "/api/signin" && (req.method === "POST" || req.method === "GET")) {
        const provider = (req.method === "POST" ? (JSON.parse(await readBody(req)) as { provider?: string }).provider : url.searchParams.get("provider")) ?? "";
        if (provider !== "claude-code" && provider !== "codex") return json(res, 400, { error: "provider is claude-code or codex" });
        const { startSignIn, signInState } = await import("../operator/run.js");
        if (req.method === "POST") startSignIn(provider);
        const st = signInState(provider);
        // Watch's suggestions name the AI they use: signed in now, it is asked about again at once.
        if (st.signedIn) void import("./watch-routes.js").then((m) => m.forgetAi()).catch(() => {});
        return json(res, 200, st);
      }
      if (p === "/api/operator" && req.method === "POST") {
        const b = JSON.parse(await readBody(req)) as { describe: string; url?: string; app?: string; project?: string; name?: string; narration?: "silent" | "edge" | "aiden" | "kokoro" };
        if (!b.describe?.trim()) return json(res, 400, { error: "say what the demo should show" });
        const narration = (["silent", "edge", "aiden", "kokoro"] as const).includes(b.narration as never) ? b.narration! : "silent";
        // The choice outlives this session: it goes into the routine, which is
        // what any later agent reads. A video still stays silent until someone
        // approves a script; this only settles whose voice reads it.
        rememberNarration(DEMOS, narration);
        const sound = narration === "silent"
          ? "Make the first draft silent and do not add captions."
          : narration === "edge"
            ? "Make the first draft silent and do not add captions. The person chose Edge for the final narration; the workspace routine now says `voice: andrew`. Do not synthesize it until they approve both the recording and one continuous script."
            : narration === "aiden"
              ? "Make the first draft silent and do not add captions. The person chose the local Aiden voice for the final narration: `voiceover.voice: qwen:aiden` (the workspace routine now says `voice: aiden`). It runs on their Mac; its first use downloads about 2.4 GB (the voice engine and the model, once). Do not narrate until they approve the recording and one continuous script, and say the download is coming before the first narrated render."
              : "Make the first draft silent and do not add captions. The person chose the local Kokoro voice for the final narration: `voiceover.voice: kokoro:af_heart` (the workspace routine now says `voice: heart`). It runs on their Mac; its first use downloads about 0.9 GB (the voice engine and the model, once). Do not narrate until they approve the recording and one continuous script, and say the download is coming before the first narrated render.";
        const describe = `${b.describe.trim()}\n\n${sound}`;
        const prov = pickProvider();
        const which = prov?.name === "codex" ? "codex" : prov?.name === "claude-code" ? "claude-code" : null;
        if (!which) return json(res, 400, { error: "The operator needs Claude Code or Codex (Settings). With another model, use “Take it from here” — same result, fixed steps." });
        // Not signed in: said now, as the sign-in it needs, rather than after the window has said the draft is being made.
        if (!(await signedInSoon(which))) return json(res, 200, { signIn: which });
        const ui = `http://localhost:${(req.socket.localPort as number) || 4310}`;
        const project = b.project ? b.project.replace(/^~/, os.homedir()).trim() : undefined;
        const app = typeof b.app === "string" && /^[\w .&'()-]{1,80}$/.test(b.app.trim()) ? b.app.trim() : undefined;
        const s = startOperator({ describe, url: app ? undefined : b.url?.trim() || undefined, app, project, name: b.name && safeName(b.name) ? b.name : undefined, ui, root: ROOT, provider: which, onDemo: (demo) => { if (project && safeName(demo)) assignDemoProject(demo, project); } });
        return json(res, 200, { id: s.id, startedAt: s.startedAt, provider: which });
      }
      const mop = /^\/api\/operator\/([a-z0-9]+)(?:\/(log|pending|done|stream|stop|answer)(?:\/([a-z0-9]+))?)?$/.exec(p);
      if (mop) {
        const s = getSession(mop[1]);
        if (!s) return json(res, 404, { error: "no such session" });
        const sub = mop[2];
        if (sub === "log" && req.method === "POST") { const b = JSON.parse(await readBody(req)) as { line: string }; s.lines.push(b.line); for (const l of s.listeners) l({ type: "line", data: b.line }); return json(res, 200, { ok: true }); }
        if (sub === "pending" && req.method === "POST") { const b = JSON.parse(await readBody(req)) as { kind: "question" | "approve"; text: string; detail?: string }; const pnd = addPending(s, b.kind, b.text, b.detail); return json(res, 200, { id: pnd.id }); }
        if (sub === "pending" && req.method === "GET" && mop[3]) { const pnd = s.pending.find((x) => x.id === mop[3]); return pnd ? json(res, 200, { answered: pnd.answered, answer: pnd.answer }) : json(res, 404, { error: "no such question" }); }
        if (sub === "answer" && req.method === "POST") { const b = JSON.parse(await readBody(req)) as { id: string; answer: string }; return json(res, answerPending(s, b.id, b.answer) ? 200 : 404, { ok: true }); }
        if (sub === "done" && req.method === "POST") { const b = JSON.parse(await readBody(req)) as { summary: string; demo?: string }; markDone(s, b.summary, b.demo); return json(res, 200, { ok: true }); }
        if (sub === "stop" && req.method === "POST") { stopSession(s); return json(res, 200, { ok: true }); }
        if (sub === "stream" && req.method === "GET") {
          res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
          const send = (ev: { type: string; data: unknown }) => res.write(`event: ${ev.type}\ndata: ${JSON.stringify(ev.data)}\n\n`);
          for (const l of s.lines) send({ type: "line", data: l });
          for (const pnd of s.pending.filter((x) => !x.answered)) send({ type: "pending", data: pnd });
          if (s.done) { send({ type: "done", data: { code: s.code, summary: s.summary, demo: s.demo, cost: s.cost, turns: s.turns } }); return res.end(); }
          s.listeners.add(send);
          req.on("close", () => s.listeners.delete(send));
          return;
        }
        if (!sub && req.method === "GET") return json(res, 200, { id: s.id, done: s.done, code: s.code, summary: s.summary, demo: s.demo, pending: s.pending.filter((x) => !x.answered), lines: s.lines.slice(-40), cost: s.cost, turns: s.turns });
      }

      if (p === "/api/ideas" && req.method === "POST") {
        const b = JSON.parse(await readBody(req)) as { url: string; project?: string };
        if (!/^https?:\/\//.test(b.url)) return json(res, 400, { error: "url must start with http(s)://" });
        const provider = pickProvider();
        if (!provider) return json(res, 400, { error: "no model configured — pick one in Settings" });
        let sc;
        try { sc = await scout(b.url); } catch (e) { const m = (e as Error).message; return json(res, 400, { error: unreachable(b.url, e as Error), down: /ERR_CONNECTION_REFUSED|ECONNREFUSED/.test(m) }); }
        const project = b.project ? b.project.replace(/^~/, os.homedir()).trim() : undefined;
        const { markdown, ideas } = await suggestIdeas({ url: b.url, scout: sc, provider, project });
        const file = path.join(ROOT, "ideas", `${new URL(b.url).host.replace(/[^a-z0-9]+/gi, "-")}.md`);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, `# Demo ideas — ${b.url}\n\n_Suggested by ${provider.name} (${provider.model})${project ? ` after reading ${project}` : ""}._\n\n${markdown}\n`);
        return json(res, 200, { ideas, file: path.relative(ROOT, file) });
      }
      if (p === "/api/start" && req.method === "POST") {
        const b = JSON.parse(await readBody(req)) as { dir: string; url?: string };
        // The command is resolved from the project's own package scripts, on
        // this side. It used to be taken from the request body and handed to
        // `/bin/sh -lc`, which made any page in any tab able to run anything.
        const off = startOffer(b.dir);
        const command = off?.command;
        if (!command) return json(res, 400, { error: "No dev, start, serve, or preview script was found. Add a running app URL instead." });
        const r = await startApp({ dir: b.dir, command, expectUrl: b.url });
        return json(res, r.ok ? 200 : 400, r.ok ? { ok: true, url: r.url, pid: r.pid } : { error: r.why ?? "could not start", log: r.log.slice(-1200) });
      }
      if (p === "/api/project" && req.method === "POST") {
        const b = JSON.parse(await readBody(req)) as { dir: string };
        const dir = b.dir.replace(/^~/, os.homedir()).trim();
        try {
          const d = digest(dir);
          const off = startOffer(dir);
          return json(res, 200, { ok: true, dir: d.dir, name: d.name, stack: d.stack, files: d.files, routes: d.routes.slice(0, 12), selectors: d.selectors.length, auth: d.auth.length > 0, flaky: d.flaky.length, start: off });
        } catch (e) {
          return json(res, 400, { error: (e as Error).message });
        }
      }
      if (p === "/api/models" && req.method === "GET") {
        const provider = url.searchParams.get("provider") || pickProvider()?.name;
        if (provider === "codex") {
          try {
            const raw = execFileSync("codex", ["debug", "models", "--bundled"], { encoding: "utf8", timeout: 15_000, maxBuffer: 4e6 });
            const catalog = JSON.parse(raw) as { models?: { slug: string; display_name?: string; visibility?: string; default_reasoning_level?: string; supported_reasoning_levels?: { effort: string; description?: string }[] }[] };
            return json(res, 200, { provider, selected: process.env.RETAKE_CODEX_MODEL ?? "", reasoning: process.env.RETAKE_CODEX_REASONING ?? "", models: (catalog.models ?? []).filter((m) => m.visibility === "list").map((m) => ({ id: m.slug, name: m.display_name || m.slug, defaultReasoning: m.default_reasoning_level, reasoning: m.supported_reasoning_levels ?? [] })) });
          } catch (e) { return json(res, 500, { error: `Could not read Codex models: ${(e as Error).message}` }); }
        }
        if (provider === "claude-code") return json(res, 200, { provider, selected: process.env.RETAKE_CLAUDE_MODEL ?? "", models: [{ id: "", name: "Recommended" }, { id: "sonnet", name: "Sonnet" }, { id: "opus", name: "Opus" }, { id: "haiku", name: "Haiku" }] });
        const key = provider === "groq" ? "RETAKE_GROQ_MODEL" : provider === "mistral" ? "RETAKE_MISTRAL_MODEL" : "RETAKE_LOCAL_MODEL";
        const selected = process.env[key] ?? "";
        return json(res, 200, { provider, selected, models: [{ id: selected, name: selected || "Configured default" }] });
      }
      if (p === "/api/settings" && req.method === "GET") return json(res, 200, { envPath: path.join(ROOT, ".env"), ...providerStatus(), model: process.env.RETAKE_MODEL ?? "", selection: modelSelection(), gifski: !!gifskiBin(), env: envSummary(), outDir: outRoot(), outDefault: OUT_DEFAULT, version: VERSION });
      const mopen = /^\/api\/open\/([a-z0-9-]+)$/.exec(p);
      if (mopen && req.method === "POST") {
        const dir = path.join(outRoot(), mopen[1]);
        if (!fs.existsSync(dir)) return json(res, 404, { error: "no outputs yet" });
        const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
        try { spawn(opener, [dir], { stdio: "ignore", detached: true }).unref(); } catch (e) { return json(res, 500, { error: (e as Error).message }); }
        return json(res, 200, { ok: true, dir });
      }
      if (p === "/api/settings" && req.method === "PUT") {
        const b = JSON.parse(await readBody(req)) as { model?: string; localUrl?: string; localModel?: string; claudeModel?: string; codexModel?: string; codexReasoning?: string; groqModel?: string; mistralModel?: string; groqKey?: string; mistralKey?: string; outDir?: string };
        if (b.outDir !== undefined && b.outDir.trim()) {
          const d = path.resolve(b.outDir.trim().replace(/^~/, os.homedir()));
          try { fs.mkdirSync(d, { recursive: true }); fs.accessSync(d, fs.constants.W_OK); } catch { return json(res, 400, { error: `Can't write to ${d}` }); }
        }
        const set: Record<string, string | undefined> = { RETAKE_MODEL: b.model, RETAKE_LOCAL_URL: b.localUrl, RETAKE_LOCAL_MODEL: b.localModel, RETAKE_CLAUDE_MODEL: b.claudeModel, RETAKE_CODEX_MODEL: b.codexModel, RETAKE_CODEX_REASONING: b.codexReasoning, RETAKE_GROQ_MODEL: b.groqModel, RETAKE_MISTRAL_MODEL: b.mistralModel, GROQ_API_KEY: b.groqKey, MISTRAL_API_KEY: b.mistralKey, RETAKE_OUT: b.outDir === undefined ? undefined : b.outDir.trim() };
        writeEnv(set);
        for (const [k, v] of Object.entries(set)) if (v !== undefined) { if (v === "") delete process.env[k]; else process.env[k] = v; }
        return json(res, 200, { ...providerStatus(), model: process.env.RETAKE_MODEL ?? "", selection: modelSelection(), env: envSummary(), outDir: outRoot(), outDefault: OUT_DEFAULT });
      }
      const ms = /^\/api\/demos\/([a-z0-9-]+)\/settings$/.exec(p);
      if (ms && req.method === "PATCH") {
        const file = path.join(DEMOS, `${ms[1]}.yaml`);
        if (!fs.existsSync(file)) return json(res, 404, { error: "not found" });
        const b = JSON.parse(await readBody(req)) as Record<string, unknown>;
        const doc = YAML.parseDocument(fs.readFileSync(file, "utf8"));
        for (const k of ["preset", "layout", "camera", "cursor", "title", "tempo"]) {
          if (!(k in b)) continue;
          if (b[k] === null || b[k] === "" || b[k] === "default") doc.delete(k);
          else doc.set(k, b[k]);
        }
        const text = doc.toString();
        const parsed = Manifest.safeParse(YAML.parse(text));
        if (!parsed.success) return json(res, 400, { error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n") });
        fs.writeFileSync(file, text);
        return json(res, 200, { ok: true, yaml: text });
      }
      if (p === "/api/describe" && req.method === "POST") {
        const b = JSON.parse(await readBody(req)) as { name: string; url: string; describe: string; project?: string };
        if (!b.name) b.name = nextProjectName();
        if (!safeName(b.name)) return json(res, 400, { error: "name must be kebab-case" });
        if (!/^https?:\/\//.test(b.url)) return json(res, 400, { error: "url must start with http(s)://" });
        if (!b.describe?.trim()) return json(res, 400, { error: "describe what to record" });
        const file = path.join(DEMOS, `${b.name}.yaml`);
        if (fs.existsSync(file)) return json(res, 409, { error: "a demo with that name exists" });
        const provider = pickProvider();
        if (!provider) return json(res, 400, { error: "no model configured — set GROQ_API_KEY, MISTRAL_API_KEY, or RETAKE_LOCAL_URL (see README)" });
        let sc;
        try { sc = await scout(b.url); } catch (e) { const m = (e as Error).message; return json(res, 400, { error: unreachable(b.url, e as Error), down: /ERR_CONNECTION_REFUSED|ECONNREFUSED/.test(m) }); }
        const project = b.project ? b.project.replace(/^~/, os.homedir()).trim() : undefined;
        const d = await draftManifest({ name: b.name, url: b.url, describe: b.describe, scout: sc, provider, project, demosDir: DEMOS });
        fs.mkdirSync(DEMOS, { recursive: true });
        fs.writeFileSync(file, d.yaml);
        if (project) assignDemoProject(b.name, project);
        return json(res, 200, { name: b.name, provider: d.provider, retried: d.retried, scouted: sc.elements.length, read: d.digest ? d.digest.files : 0 });
      }
      if (p === "/api/demos" && req.method === "POST") {
        const b = JSON.parse(await readBody(req)) as { name: string; url: string; describe: string; project?: string };
        if (!b.name) b.name = nextProjectName();
        if (!safeName(b.name)) return json(res, 400, { error: "name must be kebab-case" });
        const file = path.join(DEMOS, `${b.name}.yaml`);
        if (fs.existsSync(file)) return json(res, 409, { error: "a demo with that name exists" });
        fs.mkdirSync(DEMOS, { recursive: true });
        fs.writeFileSync(file, starterManifest(b.name, b.url, b.describe ?? ""));
        if (b.project) assignDemoProject(b.name, b.project);
        return json(res, 200, { name: b.name });
      }
      let m = /^\/api\/demos\/([a-z0-9-]+)$/.exec(p);
      if (m) {
        const file = path.join(DEMOS, `${m[1]}.yaml`);
        if (req.method === "GET") {
          if (!fs.existsSync(file)) return json(res, 404, { error: "not found" });
          return json(res, 200, { yaml: fs.readFileSync(file, "utf8") });
        }
        if (req.method === "PUT") {
          const b = JSON.parse(await readBody(req)) as { yaml: string };
          const parsed = Manifest.safeParse(YAML.parse(b.yaml));
          if (!parsed.success) return json(res, 400, { error: parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("\n") });
          if (parsed.data.name !== m[1]) return json(res, 400, { error: `name in yaml (${parsed.data.name}) must match ${m[1]}` });
          fs.writeFileSync(file, b.yaml);
          return json(res, 200, { ok: true, steps: parsed.data.steps.length, scenes: parsed.data.steps.filter((s) => s.action === "scene").length });
        }
      }
      const msc = /^\/api\/demos\/([a-z0-9-]+)\/(scene|trim)$/.exec(p);
      if (msc && req.method === "PATCH") {
        const file = path.join(DEMOS, `${msc[1]}.yaml`);
        if (!fs.existsSync(file)) return json(res, 404, { error: "not found" });
        const b = JSON.parse(await readBody(req)) as Record<string, unknown>;
        const doc = YAML.parseDocument(fs.readFileSync(file, "utf8"));
        if (msc[2] === "trim") {
          const head = Number(b.head ?? 0), tail = Number(b.tail ?? 0);
          if (!head && !tail) doc.delete("trim");
          else doc.set("trim", { head: Math.max(0, Math.round(head * 100) / 100), tail: Math.max(0, Math.round(tail * 100) / 100) });
        } else {
          const steps = doc.get("steps") as YAML.YAMLSeq | undefined;
          const node = steps?.items.find((it) => {
            const n = it as YAML.YAMLMap;
            return typeof n.get === "function" && n.get("action") === "scene" && n.get("label") === b.label;
          }) as YAML.YAMLMap | undefined;
          if (!node) return json(res, 404, { error: `scene "${b.label}" not found` });
          if (b.caption !== undefined) { if (b.caption === "") node.delete("caption"); else node.set("caption", b.caption); }
          if (b.holdMs !== undefined) { if (!b.holdMs) node.delete("holdMs"); else node.set("holdMs", Number(b.holdMs)); }
          if (b.camera !== undefined) {
            if (b.camera === "static") node.set("camera", "static");
            else if (b.camera === "auto") node.set("camera", "auto");
            else if (typeof b.camera === "object") node.set("camera", b.camera);
          }
        }
        const text = doc.toString();
        const parsed = Manifest.safeParse(YAML.parse(text));
        if (!parsed.success) return json(res, 400, { error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n") });
        fs.writeFileSync(file, text);
        return json(res, 200, { ok: true, yaml: text });
      }

      m = /^\/api\/run\/([a-z0-9-]+)$/.exec(p);
      if (m && req.method === "POST") {
        const lock = path.join(outRoot(), m[1], ".retake-lock");
        const existing = runs.get(m[1]);
        if ((!existing || existing.done) && fs.existsSync(lock)) {
          const pid = Number(fs.readFileSync(lock, "utf8"));
          try { process.kill(pid, 0); return json(res, 409, { error: `a run from the terminal (pid ${pid}) is already using outputs/${m[1]} — wait for it` }); } catch { /* stale */ }
        }
        const mode = url.searchParams.get("mode");
        const run = startRun(m[1], { preview: mode === "preview", renderOnly: mode === "render", reuse: url.searchParams.get("reuse") === "1", gif: url.searchParams.get("gif") === "1" });
        return json(res, 200, { running: !run.done, estimate: run.estimate, startedAt: run.startedAt });
      }
      m = /^\/api\/run\/([a-z0-9-]+)\/stream$/.exec(p);
      if (m && req.method === "GET") {
        const run = runs.get(m[1]);
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
        if (!run) {
          res.write(`event: done\ndata: ${JSON.stringify({ code: null })}\n\n`);
          return res.end();
        }
        res.write(`event: stage\ndata: ${JSON.stringify({ stage: run.stage, at: run.stageAt, estimate: run.estimate, startedAt: run.startedAt })}\n\n`);
        for (const l of run.lines) res.write(`data: ${JSON.stringify(l)}\n\n`);
        if (run.done) {
          res.write(`event: done\ndata: ${JSON.stringify({ code: run.code })}\n\n`);
          return res.end();
        }
        run.listeners.add(res);
        req.on("close", () => run.listeners.delete(res));
        return;
      }
      m = /^\/api\/flagged\/([a-z0-9-]+)\/check$/.exec(p);
      if (m && req.method === "POST") {
        const name = m[1];
        if (CHECKING.has(name)) return json(res, 200, { started: false, running: true });
        // A separate process on purpose. Judging blocks on a CLI call, and
        // this server is single-threaded — doing it here would freeze the
        // window for everyone, including an agent mid-recording.
        CHECKING.add(name);
        const cli = entry("cli");
        const child = spawn(cli.command, [...cli.args, "fixed", name, "--out", outRoot()], { cwd: ROOT, env: process.env, stdio: "ignore" });
        child.on("exit", () => CHECKING.delete(name));
        child.on("error", () => CHECKING.delete(name));
        return json(res, 200, { started: true, running: true });
      }

      m = /^\/api\/take\/([a-z0-9-]+)$/.exec(p);
      if (m && req.method === "GET") {
        const dir = path.join(outRoot(), m[1]);
        const tp = path.join(dir, "take.json");
        if (!fs.existsSync(tp)) return json(res, 404, { error: "no take yet" });
        const take = JSON.parse(fs.readFileSync(tp, "utf8"));
        const files = fs.readdirSync(dir).filter((f) => !f.startsWith(".")).flatMap((f) =>
          f === "stills" || f === "clips" ? fs.readdirSync(path.join(dir, f)).map((x) => `${f}/${x}`) : [f]);
        const proof = fs.existsSync(path.join(dir, "proof-log.md")) ? fs.readFileSync(path.join(dir, "proof-log.md"), "utf8") : "";
        const facts = fs.existsSync(path.join(dir, "facts.json")) ? JSON.parse(fs.readFileSync(path.join(dir, "facts.json"), "utf8")) : null;
        const preview = readPreviewReceipt(dir);
        const stamp = ["take.json", "preview.json", "facts.json", "demo.mp4"]
          .map((file) => path.join(dir, file))
          .filter((file) => fs.existsSync(file))
          .reduce((latest, file) => Math.max(latest, fs.statSync(file).mtimeMs), 0);
        // What was flagged on this demo, and the last answer. Read from disk,
        // never judged here: a page load must cost nothing, and a recording
        // must never wait on it.
        let flagged: unknown = null;
        try {
          const mf = path.join(DEMOS, `${m[1]}.yaml`);
          const list = readFlags(mf);
          if (list.length) {
            let last: { checkedAt?: string; takeFinishedAt?: string; items?: unknown[] } | null = null;
            try { last = JSON.parse(fs.readFileSync(path.join(dir, "fixed.json"), "utf8")); } catch { /* never checked */ }
            flagged = {
              flags: list.map((f) => ({ id: f.id, scene: f.scene, expect: f.expect, question: f.question })),
              last,
              // The answer is only about the take it was run against.
              stale: !last || last.takeFinishedAt !== take.finishedAt,
              running: CHECKING.has(m[1]),
            };
          }
        } catch { /* no manifest, no flags */ }
        // Which checks have actually run against THIS take. Read from disk,
        // never judged here — the window must cost nothing to open.
        const checks = readChecks(dir);
        return json(res, 200, { take, files, proof, facts, preview, stamp, dir, flagged, checks });
      }
      // The routine's own files — its north star, mark and typeface — and
      // nothing else: the path comes from routine.json, never from the URL.
      m = /^\/routine\/([a-z0-9-]+)\/(reference|logo|font)$/.exec(p);
      if (m && req.method === "GET") {
        const r = readRoutines(DEMOS)?.routines[m[1]];
        const named = !r ? undefined : m[2] === "reference" ? r.reference : m[2] === "logo" ? r.card?.logo : r.card?.font;
        const f = named ? routinePath(named) : null;
        if (!f || !fs.existsSync(f)) return json(res, 404, { error: "not found" });
        const stat = fs.statSync(f);
        const type = MIME[path.extname(f).toLowerCase()] ?? "application/octet-stream";
        const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? "");
        if (range && type === "video/mp4") {
          const start = Number(range[1] || 0);
          const end = Math.min(range[2] ? Number(range[2]) : stat.size - 1, stat.size - 1);
          if (start > end || start >= stat.size) { res.writeHead(416, { "content-range": `bytes */${stat.size}` }); return res.end(); }
          res.writeHead(206, { "content-type": type, "content-range": `bytes ${start}-${end}/${stat.size}`, "accept-ranges": "bytes", "content-length": end - start + 1 });
          return stream(f, res, { start, end });
        }
        res.writeHead(200, { "content-type": type, "content-length": stat.size, "accept-ranges": "bytes", "cache-control": "no-store" });
        return stream(f, res);
      }
      m = /^\/out\/([a-z0-9-]+)\/((?:stills\/|clips\/)?[A-Za-z0-9._-]+)$/.exec(p);
      if (m && req.method === "GET") {
        const f = path.join(outRoot(), m[1], m[2]);
        if (!fs.existsSync(f)) return json(res, 404, { error: "not found" });
        const stat = fs.statSync(f);
        const type = MIME[path.extname(f)] ?? "application/octet-stream";
        // Range support so <video> can seek.
        const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? "");
        if (range && type === "video/mp4") {
          const start = Number(range[1] || 0);
          const end = Math.min(range[2] ? Number(range[2]) : stat.size - 1, stat.size - 1);
          // A range the file cannot satisfy — a player seeking in a video
          // that was just re-recorded shorter, or a stale tab asking for
          // bytes past the end. This used to writeHead(206) FIRST, then let
          // createReadStream throw on the impossible range; the catch-all
          // tried to answer 500 on top of the sent 206, and THAT throw was
          // outside every catch. One bad seek took the whole window down,
          // which read from the outside as "Retake keeps disconnecting".
          if (start > end || start >= stat.size) {
            res.writeHead(416, { "content-range": `bytes */${stat.size}` });
            return res.end();
          }
          res.writeHead(206, { "content-type": type, "content-range": `bytes ${start}-${end}/${stat.size}`, "accept-ranges": "bytes", "content-length": end - start + 1 });
          return stream(f, res, { start, end });
        }
        res.writeHead(200, { "content-type": type, "content-length": stat.size, "cache-control": "no-store" });
        return stream(f, res);
      }
      json(res, 404, { error: "not found" });
    } catch (e) {
      json(res, 500, { error: (e as Error).message });
    }
  });
  server.listen(port, "127.0.0.1", () => { writeWindow(ROOT, port); process.stdout.write(`retake ui → http://localhost:${port}\n`); });
  return server;
}
