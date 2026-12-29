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
