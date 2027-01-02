#!/usr/bin/env node
/**
 * retake — video recording for your coding agent: demos of your app, and testing you can watch.
 *
 * Two areas (src/areas.ts):
 *
 *   retake watch run <journey|project|all>        run journeys in watch/, compared with the last accepted run
 *   retake watch sessions | journeys              what has been watched, newest first
 *   retake watch accept <journey>                 the last run is the new normal
 *   retake watch schedule on                      each night, and whenever the app has a new version
 *   retake watch suggest <url>                    journeys worth watching on an app; `watch add <url> --pick 1,3` writes them
 *   retake watch spot <project|journey|all>       what Watch spotted in the interface, each with its proof
 *
 *   retake demo describe <name> <url> "<what>"    scout + model → demos/<name>.yaml
 *   retake demo validate | dry demos/x.yaml       schema check; every selector and wait, no camera
 *   retake demo run demos/x.yaml                  record + render → outputs/x/
 *   retake demo render outputs/x                  re-render from the existing take (--preset to switch)
 *   retake demo check | verify | sweep | sense outputs/x   the checks that judge a take
 *   retake demo routine                           the house standard — format, captions, voice, music
 *   retake demo --help                            the rest: destroy, calibrate, flag, fixed, notes, share…
 *
 * Shared, top-level: install, ui, login, logins, doctor, tidy.
 * The old top-level names (`retake run`, `retake verify`, …) still work.
 *
 * Run from a clone, the `.ts` source goes through tsx (`npm run retake -- …`);
 * installed from npm, dist/cli.js is the `retake` binary. Same file.
 */
import { BROWSERS, BROWSER_SIZES, PART_NAMES, browserPart, browserStarts, installChromium, launchChromium } from "./browser-home.js";
import { bundledFfmpeg, recorderPatched } from "./self-repair.js";
import { stateDir } from "./busy.js";
import { watchRoot } from "./watch/root.js";
import { buildShare, describeComments, serveShares, sharePortFor, shareReport, shareRoot, shareServerUp, shareUrl, SHARE_PORT } from "./share.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { Command } from "commander";
import { loadManifest, resolve, warnings, type Manifest } from "./manifest.js";
import { acquireLock, canReuse, captureHash, EXPENSIVE_TAKE_SECONDS, keepPrevious, keptTakes, lastCaptureSeconds, unchangedUpTo, record, releaseLock, restoreKept, restorePrevious, stashPrevious, type Take } from "./record.js";
import { check, contactSheetFile, render } from "./render.js";
import { endProgress, setPhase } from "./progress.js";
import { presetNames } from "./presets.js";
import { applyTidy, mb, planTidy } from "./tidy.js";
import { verify } from "./ext/verify.js";
import { notes } from "./ext/notes.js";
import { sense } from "./ext/sense.js";
import { sweep } from "./ext/sweep.js";
import { TEMPLATE, readIntent, writeIntent } from "./ext/intent.js";
import { planCalibration, report, usable, type Result, type Stability } from "./ext/calibrate.js";
import { checkFlags, flag, unflag } from "./ext/flags.js";
import { describeOrphans, findOrphans, healOrphans } from "./ext/heal.js";
import { SHAPES, describePlan, describeTrials, planDestroy, refuseToRun, tryCandidates } from "./ext/destroy.js";
import { addGolden, assertGoldenApproval, goldenSetStatus, inspectMedia, loadGoldenLedger, scoreGolden, verifyGoldenIntegrity, writeGoldenScorecard, type GoldenRubric } from "./ext/golden.js";
import { PKG_ROOT, PROJECT_ROOT, VERSION, entry, isDemoFile } from "./paths.js";
import { followCommands } from "./cli-activity.js";
import { bringUp, loadEnvSpec, stopEnvironment, verify as verifyEnv } from "./recording-env.js";
import { STYLES, VOICES, RoutineSchema, applyToManifest, environmentFor, compare as compareRoutine, compareToReference, preflightAgainst, referenceMissing, learnFrom, measure as measureOutputs, readPlan, describe as describeRoutine, pick as pickRoutine, readRoutines, runRoutine, routineFile, starter, voiceId, writeRoutines, type Routine } from "./routine.js";
import { SECRET_NAME, writeEnvFile } from "./env.js";
import { captureMatchesTake, notePreviewCapture, notePreviewRender, readPreviewReceipt } from "./preview.js";
import { SENTENCE, organise, withAliases } from "./areas.js";
import { firstRun, frontDoorLine, openBrowser } from "./first-run.js";
import { atStart } from "./update.js";
import { startPort } from "./window-link.js";

// The manifest may reference ${VARS}; load .env before any command reads one.
// (`describe` and the UI used to do this individually, so a plain `run` from
// the terminal silently saw empty values — which is how a whole take can fail
// at a login without saying why.)
try {
  const { loadDotenv } = await import("./describe.js");
  loadDotenv(process.cwd());
} catch { /* .env is optional */ }

const program = new Command();
program.name("retake").description(SENTENCE).version(VERSION);
// What the agent types here shows in the window as it goes, the way its tools do (src/cli-activity.ts).
followCommands(program, { root: (watch) => (watch ? watchRoot() : PROJECT_ROOT), out: (root) => watchOut(root) });
// Two areas, `watch` and `demo` (src/areas.ts). The commands below are defined
// as they always were; just before the line is parsed, the video ones move
// under `demo`, and an old top-level name (`retake run`) gets `demo` put in
// front of it, so it runs exactly what it always ran.
const parseLine = program.parseAsync.bind(program);
program.parseAsync = async (argv?: readonly string[], o?: Parameters<typeof parseLine>[1]) => {
  organise(program);
  const line = [...(argv ?? process.argv)];
  // Retake keeps itself up to date (src/update.ts): "updated" said once, and
  // the daily check started in the background. Never waits, never throws.
  atStart(line);
  // The front door: an address (`retake https://your.app`), or `npx retake-demos@latest`
  // alone, opens the window at Watch's "Add an app" — no workspace needed first.
  // Never in a test run: a test's bare `retake` under npx would open a real window.
  const door = frontDoorLine(line);
  if (door) {
    await firstRun(door.address, {
      init: (root) => initWorkspace(root, () => {}),
      cli: entry("cli"),
      browser: { present: () => !!browserPart("shell"), install: (l) => installChromium(l, "shell") },
      say,
      // The window's usual port is 4310; RETAKE_PORT starts the search elsewhere (as for every window Retake starts).
      port: startPort(),
    });
    return program;
  }
  return parseLine(withAliases(line), o);
};

// `retake demo notes | head` closes the pipe before the writer is done, and node
// turns that into an unhandled EPIPE and a stack trace. A command-line tool
// should stop quietly when whoever was reading walks away.
process.stdout.on("error", (e: NodeJS.ErrnoException) => { if (e.code === "EPIPE") process.exit(0); throw e; });

const say = (l: string) => process.stdout.write(l + "\n");

function parseGoldenRubric(value?: string): GoldenRubric {
  const out: Record<string, string> = {};
  for (const part of (value ?? "").split(",").filter(Boolean)) {
    const [name, rating] = part.split("=").map((item) => item.trim());
    if (name && rating) out[name] = rating;
  }
  const names = ["story", "framing", "timing", "text", "motion"] as const;
  if (names.some((name) => !["pass", "watch", "fail"].includes(out[name]))) {
    throw new Error("--rubric must rate story, framing, timing, text, and motion as pass, watch, or fail");
  }
  return Object.fromEntries(names.map((name) => [name, out[name]])) as GoldenRubric;
}

type GoldenApprovalReceipt = {
  version: 1;
  kind: "retake-human-golden-approval";
  id: string;
  title: string;
  approvedBy: string;
  approvedAt: string;
  sourceContainerSha256: string;
  rubric: GoldenRubric;
};

function readGoldenApprovalReceipt(root: string, file: string, source: string): GoldenApprovalReceipt {
  const approvals = path.join(path.resolve(root), ".approvals");
  const absolute = path.resolve(file);
  const relative = path.relative(approvals, absolute);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("approval receipt must come from the golden root's .approvals directory");
  const receipt = JSON.parse(fs.readFileSync(absolute, "utf8")) as GoldenApprovalReceipt;
  if (receipt.version !== 1 || receipt.kind !== "retake-human-golden-approval") throw new Error("unsupported golden approval receipt");
  assertGoldenApproval(receipt);
  if (inspectMedia(source).containerSha256 !== receipt.sourceContainerSha256) throw new Error("approval receipt belongs to different video bytes");
  return receipt;
}


/** Said once, before the camera rolls, when a take is long enough that the
    cheaper ways of getting the same answer are worth knowing about.

    A person who has already spent eight full-quality captures learning the
    shape of a demo has paid for something `--preset draft` would have given
    them in a quarter of the time. The tools existed; nothing said so at the
    moment the cost was being incurred. This is that moment. */
export function costHints(m: Manifest, outDir: string, opts: { preset?: string; until?: string }): string[] {
  const q = resolve(m);
  // Only says a number it has actually seen. A demo nobody has recorded yet
  // gets no estimate, because the honest one does not exist: step count
  // predicts capture time with ~33% error over 31 real takes, and a confident
  // wrong number is worse than none.
  const last = lastCaptureSeconds(outDir);
  if (last === null || last < EXPENSIVE_TAKE_SECONDS) return [];
  const draft = q.name === "draft" || opts.preset === "draft";
  const mins = (n: number) => (n >= 120 ? `${Math.round(n / 60)} min` : `${Math.round(n)}s`);
  const out = [`ℹ the last take of this demo took ${mins(last)} to record.`];
  const ways: string[] = [];
  if (!draft) ways.push("`--preset draft` records the same layout and timing at a quarter of the pixels — use it while the demo is still changing, then run the real preset once");
  if (!opts.until) ways.push("`--until <scene>` stops after one beat, so fixing the ending does not re-record the beginning");
  ways.push("captions, speed, zoom, cards, poster and SIZE are all re-renders — `retake demo render outputs/" + m.name + " --preset <other>` never needs the camera again");
  for (const w of ways) out.push(`  · ${w}`);
  return out;
}

program
  .command("run")
  .description("record the demo and render the video into outputs/<name>")
  .argument("<manifest>", "demo .yaml / .json")
  .option("-o, --out <dir>", "output root", "outputs")
  .option("--headed", "show the browser", false)
  .option("--skip-seed", "do not seed (reuse current app state)", false)
  .option("--no-render", "stop after the raw take")
  .option("--keep-raw", "keep testreel's intermediate files", false)
  .option("--preset <name>", `override the manifest's preset (${presetNames().join(", ")})`)
  .option("--preview", "start the one-capture fast path at preview-fast quality", false)
  .option("--fresh", "discard preview reuse and start a new capture cycle", false)
  .option("--reuse", "reuse the last raw recording if nothing that shapes it changed (re-render only)", false)
  .option("--gif", "also produce a GIF (overrides the manifest)", false)
  .option("--no-master", "skip the archival CRF-14 master — roughly halves render on a long take, and the deliverable is marginally better for it (one encode instead of an encode of an encode)")
  .option("--until <scene>", "record up to the end of this scene, then stop (iterate on one beat without paying for the whole take)")
  .option("--brisk", "record the whole thing without its pacing — every pause skipped, every wait capped. All the steps, none of the holding still: on a long demo that is minutes instead of many. For iterating; record the real one without it.", false)
  .option("--from <scene>", "start the take at this scene — earlier steps still run, at full speed and off camera, so a demo whose ENDING changed stops costing its beginning")
  .option("--name <name>", "write to outputs/<name> instead of the manifest's name — revise a cut without overwriting the published one")
  .action(async (file: string, opts: { out: string; headed: boolean; skipSeed: boolean; render: boolean; keepRaw: boolean; preset?: string; preview: boolean; fresh: boolean; reuse: boolean; gif: boolean; master: boolean; until?: string; from?: string; name?: string; brisk: boolean }) => {
    const loaded = loadManifest(file);
    // Asking for a preset means asking for its SHAPE. A manifest that pins its
    // own `viewport` used to win silently, so `--preset draft` recorded at
    // full size and saved nothing — on the one demo where iterating cheaply
    // mattered most, and with a failing "matches draft" check as the only
    // hint. An explicit --preset now drops the pin.
    let manifest = loaded.manifest;
    if (opts.preview) {
      const { viewport: pinned, ...rest } = loaded.manifest;
      manifest = { ...rest, preset: "preview-fast" };
      if (pinned) say(`ℹ --preview overrides this manifest's viewport (${pinned.width}×${pinned.height})`);
    } else if (opts.preset) {
      const { viewport: pinned, ...rest } = loaded.manifest;
      manifest = { ...rest, preset: opts.preset };
      if (pinned) say(`ℹ --preset ${opts.preset} overrides this manifest's viewport (${pinned.width}×${pinned.height}); recording at the preset's own size`);
    }
    if (opts.gif) manifest = { ...manifest, outputs: { ...manifest.outputs, gif: true } };
    if (opts.preset && !presetNames().includes(opts.preset)) throw new Error(`unknown preset ${opts.preset} — one of ${presetNames().join(", ")}`);
    if (opts.preview && opts.preset && opts.preset !== "preview-fast") throw new Error("--preview cannot be combined with a non-preview preset");
    const dir = loaded.dir;
    if (opts.name && !/^[a-z0-9-]+$/.test(opts.name)) throw new Error("--name must be kebab-case");
    const outDir = path.resolve(opts.out, opts.name ?? manifest.name);
    acquireLock(outDir); // throws if another run owns this folder

    // Reuse: same capture inputs + raw video present → skip the browser.
    // The preview path is stricter: a take is reusable only when its receipt
    // proves it belongs to this one-capture cycle.
    let take: Take | undefined;
    const takePath = path.join(outDir, "take.json");
    const previous = fs.existsSync(takePath)
      ? (() => { try { return JSON.parse(fs.readFileSync(takePath, "utf8")) as Take; } catch { return undefined; } })()
      : undefined;
    const previewReceipt = readPreviewReceipt(outDir);
    const receiptMatches = !!previous
      && previewReceipt?.takeFinishedAt === previous.finishedAt
      && previewReceipt.captureHash === (previous.captureHash ?? null)
      && previewReceipt.rawVideo === previous.video;

    if (!opts.preview && !opts.fresh && previous && receiptMatches && captureMatchesTake(previous, manifest, dir)) {
      releaseLock(outDir);
      throw new Error(`this demo already has a reusable preview capture; final quality must not record again. Run: retake demo render ${path.relative(process.cwd(), outDir)} ${path.relative(process.cwd(), file)} --final --preset post-landscape --no-master`);
    }
    if (opts.preview && !opts.fresh && previous && receiptMatches && captureMatchesTake(previous, manifest, dir)) {
      if (previewReceipt?.finalizedAt) {
        releaseLock(outDir);
        throw new Error("this preview cycle is already finalized; keep it or pass --fresh to start a genuinely new capture");
      }
      if ((previewReceipt?.renderCount ?? 0) > 0) {
        say(`✓ preview already exists: ${path.relative(process.cwd(), path.join(outDir, "demo.mp4"))}`);
        say(`  1 capture · ${previewReceipt?.renderCount} render${previewReceipt?.renderCount === 1 ? "" : "s"} · ${previewReceipt?.totalSec.toFixed(1)}s total`);
        releaseLock(outDir);
        return;
      }
      take = previous;
    } else if (!opts.fresh && opts.reuse && previous && canReuse(previous, manifest, dir)) {
      take = previous;
    }
    for (const w of warnings(manifest)) say(`⚠ ${w}`);
    if (!take) for (const l of costHints(manifest, outDir, opts)) say(l);
    // Say it while it can still be acted on, not in the summary afterwards.
    if (!take && !opts.until && !opts.from) {
      const u = unchangedUpTo(manifest, outDir);
      const last = lastCaptureSeconds(outDir);
      if (u && u.steps > 3) {
        const share = Math.round((u.steps / manifest.steps.length) * 100);
        say(`ℹ the first ${u.steps} of ${manifest.steps.length} steps are identical to your last take of this demo (${share}% of it).`);
        say(`  · --from ${u.scene} records only what changed${last ? `, so roughly ${Math.max(5, Math.round((last * (100 - share)) / 100))}s instead of ${Math.round(last)}s` : ""}`);
      }
    }
    say(`▶ ${manifest.title ?? manifest.name} → ${path.relative(process.cwd(), outDir)}${take ? " · reusing last recording" : ""}`);
    say(`[stage] capture ${take ? "skip" : "start"}`);

    const t0 = Date.now();
    if (!take) {
      // The previous take is moved aside, not deleted: if this recording dies
      // the person still has the one that worked. See stashPrevious.
      stashPrevious(outDir);
      try {
        take = await record(manifest, { until: opts.until, from: opts.from, brisk: opts.brisk, outDir, headed: opts.headed, skipSeed: opts.skipSeed, manifestDir: dir, log: say, locked: true });
      } catch (e) {
        if (restorePrevious(outDir)) say("↩ recording failed — your previous take has been put back");
        endProgress(outDir);
        releaseLock(outDir);
        throw e;
      }
      keepPrevious(outDir, say);
      if (opts.preview && take.ok && !take.partial && !take.brisk && take.video) {
        notePreviewCapture(outDir, take, take.captureSec ?? (Date.now() - t0) / 1000, "preview-fast");
      }
    }
    say(`■ take done in ${((Date.now() - t0) / 1000).toFixed(1)}s · ${take.ok ? "all steps ok" : "SOME STEPS FAILED"} · ${take.video ?? "no video"}`);

    try {
      if (opts.render) {
        say(`[stage] render start`);
        setPhase(outDir, { phase: "rendering", label: "encoding the video" });
        const tr = Date.now();
        const a = await render(manifest, take, outDir, { noMaster: opts.master === false, log: (l) => { if (!l.startsWith("$")) say(l); } });
        const renderSec = (Date.now() - tr) / 1000;
        if (!opts.keepRaw) cleanRaw(outDir, take, a.mp4);
        for (const f of [a.master, a.mp4, a.gif, a.thumbnail, a.proofLog]) if (f) say(`✓ ${path.relative(process.cwd(), f)}`);
        if (a.facts) say(`  ${a.facts.width}×${a.facts.height} @ ${a.facts.fps}fps · ${a.facts.duration.toFixed(1)}s · ${a.facts.encoder} · mp4 ${(a.facts.sizes["demo.mp4"] / 1e6).toFixed(1)} MB${a.gif ? ` · gif ${(a.facts.sizes["demo.gif"] / 1e6).toFixed(1)} MB (${a.facts.gifTool})` : ""} · camera on ${a.facts.cameraScenes} scenes${a.facts.cached ? " · cached" : ""} · render ${renderSec.toFixed(1)}s`);
        const c = check(outDir, manifest);
        say(c.ok ? "check: pass" : "check: FAIL\n  " + c.lines.filter((l) => l.startsWith("FAIL")).join("\n  "));
        if (opts.preview && c.ok) {
          const receipt = notePreviewRender(outDir, take, { preset: "preview-fast", seconds: renderSec, kind: "initial" });
          say(`preview receipt: 1 capture · ${receipt.renderCount} render · ${receipt.totalSec.toFixed(1)}s total · ${receipt.withinTarget ? "within" : "over"} 180s target`);
        }
      }
      setPhase(outDir, { phase: "checking", label: "checking the result" });
      say(`[stage] done`);
    } finally {
      endProgress(outDir);
      releaseLock(outDir);
    }
    if (take.partial) say(`⚠ partial take — ${take.partial}`);
    if (!take.ok || !take.video) process.exitCode = 2;
  });


program
  .command("takes")
  .description("the kept versions of a demo — previous recordings you can go back to")
  .argument("<dir>", "an outputs/<name> dir")
  .action((dir: string) => {
    const kept = keptTakes(path.resolve(dir));
    if (!kept.length) { say(`no kept versions of ${path.basename(dir)} — the current take is the only one.`); return; }
    say(`kept versions of ${path.basename(dir)} (newest first). Only the recording is stored; everything else re-renders.`);
    for (const k of kept) say(`  ${k.id}  ${k.seconds}s · ${k.steps} steps · ${k.mb} MB`);
    say(`\nGo back to one:  retake demo restore ${path.relative(process.cwd(), dir)} <id>`);
  });

program
  .command("restore")
  .description("make a kept version the current take again, and re-render it")
  .argument("<dir>", "an outputs/<name> dir")
  .argument("<id>", "a version id from `retake demo takes`")
  .argument("[manifest]", "manifest to render with (default demos/<name>.yaml)")
  .action(async (dir: string, id: string, manifestFile?: string) => {
    const outDir = path.resolve(dir);
    const name = path.basename(outDir);
    acquireLock(outDir);
    try {
      if (!restoreKept(outDir, id)) throw new Error(`no version "${id}" of ${name} — \`retake demo takes ${path.relative(process.cwd(), outDir)}\` lists them`);
      say(`restored ${id} as the current take`);
      const file = manifestFile ?? path.join("demos", `${name}.yaml`);
      if (!fs.existsSync(file)) { say(`re-render it with:  retake demo render ${path.relative(process.cwd(), outDir)} <manifest>`); return; }
      const { manifest } = loadManifest(file);
      const take = JSON.parse(fs.readFileSync(path.join(outDir, "take.json"), "utf8")) as Take;
      const a = await render(manifest, take, outDir, { log: (l) => { if (!l.startsWith("$")) say(l); } });
      for (const f of [a.master, a.mp4, a.thumbnail, a.proofLog]) if (f) say(`✓ ${path.relative(process.cwd(), f)}`);
    } finally {
      endProgress(outDir);
      releaseLock(outDir);
    }
  });


