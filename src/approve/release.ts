/**
 * Release review: every line of a version's release note is screened by the person before it ships.
 *
 *   retake release review [version]   one Screening item per line of that version in site/releases.json, each
 *                                     waiting for its picture (an agent attaches it with to_approve, release and title)
 *   retake release status [version]  what is kept and what is left
 *   prepublishOnly                    refuses, in one sentence, while any of the version being published is not kept
 *
 * "This has already happened with Vandal… you kind of showed it to me, I kind of agreed, but I haven't actually
 * looked at it." The note lists what is new; Screening goes through each of those things, with a still of each.
 */
import fs from "node:fs";
import path from "node:path";
import { addPlaceholder, listItems, needsPicture, shortOf, type Item } from "./store.js";

type Release = { version: string; date?: string; headline?: string; notes?: string[] };

/** The release notes this folder ships: its own site/releases.json, else the one beside this Retake. */
export function notesFile(root: string, given?: string): string {
  if (given) return path.resolve(given);
  const here = path.join(root, "site", "releases.json");
  if (fs.existsSync(here)) return here;
  return path.join(path.dirname(new URL(import.meta.url).pathname), "..", "..", "site", "releases.json");
}

export function readReleases(file: string): Release[] {
  let raw: { releases?: Release[] };
  try { raw = JSON.parse(fs.readFileSync(file, "utf8")) as { releases?: Release[] }; } catch { throw new Error(`No release notes at ${file}.`); }
  return Array.isArray(raw.releases) ? raw.releases.filter((r) => r && typeof r.version === "string") : [];
}

/** One version's entry: the one asked for, else the newest. */
export function releaseOf(file: string, version?: string): Release | null {
  const all = readReleases(file);
  return version ? all.find((r) => r.version === version) ?? null : all[0] ?? null;
}

const SMALL = /^(a|an|the|of|on|in|at|to|for|and|or|but|with|by|from|is|are|was|be|it|its|so|that|when|you|your)$/i;

/** A line's plain name: the words before its colon when that is a name ("Vandal"), else its first clause when that
    is short, else its first words. Whole words, never cut with an ellipsis. */
export function lineTitle(line: string): string {
  const t = line.replace(/\s+/g, " ").trim();
  const head = /^([^:.!?]{2,48}):\s/.exec(t)?.[1]?.trim();
  if (head && head.split(" ").length <= 5) return head.replace(/,$/, "");
  const clause = /^([^,.;:!?]+)[,.;:!?]/.exec(t)?.[1]?.trim();
  if (clause && clause.split(" ").length >= 3 && clause.split(" ").length <= 8) return clause;
  const words = t.replace(/[,.;:!?].*$/, "").split(" ").slice(0, 7);
  while (words.length > 2 && SMALL.test(words.at(-1)!)) words.pop();
  return words.join(" ") || shortOf(t);
}

/** A line's one sentence: its first, whole. */
export function lineWhat(line: string): string {
  const t = line.replace(/\s+/g, " ").trim();
  const m = /^(.+?[.!?])(\s|$)/.exec(t);
  return (m ? m[1] : t).slice(0, 400);
}

/** The items filed under a release: for each title, only its newest, so a line laid out again after a retake stands
    for that line. */
export function releaseItems(root: string, version: string): Item[] {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  const newest = new Map<string, Item>();
  for (const i of listItems(root).filter((x) => x.release === version)) newest.set(norm(i.title), i);
  return [...newest.values()].sort((a, b) => a.made.localeCompare(b.made));
}

/** Lay out one item per line of the version's note that is not already laid out. */
export function reviewRelease(root: string, o: { file: string; version?: string; now?: Date }): { version: string; added: Item[]; already: Item[]; lines: number } {
  const r = releaseOf(o.file, o.version);
  if (!r) throw new Error(o.version ? `${o.version} is not in the release notes (${o.file}).` : `There are no releases in ${o.file}.`);
  const notes = (r.notes ?? []).map(String).filter((l) => l.trim());
  if (!notes.length) throw new Error(`${r.version} has no lines in its release note.`);
  const have = releaseItems(root, r.version);
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  const added: Item[] = [], already: Item[] = [];
  const t0 = (o.now ?? new Date()).getTime();
  for (const [i, line] of notes.entries()) {
    const title = lineTitle(line).slice(0, 88), what = lineWhat(line);
    const found = have.find((x) => norm(x.title) === norm(title) || norm(x.what) === norm(what));
    if (found) { already.push(found); continue; }
    added.push(addPlaceholder(root, { title, what, release: r.version }, new Date(t0 + i)));
  }
  return { version: r.version, added, already, lines: notes.length };
}

export type Status = { version: string; ok: boolean; kept: Item[]; waiting: Item[]; retake: Item[]; bare: Item[]; reviewed: boolean; hasNotes: boolean };

/** Where a version stands: kept, waiting for the person, asked to retake, still needing a picture. */
export function releaseStatus(root: string, o: { file: string; version: string }): Status {
  const r = releaseOf(o.file, o.version);
  const hasNotes = !!r && (r.notes ?? []).some((l) => String(l).trim());
  const items = releaseItems(root, o.version);
  const kept = items.filter((i) => i.decision?.verdict === "approved");
  const retake = items.filter((i) => i.decision?.verdict === "change");
  const bare = items.filter(needsPicture);
  const waiting = items.filter((i) => i.media.length && (!i.decision || i.decision.verdict === "later"));
  const reviewed = items.length > 0;
  return { version: o.version, kept, waiting, retake, bare, reviewed, hasNotes, ok: !hasNotes || (reviewed && kept.length === items.length) };
}

const names = (xs: Item[]) => xs.map((i) => `“${i.title}”`).join(", ");

/** The one sentence the gate says when it refuses, or the line that it may ship. */
export function statusSentence(s: Status): string {
  if (!s.hasNotes) return `${s.version} has no release note, so there is nothing to screen.`;
  if (!s.reviewed) return `${s.version} can't be published yet: its release note hasn't been screened. Run retake release review ${s.version}, attach a still to each line, and keep them in Screening.`;
  if (s.ok) return `${s.version}: all ${s.kept.length} kept in Screening.`;
  const left = [
    s.waiting.length ? `${s.waiting.length} wait${s.waiting.length === 1 ? "s" : ""} in Screening (${names(s.waiting)})` : "",
    s.bare.length ? `${s.bare.length} still need${s.bare.length === 1 ? "s" : ""} a picture (${names(s.bare)})` : "",
    s.retake.length ? `${s.retake.length} ${s.retake.length === 1 ? "was" : "were"} sent back to retake (${names(s.retake)})` : "",
  ].filter(Boolean);
  return `${s.version} can't be published yet: ${left.join("; ")}.`;
}

/** What `retake release status` prints: kept, then what is left, one line each. */
export function statusLines(s: Status): string[] {
  if (!s.hasNotes || !s.reviewed) return [statusSentence(s)];
  const out = [`${s.version} · Screening before release`];
  for (const i of s.kept) out.push(`✓ Kept: ${i.title}`);
  for (const i of s.waiting) out.push(`○ Waiting in Screening: ${i.title}`);
  for (const i of s.bare) out.push(`○ Needs a picture: ${i.title}`);
  for (const i of s.retake) out.push(`✕ Sent back to retake: ${i.title}${i.decision?.comment ? ` — “${i.decision.comment}”` : ""}`);
  out.push("", statusSentence(s));
  return out;
}
