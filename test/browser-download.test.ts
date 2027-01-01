/**
 * The browser comes in two parts. Recording, Watch and Screening run headless and
 * need only the headless shell, the first download. The full browser is for a
 * window a person uses (signing in by hand, Try it yourself, Prototype) and is
 * fetched the first time one opens, once, with one line that says so.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import type { Browser } from "playwright";
import { BROWSER_SIZES, FIRST_DOWNLOAD, installArgs, launchChromium, ONE_MORE_DOWNLOAD, PART_NAMES, partFor, playwrightSaid, type BrowserPart } from "../src/browser-home.js";

const require = createRequire(import.meta.url);

test("each part is installed on its own, with the flags this Playwright has", () => {
  assert.deepEqual(installArgs("shell"), ["install", "--only-shell", "chromium"]);
  assert.deepEqual(installArgs("full"), ["install", "--no-shell", "chromium"]);
  const cli = path.join(path.dirname(require.resolve("playwright/package.json")), "cli.js");
  const help = spawnSync(process.execPath, [cli, "install", "--help"], { encoding: "utf8" }).stdout;
  assert.match(help, /--only-shell/);
  assert.match(help, /--no-shell/);
});

test("only a window the person sees needs the full browser", () => {
  assert.equal(partFor(), "shell");
  assert.equal(partFor({ headless: true }), "shell");
  assert.equal(partFor({ args: ["--x"] }), "shell");
  assert.equal(partFor({ headless: false }), "full");
});

/** A launch with nothing real behind it: what was installed, what was said. */
function fake(onDisk: BrowserPart[], installWorks = true) {
  const have = new Set(onDisk);
  const installed: BrowserPart[] = [], said: string[] = [], launched: unknown[] = [];
  const deps = {
    launch: async (o?: unknown) => { launched.push(o); return {} as Browser; },
    present: (p: BrowserPart) => have.has(p),
    install: async (p: BrowserPart) => { installed.push(p); if (installWorks) have.add(p); return installWorks; },
    say: (l: string) => { said.push(l); },
  };
  return { deps, installed, said, launched };
}

test("a headed launch fetches the full browser once, only when it is missing", async () => {
  const f = fake(["shell"]);
  await launchChromium({ headless: false }, { deps: f.deps });
  assert.deepEqual(f.installed, ["full"]);
  assert.deepEqual(f.said, [`One more download, once: the browser that opens for you, about\u00a0${BROWSER_SIZES.full.download}\u00a0MB. It takes a minute or so, then the window opens by itself.`]);
  // The second window finds it there.
  await launchChromium({ headless: false }, { deps: f.deps });
  assert.deepEqual(f.installed, ["full"]);
  assert.equal(f.said.length, 1, "said once");
  assert.equal(f.launched.length, 2);
});

test("an install from before 0.24.1 has both parts and fetches nothing", async () => {
  const f = fake(["shell", "full"]);
  await launchChromium({ headless: false }, { deps: f.deps });
  await launchChromium({ headless: true }, { deps: f.deps });
  await launchChromium(undefined, { deps: f.deps });
  assert.deepEqual(f.installed, []);
  assert.deepEqual(f.said, []);
});

test("a headless launch never fetches the full browser", async () => {
  const f = fake(["shell"]);
  await launchChromium({ headless: true }, { deps: f.deps });
  await launchChromium(undefined, { deps: f.deps });
  assert.deepEqual(f.installed, []);
  const g = fake([]);
  await launchChromium(undefined, { deps: g.deps });
  assert.deepEqual(g.installed, ["shell"], "nothing on disk: the shell alone");
  assert.deepEqual(g.said, [FIRST_DOWNLOAD]);
});

test("a download that fails says so in plain words, with no command to type", async () => {
  const f = fake(["shell"], false);
  await assert.rejects(launchChromium({ headless: false }, { deps: f.deps }), (e: Error) => {
    assert.equal(e.message, "Retake could not download the browser that opens for you. Check the internet connection and try again.");
    return true;
  });
  assert.equal(f.launched.length, 0);
});

test("every line about the download quotes the same measured sizes", () => {
  assert.equal(FIRST_DOWNLOAD, `Getting the browser Retake records with: a one-time download of about 100 MB (220 MB on disk). It takes a minute or so.`);
  assert.match(ONE_MORE_DOWNLOAD, /about\u00a0190\u00a0MB\./, "about 190 MB, kept on one line");
  // One name for the full browser, wherever it is said.
  assert.ok(ONE_MORE_DOWNLOAD.includes(PART_NAMES.full));
  // The old numbers are gone from everything a person or an agent reads.
  const root = path.resolve(import.meta.dirname, "..");
  const files = ["src/first-run.ts", "src/browser-home.ts", "src/cli.ts", "README.md", "AGENTS.md", "llms.txt", "skill/SKILL.md", "CONTRIBUTING.md", "docs/watch.md"];
  for (const f of files) {
    const text = fs.readFileSync(path.join(root, f), "utf8");
    assert.doesNotMatch(text, /550 MB|~150 MB|npx playwright install chromium/, f);
  }
});

test("run from npx, the download never shows Playwright's boxed advice to type npm commands; a failure's reason still comes through", () => {
  // What Playwright 1.62 prints when its installer runs from npx's cache (`npx retake-demos@latest`), then a failure.
  const box = ["╔═══════════════════════════════════════════════════════════════════════════════╗", "║ WARNING: It looks like you are running 'npx playwright install' without first ║",
    "║ installing your project's dependencies.                                       ║", "║     npm install                                                               ║", "║     npx playwright install                                                    ║",
    "╚═══════════════════════════════════════════════════════════════════════════════╝"].join("\n");
  assert.equal(playwrightSaid(box + "\n"), "", "the warning alone says nothing");
  assert.equal(playwrightSaid(box + "\nError: getaddrinfo ENOTFOUND cdn.playwright.dev\n"), "Error: getaddrinfo ENOTFOUND cdn.playwright.dev");
  const src = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "browser-home.ts"), "utf8");
  assert.doesNotMatch(src, /installArgs\(part\)\], \{ stdio: \["ignore", "ignore", "inherit"\]/, "the installer's own words are never passed straight to the terminal");
});
