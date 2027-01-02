/** Retake's browser lives in Retake's own folder.

    Playwright keeps one browser cache for every project on the machine, and
    any project's `playwright install` sweeps out the browsers it decides
    nobody uses — Retake's included. Recording then stopped with "run npx
    playwright install", for a reason the person never caused and could not
    see. So Retake keeps its browser where no other project looks, and fetches
    it again by itself if it is ever missing.

    It comes in two parts, fetched when each is first needed. Everything
    Retake does on its own (recording, Watch, Screening's pictures) runs
    headless, and that needs only the headless shell: the first download. The
    full browser is only for a window a person uses, such as signing in by
    hand, so it is fetched the first time one opens. Installs from before 0.24.1
    already hold both, and nothing is fetched again.

    Import this module before anything that loads playwright: Playwright reads
    where its browsers are once, when it loads. An explicit
    PLAYWRIGHT_BROWSERS_PATH (CI sets one) is left alone. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import type { Browser, LaunchOptions } from "playwright";
import { BROWSER_SANDBOXED, browserSandboxed, plainError } from "./plain-error.js";

function cacheHome(): string {
  if (process.platform === "darwin") return path.join(os.homedir(), "Library", "Caches");
  if (process.platform === "win32") return process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  return process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache");
}

/** Retake's own cache folder: the browser, and the voice samples fetched on first use. */
export const RETAKE_CACHE = process.env.RETAKE_CACHE_DIR || path.join(cacheHome(), "retake");
export const BROWSERS = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(cacheHome(), "retake", "browsers");
process.env.PLAYWRIGHT_BROWSERS_PATH = BROWSERS;

const require = createRequire(import.meta.url);

/** The two parts of the browser. `shell`: the headless shell every unattended
    launch uses. `full`: the browser with a window, for the person. */
export type BrowserPart = "shell" | "full";

/** What each part costs, in MB, measured on macOS (Apple silicon) with
    Playwright 1.62.1 / Chrome 151 in a fresh folder: the shell downloads 99 MB
    and takes 217 MB on disk, with ffmpeg (1 MB, 3 MB) beside it; the full
    browser downloads 187 MB and takes 376 MB. Every message quotes these. */
export const BROWSER_SIZES = { shell: { download: 100, disk: 220 }, full: { download: 190, disk: 380 } } as const;

/** Said once, before the first download. It names the part, so "one more download" later, for the browser that
    opens for you, does not read as a broken promise. */
export const FIRST_DOWNLOAD = `Getting the browser Retake records with: a one-time download of about ${BROWSER_SIZES.shell.download} MB (${BROWSER_SIZES.shell.disk} MB on disk). It takes a minute or so.`;

/** Said once, the first time a window the person uses opens (signing in by hand, Try it
    yourself, Prototype's own window): one name for it everywhere, and the size never breaks
    across two lines. */
export const ONE_MORE_DOWNLOAD = `One more download, once: the browser that opens for you, about\u00a0${BROWSER_SIZES.full.download}\u00a0MB. It takes a minute or so, then the window opens by itself.`;

/** What each part is called by the person reading doctor. */
export const PART_NAMES: Record<BrowserPart, string> = { shell: "the browser Retake records with", full: "the browser that opens for you" };

/** Playwright's install, for one part only. */
export const installArgs = (part: BrowserPart) => ["install", part === "shell" ? "--only-shell" : "--no-shell", "chromium"];

function playwrightCli(): string | null {
  try { return path.join(path.dirname(require.resolve("playwright/package.json")), "cli.js"); } catch { return null; }
}

/** Playwright's own list of where each browser lives, from the copy Retake runs. */
function registry(): { findExecutable(name: string): { executablePath(): string | undefined } | undefined } | null {
  try {
    const fromPlaywright = createRequire(require.resolve("playwright/package.json"));
    return (fromPlaywright("playwright-core/lib/coreBundle") as { registry: { registry: ReturnType<typeof registry> } }).registry.registry;
  } catch { return null; }
}

/** Where a part's program is, if it is on disk. */
export function browserPart(part: BrowserPart): string | null {
  try {
    const p = registry()?.findExecutable(part === "shell" ? "chromium-headless-shell" : "chromium")?.executablePath();
    if (p) return fs.existsSync(p) ? p : null;
  } catch { /* the list below */ }
  if (part === "shell") return null;
  try {
    const { chromium } = require("playwright") as typeof import("playwright");
    const p = chromium.executablePath();
    return fs.existsSync(p) ? p : null;
  } catch { return null; }
}