program
  .command("tidy")
  .description("reclaim disk from outputs — shows what it would remove; nothing goes without --apply")
  .option("-o, --out <dir>", "output root", "outputs")
  .option("--apply", "actually remove them", false)
  .option("--deep", "also remove demo.mp4 (still re-renderable, but it is the deliverable)", false)
  .option("--orphans", "also remove whole folders whose manifest is gone", false)
  .option("--failed", "also remove the whole folder of any take whose steps failed — raw recording included, and there is no getting it back", false)
  .action((opts: { out: string; apply: boolean; deep: boolean; orphans: boolean; failed: boolean }) => {
    const root = path.resolve(opts.out);
    const plan = planTidy(root, { deep: opts.deep, orphans: opts.orphans, failed: opts.failed, demosDir: path.resolve("demos") });
    if (!plan.bytes) { say(`nothing to reclaim in ${path.relative(process.cwd(), root)} — ${mb(plan.keptBytes)} of recordings and deliverables, all of it worth keeping.`); return; }
    for (const g of plan.groups) {
      say(`${mb(g.bytes).padStart(8)}  ${g.what} — ${g.why}`);
      for (const f of g.files.slice(0, 4)) say(`          ${path.relative(root, f)}`);
      if (g.files.length > 4) say(`          … and ${g.files.length - 4} more`);
    }
    say(`${mb(plan.bytes).padStart(8)}  TOTAL reclaimable · ${mb(plan.keptBytes)} kept (raw recordings and take.json — the only things a re-render cannot rebuild)`);
    if (!opts.apply) {
      say(`\nNothing removed. Run again with --apply.`);
      if (!opts.deep) say(`--deep also drops demo.mp4 · --orphans also drops folders whose manifest is gone`);
      return;
    }
    const freed = applyTidy(plan);
    say(`\nfreed ${mb(freed)}. Every demo can still be rebuilt with \`retake demo render outputs/<name>\`.`);
  });






program
  .command("flag")
  .description("mark something as really wrong — it becomes an `expect:` on that scene, and every later recording answers it")
  .argument("<manifest>", "the demo it is wrong in")
  .requiredOption("--scene <label>", "which scene shows it")
  .requiredOption("--expect <sentence>", "what has to be true once it is fixed, in plain words")
  .option("--question <sentence>", "what was originally raised, if it came from `sense`")
  .action((file: string, opts: { scene: string; expect: string; question?: string }) => {
    const r = flag(path.resolve(file), { scene: opts.scene, expect: opts.expect, question: opts.question ?? opts.expect, source: opts.question ? "sense" : "you" });
    if ("error" in r) { say(`✗ ${r.error}`); process.exitCode = 2; return; }
    say(`flagged on ${opts.scene}: "${r.flag.expect}"`);
    say(`Every recording from here on answers it — \`verify\` and \`fixed\` both.`);
    say(`\`retake demo fixed ${path.basename(file).replace(/\.[^.]+$/, "")}\` after the next take.`);
  });


program
  .command("unflag")
  .description("stop watching something you flagged")
  .argument("<manifest>", "the demo it was flagged on")
  .argument("<what>", "the flag's id, or the expectation itself")
  .action((file: string, what: string) => {
    const r = unflag(path.resolve(file), what);
    if ("error" in r) { say(`✗ ${r.error}`); process.exitCode = 2; return; }
    say(`no longer watching: "${r.removed.expect}"`);
  });

program
  .command("fixed")
  .description("did the things you flagged get fixed — answers each one against the newest take, with the few seconds that show it")
  .argument("<demo>", "demo name, or a path to its manifest")
  .option("-o, --out <dir>", "output root", "outputs")
  .option("--no-clips", "skip cutting the clips")
  .action(async (demo: string, opts: { out: string; clips: boolean }) => {
    const file = fs.existsSync(demo) ? path.resolve(demo) : path.resolve("demos", `${demo}.yaml`);
    if (!fs.existsSync(file)) throw new Error(`no ${path.relative(process.cwd(), file)}`);
    const { manifest } = loadManifest(file);
    const outDir = path.resolve(opts.out, manifest.name);
    const r = await checkFlags(file, manifest, outDir, { clips: opts.clips, log: say });
    // Something flagged and still wrong is a failure; nothing flagged is not.
    if (r.checked.some((c) => c.ok !== true)) process.exitCode = 3;
  });

program
  .command("destroy")
  .description("the flows nobody wrote down — writes a manifest for each way this demo could be abused, and tries them")
  .argument("<manifest>", "the demo to derive candidates from")
  .option("-o, --out <dir>", "output root", "outputs")
  .option("--only <shapes>", "just these, comma-separated (see --shapes)")
  .option("--shapes", "list the ways it knows how to break something, and stop", false)
  .option("--run", "actually perform the steps instead of only resolving them — slower, and the only way to catch what happens when an app is really used", false)
  .option("--no-try", "write the candidates and stop")
  .action(async (file: string, opts: { out: string; only?: string; shapes: boolean; run: boolean; try: boolean }) => {
    if (opts.shapes) {
      for (const s of SHAPES) { say(`${s.name}`); say(`  ${s.asks}`); say(`  ${s.because}`); say(""); }
      return;
    }
    const loaded = loadManifest(file);
    const plan = planDestroy(loaded.manifest, path.resolve(opts.out), { only: opts.only?.split(",").map((x) => x.trim()).filter(Boolean) });
    for (const l of describePlan(plan, loaded.manifest)) say(l);
    if (plan.refused) { process.exitCode = 2; return; }
    if (!opts.try || !plan.candidates.length) return;

    // Generating is safe — it makes files. Running clicks things, and that is
    // where the two refusals bite.
    const no = refuseToRun(loaded.manifest, process.env, path.resolve(opts.out));
    if (no) { say(""); say(`✗ not running these: ${no}`); process.exitCode = 2; return; }

    say("");
    const trials = await tryCandidates(plan, { mode: opts.run ? "run" : "dry", manifestDir: loaded.dir, outRoot: path.resolve(opts.out), log: say });
    for (const l of describeTrials(trials, opts.run ? "run" : "dry")) say(l);
    if (trials.some((t) => t.verdict === "broke")) process.exitCode = 3;
  });




program
  .command("calibrate")
  .description("how much to trust `sweep` — seeds a known defect into a working demo, records each one, and counts what it finds")
  .argument("<manifest>", "a demo whose app is running")
  .option("-o, --out <dir>", "output root", "outputs")
  .option("--only <names>", "just these defects, comma-separated")
  .option("--plan", "write the variants and stop", false)
  .action(async (file: string, opts: { out: string; only?: string; plan: boolean }) => {
    const loaded = loadManifest(file);
    const outRoot = path.resolve(opts.out);
    const plan = planCalibration(loaded.manifest, outRoot, { only: opts.only?.split(",").map((x) => x.trim()).filter(Boolean) });
    say(`${plan.variants.length} variants in ${path.relative(process.cwd(), plan.root)}/ — one control, ${plan.variants.length - 1} seeded`);
    if (opts.plan) return;

    const results: Result[] = [];
    /** Sweep once, and give back what it said. */
    const look = async (m: typeof loaded.manifest, dir: string, fresh: boolean) =>
      (await sweep(m, dir, () => {}, { demosDir: path.resolve("demos"), fresh })).frames.flatMap((f) => f.issues.map((i) => i.kind));

    let stability: Stability = null;
    for (const v of plan.variants) {
      const dir = path.join(plan.root, v.name);
      say(`\n${v.name}${v.defect ? ` — ${v.defect.looks}` : ""}`);
      try {
        const take = await record(v.manifest, { outDir: dir, manifestDir: loaded.dir, headed: false, log: () => {} });
        await render(v.manifest, take, dir, { log: () => {}, noMaster: true });
        // A recording that fell over, recorded nothing, or produced no frames
        // measures nothing — whichever end of it broke. Asking sweep about it
        // and reporting the empty answer is how a run against an app that was
        // not even running came back reading "none on the control".
        const fit = usable(dir, take);
        if (!fit.ok) {
          results.push({ variant: v.name, defect: v.defect, kinds: [], found: false, seeded: false, why: fit.why, other: 0 });
          say(`  → not measured: ${fit.why}`);
          continue;
        }
        const kinds = await look(v.manifest, dir, false);
        const found = !v.defect ? false : kinds.some((k) => k.toUpperCase().startsWith(v.defect!.expect.split(" ")[0]));
        results.push({ variant: v.name, defect: v.defect, kinds, found, seeded: true, other: v.defect ? kinds.filter((k) => !k.toUpperCase().startsWith(v.defect!.expect.split(" ")[0])).length : 0 });
        say(`  → ${kinds.join(", ") || "nothing"}`);
        // The control, asked the same question about the same frames a second
        // time. Judges are not deterministic, and a harness that never checks
        // this cannot tell a real finding from a coin landing heads.
        if (!v.defect) {
          say("  asking the control again, to see whether the answer holds");
          stability = { first: kinds, again: await look(v.manifest, dir, true) };
          say(`  → ${stability.again.join(", ") || "nothing"}`);
        }
      } catch (e) {
        const msg = String((e as Error).message).split("\n")[0].slice(0, 90);
        results.push({ variant: v.name, defect: v.defect, kinds: [], found: false, seeded: false, why: `the run threw — ${msg}`, other: 0, error: msg });
        say(`  → could not run: ${msg}`);
      }
    }
    for (const l of report(results, stability)) say(l);
    fs.writeFileSync(path.join(plan.root, "report.json"), JSON.stringify({ at: new Date().toISOString(), demo: loaded.manifest.name, results, stability }, null, 2) + "\n");
    // The false-positive rate is the number people act on. If the control did
    // not record, this run produced no number at all, and exiting 0 says the
    // opposite.
    const control = results.find((r) => !r.defect);
    if (!control?.seeded) { process.exitCode = 3; say("\nnothing was measured — fix the run before quoting any of this."); }
  });

program
  .command("intent")
  .description("what this product IS — the context every visual check is missing without it")
  .argument("[text]", "the note to save; omit to read what is there")
  .option("--demo <name>", "a note for one demo's app, rather than the whole workspace")
  .option("--starter", "write a starter file to fill in", false)
  .action((text: string | undefined, opts: { starter: boolean; demo?: string }) => {
    const demos = path.resolve("demos");
    if (opts.starter || (!text && !readIntent(demos, opts.demo))) {
      if (readIntent(demos, opts.demo) && !text) { say(readIntent(demos, opts.demo)!); return; }
      say(`wrote ${path.relative(process.cwd(), writeIntent(demos, TEMPLATE, opts.demo))} — fill it in.`);
      say("Without it, every check judges your app as a generic web page: anything deliberate about it can come back as a defect.");
      return;
    }
    if (!text) { say(readIntent(demos, opts.demo) ?? ""); return; }
    say(`saved to ${path.relative(process.cwd(), writeIntent(demos, text, opts.demo))}`);
  });

program
  .command("sweep")
  .description("look at every frame as a whole — the ten ways a picture can be wrong, checked on each one, whether or not anybody asked")
  .argument("<dir>", "an outputs/<name> dir")
  .argument("[manifest]", "manifest (default demos/<name>.yaml)")
  .option("--all", "the middle of each scene too, not just its last moment", false)
  .option("--concurrency <n>", "how many frames to look at at once", "4")
  .option("--fresh", "ask about every frame again, even the ones that have not changed", false)
  .action(async (dir: string, manifestFile: string | undefined, opts: { all: boolean; concurrency: string; fresh: boolean }) => {
    const outDir = path.resolve(dir);
    const file = manifestFile ?? path.join("demos", `${path.basename(outDir)}.yaml`);
    if (!fs.existsSync(file)) throw new Error(`no ${file} — pass the manifest path`);
    // No exit code, deliberately. Some of these are judgement; `verify` gates.
    await sweep(loadManifest(file).manifest, outDir, say, { all: opts.all, concurrency: Number(opts.concurrency) || 4, fresh: opts.fresh });
  });

program
  .command("sense")
  .description("does the run ADD UP — what went in against what came out, across the whole demo")
  .argument("<dir>", "an outputs/<name> dir")
  .argument("[manifest]", "manifest (default demos/<name>.yaml)")
  .action((dir: string, manifestFile?: string) => {
    const outDir = path.resolve(dir);
    const file = manifestFile ?? path.join("demos", `${path.basename(outDir)}.yaml`);
    if (!fs.existsSync(file)) throw new Error(`no ${file} — pass the manifest path`);
    // Deliberately no exit code. sense asks questions; `verify` is the gate.
    sense(loadManifest(file).manifest, outDir, say);
  });


program
  .command("heal")
  .description("write back the demo files for recordings whose manifest went missing — the window only lists demos, so those recordings are invisible until it does")
  .option("-o, --out <dir>", "output root", "outputs")
  .option("--apply", "actually write them (without this it only says what it would do)", false)
  .action((opts: { out: string; apply: boolean }) => {
    const orphans = findOrphans(path.resolve(opts.out), path.resolve("demos"));
    const written = opts.apply ? healOrphans(orphans, path.resolve("demos")) : null;
    for (const l of describeOrphans(orphans, written)) say(l);
  });

program
  .command("notes")
  .description("what everyone has actually been doing — reads outputs/ back and says the few things worth saying")
  .option("-o, --out <dir>", "output root", "outputs")
  .option("--all", "every note, not just the five that matter", false)
  .option("--days <n>", "how far back to look", "14")
  .action((opts: { out: string; all: boolean; days: string }) => {
    const { lines } = notes(path.resolve(opts.out), { all: opts.all, days: Number(opts.days) || 14 });
    for (const l of lines) say(l);
  });

program
  .command("verify")
  .description("did it LOOK right — puts each scene's `expect` question to a vision model against that scene's still")
  .argument("<dir>", "an outputs/<name> dir containing take.json and stills/")
  .argument("[manifest]", "manifest to read the expectations from (default demos/<name>.yaml)")
  .action(async (dir: string, manifestFile?: string) => {
    const outDir = path.resolve(dir);
    const file = manifestFile ?? path.join("demos", `${path.basename(outDir)}.yaml`);
    if (!fs.existsSync(file)) throw new Error(`no ${file} — pass the manifest path`);
    const { manifest } = loadManifest(file);
    const v = await verify(manifest, outDir, say, file);
    // 3, the same code dry and check already use for "this did not pass".
    if (!v.ok) process.exitCode = 3;
  });

program
  .command("render")
  .description("render the video again from the take already recorded: seconds, no browser")
  .argument("<dir>", "an outputs/<name> dir containing take.json")
  .argument("[manifest]", "manifest to use (default: from take.json's sibling manifest path or demos/<name>.yaml)")
  .option("--preset <name>", "override the manifest's preset for this render")
  .option("--scene <label>", "render just one scene to scene-<label>.mp4 (fast, hardware encode)")
  .option("--gif", "also produce a GIF", false)
  .option("--force", "ignore the render cache", false)
  .option("--final", "finish a one-capture preview cycle from the existing raw take", false)
  .option("--no-master", "skip the archival CRF-14 master — halves render on a long take")
  .option("--with-master", "also create the archival master during a final render", false)
  .option("--out <dir>", "write the render into a NEW directory, leaving the original untouched")
  .action(async (dir: string, manifestFile: string | undefined, opts: { preset?: string; scene?: string; gif: boolean; force: boolean; final: boolean; master: boolean; withMaster: boolean; out?: string }) => {
    if (opts.final && opts.scene) throw new Error("--final cannot render only one scene");
    if (opts.final && opts.out) throw new Error("--final must close the preview cycle in its original output directory");
    const takePath = path.join(dir, "take.json");
    const take = JSON.parse(fs.readFileSync(takePath, "utf8")) as Take;
    // Revising a published cut should not destroy it. Copy the take (and the
    // raw video it points at) into the new directory and render there.
    if (opts.out) {
      const dest = path.resolve(opts.out);
      fs.mkdirSync(dest, { recursive: true });
      for (const f of fs.readdirSync(path.resolve(dir))) {
        if (/^(demo|master)\.mp4$|^demo\.gif$|\.png$|^proof-log\.md$|^facts\.json$|^stills$/.test(f)) continue;
        const from = path.join(path.resolve(dir), f);
        if (fs.statSync(from).isDirectory()) continue;
        fs.copyFileSync(from, path.join(dest, f));
      }
      if (take.video) {
        // The take points at its raw video by absolute path; a copied
        // directory has to point at its own copy or it renders the original.
        const base = path.basename(take.video);
        const copied = path.join(dest, base);
        if (fs.existsSync(copied)) take.video = copied;
        else { fs.copyFileSync(take.video, copied); take.video = copied; }
        fs.writeFileSync(path.join(dest, "take.json"), JSON.stringify(take, null, 2));
      }
      say(`▶ rendering into ${path.relative(process.cwd(), dest)} — ${path.relative(process.cwd(), path.resolve(dir))} is untouched`);
      dir = dest;
    }
    const name = path.basename(path.resolve(dir));
    const mf = manifestFile ?? guessManifest(name);
    const loaded = loadManifest(mf);
    const chosenPreset = opts.preset ?? (opts.final ? "post-landscape" : undefined);
    if (opts.final && chosenPreset !== "post-landscape") throw new Error("--final requires --preset post-landscape");
    let manifest = chosenPreset ? { ...loaded.manifest, preset: chosenPreset } : loaded.manifest;
    if (opts.gif) manifest = { ...manifest, outputs: { ...manifest.outputs, gif: true } };
    acquireLock(path.resolve(dir));
    try {
      if (opts.final && !captureMatchesTake(take, manifest, loaded.dir)) {
        throw new Error("the preview take no longer matches the manifest's capture-relevant steps; record a new preview");
      }
      const before = readPreviewReceipt(path.resolve(dir));
      const receiptMatchesTake = !!before
        && before.takeFinishedAt === take.finishedAt
        && before.captureHash === (take.captureHash ?? null)
        && before.rawVideo === take.video;
      if (opts.final && !receiptMatchesTake) {
        throw new Error("final render requires a current preview capture receipt; run with --preview first");
      }
      if (receiptMatchesTake) {
        if (before.finalizedAt) throw new Error(`preview workflow is already finalized as ${before.finalPreset}; start a fresh preview cycle to change it`);
        if (!before.renders.some((event) => event.kind === "initial")) {
          throw new Error("preview workflow requires its initial preview render before a correction or final");
        }
        if (!opts.final && before.correctionsUsed >= 1) {
          throw new Error("preview correction budget is spent; make the final render or record a fresh preview");
        }
      }
      const renderStart = Date.now();
      const a = await render(manifest, take, path.resolve(dir), {
        log: say,
        force: opts.force,
        scene: opts.scene,
        noMaster: opts.final ? !opts.withMaster : opts.master === false,
      });
      for (const f of [a.master, a.mp4, a.gif, a.thumbnail]) if (f) say(`✓ ${path.relative(process.cwd(), f)}`);
      if (a.facts) say(`  ${Object.entries(a.facts.timings).map(([k, v]) => `${k} ${v}s`).join(" · ")}${a.facts.cached ? " (cached)" : ""}`);
      if (!opts.scene) {
        const result = check(path.resolve(dir), manifest);
        say(result.lines.join("\n"));
        if (opts.final && !result.ok) throw new Error("final render failed check; preview workflow was not finalized");
        if (result.ok && receiptMatchesTake) {
          const kind = opts.final ? "final" : "correction";
          const receipt = notePreviewRender(path.resolve(dir), take, {
            preset: manifest.preset,
            seconds: (Date.now() - renderStart) / 1000,
            kind,
          });
          say(`preview receipt: 1 capture · ${receipt.renderCount} renders · ${receipt.totalSec.toFixed(1)}s total · ${receipt.withinTarget ? "within" : `${receipt.overTargetSec.toFixed(1)}s over`} 180s target${receipt.finalPreset ? ` · final ${receipt.finalPreset}` : ""}`);
        }
      }
    } finally {
      releaseLock(path.resolve(dir));
    }
  });

program
  .command("stitch")
  .description("join existing output dirs (demo.mp4) or video files in order; fit to the first clip's canvas/fps")
  .argument("<inputs...>", "two or more output dirs or video files, in playback order")
  .requiredOption("-o, --out <file>", "new MP4 file; never overwrites an existing file")
  .option("--transition <style>", "cut, fade, dissolve, wipeleft, wiperight, slideleft, slideup, circleopen", "cut")
  .option("--transition-ms <ms>", "overlap per join, 120–1200ms (ignored for cut)", "400")
  .option("--no-audio", "explicitly discard source audio (default: preserve first stream, crossfade with video)")
  .action(async (inputs: string[], opts: { out: string; transition: string; transitionMs: string; audio: boolean }) => {
    const { stitch } = await import("./render.js");
    const file = stitch(inputs, opts.out, { transition: { style: opts.transition, ms: Number(opts.transitionMs) }, audio: opts.audio, log: say });
    say(`✓ ${path.relative(process.cwd(), file)}`);
  });

program
  .command("mcp")
  .description("run Retake as an MCP server, so your own coding agent can drive it")
  .action(async () => {
    // stdio belongs to the protocol from here on; the module talks and exits.
    await import("./operator/tools.js");
  });

