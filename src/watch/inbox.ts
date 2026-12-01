/**
 * Test inboxes: e-mail addresses a test person can be given, which Retake reads
 * back by itself. Optional: a workspace without one never notices.
 *
 * `retake inbox` asks the inbox service (services/inbox) for a workspace once,
 * and keeps its id and private key in the Keychain like any login. Addresses
 * are <name>.<id>@inbox.useretake.app; mail to them is kept for 24 hours and
 * readable only with that key. A journey finds a message with
 * `inbox.waitFor({ to: "test-admin", subject: /sign-in/i })`.
 */
import { readLogin, saveLogin } from "../logins.js";

export const INBOX_DOMAIN = "inbox.useretake.app";
/** Where the inbox service answers. Overridable for a self-hosted one. */
export const inboxService = () => (process.env.RETAKE_INBOX_SERVICE ?? "https://retake-inbox.useretake.workers.dev").replace(/\/+$/, "");
const KEY = "retake-inbox";

export type InboxMessage = { id: number; to: string; from: string; subject: string; text: string; html: string; links: string[]; at: string };
export type Inbox = {
  /** The address for a test person: inbox.address("test-admin"). */
  address(name: string): string;
  /** The newest message to that person since the journey began (or `since`), waiting up to `timeoutMs`. */
  waitFor(o: { to: string; subject?: RegExp | string; since?: Date; timeoutMs?: number }): Promise<InboxMessage>;
  /** The first link in a message that goes to `host` (the app under test): never a link elsewhere. */
  linkTo(m: InboxMessage, host: string): string | null;
};

export const inboxSaved = () => { const id = readLogin(KEY, "user"), key = readLogin(KEY, "password"); return id && key ? { id, key } : null; };

/** A workspace of its own at the inbox service, made once and kept. */
export async function ensureInbox(): Promise<{ id: string; made: boolean }> {
  const had = inboxSaved();
  if (had) return { id: had.id, made: false };
  const r = await fetch(`${inboxService()}/workspaces`, { method: "POST" });
  if (!r.ok) throw new Error(`the inbox service said no (${r.status}): ${(await r.text()).slice(0, 200)}`);
  const w = (await r.json()) as { id: string; key: string };
  saveLogin(KEY, { user: w.id, password: w.key });
  return { id: w.id, made: true };
}

export const addressFor = (id: string, name: string) => {
  const n = name.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(n)) throw new Error(`“${name}” can't be an inbox name: use letters, digits and dashes`);
  return `${n}.${id}@${INBOX_DOMAIN}`;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The inbox a journey gets, or one that says plainly how to make it. */
export function inboxForJourney(started: Date): Inbox {
  const saved = inboxSaved();
  const none = () => new Error("this workspace has no test inbox yet — run `retake inbox` once");
  return {
    address(name) { if (!saved) throw none(); return addressFor(saved.id, name); },
    async waitFor(o) {
      if (!saved) throw none();
      const since = (o.since ?? started).getTime();
      const until = Date.now() + (o.timeoutMs ?? 90_000);
      const name = o.to.includes("@") ? o.to.split("@")[0].replace(new RegExp(`\\.${saved.id}$`), "") : o.to;
      const wanted = typeof o.subject === "string" ? (s: string) => s.toLowerCase().includes((o.subject as string).toLowerCase()) : o.subject ? (s: string) => (o.subject as RegExp).test(s) : () => true;
      for (;;) {
        const r = await fetch(`${inboxService()}/mail?to=${encodeURIComponent(name)}&since=${since}`, { headers: { authorization: `Bearer ${saved.key}` } }).catch(() => null);
        if (r?.ok) {
          const { messages } = (await r.json()) as { messages: InboxMessage[] };
          const hit = messages.find((m) => wanted(m.subject));
          if (hit) return hit;
        }
        if (Date.now() > until) throw new Error(`no e-mail${o.subject ? ` matching ${String(o.subject)}` : ""} reached ${addressFor(saved.id, name)} in ${Math.round((o.timeoutMs ?? 90_000) / 1000)} seconds`);
        await sleep(3000);
      }
    },
    linkTo(m, host) {
      const h = host.replace(/^https?:\/\//, "").replace(/\/.*$/, "").toLowerCase();
      return m.links.find((l) => { try { return new URL(l).host.toLowerCase() === h; } catch { return false; } }) ?? null;
    },
  };
}
