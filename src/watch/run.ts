/** The run: a project's journeys in one decided order, to watch from the
    first to the last with one button. The order is the project's story, as
    it declares it in watch/<project>/project.json:

      { "name": "Acme", "chapters": [{ "name": "Public site", "journeys": ["website"] }, …] }

    with journey file names (no .mjs). A phone variant (`<name>-phone`, or a
    title ending ", on a phone") plays right after its laptop journey. What
    the chapters leave out comes last. With no chapters, the order is the
    order the journeys ran.

    How long it takes is the videos' own length plus the replay's holds at
    each step's end. */
import fs from "node:fs";
import path from "node:path";
import { videoDuration } from "../media-bin.js";
import { journeysDir } from "./journey-store.js";
import { readMeta, readSteps } from "./session.js";

export type Chapter = { name: string; journeys: string[] };
export type RunRow = { name: string; title: string; status: string | null; signIn?: string | null; site?: string | null; at?: string | null };

/** The hold at each step's end, as the replay plays it; a step that changed holds longer, to be read. */
export const HOLD_MS = 1500;
export const CHANGED_HOLD_MS = 3500;

/** The chapters a project declares, if it does. */
export function declaredChapters(root: string, projectFolder: string | null): Chapter[] | null {
  if (!projectFolder) return null;
  try {
    const p = JSON.parse(fs.readFileSync(path.join(journeysDir(root), projectFolder, "project.json"), "utf8")) as { chapters?: unknown };
    if (!Array.isArray(p.chapters)) return null;
    const out = p.chapters
      .filter((c): c is { name: string; journeys: unknown[] } => !!c && typeof (c as { name?: unknown }).name === "string" && Array.isArray((c as { journeys?: unknown }).journeys))
      .map((c) => ({ name: c.name.trim().slice(0, 80), journeys: c.journeys.filter((j): j is string => typeof j === "string").map((j) => j.replace(/\.m?js$/, "")) }))
      .filter((c) => c.name && c.journeys.length);
    return out.length ? out : null;
  } catch { return null; }
}

/** The laptop journey a phone variant goes with, if it is one. */
export function laptopOf(row: RunRow, rows: RunRow[]): string | null {
  if (/-phone$/.test(row.name)) { const base = row.name.replace(/-phone$/, ""); if (rows.some((r) => r.name === base)) return base; }
  const m = /^(.*?),?\s+on a phone$/i.exec(row.title);
  if (m) { const base = rows.find((r) => r !== row && r.title === m[1]); if (base) return base.name; }
  return null;
}

/** Every journey once, in the order the run plays them: the project's chapters
    in order, else the order the journeys ran; each phone variant right after
    its laptop journey. */
export function runOrder(rows: RunRow[], declared: Chapter[] | null): string[] {
  const byName = new Map(rows.map((r) => [r.name, r]));
  const phones = new Map<string, string>();   // laptop → phone
  for (const r of rows) { const l = laptopOf(r, rows); if (l) phones.set(l, r.name); }
  const phoneOf = new Set(phones.values());
  const out: string[] = [];
  const put = (n: string) => { if (out.includes(n) || !byName.has(n)) return; out.push(n); const ph = phones.get(n); if (ph) put(ph); };
  const ranAt = (n: string) => byName.get(n)?.at ?? "";
  const byRun = [...rows].sort((a, b) => ranAt(a.name).localeCompare(ranAt(b.name)) || a.name.localeCompare(b.name)).map((r) => r.name);
  const names = declared ? [...declared.flatMap((c) => c.journeys), ...byRun] : byRun;
  // A phone variant waits for its laptop journey, unless that one is not in the run at all.
  for (const n of names) if (!phoneOf.has(n) || ![...phones.entries()].some(([l, p]) => p === n && byName.has(l))) put(n);
  for (const n of byRun) put(n);
  return out;
}

/** Journeys that only read before the ones that change data, each side in the order given,
    so what a data journey makes is not there yet when the others look. */
export const readsFirst = <T>(xs: T[], writes: (x: T) => boolean): T[] => [...xs.filter((x) => !writes(x)), ...xs.filter((x) => writes(x))];

/** The order a run checks journeys in, which is the order the project screen shows them:
    each project's chapters, each phone variant right after its laptop journey (runOrder),
    what the chapters leave out after them in the order given; then reads before writes. */
export function checkOrder<J extends { name: string; file: string }>(root: string, journeys: J[], o: { title: (j: J) => string; writes: (j: J) => boolean }): J[] {
  const dir = journeysDir(root);
  const folderOf = (j: J) => { const rel = path.relative(dir, path.dirname(j.file)); return rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel : ""; };
  const groups = new Map<string, J[]>();
  for (const j of journeys) { const f = folderOf(j); if (!groups.has(f)) groups.set(f, []); groups.get(f)!.push(j); }
  const out: J[] = [];
  for (const [f, js] of groups) {
    const declared = f ? declaredChapters(root, f) : null;
    if (!declared) { out.push(...js); continue; }
    const byName = new Map(js.map((j) => [j.name, j]));
    const rows = js.map((j, i) => ({ name: j.name, title: o.title(j), status: null, at: String(i).padStart(6, "0") }));
    out.push(...runOrder(rows, declared).map((n) => byName.get(n)!));
  }
  return readsFirst(out, o.writes);
}

