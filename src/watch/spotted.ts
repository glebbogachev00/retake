/**
 * What Watch spotted in the app's interface, after the journeys ran.
 *
 * Not whether the app works (the journeys say that), but how it reads: the
 * same thing called three names, one page showing the same licences in two
 * tables, three paragraphs before the first field, a Refresh button on a page
 * that should update by itself. Each finding carries its proof (the counted
 * words, and the screenshot with the spot boxed) and says how it was found,
 * because a check that only claims is a check nobody can trust. It is never a
 * pass or a fail: the person reads it and decides.
 *
 * Three layers, the cheap and certain ones first:
 *
 *   1. Across the whole run, from the text each step recorded: the same thing
 *      named differently; the same data shown twice on one page; the same
 *      sentence on several pages; dates written two ways; a title said twice.
 *   2. The team's design rules, where they can be counted: words of
 *      explanation, refresh controls on a live page, counters, more than one
 *      main action, a theme picker. From watch/design.md (or
 *      watch/<project>/design.md), in plain words; with none, a short built-in
 *      set. A rule marked not yet decided is never judged.
 *   3. What a model sees in each screenshot, against the closed checklist the
 *      demo sweep uses: only when a judge is set up, and only through a looker
 *      a surface hands in (this file never calls a model; src/ext/ does).
 *
 * The same issue on five pages is one finding with five places. "Not an
 * issue" puts a finding's signature in watch/.spotted.json, and it is never
 * shown again unless what it is about changes.
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { decodePng, encodePng, maskEmails, type Snapshot, type SnapshotItem } from "./compare.js";
import { journeysDir, readLast, readSnapshots } from "./journey-store.js";
import { appendFlag, readFlagsIn, readJson, readMeta, writeFixRequest, writeJson, writeReport } from "./session.js";

export type Box = { x: number; y: number; width: number; height: number };
export type Severity = "high" | "medium" | "low";
/** How a finding was arrived at, in the words every Retake check uses. */
export type Provenance = "read-from-the-run" | "seen-in-a-frame";
export type Kind = "shown-twice" | "names" | "words" | "repeated" | "dates" | "live" | "counters" | "actions" | "theme" | "visual";

/** The groups the window and the report put findings under, in this order. */
export const KIND_WORDS: Record<Kind, string> = {
  "shown-twice": "Shown twice",
  names: "One thing, several names",
  words: "Walls of text",
  live: "Refresh controls on a live page",
  actions: "More than one main action",
  repeated: "Said more than once",
  dates: "Dates written two ways",
  counters: "Badges and counters",
  theme: "A theme picker",
  visual: "Looks wrong in the picture",
};
const KIND_ORDER = Object.keys(KIND_WORDS) as Kind[];
const SEVERITY_ORDER: Severity[] = ["high", "medium", "low"];

export type Place = {
  journey: string; title: string; n: number; intent: string;
  /** The page's address, and its path (what makes two places the same page). */
  url: string; page: string;
  session: string;
  /** Seconds into the run's video: the moment this step's screen was read. */
  t: number | null;
  /** Seconds into the run's video where the step began: the time Watch the run shows for it. */
  start?: number | null;
  /** The step's screenshot, relative to the session folder, and its size in pixels. */
  shot: string | null; width: number; height: number;
  /** The spot, as shares of the screenshot. Empty when the words are below the fold. */
  boxes: Box[];
  /** What this place shows, when it differs from place to place ("3 paragraphs, 78 words"). */
  note?: string;
};

export type Finding = {
  /** Stable for the same issue on the same screens: what "Not an issue" remembers. */
  sig: string;
  kind: Kind;
  title: string;
  /** The rule it goes against, in the rule's own words, and where the rule comes from. */
  rule: string;
  ruleFrom: "your rules" | "built in" | "the picture checklist";
  severity: Severity;
  /** What to do, in plain words. A suggestion: the person decides. */
  suggestion: string;
  /** The counted facts, as text: what was read and where. */
  evidence: string[];
  provenance: Provenance;
  places: Place[];
  /** Places beyond those kept. */
  more: number;
};

// ---------- the rules ----------

export type RuleCheck = "live" | "counters" | "actions" | "theme" | "words" | "names";
export type Rule = { check: RuleCheck; words: string; limit?: number; terms?: string[] };
export type Rules = {
  from: "your rules" | "built in";
  file: string | null;
  rules: Rule[];
  /** Rules in the file no check can count: said, so nobody thinks they were checked. */
  unchecked: string[];
  /** Rules marked not yet decided: never judged. */
  undecided: string[];
};

/** The across-the-run checks always apply; these are the words they cite. */
export const BUILT_IN = {
  names: "One thing, one name.",
  shownTwice: "Show each piece of information once.",
  repeated: "Say a thing once.",
  dates: "Write dates one way.",
  title: "Say a title once.",
};

/** The design rules used when the workspace has no watch/design.md. Short, and generic on purpose. */
export const DEFAULT_RULES = `# Design rules

- Explain by design, not by paragraphs: at most 40 words of explanation on a page.
- A live page updates by itself: no refresh button, no countdown.
- No badges or counters next to lists.
- One main action per screen.
- No theme picker: light and dark follow the system.
`;

const bullet = /^\s*(?:[-*•]|\d+[.)])\s+/;

/** Plain words in, the rules a check can count out. Lines under a heading that says "not yet
    decided" (or a line that says so, or ends in a question mark) are left alone. */
export function parseRules(text: string): Omit<Rules, "from" | "file"> {
  const rules: Rule[] = [], unchecked: string[] = [], undecided: string[] = [];
  let open = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) { open = /not yet decided|undecided|open question|to decide/i.test(line); continue; }
    if (!bullet.test(raw) && !/[.:]$/.test(line) && line.split(/\s+/).length < 3) continue;
    const words = line.replace(bullet, "").trim();
    if (!words) continue;
    if (open || /\b(not yet decided|undecided|not decided)\b/i.test(words) || /\?\s*$/.test(words)) { undecided.push(words); continue; }
    const r = ruleOf(words);
    if (r) rules.push(r); else unchecked.push(words);
  }
  return { rules, unchecked, undecided };
}

