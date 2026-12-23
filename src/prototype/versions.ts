/**
 * Retake Prototype: two or three working versions of one real screen, inside
 * the running app, switched in place (docs/prototype.md).
 *
 * This file is only data and decisions, so it can be tested without a
 * browser: what a prototype file says, which version a stored value means,
 * which key picks which version, how the switcher's bars are drawn, and what
 * the guide card says on each version.
 *
 * The switch the app reads is one name, `retake.version`, with the values
 * `current`, `a` and `b`: in localStorage, and a `retake:version` event on
 * window (detail = the new value) when it changes. The app picks its view
 * from it and redraws without reloading. Everything else is Retake's.
 */
import fs from "node:fs";
import path from "node:path";

export const VERSION_KEY = "retake.version";
export const VERSION_EVENT = "retake:version";
/** In the page's own storage, like the version: the guide stays off across a reload until turned on again. */
export const GUIDE_KEY = "retake.guide";

export type VersionId = "current" | "a" | "b";
/** Never more than three: the current screen and two others, in this order. */
export const VERSION_IDS: readonly VersionId[] = ["current", "a", "b"];

export type Version = {
  id: VersionId;
  /** The version's one idea, in a few words ("One list, details beside it"). Never "Option 1". */
  name: string;
  /** What this version changes, in one line. */
  idea: string;
  /** What to try in it, in one line. */
  try: string;
};

export type Prototype = {
  /** The screen the versions are of, as a person names it ("The project screen"). */
  screen: string;
  /** Where the screen is. */
  url: string;
  versions: Version[];
};

const LETTER: Record<VersionId, string> = { current: "", a: "A", b: "B" };

/** The name a person reads: "Current", "A · One list, details beside it". */
export const versionLabel = (v: Pick<Version, "id" | "name">) => v.id === "current" ? (v.name && v.name !== "Current" ? `Current · ${v.name}` : "Current") : `${LETTER[v.id]} · ${v.name}`;

const line = (x: unknown) => typeof x === "string" ? x.replace(/\s+/g, " ").trim() : "";

/**
 * A prototype file, read and checked. It is written by the person's agent
 * next to the versions' code, and goes when one version is kept:
 *
 *   { "screen": "The project screen", "url": "http://localhost:4321/watch",
 *     "versions": {
 *       "current": { "idea": "…", "try": "…" },
 *       "a": { "name": "…", "idea": "…", "try": "…" },
 *       "b": { "name": "…", "idea": "…", "try": "…" } } }
 *
 * Every word in it is shown to the person, never run.
 */
export function parsePrototype(raw: unknown, where = "the prototype file"): Prototype {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${where} is not a JSON object`);
  const o = raw as Record<string, unknown>;
  const screen = line(o.screen);
  if (!screen) throw new Error(`${where} needs "screen": the screen the versions are of, in words`);
  const url = line(o.url);
  const vs = o.versions;
  if (!vs || typeof vs !== "object" || Array.isArray(vs)) throw new Error(`${where} needs "versions": { "current": …, "a": …, "b": … }`);
  const extra = Object.keys(vs).filter((k) => !(VERSION_IDS as readonly string[]).includes(k));
  if (extra.length) throw new Error(`${where}: a version is current, a or b, never ${extra.map((k) => `"${k}"`).join(", ")} (at most three)`);
  const versions: Version[] = [];
  for (const id of VERSION_IDS) {
    const v = (vs as Record<string, unknown>)[id];
    if (v === undefined) continue;
    if (!v || typeof v !== "object") throw new Error(`${where}: version "${id}" is not an object`);
    const x = v as Record<string, unknown>;
    const name = line(x.name) || (id === "current" ? "Current" : "");
    if (!name) throw new Error(`${where}: version "${id}" needs a name: its one idea, in a few words`);
    if (id !== "current" && /^(option|version|variant)\s*\d*$/i.test(name)) throw new Error(`${where}: name version "${id}" by its idea, not "${name}"`);
    const idea = line(x.idea);
    if (id !== "current" && !idea) throw new Error(`${where}: version "${id}" needs an idea: what it changes, in one line`);
    versions.push({ id, name, idea: idea || "The screen as it is now.", try: line(x.try) });
  }
  if (!versions.some((v) => v.id === "current")) versions.unshift({ id: "current", name: "Current", idea: "The screen as it is now.", try: "" });
  if (versions.length < 2) throw new Error(`${where} has no versions besides the current one: add "a" (and "b")`);
  return { screen, url, versions };
}

/** A prototype file from disk, with `url` given on the line winning over the file's. */
export function loadPrototype(file: string, url?: string | null): Prototype {
  let raw: unknown;
  try { raw = JSON.parse(fs.readFileSync(file, "utf8")); }
  catch (e) { throw new Error((e as NodeJS.ErrnoException).code === "ENOENT" ? `there is no prototype file at ${file}` : `${path.basename(file)} is not valid JSON: ${(e as Error).message}`); }
  const p = parsePrototype(raw, path.basename(file));
  const u = line(url) || p.url;
  if (!/^https?:\/\//i.test(u)) throw new Error(`${path.basename(file)} needs "url", the address of the screen (or give one after the file)`);
  return { ...p, url: u };
}

/** The guide card on one version: what it changes, and what to try in it. */
export function cardFor(p: Prototype, id: VersionId): { n: number; label: string; say: string; hint: string } {
  const i = Math.max(0, p.versions.findIndex((v) => v.id === id));
  const v = p.versions[i];
  return { n: i + 1, label: versionLabel(v), say: v.idea, hint: v.try };
}

const COUNT = ["", "One", "Two", "Three"];

/** The first card, before any switch: what this is and what to do here, in the first second. */
export function openingCard(p: Prototype, id: VersionId): { n: number; label: string; say: string; hint: string } {
  const c = cardFor(p, id);
  return {
    n: c.n,
    label: `${p.screen} · ${c.label}`,
    say: `${COUNT[p.versions.length] ?? p.versions.length} versions of this screen. Try each one, then keep the one you like.`,
    hint: "pick a version below, or press 1, 2 or 3. Write which to keep in a note, then press Done.",
  };
}

/** What the last moment says, after Done: where the notes went, or that nothing was kept. */
export const doneWords = (notes: number) => notes
  ? `Done. Your ${notes === 1 ? "note goes" : `${notes} notes go`} to your agent. This window closes now.`
  : "Done. You wrote no notes, so nothing is kept. This window closes now.";

/**
 * The switcher's decisions, as page code: one source for the page and the
 * tests. A string, not functions, because what runs in the page is text (a
 * bundler's helpers around a named function do not exist there).
 *
 *   pick(raw, ids)        the stored value as a version; anything else is the current one
 *   forKey(e, ids)        the version a key press picks: 1, 2, 3, never while typing or with a modifier
 */
export const SWITCH_LOGIC = `({
  pick(raw, ids) { return ids.indexOf(raw) >= 0 ? raw : ids[0]; },
  forKey(e, ids) {
    if (!e || e.typing || e.mods || e.repeat) return null;
    var i = ['1', '2', '3'].indexOf(String(e.key));
    return i >= 0 && i < ids.length ? ids[i] : null;
  },
})`;

export type SwitchLogic = {
  pick(raw: unknown, ids: string[]): string;
  forKey(e: { key: string; typing?: boolean; mods?: boolean; repeat?: boolean } | null, ids: string[]): string | null;
};

/** The same logic, here: for tests and for the Node side. */
// eslint-disable-next-line @typescript-eslint/no-implied-eval
export const switchLogic = (): SwitchLogic => new Function(`return ${SWITCH_LOGIC};`)() as SwitchLogic;