/** The test Try it yourself offers after this one: the next in the run's order that it can run.
    Journeys `canTry` refuses (a data journey off a test space) are passed over, and so is the
    phone variant of the journey just tried: the same test again, only narrower. Null at the end. */
export function nextTryName(order: string[], current: string, rows: RunRow[], canTry: (name: string) => boolean): string | null {
  const i = order.indexOf(current);
  if (i < 0) return null;
  for (const n of order.slice(i + 1)) {
    if (!canTry(n)) continue;
    const r = rows.find((x) => x.name === n);
    if (r && laptopOf(r, rows) === current) continue;
    return n;
  }
  return null;
}

const durations = new Map<string, { mtime: number; seconds: number }>();
/** A session's video length, in seconds: read once per file, then remembered. */
export function videoSeconds(dir: string): number {
  const meta = readMeta(dir);
  const file = meta?.video ? path.join(dir, meta.video) : null;
  if (!file || !fs.existsSync(file)) return 0;
  const mtime = fs.statSync(file).mtimeMs;
  const had = durations.get(file);
  if (had && had.mtime === mtime) return had.seconds;
  let seconds = 0;
  try { seconds = videoDuration(file); } catch {
    const steps = readSteps(dir);
    seconds = Math.max(0, ...steps.map((s) => (s.tEnd ?? s.t) / 1000)) + 1;
  }
  durations.set(file, { mtime, seconds });
  return seconds;
}

/** How long one journey takes to watch: its video, and a hold at each step's end. */
export function watchSeconds(dir: string, changedSteps: number[] = []): number {
  const steps = readSteps(dir);
  const holds = steps.filter((s) => s.tEnd != null).reduce((a, s) => a + (changedSteps.includes(s.n) ? CHANGED_HOLD_MS : HOLD_MS), 0);
  return videoSeconds(dir) + holds / 1000;
}

/** "About 12 minutes", "About a minute", "Under a minute". */
export function aboutTime(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (seconds < 45) return "Under a minute";
  if (m <= 1) return "About a minute";
  return `About ${m} minutes`;
}

/** The chapter each journey of the run sits under: the one that names it, else its laptop
    journey's; what no chapter names is "Other journeys". No chapters, no headings. */
export function chapterOf(rows: RunRow[], declared: Chapter[] | null): Map<string, string | null> {
  const out = new Map<string, string | null>();
  const named = (n: string) => declared?.find((c) => c.journeys.includes(n))?.name ?? null;
  for (const r of rows) {
    if (!declared) { out.set(r.name, null); continue; }
    const l = laptopOf(r, rows);
    out.set(r.name, named(r.name) ?? (l ? named(l) : null) ?? "Other journeys");
  }
  return out;
}

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dayIndex = (d: Date) => Math.round(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86_400_000);

/** When a check ran: "today at 03:00", "yesterday at 21:21", "on 28 Nov at 03:00". */
export function ranWhen(d: Date, now = new Date()): string {
  const days = dayIndex(now) - dayIndex(d);
  return days <= 0 ? `today at ${hhmm(d)}` : days === 1 ? `yesterday at ${hhmm(d)}` : `on ${d.getDate()} ${MONTH[d.getMonth()]} at ${hhmm(d)}`;
}

/** When the next one runs: "tonight at 03:00" (the small hours to come, or this evening),
    "today at 14:00", "tomorrow at 09:00", "on Monday at 03:00". */
export function nextWhen(d: Date, now = new Date()): string {
  const days = dayIndex(d) - dayIndex(now), h = d.getHours();
  if ((days === 0 && h >= 18) || (days === 1 && h < 6)) return `tonight at ${hhmm(d)}`;
  if (days === 0) return `today at ${hhmm(d)}`;
  if (days === 1) return `tomorrow at ${hhmm(d)}`;
  return `on ${DAY[d.getDay()]} at ${hhmm(d)}`;
}

/** The next time a nightly schedule ("daily" or "weekdays", at HH:MM) runs. */
export function nextRun(spec: { every: "daily" | "weekdays"; at: string }, now = new Date()): Date {
  const [hour, minute] = spec.at.split(":").map(Number);
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute);
  if (d <= now) d.setDate(d.getDate() + 1);
  while (spec.every === "weekdays" && (d.getDay() === 0 || d.getDay() === 6)) d.setDate(d.getDate() + 1);
  return d;
}

/** The status line under the sentence: what was checked when, and when it is checked next. */
export function checkedLine(lastAt: string | null, schedule: { every: "daily" | "weekdays"; at: string } | null, now = new Date()): string {
  const ran = lastAt ? `Checked ${ranWhen(new Date(lastAt), now)}` : "Not checked yet";
  return `${ran} · ${schedule ? `next check ${nextWhen(nextRun(schedule, now), now)}` : "no regular check set up"}`;
}
