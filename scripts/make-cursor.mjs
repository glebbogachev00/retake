#!/usr/bin/env node
/**
 * Draws assets/cursor-arrow.png from assets/cursor-arrow.svg: Retake's one pointer, Gold, with its soft shadow,
 * 32 × 32 CSS pixels at 4x (128 × 128), its tip at (2.3, 2.3). Run it after changing the SVG; nothing else
 * draws the arrow. Needs Playwright's Chromium (PLAYWRIGHT_BROWSERS_PATH is honoured).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const svg = fs.readFileSync(path.join(root, "assets", "cursor-arrow.svg"), "utf8");
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 32, height: 32 }, deviceScaleFactor: 4 });
  // The shadow as the picked round drew it: drop-shadow(0 1px 1.2px rgba(21,21,18,.22)).
  await page.setContent(`<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;overflow:visible;filter:drop-shadow(0 1px 1.2px rgba(21,21,18,.22))}</style>${svg}`);
  await page.screenshot({ path: path.join(root, "assets", "cursor-arrow.png"), omitBackground: true, clip: { x: 0, y: 0, width: 32, height: 32 } });
} finally { await browser.close(); }
console.log("assets/cursor-arrow.png: 128 × 128, tip at (9.2, 9.2)");
