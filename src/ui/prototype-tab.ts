/**
 * The window's third area, Prototype: every screen of this workspace that has
 * versions (prototype/*.json), and the taste they left (taste.md).
 *
 *   GET  /prototype                  the page
 *   GET  /api/prototype[?project=]   { screens, taste, open }
 *   POST /api/prototype/try          { file }: opens it as `retake prototype <file> <url>` does
 *
 * Everything shown is read from disk: the prototype files, the Watch sessions a
 * try left (outputs/watch/, written by src/prototype/open.ts) and taste.md.
 * Nothing here writes to any of them; trying the versions is the command's job,
 * started from here so nobody has to type it.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parsePrototype, versionLabel, type Prototype } from "../prototype/versions.js";
import { tasteFile } from "../prototype/taste.js";
import { readMeta, readSteps, safeId } from "../watch/session.js";
import { fixSpelling } from "./spelling.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** One entry of taste.md: its heading line and its lines, word for word. */
export type TasteEntry = { heading: string; lines: string[] };

/** taste.md's entries, newest first (the file keeps the newest at the bottom). Their words, never rewritten. */
export function readTaste(root: string): TasteEntry[] {
  let text = "";
  try { text = fs.readFileSync(tasteFile(root), "utf8"); } catch { return []; }
  const out: TasteEntry[] = [];
  let cur: TasteEntry | null = null;
  for (const raw of text.split("\n")) {
    const h = /^## (.+)$/.exec(raw);
    if (h) { cur = { heading: h[1].trim(), lines: [] }; out.push(cur); continue; }
    if (!cur) continue;
    const b = /^- (.*)$/.exec(raw);
    if (b) cur.lines.push(b[1]);
    // A line that carries on the one above it, indented under its dash.
    else if (/^\s+\S/.test(raw) && cur.lines.length) cur.lines[cur.lines.length - 1] += " " + raw.trim();
  }
  return out.filter((e) => e.lines.length).reverse();
}

const norm = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
const bare = (s: string) => norm(s).replace(/^the /, "");

/** Is this taste entry about this file? Written by a try, its heading names the file's screen; written by
    hand for a round, its heading names most of the round's versions. */
export function aboutFile(p: Prototype, e: TasteEntry): boolean {
  const h = norm(e.heading);
  if (h.includes(norm(p.screen))) return true;
  const others = p.versions.filter((v) => v.id !== "current");
  const named = others.filter((v) => h.includes(bare(v.name))).length;
  return named >= 2 && named * 2 >= others.length;
}

/** Which of the file's versions a "Kept: …" line names, if any. */
function versionNamed(p: Prototype, what: string) {
  const w = norm(what);
  return p.versions.find((x) => w.startsWith(norm(versionLabel(x))) || (x.id !== "current" && w.startsWith(bare(x.name)))) ?? null;
}

/**
 * What was kept of this file's versions, from taste.md, or null: the newest entry about this file whose
 * "Kept:" names one of its versions (a pick of something else, the switcher say, is not a version kept).
 */
export function keptOf(p: Prototype, entries: TasteEntry[]): { id: string; words: string } | null {
  for (const e of entries) {
    if (!aboutFile(p, e)) continue;
    for (const l of e.lines) {
      const k = /^Kept: (.+?)(?: — | - |$)/.exec(l);
      const v = k ? versionNamed(p, k[1]) : null;
      if (k && v) return { id: v.id, words: k[1].trim() };
    }
  }
  return null;
}

/** When this file's versions were last tried, from the session a try left (only a try with notes keeps one). */
export function triedOf(p: Prototype, watchDir: string): string | null {
  let ids: string[] = [];
  try { ids = fs.readdirSync(watchDir).filter(safeId); } catch { return null; }
  const labels = p.versions.map((v) => versionLabel(v)).join("\n");
  let newest: string | null = null;
  for (const id of ids) {
    const dir = path.join(watchDir, id);
    const m = readMeta(dir);
    if (!m || m.title !== `${p.screen} · versions`) continue;
    if (readSteps(dir).map((s) => s.intent).join("\n") !== labels) continue;
    if (!newest || m.startedAt > newest) newest = m.startedAt;
  }
  return newest;
}

