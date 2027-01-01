/** A failed step's reason in words a person reads: shared by the window, the MCP tools and report.md. */

/** A browser tool's own error ("page.waitForSelector: Timeout 30000ms exceeded.") in the words a
    person reads, never the tool's names or codes. Only errors it is sure of are reworded; anything
    else is kept as it is, so nothing true is lost. */
export function plainWords(reason: string): string {
  const r = reason.trim();
  const secs = (ms: string) => { const s = Math.round(Number(ms) / 1000); return `${s} second${s === 1 ? "" : "s"}`; };
  let m = /^(?:page|locator|frame|elementHandle)\.\w+: Timeout (\d+)ms exceeded\.?/i.exec(r);
  if (m) return `The page didn’t show what this step waits for within ${secs(m[1])}.`;
  m = /^Timeout (\d+)ms exceeded\.?/i.exec(r);
  if (m) return `This step didn’t finish within ${secs(m[1])}.`;
  if (/net::ERR_CONNECTION_REFUSED|ECONNREFUSED/i.test(r)) return "The app wasn’t running, so the page couldn’t open.";
  if (/net::ERR_NAME_NOT_RESOLVED|ENOTFOUND/i.test(r)) return "The app’s address couldn’t be found.";
  if (/Target (?:page, context or browser|closed)|has been closed/i.test(r)) return "The browser closed before this step finished.";
  m = /^the journey took longer than (\d+) minutes?$/i.exec(r);
  if (m) return `The whole test took longer than ${m[1]} minutes, so it was stopped.`;
  return r;
}
