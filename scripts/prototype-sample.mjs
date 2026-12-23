#!/usr/bin/env node
/**
 * A Retake window with something real in it, for trying Retake Prototype on
 * the window's own Watch project screen. Nothing of anyone's own workspace is
 * used or touched: it is a new workspace in a temporary folder.
 *
 * Larkspur (test/fixtures/larkspur, a made-up room-booking app) gets its four
 * journeys, each on a laptop and on a phone, run twice under Watch, for real: the first run is the normal, then
 * the booking form's price changes and one journey is made to expect a
 * booking that is not there. The project screen then has a test that broke,
 * one that looks different, and two that passed, each with its own frames.
 * The window from this checkout (source, not the installed package) is then
 * served on its own port.
 *
 *   node scripts/prototype-sample.mjs            → http://localhost:4321/watch
 *   PORT=4330 node scripts/prototype-sample.mjs
 *   STATE=different node scripts/prototype-sample.mjs   nothing broke, one looks different
 *   WORKING=1 node scripts/prototype-sample.mjs         a run going on, again and again, shown live in the
 *                                                       window: the screen's "Checking now", its progress and
 *                                                       Running now, then a minute at rest between runs
 *
 * Then, in another terminal, from this checkout:
 *   npm run retake -- watch prototype prototype/watch-concepts.json http://localhost:<PORT>/watch
 *
 * Ctrl-C stops the window. The workspace stays in the printed folder.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT || 4321);
const STATE = process.env.STATE || "broke";
if (PORT === 4310) { process.stderr.write("4310 is the window you use every day: pick another PORT.\n"); process.exit(1); }
const say = (l) => process.stdout.write(`sample: ${l}\n`);
const TSX = path.join(REPO, "node_modules", ".bin", "tsx");
const CLI = path.join(REPO, "src", "cli.ts");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-prototype-sample-"));
const { serveLarkspur } = await import(path.join(REPO, "test", "fixtures", "larkspur", "serve.mjs"));
const app = await serveLarkspur(0);
say(`Larkspur → ${app.url}`);

// The project: Larkspur's journeys in watch/larkspur/, in chapters.
const proj = path.join(root, "watch", "larkspur");
fs.mkdirSync(proj, { recursive: true });
// Each journey twice, on a laptop and on a phone, as a real project has them: enough tests to scroll.
const FIX = path.join(REPO, "test", "fixtures", "larkspur", "watch");
for (const f of fs.readdirSync(FIX)) {
  const src = fs.readFileSync(path.join(FIX, f), "utf8");
  fs.writeFileSync(path.join(proj, f), src);
  if (f.startsWith("_")) continue;
  fs.writeFileSync(path.join(proj, f.replace(/\.mjs$/, "-phone.mjs")), src
    .replace("import { signInAsMaya, viewport } from", "import { signInAsMaya } from")
    .replace("export { viewport };", "export const viewport = { width: 390, height: 844 };")
    .replace(/export const title = '([^']+)';/, "export const title = '$1, on a phone';"));
}
const both = (...names) => names.flatMap((n) => [n, `${n}-phone`]);
fs.writeFileSync(path.join(proj, "project.json"), JSON.stringify({
  name: "Larkspur",
  chapters: [
    { name: "Signing in", journeys: both("sign-in") },
    { name: "Rooms", journeys: both("find-a-room", "book-a-room") },
    { name: "Bookings", journeys: both("your-bookings") },
  ],
}, null, 2));
// A regular check at 02:00, as the status line reads it (nothing is installed on this Mac).
fs.mkdirSync(path.join(root, ".retake"), { recursive: true });
fs.writeFileSync(path.join(root, ".retake", "watch-schedule.json"), JSON.stringify({ every: "daily", at: "02:00", count: 1, label: "sample", root, installedAt: new Date().toISOString(), mechanism: "launchd", kind: "watch" }));

// The runs show in no window: without an address of its own, a Watch run looks for the one on 4310,
// which is the window used every day. Port 9 has nothing listening, so the runs record on their own.
// And no model looks at the screens (RETAKE_MODEL names none): what Watch spots is read from the run alone.
const env = { ...process.env, LARKSPUR_URL: app.url, RETAKE_ROOT: root, RETAKE_UI: "http://127.0.0.1:9", RETAKE_MODEL: "none" };
// Not spawnSync: Larkspur is served from this process, and has to answer while the run goes.
const run = (why) => new Promise((ok, no) => {
  say(why);
  const r = spawn(TSX, [CLI, "watch", "run", "larkspur"], { cwd: root, env, stdio: ["ignore", "pipe", "inherit"] });
  r.stdout.on("data", (b) => { for (const l of String(b).split("\n").filter(Boolean)) say(`  ${l}`); });
  r.on("exit", (code) => code === 0 || code === 2 || code === 3 ? ok() : no(new Error(`watch run ended with ${code}`)));
});
await run("the first run: it becomes the normal");
app.price = "£40 an hour";
if (STATE === "broke") {
  const f = path.join(proj, "your-bookings.mjs");   // the laptop one only
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("=== 4, '4 coming up'", "=== 5, 'Only 4 coming up: the new booking is missing'"));
}
await run("the second run: the price changed" + (STATE === "broke" ? ", and a booking is missing" : ""));

say(`workspace → ${root}`);
const ui = spawn(TSX, [CLI, "ui", "--port", String(PORT)], { cwd: root, env, stdio: "inherit" });
let stopping = false, going = null;
const stop = () => { stopping = true; going?.kill("SIGINT"); ui.kill("SIGINT"); app.server.close(); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

// The working state: the same journeys again, shown live in this sample's own window (never another).
if (process.env.WORKING === "1") {
  const live = { ...env, RETAKE_UI: `http://localhost:${PORT}` };
  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
  for (let i = 0; i < 100 && !(await fetch(`http://localhost:${PORT}/watch`).then((r) => r.ok, () => false)); i++) await sleep(300);
  for (let n = 1; !stopping; n++) {
    say(`a run going on (${n}), shown live at http://localhost:${PORT}/watch`);
    await new Promise((ok) => { going = spawn(TSX, [CLI, "watch", "run", "larkspur"], { cwd: root, env: live, stdio: "ignore" }); going.on("exit", ok); });
    going = null;
    say("at rest for a minute");
    await sleep(60_000);
  }
}
