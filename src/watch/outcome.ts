/**
 * What a project's latest run comes to, said once and truly:
 *
 *   outageOf(rows)        every test failed the same way before it could start (the app was not
 *                         running, its address was not found): one problem, not one row per test
 *   fixedOf(root, name)   a test that failed and passes again: "Fixed: “Sign in” passes again
 *                         since 16:40", the one sentence a repair studio wants to send
 *   stepsOf(steps, base)  how many steps a test has, from its normal when the run stopped early,
 *                         so a test that failed at its first step reads "step 1 of 3", not "1 of 1"
 */
import { readRuns, type Baseline } from "./journey-store.js";

/** A failed run, as the project screen has it. */
export type OutageRow = { name: string; status: string | null; failAt: number | null; reason: string | null; error: string | null; url?: string | null;
  /** Kept as not checked: its app could not be started, so it never ran (app-start.ts). */
  notChecked?: boolean };

/** Said by the app's name ("Larkspur"), never its host or port: an address is not something a person reads. */
const OUTAGE: { re: RegExp; say: (app: string | null) => string }[] = [
  { re: /net::ERR_CONNECTION_REFUSED|ECONNREFUSED|The app wasn’t running|didn’t answer\. It wasn’t running/i, say: (a) => `${a ?? "The app"} wasn’t running, so nothing was checked.` },
  { re: /net::ERR_NAME_NOT_RESOLVED|ENOTFOUND|address couldn’t be found|No site is at/i, say: (a) => `${a ? `${a}’s` : "The app’s"} address couldn’t be found, so nothing was checked.` },
  { re: /net::ERR_CONNECTION_(?:RESET|CLOSED|TIMED_OUT)|net::ERR_TIMED_OUT|ETIMEDOUT|stopped answering before the page opened/i, say: (a) => `${a ?? "The app"} didn’t answer, so nothing was checked.` },
];

const hostIn = (s: string | null | undefined): string | null => {
  const m = /\bhttps?:\/\/([^\s/"'”]+)/i.exec(String(s ?? ""));
  return m ? m[1] : null;
};

/**
 * One outage, one problem: when two or more tests ran and every one of them failed at its first
 * step for the same reason the app could not be reached, the screen says that once, with its host,
 * instead of a row per test that all say the same. One test is enough when Retake knows its app was
 * not running (it kept it as not checked). Null otherwise: distinct failures stay distinct.
 * It is never a break: nothing was checked.
 */
export function outageOf(rows: OutageRow[], app: string | null = null): { broke: string; host: string | null; names: string[] } | null {
  const ran = rows.filter((r) => r.status && r.status !== "skipped");
  const failed = ran.filter((r) => r.status === "failed");
  if (!failed.length || failed.length !== ran.length || (failed.length < 2 && !failed.every((r) => r.notChecked))) return null;
  if (failed.some((r) => r.failAt !== null && r.failAt !== 1)) return null;
  // The raw reason first: it names the kind exactly; the words shown are read only when there is none.
  const kind = (r: OutageRow) => { const k = OUTAGE.findIndex((o) => o.re.test(r.error ?? "")); return k >= 0 ? k : OUTAGE.findIndex((o) => o.re.test(r.reason ?? "")); };
  const k = kind(failed[0]);
  if (k < 0 || failed.some((r) => kind(r) !== k)) return null;
  const hosts = [...new Set(failed.map((r) => hostIn(r.error) ?? hostIn(r.url)).filter(Boolean))] as string[];
  const host = hosts.length === 1 ? hosts[0] : null;
  return { broke: OUTAGE[k].say(app && app.trim() ? app.trim() : null), host, names: failed.map((r) => r.name) };
}

/**
 * A test that failed and passes again: when its newest run did not fail and an earlier one did,
 * the moment it first passed after that failure. Null when it never failed, or still fails.
 */
export function fixedOf(root: string, name: string): { since: string; failedAt: string } | null {
  const runs = readRuns(root, name).slice().sort((a, b) => a.at.localeCompare(b.at));
  if (!runs.length || runs[runs.length - 1].status === "failed") return null;
  let i = runs.length - 1;
  while (i >= 0 && runs[i].status !== "failed") i--;
  if (i < 0) return null;
  return { since: runs[i + 1].at, failedAt: runs[i].at };
}

/** The first run of a test after a moment that did not fail: a request saved before it was answered by it. */
export function passedAfter(root: string, name: string, iso: string): string | null {
  return readRuns(root, name).filter((r) => r.at > iso && r.status !== "failed").map((r) => r.at).sort()[0] ?? null;
}

/** How many steps a test has: this run's, or its normal's when this run stopped before the end. */
export function stepsOf(ranSteps: number, baseline: Baseline | null): number {
  const known = baseline ? baseline.steps.length + (baseline.waiting?.length ?? 0) : 0;
  return Math.max(ranSteps, known);
}
