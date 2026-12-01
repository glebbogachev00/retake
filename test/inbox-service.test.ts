// The test-inbox service (services/inbox/worker.js), run here against a local SQLite in place of
// Cloudflare's D1: who may deliver, who may read, and what is kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
// @ts-expect-error plain JavaScript, deployed as it is
import worker, { linksOf, workspaceOf } from "../services/inbox/worker.js";

function d1() {
  const db = new DatabaseSync(":memory:");
  db.exec(fs.readFileSync(new URL("../services/inbox/schema.sql", import.meta.url), "utf8"));
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    first: async () => (db.prepare(sql).get(...(args as never[])) ?? null),
    all: async () => ({ results: db.prepare(sql).all(...(args as never[])) }),
    run: async () => db.prepare(sql).run(...(args as never[])),
  });
  return { prepare: (sql: string) => stmt(sql) };
}

const FE_IP = "203.0.113.7";
// Forward Email's servers, as DNS would answer.
globalThis.fetch = (async (u: string) => new Response(JSON.stringify({ Answer: String(u).includes("type=A&") || String(u).endsWith("type=A") ? [{ type: 1, data: FE_IP }] : [] }))) as typeof fetch;

const call = (env: unknown, path: string, init: RequestInit & { ip?: string } = {}) =>
  worker.fetch(new Request(`https://retake-inbox.example.workers.dev${path}`, { ...init, headers: { "cf-connecting-ip": init.ip ?? "198.51.100.1", ...(init.headers as Record<string, string> ?? {}) } }), env);

test("addresses and links read the way the service needs them", () => {
  assert.deepEqual(workspaceOf("Test-Admin.k7f3q9ab2c@inbox.useretake.app"), { id: "k7f3q9ab2c", name: "test-admin", address: "test-admin.k7f3q9ab2c@inbox.useretake.app" });
  assert.equal(workspaceOf("someone@useretake.app"), null, "only the inbox domain");
  assert.equal(workspaceOf("nodot@inbox.useretake.app"), null);
  assert.deepEqual(linksOf('<a href="https://portal.example.com/link?a=1&amp;b=2">Set up</a>', "or open https://portal.example.com/x."), ["https://portal.example.com/link?a=1&b=2", "https://portal.example.com/x"]);
});

test("only Forward Email delivers, only the workspace's key reads, and nothing for nobody is kept", async () => {
  const env = { DB: d1() };
  const made = await (await call(env, "/workspaces", { method: "POST" })).json();
  assert.match(made.id, /^[a-z0-9]{10}$/);
  assert.equal(made.example, `test-admin.${made.id}@inbox.useretake.app`);

  const mail = { session: { recipient: `test-admin.${made.id}@inbox.useretake.app` }, recipients: ["stranger.zzzzzzzzzz@inbox.useretake.app"], subject: "Set up your sign-in", from: { text: "InDepth <auth@indepth-software.com>" }, text: "Open https://portal.example.com/s/abc to set it up", html: "" };
  // From anywhere but Forward Email: refused.
  assert.equal((await call(env, "/in", { method: "POST", body: JSON.stringify(mail) })).status, 403);
  // From Forward Email: kept, for the known workspace only.
  const r = await (await call(env, "/in", { method: "POST", body: JSON.stringify(mail), ip: FE_IP })).json();
  assert.equal(r.kept, 1);

  // No key, a wrong key: nothing.
  assert.equal((await call(env, "/mail")).status, 401);
  assert.equal((await call(env, "/mail", { headers: { authorization: "Bearer nope" } })).status, 401);
  // The right key: the message, its links, filtered by name.
  const got = await (await call(env, "/mail?to=test-admin", { headers: { authorization: `Bearer ${made.key}` } })).json();
  assert.equal(got.messages.length, 1);
  assert.equal(got.messages[0].subject, "Set up your sign-in");
  assert.deepEqual(got.messages[0].links, ["https://portal.example.com/s/abc"]);
  const none = await (await call(env, "/mail?to=test-user", { headers: { authorization: `Bearer ${made.key}` } })).json();
  assert.equal(none.messages.length, 0);

  // Another workspace's key sees none of it.
  const other = await (await call(env, "/workspaces", { method: "POST" })).json();
  const theirs = await (await call(env, "/mail", { headers: { authorization: `Bearer ${other.key}` } })).json();
  assert.equal(theirs.messages.length, 0);
});

test("a journey's inbox finds the message and only follows links to the app", async () => {
  process.env.RETAKE_LOGIN_FILE = `${process.env.TMPDIR ?? "/tmp"}/retake-inbox-test-${process.pid}.json`;
  const env = { DB: d1() };
  // Retake's client talks to the service above, in-process.
  globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
    const url = String(u instanceof Request ? u.url : u);
    if (url.includes("cloudflare-dns.com")) return new Response(JSON.stringify({ Answer: url.includes("type=A") && !url.includes("AAAA") ? [{ type: 1, data: FE_IP }] : [] }));
    const path = url.replace(/^https?:\/\/[^/]+/, "");
    return call(env, path, { method: init?.method ?? "GET", headers: init?.headers as Record<string, string>, body: init?.body as string });
  }) as typeof fetch;
  const { ensureInbox, inboxForJourney, addressFor } = await import("../src/watch/inbox.js");
  const started = new Date(Date.now() - 1000);
  const { id } = await ensureInbox();
  const inbox = inboxForJourney(started);
  assert.equal(inbox.address("test-admin"), addressFor(id, "test-admin"));
  await call(env, "/in", { method: "POST", ip: FE_IP, body: JSON.stringify({ session: { recipient: inbox.address("test-admin") }, subject: "Your licences are ready", text: "See https://evil.example.net/x and https://portal.example.com/licences", html: "" }) });
  const m = await inbox.waitFor({ to: "test-admin", subject: /ready/i, timeoutMs: 5000 });
  assert.equal(m.subject, "Your licences are ready");
  assert.equal(inbox.linkTo(m, "https://portal.example.com"), "https://portal.example.com/licences");
  await assert.rejects(inbox.waitFor({ to: "test-user", timeoutMs: 1 }), /no e-mail/);
});
