#!/usr/bin/env node
/**
 * A Retake window for looking at its Prototype tab with real content. Nothing of anyone's own workspace is
 * written: a new workspace in a temporary folder gets
 *
 *   - this checkout's prototype files (prototype/*.json), copied as they are;
 *   - a COPY of this checkout's taste.md (the real one is never written: a try's pick or notes land in the copy)
 *     and of docs/design.md, whose "Picks so far" say what was kept of a version;
 *   - Larkspur (test/fixtures/larkspur, a made-up room-booking app) as its Watch project, run once,
 *     so the screen the versions are of has something on it when they are tried.
 *
 *   node scripts/prototype-tab-sample.mjs              → http://localhost:4341/prototype
 *   PORT=4342 node scripts/prototype-tab-sample.mjs
 *   EMPTY=1 node scripts/prototype-tab-sample.mjs      no prototype files and no taste: the page with nothing yet
 *
 * Ctrl-C stops the window. The workspace stays in the printed folder.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT || 4341);
if (PORT === 4310) { process.stderr.write("4310 is the window you use every day: pick another PORT.\n"); process.exit(1); }
const say = (l) => process.stdout.write(`sample: ${l}\n`);
const TSX = path.join(REPO, "node_modules", ".bin", "tsx");
const CLI = path.join(REPO, "src", "cli.ts");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-prototype-tab-"));
if (process.env.EMPTY !== "1") {
  fs.mkdirSync(path.join(root, "prototype"));
  for (const f of fs.readdirSync(path.join(REPO, "prototype")).filter((x) => x.endsWith(".json"))) {
    // Copied with their own dates, so the newest file is still the newest.
    const src = path.join(REPO, "prototype", f), dst = path.join(root, "prototype", f);
    fs.copyFileSync(src, dst);
    const st = fs.statSync(src);
    fs.utimesSync(dst, st.atime, st.mtime);
  }
  if (fs.existsSync(path.join(REPO, "taste.md"))) fs.copyFileSync(path.join(REPO, "taste.md"), path.join(root, "taste.md"));
  // The picks recorded in the design rules ("Kept from the camera: its left side"), read with the taste.
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.copyFileSync(path.join(REPO, "docs", "design.md"), path.join(root, "docs", "design.md"));
}

const { serveLarkspur } = await import(path.join(REPO, "test", "fixtures", "larkspur", "serve.mjs"));
const app = await serveLarkspur(0);
say(`Larkspur → ${app.url}`);
const proj = path.join(root, "watch", "larkspur");
fs.mkdirSync(proj, { recursive: true });
const FIX = path.join(REPO, "test", "fixtures", "larkspur", "watch");
for (const f of fs.readdirSync(FIX)) fs.copyFileSync(path.join(FIX, f), path.join(proj, f));
fs.writeFileSync(path.join(proj, "project.json"), JSON.stringify({ name: "Larkspur" }, null, 2));

// The run shows in no window (port 9 has nothing listening), and no model looks at anything.
const env = { ...process.env, LARKSPUR_URL: app.url, RETAKE_ROOT: root, RETAKE_UI: "http://127.0.0.1:9", RETAKE_MODEL: "none" };
await new Promise((ok) => {
  say("Larkspur's journeys, run once");
  const r = spawn(TSX, [CLI, "watch", "run", "larkspur"], { cwd: root, env, stdio: "ignore" });
  r.on("exit", ok);
});

say(`workspace → ${root}`);
say(`open http://localhost:${PORT}/prototype`);
const ui = spawn(TSX, [CLI, "ui", "--port", String(PORT)], { cwd: root, env: { ...env, RETAKE_OPEN: "0" }, stdio: "inherit" });
const stop = () => { ui.kill("SIGTERM"); app.server.close(); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
