#!/usr/bin/env node
/**
 * Screening, to look at: a throwaway workspace with made-up items about Larkspur (the made-up room-booking app in
 * test/fixtures/larkspur) and Fernleaf (a made-up sign-up page served here), laid out the way an agent does it
 * (`retake screening add`), and the window running on it. Nothing of yours is touched; the workspace is a new
 * folder under the system's temp folder.
 *
 * It shows what the gate does: stills Retake takes itself from an address (no recording), one item that changes
 * something kept the day before (the kept still beside the new one), a Larkspur release's lines screened before it
 * ships, two apps grouped, an agent's page shown as its still, and one video (where the change is motion).
 * The first-time looks here are written by this script (RETAKE_MODEL=none: no model is asked); two items carry a
 * made-up reading so the page shows what one looks like.
 *
 *   node scripts/approve-sample.mjs            → http://localhost:4473/watch
 *   PORT=4478 APPS_PORT=4479 node scripts/approve-sample.mjs
 *
 * Ctrl-C stops the window.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import ffmpeg from "ffmpeg-static";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT || 4473);
const APPS = Number(process.env.APPS_PORT || 4474);
const TSX = path.join(REPO, "node_modules", ".bin", "tsx");
const CLI = path.join(REPO, "src", "cli.ts");
const say = (l) => process.stdout.write(l + "\n");
const ENV = { ...process.env, RETAKE_MODEL: "none", RETAKE_NO_UPDATE: "1", RETAKE_NO_NOTIFY: "1" };

const ws = fs.mkdtempSync(path.join(os.tmpdir(), "retake-approve-sample-"));
const media = path.join(ws, "made");
fs.mkdirSync(media, { recursive: true });

// A Watch project, so the project screen has somewhere to say "Screening · 3 to look at". Fernleaf is not one of
// this workspace's projects, so its items show on Larkspur's screen too, under their own heading.
fs.mkdirSync(path.join(ws, "watch", "larkspur"), { recursive: true });
for (const f of fs.readdirSync(path.join(REPO, "test", "fixtures", "larkspur", "watch"))) {
  fs.copyFileSync(path.join(REPO, "test", "fixtures", "larkspur", "watch", f), path.join(ws, "watch", "larkspur", f));
}
fs.writeFileSync(path.join(ws, "watch", "larkspur", "project.json"), JSON.stringify({ name: "Larkspur" }) + "\n");

// The two made-up apps on one port: Larkspur under /, Fernleaf's sign-up under /fernleaf/. `banner` puts a notice on
// Larkspur's pages, so a still taken after it differs from the one kept before it.
const LARK = path.join(REPO, "test", "fixtures", "larkspur");
const apps = { banner: false };
const appServer = http.createServer((req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  if (p.startsWith("/fernleaf")) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign up · Fernleaf</title>
<style>body{margin:0;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#f3f6f1;color:#1f2a1c}main{max-width:420px;margin:0 auto;padding:72px 24px}
b{display:flex;align-items:center;gap:8px;font-size:18px;margin-bottom:40px}b i{width:20px;height:20px;border-radius:50%;background:#3f7d3a}h1{font-size:28px;margin:0 0 6px}p{color:#5d6b58;margin:0 0 28px}
label{display:block;font-size:14px;font-weight:600;margin:0 0 6px}input{width:100%;box-sizing:border-box;padding:12px;border:1px solid #c9d3c4;border-radius:10px;font:inherit;background:#fff;margin-bottom:18px}
button{width:100%;padding:13px;border:0;border-radius:10px;background:#3f7d3a;color:#fff;font:600 16px/1 inherit}small{display:block;margin-top:14px;color:#5d6b58;text-align:center}</style></head>
<body><main><b><i></i>Fernleaf</b><h1>Start your garden plan</h1><p>Just your e-mail. Everything else can wait.</p><label for="e">E-mail</label><input id="e" placeholder="you@example.com"><button>Continue</button><small>No card needed.</small></main></body></html>`);
  }
  const file = p === "/app.css" || p === "/app.js" ? p.slice(1) : "index.html";
  let body = fs.readFileSync(path.join(LARK, file), "utf8");
  if (file === "index.html" && apps.banner) body = body.replace("</body>", `<div style="position:fixed;left:0;right:0;top:0;z-index:9;padding:10px 28px;background:#5b4bdb;color:#fff;font:600 14px/1.4 -apple-system,sans-serif">Rooms open at 7:00 from Monday</div></body>`);
  res.writeHead(200, { "content-type": { ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8" }[path.extname(file)] ?? "text/html; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
});
await new Promise((ok) => appServer.listen(APPS, "127.0.0.1", ok));
const base = `http://127.0.0.1:${APPS}`;

// Real media from the made-up app: a short video of the room filter, and pictures at a laptop's and a phone's width.
say("▶ Recording Larkspur's room filter, the one change here that moves…");
const browser = await chromium.launch({ headless: true });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, recordVideo: { dir: media, size: { width: 1280, height: 800 } } });
  const page = await ctx.newPage();
  await page.goto(`${base}/rooms`);
  await page.waitForSelector(".room");
  await page.waitForTimeout(900);
  await page.click(".chip[data-min='6']");
  await page.waitForTimeout(1600);
  const video = page.video();
  await ctx.close();
  // The recording starts on a blank page: the first moment is cut, and it becomes an mp4 as most videos are.
  const raw = await video.path();
  const cut = spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-ss", "0.9", "-i", raw, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", path.join(media, "rooms-filter.mp4")]);
  if (cut.status !== 0) fs.renameSync(raw, path.join(media, "rooms-filter.mp4").replace(/mp4$/, "webm"));
} finally {
  await browser.close();
}

// A page an agent made: a screen that is not built into the app yet, shown as it would look.
fs.mkdirSync(path.join(media, "empty-rooms"), { recursive: true });
fs.writeFileSync(path.join(media, "empty-rooms", "style.css"), `body{margin:0;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#f6f6fb;color:#1d1b2e}
header{display:flex;align-items:center;gap:22px;height:56px;padding:0 28px;background:#fff;border-bottom:1px solid #e7e6f0}
header b{display:flex;align-items:center;gap:8px}header i{width:18px;height:18px;border-radius:5px;background:#5b4bdb}
nav{display:flex;gap:6px;font-size:13px;color:#6b6880}nav span{padding:5px 10px;border-radius:7px}nav .on{background:#efeefb;color:#1d1b2e}
main{max-width:760px;margin:0 auto;padding:40px 28px}h1{font-size:24px;margin:0 0 4px}p.sub{color:#6b6880;margin:0 0 28px}
.empty{background:#fff;border:1px solid #e7e6f0;border-radius:14px;padding:44px 32px;text-align:center}
.empty h2{font-size:19px;margin:0 0 8px}.empty p{color:#6b6880;margin:0 0 22px}
.btn{display:inline-block;padding:10px 18px;border-radius:9px;background:#5b4bdb;color:#fff;font-weight:600;text-decoration:none}
.soon{margin-top:18px;font-size:13px;color:#6b6880}`);
fs.writeFileSync(path.join(media, "empty-rooms", "index.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Rooms · Larkspur</title><link rel="stylesheet" href="style.css"></head>
<body><header><b><i></i>Larkspur</b><nav><span>Today</span><span class="on">Rooms</span><span>Bookings</span></nav></header>
<main><h1>Rooms</h1><p class="sub">9 rooms on 4 floors · Wednesday 25 November</p>
<section class="empty"><h2>No room for ten is free at 14:00</h2><p>Hawthorn seats twelve and is free from 15:30.</p><a class="btn" href="#">Book Hawthorn at 15:30</a><p class="soon">Or pick another time.</p></section></main></body></html>`);

// Each item laid out the way an agent does it: `retake screening add <item.json>`, stills taken from the addresses.
// Run without blocking: the apps answering the stills are served from this same process.
const run = (args) => new Promise((ok) => {
  const c = spawn(TSX, args, { cwd: ws, env: ENV });
  let out = "", err = "";
  c.stdout.on("data", (d) => { out += d; });
  c.stderr.on("data", (d) => { err += d; });
  c.on("close", (code) => { if (code !== 0) { process.stderr.write(err || out); process.exit(1); } ok(out); });
});
const add = async (it) => {
  const f = path.join(ws, `item-${Math.random().toString(36).slice(2, 8)}.json`);
  fs.writeFileSync(f, JSON.stringify(it, null, 2));
  const out = await run([CLI, "screening", "add", f]);
  fs.rmSync(f);
  return /\[([a-z0-9-]+)\]/.exec(out)[1];
};
// What the person did before today, and the made-up first-time looks, written straight into the store.
const helper = path.join(ws, "sample-helper.ts");
fs.writeFileSync(helper, `import { patchItem, sendDecisions } from ${JSON.stringify(path.join(REPO, "src", "approve", "store.ts"))};
const [cmd, root, id, arg] = process.argv.slice(2);
if (cmd === "keep") sendDecisions(root, [{ id, verdict: "approved" }], new Date(arg));
if (cmd === "look") patchItem(root, id, { firstLook: JSON.parse(arg) });
`);
const help = (...a) => run([helper, ...a]);

say("▶ Laying out the sample items (Retake takes each still itself)…");
// Yesterday: the person kept Rooms as it was.
const kept = await add({ title: "Rooms: every room on one page", short: "Rooms", what: "Rooms lists every room with how many it seats.", media: [{ url: `${base}/rooms`, width: 1440 }], project: "Larkspur" });
const yesterday = new Date(Date.now() - 86400e3).toISOString();
await help("keep", ws, kept, yesterday);

// Larkspur's release, screened before it ships: one item per line, a still attached to two of them.
fs.mkdirSync(path.join(ws, "site"), { recursive: true });
fs.writeFileSync(path.join(ws, "site", "releases.json"), JSON.stringify({ releases: [{ version: "2.4.0", date: "2026-12-31", headline: "A plainer Larkspur", notes: [
  "Bookings: the page is headed Your bookings, so you know at once whose they are. The count sits beside it.",
  "Phones: every page fits a phone's width. Nothing scrolls sideways.",
  "Calendar sync: bookings show in your own calendar. They update when a booking moves.",
] }] }, null, 2));
await run([CLI, "release", "review", "2.4.0"]);

const ids = {};
ids.filter = await add({
  title: "Rooms: filter by size", short: "Room filter",
  what: "Rooms has a row of chips for how many people a room seats, and picking one leaves only the rooms that fit.",
  look: ["Press 6+ in the video: five rooms are left."],
  media: [{ path: fs.existsSync(path.join(media, "rooms-filter.mp4")) ? "made/rooms-filter.mp4" : "made/rooms-filter.webm", caption: "Rooms on a laptop, picking 6+" }],
  project: "Larkspur",
});
ids.today = await add({
  title: "Today opens on what is next", short: "Today",
  what: "Today starts at your next booking instead of the top of the day, so the meeting you are about to go to is the first thing you see.",
  look: ["The next booking is at the top, with the room and who is coming."],
  media: [{ url: `${base}/today`, width: 1440 }],
  ask: { question: "When nothing is booked for the rest of the day, what should Today show?", choices: ["The whole day", "Tomorrow's first booking"] },
  project: "Larkspur",
});
await help("look", ws, ids.today, JSON.stringify({ state: "read", reading: "A day planner for a team's meeting rooms, opened at the next booking. A first-time person would check where their next meeting is and who is coming.", unclear: false }));
apps.banner = true;
ids.banner = await add({
  title: "Rooms: early opening notice", short: "Opening notice",
  what: "Rooms says across the top that rooms open at 7:00 from Monday.",
  look: ["The notice sits above the list and covers nothing."],
  media: [{ url: `${base}/rooms`, width: 1440 }],
  project: "Larkspur",
});
apps.banner = false;
ids.nothing = await add({
  title: "Rooms: when nothing fits", short: "Nothing fits",
  what: "When no room is free for the size and time you asked for, Rooms offers the nearest one that is, with one button to book it.",
  look: ["A mock-up of the screen: it is not in the app yet."],
  media: [{ path: "made/empty-rooms", caption: "Rooms, nothing free for ten at 14:00" }],
  project: "Larkspur",
});
ids.signup = await add({
  title: "Sign-up asks for less", short: "Sign-up",
  what: "Sign-up asks only for an e-mail address; the name and the garden size come later.",
  media: [{ url: `${base}/fernleaf/signup`, width: 1440 }, { url: `${base}/fernleaf/signup`, width: 390 }],
  project: "Fernleaf",
});
await help("look", ws, ids.signup, JSON.stringify({ state: "read", reading: "A sign-up form for a gardening app that asks for an e-mail. A first-time person would type their e-mail and press Continue, expecting to be asked for a password next.", unclear: false }));
ids.r1 = await add({ title: "Bookings", what: "The Bookings page is headed “Your bookings”, with the count beside it.", media: [{ url: `${base}/bookings`, width: 1440 }], release: "2.4.0" });
ids.r2 = await add({ title: "Phones", what: "Every page fits a phone's width.", media: [{ url: `${base}/rooms`, width: 390 }, { url: `${base}/today`, width: 390 }], release: "2.4.0" });
await help("look", ws, ids.r2, JSON.stringify({ state: "read", reading: "A list of meeting rooms, on a phone. A first-time person would scroll for a free room; nothing on the screen is about phones.", unclear: true }));
appServer.close();
fs.rmSync(media, { recursive: true, force: true });

// The window, on the throwaway workspace.
const child = spawn(TSX, [CLI, "ui", "--port", String(PORT)], {
  cwd: ws, stdio: ["ignore", "inherit", "inherit"],
  env: { ...ENV, RETAKE_ROOT: ws },
});
const stop = () => { try { child.kill("SIGTERM"); } catch { /* gone */ } };
process.on("SIGINT", () => { stop(); process.exit(0); });
process.on("SIGTERM", () => { stop(); process.exit(0); });
for (let i = 0; i < 120; i++) {
  const ok = await fetch(`http://localhost:${PORT}/watch/screening`).then((r) => r.ok).catch(() => false);
  if (ok) break;
  await new Promise((r) => setTimeout(r, 500));
}
say(`✓ Sample workspace: ${ws}`);
say(`✓ Watch, with "Screening · 7 to look at": http://localhost:${PORT}/watch`);
say(`✓ Screening: http://localhost:${PORT}/watch/screening`);
say(`  (window pid ${child.pid}; Ctrl-C stops it)`);
child.on("exit", (code) => process.exit(code ?? 0));
