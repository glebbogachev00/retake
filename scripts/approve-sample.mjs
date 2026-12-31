#!/usr/bin/env node
/**
 * To approve, to look at: a throwaway workspace with three made-up items about Larkspur (the made-up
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
} finally {
  await browser.close();
  lark.server.close();
}

// The three items, each laid out the way an agent does it: `retake approve add <item.json>`.
const items = [
  {
    title: "Rooms: filter by size",
    what: "Rooms has a row of chips for how many people a room seats, and picking one leaves only the rooms that fit.",
    look: ["Press 6+ in the video: five rooms are left.", "On a phone the chips stay on one line."],
    media: [{ path: fs.existsSync(path.join(media, "rooms-filter.mp4")) ? "made/rooms-filter.mp4" : "made/rooms-filter.webm", caption: "Rooms on a laptop, picking 6+" }, { path: "made/rooms-phone.png", caption: "The same on a phone" }],
  },
  {
    title: "Today opens on what is next",
    what: "Today starts at your next booking instead of the top of the day, so the meeting you are about to go to is the first thing you see.",
    look: ["The next booking is at the top, with the room and who is coming."],
    media: [{ path: "made/today-laptop.png", caption: "Today on a laptop" }],
    ask: { question: "When nothing is booked for the rest of the day, what should Today show?", choices: ["The whole day", "Tomorrow's first booking"] },
  },
  {
    title: "Bookings: a plainer heading",
    what: "The Bookings page is headed “Your bookings” instead of “Reservations overview”.",
    look: [],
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
say(`✓ Watch, with "3 to approve": http://localhost:${PORT}/watch`);
say(`✓ To approve: http://localhost:${PORT}/watch/approve`);
say(`  (window pid ${child.pid}; Ctrl-C stops it)`);
child.on("exit", (code) => process.exit(code ?? 0));
