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

const fetching = new Map<BrowserPart, Promise<boolean>>();
/** Fetch one part without holding anything else up (the window's server keeps answering). One fetch at a time per part. */
export function installPart(part: BrowserPart): Promise<boolean> {
  const cli = playwrightCli();
  if (!cli) return Promise.resolve(false);
  let p = fetching.get(part);
  if (!p) {
    p = new Promise<boolean>((done) => {
      const child = spawn(process.execPath, [cli, ...installArgs(part)], { stdio: "ignore", env: process.env });
      child.once("error", () => done(false));
      child.once("exit", (code) => done(code === 0));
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
  install: (part: BrowserPart) => Promise<boolean>;
  say: (l: string) => void;
};

const couldNotFetch = (part: BrowserPart) => new Error(`Retake could not download ${part === "shell" ? "its browser" : PART_NAMES.full}. Check the internet connection and try again.`);

/** chromium.launch, but the part it needs is fetched first when it is missing, once,
    instead of stopping the take. */
export async function launchChromium(options?: LaunchOptions, how: { deps?: Partial<LaunchDeps> } = {}): Promise<Browser> {
  const d: LaunchDeps = {
    launch: async (o) => (await import("playwright")).chromium.launch(o),
    present: (part) => !!browserPart(part),
    install: installPart,
    say: (l) => process.stderr.write(l + "\n"),
    ...how.deps,
  };
  const part = partFor(options);
  // A browser channel (Chrome itself) is not Retake's to fetch.
  if (!options?.channel && !d.present(part)) {
    d.say(part === "shell" ? FIRST_DOWNLOAD : ONE_MORE_DOWNLOAD);
    if (!(await d.install(part))) throw couldNotFetch(part);
  }
  try {
    return await d.launch(options);
  } catch (e) {
    // On disk but not whole (a download cut short): fetched again, once.
    if (!missing(e) || options?.channel) throw e;
    if (!(await d.install(part))) throw couldNotFetch(part);
    return d.launch(options);
  }
}