function ruleOf(words: string): Rule | null {
  const list = /(?:one name|same thing|always (?:say|call)|call it|synonyms?)[^:]*:\s*(.+)$/i.exec(words);
  if (list) {
    const terms = list[1].split(/,|\/|\bor\b|\band\b/i).map((t) => t.replace(/[.“”"'‘’]/g, "").trim().toLowerCase()).filter((t) => t && t.length <= 30);
    if (terms.length >= 2) return { check: "names", words, terms: [...new Set(terms)] };
  }
  if (/\b(refresh|countdown|reload|auto-?updat|updates? (?:by )?itself|live page)/i.test(words)) return { check: "live", words };
  if (/\b(badges?|counters?|unread counts?)\b/i.test(words)) return { check: "counters", words };
  if (/\b(primary|main action|one (?:obvious )?(?:next )?(?:move|action|button))\b/i.test(words)) return { check: "actions", words };
  if (/\b(theme|dark mode|light mode|appearance)\b/i.test(words)) return { check: "theme", words };
  if (/\b(paragraphs?|walls? of text|explanat\w*|words of)\b/i.test(words)) {
    const n = /(\d+)\s*words/i.exec(words);
    return { check: "words", words, ...(n ? { limit: Number(n[1]) } : {}) };
  }
  return null;
}

/** The workspace's own design rules, as written: watch/<project>/design.md, else watch/design.md, else null. */
export function rulesText(root: string, projectFolder: string | null): { file: string; text: string } | null {
  const tries = [projectFolder ? path.join(journeysDir(root), projectFolder, "design.md") : null, path.join(journeysDir(root), "design.md")].filter((f): f is string => !!f);
  for (const file of tries) {
    try { return { file, text: fs.readFileSync(file, "utf8") }; } catch { continue; }
  }
  return null;
}

/** watch/<project>/design.md, else watch/design.md, else the built-in set. */
export function readRules(root: string, projectFolder: string | null): Rules {
  const own = rulesText(root, projectFolder);
  if (own) return { from: "your rules", file: own.file, ...parseRules(own.text) };
  return { from: "built in", file: null, ...parseRules(DEFAULT_RULES) };
}

// ---------- names ----------

/** Words that name the same thing in most apps. A workspace's rules add their own. */
export const SYNONYMS: string[][] = [
  ["computer", "machine", "device"],
  ["remove", "delete"],
  ["suspend", "deactivate", "disable"],
  ["restore", "reactivate", "reinstate"],
  ["sign in", "log in"],
  ["sign out", "log out"],
  ["e-mail", "email"],
  ["settings", "preferences"],
];

/** Every everyday form of a word: machines; deleted, deleting; deactivation; signed in, sign-in, login. */
export function termPattern(term: string): RegExp {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const forms = (w: string) => {
    const out = new Set([w, w + "s", w + "es", w + "ed", w + "d", w + "ing"]);
    if (w.endsWith("e")) { out.add(w.slice(0, -1) + "ing"); out.add(w.slice(0, -1) + "ion"); }
    if (w.endsWith("ate")) out.add(w.slice(0, -1) + "ion");
    if (/[^aeiou][aeiou][bdgmnpt]$/.test(w) && w.length <= 4) { out.add(w + w.at(-1) + "ed"); out.add(w + w.at(-1) + "ing"); }
    if (w === "suspend") out.add("suspension");
    return [...out].map(esc);
  };
  const words = term.toLowerCase().split(/[\s-]+/).filter(Boolean);
  if (term === "e-mail") return /\be-mails?\b/i;
  if (term === "email") return /\bemails?\b/i;
  const head = `(?:${forms(words[0]).join("|")})`;
  const rest = words.slice(1).map(esc).join("[\\s-]?");
  return new RegExp(`\\b${head}${rest ? `[\\s-]?${rest}` : ""}\\b`, "i");
}

// ---------- reading the runs ----------

type Line = { i: number; text: string; item?: SnapshotItem; menu: boolean; box: Box | null };
export type SpotStep = {
  journey: string; title: string; session: string; dir: string; snap: Snapshot;
  page: string; lines: Line[];
  /** The step changed in this run (or the run was the first), for a look on a scheduled run. */
  changed: boolean;
};

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
/** A page, whichever client or record it shows: /operator/tenants/3/licences is /operator/tenants/#/licences. */
const pageOf = (url: string) => { try { const u = new URL(url); return u.host + u.pathname.replace(/\/+$/, "").replace(/\/\d+(?=\/|$)/g, "/#"); } catch { return url; } };

/** A failed step's frame with no words on it, or a browser's own error page: not the app's interface. */
export function blankFrame(snap: Pick<Snapshot, "result" | "text" | "url">): boolean {
  if (/^(?:chrome-error|about):/i.test(snap.url || "")) return true;
  return snap.result === "fail" && !snap.text.some((t) => t.trim());
}

/** The latest run of each journey, step by step, with every line and where it is. */
export function latestSteps(root: string, journeys: string[]): SpotStep[] {
  const out: SpotStep[] = [];
  for (const name of journeys) {
    const last = readLast(root, name);
    if (!last?.dir || !fs.existsSync(path.join(last.dir, "snapshots.json"))) continue;
    const changedNs = new Set((last.changes ?? []).map((c) => c.n));
    for (const snap of readSnapshots(last.dir)) {
      // A frame of a step that failed with nothing on it (the app was down, the page never came) or a
      // browser error page is not the interface: nothing about it is the app's design to spot.
      if (blankFrame(snap)) continue;
      const lines: Line[] = snap.text.map((t, i) => {
        const item = snap.items?.[i];
        return { i, text: norm(t), item, menu: item?.menu !== undefined, box: item?.box ?? null };
      });
      out.push({ journey: name, title: last.title || name, session: last.session, dir: last.dir, snap, page: pageOf(snap.url), lines, changed: !!last.firstRun || changedNs.has(snap.n) });
    }
  }
  return out;
}

// ---------- the checks ----------

type Draft = Omit<Finding, "places" | "more" | "sig"> & { key: string };
type Found = { draft: Draft; places: Place[] };

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const hash = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 12);
/** A quote, cut at a word: never half a word ("a 65-i…"), only whole ones and the ellipsis. */
const q = (s: string, max = 70) => {
  const t = maskEmails(norm(s));
  if (t.length <= max) return `“${t}”`;
  const cut = t.slice(0, max);
  const at = cut.search(/\s\S*$/);
  return `“${(at > max / 2 ? cut.slice(0, at) : cut.slice(0, max - 1)).replace(/[\s,;:.–—-]+$/, "")}…”`;
};
export { q as quote };
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const listOr = (xs: string[], joiner = "or") => xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} ${joiner} ${xs.at(-1)}`;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const ADDRESSY = /\S*[/\\]\S*|\bhttps?:\S+/g;
const tagOf = (l: Line) => l.item?.tag;
/** A page in words, for a sentence: its main heading, else the last part of its address ("Rooms"), else "the first page". */
const pageWords = (s: SpotStep) => {
  const h = s.lines.find((l) => tagOf(l) === "h1")?.text;
  if (h && h.length <= 40) return maskEmails(norm(h));
  const seg = (() => { try { return new URL(s.snap.url).pathname.split("/").filter((x) => x && !/^\d+$/.test(x)).at(-1); } catch { return undefined; } })();
  return seg ? decodeURIComponent(seg).replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase()) : "the first page";
};
const knowsTags = (s: SpotStep) => !!s.snap.items?.some((i) => i.tag);
const singular = (s: string) => s.toLowerCase().replace(/\s*\(.*?\)\s*/g, " ").trim().replace(/(?<=[a-z]{3})s$/, "");

/** A place for these lines of a step: the boxes of the ones in view. */
function placeOf(s: SpotStep, lineIdx: number[], note?: string): Place {
  const boxes = lineIdx.map((i) => s.lines[i]?.box).filter((b): b is Box => !!b);
  const tEnd = s.snap.tEnd ?? s.snap.t;
  return {
    journey: s.journey, title: s.title, n: s.snap.n, intent: s.snap.intent, url: s.snap.url, page: s.page, session: s.session,
    t: typeof tEnd === "number" ? Math.max(0, Math.round((tEnd - 300) / 100) / 10) : null,
    start: typeof s.snap.t === "number" ? Math.max(0, s.snap.t / 1000) : null,
    shot: s.snap.shot, width: s.snap.width, height: s.snap.height, boxes, ...(note ? { note } : {}),
  };
}

/** Lines that are part of the frame (on most steps of the run): the header, the footer, the menu. */
function frameLines(steps: SpotStep[]): Set<string> {
  const count = new Map<string, number>();
  for (const s of steps) for (const t of new Set(s.lines.map((l) => l.text))) count.set(t, (count.get(t) ?? 0) + 1);
  const cut = Math.max(3, Math.ceil(steps.length * 0.6));
  return new Set([...count].filter(([, n]) => n >= cut).map(([t]) => t));
}

// The same thing named differently, across the whole run.
function checkNames(steps: SpotStep[], groups: { terms: string[]; words: string; from: Finding["ruleFrom"] }[]): Found[] {
  const out: Found[] = [];
  for (const g of groups) {
    const res = g.terms.map((t) => ({ term: t, re: termPattern(t) }));
    const hits = new Map<string, { s: SpotStep; i: number }[]>();
    for (const s of steps) for (const l of s.lines) {
      const clean = l.text.replace(EMAIL, " ").replace(ADDRESSY, " ");
      for (const r of res) if (r.re.test(clean)) { const h = hits.get(r.term) ?? []; h.push({ s, i: l.i }); hits.set(r.term, h); }
    }
    const present = res.map((r) => r.term).filter((t) => hits.get(t)?.length);
    if (present.length < 2) continue;
    const onOne = steps.some((s) => present.filter((t) => hits.get(t)!.some((h) => h.s === s)).length >= 2);
    const places: Place[] = [];
    const evidence: string[] = [];
    for (const t of present) {
      const h = hits.get(t)!;
      // The plainest example: the shortest line in view, else the shortest.
      const byLen = [...h].sort((a, b) => a.s.lines[a.i].text.length - b.s.lines[b.i].text.length);
      const shown = byLen.find((x) => x.s.lines[x.i].box) ?? byLen[0];
      const pagesWith = new Set(h.map((x) => x.s.page)).size;
      evidence.push(`“${t}”: ${plural(h.length, "line")} on ${plural(pagesWith, "page")}, e.g. ${q(shown.s.lines[shown.i].text)} (${shown.s.title}, step ${shown.s.snap.n})`);
      places.push(placeOf(shown.s, [shown.i], `says ${q(t, 30)}`));
    }
    const named = present.map((t) => `“${t}”`);
    out.push({
      draft: {
        key: `names|${[...present].sort().join(",")}`, kind: "names",
        title: `${listOr(named, "and")} name the same thing`,
        rule: g.words, ruleFrom: g.from, severity: onOne ? "medium" : "low",
        suggestion: `Pick one of ${listOr(named)} and use it on every page.`,
        evidence, provenance: "read-from-the-run",
      },
      places,
    });
  }
  return out;
}

// Identifiers: SUB-2026-0030, WATCH-RIG-01, LIC-2026-0001.
const ID = /\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b/g;
const idsIn = (t: string) => [...t.matchAll(ID)].map((m) => m[0]).filter((x) => x.length >= 5);

/** A column header, in a run from before Retake kept what each line is: a short label line with no figures. */
const headerish = (l: Line) => !l.menu && l.text.length <= 24 && words(l.text) <= 3 && /\p{L}/u.test(l.text) && !/\d|[.@:;!?]$|@/.test(l.text) && !/^[a-z]/.test(l.text);

type Table = { name: string | null; columns: string[]; rows: number[]; ids: Set<string>; at: number; lines: number[] };

/** The tables on a step: from what the capture kept (a group that is a table), or, for an older
    run, from runs of four or more header-like lines. */
function tablesOf(s: SpotStep): Table[] {
  const tables: Table[] = [];
  if (knowsTags(s)) {
    const by = new Map<number, Line[]>();
    for (const l of s.lines) if (l.item?.group !== undefined && !l.menu) { const g = by.get(l.item.group) ?? []; g.push(l); by.set(l.item.group, g); }
    for (const [g, ls] of by) {
      const info = s.snap.groups?.[g];
      if (!info || (info.kind !== "table" && info.kind !== "list")) continue;
      const columns = ls.filter((l) => tagOf(l) === "th").map((l) => l.text);
      const ids = new Set(ls.flatMap((l) => idsIn(l.text)));
      if (!columns.length && !ids.size) continue;
      tables.push({ name: info.head, columns, rows: ls.filter((l) => tagOf(l) !== "th").map((l) => l.i), ids, at: ls[0].i, lines: ls.map((l) => l.i) });
    }
    return tables;
  }
  // An older run did not keep which line is a header, but it kept where each line is: a table's
  // header is a row of short labels side by side, on one line, left to right.
  const L = s.lines;
  const cy = (l: Line) => l.box!.y + l.box!.height / 2;
  const sameRow = (a: Line, b: Line) => !!a.box && !!b.box && Math.abs(cy(a) - cy(b)) < 0.006 && b.box.x > a.box.x + a.box.width - 0.002;
  const heads: { from: number; to: number }[] = [];
  for (let i = 0; i < L.length;) {
    let j = i + 1;
    if (!headerish(L[i]) || !L[i].box) { i++; continue; }
    while (j < L.length && headerish(L[j]) && sameRow(L[j - 1], L[j])) j++;
    if (j - i >= 3) heads.push({ from: i, to: j });
    i = j;
  }
  // A row that comes back with the same cells is a row of data (a person: "Company user, Active, Manage"),
  // and a header has cells of the table under it: some line below starts where one of its labels starts.
  const cells = (h: { from: number; to: number }) => L.slice(h.from, h.to).map((l) => l.text).join("\u0000");
  const under = (h: { from: number; to: number }) => L.slice(h.to, h.to + 40).some((l) => !l.menu && l.box && l.box.y > L[h.from].box!.y + 0.01 && L.slice(h.from, h.to).some((c) => Math.abs(c.box!.x - l.box!.x) < 0.006));
  const kept = heads.filter((h) => heads.filter((x) => cells(x) === cells(h)).length === 1 && under(h));
  heads.length = 0; heads.push(...kept);
  // Below the fold there are no boxes. A run of header-like lines there counts only when it shares
  // three or more column names with a header seen in view on the same page: the second table of a pair.
  const seenCols = heads.map((h) => new Set(L.slice(h.from, h.to).map((l) => singular(l.text))));
  for (let i = 0; i < L.length;) {
    if (L[i].box || !headerish(L[i])) { i++; continue; }
    let j = i;
    while (j < L.length && !L[j].box && headerish(L[j])) j++;
    const run = L.slice(i, j);
    // The line before a run is often its title ("Licence files" over "Licence, Machine, …"): left out of the columns.
    const from = run.length >= 4 && singular(run[0].text).startsWith(singular(run[1].text)) ? i + 1 : i;
    const cols = new Set(L.slice(from, j).map((l) => singular(l.text)));
    if (j - from >= 3 && cols.size === j - from && seenCols.some((c) => [...cols].filter((x) => c.has(x)).length >= 3)) heads.push({ from, to: j });
    i = j;
  }
  heads.sort((a, b) => a.from - b.from);
  heads.forEach((h, k) => {
    const end = Math.min(heads[k + 1]?.from ?? L.length, h.to + 80);
    let stop = h.to;
    while (stop < end && words(L[stop].text) < 25) stop++;
    const before = L[h.from - 1];
    const name = before && words(before.text) <= 4 && !/[\d@]|[.:]$/.test(before.text) && !before.menu && (!before.box || !L[h.from].box || before.box.y < L[h.from].box!.y) ? before.text : null;
    const rows = L.slice(h.to, stop).map((l) => l.i);
    tables.push({ name, columns: L.slice(h.from, h.to).map((l) => l.text), rows, ids: new Set(rows.flatMap((r) => idsIn(L[r].text))), at: h.from, lines: [...L.slice(h.from, h.to).map((l) => l.i), ...rows] });
  });
  return tables;
}

// The same data shown twice on one page: two tables sharing identifiers, or with nearly the same columns.
function checkTables(steps: SpotStep[]): Found[] {
  const out: Found[] = [];
  for (const s of steps) {
    const tables = tablesOf(s);
    for (let a = 0; a < tables.length; a++) for (let b = a + 1; b < tables.length; b++) {
      const A = tables[a], B = tables[b];
      const shared = [...A.ids].filter((x) => B.ids.has(x)).sort();
      const ca = new Map(A.columns.map((c) => [singular(c), c])), cb = new Set(B.columns.map(singular));
      const cols = [...ca.keys()].filter((c) => c && cb.has(c));
      const sameColumns = cols.length >= 3 && cols.length >= 0.6 * Math.min(A.columns.length, B.columns.length);
      const sameIds = shared.length >= 2;
      if (!sameIds && !sameColumns) continue;
      const an = A.name ? `“${A.name}”` : B.name ? "the table above it" : "one table";
      const bn = B.name ? `“${B.name}”` : A.name ? "the table below it" : "another";
      const evidence: string[] = [];
      if (shared.length) evidence.push(`${listOr(shared.slice(0, 4), "and")}${shared.length > 4 ? ` and ${shared.length - 4} more` : ""} ${shared.length === 1 ? "is" : "are"} in ${an} and in ${bn}`);
      if (cols.length) evidence.push(`Both have the columns ${listOr(cols.map((c) => ca.get(c)!), "and")}`);
      if (A.columns.length && B.columns.length) evidence.push(`${cap(an)}: ${A.columns.join(", ")}. ${cap(bn)}: ${B.columns.join(", ")}`);
      const spot = [...A.lines, ...B.lines].filter((i) => shared.some((x) => s.lines[i].text.includes(x)) || cols.includes(singular(s.lines[i].text)));
      out.push({
        draft: {
          key: `shown-twice|tables|${s.page}|${cols.length >= 2 ? cols.sort().join("/") : [A.name, B.name].sort().join("/")}`,
          kind: "shown-twice",
          title: !A.name && !B.name ? `Two tables on one page ${sameIds ? "show the same items" : "have nearly the same columns"}` : sameIds ? `${cap(an)} and ${bn} show the same items on one page` : `${cap(an)} and ${bn} have nearly the same columns`,
          rule: BUILT_IN.shownTwice, ruleFrom: "built in", severity: sameIds ? "high" : "medium",
          suggestion: A.name && B.name
            ? `Keep one of ${an} and ${bn}; show what the other adds from a row of the one you keep.`
            : "Keep one of the two tables; show what the other adds from a row of the one you keep.",
          evidence, provenance: "read-from-the-run",
        },
        places: [placeOf(s, spot.length ? spot : [A.at, B.at])],
      });
    }
  }
  return out;
}
const cap = (s: string) => s.replace(/^(“?)(\p{Ll})/u, (_m, a: string, c: string) => a + c.toUpperCase());

// Count cards that only restate the list below them: "Free 1" over a table with one row that says "free".
function checkCards(steps: SpotStep[]): Found[] {
  const out: Found[] = [];
  const isNum = (l?: Line) => !!l && /^\d+$/.test(l.text);
  const isLabel = (l?: Line) => !!l && !l.menu && words(l.text) <= 3 && l.text.length <= 24 && !/\d/.test(l.text);
  for (const s of steps) {
    const L = s.lines;
    const cards: { label: string; n: number; at: number; idx: number[] }[] = [];
    for (let i = 1; i < L.length; i++) if (isNum(L[i]) && isLabel(L[i - 1]) && !L[i].menu) cards.push({ label: L[i - 1].text, n: Number(L[i].text), at: i, idx: [i - 1, i] });
    // Cards come together: two or more within a dozen lines of each other.
    const run: typeof cards = [];
    for (const c of cards) { if (run.length && c.at - run.at(-1)!.at > 12) break; run.push(c); }
    if (run.length < 2) continue;
    const after = L.slice(run.at(-1)!.at + 1).filter((l) => !l.menu);
    const matches = run.map((c) => ({ c, cells: after.filter((l) => l.text.toLowerCase() === c.label.toLowerCase()) }));
    if (!matches.every((m) => m.cells.length === m.c.n) || !matches.some((m) => m.c.n > 0)) continue;
    const said = matches.filter((m) => m.c.n > 0);
    out.push({
      draft: {
        key: `shown-twice|cards|${s.page}|${run.map((c) => c.label.toLowerCase()).sort().join(",")}`,
        kind: "shown-twice",
        title: `${plural(run.length, "count card")} (${run.map((c) => `${c.label} ${c.n}`).join(", ")}) only restate the list below`,
        rule: BUILT_IN.shownTwice, ruleFrom: "built in", severity: "medium",
        suggestion: `Drop the count cards: the list below already says it (${said.map((m) => `${plural(m.c.n, "row says", "rows say")} “${m.cells[0].text}”`).join(", ")}).`,
        evidence: said.map((m) => `“${m.c.label} ${m.c.n}”, and the list below has ${plural(m.c.n, "row", "rows")} that ${m.c.n === 1 ? "says" : "say"} “${m.cells[0].text}”`),
        provenance: "read-from-the-run",
      },
      places: [placeOf(s, [...run.flatMap((c) => c.idx), ...said.flatMap((m) => m.cells.map((l) => l.i))])],
    });
  }
  return out;
}

/** A paragraph: a sentence or more, not a cell, a button, a label or a notice. */
function paragraph(s: SpotStep, l: Line): boolean {
  if (l.menu) return false;
  const t = tagOf(l);
  if (t && /^(td|th|button|a|label|legend|option|alert|summary|caption|h[1-6]?|dt|li)$/.test(t)) return false;
  const n = words(l.text);
  if (!/^[“"‘'(]?[\p{Lu}\d]/u.test(l.text)) return false;
  return (n >= 12 && /[.!?…]["”’)]?$/.test(l.text)) || n >= 20;
}

// Walls of text: explanation the pages could do without. One finding for the run, a place per page,
// the wordiest first; it comes back after "Not an issue" only when one of those pages' words change.
function checkWords(steps: SpotStep[], rule: Rule, from: Finding["ruleFrom"]): Found[] {
  const limit = rule.limit ?? 40;
  const pages = new Map<string, { s: SpotStep; paras: Line[]; n: number; note: string; key: string }>();
  for (const s of steps) {
    const paras = s.lines.filter((l) => paragraph(s, l));
    const n = paras.reduce((a, l) => a + words(l.text), 0);
    if (!paras.length || (n <= limit && paras.length < 3)) continue;
    const fieldAt = s.snap.fieldAt;
    const before = typeof fieldAt === "number" ? paras.filter((l) => l.i < fieldAt) : [];
    const nb = before.reduce((a, l) => a + words(l.text), 0);
    const note = before.length ? `${plural(before.length, "paragraph")}, ${nb} words before the first field` : `${plural(paras.length, "paragraph")}, ${n} words`;
    const had = pages.get(s.page);
    // A page seen on several steps: the step with the most words says it.
    if (!had || n > had.n) pages.set(s.page, { s, paras, n, note, key: `${s.page}|${hash(paras.map((l) => l.text).sort().join("\n"))}` });
  }
  if (!pages.size) return [];
  const all = [...pages.values()].sort((x, y) => y.n - x.n);
  const top = all[0];
  return [{
    draft: {
      key: `words|${hash(all.map((p) => p.key).sort().join("\n"))}`, kind: "words",
      title: all.length === 1 ? `${cap(top.note)} of explanation on one page` : `${all.length} pages explain themselves in paragraphs, up to ${top.n} words`,
      rule: rule.words, ruleFrom: from, severity: all.some((p) => p.paras.length >= 3 || p.n >= 80) ? "medium" : "low",
      suggestion: "Cut each explanation to what the person needs to act, and let the layout and the field labels say the rest.",
      evidence: all.slice(0, 5).map((p) => `“${maskEmails(p.s.snap.intent)}” (${p.s.title}, step ${p.s.snap.n}): ${p.note}, starting ${q(p.paras[0].text, 50)}`)
        .concat(all.length > 5 ? [`and ${plural(all.length - 5, "more page")}`] : []),
      provenance: "read-from-the-run",
    },
    places: all.map((p) => placeOf(p.s, p.paras.map((l) => l.i), p.note)),
  }];
}

// The same sentence on several pages (one finding for the run), or twice on one page (one each).
function checkRepeated(steps: SpotStep[], frame: Set<string>): Found[] {
  const seen = new Map<string, { pages: Map<string, { s: SpotStep; i: number }>; twice: { s: SpotStep; idx: number[] } | null }>();
  for (const s of steps) {
    const onStep = new Map<string, number[]>();
    for (const l of s.lines) {
      if (l.menu || words(l.text) < 8 || frame.has(l.text) || !/[.!?…]["”’)]?$/.test(l.text)) continue;
      const t = tagOf(l);
      if (t === "td" || t === "th") continue;
      const x = onStep.get(l.text) ?? []; x.push(l.i); onStep.set(l.text, x);
    }
    for (const [text, idx] of onStep) {
      const e = seen.get(text) ?? { pages: new Map(), twice: null };
      if (!e.pages.has(s.page)) e.pages.set(s.page, { s, i: idx[0] });
      if (idx.length >= 2 && !e.twice) e.twice = { s, idx };
      seen.set(text, e);
    }
  }
  const out: Found[] = [];
  for (const [text, e] of seen) {
    if (!e.twice) continue;
    out.push({
      draft: {
        key: `repeated|twice|${hash(text)}`, kind: "repeated",
        title: `The same sentence is on one page ${e.twice.idx.length === 2 ? "twice" : `${e.twice.idx.length} times`}`,
        rule: BUILT_IN.repeated, ruleFrom: "built in", severity: "medium",
        suggestion: "Say it once, where it is needed.",
        evidence: [`${q(text, 90)}, ${e.twice.idx.length} times on “${maskEmails(e.twice.s.snap.intent)}” (${e.twice.s.title}, step ${e.twice.s.snap.n})`],
        provenance: "read-from-the-run",
      },
      places: [placeOf(e.twice.s, e.twice.idx)],
    });
  }
  const across = [...seen].filter(([, e]) => e.pages.size >= 2).sort((x, y) => y[1].pages.size - x[1].pages.size);
  if (across.length) out.push({
    draft: {
      key: `repeated|pages|${hash(across.map(([t]) => t).sort().join("\n"))}`, kind: "repeated",
      title: across.length === 1 ? `The same sentence is on ${across[0][1].pages.size} pages` : `${across.length} sentences are repeated on other pages`,
      rule: BUILT_IN.repeated, ruleFrom: "built in", severity: "low",
      suggestion: "Say each once, where it is needed; a page that needs it again can link to it.",
      evidence: across.slice(0, 5).map(([t, e]) => `${q(t, 80)}: on ${plural(e.pages.size, "page")}`).concat(across.length > 5 ? [`and ${plural(across.length - 5, "more sentence")}`] : []),
      provenance: "read-from-the-run",
    },
    places: across.flatMap(([, e]) => [...e.pages.values()].map((p) => placeOf(p.s, [p.i], `says ${q(p.s.lines[p.i].text, 40)}`))),
  });
  return out;
}

// A title said twice: the page's title and a card's, the same words (only where the capture kept headings).
function checkTitles(steps: SpotStep[]): Found[] {
  const out: Found[] = [];
  for (const s of steps) {
    if (!knowsTags(s)) continue;
    const heads = s.lines.filter((l) => !l.menu && /^h[1-6]?$/.test(tagOf(l) ?? ""));
    const by = new Map<string, Line[]>();
    for (const h of heads) { const k = h.text.toLowerCase(); by.set(k, [...(by.get(k) ?? []), h]); }
    for (const [, hs] of by) {
      if (hs.length < 2) continue;
      out.push({
        draft: {
          key: `repeated|title|${s.page}|${hs[0].text.toLowerCase()}`, kind: "repeated",
          title: `“${hs[0].text}” is the page's title and a card's title too`,
          rule: BUILT_IN.title, ruleFrom: "built in", severity: "low",
          suggestion: `Drop the second “${hs[0].text}”: the page title already says it.`,
          evidence: [`“${hs[0].text}” is a heading ${hs.length} times on one page`],
          provenance: "read-from-the-run",
        },
        places: [placeOf(s, hs.map((h) => h.i))],
      });
    }
  }
  return out;
}

const MON = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\\.?";
const DATE_FORMATS: { name: string; re: RegExp }[] = [
  { name: "2 Dec 2026", re: new RegExp(`\\b\\d{1,2} ${MON},? \\d{4}\\b`) },
  { name: "Dec 2, 2026", re: new RegExp(`\\b${MON} \\d{1,2},? \\d{4}\\b`) },
  { name: "2026-12-02", re: /\b\d{4}-\d{2}-\d{2}\b/ },
  // Day and month in range, a year this century or the last, and not part of a version number (v1.8.2023).
  { name: "02/12/2026", re: /(?<![\d./])(?:0?[1-9]|[12]\d|3[01])\/(?:0?[1-9]|1[0-2])\/(?:19|20)\d\d(?![\d./])/ },
  { name: "02.12.2026", re: /(?<![\d.\w])(?:0?[1-9]|[12]\d|3[01])\.(?:0?[1-9]|1[0-2])\.(?:19|20)\d\d(?![\d.])/ },
];

// Dates written two ways.
function checkDates(steps: SpotStep[]): Found[] {
  const hits = new Map<string, { s: SpotStep; i: number }[]>();
  for (const s of steps) for (const l of s.lines) {
    const clean = l.text.replace(ADDRESSY, " ");
    for (const f of DATE_FORMATS) if (f.re.test(clean)) { const h = hits.get(f.name) ?? []; h.push({ s, i: l.i }); hits.set(f.name, h); }
  }
  if (hits.size < 2) return [];
  const names = DATE_FORMATS.map((f) => f.name).filter((n) => hits.has(n));
  const both = steps.find((s) => names.filter((n) => hits.get(n)!.some((h) => h.s === s)).length >= 2);
  const pick = (n: string) => (both && hits.get(n)!.find((h) => h.s === both)) || hits.get(n)!.find((h) => h.s.lines[h.i].box) || hits.get(n)![0];
  return [{
    draft: {
      key: `dates|${names.join(",")}`, kind: "dates",
      title: `Dates are written ${names.length} ways${both ? ", on the same page" : ""}`,
      rule: BUILT_IN.dates, ruleFrom: "built in", severity: both ? "medium" : "low",
      suggestion: `Write every date one way, for example ${names[0]}.`,
      evidence: names.map((n) => { const h = pick(n); return `like ${n}: ${q(h.s.lines[h.i].text, 60)} (${h.s.title}, step ${h.s.snap.n}), ${plural(hits.get(n)!.length, "line")} in all`; }),
      provenance: "read-from-the-run",
    },
    places: both ? [placeOf(both, names.map((n) => pick(n).i))] : names.map((n) => { const h = pick(n); return placeOf(h.s, [h.i]); }),
  }];
}

const INTERVAL = /\b(?:every|each)\s+\d+\s*(?:s|secs?|seconds?|mins?|minutes?)\b|\b(?:refreshing|updating|refreshes|updates|reloading)\s+in\s+\d+|\bauto[- ]?refresh|\bkeep watching\b|\bupdated \d+\s*(?:s|secs?|seconds?) ago\b/i;
const REFRESH = /^(?:refresh|refresh now|reload|update now|check now)$/i;

// Refresh buttons and countdowns on a live page.
function checkLive(steps: SpotStep[], rule: Rule, from: Finding["ruleFrom"]): Found[] {
  const out: Found[] = [];
  for (const s of steps) {
    const isBtn = (l: Line) => !tagOf(l) || /^(button|a|summary)$/.test(tagOf(l)!);
    // A button and its countdown can read as one line ("Refresh Updates every 10 s"): said as two.
    const lead = (l: Line) => /^(refresh now|refresh|reload|update now|check now)\s+(.+)$/i.exec(l.text);
    const tick: { l: Line; text: string }[] = [], btn: { l: Line; text: string }[] = [];
    for (const l of s.lines) {
      if (l.menu || words(l.text) > 12) continue;
      const m = lead(l);
      if (m && tagOf(l) === "button" && INTERVAL.test(m[2])) { btn.push({ l, text: m[1] }); tick.push({ l, text: m[2] }); continue; }
      if (REFRESH.test(l.text) && isBtn(l)) btn.push({ l, text: l.text });
      else if (INTERVAL.test(l.text)) tick.push({ l, text: l.text });
    }
    if (!tick.length && !btn.length) continue;
    const said = [...btn, ...tick];
    out.push({
      draft: {
        key: `live|${said.map((x) => x.text.toLowerCase()).sort().join("|")}`, kind: "live",
        title: tick.length && btn.length ? `A ${btn[0].text} button and ${q(tick[0].text, 40)} on a page that could update itself` : tick.length ? `${q(tick[0].text, 40)}: a countdown on a page that could update itself` : `A ${q(btn[0].text, 30)} button on a page that could update itself`,
        rule: rule.words, ruleFrom: from, severity: tick.length && btn.length ? "medium" : "low",
        suggestion: tick.length && btn.length ? "Let the page update by itself, and drop the button and the countdown." : tick.length ? "Let the page update by itself, and drop the countdown." : "Let the page update by itself, and drop the button.",
        evidence: said.map((x) => `${q(x.text)}${btn.includes(x) && tagOf(x.l) === "button" ? " (a button)" : ""}`),
        provenance: "read-from-the-run",
      },
      places: [placeOf(s, [...new Set(said.map((x) => x.l.i))])],
    });
  }
  return out;
}

/** Words that say a number is a measure of the thing, part of its content: a room's seats, a floor. */
const MEASURE = /\b(seats?|capacity|floor|level|size|people|guests?|persons?|beds?|rooms?|age|year|price|qty|quantity|minutes?|hours?|days?|km|kg|miles?)\b/i;

// Badges and counters: a number on its own in a menu, or "Requests (3)".
function checkCounters(steps: SpotStep[], rule: Rule, from: Finding["ruleFrom"]): Found[] {
  const out: Found[] = [];
  for (const s of steps) {
    const hits: { label: string; idx: number[] }[] = [];
    s.lines.forEach((l, i) => {
      const prev = s.lines[i - 1];
      // A count beside a way to go somewhere ("Inbox 3"): the label is a link or a button. A number that is part
      // of what a thing is ("Seats 8", a room's size; "Floor 3") is content, never a counter.
      const linkish = !tagOf(prev ?? l) || /^(a|button|li|summary|option)$/.test(tagOf(prev ?? l)!) || !!prev?.item?.nav;
      if (l.menu && /^\d{1,4}\+?$/.test(l.text) && prev?.menu && !/^\d/.test(prev.text) && linkish && !MEASURE.test(prev.text)) hits.push({ label: `${prev.text} ${l.text}`, idx: [i - 1, i] });
      else if (!l.menu && /^[\p{L}][\p{L}\s’'&-]{1,30}\s\(\d{1,4}\)$/u.test(l.text) && tagOf(l) !== "td" && !MEASURE.test(l.text)) hits.push({ label: l.text, idx: [i] });
    });
    if (!hits.length) continue;
    out.push({
      draft: {
        key: `counters|${hits.map((h) => h.label.replace(/\d+/g, "#")).sort().join("|")}`, kind: "counters",
        // A sentence about what is on the screen, not the check's name: "“Seats 8” on Rooms looks like a counter".
        title: hits.length === 1 ? `${q(hits[0].label, 40)} on ${pageWords(s)} looks like a counter` : `${listOr(hits.slice(0, 3).map((h) => q(h.label, 30)), "and")}${hits.length > 3 ? ` and ${hits.length - 3} more` : ""} on ${pageWords(s)} look like counters`,
        rule: rule.words, ruleFrom: from, severity: "low",
        suggestion: "Remove the counter; the list itself shows how many.",
        evidence: hits.map((h) => q(h.label)),
        provenance: "read-from-the-run",
      },
      places: [placeOf(s, hits.flatMap((h) => h.idx))],
    });
  }
  return out;
}

// More than one main action in view (only where the capture kept which buttons are filled).
function checkActions(steps: SpotStep[], rule: Rule, from: Finding["ruleFrom"]): Found[] {
  const out: Found[] = [];
  for (const s of steps) {
    const lit = s.lines.filter((l) => !l.menu && l.item?.filled && l.box && /^(button|a|summary)$/.test(tagOf(l) ?? "") && words(l.text) <= 5);
    // One button is one action: an icon or a glyph inside it (the ↗ after "Connect your agent") is part of it, never a
    // second one. A label with no letters or digits, or a box inside another lit box, is not counted.
    const inside = (a: Box, b: Box) => a !== b && a.x >= b.x - 0.002 && a.y >= b.y - 0.002 && a.x + a.width <= b.x + b.width + 0.002 && a.y + a.height <= b.y + b.height + 0.002;
    const main = lit.filter((l) => /[\p{L}\p{N}]/u.test(l.text) && !lit.some((o) => o !== l && inside(l.box!, o.box!)));
    const labels = [...new Set(main.map((l) => l.text))];
    if (labels.length < 2) continue;
    out.push({
      draft: {
        key: `actions|${s.page}|${labels.map((x) => x.toLowerCase()).sort().join("|")}`, kind: "actions",
        title: `${labels.length} main-looking actions on one screen: ${listOr(labels.slice(0, 4).map((x) => `“${x}”`), "and")}`,
        rule: rule.words, ruleFrom: from, severity: "medium",
        suggestion: `Keep one main action (the one a person takes next here) and make the others quiet.`,
        evidence: [`${listOr(labels.map((x) => `“${x}”`), "and")} are all drawn as filled buttons`],
        provenance: "read-from-the-run",
      },
      places: [placeOf(s, main.map((l) => l.i))],
    });
  }
  return out;
}

const THEME = /^(?:theme|themes|dark mode|light mode|toggle theme|switch theme|appearance|system theme|dark theme|light theme)$/i;

// A theme picker.
function checkTheme(steps: SpotStep[], rule: Rule, from: Finding["ruleFrom"]): Found[] {
  const out: Found[] = [];
  for (const s of steps) {
    const hit = s.lines.find((l) => THEME.test(l.text) && (!tagOf(l) || /^(button|a|label|option|summary)$/.test(tagOf(l)!)));
    if (!hit) continue;
    out.push({
      draft: {
        key: `theme|${hit.text.toLowerCase()}`, kind: "theme",
        title: `A ${q(hit.text, 30)} picker`,
        rule: rule.words, ruleFrom: from, severity: "low",
        suggestion: "Remove the theme picker; follow the system's light or dark setting.",
        evidence: [`${q(hit.text)}${tagOf(hit) === "button" ? " (a button)" : ""}`],
        provenance: "read-from-the-run",
      },
      places: [placeOf(s, [hit.i])],
    });
  }
  return out;
}

// ---------- what a model saw (written by a looker; read here as data) ----------

/** One thing a judge saw in a step's screenshot, against the closed checklist. */
export type Look = { kind: string; what: string; where?: string; quote?: string; box?: Box; rule: string };
/** A surface hands this in when a judge is set up; this file never calls a model itself. */
export type Looker = { name: string; look: (shotFile: string, context: { title: string; intent: string; url: string; dir: string }) => Promise<Look[]> };
type LookFile = { judge: string; steps: { n: number; shot: string; at: string; looks: Look[] }[] };
export const LOOK_FILE = "spotted-look.json";

const validBox = (b: unknown): b is Box => !!b && typeof b === "object" && ["x", "y", "width", "height"].every((k) => typeof (b as Record<string, unknown>)[k] === "number")
  && (b as Box).x >= 0 && (b as Box).y >= 0 && (b as Box).width > 0.005 && (b as Box).height > 0.005 && (b as Box).x + (b as Box).width <= 1.01 && (b as Box).y + (b as Box).height <= 1.01;

function checkLooked(steps: SpotStep[]): Found[] {
  const out: Found[] = [];
  const files = new Map<string, LookFile | null>();
  for (const s of steps) {
    if (!files.has(s.dir)) files.set(s.dir, readJson<LookFile | null>(path.join(s.dir, LOOK_FILE), null));
    const f = files.get(s.dir);
    const entry = f?.steps.find((x) => x.n === s.snap.n && x.shot === s.snap.shot);
    for (const lk of entry?.looks ?? []) {
      // Proof: the words it quotes are on that screen and in view, or it gave a box on the picture.
      const quote = lk.quote ? norm(lk.quote).toLowerCase() : "";
      const line = quote.length >= 3 ? s.lines.find((l) => l.box && l.text.toLowerCase().includes(quote)) : undefined;
      const boxes = line ? [line.i] : [];
      if (!line && !validBox(lk.box)) continue;
      const place = placeOf(s, boxes);
      if (!line && lk.box) place.boxes = [lk.box];
      const kind = (lk.kind || "").toUpperCase();
      out.push({
        draft: {
          key: `visual|${kind}|${s.page}|${hash(norm(lk.what).toLowerCase())}`, kind: "visual",
          title: `${cap(kind.toLowerCase())}: ${maskEmails(norm(lk.what)).slice(0, 140)}`,
          rule: lk.rule, ruleFrom: "the picture checklist",
          severity: /CLIPPED|OVERLAP|CUT OFF|BROKEN|NOT FOR THE CAMERA/.test(kind) ? "medium" : "low",
          suggestion: "Open the picture and decide; if it is real, fix how it is drawn.",
          evidence: [`${f!.judge} saw it in the screenshot${lk.where ? ` (${lk.where})` : ""}${line ? `, at ${q(line.text, 50)}` : ""}`],
          provenance: "seen-in-a-frame",
        },
        places: [place],
      });
    }
  }
  return out;
}

/** Look at each step's screenshot with the judge a surface handed in, and keep what it saw in
    the session folder for the checks above to read. On a scheduled run only the screens that
    changed; on demand, every one. Never throws: a look that fails is a look not taken. */
export async function lookAt(steps: SpotStep[], looker: Looker, o: { changedOnly?: boolean; max?: number; log?: (l: string) => void } = {}): Promise<{ looked: number; failed: number }> {
  const todo = steps.filter((s) => s.snap.shot && (!o.changedOnly || s.changed) && fs.existsSync(path.join(s.dir, s.snap.shot))).slice(0, o.max ?? 400);
  let looked = 0, failed = 0;
  for (const s of todo) {
    try {
      const looks = (await looker.look(path.join(s.dir, s.snap.shot!), { title: s.title, intent: s.snap.intent, url: s.snap.url, dir: s.dir })).slice(0, 5);
      const file = path.join(s.dir, LOOK_FILE);
      const f = readJson<LookFile>(file, { judge: looker.name, steps: [] });
      f.judge = looker.name;
      f.steps = [...f.steps.filter((x) => x.n !== s.snap.n), { n: s.snap.n, shot: s.snap.shot!, at: new Date().toISOString(), looks }].sort((a, b) => a.n - b.n);
      writeJson(file, f);
      looked++;
    } catch (e) {
      // A judge that does not answer once will not answer for the next screen either: said once, in words.
      failed += todo.length - looked - failed;
      const why = String((e as Error).message).split("\n")[0];
      o.log?.(/exited \d|not logged in|sign/i.test(why) ? "  The screens were not looked at this time: the AI that looks at them did not answer (is it signed in on this Mac?)." : `  The screens were not looked at this time: ${why.slice(0, 120)}`);
      break;
    }
  }
  return { looked, failed };
}

// ---------- putting it together ----------

export type SpotState = { dismissed: Record<string, { at: string; title: string }>; sent: Record<string, { at: string; session: string; request: string }> };
export const stateFile = (root: string) => path.join(journeysDir(root), ".spotted.json");
export const readSpotState = (root: string): SpotState => { const s = readJson<Partial<SpotState>>(stateFile(root), {}); return { dismissed: s.dismissed ?? {}, sent: s.sent ?? {} }; };
export function writeSpotState(root: string, s: SpotState): void { fs.mkdirSync(journeysDir(root), { recursive: true }); writeJson(stateFile(root), s); }

/** "Not an issue": never shown again for this signature. */
export function dismiss(root: string, f: Pick<Finding, "sig" | "title">): void {
  const s = readSpotState(root);
  s.dismissed[f.sig] = { at: new Date().toISOString(), title: f.title };
  writeSpotState(root, s);
}

export type Spotted = {
  findings: Finding[];
  /** What was read: how many journeys and steps, and from which rules. */
  journeys: number; steps: number; rules: Rules;
  dismissed: number;
  /** Checks that could not run on runs recorded before Retake kept what each line is. */
  older: number;
  /** Looked at by a model: how many screens, and with what. */
  looked: { screens: number; judge: string | null };
};

const MAX_PLACES = 6;

/** Every finding for these journeys' latest runs: the checks, deduplicated, proof required,
    what the person called not an issue left out. */
export function spot(root: string, journeys: string[], o: { projectFolder?: string | null; steps?: SpotStep[] } = {}): Spotted {
  const steps = o.steps ?? latestSteps(root, journeys);
  const rules = readRules(root, o.projectFolder ?? null);
  const state = readSpotState(root);
  const frame = frameLines(steps);
  const ruleFor = (c: RuleCheck) => rules.rules.find((r) => r.check === c);
  const from: Finding["ruleFrom"] = rules.from;
  const names = [
    ...SYNONYMS.map((terms) => ({ terms, words: BUILT_IN.names, from: "built in" as const })),
    ...rules.rules.filter((r) => r.check === "names" && r.terms).map((r) => ({ terms: r.terms!, words: r.words, from })),
  ];
  // A group the rules name again is checked once, citing the rules' words.
  const groups = names.filter((g, i) => !names.some((h, k) => k > i && h.from !== "built in" && g.terms.every((t) => h.terms.includes(t))));
  const found: Found[] = [
    ...checkTables(steps), ...checkCards(steps), ...checkNames(steps, groups),
    ...checkRepeated(steps, frame), ...checkTitles(steps), ...checkDates(steps),
    ...(ruleFor("words") ? checkWords(steps, ruleFor("words")!, from) : []),
    ...(ruleFor("live") ? checkLive(steps, ruleFor("live")!, from) : []),
    ...(ruleFor("counters") ? checkCounters(steps, ruleFor("counters")!, from) : []),
    ...(ruleFor("actions") ? checkActions(steps, ruleFor("actions")!, from) : []),
    ...(ruleFor("theme") ? checkTheme(steps, ruleFor("theme")!, from) : []),
    ...checkLooked(steps),
  ];
  // One finding per issue, with every place it is seen: one place per page and journey.
  const by = new Map<string, { d: Draft; places: Place[] }>();
  for (const f of found) {
    const e = by.get(f.draft.key) ?? { d: f.draft, places: [] };
    for (const p of f.places) if (!e.places.some((x) => x.page === p.page && x.journey === p.journey)) e.places.push(p);
    // The strongest evidence says it: a page where the tables share items beats one where they only share columns.
    if (SEVERITY_ORDER.indexOf(f.draft.severity) < SEVERITY_ORDER.indexOf(e.d.severity)) e.d = f.draft;
    by.set(f.draft.key, e);
  }
  let dismissed = 0;
  const findings: Finding[] = [];
  for (const { d, places } of by.values()) {
    const sig = hash(d.key);
    if (state.dismissed[sig]) { dismissed++; continue; }
    // Proof, not claims: a box on a screenshot, or the counted words.
    const shown = places.filter((p) => p.shot && p.boxes.length).concat(places.filter((p) => !(p.shot && p.boxes.length)));
    if (!shown.some((p) => p.boxes.length) && !d.evidence.length) continue;
    const { key: _key, ...rest } = d;
    findings.push({ ...rest, sig, places: shown.slice(0, MAX_PLACES), more: Math.max(0, shown.length - MAX_PLACES) });
  }
  findings.sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || b.places.length + b.more - (a.places.length + a.more));
  const lookedDirs = new Set(steps.map((s) => s.dir).filter((d) => fs.existsSync(path.join(d, LOOK_FILE))));
  const lookedFiles = [...lookedDirs].map((d) => readJson<LookFile | null>(path.join(d, LOOK_FILE), null)).filter((f): f is LookFile => !!f);
  return {
    findings, journeys: new Set(steps.map((s) => s.journey)).size, steps: steps.length, rules, dismissed,
    older: steps.filter((s) => !knowsTags(s)).length,
    looked: { screens: lookedFiles.reduce((a, f) => a + f.steps.length, 0), judge: lookedFiles[0]?.judge ?? null },
  };
}

/** The window's one quiet line: "5 things spotted", or nothing. */
export const spottedLine = (n: number) => n ? `${n} ${n === 1 ? "thing" : "things"} spotted` : null;
export const NOTHING = "Nothing spotted by these checks";

const clock = (t: number | null) => t === null ? "" : `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const pct = (b: Box) => `${Math.round(b.x * 100)}% across, ${Math.round(b.y * 100)}% down`;

/** The list in plain text, for a terminal or an agent. */
export function spotReport(sp: Spotted, o: { name?: string; outRoot?: string; root?: string } = {}): string[] {
  const out: string[] = [];
  const rel = (p: string) => (o.root ? path.relative(o.root, p) || p : p);
  const about = `${o.name ? `${o.name}: ` : ""}${plural(sp.journeys, "journey")}, ${plural(sp.steps, "screen")} from the latest runs`;
  if (!sp.findings.length) {
    out.push(`${NOTHING}. (${about})`);
  } else {
    out.push(`${spottedLine(sp.findings.length)} (${about})`);
    for (const kind of KIND_ORDER) {
      const fs_ = sp.findings.filter((f) => f.kind === kind);
      if (!fs_.length) continue;
      out.push("", KIND_WORDS[kind]);
      for (const f of fs_) {
        out.push(`  [${f.severity}] ${f.title}`);
        out.push(`    rule: “${f.rule.replace(/[.]$/, "")}” (${f.ruleFrom})`);
        for (const e of f.evidence) out.push(`    seen: ${e}`);
        for (const p of f.places) {
          const shot = p.shot ? rel(path.join(o.outRoot ?? "", "watch", p.session, p.shot)) : null;
          out.push(`    where: ${p.title}, step ${p.n} “${maskEmails(p.intent)}”${p.t !== null ? ` at ${clock(p.t)}` : ""}${p.note ? ` — ${p.note}` : ""}${shot ? ` · ${shot}${p.boxes[0] ? ` (boxed at ${pct(p.boxes[0])})` : " (below the fold: words only)"}` : ""}`);
        }
        if (f.more) out.push(`    and ${plural(f.more, "more place")}`);
        out.push(`    try: ${f.suggestion}`);
        out.push(`    [${f.provenance}] ${f.provenance === "read-from-the-run" ? "counted from the text the run recorded" : "seen in the screenshot by a model"}`);
        out.push(`    id: ${f.sig}`);
      }
    }
  }
  out.push("");
  out.push(`Rules: ${sp.rules.from === "your rules" ? rel(sp.rules.file!) : "the built-in set (add watch/design.md to use your own)"}${sp.rules.undecided.length ? `; ${plural(sp.rules.undecided.length, "rule")} not yet decided, not judged` : ""}${sp.rules.unchecked.length ? `; not countable, so not checked: ${sp.rules.unchecked.map((r) => q(r, 50)).join(", ")}` : ""}.`);
  if (sp.older) out.push(`${plural(sp.older, "screen")} came from runs recorded before Retake kept which text is a heading, a button or a table: on those, the title and main-action checks did not run, and tables are told apart by their column names.`);
  out.push(sp.looked.judge ? `A model (${sp.looked.judge}) has looked at ${plural(sp.looked.screens, "screen")} against the picture checklist.` : "No model looked at the pictures: these come from the text alone.");
  if (sp.dismissed) out.push(`${plural(sp.dismissed, "thing")} the person called not an issue ${sp.dismissed === 1 ? "is" : "are"} left out.`);
  out.push("These are things to look at, not verdicts. Each says how it was found; the person decides.");
  return out;
}

// ---------- a picture of the spot ----------

/** The crop the window shows: the boxes and about 80 px around them, as shares of the picture. */
export function cropOf(p: Pick<Place, "boxes" | "width" | "height">, pad = 80): Box | null {
  if (!p.boxes.length || !p.width || !p.height) return null;
  const l = Math.min(...p.boxes.map((b) => b.x)) * p.width - pad, t = Math.min(...p.boxes.map((b) => b.y)) * p.height - pad;
  const r = Math.max(...p.boxes.map((b) => b.x + b.width)) * p.width + pad, btm = Math.max(...p.boxes.map((b) => b.y + b.height)) * p.height + pad;
  const x = Math.max(0, l), y = Math.max(0, t);
  const w = Math.min(p.width, Math.max(r, x + 360)) - x, h = Math.min(p.height, Math.max(btm, y + 160)) - y;
  return { x: x / p.width, y: y / p.height, width: w / p.width, height: h / p.height };
}

/** The crop as a PNG, the spot outlined: the picture that goes with a request to the agent. */
export function markedCrop(png: Buffer, place: Pick<Place, "boxes" | "width" | "height">): Buffer | null {
  let pic;
  try { pic = decodePng(png); } catch { return null; }
  const c = cropOf({ ...place, width: pic.width, height: pic.height });
  if (!c) return null;
  const x0 = Math.round(c.x * pic.width), y0 = Math.round(c.y * pic.height), w = Math.round(c.width * pic.width), h = Math.round(c.height * pic.height);
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) data.set(pic.data.subarray(((y0 + y) * pic.width + x0) * 4, ((y0 + y) * pic.width + x0 + w) * 4), y * w * 4);
  const put = (x: number, y: number) => { if (x < 0 || y < 0 || x >= w || y >= h) return; const o = (y * w + x) * 4; data[o] = 221; data[o + 1] = 165; data[o + 2] = 71; data[o + 3] = 255; };
  for (const b of place.boxes) {
    const bx = Math.round(b.x * pic.width) - x0 - 4, by = Math.round(b.y * pic.height) - y0 - 3, bw = Math.round(b.width * pic.width) + 8, bh = Math.round(b.height * pic.height) + 6;
    for (let k = 0; k < 2; k++) {
      for (let x = bx; x <= bx + bw; x++) { put(x, by + k); put(x, by + bh - k); }
      for (let y = by; y <= by + bh; y++) { put(bx + k, y); put(bx + bw - k, y); }
    }
  }
  return encodePng({ width: w, height: h, data });
}

