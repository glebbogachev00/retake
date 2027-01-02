/**
 * Journeys, the part that decides whether anything changed.
 *
 * A journey is run every night and put against the run a person last
 * accepted as normal, one step at a time. A step has changed when any of
 * three things is true:
 *
 *   - it passed before and fails now (or the other way round);
 *   - the page's visible text is different;
 *   - the picture differs by more than a small patch.
 *
 * Masked regions count for nothing in either comparison: what is hidden
 * from the video is hidden from the comparison too, so a secret (or a clock
 * the journey masked because it changes on its own) can never make a
 * journey "change".
 *
 * Everything here is pure: pictures come in decoded, and nothing touches a
 * browser, so the decisions are the same in a test as at 3 a.m.
 */
import { plainError as plainBrowserError } from "../plain-error.js";
import zlib from "node:zlib";

// ---------- pictures ----------

/** A decoded picture: 8-bit RGBA, rows top to bottom. */
export type Picture = { width: number; height: number; data: Uint8Array };
/** In the picture's own pixels. */
export type Rect = { x: number; y: number; width: number; height: number };

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The PNGs a browser takes: 8-bit grey, grey+alpha, RGB or RGBA, not
    interlaced. Anything else is refused rather than half-read. */
export function decodePng(buf: Buffer): Picture {
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIGNATURE)) throw new Error("not a PNG");
  let i = 8, width = 0, height = 0, depth = 0, color = 0, interlace = 0;
  const idat: Buffer[] = [];
  while (i + 8 <= buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString("latin1", i + 4, i + 8);
    const data = buf.subarray(i + 8, i + 8 + len);
    if (type === "IHDR") { width = data.readUInt32BE(0); height = data.readUInt32BE(4); depth = data[8]; color = data[9]; interlace = data[12]; }
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    i += 12 + len;
  }
  const channels = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[color];
  if (!width || !height || depth !== 8 || !channels || interlace !== 0) throw new Error(`a PNG this cannot read (depth ${depth}, colour type ${color}${interlace ? ", interlaced" : ""})`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const px = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = y * stride, prev = out - stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? px[out + x - channels] : 0;
      const b = y > 0 ? px[prev + x] : 0;
      const c = y > 0 && x >= channels ? px[prev + x - channels] : 0;
      let v = row[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[out + x] = v & 0xff;
    }
  }
  const data = new Uint8Array(width * height * 4);
  for (let p = 0, q = 0; p < width * height; p++, q += channels) {
    const o = p * 4;
    if (channels >= 3) { data[o] = px[q]; data[o + 1] = px[q + 1]; data[o + 2] = px[q + 2]; data[o + 3] = channels === 4 ? px[q + 3] : 255; }
    else { data[o] = data[o + 1] = data[o + 2] = px[q]; data[o + 3] = channels === 2 ? px[q + 1] : 255; }
  }
  return { width, height, data };
}