/** What Playwright's installer said that is worth passing on: its reason when it failed. Its boxed
    advice is for its own users — run from npx's cache (`npx retake-demos@latest`) it warns that
    `npx playwright install` was run "without first installing your project's dependencies" and lists
    npm commands to type, none of which a person using Retake should run. */
export function playwrightSaid(stderr: string): string {
  return stderr.split("\n").filter((l) => !/^\s*[╔║╚]/.test(l)).map((l) => l.trim()).filter(Boolean).join("\n");
}

/** Fetch one part and wait for it (the terminal: install, the first run). Playwright's own words are
    passed on only when it fails, without its boxed advice. */
export function installChromium(say: (l: string) => void = (l) => process.stderr.write(l + "\n"), part: BrowserPart = "shell"): boolean {
  const cli = playwrightCli();
  if (!cli) return false;
  say(part === "shell" ? FIRST_DOWNLOAD : ONE_MORE_DOWNLOAD);
  const r = spawnSync(process.execPath, [cli, ...installArgs(part)], { stdio: ["ignore", "ignore", "pipe"], encoding: "utf8", env: process.env });
  if (r.status !== 0) { const why = playwrightSaid(r.stderr ?? ""); if (why) process.stderr.write(why + "\n"); }
  return r.status === 0;
}

/** A download going on, as any process can read it: which process runs Playwright's installer (its own process
    group, so stopping it stops the downloader it forks too), when it started, the size Playwright gave for the
    browser, its own temporary folder (where the download lands before it is unpacked) and how far it said it got.
    Written beside the browsers by the process that fetches, read by the window's server, which is often another. */
export type Fetching = { part: BrowserPart; pid: number; startedAt: string; total: number | null; said: number; tmp: string; stopped?: true };

const statusFile = (part: BrowserPart, dir = BROWSERS) => path.join(dir, `.fetching-${part}.json`);
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; } };
function readFetching(part: BrowserPart, dir = BROWSERS): Fetching | null {
  try { return JSON.parse(fs.readFileSync(statusFile(part, dir), "utf8")) as Fetching; } catch { return null; }
}
/** Written by the process that fetches (and by tests, in a folder of their own). */
export const writeFetching = (f: Fetching, dir = BROWSERS) => { try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(statusFile(f.part, dir), JSON.stringify(f)); } catch { /* the download goes on without its line */ } };
const dropFetching = (part: BrowserPart, dir = BROWSERS) => { try { fs.rmSync(statusFile(part, dir), { force: true }); } catch { /* gone */ } };

/** The size of the largest file in a folder, one level down (the download, in Playwright's own folder inside it). */
function biggestFile(dir: string): number {
  let most = 0;
  const walk = (d: string, depth: number) => {
    let names: fs.Dirent[] = [];
    try { names = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const n of names) {
      const p = path.join(d, n.name);
      if (n.isDirectory() && depth < 2) walk(p, depth + 1);
      else if (n.isFile()) { try { most = Math.max(most, fs.statSync(p).size); } catch { /* moved */ } }
    }
  };
  walk(dir, 0);
  return most;
}

/** How far a download of this part is, for the line that says it: null when none is going on. `percent` is the bytes
    on disk against the size Playwright gave (never more than 99 until it is in place), else the last step its
    installer printed; `placing` once it is downloaded and being unpacked. */
export function fetchProgress(part: BrowserPart = "full", dir = BROWSERS): { percent: number; placing: boolean } | null {
  const f = readFetching(part, dir);
  if (!f || f.stopped) return null;
  if (!alive(f.pid)) { dropFetching(part, dir); return null; }
  const got = f.total ? Math.min(1, biggestFile(f.tmp) / f.total) : 0;
  const percent = Math.max(f.said, Math.floor(got * 100));
  return { percent: Math.min(99, percent), placing: f.said >= 100 || got >= 1 };
}

/** Said when the person stops the download: nothing is lost, and it comes again the next time. */
export const FETCH_STOPPED = "Stopped. The download starts again the next time a window opens for you.";
/** A launch that did not happen because the person stopped the download. */
export class FetchStopped extends Error { constructor() { super(FETCH_STOPPED); this.name = "FetchStopped"; } }

