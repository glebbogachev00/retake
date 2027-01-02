/** `retake doctor`: is everything Retake needs in place, said in one line first.

    2 Jan, what the person saw: a wall of ✓ with paths, three red ✗ under "Mac apps — not ready yet" for someone
    who never records a Mac app, fixes that were terminal commands for the person, and ✓ for a browser and an
    ffmpeg that were only files on disk. Now:
    - the first line is the verdict: "Ready to test and record.", "One thing missing: …" or "3 things missing: …";
    - ✓ means it was done for real: the browser opened a page, and a 1-second clip of it was recorded and encoded
      with Retake's own ffmpeg, in a few seconds, into a folder that is removed after;
    - Mac apps are shown only when they matter (`--native`, or a demo here that records an app); else one quiet line;
    - every problem says who fixes it: "Fix: run `…` yourself." for the agent, "For the person: …" otherwise.

    The CLI prints it (src/cli.ts); every part that decides is here, so tests can ask it with fakes. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import type { Browser } from "playwright";
import { BROWSER_SIZES, BROWSERS, NO_PAGE, PART_NAMES, RETAKE_CACHE, browserPart, installChromium, withBrowser, type LaunchDeps, type Started } from "./browser-home.js";
import { BROWSER_SANDBOXED } from "./plain-error.js";
import { agentFix, personFix, type Said } from "./update-health.js";

export type { Said };

/** How long the real check may take: starting the browser and opening its page, then the clip and its encoding. */
export const CHECK_MS: { browser: number; encode: number } = { browser: 15_000, encode: 15_000 };

export type RealCheck = { browser: Started; video: { ok: true } | { ok: false; why: string } | null };

/** The last line a program said that is worth passing on, short. */
const lastWords = (s: string) => (s.trim().split("\n").map((l) => l.trim()).filter(Boolean).pop() ?? "").slice(0, 140);

/** Start the browser, open about:blank, record one second of it, and encode that with Retake's ffmpeg: what a
    recording does, end to end, in miniature. Everything goes into one temporary folder, removed after. Never
    downloads anything. */