/** Files a workspace needs. Never overwrites; says what it did. */
function initWorkspace(root: string, say: (l: string) => void): void {
  const made: string[] = [];
  for (const d of ["demos", "outputs"]) {
    const p = path.join(root, d);
    if (!fs.existsSync(p)) { fs.mkdirSync(p, { recursive: true }); made.push(d + "/"); }
  }
  const env = path.join(root, ".env");
  if (!fs.existsSync(env)) { fs.copyFileSync(path.join(PKG_ROOT, ".env.example"), env); made.push(".env"); }
  // Outputs are big and sessions are secrets: keep both out of the user's git.
  const gi = path.join(root, ".gitignore");
  const lines = ["outputs/", ".auth/", ".env", ".drafts/", ".trash/", "ideas/"];
  const have = fs.existsSync(gi) ? fs.readFileSync(gi, "utf8") : "";
  const missing = lines.filter((l) => !have.split(/\r?\n/).some((h) => h.trim() === l || h.trim() === l.replace(/\/$/, "")));
  if (missing.length) {
    fs.writeFileSync(gi, (have ? have.replace(/\n*$/, "\n\n") : "") + "# retake\n" + missing.join("\n") + "\n");
    made.push(`.gitignore (+${missing.length})`);
  }
  say(made.length ? `✓ workspace ${root}: ${made.join(", ")}` : `✓ workspace ${root}: already set up`);
}

/** The MCP server entry, for every config format. */
function mcpServer(ui: string): { command: string; args: string[]; env: Record<string, string> } {
  const tools = entry("operator/tools");
  return { command: tools.command, args: tools.args, env: { RETAKE_ROOT: process.cwd(), RETAKE_UI: ui } };
}
const toml = (server: ReturnType<typeof mcpServer>) => [
  "  [mcp_servers.retake]",
  `  command = ${JSON.stringify(server.command)}`,
  `  args = ${JSON.stringify(server.args)}`,
  `  env = { ${Object.entries(server.env).map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join(", ")} }`,
].join("\n");

program
  .command("init")
  .description("make this folder a Retake workspace: demos/, outputs/, .env, .gitignore entries")
  .action(() => initWorkspace(process.cwd(), say));

program
  .command("build-native")
  .description("build Retake's Mac window recorder from its source, wherever Retake is installed (needs Xcode's command-line tools)")
  .action(() => {
    if (process.platform !== "darwin") throw new Error("the window recorder is for recording Mac apps, on a Mac");
    const r = spawnSync(process.execPath, [path.join(PKG_ROOT, "scripts", "build-native.mjs")], { stdio: "inherit" });
    if (r.status !== 0) throw new Error("the build failed: if it says xcrun or swiftc is missing, install Xcode's command-line tools (xcode-select --install) and run it again");
    say("Next: `retake doctor --native`. The first recording asks macOS to let the app you run Retake from record the screen.");
  });

program
  .command("scout")
  .description("list what is on a page, or with --app the controls of a Mac app, as targets a demo can use")
  .argument("[url]", "a web page")
  .option("--app <app>", "a Mac app's name (e.g. TextEdit) or bundle id, instead of a url")
  .option("--fresh", "quit the app and start it again first", false)
  .action(async (url: string | undefined, opts: { app?: string; fresh: boolean }) => {
    if (opts.app) {
      const { scoutApp } = await import("./drivers/native-dry.js");
      for (const l of await scoutApp(opts.app, opts.fresh ? "fresh" : "reuse")) say(l);
      return;
    }
    if (!url) throw new Error("give a url, or --app <Mac app>");
    const { scout } = await import("./describe.js");
    const sc = await scout(url);
    say(`${sc.title}\n${sc.headings.join(" | ")}`);
    for (const e of sc.elements) say(`- ${e.tag} · ${e.selector} · ${e.text || e.placeholder || e.href || ""}`);
  });

program
  .command("about")
  .argument("[topic...]", "an area (watch, show, screening, prototype, vandal, north star, release review) or words like price, data, update, uninstall")
  .description("what Retake is and how to use it: the map, or one area's short guide")
  .action(async (topic: string[]) => {
    const { about } = await import("./guide.js");
    say(about(topic.join(" ")));
  });

program
  .command("doctor")
  .description("check that everything Retake needs is in place")
  .option("--native", "also check what recording Mac apps needs", false)
  .option("--fix", "fix what it found that reaches the wrong Retake (asks before renaming a shell alias)", false)
  .action(async (opts: { native: boolean; fix: boolean }) => {
    let bad = 0;
    const ok = (l: string) => say(`✓ ${l}`);
    const no = (l: string) => { bad++; say(`✗ ${l}`); };
    const major = Number(process.versions.node.split(".")[0]);
    (major >= 20 ? ok : no)(`node ${process.versions.node}${major < 20 ? " — Retake needs 20 or newer" : ""}`);
    // The browser comes in two parts, each fetched the first time it is needed.
    const shell = browserPart("shell"), full = browserPart("full");
    // On disk is not enough: it is started for a moment, because an agent's sandbox can stop a browser that is whole.
    const started = shell ? await browserStarts() : null;
    if (!shell) say(`· ${PART_NAMES.shell} is not downloaded yet: the first recording fetches it, about ${BROWSER_SIZES.shell.download} MB (${BROWSER_SIZES.shell.disk} MB on disk), into ${BROWSERS}. Or run: retake install`);
    else if (started?.ok) ok(`${PART_NAMES.shell} starts: ${shell}`);
    else if (started?.sandboxed) no(started.why);
    else no(`${PART_NAMES.shell} is on this computer but doesn’t start (${shell}). ${started?.why}`);
    if (started && !started.ok && started.sandboxed) say(`· ${PART_NAMES.full} can’t start inside the sandbox either`);
    else full ? ok(`${PART_NAMES.full}: ${full}`) : say(`· ${PART_NAMES.full} is not downloaded yet: it comes the first time a window opens for you, about ${BROWSER_SIZES.full.download} MB (${BROWSER_SIZES.full.disk} MB on disk)`);
    try {
      const require = createRequire(import.meta.url);
      const ff = require("ffmpeg-static") as string;
      fs.existsSync(ff) ? ok(`ffmpeg ${ff}`) : say("· ffmpeg not downloaded yet — the first render fetches it (or run: retake install)");
    } catch { no("ffmpeg-static not found — reinstall retake-demos"); }
    const patched = recorderPatched();
    if (patched === false) no("Retake's recorder patch is not applied — run any retake command once and it applies itself");
    const which = (bin: string) => spawnSync("which", [bin], { encoding: "utf8" }).stdout.trim();
    say(which("gifski") ? `✓ gifski (better GIFs)` : `· gifski not installed — GIFs fall back to ffmpeg (brew install gifski)`);
    say(which("claude") ? `✓ claude CLI — \`retake install\` can register the tools` : `· claude CLI not found — paste the config from \`retake agent\` into your agent`);
    say(which("codex") ? `✓ codex CLI` : `· codex CLI not found (fine if you don't use Codex)`);
    const root = process.cwd();
    fs.existsSync(path.join(root, "demos")) ? ok(`workspace ${root}`) : say(`· ${root} is not a workspace yet — run: retake init`);
    // Mac apps are optional: a person who records websites never needs any
    // of it, so it is one quiet line until they do.
    const appDemos = (() => { try { return fs.readdirSync(path.join(root, "demos")).filter((f) => /\.ya?ml$/.test(f) && /^app:/m.test(fs.readFileSync(path.join(root, "demos", f), "utf8"))); } catch { return []; } })();
    const { findCuaDriver } = await import("./drivers/cua.js");
    if (opts.native || appDemos.length || findCuaDriver()) {
      const { nativeDoctor, describeNative } = await import("./drivers/native-doctor.js");
      const r = nativeDoctor();
      say("");
      for (const l of describeNative(r)) say(l);
      if (!r.ready && (opts.native || appDemos.length)) bad++;
    } else {
      say("· Mac apps: not set up (optional) — `retake doctor --native` shows what recording one needs");
    }
    // Is this the newest Retake, and does everything reach it: the command in
    // the person's shell, the agents' tools, the agents' skill.
    const { updateLines, health, healthLines } = await import("./update-health.js");
    say("");
    for (const l of await updateLines()) { if (l.bad) bad++; say(l.line); }
    const h = await health();
    const wrong = healthLines(h);
    for (const l of wrong) { bad++; say(`✗ ${l.line}`); }
    if (!wrong.length) ok("`retake` in your shell, your agents' tools and their skill all reach this Retake");
    if (opts.fix) await fixHealth(h);
    if (bad) process.exitCode = 1;
  });

/** `retake doctor --fix`: point the agents' tools at this Retake, refresh the
    skill, and rename a shadowing alias only after a yes typed in a terminal. */
async function fixHealth(h: import("./update-health.js").Health): Promise<void> {
  const { reRegister, refreshSkill, renameDefinition } = await import("./update-health.js");
  say("");
  if (h.mcp.state === "other" || h.mcp.state === "missing") {
    const r = reRegister();
    say(r.ok ? "✓ Your agents' Retake tools now run this Retake. Restart your agent sessions to use them." : `✗ ${r.why}.`);
  }
  if (h.skill === "old" && refreshSkill()) say("✓ Your agents' Retake skill is this Retake's.");
  const d = h.definition;
  if (d && (h.shell.kind === "alias" || h.shell.kind === "function")) {
    say(`In ${d.file}, line ${d.line}:`);
    say(`  before  ${d.before}`);
    say(`  after   ${d.after}`);
    if (!process.stdin.isTTY) { say("· Renaming it needs your yes: run `command retake doctor --fix` in your own terminal, or press Rename it in the Retake window."); return; }
    const yes = /^y(es)?$/i.test(await promptLine("Rename it? A copy of the file is kept first. [y/N] ", false));
    if (!yes) { say("· Left as it was."); return; }
    try {
      const { backup } = renameDefinition(d);
      say(`✓ Renamed. The old file is kept as ${backup}. New terminal windows run Retake when you type retake; the old one is now ${d.newName}.`);
    } catch (e) { say(`✗ ${(e as Error).message}`); }
  }
}

program
  .command("update")
  .description("update Retake now: npm for a global install, a safe fast-forward and rebuild for a clone")
  .action(async () => {
    const { askRegistry, installGlobal, installKind, newer, runAfterUpdate } = await import("./update.js");
    const k = installKind();
    if (k.kind === "npx") { say("This Retake came through npx. `npx retake-demos@latest` always starts the newest; there is nothing to update."); return; }
    if (k.kind === "other") { say(`This Retake is part of the project in ${path.resolve(PKG_ROOT, "..", "..")}; update retake-demos there.`); return; }
    if (k.kind === "clone") {
      const { updateClone } = await import("./update-clone.js");
      say(`Updating the copy of Retake in ${k.dir}…`);
      const r = await updateClone(k.dir);
      if (!r.ok) { say(`✗ ${r.why}`); process.exitCode = 1; return; }
      runAfterUpdate(k.dir);
      say(`✓ ${r.message}${r.rebuilt ? " Rebuilt." : ""} Restart your agent sessions and the Retake window to use it.`);
      return;
    }
    const got = await askRegistry();
    if (!got) { say("✗ Couldn't reach the npm registry; check the internet connection and try again."); process.exitCode = 1; return; }
    if (!newer(got.latest, VERSION)) { say(`✓ Retake ${VERSION} is the newest.`); return; }
    say(`Updating Retake ${VERSION} to ${got.latest}…`);
    const r = await installGlobal(k.prefix, got.latest, { dir: stateDir(), version: VERSION });
    if (!r.ok) { say(`✗ Retake couldn't update itself: ${r.why}.`); process.exitCode = 1; return; }
    say(`✓ Retake updated to ${got.latest}. Restart your agent sessions and the Retake window to use it.`);
  });

program
  .command("install")
  .description("set up this folder as the workspace, download the browser, register the tools with Claude Code (and print the Codex config)")
  .option("--ui <url>", "the Retake window agents report into", "http://localhost:4310")
  .option("--allow-agent [on|off]", "only after the person said yes: let Claude Code run Retake's commands and tools in this project without asking each time (adds Bash(retake:*) and mcp__retake to .claude/settings.local.json); off takes exactly those out again")
  .action(async (o: { ui: string; allowAgent?: string | boolean }) => {
    const os = await import("node:os");
    const { execFileSync } = await import("node:child_process");
    const allow = o.allowAgent === undefined ? null : o.allowAgent === true || /^(on|yes|true)$/i.test(String(o.allowAgent)) ? true : /^(off|no|false)$/i.test(String(o.allowAgent)) ? false : (() => { throw new Error("--allow-agent is on or off"); })();
    const allowSay = async (on: boolean) => {
      const { agentProject, allowAgent } = await import("./allow-agent.js");
      const r = allowAgent(agentProject(process.cwd()), on);
      if (on) say(r.added.length ? `✓ Claude Code may now run Retake here without asking: added ${r.added.join(", ")} to ${r.file}. \`retake install --allow-agent off\` takes them out.` : `✓ Claude Code already runs Retake here without asking (${r.file}).`);
      else say(r.removed.length ? `✓ took ${r.removed.join(", ")} out of ${r.file}: Claude Code asks before each Retake command again.` : `· nothing of Retake's was in ${r.file}.`);
    };
    if (allow === false) { await allowSay(false); return; }
    // 1. the workspace: demos/ and outputs/ live where the command was run
    initWorkspace(process.cwd(), say);
    // 2. the browser
    if (bundledFfmpeg()) say("✓ ffmpeg present");
    else say("✗ could not get ffmpeg — install it once (brew install ffmpeg) and try again");
    // Only the part recording needs; the browser that opens for you comes the first time a window opens.
    if (browserPart("shell")) say(`✓ ${PART_NAMES.shell} present`);
    else if (installChromium(say, "shell")) say(`✓ ${PART_NAMES.shell} downloaded`);
    else say("✗ could not download the browser. Check the internet connection, then run retake install again");
    if (!browserPart("full")) say(`· ${PART_NAMES.full} comes the first time a window opens for you: about ${BROWSER_SIZES.full.download} MB, once`);
    // The window, started now on its own, so every link given from here on opens.
    let win = o.ui.replace(/\/$/, "");
    try { const { ensureWindow } = await import("./window-link.js"); const w = await ensureWindow(process.cwd()); if (w) win = w.url; } catch { /* `retake ui` says why */ }
    // 3. the tools, registered with Claude Code for every project, reporting into that window
    const server = mcpServer(win);
    // Running install again (an upgrade, a new workspace) finds the tools
    // already registered — replace that registration rather than calling it
    // a failure, so it points at this install and this folder.
    const add = () => execFileSync("claude", ["mcp", "add-json", "retake", JSON.stringify(server), "--scope", "user"], { stdio: "pipe", encoding: "utf8" });
    try {
      add();
      say("✓ Claude Code: retake tools registered (user scope)");
    } catch (e) {
      const why = String((e as { stderr?: string }).stderr ?? (e as Error).message ?? "");
      let fixed = false;
      if (/already exists/i.test(why)) {
        try { execFileSync("claude", ["mcp", "remove", "retake", "--scope", "user"], { stdio: "pipe" }); add(); fixed = true; } catch { /* fall through */ }
      }
      say(fixed ? "✓ Claude Code: retake tools re-registered for this folder (user scope)"
        : /ENOENT/.test(why) ? "✗ Claude Code CLI not found — run `retake agent` and paste the config yourself"
        : `✗ Claude Code refused to register the tools${why.trim() ? ` (${why.trim().split("\n").pop()})` : ""} — run \`retake agent\` and paste the config yourself`);
    }
    // 4. the skill: when to reach for the tools, and in what order
    const skillSrc = path.join(PKG_ROOT, "skill", "SKILL.md");
    const skillDst = path.join(os.homedir(), ".claude", "skills", "recording-product-demos");
    if (fs.existsSync(skillSrc)) {
      fs.mkdirSync(skillDst, { recursive: true });
      fs.copyFileSync(skillSrc, path.join(skillDst, "SKILL.md"));
      say("✓ Claude Code: recording-product-demos skill installed");
    }
    say("");
    say("Codex — add to ~/.codex/config.toml (Codex has no skill store; the tool descriptions carry the method):");
    say(toml(server));
    if (allow) await allowSay(true);
    say("");
    say(`The Retake window: ${win} (Watch ${win}/watch, Show ${win}/demos). It keeps running on its own.`);
    say("For you, the agent: Retake's MCP tools load at the start of the next session. In this one, the `retake` command does the same, so carry on; nobody needs to restart anything now.");
    say("Start every command with `retake` itself (no variables or other commands in front), so one allow covers it.");
  });

program
  .command("agent")
  .description("print the config to paste into Claude Code, Codex, or Cursor")
  .option("--ui <url>", "the Retake window to report into", "http://localhost:4310")
  .action((o: { ui: string }) => {
    // RETAKE_UI is what makes the app a window onto the work rather than a
    // folder you check afterwards: the tools report progress there as they go.
    const server = mcpServer(o.ui);
    const cfg = { mcpServers: { retake: server } };
    say("Add Retake to your agent, then ask it for a demo in plain English.\n");
    say("Claude Code — run this once:");
    say(`  claude mcp add-json retake '${JSON.stringify(server)}'\n`);
    say("Codex — add to ~/.codex/config.toml:");
    say(toml(server) + "\n");
    say("Cursor / anything else that speaks MCP — .cursor/mcp.json or equivalent:");
    say(JSON.stringify(cfg, null, 2) + "\n");
    say("Then just say: “record a demo of my app at localhost:3000 showing the sign-up flow”.");
    say(`Keep ${o.ui}/demos open while it works — the plan, the run and the video appear there.`);
    say("Retake will not start your app from outside its own window unless you add RETAKE_ALLOW_START=1 above.");
  });

/** Read one line from stdin. On a terminal, `hide` switches to raw mode so the
    characters are not echoed; on a pipe, lines are simply consumed in order. */
let stdinBuf = "";
function promptLine(label: string, hide: boolean): Promise<string> {
  process.stdout.write(label);
  const tty = !!process.stdin.isTTY;
  const raw = hide && tty;
  if (raw) process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((resolve) => {
    const finish = (line: string) => {
      process.stdin.off("data", onData);
      if (raw) process.stdin.setRawMode(false);
      process.stdin.pause();
      if (raw) process.stdout.write("\n");
      resolve(line.trim());
    };
    const take = () => {
      const i = stdinBuf.search(/\r|\n/);
      if (i < 0) return false;
      const line = stdinBuf.slice(0, i);
      // A \r\n ends one line, not two — but a \n after a \n is an empty answer.
      const crlf = stdinBuf[i] === "\r" && stdinBuf[i + 1] === "\n";
      stdinBuf = stdinBuf.slice(i + (crlf ? 2 : 1));
      finish(line);
      return true;
    };
    const onData = (d: Buffer) => {
      const sIn = d.toString();
      if (raw) {
        for (const ch of sIn) {
          if (ch === "\u0003") { process.stdout.write("\n"); process.exit(130); }
          if (ch === "\u007f" || ch === "\b") { stdinBuf = stdinBuf.slice(0, -1); continue; }
          stdinBuf += ch;
        }
      } else stdinBuf += sIn;
      take();
    };
    if (take()) return;
    process.stdin.on("data", onData);
  });
}

program
  .command("secret")
  .description("put a demo account into this workspace's .env without opening the file — typed here, hidden, kept on this machine only")
  .argument("<names...>", "variable names, e.g. APP_USER APP_PASSWORD APP_TOTP_SECRET")
  .action(async (names: string[]) => {
    const bad = names.filter((n) => !SECRET_NAME.test(n));
    if (bad.length) throw new Error(`names look like APP_PASSWORD — not: ${bad.join(", ")}`);
    say(`Stays on this computer: written to ${path.join(process.cwd(), ".env")} (readable by you only), never sent anywhere, never shown to an agent. Use a demo account.`);
    const values: Record<string, string> = {};
    for (const n of names) {
      const v = await promptLine(`${n}${/PASS|SECRET|TOKEN|KEY|PIN|OTP/.test(n) ? " (hidden)" : ""}: `, /PASS|SECRET|TOKEN|KEY|PIN|OTP/.test(n));
      if (v) values[n] = v;
    }
    const set = writeEnvFile(process.cwd(), values);
    if (!set.length) { say("nothing saved"); return; }
    say(`✓ ${set.join(", ")} saved to ${path.join(process.cwd(), ".env")} (mode 600). A manifest references them as \${NAME} with secret: true — the values never go on camera.`);
  });