/** Stop a download of this part that is going on, whichever process started it: its installer and the downloader
    it forked are stopped together, and what they left half done goes (the folder it was unpacking into, the partial
    download), so the next window fetches it again from the start. False when none was going on. */
export function stopFetch(part: BrowserPart = "full", dir = BROWSERS): boolean {
  const f = readFetching(part, dir);
  if (!f || f.stopped || !alive(f.pid)) { if (f && !f.stopped) dropFetching(part, dir); return false; }
  writeFetching({ ...f, stopped: true }, dir);
  try { process.kill(-f.pid, "SIGTERM"); } catch { try { process.kill(f.pid, "SIGTERM"); } catch { /* already gone */ } }
  return true;
}

/** What a stopped download leaves behind: its temporary folder, and a browser folder it never finished (Playwright
    writes INSTALLATION_COMPLETE last). A whole browser is never touched. */
export function tidyStopped(f: Pick<Fetching, "part" | "tmp">, dir = BROWSERS): void {
  try { fs.rmSync(f.tmp, { recursive: true, force: true }); } catch { /* gone */ }
  const mine = f.part === "shell" ? /^chromium_headless_shell-\d+$/ : /^chromium-\d+$/;
  let names: string[] = [];
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const n of names) {
    const d = path.join(dir, n);
    if ((mine.test(n) || /^ffmpeg-\d+$/.test(n)) && !fs.existsSync(path.join(d, "INSTALLATION_COMPLETE"))) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* in use */ } }
  }
}

/** One line of Playwright's installer, into how far the download is. Its steps ("|■■■■      |  40% of 187.2 MiB",
    one a tenth, when its output is not a terminal) are for each file it fetches; the browser is the largest, so a
    small one beside it (FFmpeg, a megabyte) never sets the size or moves the line back. True when it moved. */
export function installerSaid(f: Pick<Fetching, "total" | "said">, line: string): boolean {
  const m = /(\d+)% of ([\d.]+) MiB/.exec(line);
  if (!m) return false;
  const total = Math.round(Number(m[2]) * 1024 * 1024);
  if (f.total && total < f.total * 0.5) return false;
  if (!f.total || total > f.total * 1.5) { f.total = total; f.said = 0; }
  f.said = Math.max(f.said, Number(m[1]));
  return true;
}

const fetching = new Map<BrowserPart, Promise<boolean | "stopped">>();
/** Fetch one part without holding anything else up (the window's server keeps answering). One fetch at a time per
    part. How far it is, is written where any process can read it (fetchProgress), and it can be stopped from any
    (stopFetch): then this answers "stopped", having tidied what it left. */
export function installPart(part: BrowserPart): Promise<boolean | "stopped"> {
  const cli = playwrightCli();
  if (!cli) return Promise.resolve(false);
  let p = fetching.get(part);
  if (!p) {
    p = new Promise<boolean | "stopped">((done) => {
      // Its own temporary folder, so a stopped download leaves nothing in the system's.
      const tmp = path.join(BROWSERS, `.tmp-${part}-${process.pid}`);
      try { fs.mkdirSync(tmp, { recursive: true }); } catch { /* Playwright says so */ }
      const child = spawn(process.execPath, [cli, ...installArgs(part)], { stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, TMPDIR: tmp }, detached: true });
      const f: Fetching = { part, pid: child.pid ?? 0, startedAt: new Date().toISOString(), total: null, said: 0, tmp };
      if (child.pid) writeFetching(f);
      // Playwright's own steps, when its output is not a terminal: "|■■■■      |  40% of 187.2 MiB", a line each tenth.
      // The largest download it names is the browser (FFmpeg beside it is a megabyte).
      let buf = "";
      child.stdout?.on("data", (c: Buffer) => {
        buf += c.toString();
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const moved = installerSaid(f, buf.slice(0, i));
          buf = buf.slice(i + 1);
          if (moved && !readFetching(part)?.stopped) writeFetching(f);
        }
      });
      const end = (ok: boolean) => {
        const stopped = !!readFetching(part)?.stopped;
        if (stopped) tidyStopped(f); else { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* gone */ } }
        dropFetching(part);
        done(stopped ? "stopped" : ok);
      };
      child.once("error", () => end(false));
      child.once("exit", (code) => end(code === 0));
    }).finally(() => fetching.delete(part));
    fetching.set(part, p);
  }
  return p;
}

/** The part a launch needs: a window the person sees needs the full browser. */
export const partFor = (options?: LaunchOptions): BrowserPart => (options?.headless === false ? "full" : "shell");

