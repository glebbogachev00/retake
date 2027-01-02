/** A failed step's reason in words a person reads: shared by the window, the MCP tools and report.md.
    One place rewords a browser tool's own errors: src/plain-error.ts. This keeps the old name for the
    Watch callers, and keeps a reason that is not a browser error (the journey's own words) as it is. */
import { plainError } from "../plain-error.js";

export function plainWords(reason: string): string {
  const r = reason.trim();
  const m = /^the journey took longer than (\d+) minutes?$/i.exec(r);
  if (m) return `The whole test took longer than ${m[1]} minutes, so it was stopped.`;
  return plainError(r);
}