program
  .command("login")
  .description("save a site's test login once — kept on this computer — so every test and demo of that site signs in by itself")
  .argument("<url>", "the app, e.g. https://app.example.com or localhost:3000")
  .option("--by-hand", "sign in yourself in a real window instead (codes, SSO, captcha) and keep that session")
  .option("--forget", "remove the saved login for this site")
  .option("--as <name>", "one of several test accounts on the same site, e.g. --as staff (journeys sign in with signIn(url, { as: \"staff\" }))")
  .option("--wait [seconds]", "for an agent: open the window's sign-in form if nothing is saved, and wait until the person has saved it there (default 600 s)")
  .option("--stdin", "for CI and tests only: read the username, password and key as lines from stdin. Never for an agent, and never with a password read from a file")
  .action(async (url: string, o: { byHand?: boolean; forget?: boolean; as?: string; wait?: string | boolean; stdin?: boolean }) => {
    const { forgetLogin, hasLogin, loginKey, loginNames, loginStoreWords, saveLogin, siteOf } = await import("./logins.js");
    const full = /^[a-z]+:\/\//i.test(url) ? url : (/^(localhost|127\.|\[::1\])/.test(url) ? "http://" : "https://") + url;
    const site = loginKey(siteOf(full), o.as);
    if (o.forget) { say(forgetLogin(site) ? `✓ forgot the login for ${site}` : `no login was saved for ${site}`); return; }
    // Not a terminal (an agent's shell, a pipe): nothing is read from stdin. A password an agent pipes in has
    // passed through the agent, which is what a saved login exists to prevent. The window's form takes it instead.
    if (!o.byHand && !o.stdin && (o.wait !== undefined || !process.stdin.isTTY)) {
      if (o.as && hasLogin(site)) { say(`✓ a login “${o.as}” is saved for ${siteOf(full)}. Journeys sign in with signIn(url, { as: "${o.as}" }).`); return; }
      if (!o.as && hasLogin(site)) { say(`✓ a login is saved for ${site}. Every demo of it signs in with ${loginNames(site).join(", ")} inside auth.setup (secret: true).`); return; }
      const { noLoginLine, openSignInForm } = await import("./window-link.js");
      const root = path.resolve((process.env.RETAKE_ROOT || process.cwd()).replace(/^~/, os.homedir()));
      // Show's page or Watch's, by what the workspace has (a workspace with tests and no demo: Watch's).
      const f = await openSignInForm(root, full);
      if (o.wait === undefined) {
        say(noLoginLine(site, f.link));
        say(`(This is not a terminal, so nothing is read here: ${f.opened ? "the form is open in the Retake window" : "start the window with `retake ui`"}. Give the person that link. \`retake login ${full}${o.as ? ` --as ${o.as}` : ""} --wait\` waits until it is saved. A person at a terminal can run \`retake login ${full}\` there instead.)`);
        process.exitCode = 2;
        return;
      }
      const secs = typeof o.wait === "string" && Number(o.wait) > 0 ? Number(o.wait) : 600;
      say(`Waiting for a login for ${site}: the person saves it in the Retake window (${f.link}).`);
      const until = Date.now() + secs * 1000;
      const { hasLoginNow } = await import("./logins.js");
      while (Date.now() < until) {
        // Read the store fresh each time: the window saves it from another process.
        if (hasLoginNow(site)) { say(`✓ a test account is saved for ${siteOf(full)}. Watch's signIn() and a demo's auth.setup (Retake fills in the names ${loginNames(site).join(" and ")}) sign in with it now: run the demo or test again.`); return; }
        await new Promise((ok) => setTimeout(ok, 2000));
      }
      say(`Nothing was saved for ${site} in ${secs} s. The form is still at ${f.link}.`);
      process.exitCode = 2;
      return;
    }
    if (o.byHand) {
      const { openHandSignIn, sessionPathFor } = await import("./signin.js");
      const statePath = sessionPathFor(process.cwd(), full);
      const w = await openHandSignIn(full, statePath);
      say(`A browser is open at ${full}. Sign in there — codes, SSO, captcha, whatever it asks.`);
      say("When you can see the signed-in app, come back here and press Enter. (Nothing is recorded.)");
      await promptLine("", false);
      const kept = await w.keep();
      say(`✓ session kept → ${path.relative(process.cwd(), kept)}. Demos of ${site} start signed in with auth.storageState: ${path.relative(process.cwd(), kept)}`);
      process.exit(0);
    }
    say(`Saving a login for ${site} in ${loginStoreWords()}. It is never sent anywhere and never shown to an agent. Use a test account.`);
    const user = await promptLine("Username or email: ", false);
    const password = await promptLine("Password (hidden): ", true);
    const totp = await promptLine("Authenticator key, if it asks for a code (Enter to skip, hidden): ", true);
    if (!user || !password) { say("nothing saved — it needs both a username and a password"); process.exitCode = 1; return; }
    saveLogin(site, { user, password, totp: totp || undefined });
    say(`✓ saved. Every demo of ${site} signs in with ${loginNames(site).join(", ")} inside auth.setup (secret: true).`);
  });

program
  .command("ports")
  .description("the local ports something is listening on: each one's program and folder, the one in this project marked")
  .action(async () => {
    const { describePorts } = await import("./appserver.js");
    say(describePorts(process.cwd()));
  });

program
  .command("logins")
  .description("the sites with a saved login (names only, never the values)")
  .action(async () => {
    const { listLogins, loginStoreName } = await import("./logins.js");
    const all = listLogins();
    if (!all.length) { say("no saved logins — `retake login <url>` saves one"); return; }
    for (const l of all) say(`${l.site}  ·  ${l.fields.join(", ")}  ·  saved ${l.saved.slice(0, 10)}`);
    say(`(kept in ${loginStoreName()} — \`retake login <url> --forget\` removes one)`);
  });

program
  .command("signin")
  .description("sign in by hand once — 2FA, SSO, captcha, anything — and keep the session for every later take")
  .argument("<manifest>", "the demo whose auth.storageState should be saved")
  .action(async (file: string) => {
    const { manifest, dir } = loadManifest(file);
    if (!manifest.auth?.storageState) throw new Error(`${file} has no auth.storageState — add:\n  auth:\n    storageState: .auth/${manifest.name}.json\n    maxAgeHours: 24`);
    const { resolve, expandEnv } = await import("./manifest.js");
    const q = resolve(manifest);
    const statePath = path.resolve(dir, expandEnv(manifest.auth.storageState));
    const browser = await launchChromium({ headless: false });
    const context = await browser.newContext({ viewport: q.viewport });
    const page = await context.newPage();
    await page.goto(manifest.url, { waitUntil: "domcontentloaded" }).catch(() => {});
    say(`A browser is open at ${manifest.url}.`);
    say(`Sign in there — codes, SSO, captcha, whatever it asks. When you can see the signed-in app, come back here and press Enter.`);
    say(`(Nothing is recorded. Only the session is kept, in ${path.relative(process.cwd(), statePath)}, good for ${manifest.auth.maxAgeHours}h.)`);
    await new Promise<void>((ok) => { process.stdin.resume(); process.stdin.once("data", () => ok()); });
    try {
      fs.mkdirSync(path.dirname(statePath), { recursive: true });
      await context.storageState({ path: statePath });
      fs.chmodSync(statePath, 0o600);
    } catch (e) {
      // Closing the window instead of pressing Enter is the usual way here:
      // say so plainly rather than showing a stack, and leave no orphan.
      const why = page.isClosed() ? "the browser window was closed before the session could be saved" : String((e as Error).message ?? e);
      throw new Error(`Could not save the session — ${why}.\nRun \`retake signin ${file}\` again, and this time leave the window open and press Enter here.`);
    } finally {
      await browser.close().catch(() => {});
    }
    say(`✓ session saved → ${path.relative(process.cwd(), statePath)}. Takes of ${manifest.name} now start signed in; run this again when it goes stale.`);
    process.exit(0);
  });

program
  .command("dry")
  .description("run the manifest with no camera and report what would fail")
  .argument("<manifest>")
  .option("--no-seed", "do not run seeds first (by default dry seeds, so it sees the state run will see)")
  .action(async (file: string, opts: { seed: boolean }) => {
    const { manifest, dir } = loadManifest(file);
    const { dryRun } = await import("./dryrun.js");
    const r = await dryRun(manifest, dir, say, { seed: opts.seed });
    if (!r.ok) process.exitCode = 3;
  });

program
  .command("check")
  .argument("<dir>", "an outputs/<name> dir")
  .description("verify the artifacts are post-worthy: resolution, fps, duration, files, pass/fail")
  .action((dir: string) => {
    const name = path.basename(path.resolve(dir));
    let manifest;
    try { manifest = loadManifest(guessManifest(name)).manifest; } catch { /* optional */ }
    const c = check(path.resolve(dir), manifest);
    say(c.lines.join("\n"));
    say(c.ok ? "check: pass" : "check: FAIL");
    if (!c.ok) process.exitCode = 3;
  });

program
  .command("ideas")
  .description("scan an app (and its source) and propose demos worth recording")
  .argument("<url>")
  .option("-P, --project <dir>", "also read the app's source")
  .option("-o, --out <file>", "where to write the markdown (default ideas/<host>.md)")
  .action(async (url: string, opts: { project?: string; out?: string }) => {
    const { loadDotenv, pickProvider, scout, suggestIdeas } = await import("./describe.js");
    loadDotenv(process.cwd());
    const provider = pickProvider();
    if (!provider) throw new Error("no model configured — set one in the UI's Settings, or RETAKE_MODEL in .env");
    say(`scouting ${url} …`);
    const sc = await scout(url);
    say(`drafting ideas with ${provider.name} (${provider.model}) …`);
    const { markdown, ideas } = await suggestIdeas({ url, scout: sc, provider, project: opts.project });
    const file = path.resolve(opts.out ?? path.join("ideas", `${new URL(url).host.replace(/[^a-z0-9]+/gi, "-")}.md`));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `# Demo ideas — ${url}\n\n_Suggested by ${provider.name} (${provider.model})${opts.project ? ` after reading ${opts.project}` : ""}._\n\n${markdown}\n`);
    for (const i of ideas) say(`· ${i.title}${i.length ? ` (${i.length})` : ""}`);
    say(`✓ ${path.relative(process.cwd(), file)}`);
  });

program
  .command("contact")
  .argument("<dir>", "an outputs/<name> dir")
  .option("--every <seconds>", "seconds between frames", "2")
  .option("-w, --width <px>", "width of each cell", "420")
  .description("one timestamped contact sheet of the finished video — the artifact for signing a cut off")
  .action(async (dir: string, opts: { every: string; width: string }) => {
    const { contactSheet } = await import("./render.js");
    const out = contactSheet(path.resolve(dir), Number(opts.every), Number(opts.width), say);
    say(`✓ ${path.relative(process.cwd(), out)}`);
  });

program
  .command("golden")
  .argument("<action>", "approve, add, list, verify, or score")
  .argument("[target]", "source MP4 for approve/add; candidate MP4 for score")
  .option("--root <dir>", "approved reference directory", "goldens")
  .option("--id <id>", "reference family id for approval")
  .option("--title <title>", "human-readable reference title")
  .option("--variant <name>", "voice or delivery variant label")
  .option("--approved-by <name>", "person approving this finished video")
  .option("--rubric <ratings>", "story=pass,framing=pass,timing=pass,text=pass,motion=pass")
  .option("--approval-receipt <file>", "interactive human approval receipt for add")
  .option("--against <id>", "reference family to score against")
  .description("human-approved visual references: approve interactively, store evidence, verify readiness, or score media facts")
  .action(async (action: string, target: string | undefined, opts: { root: string; id?: string; title?: string; variant?: string; approvedBy?: string; rubric?: string; approvalReceipt?: string; against?: string }) => {
    const root = path.resolve(opts.root);
    if (action === "approve") {
      if (!target || !opts.id || !opts.title || !opts.approvedBy || !opts.rubric) throw new Error("golden approve requires <mp4>, --id, --title, --approved-by, and --rubric");
      if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("golden approval requires an interactive human terminal");
      const source = path.resolve(target);
      const rubric = parseGoldenRubric(opts.rubric);
      assertGoldenApproval({ id: opts.id, title: opts.title, approvedBy: opts.approvedBy, rubric });
      const media = inspectMedia(source);
      say(`Review: ${path.basename(source)} · ${media.width}×${media.height} · ${media.duration.toFixed(2)}s`);
      const prompt = createInterface({ input: process.stdin, output: process.stdout });
      const answer = await prompt.question(`Type APPROVE ${opts.id} to issue a one-use receipt: `);
      prompt.close();
      if (answer.trim() !== `APPROVE ${opts.id}`) throw new Error("approval cancelled");
      const receipt: GoldenApprovalReceipt = {
        version: 1,
        kind: "retake-human-golden-approval",
        id: opts.id,
        title: opts.title.trim(),
        approvedBy: opts.approvedBy.trim(),
        approvedAt: new Date().toISOString(),
        sourceContainerSha256: media.containerSha256,
        rubric,
      };
      const approvals = path.join(root, ".approvals");
      fs.mkdirSync(approvals, { recursive: true });
      const file = path.join(approvals, `${receipt.id}-${receipt.sourceContainerSha256.slice(0, 12)}.json`);
      fs.writeFileSync(file, JSON.stringify(receipt, null, 2) + "\n", { flag: "wx", mode: 0o600 });
      say(`✓ approval receipt: ${path.relative(process.cwd(), file)}`);
      return;
    }
    if (action === "add") {
      if (!target || !opts.approvalReceipt) throw new Error("golden add requires <mp4> and --approval-receipt from an interactive golden approve");
      const source = path.resolve(target);
      const receiptFile = path.resolve(opts.approvalReceipt);
      const receipt = readGoldenApprovalReceipt(root, receiptFile, source);
      const existing = loadGoldenLedger(root).references.find((reference) => reference.id === receipt.id);
      let pending: string | undefined;
      let contact: string | undefined;
      try {
        if (!existing) {
          fs.mkdirSync(root, { recursive: true });
          pending = fs.mkdtempSync(path.join(root, ".pending-"));
          contact = path.join(pending, "contact.png");
          contactSheetFile(source, contact, 2, 420, say);
        }
        const reference = addGolden(root, source, { id: receipt.id, title: receipt.title, approvedBy: receipt.approvedBy, approvedAt: receipt.approvedAt, rubric: receipt.rubric, variant: opts.variant, contact });
        fs.rmSync(receiptFile, { force: true });
        say(`✓ ${reference.id}: ${reference.variants.length} variant${reference.variants.length === 1 ? "" : "s"} · approved by ${reference.approvedBy}`);
        say(`  ledger: ${path.relative(process.cwd(), path.join(root, "index.json"))}`);
      } finally {
        if (pending) fs.rmSync(pending, { recursive: true, force: true });
      }
      return;
    }
    if (action === "list" || action === "verify") {
      const ledger = loadGoldenLedger(root);
      const integrity = verifyGoldenIntegrity(root);
      for (const reference of ledger.references) say(`${reference.id.padEnd(32)} ${reference.variants.length} variant${reference.variants.length === 1 ? " " : "s"} · ${reference.title} · ${reference.approvedBy}`);
      if (!ledger.references.length) say("no approved references");
      for (const line of integrity.lines.filter((line) => line.startsWith("FAIL"))) say(line);
      const status = goldenSetStatus(root);
      say(`${status.complete && integrity.ok ? "pass" : "INCOMPLETE"}  ${status.message}`);
      if (!integrity.ok || (action === "verify" && !status.complete)) process.exitCode = 3;
      return;
    }
    if (action === "score") {
      if (!target || !opts.against) throw new Error("golden score requires <candidate.mp4> and --against <id>");
      const score = scoreGolden(root, path.resolve(target), opts.against);
      const scorecard = writeGoldenScorecard(root, score);
      for (const row of score.rows) say(`${row.status.padEnd(4)}  ${row.name}: ${row.actual}${row.status === "fail" ? ` (expected ${row.expected})` : ""}`);
      say(score.ok ? "scorecard: pass" : "scorecard: FAIL");
      say(`  ${path.relative(process.cwd(), scorecard)}`);
      if (!score.ok) process.exitCode = 3;
      return;
    }
    throw new Error(`unknown golden action ${action} — use approve, add, list, verify, or score`);
  });

program
  .command("gif")
  .argument("<dir>", "an outputs/<name> dir")
  .option("-w, --width <px>", "width", "900")
  .option("-f, --fps <n>", "frames per second", "18")
  .description("make a GIF from the finished demo.mp4 (gifski when installed)")
  .action(async (dir: string, opts: { width: string; fps: string }) => {
    const { makeGif } = await import("./render.js");
    const out = makeGif(path.resolve(dir), Number(opts.width), Number(opts.fps), say);
    say(`✓ ${path.relative(process.cwd(), out)} (${(fs.statSync(out).size / 1e6).toFixed(1)} MB)`);
  });

program
  .command("presets")
  .description("list quality presets")
  .action(async () => {
    const { PRESETS } = await import("./presets.js");
    const { bandHeightFor } = await import("./captions.js");
    say(`${"preset".padEnd(16)} ${"video".padEnd(12)} ${"page".padEnd(11)} fps  layout`);
    for (const p of Object.values(PRESETS)) {
      const band = p.layout === "band" || p.layout === "card" ? p.bandHeight : 0;
      const page = `${p.width}×${p.height - band}`;
      say(`${p.name.padEnd(16)} ${String(p.width + "×" + p.height).padEnd(12)} ${page.padEnd(11)} ${String(p.fps).padEnd(4)} ${p.layout.padEnd(5)} — ${p.description}`);
    }
    say(`\nOne preset, one size: the caption band sits inside the canvas, so every take at a preset comes out identical and no player letterboxes it. A manifest's \`viewport\` overrides the page (validate warns). \`captions: false\` → the page fills the frame.`);
  });

program
  .command("validate")
  .description("check a manifest against the schema, and say what looks wrong (instant)")
  .argument("<manifest>")
  .action(async (file: string) => {
    const { manifest } = loadManifest(file);
    const { resolve } = await import("./manifest.js");
    const q = resolve(manifest);
    // The video is the page area plus the caption band, so say the real number
    // here rather than letting it surprise someone after a two-minute take.
    // The finished video is always the preset's frame (render fits the page
    // into it), so that is the number to say; the page is said beside it.
    const { bandHeightFor } = await import("./captions.js");
    const band = q.layout === "band" ? bandHeightFor(q, manifest.steps.flatMap((s) => (s.action === "scene" && s.caption ? [s.caption] : []))) : 0;
    const area = { w: q.width, h: q.height - band };
    const page = `page ${q.viewport.width}×${q.viewport.height}`;
    const fitted = q.viewport.width !== area.w || q.viewport.height !== area.h ? `, fitted into ${area.w}×${area.h}` : "";
    const detail = q.layout !== "band" ? "" : band ? ` (${page}${fitted} + a ${band}px caption band)` : fitted ? ` (${page}${fitted}, captions off)` : " (captions off — the page fills the frame)";
    say(`ok: ${manifest.name} · ${manifest.steps.length} steps · ${manifest.steps.filter((s) => s.action === "scene").length} scenes`);
    say(`   ${q.name} · video ${q.width}×${q.height}${detail} @ ${q.fps}fps${q.gif ? ` · gif ${q.gif.width}px` : ""}`);
    for (const w of warnings(manifest)) say(`⚠ ${w}`);
  });

program
  .command("new")
  .description("write demos/<name>.yaml: a demo to start from, every part explained (scenes, waits, the sign-in), silent")
  .argument("<name>", "the demo's name, e.g. first-invoice")
  .argument("<url>", "the app's address")
  .action(async (name: string, url: string) => {
    const { writeDemoSkeleton } = await import("./demo-skeleton.js");
    const { withScheme } = await import("./watch/spaces.js");
    const file = writeDemoSkeleton(process.cwd(), name, withScheme(url));
    const rel = path.relative(process.cwd(), file);
    say(`✓ ${rel}: fill in the steps (\`retake demo scout <url>\` lists the page's selectors), then \`retake demo dry ${rel}\` until every step passes.`);
  });

program
  .command("describe")
  .description("scout a URL and let a model draft the manifest")
  .argument("<name>", "kebab-case demo name")
  .argument("<url>")
  .argument("<what>", "one sentence: what to record")
  .option("-P, --project <dir>", "also read the app's source: routes, sign-in, real selectors, flaky bits")
  .action(async (name: string, url: string, what: string, opts: { project?: string }) => {
    const { draftManifest, loadDotenv, pickProvider, scout } = await import("./describe.js");
    loadDotenv(process.cwd());
    const provider = pickProvider();
    if (!provider) throw new Error("no model configured — set GROQ_API_KEY, MISTRAL_API_KEY, or RETAKE_LOCAL_URL");
    say(`scouting ${url} …`);
    const sc = await scout(url);
    if (opts.project) {
      const { digest } = await import("./digest.js");
      const dg = digest(opts.project);
      say(`read ${dg.files} files in ${dg.name}: ${dg.routes.length} routes, ${dg.selectors.length} selectors, ${dg.flaky.length} risks`);
    }
    say(`found ${sc.elements.length} interactive elements · drafting with ${provider.name} (${provider.model}) …`);
    const d = await draftManifest({ name, url, describe: what, scout: sc, provider, project: opts.project, demosDir: path.join(process.cwd(), "demos") });
    const file = path.resolve("demos", `${name}.yaml`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, d.yaml);
    say(`✓ ${path.relative(process.cwd(), file)}${d.retried ? " (after one retry)" : ""} — read it, then: retake demo run ${path.relative(process.cwd(), file)}`);
  });