/** A finding's facts, a line each: the rule, what was counted, every place, the suggestion, how it was found.
    With pictures (one per place, or null), each place says where its outlined picture is. */
export function findingLines(f: Finding, pictures?: (string | null)[]): string[] {
  return [
    `Rule: “${f.rule}” (${f.ruleFrom})`,
    ...f.evidence.map((e) => `Seen: ${e}`),
    ...f.places.map((p, i) => `Where: ${p.title}, step ${p.n} “${maskEmails(p.intent)}”, ${p.url}${p.t !== null ? ` at ${clock(p.t)} in the run` : ""}${p.note ? ` (${p.note})` : ""}${
      !pictures ? "" : pictures[i] ? `. Picture, the spot outlined: ${pictures[i]}` : p.boxes.length ? "" : ". Below the fold: words only"}`),
    ...(f.more ? [`And ${plural(f.more, "more place")}.`] : []),
    `Suggestion: ${f.suggestion}`,
    `How it was found: [${f.provenance}] ${f.provenance === "read-from-the-run" ? "counted from the text the run recorded" : "seen in the screenshot by a model"}.`,
  ];
}

/** What goes to the agent when the person presses Send to agent: their request, with the evidence. */
export function requestNote(f: Finding): string {
  return [`Watch spotted this in the app's interface, and I'd like you to look at it: ${f.title}.`, ...findingLines(f)].join("\n");
}

