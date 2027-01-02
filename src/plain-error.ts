/**
 * A browser's or Playwright's own error, in the words a person reads (2 Jan: a failed Watch step showed
 * "page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:4482/" under its red ×). The one place every
 * screen a person sees goes through: Watch's step list, Watch the run, the replay, the share and fix pages,
 * Screening's recorded runs and Show's run lines. The raw error stays word for word where an agent reads it:
 * take.json, the proof log, session files and the tools' answers.
 *
 * Only what it is sure of is reworded; anything else keeps its words, with the tool's names taken off.
 */

const secs = (ms: string | number) => { const s = Math.max(1, Math.round(Number(ms) / 1000)); return `${s} second${s === 1 ? "" : "s"}`; };

/** What a locator looked for, from Playwright's own words ("waiting for locator('#count')"), as a person might
    read it: its text or label when it has one ("“Save”"), else null. */
function lookedFor(raw: string): string | null {
  const named = /getByRole\([^)]*?name:\s*['"]([^'"]{1,60})['"]/.exec(raw) ?? /getBy(?:Label|Text|Placeholder|Title|AltText)\(\s*['"]([^'"]{1,60})['"]/.exec(raw);
  if (named) return `“${named[1]}”`;
  const text = /(?:has-text|text)[=(]\s*["']?([^"')\]]{1,60})/.exec(raw);
  if (text) return `“${text[1].trim()}”`;
  return null;
}

/** Said when the browser can't start because the agent's sandbox blocks it (2 Jan: inside Codex's sandbox on a
    Mac, every Retake command that opened the browser crashed, while the same commands ran fine outside it).
    The sandbox refuses the macOS service Chromium's own processes meet through, so the browser stops as it
    starts. One sentence for the person and the agent alike; the agent's guide says what to do with it. */
export const BROWSER_SANDBOXED = "The browser Retake uses can’t start inside your agent’s sandbox. Ask the person once to let Retake’s commands run outside it (in Codex: approve running `retake` without the sandbox, or Full access).";

/** Chromium's own words when a sandbox refuses it, whichever way round (measured with sandbox-exec and a
    Codex-shaped profile, Chromium 151):
    - it may not register its service: "FATAL:base/apple/mach_port_rendezvous_mac.cc:159] Check failed:
      kr == KERN_SUCCESS. bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer.<pid>: Permission
      denied (1100)", and Playwright says "browserType.launch: Target page, context or browser has been closed";
    - its helpers may not reach it: "bootstrap_look_up org.chromium.Chromium.MachPortRendezvousServer.<pid>:
      Permission denied (1100)". */
const SANDBOXED = /MachPortRendezvousServer[^\n]*Permission denied/i;

/** True when an error (Playwright's whole message, browser logs and all) is the agent's sandbox stopping the browser. */
export function browserSandboxed(raw: string): boolean {
  const all = String(raw ?? "");
  return SANDBOXED.test(all) || all.includes(BROWSER_SANDBOXED.slice(0, 60));
}

export type PlainErrorContext = {
  /** What the step looked for, in a person's words ("The booking", "“Save”"), when the caller knows it. */
  looked?: string | null;
  /** The app's name ("Larkspur") when the caller knows it. An address is never said: names, not codes (2 Jan: a
      result line read "Nothing answered at 127.0.0.1:4872"); without a name it is "your app". */
  app?: string | null;
};

export function plainError(raw: string, o: PlainErrorContext = {}): string {
  const all = String(raw ?? "").trim();
  if (!all) return all;
  const r = all.split("\n")[0].trim();
  const looked = o.looked || lookedFor(all);
  const cap = (s: string) => s ? s[0].toUpperCase() + s.slice(1) : s;
  const app = o.app && o.app.trim() ? o.app.trim() : "your app", App = cap(app);

  // The agent's sandbox, before anything else: the browser's own words for it sit under a generic first line
  if (browserSandboxed(all)) return BROWSER_SANDBOXED;

  // The app or the network, said by the app's name, never its address
  if (/net::ERR_CONNECTION_REFUSED|ECONNREFUSED/i.test(r)) return `${App} didn’t answer. It wasn’t running.`;
  if (/net::ERR_NAME_NOT_RESOLVED|ENOTFOUND|getaddrinfo/i.test(r)) return `No site is at ${app}’s address. Check the address.`;
  if (/net::ERR_INTERNET_DISCONNECTED/i.test(r)) return "This computer isn’t online, so the page couldn’t open.";
  if (/net::ERR_CERT_|ERR_SSL_|SSL_ERROR|certificate/i.test(r)) return `${App}’s security certificate isn’t valid, so the browser wouldn’t open it.`;
  if (/net::ERR_CONNECTION_(?:RESET|CLOSED|TIMED_OUT)|net::ERR_TIMED_OUT|ETIMEDOUT|ECONNRESET/i.test(r)) return `${App} stopped answering before the page opened.`;
  if (/net::ERR_EMPTY_RESPONSE/i.test(r)) return `${App} answered with nothing, so the page couldn’t open.`;
  if (/net::ERR_ABORTED/i.test(r)) return "The page stopped loading before it finished: the app went to another page or cancelled it.";
  if (/net::ERR_TOO_MANY_REDIRECTS/i.test(r)) return "The page kept sending the browser somewhere else, so it never opened.";
  // The browser itself
  if (/(?:page|target) crashed|Page crashed/i.test(r)) return "The page crashed in the browser.";
  if (/Target (?:page, context or browser|closed)|has been closed|Browser closed/i.test(r)) return "The browser closed before this step finished.";
  // What the step waited for or pressed
  if (/strict mode violation/i.test(r)) {
    const n = /resolved to (\d+) elements/.exec(all);
    return `More than one ${looked ? `${looked}` : "thing on the page"} matched${n ? ` (${n[1]} of them)` : ""}, so Retake didn’t guess which to use.`;
  }
  let m = /^page\.goto: Timeout (\d+)ms exceeded/i.exec(r);
  if (m) return `The page didn’t finish loading within ${secs(m[1])}.`;
  m = /^(?:page|locator|frame|elementHandle)\.\w+: Timeout (\d+)ms exceeded\.?/i.exec(r);
  if (m) return `${looked ? cap(looked) : "What this step waits for"} didn’t appear within ${secs(m[1])}.`;
  m = /^Timeout (\d+)ms exceeded\.?/i.exec(r);
  if (m) return `This step didn’t finish within ${secs(m[1])}.`;
  // Kept by Watch when it could not start the app (app-start.ts): the address stays in the file for the agent.
  if (/^The app wasn’t running at \S+?, so this test was not checked\.?$/i.test(r)) return `${App} wasn’t running, so this test was not checked.`;
  m = /^the journey took longer than (\d+) minutes?$/i.exec(r);
  if (m) return `The whole test took longer than ${m[1]} minutes, so it was stopped.`;
  // Anything else: its own words, without the tool's name in front or a browser code in it.
  // An address on this computer in its own words is the app, by its name.
  return r.replace(/^(?:page|locator|frame|elementHandle|browser|browserContext|context|apiRequest)\.\w+:\s*/i, "")
    .replace(/\s*net::ERR_[A-Z_]+/g, " the browser couldn’t load the page")
    .replace(/\b(?:at|on) https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?[^\s"',)]*/gi, `in ${app}`)
    .replace(/\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?[^\s"',)]*/gi, app)
    .replace(/\s+/g, " ").trim();
}
