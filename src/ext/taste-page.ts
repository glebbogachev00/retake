/**
 * The taste score's pick page, served by `retake taste score` on loopback.
 *
 *   GET  /                          the page (src/ui/taste.html)
 *   GET  /api/state                 the newest round: its pairs, which are picked, the next one, its sentence when done
 *   GET  /pic/<round>/<id>/<side>   one side's picture (which screen it is stays on the server until the end)
 *   POST /api/pick   { round, id, side }   → { ask }: true when the plain one won, so the page asks why
 *   POST /api/why    { round, id, words }  → their line into the round and taste.md
 *   GET  /api/reveal?round=<n>      once the round is finished: which side was which, what shaping changed
 *   POST /api/finish { round }      every pair picked: close the round (until then any pick can change)
 *   GET  /api/diff/<round>/<id>     where the two sides differ, as left/right spots (never which side is shaped)
 *   POST /api/round                 shape the next round with taste.md as it is now
 *
 * The window's guard (src/ui/guard.ts) stands in front of everything but the page itself: loopback, this port, no
 * cross-site request, JSON only, and the page's own token.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkRequest, newToken, readBodyLimited } from "../ui/guard.js";
import { launchChromium } from "../browser-home.js";
import { differencesFile } from "./taste-diff.js";
import { finish, listRounds, pick, picture, plainFile, prepareRound, readPicks, readRound, roundDir, scoreSentence, tally, why } from "./taste-score.js";
import type { Ask } from "./taste-shape.js";

const UI = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "ui");

export function scoreServer(o: { root: string; out: string; port: number; ask: Ask | null; log?: (l: string) => void }): { server: http.Server; startRound: () => void } {
  const token = newToken();
  let preparing: { done: number; total: number } | null = null;
  let failed: string | null = null;

  const startRound = () => {
    if (preparing || !o.ask) return;
    preparing = { done: 0, total: 0 };
    failed = null;
    prepareRound({ root: o.root, out: o.out, ask: o.ask, log: o.log, onProgress: (done, total) => { preparing = { done, total }; } })
      .catch((e) => { failed = (e as Error).message; o.log?.(`✗ ${failed}`); })
      .finally(() => { preparing = null; });
  };

  // One headless browser, opened the first time a pair's differences are measured, shut a minute after the last.
  let browser: Promise<import("playwright").Browser> | null = null, idle: NodeJS.Timeout | null = null;
  const diffs = async (file: string, a: string, b: string) => {
    if (idle) clearTimeout(idle);
    try { return await differencesFile(() => (browser ??= launchChromium({ headless: true })), file, a, b); }
    catch (e) { o.log?.(`✗ differences: ${(e as Error).message}`); return null; }
    finally { idle = setTimeout(() => { const b = browser; browser = null; b?.then((x) => x.close()).catch(() => {}); }, 60_000); idle.unref(); }
  };

  const json = (res: http.ServerResponse, status: number, v: unknown) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(v)); };

  function state() {
    if (preparing) return { preparing };
    const n = listRounds(o.out).at(-1);
    const r = n ? readRound(o.out, n) : null;
    if (!r) return { none: true, failed, canShape: !!o.ask };
    const p = readPicks(o.out, r.round);
    const t = tally(r, p);
    const next = r.pairs.find((x) => !p.picks[x.id]) ?? null;
    return {
      round: r.round, total: r.pairs.length, picked: r.pairs.filter((x) => p.picks[x.id]).length,
      next: next ? { id: next.id, name: next.name, n: r.pairs.indexOf(next) + 1 } : null,
      // The dots: each pair, and the side kept so far (left or right, which says nothing about which is shaped).
      pairs: r.pairs.map((x) => ({ id: x.id, name: x.name, side: p.picks[x.id]?.side ?? null })),
      open: !!p.open, all: t.all, done: t.done, sentence: scoreSentence(o.out, r.round), missed: r.missed.map((m) => m.name), failed, canShape: !!o.ask,
    };
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    try {
      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/brand.css")) {
        const page = url.pathname === "/";
        const body = fs.readFileSync(path.join(UI, page ? "taste.html" : "brand.css"), "utf8");
        res.writeHead(200, { "content-type": page ? "text/html; charset=utf-8" : "text/css", "cache-control": "no-store" });
        res.end(page ? body.replace("__TOKEN__", token) : body);
        return;
      }
      const no = checkRequest(req, { token, port: o.port, write: req.method !== "GET", maxBody: 64 * 1024 });
      if (no) return json(res, no.status, { error: no.error });
      const body = req.method === "POST" ? JSON.parse((await readBodyLimited(req, 64 * 1024)) || "{}") as Record<string, unknown> : {};

      if (req.method === "GET" && url.pathname === "/api/state") return json(res, 200, state());
      const m = /^\/pic\/(\d+)\/([a-z0-9-]+)\/(left|right)$/.exec(url.pathname);
      if (req.method === "GET" && m) {
        const r = readRound(o.out, Number(m[1]));
        const f = r ? picture(o.out, r, m[2], m[3] as "left" | "right") : null;
        if (!f || !fs.existsSync(f)) return json(res, 404, { error: "no such picture" });
        res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store" });
        res.end(fs.readFileSync(f));
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/pick") {
        const side = body.side === "left" || body.side === "right" ? body.side : null;
        if (!side) return json(res, 400, { error: "side is left or right" });
        return json(res, 200, pick({ out: o.out, round: Number(body.round), id: String(body.id), side }));
      }
      if (req.method === "POST" && url.pathname === "/api/why") {
        const f = why({ root: o.root, out: o.out, round: Number(body.round), id: String(body.id), words: String(body.words ?? "").slice(0, 2000) });
        return json(res, 200, { ok: true, taste: !!f });
      }
      if (req.method === "GET" && url.pathname === "/api/reveal") {
        const n = Number(url.searchParams.get("round"));
        const r = readRound(o.out, n);
        if (!r) return json(res, 404, { error: "no such round" });
        const p = readPicks(o.out, n);
        if (!tally(r, p).done) return json(res, 409, { error: "the round is not finished" });
        return json(res, 200, { round: n, sentence: scoreSentence(o.out, n), pairs: r.pairs.map((x) => ({ id: x.id, name: x.name, left: x.left, kept: p.picks[x.id].kept, why: p.why[x.id] || null, changes: x.changes })) });
      }
      if (req.method === "POST" && url.pathname === "/api/finish") {
        finish({ root: o.root, out: o.out, round: Number(body.round) });
        return json(res, 200, { ok: true });
      }
      const d = /^\/api\/diff\/(\d+)\/([a-z0-9-]+)$/.exec(url.pathname);
      if (req.method === "GET" && d) {
        const n = Number(d[1]), r = readRound(o.out, n), pair = r?.pairs.find((x) => x.id === d[2]);
        if (!r || !pair) return json(res, 404, { error: "no such pair" });
        const dir = roundDir(o.out, n);
        const got = await diffs(path.join(dir, `${pair.id}.diff.json`), plainFile(o.out, pair.id), path.join(dir, `${pair.id}.shaped.html`));
        if (!got) return json(res, 200, { left: [], right: [], width: 1440 });
        const leftIs = pair.left;
        return json(res, 200, { width: got.width, left: got[leftIs], right: got[leftIs === "plain" ? "shaped" : "plain"] });
      }
      if (req.method === "POST" && url.pathname === "/api/round") {
        if (!o.ask) return json(res, 409, { error: "shaping needs the claude CLI signed in on this machine" });
        startRound();
        return json(res, 200, { ok: true });
      }
      json(res, 404, { error: "not found" });
    } catch (e) {
      json(res, 400, { error: (e as Error).message });
    }
  });
  return { server, startRound };
}
