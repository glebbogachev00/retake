#!/usr/bin/env node
/**
 * A real fix, for trying `retake watch share <journey> --fix`: Larkspur (test/fixtures/larkspur,
 * a made-up room-booking app) with a bug in it, then without.
 *
 * In a new workspace in a temporary folder, the journey "Book a room" runs
 * twice under Watch, for real, in a real browser:
 *   1. before the fix: the app has its bug (serve.mjs `loseBooking`): Save
 *      booking goes to Your bookings, but the booking is not there. The last
 *      step fails.
 *   2. after the fix: the same app with the bug taken out. Every step passes.
 * Then `retake watch share book-a-room --fix` makes the client view from the two runs.
 * Nothing is served, uploaded or sent; the folder stays where it is printed.
 *
 *   node scripts/fix-sample.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TSX = path.join(REPO, "node_modules", ".bin", "tsx");
const CLI = path.join(REPO, "src", "cli.ts");
const say = (l) => process.stdout.write(`sample: ${l}\n`);

const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-fix-sample-"));
const { serveLarkspur } = await import(path.join(REPO, "test", "fixtures", "larkspur", "serve.mjs"));
const app = await serveLarkspur(0);
say(`Larkspur → ${app.url}`);
say(`workspace → ${root}`);

const proj = path.join(root, "watch", "larkspur");
fs.mkdirSync(proj, { recursive: true });
const FIX = path.join(REPO, "test", "fixtures", "larkspur", "watch");
for (const f of ["_larkspur.mjs", "book-a-room.mjs"]) fs.copyFileSync(path.join(FIX, f), path.join(proj, f));
// A laptop's screen tall enough for each page to fit, so every press lands on the picture it is shown on.
const shared = path.join(proj, "_larkspur.mjs");
fs.writeFileSync(shared, fs.readFileSync(shared, "utf8").replace("{ width: 1000, height: 625 }", "{ width: 1000, height: 880 }"));
fs.writeFileSync(path.join(proj, "project.json"), JSON.stringify({ name: "Larkspur" }, null, 2));

// No window shows the runs (port 9 has nothing listening; 4310 is the one used every day), and no model looks.
const env = { ...process.env, LARKSPUR_URL: app.url, RETAKE_ROOT: root, RETAKE_UI: "http://127.0.0.1:9", RETAKE_MODEL: "none" };
const cli = (args, why) => new Promise((ok, no) => {
  say(why);
  const r = spawn(TSX, [CLI, ...args], { cwd: root, env, stdio: ["ignore", "pipe", "inherit"] });
  r.stdout.on("data", (b) => { for (const l of String(b).split("\n").filter(Boolean)) say(`  ${l}`); });
  r.on("exit", (code) => code === 0 || code === 2 || code === 3 ? ok() : no(new Error(`${args.join(" ")} ended with ${code}`)));
});

app.loseBooking = true;
await cli(["watch", "run", "book-a-room"], "before the fix: the app loses a saved booking");
app.loseBooking = false;
await cli(["watch", "run", "book-a-room"], "after the fix: the same app, the bug taken out");
await cli(["watch", "share", "book-a-room", "--fix", ...process.argv.slice(2)], "the client view, from those two runs");
app.server.close();
