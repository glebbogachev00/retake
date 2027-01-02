/** What happened, in one sentence a person reads at a glance.

    "All 24 passed. 17 look different." for the project, the list saying for
    each journey what: "2 new items in the left menu". For one journey, or
    Show me: "the left menu has 2 new items (Dependency graph, Sign-in &
    security)". The same difference seen on many
    steps and in many journeys is said once. Where it is, is said only as
    simply as it can be known: "the left menu" when the changed lines sit in
    a nav or aside (or, for runs recorded before Retake kept where each line
    is, when the changed picture is a narrow strip at the left), otherwise
    "on the page".

    "Show me" gets one close-up: the changed lines and a little around them,
    the normal and this run side by side with the same crop, each changed
    line boxed on its own. When a changed line is not in a picture Retake
    kept, there is no close-up: an unrelated screenshot is worse than none. */
import fs from "node:fs";
import path from "node:path";
import { maskEmails, type MenuShot, type Snapshot, type StepChange } from "./compare.js";
import { readSnapshots, type Baseline, type RunRecord } from "./journey-store.js";

type Box = { x: number; y: number; width: number; height: number };
export type Closeup = {
  journey: string;
  /** Pictures, the crop (a share of each picture) and a box per changed line, on each side. */
  before: { src: string; crop: Box; boxes: Box[]; width: number; height: number };
  after: { src: string; crop: Box; boxes: Box[]; width: number; height: number };
};
export type Story = {
  sentence: string; what: string; broke: string[]; different: string[]; closeup: Closeup | null;
  /** Each changed journey's own phrase, for its line in the list: "the left menu has 3 new items (…)". */
  each: Record<string, string>;
};
export type StoryRow = { name: string; title: string; status: string | null; last: RunRecord | null; baseline: Baseline | null };

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const list = (xs: string[]) => {
  const shown = xs.slice(0, 4);
  const more = xs.length - shown.length;
  return shown.join(", ") + (more > 0 ? `, and ${more} more` : "");
};
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
/** A sentence's end: no second full stop after one already inside a quote. */
export const stop = (s: string) => /[.!?…][”"’)]?$/.test(s) ? s : s + ".";

/** A long line that now reads differently, said by the words that changed and one either side:
    “Leaning towards seats…” now reads “Decided on seats…”. A short line is said whole. */
export function rewording(before: string, after: string): [string, string] {
  if (before.length <= 48 && after.length <= 48) return [before, after];
  const a = before.split(" "), b = after.split(" ");
  let head = 0; while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0; while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const cut = (w: string[]) => {
    const from = Math.max(0, head - 1), to = Math.min(w.length, w.length - tail + 1);
    const core = w.slice(from, to).join(" ");
    return (from > 0 ? "…" : "") + (to < w.length ? core.replace(/[,:;]$/, "") + "…" : core);
  };
  const x = cut(a), y = cut(b);
  // When most of the line changed, the shorter cut says no more than the line itself.
  return x.length > 60 || y.length > 60 ? [before, after] : [x, y];
}

/** The box of a line in a snapshot, and whether it sits in a menu, if the snapshot says. */
function placeOf(snap: Snapshot | undefined, line: string): { box: Box | null; menu: boolean; left: boolean; known: boolean } {
  if (!snap?.items) return { box: null, menu: false, left: false, known: false };
  const i = snap.text.findIndex((t) => norm(t) === line);
  const it = i >= 0 ? snap.items[i] : undefined;
  if (!it) return { box: null, menu: false, left: false, known: false };
  // A nav anywhere, or an aside at the left, is a menu; an aside at the right is part of the page.
  return { box: it.box, menu: it.menu !== undefined && (!!it.nav || !!it.left), left: !!it.left, known: true };
}

/** Where a changed step's new lines sit in its picture, as shares of it (the
    boxes Retake draws over a preview), else where the picture changed. */
export function changedBoxes(after: Snapshot | undefined, c: StepChange): Box[] {
  const out: Box[] = [];
  for (const t of c.text?.added ?? []) { const p = placeOf(after, norm(t)); if (p.box) out.push(p.box); }
  if (!out.length && c.picture?.box) out.push(c.picture.box);
  return out.slice(0, 8);
}

/** The marks one picture carries (2 Jan: cards showed four or five boxes stacked on one spot, nested round a card
    and its own text): boxes that overlap, nest or nearly touch become one outline round them all, and only the
    first `cap` are drawn; `more` says how many were left off. Shares of the picture in, shares out. */
export function fewMarks(boxes: Box[], cap = 2, near = 0.012): { boxes: Box[]; more: number } {
  let xs = boxes.filter((b) => b && b.width > 0 && b.height > 0).map((b) => ({ ...b }));
  const touch = (a: Box, b: Box) => a.x - near < b.x + b.width && b.x - near < a.x + a.width && a.y - near < b.y + b.height && b.y - near < a.y + a.height;
  for (let merged = true; merged;) {
    merged = false;
    outer: for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) {
      if (!touch(xs[i], xs[j])) continue;
      const a = xs[i], b = xs[j], x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
      xs[i] = { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
      xs.splice(j, 1); merged = true; break outer;
    }
  }
  return { boxes: xs.slice(0, cap), more: Math.max(0, xs.length - cap) };
}

/** For a run recorded before Retake kept where each line is: a narrow, tall strip of changed picture at the left. */
const leftStrip = (c: StepChange) => { const b = c.picture?.box; return !!b && b.x < 0.3 && b.width < 0.3 && b.height > 0.2; };


/** With `only`, the sentence is about that one journey, but where its lines sit is judged with the
    whole project, so a journey's page and the project's screen name the same place the same way. */
export function tellStory(rows: StoryRow[], o: { root: string; sessionDir: (r: StoryRow) => string | null; only?: string }): Story {
  const ran = rows.filter((r) => r.status && r.status !== "skipped");
  const broke = ran.filter((r) => r.status === "failed");
  const different = ran.filter((r) => r.status === "changed");

  // Every changed line, once, with where it sits: in a menu, or on the page.
  type Line = { text: string; added: boolean; menu: "left menu" | "menu" | null; strip: boolean; journeys: Set<string> };
  const lines = new Map<string, Line>();
  const changes: { row: StoryRow; c: StepChange; after?: Snapshot; before?: Snapshot }[] = [];
  for (const r of different) {
    const dir = o.sessionDir(r);
    const afterSnaps = dir ? readSnapshots(dir) : [];
    for (const c of r.last?.changes ?? []) {
      const after = afterSnaps.find((s) => s.n === c.n);
      const before = r.baseline?.steps.find((s) => s.intent === c.intent) ?? r.baseline?.steps.find((s) => s.n === c.n);
      changes.push({ row: r, c, after, before });
      for (const [added, xs] of [[true, c.text?.added ?? []], [false, c.text?.removed ?? []]] as const) {
        for (const raw of xs) {
          const text = norm(raw), key = `${added ? "+" : "-"}${text}`;
          const p = placeOf(added ? after : before, text);
          // Where Retake kept where each line is, it says.
          const menu = p.known ? (p.menu ? (p.left ? "left menu" : "menu") : null) : null;
          const l = lines.get(key) ?? { text, added, menu: null, strip: false, journeys: new Set<string>() };
          l.menu ??= menu; l.journeys.add(r.name);
          if (!p.known && leftStrip(c)) l.strip = true;
          lines.set(key, l);
        }
      }
    }
  }
  // Older runs, which did not keep where each line is: the lines most journeys share are the
  // page's frame. One of them seen in a narrow strip of changed picture at the left is the left
  // menu, and so is a shared line right next to a menu line in the page's own order.
  const shared = (l: Line) => l.journeys.size >= Math.max(2, Math.ceil(different.length * 0.3));
  for (const l of lines.values()) if (!l.menu && l.strip && shared(l)) l.menu = "left menu";
  for (let grew = true; grew;) {
    grew = false;
    for (const { c, after } of changes) {
      if (!after || after.items) continue;
      const text = after.text.map(norm);
      for (const raw of c.text?.added ?? []) {
        const l = lines.get("+" + norm(raw));
        if (!l || l.menu || !shared(l)) continue;
        const i = text.indexOf(l.text);
        const near = [text[i - 1], text[i + 1]].map((t) => t !== undefined ? lines.get("+" + t) ?? null : null).find((x) => x?.menu);
        if (i >= 0 && near) { l.menu = near.menu; grew = true; }
      }
    }
  }

  /** What looks different, in phrases: for the project, or for one journey of it. */
  const tell = (only?: string) => {
    const said = [...lines.values()].filter((l) => !only || l.journeys.has(only));
    const phrases: string[] = [];
    for (const region of ["left menu", "menu"] as const) {
      const add = said.filter((l) => l.menu === region && l.added).map((l) => l.text);
      const gone = said.filter((l) => l.menu === region && !l.added).map((l) => l.text);
      const where = `the ${region}`;
      if (add.length && gone.length) phrases.push(`${where} has ${plural(add.length, "new item")} (${list(add)}) and no longer has ${list(gone)}`);
      else if (add.length) phrases.push(`${where} has ${plural(add.length, "new item")} (${list(add)})`);
      else if (gone.length) phrases.push(`${where} no longer has ${list(gone)}`);
    }
    const page = said.filter((l) => !l.menu);
    const pageJourneys = new Set(page.flatMap((l) => [...l.journeys]));
    const add = page.filter((l) => l.added).map((l) => l.text), gone = page.filter((l) => !l.added).map((l) => l.text);
    if (phrases.length && pageJourneys.size && !only) phrases.push(`${plural(pageJourneys.size, "test")} also ${pageJourneys.size === 1 ? "shows" : "show"} other changes`);
    else if (page.length > 3) phrases.push(only ? `${plural(page.length, "line")} changed on the page` : `${plural(pageJourneys.size, "test")} ${pageJourneys.size === 1 ? "shows" : "show"} changes on the page`);
    else if (add.length === 1 && gone.length === 1) { const [was, now] = rewording(gone[0], add[0]); phrases.push(`on the page, “${was}” now reads “${now}”`); }
    else if (add.length && gone.length) phrases.push(`on the page, new: ${list(add)}; gone: ${list(gone)}`);
    else if (add.length) phrases.push(add.length === 1 ? `on the page, “${add[0]}” is new` : `on the page, ${plural(add.length, "new line")}: ${list(add)}`);
    else if (gone.length) phrases.push(gone.length === 1 ? `on the page, “${gone[0]}” is gone` : `on the page, ${plural(gone.length, "line")} are gone: ${list(gone)}`);
    if ((only ? different.some((r) => r.name === only) : different.length) && !phrases.length) phrases.push("something on the page looks different, with the same words");
    return { phrases, pageJourneys };
  };
  const { phrases, pageJourneys } = tell(o.only);
  const what = phrases.join(", and ");

  const passed = ran.length === 1 ? "It passed." : `All ${ran.length} passed.`;
  // The project's sentence counts; each journey's line in the list says what changed.
  const lookDifferent = ran.length === 1 ? "It looks different." : `${different.length} ${different.length === 1 ? "looks" : "look"} different.`;
  let sentence: string;
  if (!ran.length) sentence = "Nothing has run yet.";
  else if (o.only) {
    if (broke.length) sentence = stop(`${broke.length} broke: ${list(broke.map((r) => r.title))}`) + (what ? ` Also, ${stop(what)}` : "");
    else sentence = different.length ? stop(`${passed} ${phrases.length > 1 || pageJourneys.size > 1 ? "Some things look different" : "One thing looks different"}: ${what}`)
      : ran.every((r) => r.last?.firstRun) ? `${passed} It was its first run, so it is now the normal.` : `${passed} Nothing changed.`;
  }
  else if (broke.length) sentence = stop(`${broke.length} broke: ${list(broke.map((r) => r.title))}`) + (different.length ? ` Also, ${lookDifferent.charAt(0).toLowerCase()}${lookDifferent.slice(1)}` : "");
  else if (different.length) sentence = `${passed} ${lookDifferent}`;
  // A first run has nothing to be the same as: it is the normal from now on.
  else if (ran.every((r) => r.last?.firstRun)) sentence = `${passed} ${ran.length === 1 ? "It was its first run, so it is" : "It was the first run, so this is"} now the normal.`;
  else sentence = `${passed} Nothing changed.`;

  // A journey's line in the list says it in a few words: where, and how much.
  const brief = (name: string) => {
    const said = [...lines.values()].filter((l) => l.journeys.has(name));
    const out: string[] = [];
    for (const region of ["left menu", "menu"] as const) {
      const add = said.filter((l) => l.menu === region && l.added).length, gone = said.filter((l) => l.menu === region && !l.added).length;
      if (add) out.push(`${plural(add, "new item")} in the ${region}`);
      if (gone) out.push(`${gone} gone from the ${region}`);
    }
    const page = said.filter((l) => !l.menu);
    const add = page.filter((l) => l.added), gone = page.filter((l) => !l.added);
    const short = (t: string) => t.length <= 40;
    if (add.length === 1 && gone.length === 1) {
      const [was, now] = rewording(gone[0].text, add[0].text);
      out.push(short(was) && short(now) ? `“${was}” now reads “${now}”` : "one line on the page reworded");
    } else if (add.length === 1 && !gone.length && short(add[0].text)) out.push(`“${add[0].text}” is new`);
    else if (gone.length === 1 && !add.length && short(gone[0].text)) out.push(`“${gone[0].text}” is gone`);
    else if (page.length) {
      // How many lines changed, and one of them as an example, so the line says what kind of change it is.
      const ex = [...add, ...gone].map((l) => l.text).find((t) => t.length <= 36);
      out.push(`${plural(page.length, "line")} changed on the page${ex ? `, like “${ex}”` : ""}`);
    }
    return out.length ? out.join(", ") : "how it looks, with the same words";
  };
  const each = Object.fromEntries(different.map((r) => [r.name, brief(r.name)]));
  // Said, never stored: an e-mail address in a changed line is never shown.
  return { sentence: maskEmails(sentence), what: maskEmails(what), broke: broke.map((r) => r.name), different: different.map((r) => r.name), each: Object.fromEntries(Object.entries(each).map(([k, v]) => [k, maskEmails(v)])), closeup: closeupOf(o.only ? changes.filter((x) => x.row.name === o.only) : changes, o) };
}

/** PNG size from its header. */
function pngSize(file: string): { width: number; height: number } | null {
  try { const b = Buffer.alloc(24); const fd = fs.openSync(file, "r"); fs.readSync(fd, b, 0, 24, 0); fs.closeSync(fd); return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }; } catch { return null; }
}