/** `card`: the picture's own line, 6 to 9 words, saying only what the picture shows (the file's "card", or none). */
export type Still = { id: string; name: string; idea: string; card: string; still: string | null };

/** What a round kept: a whole version (its frame says so), part of one ("the camera's left side"), or
    something that is no version at all ("the stepper on the right and the bar at the bottom"). */
export type KeptItem = { text: string; versionId: string | null; whole: boolean };
/** How a round ended, from his record: what it kept, and his words on it. `items` empty: nothing kept that
    the record says, so no "Kept" is claimed and only his words are shown. */
/** `also`: when no version was kept whole, what he said of all of them, as a second line (or null). */
export type Verdict = { date: string; items: KeptItem[]; words: string; also?: string | null };

export type Screen = {
  file: string;
  screen: string;
  /** Every version, the current one first, each with its picture (null until it is taken, or when it cannot be). */
  versions: Still[];
  /** Null while the round is open: nothing about it in taste.md yet. */
  verdict: Verdict | null;
  tried: string | null;
  /** Where Try them opens it; null when nothing answers there. */
  url: string | null;
  /** The file's own address, when nothing answers there. */
  away: string | null;
  changedAt: string;
  /** The file could not be read: what is wrong with it, in a line. */
  problem: string | null;
  project: string | null;
};

/** A round whose file is gone, from taste.md: its name, how it ended, and the kept version's picture if one was taken. */
export type EarlierRound = { title: string; verdict: Verdict; still: string | null; namedByKept?: boolean };

/** Does anything answer at this address? A short look, so a stale port never holds the page up. */
async function answers(url: string): Promise<boolean> {
  try { const r = await fetch(url, { signal: AbortSignal.timeout(800), redirect: "manual" }); return r.status < 500; } catch { return false; }
}

/**
 * Where a screen opens. Its file's address when something answers there. A screen of this window itself
 * (Watch, Demos, Prototype) whose file names a window that is no longer running opens here instead: the
 * same screen, on this workspace.
 */
async function whereOf(url: string, port: number): Promise<{ url: string | null; away: string | null }> {
  if (await answers(url)) return { url, away: null };
  try {
    const u = new URL(url);
    if (/^(localhost|127\.0\.0\.1)$/.test(u.hostname) && /^\/(watch|demos|prototype)(\/|$)/.test(u.pathname)) return { url: `http://localhost:${port}${u.pathname}${u.search}`, away: null };
  } catch { /* not an address */ }
  return { url: null, away: url };
}

// ---------- the versions' pictures ----------
/* A still of each version: the screen at a laptop's size with retake.version set to it, as the version
   draws itself. Taken by the window, headless, the first time the page is shown, and again when the
   prototype file or the version's concept files change. Kept in outputs/prototype/<file>/<id>.jpg: beside
   the workspace's other generated pictures, never beside the code, so no picture lands in the repository. */
export const stillsDir = (outRoot: string, file: string) => path.join(outRoot, "prototype", path.basename(file, ".json"));
const mtime = (f: string) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
/** The still of a version, when it is newer than everything it shows. */
function stillOf(outRoot: string, abs: string, id: string): string | null {
  const f = path.join(stillsDir(outRoot, abs), `${id}.jpg`);
  const at = mtime(f);
  if (!at) return null;
  const concept = id === "current" ? 0 : Math.max(mtime(path.join(HERE, "concepts", `${id}.css`)), mtime(path.join(HERE, "concepts", `${id}.js`)));
  return at >= mtime(abs) && at >= concept ? `/prototype-stills/${path.basename(abs, ".json")}/${id}.jpg?v=${Math.round(at)}` : null;
}

