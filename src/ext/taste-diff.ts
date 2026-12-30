/**
 * Where two versions of one screen differ, for the faint outlines on the pick page.
 *
 * Both HTML files are rendered at 1440 wide, as their pictures were. Every visible piece of text on one side that the
 * other side does not have is a spot; spots close together are joined, and at most MAX_SPOTS of the largest are kept,
 * so the marks stay a hint, never a map. The result is keyed plain/shaped and stays on the server: the page only ever
 * gets left/right, so the outlines never say which side is the shaped one.
 */
import fs from "node:fs";
import path from "node:path";
import type { Browser } from "playwright";

export type Spot = { x: number; y: number; w: number; h: number };
export type Differences = { width: number; plain: Spot[]; shaped: Spot[] };

const MAX_SPOTS = 12;
const GAP = 14;

// Runs in the page: each element's own text (its direct text, not its children's), with where it sits.
const READ = `(() => {
  const norm = (s) => s.replace(/\\s+/g, " ").trim().toLowerCase();
  const out = [];
  for (const el of document.body.querySelectorAll("*")) {
    const own = norm(Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" "));
    const label = !own && (el.matches("input, textarea") ? norm(el.getAttribute("placeholder") || el.value || "") : "");
    const t = own || label;
    if (!t) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    out.push({ t, x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height });
  }
  return { items: out, all: norm(document.body.innerText || "") };
})()`;

type Read = { items: (Spot & { t: string })[]; all: string };

async function read(browser: Browser, file: string): Promise<Read> {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    await page.route("**/*", (r) => /^(file:|data:|about:)/.test(r.request().url()) ? r.continue() : r.abort());
    await page.goto(`file://${path.resolve(file)}`, { waitUntil: "load", timeout: 30_000 });
    await page.waitForTimeout(300);
    return await page.evaluate(READ) as Read;
  } finally { await page.close(); }
}

const near = (a: Spot, b: Spot) => a.x - GAP < b.x + b.w && b.x - GAP < a.x + a.w && a.y - GAP < b.y + b.h && b.y - GAP < a.y + a.h;
const join = (a: Spot, b: Spot): Spot => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };

/** Spots close together become one, then the largest few are kept. */
export function gather(spots: Spot[]): Spot[] {
  let s = spots.map((x) => ({ ...x }));
  for (let changed = true; changed;) {
    changed = false;
    outer: for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) if (near(s[i], s[j])) {
      s[i] = join(s[i], s[j]); s.splice(j, 1); changed = true; break outer;
    }
  }
  return s.sort((a, b) => b.w * b.h - a.w * a.h).slice(0, MAX_SPOTS).sort((a, b) => a.y - b.y || a.x - b.x)
    .map((x) => ({ x: Math.round(x.x - 4), y: Math.round(x.y - 3), w: Math.round(x.w + 8), h: Math.round(x.h + 6) }));
}

/** The text spots on `a` that `b` does not have. */
export function onlyIn(a: Read, b: Read): Spot[] {
  const has = new Set(b.items.map((i) => i.t));
  return gather(a.items.filter((i) => !has.has(i.t) && !b.all.includes(i.t)).map(({ x, y, w, h }) => ({ x, y, w, h })));
}

export async function differences(browser: Browser, plainHtml: string, shapedHtml: string): Promise<Differences> {
  const [p, s] = [await read(browser, plainHtml), await read(browser, shapedHtml)];
  return { width: 1440, plain: onlyIn(p, s), shaped: onlyIn(s, p) };
}

/** The differences of one pair, measured once and kept beside its pictures. */
export async function differencesFile(browser: () => Promise<Browser>, file: string, plainHtml: string, shapedHtml: string): Promise<Differences | null> {
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8")) as Differences;
  if (!fs.existsSync(plainHtml) || !fs.existsSync(shapedHtml)) return null;
  const d = await differences(await browser(), plainHtml, shapedHtml);
  fs.writeFileSync(file, JSON.stringify(d));
  return d;
}
