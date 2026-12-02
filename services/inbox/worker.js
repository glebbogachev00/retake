/**
 * Retake test inboxes: addresses a test person can be given, read back by Retake.
 *
 * Every Retake workspace that asks gets an id and a private key. Mail to
 * <anything>.<id>@inbox.useretake.app is kept for 24 hours, and only the
 * holder of that workspace's key can read it. Nothing else is stored.
 *
 * Mail arrives from Forward Email, which receives for inbox.useretake.app and
 * POSTs each message here as JSON (its free plan does not sign the request, so
 * a message is only accepted from Forward Email's own mail servers).
 *
 *   POST /in                      Forward Email's delivery (mx1/mx2.forwardemail.net only)
 *   POST /workspaces              a new workspace: { id, key, domain }
 *   GET  /mail?to=&since=         the workspace's mail, newest first (Authorization: Bearer <key>)
 *   GET  /                        a line saying what this is
 */

const DOMAIN = "inbox.useretake.app";
const KEEP_MS = 24 * 60 * 60 * 1000;
const PER_WORKSPACE_PER_DAY = 300;
const NEW_WORKSPACES_PER_IP_PER_DAY = 20;
const SENDERS = ["mx1.forwardemail.net", "mx2.forwardemail.net"];

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const now = () => Date.now();