let shooting: Promise<void> | null = null;
/** Take what is missing, one screen after another, in one headless browser. The page shows each as it lands. */
function shoot(outRoot: string, todo: { abs: string; url: string; ids: string[] }[]) {
  if (shooting || !todo.length) return;
  shooting = (async () => {
    const { launchChromium } = await import("../browser-home.js");
    const browser = await launchChromium({ headless: true });
    try {
      for (const t of todo) {
        const dir = stillsDir(outRoot, t.abs);
        fs.mkdirSync(dir, { recursive: true });
        // The file the pictures are of, kept with them: when the round is over and its file goes, its pictures still say what they were.
        try { fs.copyFileSync(t.abs, path.join(dir, "prototype.json")); } catch { /* the pictures still come */ }
        for (const id of t.ids) {
          const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
          try {
            await ctx.addInitScript((v) => { try { localStorage.setItem("retake.version", v); } catch { /* storage off */ } }, id);
            const page = await ctx.newPage();
            await page.goto(t.url, { waitUntil: "load", timeout: 20_000 });
            // The picture is taken once the version has drawn itself: its own look switched on, and the
            // page gone quiet (nothing added or changed for a second), not after a guessed time.
            if (id !== "current") await page.waitForFunction((v) => document.documentElement.dataset.concept === v, id, { timeout: 10_000 }).catch(() => {});
            // Its pictures loaded, and nothing still fading or moving in.
            await page.waitForFunction(() => [...document.images].every((i) => i.complete) && document.getAnimations().every((a) => a.playState !== "running" || (a.effect?.getTiming().iterations ?? 1) === Infinity), null, { timeout: 12_000 }).catch(() => {});
            // Every video on screen has drawn its first frame, so no picture is an empty box with "00:00".
            await page.evaluate(() => Promise.all([...document.querySelectorAll("video")].map((v) => (v as HTMLVideoElement).readyState >= 2 ? null
              : new Promise<void>((ok) => { v.addEventListener("loadeddata", () => ok(), { once: true }); try { (v as HTMLVideoElement).load(); } catch { ok(); } setTimeout(ok, 8000); })))).catch(() => {});
            await page.evaluate(() => new Promise<void>((done) => {
              let t = setTimeout(fin, 1000);
              const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(fin, 1000); });
              const cap = setTimeout(fin, 12_000);
              function fin() { mo.disconnect(); clearTimeout(cap); done(); }
              mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
            })).catch(() => {});
            const tmp = path.join(dir, `.${id}.jpg`);
            fs.writeFileSync(tmp, await page.screenshot({ type: "jpeg", quality: 72 }));
            fs.renameSync(tmp, path.join(dir, `${id}.jpg`));
          } catch { /* that one stays a quiet frame */ }
          await ctx.close().catch(() => {});
        }
      }
    } finally { await browser.close().catch(() => {}); }
  })().catch(() => {}).finally(() => { shooting = null; });
}