/** About 80px of context around the changed lines, in CSS pixels of the page. */
const MARGIN = 80;

function cropAround(boxes: Box[], vw: number, vh: number): Box {
  const l = Math.min(...boxes.map((b) => b.x)), t = Math.min(...boxes.map((b) => b.y));
  const r = Math.max(...boxes.map((b) => b.x + b.width)), btm = Math.max(...boxes.map((b) => b.y + b.height));
  const mx = MARGIN / vw, my = MARGIN / vh;
  const x = Math.max(0, l - mx), y = Math.max(0, t - my);
  return { x, y, width: Math.min(1, r + mx) - x, height: Math.min(1, btm + my) - y };
}

function closeupOf(changes: { row: StoryRow; c: StepChange; after?: Snapshot; before?: Snapshot }[], o: { root: string; sessionDir: (r: StoryRow) => string | null }): Closeup | null {
  const baseDir = (name: string) => path.join(o.root, "watch", ".journeys", name, "baseline");
  for (const { row, c, after, before } of changes) {
    const dir = o.sessionDir(row);
    if (!dir || !after?.shot || !before?.shot || !c.text) continue;
    const added = c.text.added.map(norm), removed = c.text.removed.map(norm);
    if (!added.length && !removed.length) continue;
    const pa = added.map((t) => placeOf(after, t)), pb = removed.map((t) => placeOf(before, t));
    if ([...pa, ...pb].some((p) => !p.known)) continue;
    // Everything changed is in view: crop the two pictures to it.
    if ([...pa, ...pb].every((p) => p.box)) {
      const aBoxes = pa.map((p) => p.box!), bBoxes = pb.map((p) => p.box!);
      const sizeA = pngSize(path.join(dir, after.shot)), sizeB = pngSize(path.join(baseDir(row.name), before.shot));
      if (!sizeA || !sizeB) continue;
      const crop = cropAround([...aBoxes, ...bBoxes], after.view?.width ?? sizeA.width, after.view?.height ?? sizeA.height);
      return {
        journey: row.name,
        before: { src: `/watch-journey/${row.name}/${before.shot}`, crop, boxes: bBoxes, ...sizeB },
        after: { src: `/watch-files/${path.basename(dir)}/${after.shot}`, crop, boxes: aBoxes, ...sizeA },
      };
    }
    // Lines of a menu below the viewport: its own picture, on both sides.
    const ia = added.map((t) => after.items![after.text.findIndex((x) => norm(x) === t)]);
    const menus = new Set(ia.map((i) => i?.menu).filter((m): m is number => m !== undefined));
    if (menus.size !== 1 || removed.length) continue;
    const menu = [...menus][0];
    const shotA = after.menuShots?.find((m) => m.menu === menu), shotB = matchMenuShot(before, shotA);
    if (!shotA || !shotB || ia.some((i) => !i?.inMenu && !i?.box)) continue;
    const sizeA = pngSize(path.join(dir, shotA.shot)), sizeB = pngSize(path.join(baseDir(row.name), shotB.shot));
    if (!sizeA || !sizeB) continue;
    const boxes = ia.map((i) => i!.inMenu!).filter(Boolean).map((b) => ({ x: b.x / shotA.width, y: b.y / shotA.height, width: b.width / shotA.width, height: b.height / shotA.height }));
    if (boxes.length !== ia.length || boxes.some((b) => b.y + b.height > 1)) continue;
    const crop = cropAround(boxes, shotA.width, shotA.height);
    return {
      journey: row.name,
      before: { src: `/watch-journey/${row.name}/${shotB.shot}`, crop, boxes: [], ...sizeB },
      after: { src: `/watch-files/${path.basename(dir)}/${shotA.shot}`, crop, boxes, ...sizeA },
    };
  }
  return null;
}

const matchMenuShot = (s: Snapshot | undefined, m: MenuShot | undefined) => m && s?.menuShots ? s.menuShots.find((x) => Math.abs(x.width - m.width) < 2) ?? null : null;