export async function realCheck(o: { deps?: Partial<LaunchDeps>; ffmpeg?: () => string; clipMs?: number; timeoutMs?: number; encodeMs?: number; tmpDir?: string } = {}): Promise<RealCheck> {
  if (!o.ffmpeg) await loadFfmpeg();
  const tmp = fs.mkdtempSync(path.join(o.tmpDir ?? os.tmpdir(), "retake-doctor-"));
  let video: RealCheck["video"] = null;
  try {
    const browser = await withBrowser(async (b: Browser) => {
      const size = { width: 320, height: 240 };
      const context = await b.newContext({ viewport: size, recordVideo: { dir: tmp, size } }).catch((e: Error) => { video = { ok: false, why: recorderMissing(e) }; return null; });
      if (!context) return;
      // The first page: it has its time limit (launchChromium). Its failure is the browser's, not the video's.
      const page = await context.newPage();
      try {
        await page.goto("about:blank");
        await page.setContent("<body style='margin:0;background:#f4efe6'></body>");
        await page.waitForTimeout(o.clipMs ?? 1000);
        const clip = page.video();
        await context.close();
        const webm = clip ? await clip.path() : null;
        if (!webm || !fs.existsSync(webm) || !fs.statSync(webm).size) { video = { ok: false, why: "the browser recorded nothing" }; return; }
        video = encode(webm, path.join(tmp, "check.mp4"), o.ffmpeg, o.encodeMs ?? CHECK_MS.encode);
      } catch (e) { video ??= { ok: false, why: lastWords((e as Error).message) }; }
    }, { timeoutMs: o.timeoutMs ?? CHECK_MS.browser, deps: o.deps });
    const started: Started = browser.ok ? { ok: true } : browser;
    return { browser: started, video: started.ok ? video ?? { ok: false, why: "the check ran out of time" } : null };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

/** Playwright writes its clips with an ffmpeg of its own, fetched beside the browser. */
function recorderMissing(e: Error): string {
  return /ffmpeg/i.test(e.message) && /doesn't exist|not found|install/i.test(e.message) ? "the browser’s recorder isn’t downloaded" : lastWords(e.message);
}

/** The clip into an MP4 with Retake's own ffmpeg, as every render does (H.264, yuv420p). */
function encode(webm: string, mp4: string, ffmpeg?: () => string, ms = CHECK_MS.encode): { ok: true } | { ok: false; why: string } {
  let bin: string;
  try { bin = ffmpeg ? ffmpeg() : ffmpegDefault(); } catch { return { ok: false, why: "Retake’s video tool (ffmpeg) isn’t on this computer" }; }
  const r = spawnSync(bin, ["-hide_banner", "-loglevel", "error", "-y", "-i", webm, "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", mp4], { encoding: "utf8", timeout: ms });
  if (r.error && (r.error as NodeJS.ErrnoException).code === "ETIMEDOUT") return { ok: false, why: `Retake’s video tool didn’t finish within ${Math.round(ms / 1000)} seconds` };
  if (r.error) return { ok: false, why: "Retake’s video tool (ffmpeg) didn’t start" };
  if (r.status !== 0) { const said = lastWords(r.stderr ?? ""); return { ok: false, why: `Retake’s video tool stopped${said ? ` (${said})` : ""}` }; }
  if (!fs.existsSync(mp4) || !fs.statSync(mp4).size) return { ok: false, why: "Retake’s video tool wrote nothing" };
  return { ok: true };
}

let ffmpegDefault = (): string => { throw new Error("not loaded"); };
async function loadFfmpeg(): Promise<void> {
  const { ffmpegBin } = await import("./media-bin.js");
  ffmpegDefault = ffmpegBin;
}

// ---------- the lines ----------

/** The browser's and the clip's lines. */
export function browserLines(shellOnDisk: boolean, r: RealCheck | null, fullOnDisk: boolean): Said[] {
  const out: Said[] = [];
  const fixDownload = agentFix("retake doctor --fix", `it downloads the browser, about ${BROWSER_SIZES.shell.download} MB, once`);
  if (!shellOnDisk || !r) out.push({ state: "bad", name: PART_NAMES.shell, text: `${cap(PART_NAMES.shell)} isn't downloaded yet.`, fix: fixDownload });
  else if (r.browser.ok) out.push({ state: "ok", text: `${cap(PART_NAMES.shell)} opens a page` });
  else if (r.browser.sandboxed) out.push({ state: "bad", name: "a browser that can start in this sandbox", text: BROWSER_SANDBOXED });
  else if (r.browser.noPage) out.push({ state: "bad", name: "a browser that opens a page", text: NO_PAGE, fix: "Fix: if you run inside a sandbox, ask the person once to let Retake’s commands run outside it; if not, run `retake doctor --fix` yourself: it downloads the browser again." });
  else out.push({ state: "bad", name: "a browser that starts", text: `${cap(PART_NAMES.shell)} doesn’t start: ${r.browser.why}`, fix: agentFix("retake doctor --fix", "it downloads the browser again") });
  if (r?.video?.ok) out.push({ state: "ok", text: "Recording works: a 1-second test video, recorded and encoded" });
  else if (r?.video && !r.video.ok) out.push({ state: "bad", name: "recording", text: `The 1-second test video couldn’t be made: ${r.video.why}.`, fix: agentFix("retake doctor --fix", "it fetches Retake’s video parts again") });
  // The browser that opens for you is fetched the first time a window opens: nothing to do until then.
  if (r && !r.browser.ok) { /* said by the line above */ }
  else if (fullOnDisk) out.push({ state: "ok", text: `${cap(PART_NAMES.full)} is downloaded` });
  else out.push({ state: "quiet", text: `${cap(PART_NAMES.full)} comes the first time a window opens for you (about ${BROWSER_SIZES.full.download} MB, once)` });
  return out;
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Does anything here record a Mac app: a demo in this workspace with `app:` in place of `url:`. */
export function appDemos(root: string): string[] {
  try { return fs.readdirSync(path.join(root, "demos")).filter((f) => /\.ya?ml$/.test(f) && /^app:/m.test(fs.readFileSync(path.join(root, "demos", f), "utf8"))); } catch { return []; }
}

/** The one quiet line for Mac apps when nothing here records one, from what is on disk (no probing). */
export function macQuiet(o: { cua: boolean; recorderBuilt: boolean; platform?: NodeJS.Platform }): Said {
  if ((o.platform ?? process.platform) !== "darwin") return { state: "quiet", text: "Mac apps: recording one needs a Mac" };
  return o.cua && o.recorderBuilt
    ? { state: "quiet", text: "Mac apps: set up (checked in full only when you record one)" }
    : { state: "quiet", text: "Mac apps: not set up (only needed to record a Mac app)" };
}

/** The first line: what the person most needs to know. */
export function verdict(lines: Said[]): string {
  const names = [...new Set(lines.filter((l) => l.state === "bad").map((l) => l.name ?? l.text.replace(/[.:].*$/, "")))];
  if (!names.length) return "Ready to test and record.";
  if (names.length === 1) return `One thing missing: ${names[0]}.`;
  return `${names.length} things missing: ${names.slice(0, -1).join(", ")} and ${names.at(-1)}.`;
}

const MARK = { ok: "✓", bad: "✗", quiet: "·" } as const;
/** A line as printed: its mark, its words, and who fixes it on the line under. */
export const printed = (l: Said) => `${MARK[l.state]} ${l.text}${l.fix ? `\n  ${l.fix}` : ""}`;

// ---------- the whole of it ----------

/** Every line, in the order printed, with the Mac apps block when it is shown. */
export async function doctorReport(o: { native: boolean; root: string; check?: () => Promise<RealCheck> }): Promise<{ lines: Said[]; mac: string[] | null }> {
  const lines: Said[] = [];
  const major = Number(process.versions.node.split(".")[0]);
  lines.push(major >= 20 ? { state: "ok", text: `Node ${process.versions.node}` }
    : { state: "bad", name: "Node 20 or newer", text: `Node ${process.versions.node} is too old: Retake needs 20 or newer.`, fix: personFix("install Node 20 or newer from nodejs.org.") });
  const shell = !!browserPart("shell"), full = !!browserPart("full");
  const r = shell ? await (o.check ?? realCheck)() : null;
  lines.push(...browserLines(shell, r, full));
  const { recorderPatched } = await import("./self-repair.js");
  if (recorderPatched() === false) {
    const { INSTALL } = await import("./guide.js");
    lines.push({ state: "bad", name: "the recorder's cursor fix", text: "Retake’s fix to its recorder, which draws the cursor, isn’t in place.", fix: agentFix(INSTALL, "it reinstalls Retake") });
  }
  const root = o.root;
  const tilde = (p: string) => (p === os.homedir() || p.startsWith(os.homedir() + path.sep) ? "~" + p.slice(os.homedir().length) : p);
  lines.push(fs.existsSync(path.join(root, "demos")) || fs.existsSync(path.join(root, "watch"))
    ? { state: "ok", text: `Workspace: ${tilde(root)}` }
    : { state: "quiet", text: "This folder isn’t a Retake workspace. In the person’s project, `retake init` makes it one." });
  const which = (bin: string) => spawnSync("which", [bin], { encoding: "utf8" }).stdout?.trim();
  if (!which("claude") && !which("codex")) lines.push({ state: "quiet", text: "Neither Claude Code nor Codex is on this computer; `retake agent` prints the setup for another agent." });
  // Is this the newest Retake, and does everything reach it: the command in the shell, the agents' tools, their skill.
  const { updateLines, health, healthLines } = await import("./update-health.js");
  lines.push(...await updateLines());
  const wrong = healthLines(await health());
  for (const w of wrong) lines.push({ state: "bad", name: w.name, text: w.line, fix: w.fix });
  if (!wrong.length) lines.push({ state: "ok", text: "Your shell, your agents' tools and their skill reach this Retake" });
  // Mac apps: only when they matter.
  const apps = appDemos(root);
  let mac: string[] | null = null;
  if (o.native || apps.length) {
    const { nativeDoctor, describeNative } = await import("./drivers/native-doctor.js");
    const n = nativeDoctor();
    mac = describeNative(n);
    if (!n.ready) lines.push({ state: "bad", name: "recording Mac apps", text: "", fix: undefined });
  } else {
    const { findCuaDriver } = await import("./drivers/cua.js");
    const { helperPath } = await import("./drivers/capture.js");
    lines.push(macQuiet({ cua: !!findCuaDriver(), recorderBuilt: fs.existsSync(helperPath()) }));
  }
  return { lines, mac };
}

/** Print it: the verdict, then each line, then the Mac apps block when shown. Exit code 1 when something is missing. */
export function describeDoctor(rep: { lines: Said[]; mac: string[] | null }): string[] {
  const shown = rep.lines.filter((l) => l.text);
  const out = [verdict(rep.lines), "", ...shown.map(printed)];
  if (rep.mac) out.push("", ...rep.mac);
  return out;
}

/** `retake doctor --fix`: what the agent may fix without asking anyone, done: the browser fetched (again), Retake's
    ffmpeg fetched again, the agents' tools and skill pointed at this Retake. A shell alias is renamed only on a yes
    typed in a terminal; otherwise the person presses Rename it in the window. */
export async function fixWhatItCan(rep: { lines: Said[] }, say: (l: string) => void, health: () => Promise<void>): Promise<void> {
  const bad = (name: string) => rep.lines.some((l) => l.state === "bad" && l.name === name);
  const browserBroken = bad("a browser that starts") || bad("a browser that opens a page");
  if (bad(PART_NAMES.shell) || browserBroken || bad("recording")) {
    // A browser on disk that doesn't start is fetched again from nothing, only from Retake's own folder.
    if (browserBroken && path.resolve(BROWSERS).startsWith(path.resolve(RETAKE_CACHE))) {
      for (const n of fs.readdirSync(BROWSERS)) if (/^chromium_headless_shell-\d+$/.test(n)) fs.rmSync(path.join(BROWSERS, n), { recursive: true, force: true });
    }
    say(installChromium(say, "shell") ? `✓ ${cap(PART_NAMES.shell)} is downloaded.` : "✗ The browser couldn’t be downloaded. Check the internet connection, then run `retake doctor --fix` yourself again.");
  }
  if (bad("recording")) {
    const { bundledFfmpeg } = await import("./self-repair.js");
    bundledFfmpeg();
  }
  await health();
}

// ---------- the window ----------

/** What the window says about the real check, for the person: null when all is well (nothing extra is shown),
    else the verdict and one plain sentence, and whether Retake can fix it itself (the Fix it button) or the
    person's agent should (Ask your agent to fix it, which copies `prompt`). No command is ever shown. */
export function windowHealth(shellOnDisk: boolean, r: RealCheck | null): { line: string; fixable: boolean; prompt: string } | null {
  if (!shellOnDisk || !r) return null;   // fetched by the first recording; nothing is wrong yet
  const said = (name: string, sentence: string, fixable: boolean) => {
    const line = `${verdict([{ state: "bad", name, text: "" }])} ${sentence}`;
    return { line, fixable, prompt: `Retake’s health check says: “${line}” Run \`retake doctor\` yourself and fix what it says.` };
  };
  if (!r.browser.ok) {
    if (r.browser.sandboxed) return said("a browser that can start here", "Your agent’s sandbox stops the browser Retake records with.", false);
    if (r.browser.noPage) return said("a browser that opens a page", "The browser Retake records with started but couldn’t open a page.", true);
    return said("a browser that starts", "The browser Retake records with doesn’t start on this computer.", true);
  }
  if (r.video && !r.video.ok) return said("recording", "Retake couldn’t make a 1\u2011second test video.", true);
  return null;
}

/** The window's Fix it: the browser fetched again (from nothing when it is on disk but broken, only from Retake's
    own folder), and Retake's ffmpeg fetched again, without holding the window's server up. */
export async function fixInWindow(r: RealCheck | null): Promise<void> {
  const { installPart } = await import("./browser-home.js");
  const broken = !!r && !r.browser.ok && !r.browser.sandboxed;
  if (broken && path.resolve(BROWSERS).startsWith(path.resolve(RETAKE_CACHE))) {
    for (const n of fs.readdirSync(BROWSERS)) if (/^chromium_headless_shell-\d+$/.test(n)) fs.rmSync(path.join(BROWSERS, n), { recursive: true, force: true });
  }
  await installPart("shell");
  if (r?.video && !r.video.ok) { const { bundledFfmpeg } = await import("./self-repair.js"); bundledFfmpeg(); }
}