async function sha256(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomId(n, alphabet = "abcdefghijkmnpqrstuvwxyz23456789") {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return [...b].map((x) => alphabet[x % alphabet.length]).join("");
}

/** The addresses Forward Email's servers have today, looked up and kept for ten minutes. */
let senders = { at: 0, ips: new Set() };
async function senderIps() {
  if (now() - senders.at < 10 * 60 * 1000 && senders.ips.size) return senders.ips;
  const ips = new Set();
  for (const host of SENDERS) for (const type of ["A", "AAAA"]) {
    try {
      const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${host}&type=${type}`, { headers: { accept: "application/dns-json" } });
      const d = await r.json();
      for (const a of d.Answer ?? []) if (a.type === 1 || a.type === 28) ips.add(String(a.data).toLowerCase());
    } catch { /* the other lookups still count */ }
  }
  if (ips.size) senders = { at: now(), ips };
  return ips;
}

/** The links in a message, from its HTML first, then its text. */
export function linksOf(html, text) {
  const out = [];
  const seen = new Set();
  const add = (u) => { u = u.replace(/&amp;/g, "&").trim(); if (/^https?:\/\//i.test(u) && !seen.has(u)) { seen.add(u); out.push(u); } };
  for (const m of String(html ?? "").matchAll(/href\s*=\s*["']([^"']+)["']/gi)) add(m[1]);
  for (const m of String(text ?? "").matchAll(/https?:\/\/[^\s<>()"']+/gi)) add(m[0].replace(/[.,;:!?]+$/, ""));
  return out.slice(0, 50);
}

/** The workspace a recipient belongs to: the part after the last dot before the @. */
export function workspaceOf(address) {
  const a = String(address ?? "").trim().toLowerCase();
  const at = a.lastIndexOf("@");
  if (at < 0 || a.slice(at + 1) !== DOMAIN) return null;
  const local = a.slice(0, at);
  const dot = local.lastIndexOf(".");
  if (dot <= 0) return null;
  const id = local.slice(dot + 1);
  return /^[a-z0-9]{6,16}$/.test(id) ? { id, name: local.slice(0, dot), address: a } : null;
}

async function receive(req, env) {
  const ip = (req.headers.get("cf-connecting-ip") ?? "").toLowerCase();
  if (!(await senderIps()).has(ip)) return json(403, { error: "only Forward Email delivers here" });
  let m;
  try { m = await req.json(); } catch { return json(400, { error: "not JSON" }); }
  const to = new Set();
  for (const r of [m?.session?.recipient, ...(Array.isArray(m?.recipients) ? m.recipients : [])]) if (r) to.add(String(r).toLowerCase());
  const subject = String(m?.subject ?? "").slice(0, 500);
  const from = String(m?.from?.text ?? m?.from?.value?.[0]?.address ?? "").slice(0, 300);
  const text = String(m?.text ?? "").slice(0, 100_000);
  const html = String(m?.html ?? "").slice(0, 200_000);
  const links = JSON.stringify(linksOf(html, text));
  let kept = 0;
  for (const address of to) {
    const w = workspaceOf(address);
    if (!w) continue;
    const known = await env.DB.prepare("SELECT 1 FROM workspaces WHERE id = ?").bind(w.id).first();
    if (!known) continue;
    const today = await env.DB.prepare("SELECT COUNT(*) AS n FROM messages WHERE workspace = ? AND received_at > ?").bind(w.id, now() - KEEP_MS).first();
    if ((today?.n ?? 0) >= PER_WORKSPACE_PER_DAY) continue;
    await env.DB.prepare("INSERT INTO messages (workspace, to_name, to_addr, from_addr, subject, text, html, links, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(w.id, w.name, w.address, from, subject, text, html, links, now()).run();
    kept++;
  }
  // Always a 200 for Forward Email, so a message for nobody is not retried.
  return json(200, { kept });
}

async function newWorkspace(req, env) {
  const ip = req.headers.get("cf-connecting-ip") ?? "";
  const ipHash = await sha256(`ip:${ip}`);
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM workspaces WHERE ip_hash = ? AND created_at > ?").bind(ipHash, now() - KEEP_MS).first();
  if ((recent?.n ?? 0) >= NEW_WORKSPACES_PER_IP_PER_DAY) return json(429, { error: "too many new workspaces from here today" });
  const id = randomId(10);
  const key = randomId(40, "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789");
  await env.DB.prepare("INSERT INTO workspaces (id, key_hash, ip_hash, created_at) VALUES (?, ?, ?, ?)").bind(id, await sha256(key), ipHash, now()).run();
  return json(200, { id, key, domain: DOMAIN, example: `test-admin.${id}@${DOMAIN}` });
}

async function readMail(req, env, url) {
  const auth = req.headers.get("authorization") ?? "";
  const key = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!key) return json(401, { error: "needs the workspace key" });
  const w = await env.DB.prepare("SELECT id FROM workspaces WHERE key_hash = ?").bind(await sha256(key)).first();
  if (!w) return json(401, { error: "that key opens no workspace" });
  const since = Math.max(Number(url.searchParams.get("since") ?? 0) || 0, now() - KEEP_MS);
  const to = (url.searchParams.get("to") ?? "").trim().toLowerCase();
  const name = to.includes("@") ? workspaceOf(to)?.name ?? "\u0000" : to;
  const rows = name
    ? await env.DB.prepare("SELECT id, to_addr, from_addr, subject, text, html, links, received_at FROM messages WHERE workspace = ? AND to_name = ? AND received_at > ? ORDER BY received_at DESC LIMIT 20").bind(w.id, name, since).all()
    : await env.DB.prepare("SELECT id, to_addr, from_addr, subject, text, html, links, received_at FROM messages WHERE workspace = ? AND received_at > ? ORDER BY received_at DESC LIMIT 20").bind(w.id, since).all();
  return json(200, {
    workspace: w.id,
    messages: (rows.results ?? []).map((r) => ({ id: r.id, to: r.to_addr, from: r.from_addr, subject: r.subject, text: r.text, html: r.html, links: JSON.parse(r.links || "[]"), at: new Date(r.received_at).toISOString() })),
  });
}

// Anything older than a day is gone. Run before mail is kept or read, so the limit holds even
// where a schedule can't run (Cloudflare schedules need a workers.dev address).
const forget = (env) => env.DB.prepare("DELETE FROM messages WHERE received_at < ?").bind(now() - KEEP_MS).run();

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname === "/in" && req.method === "POST") { await forget(env); return await receive(req, env); }
      if (url.pathname === "/workspaces" && req.method === "POST") return await newWorkspace(req, env);
      if (url.pathname === "/mail" && req.method === "GET") { await forget(env); return await readMail(req, env, url); }
      if (url.pathname === "/" && req.method === "GET") return new Response("Retake test inboxes. Mail to <name>.<workspace>@inbox.useretake.app is kept for 24 hours for that workspace only.\n", { headers: { "content-type": "text/plain; charset=utf-8" } });
      return json(404, { error: "not here" });
    } catch (e) {
      return json(500, { error: "the inbox could not do that just now" });
    }
  },
  // Also hourly, where a schedule is set up (a self-hosted copy with a workers.dev address).
  async scheduled(_event, env) { await forget(env); },
};