// ---------- Fix all ----------

const sevWord = (s: Severity) => s[0].toUpperCase() + s.slice(1);

/** The order Fix all sends them in: grouped by kind, the kind with the most serious finding first
    (then the window's order), and the most serious first within each kind. */
export function groupForAll(findings: Finding[]): { kind: Kind; words: string; items: Finding[] }[] {
  const sev = (f: Finding) => SEVERITY_ORDER.indexOf(f.severity);
  return KIND_ORDER.filter((k) => findings.some((f) => f.kind === k))
    .map((k) => ({ kind: k, words: KIND_WORDS[k], items: findings.filter((f) => f.kind === k).sort((a, b) => sev(a) - sev(b)) }))
    .sort((a, b) => sev(a.items[0]) - sev(b.items[0]) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
}

/** What the window says once they have gone: "Saved 18 for your agent". Saved, not sent: the
    request waits in the workspace until an agent next works there. */
export const sentAllLine = (n: number) => `Saved ${n} for your agent`;

/** Fix all's request, as the agent reads it: the person's ask, then every finding under its kind. */
export function allRequestBrief(o: { project: string; dir: string; groups: { words: string; items: Finding[] }[]; pictures: Map<string, (string | null)[]>; earlier: Map<string, string> }): string {
  const n = o.groups.reduce((a, g) => a + g.items.length, 0);
  const out = [
    `# Fix request: what Watch spotted in ${o.project}`,
    "",
    `I'd like you to fix ${n === 1 ? "this thing" : `these ${n} things`} Watch spotted in the app's interface.`,
    "",
    `After the tests ran, Watch read what every screen of the latest runs said and spotted ${n === 1 ? "it" : "them"}: inconsistencies, things shown twice, clutter, walls of text. The person read the list and sent all of it to you at once with Fix all, leaving out only what they called not an issue. ${n === 1 ? "It has" : "They are grouped by kind, the most serious first. Each has"} the rule it goes against, what was counted, every place it was seen (journey, step and the moment in the run's video) with a picture of the spot outlined, and a suggestion. The suggestion is a starting point, not an order. Check each against the app first: decide whether it is a real problem, change only what it is about, and say plainly what you changed and what you left, and why. Several may share one cause, and one change can answer them all.`,
    "",
    `Project: ${o.project}`,
    `Session folder: ${o.dir}`,
    "",
  ];
  let i = 0;
  for (const g of o.groups) {
    out.push(`## ${g.words} (${g.items.length})`, "");
    for (const f of g.items) {
      out.push(`### ${++i}. ${sevWord(f.severity)}: ${f.title}`, "", ...findingLines(f, o.pictures.get(f.sig)).map((l) => `- ${l}`));
      const was = o.earlier.get(f.sig);
      if (was) out.push(`- Sent before, on its own: ${was}. It is here once, so the list is whole.`);
      out.push("");
    }
  }
  return out.join("\n");
}

export type SentAll = { request: string; dir: string; session: string; md: string; json: string; sent: number };

/** The session the one request goes on: the newest run any of the findings was seen in. */
export function homeSession(outRoot: string, findings: Finding[]): string | null {
  const ids = [...new Set(findings.flatMap((f) => f.places.map((p) => p.session)))];
  const metas = ids.map((id) => readMeta(path.join(outRoot, "watch", id))).filter((m): m is NonNullable<typeof m> => !!m);
  return metas.sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0]?.id ?? null;
}