/** Every screen with versions in the workspace, the newest file first; for one project when given. */
export async function listScreens(root: string, outRoot: string, port: number, project?: string | null, o: { shoot?: boolean } = {}): Promise<Screen[]> {
  const dir = path.join(root, "prototype");
  let files: string[] = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")); } catch { return []; }
  const taste = readTaste(root), picks = readPicks(root);
  const read = files.map((f) => {
    const abs = path.join(dir, f);
    const changedAt = fs.statSync(abs).mtime.toISOString();
    let raw: unknown = null, p: Prototype | null = null, problem: string | null = null;
    try { raw = JSON.parse(fs.readFileSync(abs, "utf8")); p = parsePrototype(raw, f); } catch (e) { problem = (e as Error).message; }
    // A file may say which project it belongs to; one that says none is of the whole workspace.
    const pr = raw && typeof raw === "object" && typeof (raw as { project?: unknown }).project === "string" ? (raw as { project: string }).project : null;
    return { f, abs, p, raw, problem, changedAt, project: pr };
  }).filter((x) => !project || !x.project || x.project === project);
  const todo: { abs: string; url: string; ids: string[] }[] = [];
  const screens = await Promise.all(read.map(async ({ f, abs, p, raw, problem, changedAt, project: pr }): Promise<Screen> => {
    const file = `prototype/${f}`;
    if (!p) return { file, screen: f, versions: [], verdict: null, tried: null, url: null, away: null, changedAt, problem, project: pr };
    const where = /^https?:\/\//i.test(p.url) ? await whereOf(p.url, port) : { url: null, away: p.url || null };
    // A placeholder is no idea: shown nowhere ("Not built yet: the screen as it is." under a real picture is false).
    const idea = (x: string) => /^not built yet\b/i.test(x) ? "" : x;
    const rawV = (raw as { versions?: Record<string, { card?: unknown }> }).versions ?? {};
    const card = (id: string) => { const c = rawV[id]?.card; return typeof c === "string" ? c.replace(/\s+/g, " ").trim() : ""; };
    const versions = p.versions.map((v) => ({ id: v.id, name: v.id === "current" ? "Current" : v.name, idea: idea(v.idea), card: card(v.id), still: stillOf(outRoot, abs, v.id) }));
    const missing = versions.filter((v) => !v.still).map((v) => v.id);
    if (where.url && missing.length) todo.push({ abs, url: where.url, ids: missing });
    const e = taste.find((x) => aboutFile(p, x));
    return { file, screen: p.screen, changedAt, problem: null, project: pr, ...where, versions, verdict: e ? verdictOf(e, p, picks) : null, tried: triedOf(p, path.join(outRoot, "watch")) };
  }));
  if (o.shoot) shoot(outRoot, todo);
  // The rounds still open first (the one next move is there), then the decided ones; the newest first in each.
  return screens.sort((a, b) => Number(!!a.verdict) - Number(!!b.verdict) || b.changedAt.localeCompare(a.changedAt));
}

// ---------- how each round ended, from taste.md ----------
/** One line of an entry, read apart: what it is on ("all the others"), what was kept, the person's words,
    and where they said it. The words are never touched; `raw` is the line as written. */
export type TasteLine = { raw: string; on: string | null; kept: string | null; words: string; note: string | null };

export function readLine(raw: string): TasteLine {
  let rest = raw, note: string | null = null, on: string | null = null, kept: string | null = null;
  const n = /\s*\(((?:said|written|from|in)\b[^()]*)\)\s*$/.exec(rest);
  if (n) { note = n[1]; rest = rest.slice(0, n.index); }
  const k = /^Kept: (.+?)(?: — (?=“)|$)/.exec(rest);
  if (k) { kept = k[1].trim(); rest = rest.slice(k[0].length); }
  else { const o = /^On (.+?): (?=“)/.exec(rest); if (o) { on = o[1]; rest = rest.slice(o[0].length); } }
  return { raw, on, kept, words: rest.trim(), note };
}

/** A pick recorded in docs/design.md's "Picks so far" as part of a version: "Kept from the camera (round 1):
    its left side." with his words. Matched to its round through those words, which taste.md has too. */
