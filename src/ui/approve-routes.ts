/**
 * Screening (was "To approve"), in the window (src/approve/store.ts): what an agent finished, laid out for the
 * person to decide on one item at a time.
 *
 *   GET  /watch/screening                the page (/watch/approve leads there)
 *   GET  /approve-files/<id>/<file>      an item's media: only files inside approve/<id>/; a page opened from
 *                                        Screening (?from=screening) carries a thin bar back to its item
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
import { forProject, isWaiting, listItems, mediaKind, mediaPath, readItem, readSends, sendDecisions, shortOf, type Draft, type Item } from "../approve/store.js";
import { listProjects } from "../watch/projects.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));

const TYPES: Record<string, string> = {
  ".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml",
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".txt": "text/plain; charset=utf-8",
};

export type ApproveDeps = { root: string; token: string };

const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Where Back from an item's live page lands: the item itself while it waits, else the list of decided ones. */
export const screeningPlace = (i: Item) => `/watch/screening#${isWaiting(i) ? i.id : "decided"}`;

/**
 * The one way back from a live page opened from Screening (2 Jan: "when I click on Try them live, the motion page,
 * I cannot go back"): a thin bar in Retake's look across the top, "← Back to Screening" and the item's short name.
 * It sits in the page's flow, so it pushes the page down and never covers the page's own controls. Its styles are
 * all its own, scoped to its id, so the page's styles cannot reach it and it reaches nothing of the page's.
 */
export function backBar(i: Item): string {
  const css = "#retake-back{all:initial;box-sizing:border-box;display:flex;align-items:center;gap:10px;width:100%;min-height:44px;margin:0;padding:0 20px;"
    + "background:#fbfaf7;color:#252720;border-bottom:1.5px solid #252720;font:500 14px/1.3 -apple-system,BlinkMacSystemFont,\"Segoe UI\",Helvetica,Arial,sans-serif;"
    + "-webkit-font-smoothing:antialiased;position:relative;z-index:2147483647;flex:none;grid-column:1/-1;align-self:stretch}"
    + "#retake-back a{all:unset;display:inline-flex;align-items:center;gap:7px;min-height:44px;font-weight:650;color:inherit;cursor:pointer;white-space:nowrap}"
    + "#retake-back a:hover{text-decoration:underline;text-underline-offset:3px}"
    + "#retake-back a:focus-visible{outline:2px solid #8a601e;outline-offset:2px;border-radius:3px}"
    + "#retake-back .d{color:#b3b2a7}#retake-back .t{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#72736b}"
    + "@media (prefers-color-scheme:dark){#retake-back{background:#151512;color:#ecebe3;border-bottom-color:#ecebe3}#retake-back .d{color:#5e5d55}#retake-back .t{color:#9d9c91}#retake-back a:focus-visible{outline-color:#e6b562}}"
    + "@media print{#retake-back{display:none}}";
  return `<style>${css}</style><nav id="retake-back" aria-label="Retake"><a href="${escHtml(screeningPlace(i))}"><span aria-hidden="true">←</span>Back to Screening</a>`
    + `<span class="d" aria-hidden="true">·</span><span class="t">${escHtml(i.short ?? shortOf(i.title))}</span></nav>`;
}

/** The page with the bar as the first thing in its body (or first of all, when it has no body tag). */
export function withBackBar(html: string, i: Item): string {
  const bar = backBar(i);
  const body = /<body\b[^>]*>/i.exec(html);
  if (body) return html.slice(0, body.index + body[0].length) + bar + html.slice(body.index + body[0].length);
  const head = /<\/head\s*>/i.exec(html);
  if (head) return html.slice(0, head.index + head[0].length) + bar + html.slice(head.index + head[0].length);
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  return doctype ? doctype[0] + bar + html.slice(doctype[0].length) : bar + html;
}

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

  function sendFile(f: string, req: http.IncomingMessage, res: http.ServerResponse, back?: Item | null) {
    const size = fs.statSync(f).size;
    const type = TYPES[path.extname(f).toLowerCase()] ?? "application/octet-stream";
    // A page an agent made runs in a sandbox of its own: it never shares the window's origin (or its token).
    const head: Record<string, string | number> = { "content-type": type, "accept-ranges": "bytes", "cache-control": "no-store", "x-content-type-options": "nosniff" };
    if (/^text\/html|^image\/svg/.test(type)) head["content-security-policy"] = "sandbox allow-scripts allow-forms";
    // Opened from Screening, in the same tab: the page whole, with the bar back to its item on top.
    if (back && /^text\/html/.test(type)) {
      const body = Buffer.from(withBackBar(fs.readFileSync(f, "utf8"), back), "utf8");
      res.writeHead(200, { ...head, "content-length": body.length });
      return res.end(req.method === "HEAD" ? undefined : body);
    }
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
      const fromScreening = new URL(req.url ?? "/", "http://x").searchParams.get("from") === "screening";
      sendFile(f, req, res, fromScreening && m ? readItem(deps.root, m[1]) : null);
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