/**
 * Fix all: every finding in the list (what the person called not an issue is
 * already out of it) as ONE fix request, the same path as their notes: a note
 * per finding on one session, one fix-request*.md/json, one line on
 * fix-queue.jsonl. A finding sent on its own before is in it once, marked.
 * Only ever called because the person pressed Fix all, or passed --send-all.
 */
export function sendAllSpotted(o: { root: string; outRoot: string; project: { id: string; name: string }; findings: Finding[]; session?: string }): SentAll | null {
  if (!o.findings.length) return null;
  const session = o.session ?? homeSession(o.outRoot, o.findings);
  if (!session) throw new Error("The runs they were seen in are gone.");
  const dir = path.join(o.outRoot, "watch", session);
  const state = readSpotState(o.root);
  const groups = groupForAll(o.findings);
  const pictures = new Map<string, (string | null)[]>();
  const earlier = new Map<string, string>();
  const ns: number[] = [];
  for (const f of groups.flatMap((g) => g.items)) {
    const n = (readFlagsIn(dir).at(-1)?.n ?? 0) + 1;
    const pics = f.places.map((p, k) => {
      if (!p.shot || !p.boxes.length) return null;
      try {
        const png = markedCrop(fs.readFileSync(path.join(o.outRoot, "watch", p.session, p.shot)), p);
        if (!png) return null;
        const rel = `shots/spotted-${String(n).padStart(2, "0")}-${k + 1}.png`;
        fs.mkdirSync(path.join(dir, "shots"), { recursive: true });
        fs.writeFileSync(path.join(dir, rel), png);
        return rel;
      } catch { return null; }   // the words still say it
    });
    pictures.set(f.sig, pics.map((r) => (r ? path.join(dir, r) : null)));
    const was = state.sent[f.sig];
    if (was) earlier.set(f.sig, was.session === session ? was.request : `${was.request} on ${was.session}`);
    // The step and moment belong to this session only when the finding was seen in it.
    const here = f.places.find((p) => p.session === session) ?? null;
    const note = [`${sevWord(f.severity)}: ${f.title}`, `Kind: ${KIND_WORDS[f.kind]}`, ...findingLines(f, pics), ...(was ? [`Sent before, on its own: ${earlier.get(f.sig)}.`] : [])].join("\n");
    appendFlag(dir, { kind: "note", step: here?.n ?? null, time: here?.t ?? 0, at: new Date().toISOString(), note, screenshot: pics.find(Boolean) ?? here?.shot ?? null, url: (here ?? f.places[0])?.url ?? "", source: "spotted" });
    ns.push(n);
  }
  const w = writeFixRequest(dir, { only: ns, brief: allRequestBrief({ project: o.project.name, dir, groups, pictures, earlier }), extra: { spotted: { project: o.project.id, all: true } } });
  if (!w) return null;
  writeReport(dir);
  const at = new Date().toISOString();
  for (const f of o.findings) state.sent[f.sig] = { at, session, request: w.name };
  writeSpotState(o.root, state);
  return { request: w.name, dir, session, md: w.md, json: w.json, sent: o.findings.length };
}