export type Pick = { version: string; part: string; words: string };
export function readPicks(root: string): Pick[] {
  let text = "";
  try { text = fs.readFileSync(path.join(root, "docs", "design.md"), "utf8"); } catch { return []; }
  const at = text.indexOf("## Picks so far");
  if (at < 0) return [];
  const end = text.indexOf("\n## ", at + 5);
  const bullets = text.slice(at, end < 0 ? undefined : end).split(/\n(?=- )/).map((b) => b.replace(/\s*\n\s*/g, " "));
  const out: Pick[] = [];
  for (const b of bullets) {
    const m = /^- \*\*Kept from (.+?) \([^)]*\): (.+?)\.\*\*\s*"([^"]+)"/.exec(b);
    if (m) out.push({ version: m[1], part: m[2], words: m[3] });
  }
  return out;
}
/** The first words of a quote, to find it again elsewhere: what he said, not how it was cut. */
const opening = (s: string) => norm(s.replace(/[“”"…]/g, " ")).split(" ").filter(Boolean).slice(0, 7).join(" ");

/**
 * How a round ended, from his record: taste.md's entry about it, and design.md's picks of part of a
 * version found in that entry by his own words. A version kept whole: the last one the entry names (a later
 * pick in the same session replaces an earlier one). Anything else it kept, as written. His words: those
 * on what was kept, last; or what he said on all of them; or the first thing he said. Never more than the
 * record says: with nothing kept in it, no "Kept" is claimed.
 */
export function verdictOf(e: TasteEntry, p: Prototype | null, picks: Pick[] = []): Verdict {
  const lines = e.lines.map(readLine);
  const date = e.heading.split(" · ")[0] ?? "";
  const items: KeptItem[] = [];
  let words = "";
  const keptLines = lines.filter((l) => l.kept);
  const asVersion = p ? keptLines.filter((l) => versionNamed(p, l.kept!)) : [];
  const lastVersion = asVersion.at(-1) ?? null;
  for (const l of keptLines) {
    if (p && versionNamed(p, l.kept!)) { if (l === lastVersion) items.push({ text: l.kept!, versionId: versionNamed(p, l.kept!)!.id, whole: true }); continue; }
    // Without its file, which line is a version cannot be told: the last pick stands, as written.
    if (!p && l !== keptLines.at(-1)) continue;
    items.push({ text: l.kept!, versionId: null, whole: false });
  }
  if (keptLines.length) words = (lastVersion ?? keptLines.at(-1)!).words;
  // Part of a version, from design.md, when his words there are said in this entry too.
  for (const k of picks) {
    const said = lines.find((l) => l.words && norm(l.words.replace(/[“”"]/g, " ")).includes(opening(k.words)));
    if (!said) continue;
    const v = p ? versionNamed(p, k.version) : null;
    const name = k.version.replace(/^the /i, "the ");
    items.push({ text: k.part.replace(/^its /i, `${name}'s `), versionId: v ? v.id : null, whole: false });
    words = said.words;
  }
  const onAll = lines.find((l) => l.on && /^all\b/i.test(l.on) && l.words) ?? null;
  if (!words) words = (onAll ?? lines.find((l) => l.words) ?? lines[0])?.words ?? "";
  // Nothing kept whole: what he said of all of them is how the round ended too, in a line of its own.
  const also = !items.some((i) => i.whole) && onAll && onAll.words !== words ? onAll.words : null;
  return { date, items, words, ...(also ? { also } : {}) };
}

/** The rounds whose files are gone: every taste entry about no file still here, newest first. The kept
    version's picture comes from the copy of its file kept with the pictures, when it was ever shown. */
export function earlierRounds(root: string, outRoot: string, entries: TasteEntry[], here: Prototype[], picks: Pick[] = []): EarlierRound[] {
  const kept: { p: Prototype; dir: string }[] = [];
  try {
    for (const d of fs.readdirSync(path.join(outRoot, "prototype"))) {
      const dir = path.join(outRoot, "prototype", d);
      if (fs.existsSync(path.join(root, "prototype", `${d}.json`))) continue;
      try { kept.push({ p: parsePrototype(JSON.parse(fs.readFileSync(path.join(dir, "prototype.json"), "utf8")), d), dir }); } catch { /* not a round's pictures */ }
    }
  } catch { /* none taken yet */ }
  // A round is an entry that tried versions: it names what it tried, or kept something. A note on a page is not one.
  const isRound = (e: TasteEntry) => /\(/.test(e.heading) || e.lines.some((l) => l.startsWith("Kept: "));
  return entries.filter((e) => isRound(e) && !here.some((p) => aboutFile(p, e))).map((e) => {
    const gone = kept.find((k) => aboutFile(k.p, e)) ?? null;
    const verdict = verdictOf(e, gone?.p ?? null, picks);
    const keptId = verdict.items.find((i) => i.versionId)?.versionId ?? (gone ? "current" : null);
    const f = gone && keptId ? path.join(gone.dir, `${keptId}.jpg`) : null;
    const pic = f && fs.existsSync(f) ? `/prototype-stills/${path.basename(gone!.dir)}/${keptId}.jpg?v=${Math.round(mtime(f))}` : null;
    // A round named only by its count ("round 1", its versions listed as letters) is named by what it kept.
    let title = gone ? gone.p.screen : roundName(e.heading);
    const by = /· round \d+$/.test(title) ? verdict.items.map((i) => /^[A-Z] · (.+)$/.exec(i.text)?.[1]).find(Boolean) : null;
    if (by) title = title.replace(/round \d+$/, by[0].toLowerCase() + by.slice(1));
    return { title, verdict, still: pic, ...(by ? { namedByKept: true } : {}) };
  });
}

/** A round's name from its heading, in the window's one scheme, "Watch · what it tried":
    "Watch's project screen · round 5 (the run as cards with video)" is "Watch · the run as cards with video". */
export function roundName(heading: string): string {
  const seg = heading.split(" · ").slice(1);
  const screen = seg[0] ?? heading;
  const own = /^(.+?)'s (.+)$/.exec(screen.replace(/’/g, "'"));
  const area = own ? own[1] : screen;
  const thing = own && !/^project screen$/i.test(own[2]) ? own[2] : "";
  const round = seg.slice(1).join(" · ");
  const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(round);
  const before = (m ? m[1] : round).trim(), inside = m ? m[2].split(";")[0].trim() : "";
  // What it tried: the words before the brackets, unless they only count ("round 5"); then the words in
  // them, unless those are only a list of names.
  // A list of names ("Current, A, B"; "camera, dailies, set") says nothing of what was tried; a phrase does.
  const list = inside.includes(",") && inside.split(",").every((x) => x.trim().split(/\s+/).length <= 2);
  const what = before && !/^round \d+$/i.test(before) ? before : inside && !list ? inside : before;
  return [area, [thing, what].filter(Boolean).join(", ")].filter(Boolean).join(" · ");
}

/** Each readable prototype file, by its place in the workspace ("prototype/<file>.json"). */
function protosOf(root: string): Map<string, Prototype> {
  const m = new Map<string, Prototype>();
  try {
    for (const f of fs.readdirSync(path.join(root, "prototype")).filter((x) => x.endsWith(".json"))) {
      try { m.set(`prototype/${f}`, parsePrototype(JSON.parse(fs.readFileSync(path.join(root, "prototype", f), "utf8")), f)); } catch { /* shown as its problem */ }
    }
  } catch { /* no folder */ }
  return m;
}

type Deps = { root: string; outRoot: () => string; token: string; port: number };

export function prototypeRoutes(deps: Deps) {
  // One try at a time: its browser is the person's, and a second one on top of it helps nobody.
  let trying: ChildProcess | null = null, tryingFile: string | null = null;
  const open = () => trying && trying.exitCode === null && trying.signalCode === null ? tryingFile : null;
  // The window going away takes the browser it opened with it.
  process.once("exit", () => { if (open()) trying?.kill("SIGTERM"); });
  const page = () => fs.readFileSync(path.join(HERE, "prototype.html"), "utf8")
    .replace("</head>", `<script>window.__retakeToken=${JSON.stringify(deps.token)}</script></head>`);
  const json = (res: http.ServerResponse, status: number, v: unknown) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(v)); };

  return {
    handlePage(req: http.IncomingMessage, res: http.ServerResponse, p: string): boolean {
      // A version's still, as the window took it.
      const st = /^\/prototype-stills\/([A-Za-z0-9._-]+)\/([a-z][a-z0-9-]{0,23})\.jpg$/.exec(p);
      if (st && req.method === "GET") {
        const f = path.join(stillsDir(deps.outRoot(), `${st[1]}.json`), `${st[2]}.jpg`);
        if (st[1].startsWith(".") || !fs.existsSync(f)) { res.writeHead(404); res.end(); return true; }
        res.writeHead(200, { "content-type": "image/jpeg", "cache-control": "max-age=31536000, immutable" });
        res.end(fs.readFileSync(f));
        return true;
      }
      if ((p !== "/prototype" && p !== "/prototype/") || req.method !== "GET") return false;
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store, must-revalidate" });
      res.end(page());
      return true;
    },
    async handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL, p: string, body: () => Promise<string>): Promise<boolean> {
      if (p === "/api/prototype" && req.method === "GET") {
        const project = url.searchParams.get("project");
        const screens = await listScreens(deps.root, deps.outRoot(), deps.port, project && /^[a-z0-9][a-z0-9-]*$/.test(project) ? project : null, { shoot: true });
        const earlier = earlierRounds(deps.root, deps.outRoot(), readTaste(deps.root), [...protosOf(deps.root).values()], readPicks(deps.root));
        // His words, shown with the spelling fixed and nothing else; taste.md keeps them as typed.
        // A kept head as a person reads it: "the instrument as the left side", not "The instrument (maximal)…".
        const tidy = (t: string) => t.replace(/\s*\((?:minimal|balanced|maximal)\)/gi, "").replace(/^The /, "the ");
        const spelt = (v: Verdict | null) => v ? { ...v, words: fixSpelling(v.words), ...(v.also ? { also: fixSpelling(v.also) } : {}), items: v.items.map((i) => ({ ...i, text: tidy(i.text) })) } : v;
        json(res, 200, { screens: screens.map((x) => ({ ...x, verdict: spelt(x.verdict) })), earlier: earlier.map((r) => ({ ...r, verdict: spelt(r.verdict) })), open: open(), shooting: !!shooting });
        return true;
      }
      if (p === "/api/prototype/try" && req.method === "POST") {
        let b: { file?: unknown; version?: unknown } = {};
        try { b = JSON.parse((await body()) || "{}"); } catch { /* an empty body */ }
        const file = typeof b.file === "string" ? b.file : "";
        if (!/^prototype\/[A-Za-z0-9._-]+\.json$/.test(file)) { json(res, 400, { error: "no such prototype file" }); return true; }
        if (open()) { json(res, 409, { error: "Versions are already open in a browser. Press Done there first." }); return true; }
        const s = (await listScreens(deps.root, deps.outRoot(), deps.port)).find((x) => x.file === file);
        if (!s || s.problem) { json(res, 404, { error: s?.problem ?? "no such prototype file" }); return true; }
        if (!s.url) { json(res, 409, { error: `Nothing is running at ${s.away}.` }); return true; }
        // The command a person would type, run for them: `retake watch prototype <file> <url>`.
        // A picture pressed: the version to start on. Read by the command when it opens the browser (RETAKE_PROTOTYPE_START).
        const start = typeof b.version === "string" && s.versions.some((v) => v.id === b.version) ? b.version : null;
        const child = spawn(process.execPath, [...process.execArgv, process.argv[1], "watch", "prototype", file, s.url], { cwd: deps.root, env: { ...process.env, ...(start ? { RETAKE_PROTOTYPE_START: start } : {}) }, stdio: "ignore" });
        trying = child; tryingFile = file;
        child.on("error", () => { if (trying === child) { trying = null; tryingFile = null; } });
        json(res, 200, { open: file });
        return true;
      }
      return false;
    },
  };
}