program
  .command("ui")
  .description("the Retake window: started once per workspace, kept running on its own, reused when it is already open")
  .option("-p, --port <port>", "port (default 4310, or RETAKE_PORT when set, or the next free one)")
  .option("--detach", "start it on its own and return: it keeps running after this shell ends (the default when this is not a terminal, as under an agent)")
  .option("--foreground", "run it here, attached, until Ctrl-C")
  .option("--stop", "close this workspace's window")
  .action(async (opts: { port?: string; detach?: boolean; foreground?: boolean; stop?: boolean }) => {
    const { ensureWindow, portFree, startPort, stopWindow, windowAnswers } = await import("./window-link.js");
    const { readWindow } = await import("./ui/guard.js");
    const root = path.resolve((process.env.RETAKE_ROOT || process.cwd()).replace(/^~/, os.homedir()));
    if (opts.stop) { say(stopWindow(root) ? "✓ the Retake window for this workspace is closed" : "no Retake window is running for this workspace"); return; }
    // This workspace's window is already open: reuse it rather than start a second one on another port.
    const running = readWindow(root);
    if (running && (await windowAnswers(running))) {
      if (opts.foreground) throw new Error(`the Retake window for this workspace is already running at ${running} (\`retake ui --stop\` closes it)`);
      say(`retake ui → ${running} (already running for this workspace)`);
      return;
    }
    const asked = opts.port !== undefined ? Number(opts.port) : undefined;
    if (asked !== undefined && (!Number.isInteger(asked) || asked < 1 || asked > 65535)) throw new Error("--port is a port number");
    // An agent's shell is not a terminal: a window started as its child ends with the agent's session, and
    // every link it gave stops working. So there it starts on its own, unless told to stay.
    const detach = !opts.foreground && (opts.detach || (!process.stdout.isTTY && !process.env.NODE_TEST_CONTEXT));
    if (detach) {
      const w = await ensureWindow(root, { port: asked ?? startPort(), strictPort: asked !== undefined });
      if (!w) throw new Error("the window is not started from a test run");
      say(`retake ui → ${w.url}`);
      say(`  Watch ${w.url}/watch · Show ${w.url}/demos. It keeps running on its own; \`retake ui --stop\` closes it.`);
      return;
    }
    const from = startPort();
    let port = asked ?? from;
    if (asked === undefined) { while (port < from + 10 && !(await portFree(port))) port++; }
    const { serve } = await import("./ui/server.js");
    serve(port);
  });

program.command("list").description("the demos in ./demos, with their titles").action(() => {
  const dir = path.resolve("demos");
  for (const f of fs.readdirSync(dir).filter((f) => /\.(ya?ml|json)$/.test(f))) {
    try {
      const { manifest } = loadManifest(path.join(dir, f));
      say(`${f.padEnd(28)} ${manifest.title ?? ""}`);
    } catch (e) {
      say(`${f.padEnd(28)} ✗ ${(e as Error).message.split("\n")[0]}`);
    }
  }
});

function guessManifest(name: string): string {
  for (const ext of ["yaml", "yml", "json"]) {
    const p = path.resolve("demos", `${name}.${ext}`);
    if (fs.existsSync(p)) return p;
  }
  throw new Error(`no demos/${name}.yaml found — pass the manifest path`);
}

/** Drop playwright's raw .webm and testreel debug files. The raw take mp4
    (take.video) stays — `retake demo render` re-renders from it. */
function cleanRaw(outDir: string, take: Take, finalMp4?: string) {
  for (const f of fs.readdirSync(outDir)) {
    const p = path.join(outDir, f);
    if (p === finalMp4 || (take.video && path.resolve(take.video) === p)) continue;
    if (/cursor.*\.json$/.test(f) || /^debug-filter\.txt$/.test(f) || /-final\.png$/.test(f)) fs.rmSync(p, { force: true });
  }
}

/* ───────────────────────── routines ─────────────────────────────────────────
   The settings nobody should be asked about twice. `style.md` is taste a model
   reads; a routine is data the machine stamps. Everything here exists so that
   "record these five" comes back five times the same. */

const DEMOS_DIR = () => path.resolve("demos");

/** Serve the share pages so they outlive this command: in a terminal, here until Ctrl-C; under an agent (no
    terminal), on their own, so the link the agent gives still opens after its session ends. True when they are
    being served on their own. */
async function serveSharesHere(outRoot: string, port: number): Promise<boolean> {
  fs.mkdirSync(shareRoot(outRoot), { recursive: true });
  if (process.stdout.isTTY || process.env.NODE_TEST_CONTEXT || process.env.RETAKE_SHARE_FOREGROUND) { await serveShares(shareRoot(outRoot), port); return false; }
  const { spawn } = await import("node:child_process");
  const logFile = path.join(process.cwd(), ".retake", "shares.log");
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const fd = fs.openSync(logFile, "a");
  const cli = entry("cli");
  const child = spawn(cli.command, [...cli.args, "demo", "share", "--serve", "--port", String(port), "-o", outRoot], { cwd: process.cwd(), env: { ...process.env, RETAKE_SHARE_FOREGROUND: "1" }, stdio: ["ignore", fd, fd], detached: true });
  child.unref(); fs.closeSync(fd);
  for (let i = 0; i < 50 && !(await shareServerUp(port, shareRoot(outRoot))); i++) await new Promise((ok) => setTimeout(ok, 200));
  if (!(await shareServerUp(port, shareRoot(outRoot)))) throw new Error(`the share pages did not start on port ${port} (see ${logFile})`);
  return true;
}

/* ───────────────────────── the recording environment ────────────────────────
   Six takes in one session were lost to the environment, not the recorder.
   Declaring it is cheap; discovering it from a frame is not. */

/** The environment to use: the one named, else the routine in use's own,
    else the workspace's demos/environment.yaml. */
function envFile(named?: string): string {
  if (named) return path.resolve(named);
  const file = readRoutines(DEMOS_DIR());
  const found = environmentFor(DEMOS_DIR(), file ? file.routines[file.use] : undefined);
  if (!found) throw new Error("no environment declared — `retake demo routine setup <app-url>` drafts one, or write demos/environment.yaml");
  return found;
}

const env = program
  .command("env")
  .description("the app under test: bring it up isolated, reset it, and PROVE it before recording");

env
  .command("up", { isDefault: true })
  .option("-f, --file <path>", "environment file (default: the routine's, else demos/environment.yaml)")
  .option("--no-verify", "skip the proof (you will find out from a frame instead)")
  .description("start it clean and check it is what it claims")
  .action(async (opts: { file?: string; verify: boolean }) => {
    const spec = loadEnvSpec(envFile(opts.file));
    say(`environment ${spec.name}`);
    const up = await bringUp(spec, say);
    say(`  up at ${up.url}${up.restarted ? " (restarted)" : ""}`);
    if (!opts.verify) { say("  not verified — you asked."); return; }
    const v = await verifyEnv(spec, say);
    if (!v.ok) { say(`\n✗ the environment is not what it claims. Recording now would cost a take to learn this.`); process.exitCode = 2; return; }
    say(`\n✓ ready — ${spec.name} is isolated, reset, and proven.`);
  });

env
  .command("check")
  .option("-f, --file <path>", "environment file (default: the routine's, else demos/environment.yaml)")
  .description("prove the running app without restarting it")
  .action(async (opts: { file?: string }) => {
    const spec = loadEnvSpec(envFile(opts.file));
    say(`environment ${spec.name}`);
    const v = await verifyEnv(spec, say);
    if (!v.ok) process.exitCode = 2;
    else say(`\n✓ proven.`);
  });

env
  .command("down")
  .option("-f, --file <path>", "environment file (default: the routine's, else demos/environment.yaml)")
  .description("stop it")
  .action((opts: { file?: string }) => {
    const spec = loadEnvSpec(envFile(opts.file));
    stopEnvironment(spec, say);
    say("stopped.");
  });




/* A routine is the standing answer; these are the one-off exceptions to it —
   "this batch in Andrew, everything else as usual". They never touch
   demos/routine.json, so the standard cannot drift by being borrowed. */
function overrideRoutine(r: Routine, o: { voice?: string; style?: string; rate?: string; captions?: string }): { routine: Routine; said: string[] } {
  const patch: Record<string, unknown> = {};
  const said: string[] = [];
  if (o.style) {
    if (!(o.style in STYLES)) throw new Error(`--style is one of ${Object.keys(STYLES).join(", ")}`);
    patch.style = o.style; said.push(`style ${o.style}`);
  }
  if (o.voice) { patch.voice = o.voice; said.push(`voice ${o.voice === "silent" ? "silent" : voiceId(o.voice)}`); }
  if (o.rate !== undefined) {
    if (!/^-?\d+$/.test(o.rate)) throw new Error("--rate is a whole percent, -50 to 50");
    patch.rate = Number(o.rate); said.push(`rate ${Number(o.rate) >= 0 ? "+" : ""}${Number(o.rate)}%`);
  }
  if (o.captions) {
    if (!/^(on|off|true|false)$/i.test(o.captions)) throw new Error("--captions is on or off");
    patch.captions = /^(on|true)$/i.test(o.captions); said.push(`captions ${patch.captions ? "on" : "off"}`);
  }
  if (!said.length) return { routine: r, said };
  const parsed = RoutineSchema.safeParse({ ...r, ...patch });
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  return { routine: parsed.data, said };
}

const routine = program
  .command("routine")
  .description("the house standard — format, captions, voice, music — applied to every demo this workspace records");

routine
  .command("show", { isDefault: true })
  .argument("[name]", "which routine (default: the one in use)")
  .description("what every recording will look and sound like")
  .action(async (name?: string) => {
    const file = readRoutines(DEMOS_DIR());
    if (!file) { say("no routine yet.\n\n  retake demo routine init    write the house standard\n"); return; }
    const which = name ?? file.use;
    const r = file.routines[which];
    if (!r) throw new Error(`no routine called "${which}" — have: ${Object.keys(file.routines).join(", ")}`);
    say(describeRoutine(which, r));
    // The north star as a story, the same one the `routine` tool hands an agent.
    const { northStarBrief } = await import("./north-star.js");
    say(`\n${await northStarBrief(r, process.cwd()).catch((e: Error) => `north star: could not be read — ${e.message}`)}`);
    const others = Object.keys(file.routines).filter((n) => n !== which);
    if (others.length) say(`\n  also here: ${others.join(", ")} — \`retake demo routine use <name>\` to switch.`);
  });

routine
  .command("setup")
  .argument("<app-url>", "where the product runs — your local dev URL, or a live site")
  .option("--like <video|name>", "one video you love, or one of your approved demos by name: its rhythm, story and shape — never its colours")
  .option("--manifest <yaml>", "the demo file behind the --like video (default: found beside it)")
  .option("--colours", "also take the north star's colours — only when it is this product's own video", false)
  .option("--as <name>", "the routine's name (default: the project's)")
  .option("--dir <project>", "the project folder, when the app is not running yet")
  .description("a new product in one step: an isolated app, a north star, branded cards, a brief")
  .action(async (url: string, opts: { like?: string; manifest?: string; colours: boolean; as?: string; dir?: string }) => {
    const { setupProduct } = await import("./setup.js");
    say(`setting up ${url}${opts.like ? ` like ${path.basename(opts.like)}` : ""}\n`);
    const { name, routine: r, wrote, next } = await setupProduct({ url, like: opts.like, manifest: opts.manifest, colours: opts.colours, name: opts.as, dir: opts.dir, demosDir: DEMOS_DIR(), log: say });
    say(`\n${describeRoutine(name, r)}`);
    say(`\nwrote ${wrote.join(", ")}`);
    if (next.length) {
      say(`\nstill yours to decide:`);
      for (const n of next) say(`  · ${n}`);
    }
    say(`\nnext: write the first demo — an agent calls the \`routine\` tool and reads the brief first.`);
  });

routine
  .command("init")
  .description("write demos/routine.json with the house standard: showcase, captions on, silent")
  .action(() => {
    const f = routineFile(DEMOS_DIR());
    if (fs.existsSync(f)) throw new Error(`${path.relative(process.cwd(), f)} already exists — \`retake demo routine set\` changes it`);
    const data = starter();
    writeRoutines(DEMOS_DIR(), data);
    say(`✓ ${path.relative(process.cwd(), f)}\n`);
    say(describeRoutine("default", data.routines.default));
    say(`\n  Silent on purpose: the first video should exist before anyone is asked`);
    say(`  about narration. \`retake demo routine voices\` when you want one.`);
  });

routine
  .command("learn")
  .argument("[manifests...]", "default: every manifest in demos/")
  .option("--as <name>", "write it to this routine (default: the one in use)")
  .option("--write", "save it; without this it only shows you what it found", false)
  .description("read the standard off demos you have already recorded, instead of taking Retake's defaults")
  .action((files: string[], opts: { as?: string; write: boolean }) => {
    const targets = files.length
      ? files.map((f) => path.resolve(f))
      : fs.readdirSync(DEMOS_DIR()).filter(isDemoFile).map((f) => path.join(DEMOS_DIR(), f));
    const { routine: learned, from, notes } = learnFrom(targets);
    say(`read ${from.length} manifest${from.length === 1 ? "" : "s"}: ${from.slice(0, 6).join(", ")}${from.length > 6 ? `, +${from.length - 6} more` : ""}\n`);
    const file = readRoutines(DEMOS_DIR());
    const name = opts.as ?? file?.use ?? "default";
    say(describeRoutine(name, learned));
    if (notes.length) {
      say(`\n  Not everything agreed:`);
      for (const n of notes) say(`  · ${n}`);
    }
    if (!opts.write) { say(`\n  Nothing saved. \`retake demo routine learn --write\` to make this the standard.`); return; }
    const data = file ?? starter();
    data.routines[name] = learned;
    data.use = name;
    writeRoutines(DEMOS_DIR(), data);
    say(`\n✓ routine ${name} — read from your own work, not from Retake's defaults.`);
  });

routine
  .command("new")
  .argument("<name>", "kebab-case name, e.g. techtutor-vn")
  .description("a second standard — a different product, or a different language")
  .action((name: string) => {
    if (!/^[a-z0-9-]+$/.test(name)) throw new Error("name must be kebab-case");
    const file = readRoutines(DEMOS_DIR()) ?? starter();
    if (file.routines[name]) throw new Error(`"${name}" already exists`);
    file.routines[name] = RoutineSchema.parse({});
    writeRoutines(DEMOS_DIR(), file);
    say(`✓ routine ${name} — \`retake demo routine set <key> <value> --as ${name}\` to shape it`);
  });

routine
  .command("use")
  .argument("<name>")
  .description("make this the standard new recordings get")
  .action((name: string) => {
    const file = readRoutines(DEMOS_DIR());
    if (!file) throw new Error("no routine yet — `retake demo routine init`");
    if (!file.routines[name]) throw new Error(`no routine called "${name}" — have: ${Object.keys(file.routines).join(", ")}`);
    file.use = name;
    writeRoutines(DEMOS_DIR(), file);
    say(`✓ using ${name}`);
  });

