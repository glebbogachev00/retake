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

/**
 * What was kept of this file's versions, from taste.md, or null. An entry is about this file when it is
 * about its screen and either names most of its versions in its heading (as a round's heading does), or
 * its "Kept:" names one of the file's own versions. "Kept: Current" in an entry that names no versions
 * is about this file only when no other file is of the same screen: otherwise nobody can say which.
 */
export function keptOf(p: Prototype, entries: TasteEntry[], sameScreen: number): string | null {
  const screen = norm(p.screen);
  const others = p.versions.filter((v) => v.id !== "current");
  for (const e of entries) {
    const h = norm(e.heading);
    if (!h.includes(screen)) continue;
    const rest = h.slice(h.indexOf(screen) + screen.length);
    const named = others.filter((v) => rest.includes(bare(v.name))).length;
    const roundOfThis = named > 0 && named * 2 >= others.length;
    for (const l of e.lines) {
      const k = /^Kept: (.+?)(?: — | - |$)/.exec(l);
      if (!k) continue;
      const what = norm(k[1]);
      const v = p.versions.find((x) => what.startsWith(norm(versionLabel(x))) || (x.id !== "current" && what.startsWith(bare(x.name))));
      if (!v) continue;   // a pick of something else (the switcher, say), not of a version
      if (v.id !== "current" || roundOfThis || (!/[(]/.test(rest) && sameScreen === 1)) return k[1].trim();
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

export type Screen = {
  file: string;
  screen: string;
  /** The versions besides the current one, by name, in the file's order. */
  versions: { id: string; name: string; spectrum: string | null }[];
  kept: string | null;
  tried: string | null;
  /** Where Try them opens it, and where the card's picture shows it live; null when nothing answers there. */
  url: string | null;
  /** The file's own address, when nothing answers there. */
  away: string | null;
  changedAt: string;
  /** The file could not be read: what is wrong with it, in a line. */
  problem: string | null;
  project: string | null;
};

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

/** Every screen with versions in the workspace, the newest file first; for one project when given. */
export async function listScreens(root: string, outRoot: string, port: number, project?: string | null): Promise<Screen[]> {
  const dir = path.join(root, "prototype");
  let files: string[] = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")); } catch { return []; }
  const taste = readTaste(root);
  const read = files.map((f) => {
    const abs = path.join(dir, f);
    const changedAt = fs.statSync(abs).mtime.toISOString();
    let raw: unknown = null, p: Prototype | null = null, problem: string | null = null;
    try { raw = JSON.parse(fs.readFileSync(abs, "utf8")); p = parsePrototype(raw, f); } catch (e) { problem = (e as Error).message; }
    // A file may say which project it belongs to; one that says none is of the whole workspace.
    const pr = raw && typeof raw === "object" && typeof (raw as { project?: unknown }).project === "string" ? (raw as { project: string }).project : null;
    return { f, p, problem, changedAt, project: pr };
  }).filter((x) => !project || !x.project || x.project === project);
  const screens = await Promise.all(read.map(async ({ f, p, problem, changedAt, project: pr }): Promise<Screen> => {
    const file = `prototype/${f}`;
    if (!p) return { file, screen: f, versions: [], kept: null, tried: null, url: null, away: null, changedAt, problem, project: pr };
    const same = read.filter((x) => x.p && norm(x.p.screen) === norm(p.screen)).length;
    const where = /^https?:\/\//i.test(p.url) ? await whereOf(p.url, port) : { url: null, away: p.url || null };
    return {
      file, screen: p.screen, changedAt, problem: null, project: pr, ...where,
      versions: p.versions.filter((v) => v.id !== "current").map((v) => ({ id: v.id, name: v.name, spectrum: v.spectrum ?? null })),
      kept: keptOf(p, taste, same), tried: triedOf(p, path.join(outRoot, "watch")),
    };
  }));
  return screens.sort((a, b) => b.changedAt.localeCompare(a.changedAt));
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
      if ((p !== "/prototype" && p !== "/prototype/") || req.method !== "GET") return false;
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store, must-revalidate" });
      res.end(page());
      return true;
    },
    async handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL, p: string, body: () => Promise<string>): Promise<boolean> {
      if (p === "/api/prototype" && req.method === "GET") {
        const project = url.searchParams.get("project");
        const screens = await listScreens(deps.root, deps.outRoot(), deps.port, project && /^[a-z0-9][a-z0-9-]*$/.test(project) ? project : null);
        json(res, 200, { screens, taste: readTaste(deps.root), open: open() });
        return true;
      }
      if (p === "/api/prototype/try" && req.method === "POST") {
        let b: { file?: unknown } = {};
        try { b = JSON.parse((await body()) || "{}"); } catch { /* an empty body */ }
        const file = typeof b.file === "string" ? b.file : "";
        if (!/^prototype\/[A-Za-z0-9._-]+\.json$/.test(file)) { json(res, 400, { error: "no such prototype file" }); return true; }
        if (open()) { json(res, 409, { error: "Versions are already open in a browser. Press Done there first." }); return true; }
        const s = (await listScreens(deps.root, deps.outRoot(), deps.port)).find((x) => x.file === file);
        if (!s || s.problem) { json(res, 404, { error: s?.problem ?? "no such prototype file" }); return true; }
        if (!s.url) { json(res, 409, { error: `Nothing is running at ${s.away}.` }); return true; }
        // The command a person would type, run for them: `retake watch prototype <file> <url>`.
        const child = spawn(process.execPath, [...process.execArgv, process.argv[1], "watch", "prototype", file, s.url], { cwd: deps.root, env: process.env, stdio: "ignore" });
        trying = child; tryingFile = file;
        child.on("error", () => { if (trying === child) { trying = null; tryingFile = null; } });
        json(res, 200, { open: file });
        return true;
      }
      return false;
    },
  };
}
