/**
 * Taste memory: what the person calls good, in their own words.
 *
 * Every Prototype session that leaves a note or a pick appends one entry to
 * the workspace's `taste.md`: the date, the screen, the version they kept (if
 * they kept one) and each note with the version it was written on. Their
 * words are copied as they wrote them. Nothing is paraphrased, summed up or
 * inferred: an agent reads this before building versions of any screen, and
 * never edits it.
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { roundKey, versionLabel, type Prototype, type VersionId } from "./versions.js";

export const tasteFile = (root: string) => path.join(root, "taste.md");

const HEAD = `# Taste

What the person called good and not, in their own words, from trying versions of screens with
Retake Prototype. Written by Retake, one entry per session, newest at the bottom. Agents read it
before building versions of any screen, build each version to it, and never edit it.
`;

export type TasteNote = { version: VersionId; words: string };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const when = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
/** Their words, whole, as one quoted line: only the line breaks become spaces. */
const quote = (s: string) => `“${s.replace(/\s*\n\s*/g, " ").trim()}”`;

/** One session's entry, or null when it left nothing: no note and no pick. */
export function tasteEntry(p: Prototype, o: { at: Date; notes: TasteNote[]; kept: VersionId | null }): string | null {
  if (!o.notes.length && !o.kept) return null;
  const name = (id: VersionId) => {
    const v = p.versions.find((x) => x.id === id);
    if (!v) return id;
    return `${versionLabel(v)}${v.spectrum ? ` (${v.spectrum})` : ""}`;
  };
  // Which round it was about, as a comment a reader of the file does not see: the window shows a decision
  // only on its own round, never on a later one that reuses the versions' names.
  const lines = [`## ${when(o.at)} · ${p.screen}`, `<!-- round ${roundKey(p)} -->`, ""];
  if (o.kept) {
    // Why, when they said: the notes they wrote on the version they kept.
    const why = o.notes.filter((n) => n.version === o.kept).map((n) => quote(n.words));
    lines.push(`- Kept: ${name(o.kept)}${why.length ? ` — ${why.join(" ")}` : ""}`);
  }
  for (const n of o.notes) if (n.version !== o.kept) lines.push(`- On ${name(n.version)}: ${quote(n.words)}`);
  return lines.join("\n") + "\n";
}

/** Appends the entry at the bottom of the workspace's taste file (made with its heading the first time). Returns the file. */
export function appendTaste(root: string, entry: string): string {
  const f = tasteFile(root);
  const had = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "";
  const sep = had ? (had.endsWith("\n\n") ? "" : had.endsWith("\n") ? "\n" : "\n\n") : `${HEAD}\n`;
  fs.writeFileSync(f, had + sep + entry);
  return f;
}

/**
 * A why line from the taste score (`retake taste score`): the person kept the screen made without their taste over
 * the one shaped with it, and said why. Their words, whole, as one quoted line, the same as a note. The heading names
 * the screen and the round; it has no brackets and no "Kept:" line, so the Prototype tab never takes it for a round of
 * versions. Null when they said nothing: an empty line teaches nothing and nothing is inferred.
 */
export function scoreWhyEntry(o: { at: Date; screen: string; round: number; words: string }): string | null {
  if (!o.words.trim()) return null;
  return [`## ${when(o.at)} · ${o.screen} · taste score, round ${o.round}`, "",
    `- Chose the screen made without this file over the one shaped with it: ${quote(o.words)}`].join("\n") + "\n";
}

/**
 * A note from Screening (`docs/approve.md`): the person asked for something they were shown to be retaken, and said
 * what should change. Their words, whole, as one quoted line, the same as a note, marked as from Screening. The heading
 * names what it was about (its title, and its app or release); no brackets and no "Kept:" line, so the Prototype tab
 * never takes it for a round of versions. Null when they said nothing.
 */
export function screeningTasteEntry(o: { at: Date; title: string; project?: string; release?: string; words: string }): string | null {
  if (!o.words.trim()) return null;
  const where = [o.title.replace(/\s+/g, " ").trim(), o.project?.trim(), o.release ? `release ${o.release.trim()}` : ""].filter(Boolean).join(" · ");
  return [`## ${when(o.at)} · ${where}`, "", `- Asked to retake it: ${quote(o.words)} (from Screening)`].join("\n") + "\n";
}

/** Which taste a screen was shaped with: the first 12 characters of the sha256 of the file as it was (none: "none"). */
export function tasteHash(root: string): string {
  let text: string;
  try { text = fs.readFileSync(tasteFile(root), "utf8"); } catch { return "none"; }
  return createHash("sha256").update(text).digest("hex").slice(0, 12);
}