const missing = (e: unknown) => /Executable doesn't exist|playwright install/i.test(String((e as Error)?.message ?? e));

export type LaunchDeps = {
  launch: (options?: LaunchOptions) => Promise<Browser>;
  present: (part: BrowserPart) => boolean;
  install: (part: BrowserPart) => Promise<boolean | "stopped">;
  say: (l: string) => void;
  /** Is this process inside a sandbox (an agent's)? Asked only when the first page never opened. */
  sandboxed: () => boolean;
  /** How long the browser's first page may take to open. */
  firstPageMs: number;
};

const couldNotFetch = (part: BrowserPart) => new Error(`Retake could not download ${part === "shell" ? "its browser" : PART_NAMES.full}. Check the internet connection and try again.`);

/** How long opening the browser's first page may take before Retake stops waiting (2 Jan: under a stricter sandbox
    the browser started and `newPage` never answered, so a command hung for good). Far more than it takes: a page
    opens in well under a second, and in a few seconds on a busy Mac. */
export const FIRST_PAGE_MS = 20_000;

/** The browser came up but its first page never opened, and no sandbox was found to blame. */
export const NO_PAGE = "The browser started but couldn’t open a page.";
export class BrowserNoPage extends Error {
  constructor() { super(NO_PAGE); this.name = "BrowserNoPage"; }
}

/** Is this process inside a macOS sandbox? Codex says so (CODEX_SANDBOX). Otherwise macOS refuses a sandbox inside
    a sandbox, so a process that may not apply the most open profile there is is inside one (measured 2 Jan:
    sandbox-exec exits 71, "sandbox_apply: Operation not permitted", under any profile; 0 outside). */
export function inSandbox(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.CODEX_SANDBOX) return true;
  if (process.platform !== "darwin" || !fs.existsSync("/usr/bin/sandbox-exec")) return false;
  const r = spawnSync("/usr/bin/sandbox-exec", ["-p", "(version 1)(allow default)", "/usr/bin/true"], { encoding: "utf8", timeout: 5000 });
  return r.status !== 0 && /sandbox_apply|Operation not permitted/i.test(r.stderr ?? "");
}

/** The browser's first page, given a time limit: every way Retake opens one (browser.newPage, or newContext then
    its newPage) runs out after `ms` instead of hanging, closes the browser, and says why in the plain sentence:
    the sandbox's when one is found, else NO_PAGE. Once a page has opened the browser works, and later pages are
    left alone. */
export function limitFirstPage(b: Browser, ms: number, sandboxed: () => boolean): Browser {
  let opened = false;
  const LATE = Symbol("late");
  const timed = async <T>(opening: Promise<T>): Promise<T> => {
    if (opened) return opening;
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<typeof LATE>((done) => { timer = setTimeout(() => done(LATE), ms); });
    try {
      const r = await Promise.race([opening, late]);
      if (r === LATE) {
        opening.catch(() => {});
        await Promise.race([b.close().catch(() => {}), new Promise((d) => setTimeout(d, 5000).unref?.())]);
        throw sandboxed() ? new BrowserSandboxed() : new BrowserNoPage();
      }
      opened = true;
      return r as T;
    } finally { clearTimeout(timer); }
  };
  if (typeof b.newPage === "function") { const newPage = b.newPage.bind(b); b.newPage = (o) => timed(newPage(o)); }
  if (typeof b.newContext === "function") {
    const newContext = b.newContext.bind(b);
    b.newContext = async (o) => {
      const c = await newContext(o);
      const page = c.newPage.bind(c);
      c.newPage = () => timed(page());
      return c;
    };
  }
  return b;
}

/** chromium.launch, but the part it needs is fetched first when it is missing, once,
    instead of stopping the take, and its first page has a time limit (limitFirstPage). */
