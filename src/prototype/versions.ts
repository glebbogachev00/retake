/**
 * Retake Prototype: versions of one real screen, inside the running app,
 * switched in place (docs/prototype.md).
 *
 * This file is only data and decisions, so it can be tested without a
 * browser: what a prototype file says, which version a stored value means,
 * which key picks which version, and the words a person reads.
 *
 * The switch the app reads is one name, `retake.version`: `current`, or a
 * version's id from the prototype file. In localStorage, and a
 * `retake:version` event on window (detail = the new value) when it changes.
 * The app picks its view from it and redraws without reloading. Everything
 * else is Retake's.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const VERSION_KEY = "retake.version";
export const VERSION_EVENT = "retake:version";
/** In the page's own storage, like the version: the guide stays off across a reload until turned on again. */
export const GUIDE_KEY = "retake.guide";

/** `current`, or a version's id: a short name in lower case ("a", "camera"). */
export type VersionId = string;
/** The current screen and up to six others. */
export const MAX_VERSIONS = 7;
const ID = /^[a-z][a-z0-9-]{0,23}$/;

/** Where a version sits, from the plainest to the fullest. Every round spans all three. */
export const SPECTRUM = ["minimal", "balanced", "maximal"] as const;
export type Spectrum = typeof SPECTRUM[number];

export type Version = {
  id: VersionId;
  /** The version's one idea, in a few words ("The camera"). Never "Option 1". */
  name: string;
  /** What this version changes, in one line. */
  idea: string;
  /** What to try in it, in one line. */
  try: string;
  spectrum?: Spectrum;
};

export type Prototype = {
  /** The screen the versions are of, as a person names it ("The project screen"). */
  screen: string;
  /** Where the screen is. */
  url: string;
  versions: Version[];
};

/** The name a person reads: "Current", "A · One list, details beside it", "The camera". */
export const versionLabel = (v: Pick<Version, "id" | "name">) =>
  v.id === "current" ? (v.name && v.name !== "Current" ? `Current · ${v.name}` : "Current")
    : v.id.length === 1 ? `${v.id.toUpperCase()} · ${v.name}` : v.name;

const line = (x: unknown) => typeof x === "string" ? x.replace(/\s+/g, " ").trim() : "";

/**
 * A prototype file, read and checked. It is written by the person's agent
 * next to the versions' code, and goes when one version is kept:
 *
 *   { "screen": "The project screen", "url": "http://localhost:4321/watch",
 *     "versions": {
 *       "current": { "idea": "…", "try": "…" },
 *       "camera": { "name": "The camera", "spectrum": "minimal", "idea": "…", "try": "…" }, … } }
 *
 * The versions come in the file's order (keys 1 to 7 follow it), the current one
 * first. Every word in it is shown to the person, never run.
 */
export function parsePrototype(raw: unknown, where = "the prototype file"): Prototype {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${where} is not a JSON object`);
  const o = raw as Record<string, unknown>;
  const screen = line(o.screen);
  if (!screen) throw new Error(`${where} needs "screen": the screen the versions are of, in words`);
  const url = line(o.url);
  const vs = o.versions;
  if (!vs || typeof vs !== "object" || Array.isArray(vs)) throw new Error(`${where} needs "versions": { "current": …, "<id>": … }`);
  const keys = Object.keys(vs);
  const bad = keys.filter((k) => !ID.test(k));
  if (bad.length) throw new Error(`${where}: a version's id is a short name in lower case, never ${bad.map((k) => `"${k}"`).join(", ")}`);
  const ordered = ["current", ...keys.filter((k) => k !== "current")];
  if (ordered.length > MAX_VERSIONS) throw new Error(`${where}: at most ${MAX_VERSIONS} versions, the current one and six others`);
  const versions: Version[] = [];
  for (const id of ordered) {
    const v = (vs as Record<string, unknown>)[id];
    if (v === undefined) continue;
    if (!v || typeof v !== "object") throw new Error(`${where}: version "${id}" is not an object`);
    const x = v as Record<string, unknown>;
    const name = line(x.name) || (id === "current" ? "Current" : "");
    if (!name) throw new Error(`${where}: version "${id}" needs a name: its one idea, in a few words`);
    if (id !== "current" && /^(option|version|variant)\s*\d*$/i.test(name)) throw new Error(`${where}: name version "${id}" by its idea, not "${name}"`);
    const idea = line(x.idea);
    if (id !== "current" && !idea) throw new Error(`${where}: version "${id}" needs an idea: what it changes, in one line`);
    const sp = line(x.spectrum).toLowerCase();
    if (sp && !(SPECTRUM as readonly string[]).includes(sp)) throw new Error(`${where}: version "${id}" sits on the spectrum as minimal, balanced or maximal, not "${sp}"`);
    versions.push({ id, name, idea: idea || "The screen as it is now.", try: line(x.try), ...(sp ? { spectrum: sp as Spectrum } : {}) });
  }
  if (!versions.some((v) => v.id === "current")) versions.unshift({ id: "current", name: "Current", idea: "The screen as it is now.", try: "" });
  if (versions.length < 2) throw new Error(`${where} has no versions besides the current one`);
  return { screen, url, versions };
}

/**
 * Which round this is: the screen and its versions, each by its id, its name and its idea. A decision (a
 * pick, a note, a try) belongs to the round it was made on, never to a version's name alone: a new round
 * that reuses "current" and "a" with new ideas is a new round, and starts undecided.
 */
export function roundKey(p: Pick<Prototype, "screen" | "versions">): string {
  const what = JSON.stringify([p.screen, p.versions.map((v) => [v.id, v.name, v.idea])]);
  return crypto.createHash("sha1").update(what).digest("hex").slice(0, 12);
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

/** What the bar says first, before anything is touched: what this is, and what to do here. */
export const OPENING = "Versions of this screen. Try each one, keep one.";

/** What the last moment says, after Done: where the notes went, or that nothing was kept. */
export const doneWords = (notes: number, kept: string | null = null) => {
  const pick = kept ? `You kept ${kept}. ` : "";
  return notes
    ? `Done. ${pick}Your ${notes === 1 ? "note goes" : `${notes} notes go`} to your agent. This window closes now.`
    : kept ? `Done. ${pick}This window closes now.` : "Done. You wrote no notes, so nothing is kept. This window closes now.";
};

/**
 * The switcher's decisions, as page code: one source for the page and the
 * tests. A string, not functions, because what runs in the page is text (a
 * bundler's helpers around a named function do not exist there).
 *
 *   pick(raw, ids)        the stored value as a version; anything else is the current one
 *   forKey(e, ids)        the version a key press picks: 1 to 7, never while typing or with a modifier
 */
export const SWITCH_LOGIC = `({
  pick(raw, ids) { return ids.indexOf(raw) >= 0 ? raw : ids[0]; },
  forKey(e, ids) {
    if (!e || e.typing || e.mods || e.repeat) return null;
    var i = ['1', '2', '3', '4', '5', '6', '7'].indexOf(String(e.key));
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