let crcTable: Uint32Array | null = null;
function crc32(buf: Buffer): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** RGBA in, a plain PNG out. */
export function encodePng(p: Picture): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(p.width, 0); ihdr.writeUInt32BE(p.height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((p.width * 4 + 1) * p.height);
  for (let y = 0; y < p.height; y++) Buffer.from(p.data.buffer, p.data.byteOffset + y * p.width * 4, p.width * 4).copy(raw, y * (p.width * 4 + 1) + 1);
  return Buffer.concat([SIGNATURE, chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** A channel has to move this far before a pixel counts as different: font
    smoothing and colour rounding move it less. */
export const PIXEL_DELTA = 48;
/** The picture is compared in square blocks of this many pixels a side. */
export const BLOCK = 8;
/** A block has changed when this many of its pixels have. Scattered noise
    never gets there; a glyph, an edge or an icon does. */
export const BLOCK_PIXELS = 8;
/** A step's picture has changed when this many blocks have: about a 20 × 20
    patch, the size of a small icon. */
export const CHANGED_BLOCKS = 6;

export type PictureDiff = {
  changed: boolean;
  changedBlocks: number;
  blocks: number;
  /** Where it changed, as fractions of the picture (0–1), for drawing. */
  box: { x: number; y: number; width: number; height: number } | null;
  sizeChanged?: boolean;
};

/** How far, in pixels, a pixel may have moved and still be the same: text
    that reflows by one pixel (a masked clock a digit narrower, a rounding
    change in the layout) is not a change. */
export const SHIFT_TOLERANCE = 1;

const near = (a: Uint8Array, o: number, b: Uint8Array, q: number) =>
  Math.abs(a[o] - b[q]) <= PIXEL_DELTA && Math.abs(a[o + 1] - b[q + 1]) <= PIXEL_DELTA && Math.abs(a[o + 2] - b[q + 2]) <= PIXEL_DELTA;

/** Is the pixel at (x, y) of `p` found within SHIFT_TOLERANCE of (x, y) in `q`? */
function foundNear(p: Uint8Array, q: Uint8Array, x: number, y: number, W: number, H: number): boolean {
  const o = (y * W + x) * 4;
  for (let dy = -SHIFT_TOLERANCE; dy <= SHIFT_TOLERANCE; dy++) {
    const yy = y + dy;
    if (yy < 0 || yy >= H) continue;
    for (let dx = -SHIFT_TOLERANCE; dx <= SHIFT_TOLERANCE; dx++) {
      const xx = x + dx;
      if (xx < 0 || xx >= W) continue;
      if (near(p, o, q, (yy * W + xx) * 4)) return true;
    }
  }
  return false;
}

/** How much two pictures differ, leaving out the regions in `ignore` (the
    masks, in either picture). A pixel differs only when nothing within a
    pixel of it in the other picture matches it, either way round: a shift by
    one pixel is not a change, an icon gone or a word replaced is. */
export function pictureDiff(a: Picture, b: Picture, ignore: Rect[] = []): PictureDiff {
  const cols = Math.ceil(b.width / BLOCK), rows = Math.ceil(b.height / BLOCK);
  if (a.width !== b.width || a.height !== b.height) {
    return { changed: true, changedBlocks: cols * rows, blocks: cols * rows, box: { x: 0, y: 0, width: 1, height: 1 }, sizeChanged: true };
  }
  const { width: W, height: H } = b;
  const skip = new Uint8Array(W * H);
  for (const r of ignore) {
    const x0 = Math.max(0, Math.floor(r.x)), y0 = Math.max(0, Math.floor(r.y));
    const x1 = Math.min(W, Math.ceil(r.x + r.width)), y1 = Math.min(H, Math.ceil(r.y + r.height));
    for (let y = y0; y < y1; y++) skip.fill(1, y * W + x0, y * W + x1);
  }
  let changed = 0, minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
  for (let by = 0; by < rows; by++) {
    for (let bx = 0; bx < cols; bx++) {
      let n = 0;
      const yEnd = Math.min(H, (by + 1) * BLOCK), xEnd = Math.min(W, (bx + 1) * BLOCK);
      for (let y = by * BLOCK; y < yEnd && n < BLOCK_PIXELS; y++) {
        for (let x = bx * BLOCK; x < xEnd; x++) {
          const p = y * W + x;
          if (skip[p]) continue;
          const o = p * 4;
          if (near(a.data, o, b.data, o)) continue;
          if (!foundNear(b.data, a.data, x, y, W, H) || !foundNear(a.data, b.data, x, y, W, H)) {
            if (++n >= BLOCK_PIXELS) break;
          }
        }
      }
      if (n >= BLOCK_PIXELS) {
        changed++;
        minX = Math.min(minX, bx * BLOCK); minY = Math.min(minY, by * BLOCK);
        maxX = Math.max(maxX, xEnd); maxY = Math.max(maxY, yEnd);
      }
    }
  }
  return {
    changed: changed >= CHANGED_BLOCKS, changedBlocks: changed, blocks: cols * rows,
    box: changed ? { x: minX / W, y: minY / H, width: (maxX - minX) / W, height: (maxY - minY) / H } : null,
  };
}

// ---------- text ----------

/** One line of visible text, as it is compared: whitespace collapsed. */
export const normLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** Lines that are new, and lines that are gone. Order does not count — a
    paragraph that moved is the picture's business — but a line that now
    appears twice where it appeared once does. */
/** An e-mail address anywhere in a line of changed text, said as "an e-mail address" when it is
    shown. A normal kept before a mask existed can still hold one; what is on screen never does. */
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
export const maskEmails = (s: string) => s.replace(EMAIL, "an e-mail address");
/** A change's text, as shown: every e-mail address replaced, before and after. */
export const shownText = (t: { added: string[]; removed: string[] } | null | undefined) =>
  t ? { added: t.added.map(maskEmails), removed: t.removed.map(maskEmails) } : null;
/** A step, as shown: what it does, what it expected and what it saw, every e-mail address replaced
    (the person's name stays). The files keep what happened; only what is on screen changes. */
export function shownStep<S extends { intent: string; expect?: string | null; note?: string | null; result?: string | null }>(s: S): S {
  // A failed step's note is the browser's own error more often than not: said in plain words (src/plain-error.ts).
  const note = s.note == null ? s.note : s.result === "fail" ? plainBrowserError(s.note) : s.note;
  return { ...s, intent: maskEmails(s.intent), ...(s.expect != null ? { expect: maskEmails(s.expect) } : {}), ...(note != null ? { note: maskEmails(note) } : {}) };
}

export function textDiff(before: string[], after: string[]): { added: string[]; removed: string[] } {
  const count = (xs: string[]) => { const m = new Map<string, number>(); for (const x of xs.map(normLine).filter(Boolean)) m.set(x, (m.get(x) ?? 0) + 1); return m; };
  const a = count(before), b = count(after);
  const added: string[] = [], removed: string[] = [];
  for (const [line, n] of b) for (let i = a.get(line) ?? 0; i < n; i++) added.push(line);
  for (const [line, n] of a) for (let i = b.get(line) ?? 0; i < n; i++) removed.push(line);
  return { added, removed };
}

/** Is this text change only numbers moving ("Total: $244" now "Total: $282"), every line the same once its
    digits are set aside? On an app where Retake's own tests add data, such counts move with that data, run
    after run; they are not the app changing. */
export function countsOnly(t: { added: string[]; removed: string[] } | undefined): boolean {
  if (!t || !t.added.length || t.added.length !== t.removed.length) return false;
  // "1 invoice" and "2 invoices" are the same line with a count in it.
  const shape = (l: string) => normLine(l).replace(/\d[\d,.]*/g, "#").replace(/(#\s*[A-Za-z]+?)s\b/g, "$1");
  const left = t.removed.map(shape);
  for (const a of t.added.map(shape)) { const i = left.indexOf(a); if (i < 0 || !/#/.test(a)) return false; left.splice(i, 1); }
  return true;
}

/** A line a list shows when it has nothing in it: "No invoices yet.", "Nothing here", "You have no projects". */
export const EMPTY_STATE = /^(?:no\b|nothing\b|none\b|empty\b|you (?:have|haven[’']t|don[’']t have) (?:no|any)\b|there (?:are|is) no\b|0 [a-z]+\b)/i;

/** Does the difference in a step's text come only from the rows the app's own data journeys make? On the side
    with fewer of them, the list's empty-state line; what is left, counts that moved with them. `made` is how
    many of those rows each side had on the page (hidden from both before they were read). */
export function madeExplains(t: { added: string[]; removed: string[] }, made: { before: number; after: number }): boolean {
  if (made.before === made.after) return false;
  const fewer = made.before < made.after ? "removed" : "added";
  const rest = { added: [...t.added], removed: [...t.removed] };
  rest[fewer] = rest[fewer].filter((l) => !EMPTY_STATE.test(normLine(l)));
  if (!rest.added.length && !rest.removed.length) return true;
  if (countsOnly(rest)) return true;
  // The list's own count ("1 invoice"), shown only once it has rows, on the side with more of them.
  const more = fewer === "removed" ? "added" : "removed";
  if (!rest[fewer].length) return rest[more].every((l) => /^\d[\d,.]*\s+\p{L}+$/u.test(normLine(l)));
  return false;
}

// ---------- steps ----------

/** What a journey's step looked like when it ended: kept for every run, and
    for the run that was accepted as normal. */
export type Snapshot = {
  n: number;
  scenario: string | null;
  intent: string;
  result: "pass" | "fail" | null;
  url: string;
  /** The page's visible text, one line per block, masked parts left out. */
  text: string[];
  /** The picture, relative to the folder the snapshot is kept in. */
  shot: string | null;
  /** Masked regions, in the picture's pixels. */
  masks: Rect[];
  width: number;
  height: number;
  /** Milliseconds into the session, the same clock as its video. */
  t: number;
  tEnd: number | null;
  /** Where each line of `text` is, in the same order: its box as a share of the
      picture (null when it is out of view), and the menu (nav or aside) it sits
      in. Older snapshots have none. */
  items?: SnapshotItem[];
  /** Pictures of menus that run past the viewport, for a changed line in one. */
  menuShots?: MenuShot[];
  /** The viewport, in CSS pixels, when the picture was taken. */
  view?: { width: number; height: number };
  /** A data journey's own result, as the person saw it: the picture with the rows it made left in
      (`shot` hides them, for the comparison), and where the newest of them is, as shares of that
      picture. Only for a journey that says what it makes, and only when one is on the page. */
  madeShot?: string;
  madeBox?: { x: number; y: number; width: number; height: number };
  /** The tables, lists, forms and dialogs the lines sit in (an item's `group`), each with the
      heading just before it. Read by what Watch spots in the interface; older snapshots have none. */
  groups?: SnapshotGroup[];
  /** How many lines come before the first form field on the page, when there is one. */
  fieldAt?: number;
  /** How many rows the app's own data journeys made were on the page (hidden before it was read). Only on
      a journey of an app whose journeys say what they make. */
  made?: number;
};
export type SnapshotItem = {
  box: { x: number; y: number; width: number; height: number } | null; menu?: number; left?: boolean; nav?: boolean; inMenu?: { x: number; y: number; width: number; height: number };
  /** What the line is: h1–h6, p, li, td, th, button, a, label, legend, alert, option, or the block's own tag. */
  tag?: string;
  /** The table, list, form or dialog it sits in (an index into `groups`). */
  group?: number;
  /** A button or link drawn filled: what reads as a main action. */
  filled?: true;
  /** The row the line sits in (its list item, table row or nearest drawn block) and that row's card, as shares of the
      picture, with their corner radius in CSS pixels: what a change mark wraps and stays inside. Older snapshots have none. */
  row?: { x: number; y: number; width: number; height: number; r: number };
  card?: { x: number; y: number; width: number; height: number; r: number };
};
export type SnapshotGroup = { kind: "table" | "list" | "form" | "dialog"; head: string | null };
export type MenuShot = { menu: number; shot: string; width: number; height: number };

export type ChangeKind = "result" | "text" | "picture" | "new" | "missing";
export type StepChange = {
  /** The step in this run (or, for a missing one, in the accepted run). */
  n: number;
  scenario: string | null;
  intent: string;
  kinds: ChangeKind[];
  result?: { before: Snapshot["result"]; after: Snapshot["result"] };
  text?: { added: string[]; removed: string[] };
  picture?: { changedBlocks: number; box: PictureDiff["box"] };
  /** The accepted step's picture and this run's, relative to their folders. */
  before: string | null;
  after: string | null;
  t: number | null;
  tEnd: number | null;
};

/** Where these lines of a step's text are in its picture, in its pixels, a little wider than the words. */
function linesAt(s: Snapshot, lines: string[]): Rect[] {
  const want = new Set(lines.map(normLine));
  const out: Rect[] = [];
  s.text.forEach((t, i) => {
    const box = s.items?.[i]?.box;
    if (!box || !want.has(normLine(t)) || !s.width || !s.height) return;
    const pad = 6;
    out.push({ x: box.x * s.width - pad, y: box.y * s.height - pad, width: box.width * s.width + 2 * pad, height: box.height * s.height + 2 * pad });
  });
  return out;
}

/** Steps are matched by what they say they do, not by number: a step added
    in the middle must not make every later step "change". */
export const keyOf = (s: Pick<Snapshot, "scenario" | "intent">) => `${s.scenario ?? ""}\u0000${normLine(s.intent)}`;

/** A value that changes by itself from run to run: any word with a digit in it (an invoice number "INV-1044",
    an id "a3f9-77c2", a date "2027-01-02" or "2 Jan", a time "14:05", an amount "$1,240.50"), and the names of
    months and days. */
const VALUE = /[\p{L}\p{N}_#$€£-]*\p{N}[\p{L}\p{N}_.,:/#-]*|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/giu;
/** A step's key with its changing values set aside: "Open INV-1044" and "Open INV-1045" are one step. */
export const looseKey = (key: string) => key.replace(VALUE, "#");
export const looseKeyOf = (s: Pick<Snapshot, "scenario" | "intent">) => looseKey(keyOf(s));

/** Pairs each step of this run with the same step of the accepted run: first by its exact words, then, for
    the steps left over, by its words with their changing values set aside (a new invoice number in a step's
    name every run is the same step), in the order they ran. */
export function matchSteps<S extends Pick<Snapshot, "scenario" | "intent">>(before: S[], after: S[]): { pairs: [S | null, S | null][] } {
  const pools = (key: (s: S) => string, from: S[]) => { const m = new Map<string, S[]>(); for (const s of from) m.set(key(s), [...(m.get(key(s)) ?? []), s]); return m; };
  const exact = pools(keyOf, before);
  const used = new Set<S>();
  const found = after.map((s) => { const b = exact.get(keyOf(s))?.shift() ?? null; if (b) used.add(b); return b; });
  const loose = pools(looseKeyOf, before.filter((s) => !used.has(s)));
  const pairs: [S | null, S | null][] = after.map((s, i) => {
    const b = found[i] ?? loose.get(looseKeyOf(s))?.shift() ?? null;
    if (b) used.add(b);
    return [b, s];
  });
  for (const s of before) if (!used.has(s)) pairs.push([s, null]);
  return { pairs };
}

/** The values a step's name changed between two runs, in order: "Open INV-1044" then "Open INV-1045" gives
    [["INV-1044", "INV-1045"]]. Empty when the names are the same or differ in more than their values. */
export function valuesThatMoved(before: string, after: string): [string, string][] {
  const b = normLine(before), a = normLine(after);
  if (b === a || looseKey(b) !== looseKey(a)) return [];
  const vb = b.match(VALUE) ?? [], va = a.match(VALUE) ?? [];
  if (vb.length !== va.length) return [];
  return vb.map((v, i) => [v, va[i]] as [string, string]).filter(([x, y]) => x !== y);
}

/** `xs` with one of each of `ys` taken out. */
const without = (xs: string[], ys: string[]) => { const left = [...ys]; return xs.filter((x) => { const i = left.indexOf(x); if (i < 0) return true; left.splice(i, 1); return false; }); };

/** The lines of a text change that differ only by the values a step's own name changed in ("Invoice INV-1044"
    now "Invoice INV-1045", where the step was "Open INV-1044" and is now "Open INV-1045"): the same line. */
export function movedWithName(t: { added: string[]; removed: string[] }, moved: [string, string][]): { added: string[]; removed: string[] } {
  if (!moved.length) return { added: [], removed: [] };
  const back = (l: string) => moved.reduce((x, [b, a]) => x.split(a).join(b), l);
  const left = [...t.removed];
  const out = { added: [] as string[], removed: [] as string[] };
  for (const l of t.added) {
    const i = left.indexOf(back(l));
    if (i < 0 || back(l) === l) continue;
    out.added.push(l); out.removed.push(left[i]); left.splice(i, 1);
  }
  return out;
}

/**
 * Every step that changed, in the order they ran. `load` decodes a step's
 * picture (side "before" from the accepted run, "after" from this one), or
 * returns null when there is none.
 */
export function compareSnapshots(before: Snapshot[], after: Snapshot[], load: (s: Snapshot, side: "before" | "after") => Picture | null): StepChange[] {
  const out: StepChange[] = [];
  for (const [b, a] of matchSteps(before, after).pairs) {
    const s = (a ?? b)!;
    const change: StepChange = { n: s.n, scenario: s.scenario, intent: s.intent, kinds: [], before: b?.shot ?? null, after: a?.shot ?? null, t: a?.t ?? null, tEnd: a?.tEnd ?? null };
    if (!b) change.kinds.push("new");
    else if (!a) change.kinds.push("missing");
    else {
      if (b.result !== a.result) { change.kinds.push("result"); change.result = { before: b.result, after: a.result }; }
      const full = textDiff(b.text, a.text);
      // A step whose name holds a value that changes by itself (a new invoice number every run) shows that
      // value on its page too: those lines are the same line, in its words and its picture.
      const moved = movedWithName(full, valuesThatMoved(b.intent, a.intent));
      const td = moved.added.length ? { added: without(full.added, moved.added), removed: without(full.removed, moved.removed) } : full;
      // The list only grew (or shrank) by the rows the app's own tests make: the same page, as far as this
      // step goes. Its picture moved with those rows, so it is not compared either.
      const dataApp = b.made !== undefined && a.made !== undefined;
      const changedText = !!(td.added.length || td.removed.length);
      const grew = changedText && dataApp && madeExplains(td, { before: b.made!, after: a.made! });
      // On an app whose own tests add data, a number that climbs with it (an invoice number, a count) is not a
      // change, in its words or its picture: the lines that moved only in their digits are left out of both.
      const counts = changedText && dataApp && !grew && countsOnly(td);
      if (!grew && !counts && changedText) { change.kinds.push("text"); change.text = { added: td.added.slice(0, 20), removed: td.removed.slice(0, 20) }; }
      const pb = grew ? null : load(b, "before"), pa = grew ? null : load(a, "after");
      if (grew) { /* nothing else to compare */ }
      else if (pb && pa) {
        const pd = pictureDiff(pb, pa, [...b.masks, ...a.masks, ...(counts ? [...linesAt(b, td.removed), ...linesAt(a, td.added)] : []), ...linesAt(b, moved.removed), ...linesAt(a, moved.added)]);
        if (pd.changed) { change.kinds.push("picture"); change.picture = { changedBlocks: pd.changedBlocks, box: pd.box }; }
      } else if (!!pb !== !!pa) { change.kinds.push("picture"); change.picture = { changedBlocks: 0, box: null }; }
    }
    if (change.kinds.length) out.push(change);
  }
  return out;
}

// ---------- the verdict ----------

export type JourneyStatus = "unchanged" | "changed" | "failed";

/** Failed beats changed: a journey that could not finish, or a step that
    did not pass, is the thing to look at first. */
export function verdict(o: { error: string | null; steps: Pick<Snapshot, "result">[]; changes: StepChange[] }): JourneyStatus {
  if (o.error || !o.steps.length || o.steps.some((s) => s.result !== "pass")) return "failed";
  return o.changes.length ? "changed" : "unchanged";
}

/** What changed at one step, in a few words a person reads. */
export function describeChange(c: StepChange): string {
  const parts: string[] = [];
  if (c.kinds.includes("new")) parts.push("a new step");
  if (c.kinds.includes("missing")) parts.push("this step did not run");
  if (c.result) parts.push(c.result.after === "fail" ? "it failed, and passed before" : c.result.after === "pass" ? "it passes now, and failed before" : "it did not finish");
  if (c.kinds.includes("text")) parts.push("the text changed");
  if (c.kinds.includes("picture")) parts.push("the picture changed");
  const s = parts.join(", ");
  return s ? s[0].toUpperCase() + s.slice(1) : "";
}
