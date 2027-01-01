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
 *   ROUND=watch-concepts node scripts/prototype-tab-sample.mjs   only that round (prototype/watch-concepts.json)
 *   STATE=broken node scripts/prototype-tab-sample.mjs      Larkspur's run in that state, and Fernway beside it so the
 *        project switcher switches: quiet (nothing needs you), broken (a booking is lost), different (the price
 *        reads differently) or fixed (it broke, then passed again). Check again finds the same state again.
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
  const only = process.env.ROUND ? `${process.env.ROUND.replace(/\.json$/, "")}.json` : null;
  if (only && !fs.existsSync(path.join(REPO, "prototype", only))) { process.stderr.write(`There is no prototype/${only}.\n`); process.exit(1); }
  for (const f of fs.readdirSync(path.join(REPO, "prototype")).filter((x) => x.endsWith(".json") && (!only || x === only))) {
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
const run = (project) => new Promise((ok) => spawn(TSX, [CLI, "watch", "run", project], { cwd: root, env, stdio: "ignore" }).on("exit", ok));
const STATE = process.env.STATE || "";
if (STATE && !["quiet", "broken", "different", "fixed"].includes(STATE)) { process.stderr.write(`STATE is quiet, broken, different or fixed, not ${STATE}.\n`); process.exit(1); }
let fernway = null;
if (STATE) {
  // A second project, so the switcher at the top has somewhere to go: Fernway's public pricing page.
  const { startFernway } = await import(path.join(REPO, "test", "fixtures", "fernway", "serve.mjs"));
  fernway = await startFernway({ port: 0 });
  const fp = path.join(root, "watch", "fernway");
  fs.mkdirSync(fp, { recursive: true });
  fs.writeFileSync(path.join(fp, "project.json"), JSON.stringify({ name: "Fernway" }, null, 2));
  fs.writeFileSync(path.join(fp, "pricing.mjs"), `export const url = ${JSON.stringify(fernway.url + "/pricing")};\nexport const title = "See the prices";\nexport default async function (page, w) {\n  await w.step("Open Pricing", "The plans are listed");\n  await page.goto(url);\n  await w.result(await page.isVisible("li"), "Two plans listed");\n}\n`);
  say("Fernway's journey, run once");
  await run("fernway");
}
say("Larkspur's journeys, run once");
await run("larkspur");
// Then the state asked for: a run that loses the booking, a price that reads differently, or a lost booking fixed.
if (STATE === "quiet") { say("and again, nothing changed"); await run("larkspur"); }
if (STATE === "broken" || STATE === "fixed") { app.loseBooking = true; say("and again, with the booking lost"); await run("larkspur"); }
if (STATE === "fixed") { app.loseBooking = false; say("and again, fixed"); await run("larkspur"); }
if (STATE === "different") { app.price = "£40 an hour"; say("and again, with a new price"); await run("larkspur"); }

say(`workspace → ${root}`);
say(`open http://localhost:${PORT}/prototype`);
const ui = spawn(TSX, [CLI, "ui", "--port", String(PORT)], { cwd: root, env: { ...env, RETAKE_OPEN: "0" }, stdio: "inherit" });
const stop = () => { ui.kill("SIGTERM"); app.server.close(); fernway?.close?.(); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