export async function launchChromium(options?: LaunchOptions, how: { deps?: Partial<LaunchDeps> } = {}): Promise<Browser> {
  const d: LaunchDeps = {
    launch: async (o) => (await import("playwright")).chromium.launch(o),
    present: (part) => !!browserPart(part),
    install: installPart,
    say: (l) => process.stderr.write(l + "\n"),
    sandboxed: () => inSandbox(),
    firstPageMs: Number(process.env.RETAKE_FIRST_PAGE_MS) || FIRST_PAGE_MS,
    ...how.deps,
  };
  const part = partFor(options);
  // A browser channel (Chrome itself) is not Retake's to fetch.
  // Stopped by the person: no window this time, and it is fetched again the next time one opens.
  const fetched = async () => { const r = await d.install(part); if (r === "stopped") throw new FetchStopped(); if (!r) throw couldNotFetch(part); };
  if (!options?.channel && !d.present(part)) {
    d.say(part === "shell" ? FIRST_DOWNLOAD : ONE_MORE_DOWNLOAD);
    await fetched();
  }
  const limited = (b: Browser) => limitFirstPage(b, d.firstPageMs, d.sandboxed);
  try {
    return limited(await d.launch(options).catch(sandboxed));
  } catch (e) {
    // On disk but not whole (a download cut short): fetched again, once.
    if (!missing(e) || options?.channel) throw e;
    await fetched();
    return limited(await d.launch(options).catch(sandboxed));
  }
}

/** The browser stopped as it started because the agent's sandbox blocks it (Codex's on a Mac): every command and
    tool says it in the one plain sentence, never Playwright's stack. Inside Codex's sandbox (it sets CODEX_SANDBOX)
    a browser that closes as it starts is read the same way, whatever Chromium managed to say. */
function sandboxed(e: unknown): never {
  const m = String((e as Error)?.message ?? e);
  if (browserSandboxed(m) || (process.env.CODEX_SANDBOX && !missing(e) && /has been closed|Browser closed|process did exit/i.test(m))) throw new BrowserSandboxed();
  throw e;
}

/** The agent's sandbox stopped the browser. Its message is the sentence a person and an agent read. */
export class BrowserSandboxed extends Error {
  constructor() { super(BROWSER_SANDBOXED); this.name = "BrowserSandboxed"; }
}

/** Does the browser Retake records with really start here: launched, about:blank opened, closed, within a few
    seconds. `retake doctor` asks this instead of trusting that the file is on disk (2 Jan: doctor said ✓ inside an
    agent's sandbox where the browser could not start). Never downloads: call it only when the part is on disk. */
export async function browserStarts(o: { timeoutMs?: number; deps?: Partial<LaunchDeps> } = {}): Promise<{ ok: true } | { ok: false; sandboxed: boolean; why: string }> {
  const r = await withBrowser(async (b) => { const page = await b.newPage(); await page.goto("about:blank"); }, o);
  return r.ok ? { ok: true } : r;
}

export type Started = { ok: true } | { ok: false; sandboxed: boolean; noPage?: boolean; why: string };

/** Start the headless browser, hand it to `use` once it is up, and close it whatever happens, within `timeoutMs`
    for starting and the first page. What went wrong is said plainly: the sandbox's sentence, NO_PAGE, or the
    browser's own words made plain. An error thrown by `use` after the first page opened is passed on as it is. */
export async function withBrowser<T>(use: (b: Browser) => Promise<T>, o: { timeoutMs?: number; deps?: Partial<LaunchDeps> } = {}): Promise<Started & { value?: T }> {
  const ms = o.timeoutMs ?? 15_000;
  const isSandboxed = o.deps?.sandboxed ?? (() => inSandbox());
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<"late">((done) => { timer = setTimeout(() => done("late"), ms + 2000); });
  const launching = launchChromium({ headless: true, timeout: ms }, { deps: { install: async () => false, say: () => {}, firstPageMs: ms, sandboxed: isSandboxed, ...o.deps } });
  let value: T | undefined;
  let r: "done" | "late" | Error;
  try { r = await Promise.race([launching.then(async (b) => { value = await use(b); return "done" as const; }), late]); } catch (e) { r = e as Error; }
  clearTimeout(timer);
  // Closed whatever happened; a browser that never answers is not waited for.
  launching.then((b) => Promise.race([b.close(), new Promise((d) => setTimeout(d, 5000).unref?.())])).catch(() => {});
  if (r === "done") return { ok: true, value };
  if (r === "late") { const sb = isSandboxed(); return { ok: false, sandboxed: sb, noPage: !sb, why: sb ? BROWSER_SANDBOXED : NO_PAGE }; }
  if (r instanceof BrowserNoPage) return { ok: false, sandboxed: false, noPage: true, why: NO_PAGE };
  const sb = r instanceof BrowserSandboxed || browserSandboxed(r.message);
  return { ok: false, sandboxed: sb, why: sb ? BROWSER_SANDBOXED : plainError(r.message) };
}
