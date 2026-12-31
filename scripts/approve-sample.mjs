#!/usr/bin/env node
/**
 * To approve, to look at: a throwaway workspace with four made-up items about Larkspur (the made-up
 * room-booking app in test/fixtures/larkspur), with real media recorded from it, and the window running on
 * it. Nothing of yours is touched; the workspace is a new folder under the system's temp folder.
 *
 *   node scripts/approve-sample.mjs            → http://localhost:4471/watch
 *   PORT=4473 node scripts/approve-sample.mjs
 *
 * Ctrl-C stops the window.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import ffmpeg from "ffmpeg-static";
import { serveLarkspur } from "../test/fixtures/larkspur/serve.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT || 4471);
const TSX = path.join(REPO, "node_modules", ".bin", "tsx");
const CLI = path.join(REPO, "src", "cli.ts");
const say = (l) => process.stdout.write(l + "\n");

const ws = fs.mkdtempSync(path.join(os.tmpdir(), "retake-approve-sample-"));
const media = path.join(ws, "made");
fs.mkdirSync(media, { recursive: true });

// A Watch project, so the project screen has somewhere to say "3 to approve".
fs.mkdirSync(path.join(ws, "watch", "larkspur"), { recursive: true });
for (const f of fs.readdirSync(path.join(REPO, "test", "fixtures", "larkspur", "watch"))) {
  fs.copyFileSync(path.join(REPO, "test", "fixtures", "larkspur", "watch", f), path.join(ws, "watch", "larkspur", f));
}
fs.writeFileSync(path.join(ws, "watch", "larkspur", "project.json"), JSON.stringify({ name: "Larkspur" }) + "\n");

// Real media from the made-up app: a short video of the room filter, and pictures at a laptop's and a phone's width.
say("▶ Recording Larkspur for the sample's media…");
const lark = await serveLarkspur(4472);
const base = lark.url.replace("larkspur.localhost", "127.0.0.1");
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
  const shot = async (url, w, h, file) => {
    const c = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: w < 500 ? 2 : 1 });
    const p = await c.newPage();
    await p.goto(`${base}${url}`);
    await p.waitForTimeout(400);
    if (url === "/rooms") { await p.click(".chip[data-min='6']"); await p.waitForTimeout(300); }
    await p.screenshot({ path: path.join(media, file) });
    await c.close();
  };
  await shot("/rooms", 390, 844, "rooms-phone.png");
  await shot("/today", 1440, 900, "today-laptop.png");
  await shot("/bookings", 1440, 900, "bookings-laptop.png");
} finally {
  await browser.close();
  lark.server.close();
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

// The four items, each laid out the way an agent does it: `retake approve add <item.json>`.
const items = [
  {
    title: "Rooms: filter by size",
    short: "Room filter",
    what: "Rooms has a row of chips for how many people a room seats, and picking one leaves only the rooms that fit.",
    look: ["Press 6+ in the video: five rooms are left.", "On a phone the chips stay on one line."],
    media: [{ path: fs.existsSync(path.join(media, "rooms-filter.mp4")) ? "made/rooms-filter.mp4" : "made/rooms-filter.webm", caption: "Rooms on a laptop, picking 6+" }, { path: "made/rooms-phone.png", caption: "The same on a phone" }],
  },
  {
    title: "Today opens on what is next",
    short: "Today",
    what: "Today starts at your next booking instead of the top of the day, so the meeting you are about to go to is the first thing you see.",
    look: ["The next booking is at the top, with the room and who is coming."],
    media: [{ path: "made/today-laptop.png", caption: "Today on a laptop" }],
    ask: { question: "When nothing is booked for the rest of the day, what should Today show?", choices: ["The whole day", "Tomorrow's first booking"] },
  },
  {
    title: "Rooms: when nothing fits",
    short: "Nothing fits",
    what: "When no room is free for the size and time you asked for, Rooms offers the nearest one that is, with one button to book it.",
    look: ["The page is a working mock-up: it is not in the app yet.", "One suggestion and one button, nothing else."],
    media: [{ path: "made/empty-rooms", caption: "Rooms, nothing free for ten at 14:00" }],
  },
  {
    title: "Bookings: a plainer heading",
    short: "Bookings heading",
    what: "The Bookings page is headed “Your bookings” instead of “Reservations overview”.",
    look: ["The heading at the top of the page."],
    media: [{ path: "made/bookings-laptop.png", caption: "Bookings on a laptop" }],
  },
];
for (const [i, it] of items.entries()) {
  const f = path.join(ws, `item-${i + 1}.json`);
  fs.writeFileSync(f, JSON.stringify(it, null, 2));
  const r = spawnSync(TSX, [CLI, "approve", "add", f], { cwd: ws, env: { ...process.env, RETAKE_ROOT: ws, RETAKE_MODEL: "none", RETAKE_NO_UPDATE: "1" }, encoding: "utf8" });
  if (r.status !== 0) { process.stderr.write(r.stderr || r.stdout); process.exit(1); }
  fs.rmSync(f);
}
fs.rmSync(media, { recursive: true, force: true });

// The window, on the throwaway workspace.
const child = spawn(TSX, [CLI, "ui", "--port", String(PORT)], {
  cwd: ws, stdio: ["ignore", "inherit", "inherit"],
  env: { ...process.env, RETAKE_ROOT: ws, RETAKE_MODEL: "none", RETAKE_NO_UPDATE: "1", RETAKE_NO_NOTIFY: "1" },
});
const stop = () => { try { child.kill("SIGTERM"); } catch { /* gone */ } };
process.on("SIGINT", () => { stop(); process.exit(0); });
process.on("SIGTERM", () => { stop(); process.exit(0); });
for (let i = 0; i < 120; i++) {
  const ok = await fetch(`http://localhost:${PORT}/watch/approve`).then((r) => r.ok).catch(() => false);
  if (ok) break;
  await new Promise((r) => setTimeout(r, 500));
}
say(`✓ Sample workspace: ${ws}`);
say(`✓ Watch, with "4 to approve": http://localhost:${PORT}/watch`);
say(`✓ To approve: http://localhost:${PORT}/watch/approve`);
say(`  (window pid ${child.pid}; Ctrl-C stops it)`);
child.on("exit", (code) => process.exit(code ?? 0));