routine
  .command("set")
  .argument("<key>", "style | voice | rate | music | captions | mode | theme | typing | compressIdle | intro | outro | logo | brand | scale | deliver | note (intro/outro: \"Title | subtitle\")")
  .argument("<value>")
  .option("--as <name>", "which routine to change (default: the one in use)")
  .description("change the standard once, for every recording that follows")
  .action((key: string, value: string, opts: { as?: string }) => {
    const file = readRoutines(DEMOS_DIR());
    if (!file) throw new Error("no routine yet — `retake demo routine init`");
    const which = opts.as ?? file.use;
    const current = file.routines[which];
    if (!current) throw new Error(`no routine called "${which}" — have: ${Object.keys(file.routines).join(", ")}`);

    const next: Record<string, unknown> = { ...current };
    switch (key.toLowerCase()) {
      case "style":
        if (!(value in STYLES)) throw new Error(`style is one of ${Object.keys(STYLES).join(", ")}`);
        next.style = value; break;
      case "voice":
        // A pace belongs to a voice. -34% suited Ryan and dragged on Andrew,
        // who starts slower — carrying the number across is how a routine
        // ended up sounding sluggish after a voice change.
        if (value !== current.voice && current.rate !== 0) {
          say(`ℹ pace reset from ${current.rate > 0 ? "+" : ""}${current.rate}% to natural — a pace set for ${current.voice} does not carry to ${value}. \`retake demo routine voices --rate <n>\` to hear and choose.`);
          next.rate = 0;
        }
        next.voice = value; break;
      case "rate":
        if (!/^-?\d+$/.test(value)) throw new Error("rate is a whole percent, -50 to 50 (0 is the voice's own pace)");
        next.rate = Number(value); break;
      case "music":
        next.music = /^(none|off|false)$/i.test(value) ? false : value; break;
      case "captions":
        if (!/^(on|off|true|false)$/i.test(value)) throw new Error("captions is on or off");
        next.captions = /^(on|true)$/i.test(value); break;
      case "mode":
        if (!/^(demo|launch)$/.test(value)) throw new Error("mode is demo or launch");
        next.mode = value; break;
      case "typing":
        if (!/^(natural|brisk)$/.test(value)) throw new Error("typing is natural or brisk");
        next.typing = value; break;
      case "compressidle":
        next.compressIdle = /^(on|true)$/i.test(value); break;
      case "theme": {
        const m = /^(#[0-9a-f]{3,8})\s*(?:,|\s)\s*(#[0-9a-f]{3,8})$/i.exec(value.trim());
        if (!m) throw new Error("theme is two hex colours: background,ink — e.g. \"#2f5d3f,#f7f4ea\"");
        next.theme = { background: m[1], ink: m[2] }; break;
      }
      case "note":
        next.note = value; break;
      case "outro":
      case "intro": {
        const k = key.toLowerCase() as "outro" | "intro";
        if (/^(none|off)$/i.test(value)) { delete next[k]; break; }
        const [title, subtitle] = value.split(/\s*\|\s*/);
        next[k] = { title, ...(subtitle ? { subtitle } : {}) };
        if (k === "outro") next.cards = true;
        break;
      }
      case "scale":
        if (/^(style|default|none)$/i.test(value)) { delete next.scale; break; }
        if (!/^\d+(\.\d+)?$/.test(value)) throw new Error("scale is how large the page is drawn, 1 to 3 — e.g. 1.5 (a 1280×720 page in a 1080p video)");
        next.scale = Number(value); break;
      case "brand": {
        // The product's colours in one place: ground (the card), matte (the
        // frame, and the card's words), orb (the corner circles).
        const pairs: Record<string, string> = Object.fromEntries(value.split(/[\s,]+/).filter(Boolean).map((kv) => kv.split("=") as [string, string]));
        const bad = Object.entries(pairs).find(([k, v]) => !/^(ground|matte|orb)$/.test(k) || !/^#[0-9a-f]{6}$/i.test(v ?? ""));
        if (bad || !Object.keys(pairs).length) throw new Error('brand is ground=#rrggbb matte=#rrggbb orb=#rrggbb — any of them, e.g. "ground=#f2efe6 matte=#191d19"');
        const ground = pairs.ground ?? current.card?.background ?? current.theme?.ink;
        const matte = pairs.matte ?? current.theme?.background ?? current.card?.ink;
        if (!ground || !matte) throw new Error("give both ground and matte the first time");
        next.theme = { background: matte, ink: ground };
        next.card = { ...(current.card ?? { weight: 560, ornament: "none" }), background: ground, ink: matte, ...(pairs.orb ? { orb: pairs.orb } : {}) };
        break;
      }
      case "deliver":
        if (/^(none|off)$/i.test(value)) { delete next.deliver; break; }
        next.deliver = value.replace(/^~(?=\/|$)/, process.env.HOME ?? "~"); break;
      case "logo": {
        if (!fs.existsSync(path.resolve(value))) throw new Error(`no such file: ${value}`);
        if (!/\.(svg|png|jpe?g)$/i.test(value)) throw new Error("the card draws an SVG, PNG or JPEG mark");
        if (!current.card) throw new Error("this routine has no card style yet — `retake demo routine setup` reads one off a north star");
        next.card = { ...current.card, logo: value }; break;
      }
      default:
        throw new Error(`no such setting "${key}" — style, voice, rate, music, captions, mode, theme, typing, compressIdle, intro, outro, logo, brand, scale, deliver, note`);
    }

    const parsed = RoutineSchema.safeParse(next);
    if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
    if (key === "voice" && value !== "silent" && !VOICES[value] && !/^[a-z]{2}-[A-Z]{2}-/.test(value) && !/^(kokoro|qwen):[a-z_]+$/.test(value)) {
      say(`ℹ "${value}" is not one of ${Object.keys(VOICES).join(", ")} and does not look like an edge-tts id (en-US-AriaNeural) or a local one (kokoro:af_heart). \`retake demo routine voices\` lists what is here.`);
    }
    if (typeof parsed.data.music === "string" && !fs.existsSync(path.resolve(parsed.data.music))) {
      say(`ℹ ${parsed.data.music} is not there yet — the render will fail until it is. It ships inside your video, so it must be a track you may use.`);
    }
    file.routines[which] = parsed.data;
    writeRoutines(DEMOS_DIR(), file);
    say(describeRoutine(which, parsed.data));
  });

routine
  .command("voices")
  .description("hear the named voices once, then never discuss speed again")
  .option("--line <text>", "what they should say", "This is the voice your demos will use, at the pace they will use it.")
  .option("--rate <percent>", "try a speed", "0")
  .action(async (opts: { line: string; rate: string }) => {
    const { synthesize, LOCAL_VOICE, localModelReady } = await import("./voice.js");
    const dir = path.resolve("outputs", ".voices");
    fs.mkdirSync(dir, { recursive: true });
    const rate = Number(opts.rate);
    if (!Number.isInteger(rate) || rate < -50 || rate > 50) throw new Error("--rate is a whole percent, -50 to 50");
    for (const [name, v] of Object.entries(VOICES)) {
      const out = path.join(dir, `${name}.mp3`);
      process.stdout.write(`  ${name.padEnd(14)} ${v.id} … `);
      // A sample is not worth a download: local voices are heard once chosen.
      if (LOCAL_VOICE.test(v.id) && !localModelReady(v.id)) { process.stdout.write(`local, not downloaded yet — ${v.note}\n`); continue; }
      try { synthesize(opts.line, v.id, out, rate); process.stdout.write(`${path.relative(process.cwd(), out)}\n`); }
      catch (e) { process.stdout.write(`✗ ${(e as Error).message}\n`); break; }
    }
    say(`\n  Listen, then lock it in:  retake demo routine set voice <name>`);
    say(`  Too fast or too slow is a rate, set once:  retake demo routine set rate -8`);
  });

routine
  .command("apply")
  .argument("[manifests...]", "default: every manifest in demos/")
  .option("--as <name>", "which routine to apply (default: the one in use)")
  .option("--voice <name>", "just this once: a different voice (a name, an edge-tts id, or silent)")
  .option("--style <name>", "just this once: showcase | fullscreen | mobile")
  .option("--rate <percent>", "just this once: a different pace")
  .option("--captions <on|off>", "just this once")
  .description("stamp the standard onto manifests that already exist")
  .action((files: string[], opts: { as?: string; voice?: string; style?: string; rate?: string; captions?: string }) => {
    const { name, routine: base } = pickRoutine(DEMOS_DIR(), opts.as);
    const { routine: r, said } = overrideRoutine(base, opts);
    if (said.length) say(`routine ${name}, just this once: ${said.join(" · ")}`);
    const targets = files.length
      ? files.map((f) => path.resolve(f))
      : fs.readdirSync(DEMOS_DIR()).filter(isDemoFile).map((f) => path.join(DEMOS_DIR(), f));
    if (!targets.length) throw new Error("no manifests in demos/");
    let touched = 0;
    for (const t of targets) {
      const { changed, skipped } = applyToManifest(t, r);
      if (changed.length) { touched++; say(`${path.relative(process.cwd(), t)}\n  ${changed.join("\n  ")}`); }
      for (const s of skipped) say(`${path.relative(process.cwd(), t)}\n  ℹ ${s}`);
    }
    say(`\n${touched}/${targets.length} changed to match routine ${name}. Re-render to see it: nothing here needs the browser again except a format change.`);
  });

routine
  .command("reference")
  .argument("[video]", "the north-star video — omit to see the current one")
  .option("--as <name>", "which routine (default: the one in use)")
  .option("--manifest <yaml>", "the demo file behind the video — its scenes, lines and holds (default: found beside it, or the same name in demos/)")
  .option("--like <name>", "one of your approved demos by name (`retake demo like`), instead of a video path")
  .option("--colours", "also take its colours — only when it is this product's own video", false)
  .description("set the one approved video every cut is held to, and the story behind it")
  .action(async (video: string | undefined, opts: { as?: string; manifest?: string; like?: string; colours: boolean }) => {
    const file = readRoutines(DEMOS_DIR());
    if (!file) throw new Error("no routine yet — `retake demo routine init`");
    const name = opts.as ?? file.use;
    const r = file.routines[name];
    if (!r) throw new Error(`no routine called "${name}"`);
    const ns = await import("./north-star.js");
    let liked: Awaited<ReturnType<typeof ns.findLiked>> = null;
    if (opts.like) {
      liked = ns.findLiked(opts.like);
      if (!liked) throw new Error(`no approved demo called “${opts.like}”.\n\n${ns.describeLibrary()}`);
      if (liked.builtin) throw new Error(`“${liked.name}” is Retake's own default — a routine with no reference already uses it; nothing to set`);
      video = liked.video;
    }
    const setting = !!video;
    const target = video ? path.resolve(video.replace(/^~/, process.env.HOME ?? "~")) : r.reference ? path.resolve(r.reference.replace(/^~/, process.env.HOME ?? "~")) : undefined;
    if (!target) {
      say(`routine ${name} has no reference of its own, so agents are shown Retake's ${ns.defaultNorthStar(r.voice)} default — its story and pacing, never its colours.`);
      say(`\`retake demo routine reference <video>\` (or \`--like "<name>"\`) — the one cut you would be happy to get every time.`);
      return;
    }
    if (!fs.existsSync(target)) {
      if (setting) throw new Error(`no such video: ${target}`);
      say(`✗ routine ${name}: the reference isn't at ${target}, so nothing was compared — and nothing will be until it is set again.`);
      say(`  \`retake demo routine reference <video>\` sets it; \`retake demo like\` lists your approved demos.`);
      process.exitCode = 2;
      return;
    }
    const { ffmpegBin } = await import("./media-bin.js");
    const [facts] = await measureOutputs([{ name: path.basename(target), file: target }], ffmpegBin());
    say(`reference  ${target}`);
    say(`           ${facts.width}×${facts.height} · ${facts.fps}fps · ${facts.seconds.toFixed(1)}s · ${facts.hasAudio ? `narrated${facts.lufs !== null ? ` at ${facts.lufs.toFixed(1)} LUFS` : ""}` : "silent"}`);
    // The story behind it: the demo file, given, from the library, or found.
    let manifest: string | undefined = r.referenceManifest;
    if (setting) {
      manifest = opts.manifest ? path.resolve(opts.manifest.replace(/^~/, process.env.HOME ?? "~")) : liked?.manifest ?? ns.manifestForVideo(target, DEMOS_DIR());
      if (manifest && !fs.existsSync(manifest)) throw new Error(`no such demo file: ${manifest}`);
    }
    if (manifest && fs.existsSync(manifest)) {
      const story = ns.readStory(manifest);
      say(`its demo   ${manifest} — ${story.telling}, ${story.scenes.length} scene${story.scenes.length === 1 ? "" : "s"}${story.title ? `, “${story.title}”` : ""}`);
    } else if (manifest) {
      say(`✗ its demo file isn't at ${manifest}, so its story can't be read`);
    } else {
      say(`✗ no demo file found behind this video, so agents get its format but not its story — pass --manifest <yaml>`);
    }
    let next: Routine = setting
      ? { ...r, reference: target, ...(manifest ? { referenceManifest: manifest } : {}), ...(liked ? { referenceName: liked.name } : {}), ...(opts.colours ? { referenceColours: true } : {}) }
      : r;
    if (setting && !manifest) delete next.referenceManifest;
    if (setting && !liked) delete next.referenceName;
    if (setting && !opts.colours) delete next.referenceColours;
    // A north star lends its rhythm and story: the style (inset, full bleed,
    // vertical) and whether it opens on a card. Its colours are another
    // product's unless --colours says they are this one's.
    if (setting && !r.card && !r.theme) {
      const { grabFrame, readLook } = await import("./setup.js");
      const ff = ffmpegBin();
      const look = readLook({
        intro: grabFrame(ff, target, Math.min(0.8, facts.seconds / 4)),
        body: grabFrame(ff, target, facts.seconds / 2),
        outro: grabFrame(ff, target, Math.max(0, facts.seconds - 0.8)),
      }, facts);
      next = { ...next, style: look.style, cards: look.cards, mode: look.cards ? "launch" : r.mode };
      if (opts.colours) {
        next = { ...next, ...(look.theme ? { theme: look.theme } : {}), ...(look.card ? { card: { ...look.card, weight: 560, ornament: "none" as const } } : {}) };
        say(`taken from it: ${look.style}${look.cards ? `, cards on ${look.card!.background} in ${look.card!.ink}` : ", no cards"}${look.theme ? `, inset on ${look.theme.background}` : ""} — its colours too, as asked`);
      } else {
        say(`taken from it: ${look.style}${look.cards ? ", opening and closing cards" : ", no cards"} — its shape, not its colours. The cards and frame stay Retake's neutral ones until \`retake demo routine set brand ground=#… matte=#…\` gives this product its own (or --colours, when it is this product's own video).`);
      }
      for (const n of look.notes) say(`  · ${n}`);
    }
    const gaps = preflightAgainst(facts, next);
    if (gaps.length) {
      say(`\n✗ before you record — routine ${name} cannot reproduce this yet:`);
      for (const g of gaps) say(`  · ${g}`);
    } else {
      say(`\n✓ nothing in the routine contradicts the reference. \`retake demo routine check\` scores each cut against it.`);
    }
    if (setting) {
      file.routines[name] = next;
      writeRoutines(DEMOS_DIR(), file);
      say(`\nsaved as routine ${name}'s reference.`);
    }
  });

routine
  .command("check")
  .option("--as <name>", "which routine to judge against (default: the one in use)")
  .option("-o, --out <dir>", "output root", "outputs")
  .description("would a viewer see ONE set of videos? measures the finished files, not the manifests")
  .action(async (opts: { as?: string; out: string }) => {
    const { name, routine: r } = pickRoutine(DEMOS_DIR(), opts.as);
    const outRoot = path.resolve(opts.out);
    const done = readPlan(DEMOS_DIR()).filter((i) => i.status === "final" || i.status === "recorded");
    const files = done
      .map((i) => ({ name: i.name, file: path.join(outRoot, i.name, "demo.mp4") }))
      .filter((f) => fs.existsSync(f.file));
    if (!files.length) throw new Error(`nothing recorded yet under ${path.relative(process.cwd(), outRoot)} — \`retake demo routine run\` first`);

    const { ffmpegBin } = await import("./media-bin.js");
    say(`routine ${name} · measuring ${files.length} finished video${files.length === 1 ? "" : "s"}…\n`);
    const measured = await measureOutputs(files, ffmpegBin());
    for (const m of measured) {
      say(`  ${m.name.padEnd(26)} ${m.width}×${m.height} · ${m.fps}fps · ${m.seconds.toFixed(1)}s · ${m.hasAudio ? `voice${m.lufs !== null ? ` ${m.lufs.toFixed(1)} LUFS` : ""}` : "silent"}`);
    }
    const { PRESETS } = await import("./presets.js");
    const want = PRESETS[STYLES[r.style].preset];
    const { problems } = compareRoutine(measured, r, { width: want.width, height: want.height, fps: want.fps });

    // Against the north star: the cards, the frame, the sound — what a person
    // would otherwise only find by watching.
    // A north star that is not there is said, and is never a pass.
    const missingRef = referenceMissing(r);
    if (missingRef) problems.push(missingRef);
    if (r.reference && !missingRef) {
      const [ref] = await measureOutputs([{ name: "reference", file: r.reference }], ffmpegBin());
      say(`\nagainst the reference (${path.basename(r.reference)}):`);
      for (const f of files) {
        const work = path.join(outRoot, f.name, ".reference");
        const scores = await compareToReference(ffmpegBin(), r.reference, f.file, r, work);
        const m = measured.find((x) => x.name === f.name)!;
        if (ref.hasAudio !== m.hasAudio) problems.push(`${f.name}: ${ref.hasAudio ? "silent, the reference is narrated" : "narrated, the reference is silent"}`);
        if (ref.lufs !== null && m.lufs !== null && Math.abs(ref.lufs - m.lufs) > 2) problems.push(`${f.name}: voice at ${m.lufs.toFixed(1)} LUFS, the reference at ${ref.lufs.toFixed(1)} — a viewer reaches for the volume`);
        for (const sc of scores) {
          say(`  ${f.name.padEnd(26)} ${sc.label.padEnd(22)} ${(sc.score * 100).toFixed(1)}%  ${sc.pass ? "✓" : "✗"} ${sc.note}`);
          if (!sc.pass) problems.push(`${f.name}: ${sc.label} — ${sc.note} (${(sc.score * 100).toFixed(1)}% alike); compare ${path.relative(process.cwd(), work)}`);
        }
      }
    }
    if (!problems.length) {
      say(`\n✓ one set. Every video matches the ${name} standard${r.reference ? ", the reference," : ""} and each other.`);
      return;
    }
    say(`\n✗ these would not read as one set:`);
    for (const p of problems) say(`  · ${p}`);
    if (missingRef) say(`\n  \`retake demo routine reference <video>\` sets the reference again; \`retake demo like\` lists your approved demos.`);
    say(`\n  Size and frame rate are a re-render, not a re-record: \`retake demo render outputs/<name> --preset ${STYLES[r.style].preset}\`.`);
    process.exitCode = 2;
  });

routine
  .command("run")
  .option("--as <name>", "which routine to record with (default: the one in use)")
  .option("--only <names>", "just these plan items, comma-separated — re-records them whatever their status")
  .option("-n, --limit <count>", "stop after this many")
  .option("--preview", "stop at the preview capture; do not close the cycle at full quality", false)
  .option("-o, --out <dir>", "output root", "outputs")
  .option("--voice <name>", "just this batch: a different voice (a name, an edge-tts id, or silent)")
  .option("--style <name>", "just this batch: showcase | fullscreen | mobile")
  .option("--rate <percent>", "just this batch: a different pace")
  .option("--captions <on|off>", "just this batch")
  .option("-e, --env <path>", "environment file — bring the app up clean and prove it before recording")
  .option("--scheduled", "started by `retake demo routine schedule`: say how it went in a notification", false)
  .description("work the plan: stamp, dry-run, record and finish each demo that is not done")
  .action(async (opts: { as?: string; only?: string; limit?: string; preview: boolean; out: string; voice?: string; style?: string; rate?: string; captions?: string; env?: string; scheduled: boolean }) => {
    if (!opts.scheduled) { await runPlan(opts); return; }
    // Nobody is watching a scheduled run, so how it went has to come to them.
    const { notify } = await import("./schedule.js");
    say(`\n═══ scheduled run · ${new Date().toLocaleString()}`);
    try {
      const { results, routine: r } = await runPlan(opts);
      const done = results.filter((x) => x.status === "final");
      const short = results.filter((x) => x.status !== "final");
      if (!results.length) notify("Retake", "Nothing to record today — no drafted story is waiting in the plan.");
      else if (done.length && !short.length) notify("Retake", `${done.map((x) => x.name).join(", ")} ${done.length === 1 ? "is" : "are"} ready${r.deliver ? ` in ${path.basename(r.deliver)}` : ""}.`);
      else notify("Retake", short.map((x) => `${x.name}: ${x.note ?? x.status}`).join(" · ").slice(0, 220));
    } catch (e) {
      notify("Retake — the scheduled run stopped", (e as Error).message.slice(0, 220));
      throw e;
    }
  });

async function runPlan(opts: { as?: string; only?: string; limit?: string; preview: boolean; out: string; voice?: string; style?: string; rate?: string; captions?: string; env?: string }) {
  const { name, routine: base } = pickRoutine(DEMOS_DIR(), opts.as);
  const { routine: r, said } = overrideRoutine(base, opts);
  if (said.length) say(`just this batch: ${said.join(" · ")} (demos/routine.json is unchanged)`);
  const limit = opts.limit === undefined ? undefined : Number(opts.limit);
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) throw new Error("--limit is a whole number of videos");
  say(`routine ${name}`);
  const results = await runRoutine({
    demosDir: DEMOS_DIR(),
    outRoot: path.resolve(opts.out),
    routine: r,
    only: opts.only?.split(",").map((s) => s.trim()).filter(Boolean),
    limit,
    previewOnly: opts.preview,
    envFile: opts.env ? path.resolve(opts.env) : environmentFor(DEMOS_DIR(), r),
    log: say,
  });
  if (results.some((x) => x.status === "failed")) process.exitCode = 2;
  return { results, routine: r };
}

routine
  .command("schedule")
  .argument("[every]", "daily | weekdays | off — omit to see the current schedule")
  .argument("[at]", "24-hour time", "09:00")
  .option("-n, --count <videos>", "videos per run", "1")
  .description("let the routine run itself: the next planned video, recorded, judged and delivered on a cadence")
  .action(async (every: string | undefined, at: string, opts: { count: string }) => {
    const { installSchedule, removeSchedule, readSchedule, scheduleLoaded, describeSchedule } = await import("./schedule.js");
    const root = process.cwd();
    if (!every) {
      const s = readSchedule(root);
      if (!s) { say("not scheduled — `retake demo routine schedule weekdays 09:00` records the next planned video every weekday morning."); return; }
      const live = scheduleLoaded(s.label);
      say(`${live ? "✓" : "✗"} ${describeSchedule(s)} — ${live ? `held by ${s.mechanism}` : `written, but ${s.mechanism} is not holding it; schedule it again`}`);
      say(`  log: ${path.relative(root, path.join(root, ".retake", "schedule.log"))}`);
      return;
    }
    if (every === "off") { say(removeSchedule(root) ? "✓ unscheduled." : "nothing was scheduled."); return; }
    if (every !== "daily" && every !== "weekdays") throw new Error("say daily, weekdays or off");
    // It will run with nobody there. Everything a run needs must already be
    // true, so check it now rather than learn it from tomorrow's notification.
    const { name, routine: r } = pickRoutine(DEMOS_DIR(), undefined);
    const drafted = readPlan(DEMOS_DIR()).filter((i) => (i.status === "todo" || i.status === "failed") && ["yaml", "yml", "json"].some((x) => fs.existsSync(path.join(DEMOS_DIR(), `${i.name}.${x}`))));
    const bin = entry("cli");
    const s = installSchedule(root, { every, at, count: Number(opts.count) }, [bin.command, ...bin.args, "routine", "run", "--scheduled", "-n", String(Number(opts.count))]);
    say(`✓ routine ${name} runs ${describeSchedule(s)} — the next planned video, judged against the north star${r.deliver ? `, delivered to ${r.deliver}` : ""}.`);
    say(`  ${drafted.length ? `${drafted.length} drafted and waiting: ${drafted.slice(0, 4).map((i) => i.name).join(", ")}${drafted.length > 4 ? "…" : ""}` : "nothing drafted is waiting — add stories to demos/plan.json and draft them, or the runs will have nothing to do"}`);
    if (!r.reference) say(`  ℹ no north star: every take will be delivered unjudged. \`retake demo routine reference <video>\`.`);
    say(`  A notification says how each run went. \`retake demo routine schedule off\` stops it.`);
  });

// The person's approved demos, by name, in every project: "like my Ovid
// Library one" resolves here. Kept per user (beside Retake's other state),
// never in a workspace or a repo.
const like = program
  .command("like")
  .description("your approved demos by name — say “like my <name> one” in any project")
  .action(async () => {
    const { describeLibrary } = await import("./north-star.js");
    say(describeLibrary());
  });

like
  .command("add")
  .argument("<name>", "what you would call it — “Ovid Library”")
  .argument("<video>", "the approved cut")
  .option("--manifest <yaml>", "the demo file behind it — its scenes, lines and holds (default: found beside the video, or the same name in demos/)")
  .option("--link <url>", "where it is posted, for your own reference")
  .description("keep one approved demo by name, with the story behind it")
  .action(async (name: string, video: string, opts: { manifest?: string; link?: string }) => {
    const ns = await import("./north-star.js");
    const v = path.resolve(video.replace(/^~/, os.homedir()));
    if (!fs.existsSync(v)) throw new Error(`no such video: ${v}`);
    const manifest = opts.manifest ? path.resolve(opts.manifest.replace(/^~/, os.homedir())) : ns.manifestForVideo(v, DEMOS_DIR());
    let scenes: number[] | undefined, exact: boolean | undefined;
    if (manifest && fs.existsSync(manifest)) {
      const { ffmpegBin } = await import("./media-bin.js");
      const [m] = await measureOutputs([{ name, file: v }], ffmpegBin());
      const story = ns.readStory(manifest);
      const t = ns.sceneTimes(v, manifest, m.seconds, story.scenes.length);
      if (t) { scenes = t.at; exact = t.exact; }
    }
    const liked = ns.addLiked({ name, video: v, ...(manifest ? { manifest } : {}), ...(opts.link ? { link: opts.link } : {}), ...(scenes ? { scenes, exact } : {}) });
    say(`✓ “${liked.name}” kept — ${liked.video.replace(os.homedir(), "~")}`);
    if (liked.manifest) {
      const story = ns.readStory(liked.manifest);
      say(`  its demo  ${liked.manifest.replace(os.homedir(), "~")} — ${story.telling}, ${story.scenes.length} scene${story.scenes.length === 1 ? "" : "s"}${scenes ? `, scene times ${exact ? "from its render" : "estimated from its take"}` : ""}`);
    } else {
      say(`  ✗ no demo file found behind it, so an agent gets its format but not its story — add it again with --manifest <yaml>`);
    }
    say(`\nIn any project: “make me a demo like my ${liked.name} one”. The agent reads its story with \`look_reference\`;`);
    say(`\`retake demo routine reference --like "${liked.name}"\` makes it a project's own north star.`);
  });

like
  .command("show")
  .argument("<name>", "an approved demo, or captioned / narrated (Retake's defaults)")
  .description("the story behind one: each scene's line, the action it leads into, and the holds")
  .action(async (name: string) => {
    const ns = await import("./north-star.js");
    const liked = ns.findLiked(name);
    if (!liked) throw new Error(`no approved demo called “${name}”.\n\n${ns.describeLibrary()}`);
    const s = ns.storyFor(liked);
    if (!s) { say(`“${liked.name}” — ${liked.video}\n  no demo file behind it, so there is no story to show. \`retake demo like add "${liked.name}" <video> --manifest <yaml>\``); return; }
    say(ns.describeStory(s.story, { name: liked.name, video: liked.video, link: liked.link, at: s.at }));
  });

like
  .command("remove")
  .argument("<name>")
  .description("forget one approved demo (the video itself is not touched)")
  .action(async (name: string) => {
    const { removeLiked } = await import("./north-star.js");
    if (!removeLiked(name)) throw new Error(`no approved demo called “${name}”`);
    say(`✓ forgot “${name}” — the video is where it was`);
  });

program
  .command("share")
  .description("one page that plays finished takes in order, with what each shows and whether every step worked")
  .argument("[demos...]", "the demos to put on it, in watching order")
  .option("--name <name>", "the share's name, and its address (default: the first demo's)")
  .option("--title <title>", "the page's heading (default: the demo's title, or \"N recordings\")")
  .option("--by <who>", "adds \"Shared with you by <who>\" to the page")
  .option("--serve", "serve the shares on this Mac and keep running", false)
  .option("--comments <share>", "read what viewers wrote on a share")
  .option("--port <port>", "port for --serve", String(SHARE_PORT))
  .option("-o, --out <dir>", "output root", "outputs")
  .action(async (demos: string[], opts: { name?: string; title?: string; by?: string; serve: boolean; port: string; out: string; comments?: string }) => {
    const outRoot = path.resolve(process.env.RETAKE_OUT?.trim() ? process.env.RETAKE_OUT.replace(/^~/, process.env.HOME ?? "") : opts.out);
    if (opts.comments) { say(describeComments(shareRoot(outRoot), opts.comments)); return; }
    if (!Number.isInteger(Number(opts.port)) || Number(opts.port) < 1 || Number(opts.port) > 65535) throw new Error("--port is a port number");
    // This workspace's shares keep one port: the one serving them, else a free one (another workspace's keeps its own).
    const port = await sharePortFor(shareRoot(outRoot), Number(opts.port));
    if (!demos.length && !opts.serve) throw new Error("name the demos to share, in watching order: retake demo share <demo> [<demo>...]");
    if (demos.length) {
      const s = buildShare({ outRoot, demosDir: DEMOS_DIR(), demos, name: opts.name, title: opts.title, by: opts.by });
      for (const l of shareReport(s, shareUrl(s.name, port), port)) say(l);
      if (!opts.serve && !(await shareServerUp(port, shareRoot(outRoot)))) say(`  Nothing is serving it yet: retake demo share --serve${port === SHARE_PORT ? "" : ` --port ${port}`}`);
    }
    if (opts.serve) {
      if (await shareServerUp(port, shareRoot(outRoot))) { say(`· shares are already being served on port ${port}`); return; }
      const own = await serveSharesHere(outRoot, port);
      say(own ? `▶ serving ${path.relative(process.cwd(), shareRoot(outRoot)) || shareRoot(outRoot)} on http://localhost:${port}/<share>/, on its own: it keeps running after this` : `▶ serving ${path.relative(process.cwd(), shareRoot(outRoot))} on http://localhost:${port}/<share>/ — Ctrl-C to stop`);
    }
  });

// ---------- Watch: journeys, and the nightly run ----------
// A plug-in: everything below is loaded only when `retake watch` is typed.

const watchCmd = program
  .command("watch")
  .description("journeys: your app's key flows as scripts in watch/, run under Watch and compared with the last accepted run")
  .action(async () => {
    const { journeyStates, summaryLine } = await import("./watch/journey-store.js");
    const root = watchRoot();
    const all = journeyStates(root);
    if (!all.length) { say("no journeys yet — a journey is a script at watch/<name>.mjs in this workspace"); return; }
    const s = summaryLine(all.map((j) => j.last));
    if (s) say(s);
    const { groupByApp } = await import("./watch/deploys.js");
    // As wide as the longest name, so every line starts in the same column.
    const width = Math.max(...all.map((j) => j.name.length));
    const groups = groupByApp(root, all);
    groups.forEach((g, i) => {
      if (groups.length > 1 || g.host) say(`${i ? "\n" : ""}${g.host ?? "Other journeys"}`);
      for (const j of g.items) say(`${g.host || groups.length > 1 ? "  " : ""}${j.status === "failed" ? "✗" : j.status === "changed" ? "△" : j.status ? "✓" : "·"} ${j.name.padEnd(width)}  ${j.line}`);
    });
  });

/** The workspace a Watch command works in: src/watch/root.ts. */
const watchOut = (root: string) => process.env.RETAKE_OUT?.trim() ? path.resolve(process.env.RETAKE_OUT.replace(/^~/, process.env.HOME ?? "")) : path.join(root, "outputs");

watchCmd
  .command("run")
  .argument("<journey>", "a journey's name (watch/<name>.mjs), a project (watch/<project>/), or all")
  .option("--headed", "show the browser", false)
  .option("--scheduled", "started by `retake watch schedule`: one notification, and only when something changed or failed", false)
  .option("--test-space", "the person said this app is a test space (a test environment with made-up data): journeys that change data may run on it. Only on their word", false)
  .description("run journeys under Watch, compare each with its last accepted run, and keep the result")
  .action(async (which: string, opts: { headed: boolean; scheduled: boolean; testSpace: boolean }) => {
    const { listJourneys, pickJourneys, nightlyNotice } = await import("./watch/journey-store.js");
    const { runBatch } = await import("./watch/auto.js");
    const { takeRunLock } = await import("./watch/deploys.js");
    const root = watchRoot();
    if (opts.scheduled) say(`\n═══ nightly run · ${new Date().toLocaleString()}`);
    const { notify } = await import("./schedule.js");
    let chosen: { name: string; file: string }[];
    const { listProjects, projectOfJourney } = await import("./watch/projects.js");
    const projects = listProjects(root);
    try { chosen = pickJourneys(listJourneys(root), which, (j) => projectOfJourney(projects, j.name)?.id ?? ""); }
    catch (e) { if (opts.scheduled) notify("Retake Watch — the nightly run stopped", (e as Error).message.slice(0, 220)); throw e; }
    // The person's word that the app is a test space, given on the command line: kept for the app, as the window keeps it.
    if (opts.testSpace && !opts.scheduled) {
      const { markSpace, originOf } = await import("./watch/spaces.js");
      const { journeyOrigin } = await import("./watch/deploys.js");
      for (const j of chosen) { const o = journeyOrigin(root, j); if (o && originOf(o)) markSpace(root, originOf(o)!, true); }
    }
    // The nightly run waits for a run a new version started, rather than racing it.
    let release = opts.scheduled ? takeRunLock(root) : null;
    for (let i = 0; opts.scheduled && !release && i < 180; i++) { await new Promise((ok) => setTimeout(ok, 10_000)); release = takeRunLock(root); }
    // An app on this computer that isn't running is started first, when Retake knows how, and stopped after.
    const { prepareApps } = await import("./watch/app-start.js");
    const { writeProgress } = await import("./watch/deploys.js");
    const startedAt = new Date().toISOString();
    let apps: Awaited<ReturnType<typeof prepareApps>> | null = null;
    try {
      apps = await prepareApps({ root, journeys: chosen, say, starting: (s) => writeProgress(root, s ? { pid: process.pid, startedAt, total: s.total, done: 0, current: null, names: [], starting: s } : null) });
      // A judge, when one is set up, looks at the screens that changed for what Watch spots in the interface.
      const { spotLooker } = await import("./ext/spot-look.js");
      const { runs, skipped } = await runBatch({ root, out: watchOut(root), journeys: chosen, trigger: opts.scheduled ? "nightly" : "hand", scheduled: opts.scheduled, headed: opts.headed, log: say, asked: !opts.scheduled && which !== "all", look: spotLooker().looker, down: apps.down });
      if (!opts.scheduled && skipped.some((x) => /not marked as a test space/.test(x.why))) say("  If the person already said this app is a test space (a test environment with made-up data), that is their yes: run it again with --test-space. Never decide it yourself.");
      if (runs.some((r) => r.status === "failed")) process.exitCode = 2;
      else if (runs.some((r) => r.status === "changed")) process.exitCode = 3;
      if (opts.scheduled) {
        // An app that wasn't running is said as that, once: its tests checked nothing, so none of them broke.
        const offApps = [...new Set([...apps.down.values()].map((d) => d.app))];
        const n = nightlyNotice(runs.filter((r) => !r.notChecked));
        const off = offApps.length ? `${offApps.join(" and ")} ${offApps.length === 1 ? "wasn’t" : "weren’t"} running and couldn’t be started, so ${offApps.length === 1 ? "its tests weren’t" : "their tests weren’t"} checked.` : "";
        if (n || off) notify(n?.title ?? "Retake Watch", [off, n?.body].filter(Boolean).join(" ").slice(0, 220));   // silent when nothing changed
      } else if (runs.some((r) => r.status === "changed")) say(`  The window's Watch area shows what changed; \`retake watch accept <journey>\` makes it the new normal.`);
    } finally { apps?.stop(); release?.(); }
  });

watchCmd
  .command("start")
  .argument("<project>", "a project (watch/<project>/), as `retake watch journeys` groups them")
  .requiredOption("--dir <folder>", "the app's folder")
  .option("--command <command>", "the command that starts it (default: the folder's own dev, start, serve or preview script)")
  .option("--url <address>", "the address it answers on (default: the one its tests use)")
  .description("tell Retake how a project's app starts, so a check starts it when it isn't running (and stops it after). Never put a secret in the command")
  .action(async (which: string, opts: { dir: string; command?: string; url?: string }) => {
    const { listProjects } = await import("./watch/projects.js");
    const { rememberStart, projectOrigin } = await import("./watch/app-start.js");
    const { startOffer } = await import("./appserver.js");
    const root = watchRoot();
    const p = listProjects(root).find((x) => x.id === which);
    if (!p) throw new Error(`no project called ${which} — ${listProjects(root).map((x) => x.id).join(", ") || "none yet"}`);
    const command = opts.command ?? startOffer(opts.dir)?.command;
    if (!command) throw new Error(`no dev, start, serve or preview script in ${opts.dir}: give --command`);
    const url = opts.url ?? projectOrigin(root, p);
    if (!url) throw new Error("its tests name no address: give --url");
    rememberStart(root, { dir: opts.dir, command, url }, p.id);
    say(`${p.name} starts with \`${command}\` in ${opts.dir}, at ${new URL(url).origin}. A check starts it when it isn't running, and stops it after.`);
  });

watchCmd
  .command("vandal")
  .argument("[project]", "a project (watch/<project>/, or the one the window shows); with only one project, that one")
  .option("--retry", "after a fix: try again only what broke last time; each line comes back Fixed or Broke", false)
  .option("--fix-all", "send every broken line of the last run to the agent as one fix request (Fix all) — only when the person asks", false)
  .option("--link <url>", "an app's address instead of a project: its tests if the workspace has them, else Retake writes the ones that type and press first; only on this computer or a test space")
  .description("let Vandal loose on a project: each test's happy path once, then what people really do just off it (a second press, a reload, Back, 540-character and awkward names, no waiting); keeps only what broke, and ends on a receipt")
  .action(async (which: string | undefined, opts: { retry: boolean; fixAll: boolean; link?: string }) => {
    const { letLoose, retryBroke, fixAll, describeState, readState } = await import("./ext/vandal.js");
    const { listProjects } = await import("./watch/projects.js");
    const { readWindow } = await import("./ui/guard.js");
    const root = watchRoot();
    if (opts.link) {
      const { writeThenLoose } = await import("./ext/vandal-link.js");
      let stop = false;
      for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => { stop = true; });
      const l = await writeThenLoose({ root, outRoot: watchOut(root), url: opts.link, ui: readWindow(root) || process.env.RETAKE_UI || false, log: say, stopped: () => stop });
      const s = l.project ? readState(watchOut(root), l.project) : null;
      if (s) for (const x of describeState(s, watchOut(root))) say(x);
      if (l.phase === "nothing" || l.phase === "failed") process.exitCode = 1;
      else if (s?.tally.broke) process.exitCode = 2;
      return;
    }
    const projects = listProjects(root);
    const project = which ?? (projects.length === 1 ? projects[0].id : null);
    if (!project) throw new Error(projects.length ? `which project? ${projects.map((p) => p.id).join(", ")}` : "no projects yet: a project is a folder of journeys under watch/");
    // Stop between attempts; what it made so far is still tidied.
    if (opts.fixAll) {
      const r = fixAll({ root, outRoot: watchOut(root), project });
      if ("error" in r) { say(r.error); process.exitCode = 1; } else say(`Sent ${r.sent} to your agent in one request: ${path.relative(root, r.md) || r.md}`);
      return;
    }
    let stop = false;
    for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => { stop = true; });
    const s = await (opts.retry ? retryBroke : letLoose)({ root, outRoot: watchOut(root), project, ui: readWindow(root) || process.env.RETAKE_UI || false, log: say, stopped: () => stop });
    for (const l of describeState(s, watchOut(root))) say(l);
    if (s.phase === "refused" || s.phase === "failed") process.exitCode = 1;
    else if (s.tally.broke) process.exitCode = 2;
  });

