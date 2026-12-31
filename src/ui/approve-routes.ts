/**
 * Screening (was "To approve"), in the window (src/approve/store.ts): what an agent finished, laid out for the
 * person to decide on one item at a time.
 *
 *   GET  /watch/screening                the page (/watch/approve leads there)
 *   GET  /approve-files/<id>/<file>      an item's media: only files inside approve/<id>/
 *   GET  /api/approve[?project=]         { waiting, decided, sent } for that project's screen
 *   GET  /api/approve/count              { waiting }: how many wait, every project and release
 *   POST /api/approve/send               { decisions: [{ id, verdict, choice?, comment? }] }: the person's Send
 *
 * The verdicts are drafts in the page until Send, so nothing reaches the agent half-decided.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { forProject, isWaiting, listItems, mediaKind, mediaPath, readSends, sendDecisions, shortOf, type Draft, type Item } from "../approve/store.js";
import { listProjects } from "../watch/projects.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));

const TYPES: Record<string, string> = {
  ".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml",
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".txt": "text/plain; charset=utf-8",
};

export type ApproveDeps = { root: string; token: string };

/** The project the page and Watch's row are about: the one asked for, else the first. */
function projectOf(root: string, asked: string | null) {
  const all = listProjects(root);
  return { all, chosen: all.find((p) => p.id === asked) ?? all[0] ?? null };
}

/** How many wait for the person on this project's screen. */
export function waitingCount(root: string, project: string | null): number {
  const { all, chosen } = projectOf(root, project);
  return forProject(listItems(root).filter(isWaiting), chosen, all).length;
}

const fileUrl = (id: string, f: string) => `/approve-files/${id}/${f.split("/").map(encodeURIComponent).join("/")}`;

function view(i: Item) {
  return {
    id: i.id, title: i.title, short: i.short ?? shortOf(i.title), what: i.what, look: i.look, made: i.made,
    media: i.media.map((m) => ({
      src: fileUrl(i.id, m.file), kind: mediaKind(m.file), caption: m.caption ?? null, file: m.file,
      still: m.still ? fileUrl(i.id, m.still) : null, poster: m.poster ? fileUrl(i.id, m.poster) : null, url: m.url ?? null, width: m.width ?? null, mark: m.mark ?? null,
    })),
    ask: i.ask ?? null, decision: i.decision ? { ...i.decision, pictures: (i.decision.pictures ?? []).map((f) => fileUrl(i.id, f)) } : null, project: i.project ?? null, release: i.release ?? null,
    firstLook: i.firstLook ?? null,
    changes: (i.changes ?? []).map((c) => ({ file: c.file, kept: fileUrl(i.id, c.kept), approved: c.approved })),
  };
}

export function approveRoutes(deps: ApproveDeps) {
  const page = () => fs.readFileSync(path.join(HERE, "approve.html"), "utf8")
    .replace("</head>", `<script>window.__retakeToken=${JSON.stringify(deps.token)}</script></head>`);
  const json = (res: http.ServerResponse, code: number, body: unknown) => {
    if (res.headersSent) { res.end(); return true; }
    res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
    return true;
  };

  function sendFile(f: string, req: http.IncomingMessage, res: http.ServerResponse) {
    const size = fs.statSync(f).size;
    const type = TYPES[path.extname(f).toLowerCase()] ?? "application/octet-stream";
    // A page an agent made runs in a sandbox of its own: it never shares the window's origin (or its token).
    const head: Record<string, string | number> = { "content-type": type, "accept-ranges": "bytes", "cache-control": "no-store", "x-content-type-options": "nosniff" };
    if (/^text\/html|^image\/svg/.test(type)) head["content-security-policy"] = "sandbox allow-scripts allow-forms";
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? "");
    const pipe = (s: fs.ReadStream) => { s.on("error", () => { if (!res.headersSent) res.writeHead(500); res.end(); }); s.pipe(res); };
    if (range && size > 0) {
      const start = Number(range[1] || 0), end = Math.min(range[2] ? Number(range[2]) : size - 1, size - 1);
      if (start > end || start >= size) { res.writeHead(416, { "content-range": `bytes */${size}` }); return res.end(); }
      res.writeHead(206, { ...head, "content-range": `bytes ${start}-${end}/${size}`, "content-length": end - start + 1 });
      return req.method === "HEAD" ? res.end() : pipe(fs.createReadStream(f, { start, end }));
    }
    res.writeHead(200, { ...head, "content-length": size });
    return req.method === "HEAD" ? res.end() : pipe(fs.createReadStream(f));
  }

  /** The page and the media: no token, like the window's own pages. */
  function handlePage(req: http.IncomingMessage, res: http.ServerResponse, p: string): boolean {
    if (req.method !== "GET" && req.method !== "HEAD") return false;
    // The old address leads to the new one, the #part kept by the browser.
    if (p === "/watch/approve" || p === "/watch/approve/") { res.writeHead(302, { location: "/watch/screening" }); res.end(); return true; }
    if (p === "/watch/screening" || p === "/watch/screening/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(page());
      return true;
    }
    const m = /^\/approve-files\/([^/]+)\/(.+)$/.exec(p);
    if (m || p.startsWith("/approve-files/")) {
      const f = m ? mediaPath(deps.root, m[1], m[2]) : null;
      if (!f) return json(res, 404, { error: "not found" });
      sendFile(f, req, res);
      return true;
    }
    return false;
  }

  /** /api/approve…, after the window's guard has passed it. */
  async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL, p: string, readBody: () => Promise<string>): Promise<boolean> {
    // How many wait in Screening, across every project and release: the header's "Screening · N" on every page.
    if (p === "/api/approve/count" && req.method === "GET") return json(res, 200, { waiting: listItems(deps.root).filter(isWaiting).length });
    if (p === "/api/approve" && req.method === "GET") {
      const { all, chosen } = projectOf(deps.root, url.searchParams.get("project"));
      const mine = forProject(listItems(deps.root), chosen, all);
      const sends = readSends(deps.root);
      return json(res, 200, {
        project: chosen ? { id: chosen.id, name: chosen.name } : null,
        projects: all.map((x) => ({ id: x.id, name: x.name })),
        waiting: mine.filter(isWaiting).map(view),
        // Newest first: what was just decided is at the top.
        // A release line still waiting for its still is neither: it is the agent's, not the person's.
        decided: mine.filter((i) => i.decision && i.decision.verdict !== "later").sort((a, b) => b.decision!.at.localeCompare(a.decision!.at)).map(view),
        sent: sends.at(-1) ?? null,
      });
    }
    if (p === "/api/approve/send" && req.method === "POST") {
      let b: { decisions?: Draft[] };
      try { b = JSON.parse((await readBody()) || "{}"); } catch { return json(res, 400, { error: "That could not be read. Reload the page and send again." }); }
      try { return json(res, 200, { sent: sendDecisions(deps.root, b.decisions ?? []) }); }
      catch (e) { return json(res, 409, { error: (e as Error).message }); }
    }
    return false;
  }

  return { handlePage, handleApi };
}