// ---------- by project ----------

/** One project's findings: its journeys' latest runs, with its own rules if it has them. */
export function spotProject(root: string, project: { id: string; journeys: string[] }, only?: string[]): Spotted {
  const folder = fs.existsSync(path.join(journeysDir(root), project.id)) ? project.id : null;
  return spot(root, only ?? project.journeys, { projectFolder: folder });
}

const cache = new Map<string, { key: string; value: Spotted }>();
const mtime = (f: string) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };

/** The same, remembered until a run, a look, a rule or a dismissal changes: the window asks every few seconds. */
export function spotProjectCached(root: string, project: { id: string; journeys: string[] }): Spotted {
  const parts: (string | number)[] = [stateFile(root), path.join(journeysDir(root), "design.md"), path.join(journeysDir(root), project.id, "design.md")].map(mtime);
  for (const j of project.journeys) {
    const d = readLast(root, j)?.dir ?? "";
    parts.push(d, mtime(path.join(d, "snapshots.json")), mtime(path.join(d, LOOK_FILE)));
  }
  const key = JSON.stringify(parts);
  const had = cache.get(`${root}|${project.id}`);
  if (had && had.key === key) return had.value;
  const value = spotProject(root, project);
  cache.set(`${root}|${project.id}`, { key, value });
  return value;
}