watchCmd
  .command("try")
  .argument("<journey>", "a journey's name (watch/<name>.mjs)")
  .option("--next", "at the end of each test, offer the next one in its project: Next on the card goes on in the same browser", false)
  .description("do a journey yourself: a browser opens, a card says what each step is, and every value is ready to copy or fill in")
  .action(async (which: string, opts: { next: boolean }) => {
    const { listJourneys, pickJourneys } = await import("./watch/journey-store.js");
    const { tryJourneys } = await import("./watch/journeys.js");
    const root = watchRoot();
    const [j] = pickJourneys(listJourneys(root), which);
    if (!j) throw new Error(`no journey called ${which}`);
    let first = true, failed = false;
    // For Retake's own checks: how many times the autopilot presses Next (never into a test that sends real e-mail).
    const autoNext = Math.max(0, Number(process.env.RETAKE_TRY_AUTOPILOT_NEXT ?? 0) || 0);
    // One line as each test starts (the window follows it), and one as each is saved.
    await tryJourneys({
      root, name: j.name, file: j.file, out: watchOut(root), log: say, next: opts.next, autoNext,
      onStart: (x) => {
        say(first ? `▶ ${x.name}: a browser opens. Follow the card in its corner; Retake signs you in and opens the pages.` : `▶ ${x.name}: the next test, in the same browser.`);
        first = false;
      },
      onClosed: () => say("  The browser is closed. Saving the recording…"),
      onResult: (r) => {
        const notes = r.notes ? `, ${r.notes} note${r.notes === 1 ? "" : "s"} from you` : "";
        if (r.stopped) say(`■ ${r.title}: you stopped at step ${r.total}; ${r.passed} step${r.passed === 1 ? "" : "s"} before it went as expected${notes}.`);
        else if (!r.byThem) say(`${r.failed ? "✗" : "✓"} ${r.title}: ${r.asked ? "you did none of it yourself" : "nothing in it was yours to do"}, so Retake did all ${r.total} step${r.total === 1 ? "" : "s"}; ${r.passed} went as expected${notes}.`);
        else say(`${r.failed ? "✗" : "✓"} ${r.title}: ${r.passed} of ${r.total} steps went as expected${notes}.`);
        if (r.error) say(`  ${r.error}`);
        say(`  The recording: ${path.relative(root, r.dir) || r.dir}`);
        if (r.failed) failed = true;
      },
    });
    if (failed) process.exitCode = 2;
  });

watchCmd
  .command("prototype")
  .argument("<file>", "the prototype file your agent wrote: the screen, its address, and each version's name, idea and what to try")
  .argument("[url]", "the screen's address, when it is not the one in the file")
  .description("try versions of one screen in place: a browser opens on it, keys 1, 2 and 3 switch, and your notes on each version go to your agent")
  .action(async (file: string, url: string | undefined) => {
    const { loadPrototype } = await import("./prototype/versions.js");
    const { openPrototype } = await import("./prototype/open.js");
    const root = watchRoot();
    const p = loadPrototype(path.resolve(file), url);
    const r = await openPrototype({
      root, out: watchOut(root), prototype: p, log: say,
      onOpen: () => say(`▶ ${p.screen}: a browser opens on ${p.url}, with the versions on a stepper at its right edge. Press Done in the bar when you have tried them.`),
    });
    const keptName = r.kept ? p.versions.find((v) => v.id === r.kept)?.name ?? r.kept : null;
    say(r.notes ? `✓ ${r.notes} note${r.notes === 1 ? "" : "s"} from you${keptName ? `, and you kept ${keptName}` : ""}, in ${path.relative(root, r.dir) || r.dir}`
      : keptName ? `✓ Closed. You kept ${keptName}.` : "✓ Closed. No notes and no pick, so nothing was kept.");
  });

watchCmd
  .command("accept")
  .argument("<journey>", "the journey whose last run is the new normal")
  .description("accept a journey's last run as normal: later runs are compared with it")
  .action(async (name: string) => {
    const { acceptLast, listJourneys, pickJourneys } = await import("./watch/journey-store.js");
    const root = watchRoot();
    const [j] = pickJourneys(listJourneys(root), name);
    const r = acceptLast(root, j.name);
    say(`✓ ${j.name}: the run of ${new Date(r.at).toLocaleString()} is now normal.`);
  });

watchCmd
  .command("share")
  .argument("<what>", "all, a journey, or a session")
  .option("--notes", "put your notes on these runs on the page too", false)
  .option("--fix", "the page that shows a fix held: the journey's run before the fix and the run after, side by side, as one folder to send", false)
  .option("--before <session>", "with --fix: the run before the fix (default: the newest earlier run that failed or looked different)")
  .option("--after <session>", "with --fix: the run after the fix (default: the journey's newest run)")
  .option("--name <name>", "the share's name, and its address (default: watch, watch-<what>, or fix-<journey>)")
  .option("--title <title>", "the page's heading (default: how the run stands, in a line)")
  .option("--by <who>", "adds \"Shared with you by <who>\" to the page")
  .option("--serve", "serve the shares on this Mac and keep running", false)
  .option("--port <port>", "port for --serve", String(SHARE_PORT))
  .description("one page to send someone: each journey's replay, its steps, what changed and what failed, in plain words; with --fix, the run before a fix beside the run after")
  .action(async (what: string, opts: { notes: boolean; fix: boolean; before?: string; after?: string; name?: string; title?: string; by?: string; serve: boolean; port: string }) => {
    const { buildWatchShare, watchShareReport } = await import("./watch/share.js");
    const root = watchRoot();
    if (!Number.isInteger(Number(opts.port)) || Number(opts.port) < 1 || Number(opts.port) > 65535) throw new Error("--port is a port number");
    const outRoot = watchOut(root);
    const port = await sharePortFor(shareRoot(outRoot), Number(opts.port));
    if (opts.fix || opts.before || opts.after) {
      // One static folder, opened from disk or put on any host; nothing is served unless asked.
      if (opts.title) throw new Error("--title does not go with --fix: the heading is what the two runs show");
      const { buildFixShare, fixShareReport } = await import("./watch/fix-share.js");
      const s = buildFixShare({ root, outRoot, journey: what, before: opts.before, after: opts.after, name: opts.name, by: opts.by, notes: opts.notes });
      for (const l of fixShareReport(s, { notes: opts.notes })) say(l);
      if (opts.serve) {
        if (await shareServerUp(port, shareRoot(outRoot))) { say(`· shares are already being served on port ${port}: ${shareUrl(s.name, port)}`); return; }
        const own = await serveSharesHere(outRoot, port);
        say(`▶ on this Mac only: ${shareUrl(s.name, port)}${own ? ", served on its own: it keeps running after this" : " — Ctrl-C to stop"}`);
      }
      return;
    }
    const s = buildWatchShare({ root, outRoot, what, name: opts.name, title: opts.title, by: opts.by, notes: opts.notes });
    for (const l of watchShareReport(s, shareUrl(s.name, port), port, { notes: opts.notes })) say(l);
    if (opts.serve) {
      if (await shareServerUp(port, shareRoot(outRoot))) { say(`· shares are already being served on port ${port}`); return; }
      const own = await serveSharesHere(outRoot, port);
      say(own ? `▶ serving on http://localhost:${port}/<share>/, on its own: it keeps running after this` : `▶ serving ${path.relative(process.cwd(), shareRoot(outRoot))} on http://localhost:${port}/<share>/ — Ctrl-C to stop`);
    } else if (!(await shareServerUp(port, shareRoot(outRoot)))) say(`  Nothing is serving it yet: retake watch share ${what} --serve${port === SHARE_PORT ? "" : ` --port ${port}`}`);
  });

