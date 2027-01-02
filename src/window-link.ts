/**
 * The Retake window, from outside it: where it is running for a workspace, starting it so it outlives
 * whoever started it, and opening its sign-in form for a site.
 *
 * An agent's shell is not a person's terminal. A window started as a child of an agent's session died
 * with that session, and every link the agent had given stopped working. So the window is started on
 * its own (detached), it records its port in the workspace (`.retake/window.json`, src/ui/guard.ts),
 * and every link Retake prints reads that port rather than assuming 4310.
 *
 * A missing login is the person's one step, and it happens in the window: Retake opens the form itself,
 * with the site filled in, and says where it is. Never a terminal command.
 */
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { entry, isDemoFile } from "./paths.js";
import { readToken, readWindow } from "./ui/guard.js";
import { siteOf } from "./logins.js";

export const DEFAULT_PORT = 4310;
export const DEFAULT_WINDOW = `http://localhost:${DEFAULT_PORT}`;

/** Where the search for the window's port starts: RETAKE_PORT when it is a port number, else 4310. The same for
    `retake ui`, the front door and every command that starts the window (install, login, a run). */
export function startPort(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.RETAKE_PORT);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : DEFAULT_PORT;
}

const inTest = () => !!process.env.NODE_TEST_CONTEXT;

/** Does a Retake window answer at this address? (It sends its version on every page.) */
export async function windowAnswers(url: string): Promise<boolean> {
  try {
    const r = await fetch(`${url.replace(/\/$/, "")}/demos`, { signal: AbortSignal.timeout(1500) });
    return !!r.headers.get("x-retake-version");
  } catch { return false; }
}

/** The window running for this workspace, by the port it recorded; else RETAKE_UI; else the port it starts on.
    For links: the address a person should open. */
export function windowUrl(root: string): string {
  return readWindow(root) || process.env.RETAKE_UI?.replace(/\/$/, "") || `http://localhost:${startPort()}`;
}

/** Is this port free on this computer? */
export function portFree(port: number): Promise<boolean> {
  return new Promise((done) => {
    const s = net.createServer().once("error", () => done(false)).once("listening", () => s.close(() => done(true)));
    s.listen(port, "127.0.0.1");
  });
}

/** The first free port from `from`, trying ten. */
export async function freePort(from = startPort()): Promise<number | null> {
  for (let p = from; p < from + 10; p++) if (await portFree(p)) return p;
  return null;
}

/** The workspace's window, running on its own: the one already running, or a new one started detached,
    so it keeps running after the shell (or the agent session) that asked for it ends. Its output goes to
    `.retake/window.log`. Null in a test run, where nothing may open a real window. */
export async function ensureWindow(root: string, o: { port?: number; strictPort?: boolean } = {}): Promise<{ url: string; started: boolean } | null> {
  const running = readWindow(root);
  if (running && (await windowAnswers(running))) return { url: running, started: false };
  if (inTest() && !process.env.RETAKE_WINDOW_IN_TEST) return null;
  const from = o.port ?? startPort();
  const port = o.strictPort ? ((await portFree(from)) ? from : null) : await freePort(from);
  if (port === null) throw new Error(o.strictPort ? `port ${from} is in use` : `ports ${from}–${from + 9} are all in use`);
  const logFile = path.join(root, ".retake", "window.log");
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const fd = fs.openSync(logFile, "a");
  const cli = entry("cli");
  const child = spawn(cli.command, [...cli.args, "ui", "--port", String(port), "--foreground"], {
    cwd: root, env: { ...process.env, RETAKE_ROOT: root }, stdio: ["ignore", fd, fd], detached: true,
  });
  child.unref();
  fs.closeSync(fd);
  const url = `http://localhost:${port}`;
  for (let i = 0; i < 150; i++) {
    if (await windowAnswers(url)) return { url, started: true };
    if (child.exitCode !== null) break;
    await new Promise((ok) => setTimeout(ok, 200));
  }
  const tail = (() => { try { return fs.readFileSync(logFile, "utf8").trim().split("\n").slice(-3).join(" "); } catch { return ""; } })();
  throw new Error(`the Retake window did not start${tail ? ` (${tail})` : ""}`);
}

/** Stop this workspace's window, if one is running. */
export function stopWindow(root: string): boolean {
  try {
    const w = JSON.parse(fs.readFileSync(path.join(root, ".retake", "window.json"), "utf8")) as { pid?: number };
    if (!w.pid || !readWindow(root)) return false;
    process.kill(w.pid, "SIGTERM");
    return true;
  } catch { return false; }
}

export function openInBrowser(url: string): void {
  if (process.env.RETAKE_NO_OPEN === "1" || inTest()) return;
  const [cmd, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  try { spawn(cmd, args as string[], { stdio: "ignore", detached: true }).unref(); } catch { /* the address is printed anyway */ }
}

/** Where the window shows a waiting sign-in: Show's page for a demo, Watch's Activity for a test. */
export const signInPage = (area: "demos" | "watch") => (area === "watch" ? "/watch/activity" : "/demos");

/** Which area a sign-in asked for outside a run belongs to: Watch when the workspace has Watch and no demo yet
    (every workspace has a demos/ folder, so the folder alone says nothing), else Show. */
export function loginArea(root: string): "demos" | "watch" {
  let demos: string[] = [];
  try { demos = fs.readdirSync(path.join(root, "demos")).filter((f) => isDemoFile(f) && !/^[._]/.test(f)); } catch { /* no demos/ */ }
  return !demos.length && fs.existsSync(path.join(root, "watch")) ? "watch" : "demos";
}

/** The one line for a missing login: where to save it, then what happens. */
export const noLoginLine = (site: string, link: string) => `No login saved for ${site}: save one in the Retake window (${link}), then run this again.`;

/**
 * Open the window's "Sign in to <site>" form for a site, starting the window if it is not running, and
 * bring it up in the person's browser the first time it is asked for. Returns the link to give them.
 * Never throws: when the window cannot be reached the link is still the right place to point at.
 */
export async function openSignInForm(root: string, url: string, o: { why?: string; area?: "demos" | "watch" } = {}): Promise<{ link: string; opened: boolean }> {
  const area = o.area ?? loginArea(root);
  let base = windowUrl(root);
  try { const w = await ensureWindow(root); if (w) base = w.url; } catch { /* the link below is still where it will be */ }
  const link = base + signInPage(area);
  if (!(await windowAnswers(base))) return { link, opened: false };
  const headers: Record<string, string> = { "content-type": "application/json" };
  const token = readToken(root);
  if (token) headers["x-retake-token"] = token;
  try {
    const full = /^[a-z]+:\/\//i.test(url) ? url : `${/^(localhost|127\.|\[::1\])/.test(url) ? "http" : "https"}://${url}`;
    const site = siteOf(full);
    const pending = (await fetch(`${base}/api/logins/pending`, { headers }).then((r) => r.json()).catch(() => [])) as { site: string }[];
    const already = Array.isArray(pending) && pending.some((r) => r.site === site);
    const r = await fetch(`${base}/api/logins/request`, { method: "POST", headers, body: JSON.stringify({ url: new URL(full).origin, area, why: o.why ?? "A test account for this app: it stays on this computer, never in chat." }) });
    if (!r.ok) return { link, opened: false };
    if (!already) openInBrowser(link);
    return { link, opened: true };
  } catch { return { link, opened: false }; }
}