/** After a batch of runs: look at the screens that changed (when a judge was handed in), then say in one
    line what was spotted. Never throws: what is spotted never fails a run. */
export async function spotAfterRun(o: { root: string; journeys: string[]; projects: { id: string; name: string; journeys: string[] }[]; look?: Looker | null; log?: (l: string) => void }): Promise<string[]> {
  const out: string[] = [];
  try {
    if (o.look) {
      const steps = latestSteps(o.root, o.journeys);
      // Only the screens that changed, and not too many of them: this runs every night.
      const r = await lookAt(steps, o.look, { changedOnly: true, max: 8, log: o.log });
      if (r.looked) out.push(`  looked at ${r.looked} changed screen${r.looked === 1 ? "" : "s"} with ${o.look.name}`);
    }
    for (const p of o.projects) {
      const ran = p.journeys.filter((j) => o.journeys.includes(j));
      if (!ran.length) continue;
      const sp = spotProject(o.root, p);
      const line = spottedLine(sp.findings.length);
      if (line) out.push(`◇ ${p.name}: ${line} in the interface — \`retake watch spot ${p.id}\` lists them`);
    }
  } catch (e) { out.push(`· nothing spotted this time: ${String((e as Error).message).split("\n")[0].slice(0, 120)}`); }
  return out;
}