watchCmd
  .command("spot")
  .argument("<what>", "a project (watch/<project>/), a journey, or all")
  .option("--look", "also have a model look at every screen of the latest runs against the picture checklist (needs the claude or codex CLI)", false)
  .option("--send-all", "Fix all: send every finding listed (not the ones called not an issue) to the agent as one fix request per project — only when the person asks", false)
  .description("what Watch spotted in the interface after the journeys ran: the same thing named differently, data shown twice, walls of text, refresh controls, clutter; each with its proof, for the person to decide")
  .action(async (what: string, opts: { look: boolean; sendAll: boolean }) => {
    const { listJourneys, pickJourneys } = await import("./watch/journey-store.js");
    const { listProjects, projectOfJourney } = await import("./watch/projects.js");
    const { latestSteps, lookAt, sendAllSpotted, sentAllLine, spotProject, spotReport } = await import("./watch/spotted.js");
    const root = watchRoot();
    const projects = listProjects(root);
    const chosen = pickJourneys(listJourneys(root), what, (j) => projectOfJourney(projects, j.name)?.id ?? "");
    const names = chosen.map((j) => j.name);
    if (opts.look) {
      const { spotLooker } = await import("./ext/spot-look.js");
      const { looker, why } = spotLooker();
      if (!looker) say(`· no model looked at the pictures: ${why}`);
      else {
        const steps = latestSteps(root, names);
        say(`looking at ${steps.length} screen${steps.length === 1 ? "" : "s"} with ${looker.name}, one at a time (screens looked at before are answered from memory)…`);
        const r = await lookAt(steps, looker, { log: say });
        if (r.failed) say(`· ${r.failed} screen${r.failed === 1 ? " was" : "s were"} not looked at`);
      }
    }
    let first = true;
    for (const p of projects) {
      const mine = p.journeys.filter((j) => names.includes(j));
      if (!mine.length) continue;
      if (!first) say("");
      first = false;
      const sp = spotProject(root, p, mine.length === p.journeys.length ? undefined : mine);
      for (const l of spotReport(sp, { name: p.name, outRoot: watchOut(root), root })) say(l);
      if (!opts.sendAll) continue;
      // Fix all, asked for by name: the list just printed, as one request.
      if (!sp.findings.length) { say(`${p.name}: nothing left to send.`); continue; }
      const sent = sendAllSpotted({ root, outRoot: watchOut(root), project: p, findings: sp.findings });
      if (sent) say(`${sentAllLine(sent.sent)} in one request: ${path.relative(root, sent.md) || sent.md}`);
      else { say(`${p.name}: it could not be sent.`); process.exitCode = 1; }
    }
  });

watchCmd
  .command("check")
  .option("--scheduled", "started by `retake watch schedule`: quiet unless an app has a new version", false)
  .description("look at each app's live address for a new version; run that app's journeys when there is one (seen twice in a row)")
  .action(async (opts: { scheduled: boolean }) => {
    const { checkForDeploys } = await import("./watch/auto.js");
    const { notify } = await import("./schedule.js");
    const root = watchRoot();
    // By hand, the terminal is where the person is looking: the same sentence, no notification.
    const { spotLooker } = await import("./ext/spot-look.js");
    const results = await checkForDeploys({ root, out: watchOut(root), scheduled: opts.scheduled, log: say, notify: opts.scheduled ? notify : (_t, b) => say(b), look: spotLooker().looker });
    if (results === null) { if (!opts.scheduled) say("a run is already going — this look can wait for the next one"); return; }
    const ran = results.flatMap((r) => r.runs ?? []);
    if (ran.some((r) => r.status === "failed")) process.exitCode = 2;
    else if (ran.some((r) => r.status === "changed")) process.exitCode = 3;
    if (opts.scheduled) return;   // every few minutes: the log holds only what happened
    if (!results.length) { say("no journeys name an app yet — a journey says which with `export const url = \"https://…\"`"); return; }
    for (const r of results) {
      if (r.changed) continue;   // said above, as it ran
      const s = r.state;
      say(s.down ? `· ${r.host} did not answer` : s.basis === "none" ? `· ${r.host} shows no version to watch — checked each night only`
        : s.candidate ? `· ${r.host} has something new — it runs once it is seen again, in a few minutes` : `✓ ${r.host} unchanged (${s.basis === "assets" ? "its files" : s.basis === "marker" ? "its version" : "its ETag"})`);
    }
  });

watchCmd
  .command("schedule")
  .argument("[every]", "on | off | daily | weekdays — omit to see where it stands")
  .option("--at <HH:MM>", "24-hour time of the nightly run")
  .description("run every journey unattended: each night, and whenever the app has a new version. Silent unless something changed or failed")
  .action(async (every: string | undefined, opts: { at?: string }) => {
    const { parseWatchSchedule, listJourneys } = await import("./watch/journey-store.js");
    const { installSchedule, removeSchedule, readSchedule, scheduleLoaded, describeSchedule } = await import("./schedule.js");
    const { CHECK_EVERY_MIN, scheduleStatusLine, journeysByOrigin, hostOf, observe, advance, readDeploys, writeDeploys } = await import("./watch/deploys.js");
    const root = watchRoot();
    const want = parseWatchSchedule(every, opts.at);
    const hosts = () => [...journeysByOrigin(root).keys()].map(hostOf);
    const status = () => {
      const n = readSchedule(root, "watch"), c = readSchedule(root, "watch-check");
      const blind = Object.values(readDeploys(root)).filter((s) => s.basis === "none").map((s) => hostOf(s.origin));
      return scheduleStatusLine({
        nightly: n ? { when: describeSchedule(n), loaded: scheduleLoaded(n.label), mechanism: n.mechanism } : null,
        check: c ? { loaded: scheduleLoaded(c.label), mechanism: c.mechanism } : null,
        hosts: hosts(), blind,
      });
    };
    if (!want.every) { say(status()); return; }
    if (want.every === "off") {
      const a = removeSchedule(root, "watch"), b = removeSchedule(root, "watch-check");
      say(a || b ? "✓ off — nothing runs by itself." : "nothing was scheduled.");
      return;
    }
    // One switch: `on` keeps the nightly time already chosen, or 03:00.
    const had = readSchedule(root, "watch");
    const cadence = want.every === "on" ? (had?.every ?? "daily") : want.every;
    const at = opts.at ?? (want.every === "on" && had ? had.at : want.at);
    const bin = entry("cli");
    installSchedule(root, { every: cadence, at, count: 1 }, [bin.command, ...bin.args, "watch", "run", "all", "--scheduled"], "watch");
    installSchedule(root, { every: "daily", at: "00:00", count: 1, everyMinutes: CHECK_EVERY_MIN }, [bin.command, ...bin.args, "watch", "check", "--scheduled"], "watch-check");
    // The first look now: what is deployed today is the version nothing needs to run for,
    // and an app with no version to watch is known straight away.
    const all = readDeploys(root);
    for (const [origin] of journeysByOrigin(root)) {
      if (all[origin]?.current) continue;
      all[origin] = advance(all[origin], origin, await observe(origin)).next;
    }
    writeDeploys(root, all);
    say(status());
    if (!listJourneys(root).length) say("  No journeys yet — `retake watch suggest <the app's address>` proposes some.");
    else say("  Silent when nothing changed; one notification when something did. `retake watch schedule off` stops both.");
  });

watchCmd
  .command("new")
  .argument("<name>", "the journey's name, e.g. create-invoice")
  .argument("<url>", "the app's address")
  .description("write watch/<name>.mjs: a journey to start from, every part explained (steps, results, sign-in, what it makes, masks)")
  .action(async (name: string, url: string) => {
    const { writeSkeleton } = await import("./watch/skeleton.js");
    const { withScheme } = await import("./watch/spaces.js");
    const root = watchRoot();
    const file = writeSkeleton(root, name, withScheme(url));
    const n = path.basename(file, ".mjs");
    say(`✓ ${path.relative(process.cwd(), file) || file}: fill in the steps, then \`retake watch run ${n}\`. Its first passing run is the normal.`);
  });

watchCmd
  .command("suggest")
  .argument("<url>", "the app's address")
  .option("--plain", "read the pages only, without asking the drafting model", false)
  .description("look around an app and propose 4–8 journeys worth watching, each marked reads only or changes data")
  .action(async (url: string, opts: { plain: boolean }) => {
    const { suggest } = await import("./watch/suggest.js");
    const { spaceAnswer, spaceQuestion, hostName, alreadyWatched: alreadyWatchedFn } = await import("./watch/spaces.js");
    const { hasLogin, siteOf } = await import("./logins.js");
    const root = watchRoot();
    const { suggestion: s, exploration: x } = await suggest(root, url, { model: !opts.plain, log: (l) => process.stderr.write(`  ${l}\n`) });
    if (s.signIn && !hasLogin(siteOf(s.origin))) {
      // The person's one step, in the window: the form opens there by itself.
      const { openSignInForm } = await import("./window-link.js");
      const f = await openSignInForm(root, s.origin, { area: "watch", why: "Watch needs a test account to see what is behind the sign-in." });
      say(`This app needs a sign-in. The person saves a test account in the Retake window (${f.link}); then suggest again to see what is behind it. (\`retake login ${s.origin} --wait\` waits until it is saved.)`);
    } else if (x.signInError) say(`The sign-in did not work (${x.signInError}), so only the pages before it were seen.`);
    if (!s.proposals.length) { say(`Nothing worth watching was found at ${hostName(s.origin)} — it may need a sign-in, or be one page.`); return; }
    const alreadyWatchedNow = (p: { title: string }) => alreadyWatchedFn(root, s.origin, p);
    say(`${hostName(s.origin)} — ${s.proposals.length} journeys worth watching:`);
    const w = Math.max(...s.proposals.map((p) => p.title.length));
    s.proposals.forEach((p, i) => { const have = alreadyWatchedNow(p); say(`  ${String(i + 1).padStart(2)}. ${p.title.padEnd(w)}  ${p.changes === "data" ? "changes data" : "reads only  "}  ${p.checks}${have ? ` (already watched: watch/${have}.mjs)` : ""}`); });
    const data = s.proposals.map((p, i) => (p.changes === "data" ? i + 1 : 0)).filter(Boolean);
    // Suggested picks: reads only, not watched already, nothing behind a sign-in with no test account.
    const noAccount = !!s.signIn && !s.signedIn;
    const reads = s.proposals.map((p, i) => (p.changes === "reads" && !(noAccount && p.steps.some((x) => x.do === "signIn")) && !alreadyWatchedNow(p) ? i + 1 : 0)).filter(Boolean);
    say("");
    say(`  \`retake watch add ${s.origin} --pick ${(reads.length ? reads : data).slice(0, 4).join(",")}\` adds them (each runs once first).`);
    if (data.length && spaceAnswer(root, s.origin) === null) say(`  ${spaceQuestion(s.origin)} Add --test-space if it is.`);
  });

watchCmd
  .command("add")
  .argument("<url>", "the app's address, as suggested")
  .requiredOption("--pick <numbers>", "which proposals, e.g. 1,3,4")
  .option("--test-space", "this app is a test space: journeys that change data may run here", false)
  .option("--plain", "read the pages only, if they have to be looked at again", false)
  .option("--project <name>", "the project to add them to (default: the one already watching this site, else a new one named after it)")
  .description("write the picked journeys; each is added only after one run of it passes")
  .action(async (url: string, opts: { pick: string; testSpace: boolean; plain: boolean; project?: string }) => {
    const { readSuggestion, suggest, addJourneys, parsePick } = await import("./watch/suggest.js");
    const { markSpace, spaceAnswer, spaceQuestion } = await import("./watch/spaces.js");
    const root = watchRoot();
    const s = readSuggestion(root, url) ?? (await suggest(root, url, { model: !opts.plain, log: (l) => process.stderr.write(`  ${l}\n`) })).suggestion;
    const pick = parsePick(opts.pick, s.proposals.length);
    if (opts.testSpace) markSpace(root, s.origin, true);
    const asks = pick.some((n) => s.proposals[n - 1]?.changes === "data") && spaceAnswer(root, s.origin) === null;
    if (asks) say(`${spaceQuestion(s.origin)} Without --test-space, they are not added.`);
    const { listProjects, projectFolder, projectForSite } = await import("./watch/projects.js");
    const w = projectForSite(root, s.origin);
    const named = opts.project ? listProjects(root).find((x) => x.id === opts.project || x.name.toLowerCase() === opts.project!.toLowerCase()) : null;
    const target = w.existing ?? named ?? (opts.project ? { id: opts.project.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || w.fresh.id, name: opts.project } : w.fresh);
    const folder = projectFolder(root, target, !(w.existing ?? named));
    const res = await addJourneys({ root, out: watchOut(root), suggestion: s, pick, folder, log: (l) => process.stderr.write(`  ${l}\n`) });
    for (const r of res) say(r.added ? `✓ ${r.title} — watch/${r.name}.mjs` : r.already ? `· ${r.title} — ${r.why}` : `✗ ${r.title} — ${r.why}`);
    const added = res.filter((r) => r.added).length;
    if (added) say(`  ${added} added; each one's first run is its normal. \`retake watch run all\` checks them again.`);
    if (res.some((r) => !r.added && !r.already)) process.exitCode = 2;
  });

// ---------- Screening (was To approve): finished work, laid out for the person to decide on ----------
// The agent adds items; the person goes through them in the window (Watch → Screening) and sends their
// decisions; the agent reads them back. src/approve/store.ts keeps them in approve/<id>/ in the workspace, and
// src/approve/gate.ts checks each before the person sees it. `retake approve` is the old name and still works.

const approveCmd = program
  .command("screening")
  .alias("approve")
  .description("Screening: what your agent finished, for you to keep or retake, one thing at a time (add and decisions are for your agent)")
  .action(async () => {
    const { listItems, isWaiting } = await import("./approve/store.js");
    const { readWindow } = await import("./ui/guard.js");
    const root = process.cwd();
    const n = listItems(root).filter(isWaiting).length;
    const win = readWindow(root);
    if (!win) { say(`${n ? `Screening: ${n} to look at.` : "Nothing to look at in Screening."} The Retake window is not open: start it with \`retake ui\`, then open http://localhost:4310/watch/screening.`); return; }
    say(`▶ ${n ? `Screening: ${n} to look at` : "Nothing to look at in Screening"}: ${win}/watch/screening`);
    openBrowser(`${win}/watch/screening`);
  });

approveCmd
  .command("add")
  .argument("<item.json>", "{ title, short?, what, look: [..], media: [{ url, width? } | { run: { url, steps, show? } } | { path }, caption?], ask?: { question, choices }, project?, release? }; media paths are relative to the file")
  .description("lay out one finished item in Screening: a still is taken of each url, a run is recorded, files are copied into the workspace")
  .action(async (file: string) => {
    const { readNewItem, listItems, isWaiting, whereToSee } = await import("./approve/store.js");
    const { layOut } = await import("./approve/gate.js");
    const { readWindow } = await import("./ui/guard.js");
    const root = process.cwd();
    const { item: it, notes } = await layOut(root, readNewItem(file));
    // The first-time look runs on its own, after this command has answered.
    if (it.firstLook?.state === "pending") {
      const { spawn } = await import("node:child_process");
      const child = spawn(process.execPath, [...process.execArgv, process.argv[1], "screening", "look", it.id], { cwd: root, detached: true, stdio: "ignore", env: process.env });
      child.unref();
    }
    const n = listItems(root).filter(isWaiting).length;
    if (it.looksOff?.length) say(`✗ Laid out “${it.title}” [${it.id}], but it looks off, so the person won't see it yet.`);
    else say(`✓ Added “${it.title}” [${it.id}]. ${n} to look at in Screening at ${whereToSee(readWindow(root))}.`);
    for (const l of notes) say(`  ${l}`);
  });

approveCmd
  .command("look", { hidden: true })
  .argument("<id>", "the item")
  .description("the first-time look for one item (run by add, in the background)")
  .action(async (id: string) => {
    const { firstLook } = await import("./approve/gate.js");
    const f = await firstLook(process.cwd(), id);
    say(f ? (f.state === "read" ? `${f.unclear ? "Unclear to a first-time look" : "A first-time look"}: ${f.reading}` : `Not checked by a first-time look: ${"why" in f ? f.why : ""}`) : "No such item.");
  });

approveCmd
  .command("decisions")
  .option("--wait [seconds]", "wait until the person sends their decisions (default 600 s)")
  .option("--all", "every decision ever sent, not only the new ones")
  .description("what the person approved, what needs a change (their words), what they left for later")
  .action(async (opts: { wait?: string | boolean; all?: boolean }) => {
    const { describeDecisions, unreadSends, waitForSend, whereToSee } = await import("./approve/store.js");
    const { readWindow } = await import("./ui/guard.js");
    const root = process.cwd();
    const where = whereToSee(readWindow(root));
    if (opts.wait && !unreadSends(root).length) {
      const secs = typeof opts.wait === "string" && Number(opts.wait) > 0 ? Number(opts.wait) : 600;
      say(`▶ Waiting for the decisions (up to ${secs} s). They decide at ${where}.`);
      if (!(await waitForSend(root, secs))) { say("Nothing sent yet."); process.exitCode = 3; return; }
    }
    say(describeDecisions(root, { all: opts.all, where }));
  });

// ---------- Release review: every line of a release note screened before it ships ----------

const releaseCmd = program
  .command("release")
  .description("screen a release before it ships: one Screening item per line of its note");

releaseCmd
  .command("review")
  .argument("[version]", "the version in site/releases.json (default: the newest)")
  .option("--notes <file>", "the release notes file (default: site/releases.json here)")
  .description("one Screening item per line of the version's release note, each waiting for its still")
  .action(async (version: string | undefined, opts: { notes?: string }) => {
    const { notesFile, reviewRelease } = await import("./approve/release.js");
    const root = process.cwd();
    const r = reviewRelease(root, { file: notesFile(root, opts.notes), version });
    say(`▶ ${r.version} · Screening before release: ${r.lines} line${r.lines === 1 ? "" : "s"}${r.already.length ? `, ${r.already.length} laid out before` : ""}.`);
    for (const i of r.added) say(`  ○ ${i.title} — ${i.what}`);
    if (r.added.length) {
      say(`  Each waits for a still: lay it out with to_approve (or retake screening add), giving release "${r.version}" and the title exactly as here.`);
      say(`  The 2–3 lines that change a flow (something a person clicks through) also get a recorded run: { run: { url, steps, show } }, after the stills. Everything else stays a still.`);
    }
  });

releaseCmd
  .command("status")
  .argument("[version]", "the version (default: this package's version)")
  .option("--notes <file>", "the release notes file (default: site/releases.json here)")
  .option("--gate", "exit 1, with one sentence naming what is left, unless every line is kept (npm publish runs this)")
  .description("what of a release is kept in Screening, and what is left")
  .action(async (version: string | undefined, opts: { notes?: string; gate?: boolean }) => {
    const { notesFile, releaseStatus, statusLines, statusSentence } = await import("./approve/release.js");
    const root = process.cwd();
    let v = version;
    if (!v) { try { v = (JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as { version?: string }).version; } catch { /* below */ } }
    v ??= VERSION;
    const st = releaseStatus(root, { file: notesFile(root, opts.notes), version: v });
    if (opts.gate) { if (!st.ok) { process.stderr.write(statusSentence(st) + "\n"); process.exitCode = 1; } else say(statusSentence(st)); return; }
    for (const l of statusLines(st)) say(l);
    if (!st.ok) process.exitCode = 3;
  });

// ---------- Taste: taste memory in action ----------
// A plug-in: shaping a screen to the person's taste (taste.md and the workspace's design rules), and the score that
// shows whether it helps. Loaded only when `retake taste` is typed.

const tasteCmd = program
  .command("taste")
  .description("taste memory in action: reshape a screen an AI made to your taste, and see whether it helps")
  .action(() => { tasteCmd.outputHelp(); });

tasteCmd
  .command("shape")
  .argument("<screen>", "an HTML file, or the address of a live screen")
  .description("reshape a screen to your taste (taste.md and watch/design.md): the shaped screen next to it, and each change with the line of yours it came from")
  .action(async (screen: string) => {
    const { shapeScreen, shapeReport } = await import("./ext/taste-shape.js");
    const root = process.cwd();
    say(`▶ Shaping ${screen} with your taste. It takes a few minutes.`);
    const { picksText } = await import("./ext/taste-score.js");
    const r = await shapeScreen({ root, out: watchOut(root), input: screen, picks: picksText(watchOut(root)) });
    for (const l of shapeReport(r, (f) => { const x = path.relative(root, f); return x && !x.startsWith("..") ? x : f; })) say(l);
  });

tasteCmd
  .command("score")
  .option("-p, --port <port>", "the pick page's port", "4371")
  .option("--no-open", "don't open the pick page in the browser")
  .description("does shaping help? Eight everyday screens, each made plain and shaped with your taste; you keep one of each pair, and the round ends in one sentence")
  .action(async (opts: { port: string; open: boolean }) => {
    const { claudeAsk } = await import("./ext/taste-shape.js");
    const { listRounds, readPicks, readRound, scoreSentence, tally } = await import("./ext/taste-score.js");
    const { scoreServer } = await import("./ext/taste-page.js");
    const root = process.cwd(), out = watchOut(root), port = Number(opts.port);
    for (const n of listRounds(out)) { const s = scoreSentence(out, n); if (s) say(`Round ${n}: ${s}`); }
    const ask = claudeAsk();
    const last = listRounds(out).at(-1);
    const r = last ? readRound(out, last) : null;
    const { server, startRound } = scoreServer({ root, out, port, ask, log: say });
    await new Promise<void>((ok, no) => { server.once("error", no); server.listen(port, "127.0.0.1", () => ok()); });
    if (!r || tally(r, readPicks(out, r.round)).done) {
      if (!ask) throw new Error("shaping needs the claude CLI signed in on this machine (your own subscription, never a key)");
      say(`▶ Shaping round ${(last ?? 0) + 1}: the eight screens with your taste as it is now. The page shows them when they are ready.`);
      startRound();
    }
    const url = `http://127.0.0.1:${port}/`;
    say(`▶ Which would you keep? ${url} (Ctrl-C to stop)`);
    if (opts.open) openBrowser(url);
  });

program.parseAsync(process.argv).catch((e) => {
  process.stderr.write(`✗ ${(e as Error).message}\n`);
  process.exit(1);
});
