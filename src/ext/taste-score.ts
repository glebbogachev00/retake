/**
 * The taste score: does shaping with the person's taste make screens they would rather keep?
 *
 * The bench (taste-bench.ts) is eight everyday screens. The plain screen for each is made once by the model from its
 * brief, with no taste, and kept: `outputs/taste-score/plain/<id>.html`, never made again. Each round shapes all
 * eight with taste.md as it is now, and pictures both at 1440 wide. The person sees one pair at a time, unlabelled,
 * sides random, and answers one question: which would you keep? A round ends in one sentence: "Shaped with your
 * taste: kept 6 of 8. Last round: 4 of 8."
 *
 * When the plain one wins they may say why, in a line. That line goes into taste.md in their words (taste.ts), so the
 * next round is shaped with it: a loss teaches the next round.
 *
 * Saved per round in `outputs/taste-score/<n>/`: round.json (the taste.md hash it was shaped with, each pair's sides,
 * what the shaper changed and from which line) and picks.json (each pick, which side it was on, the why lines).
 */
import fs from "node:fs";
import path from "node:path";
import { launchChromium } from "../browser-home.js";
import { appendTaste, scoreWhyEntry, tasteHash } from "../prototype/taste.js";
import { BENCH, type Brief } from "./taste-bench.js";
import { pool } from "./judge.js";
import { readTaste, shapeHtml, shoot, type Ask, type Change } from "./taste-shape.js";

export type Side = "plain" | "shaped";
export type Pair = { id: string; name: string; brief: string; left: Side; changes: Change[] };
export type Round = { round: number; made: string; taste: string; pairs: Pair[]; missed: { id: string; name: string; why: string }[] };
// `open`: the round is still being picked, so any pick can change and nothing has gone into taste.md yet. A round
// finishes when the person asks to see how it went; a picks file from before rounds could stay open has no `open`.
export type Picks = { picks: Record<string, { kept: Side; side: "left" | "right"; at: string }>; why: Record<string, string>; open?: boolean };

export const scoreDir = (out: string) => path.join(out, "taste-score");
export const plainFile = (out: string, id: string) => path.join(scoreDir(out), "plain", `${id}.html`);
export const roundDir = (out: string, n: number) => path.join(scoreDir(out), String(n));

const readJson = <T>(f: string): T | null => { try { return JSON.parse(fs.readFileSync(f, "utf8")) as T; } catch { return null; } };
function writeJson(f: string, v: unknown): void {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2) + "\n");
  fs.renameSync(tmp, f);
}

/** Every round made so far, oldest first. */
export function listRounds(out: string): number[] {
  let names: string[] = [];
  try { names = fs.readdirSync(scoreDir(out)); } catch { return []; }
  return names.filter((d) => /^\d+$/.test(d) && fs.existsSync(path.join(roundDir(out, Number(d)), "round.json"))).map(Number).sort((a, b) => a - b);
}
export const readRound = (out: string, n: number) => readJson<Round>(path.join(roundDir(out, n), "round.json"));
export const readPicks = (out: string, n: number): Picks => readJson<Picks>(path.join(roundDir(out, n), "picks.json")) ?? { picks: {}, why: {}, open: true };

/** How a round went: how many shaped screens were kept, of how many pairs, and whether every pair is picked. */
export function tally(r: Round, p: Picks): { kept: number; of: number; all: boolean; done: boolean } {
  const picked = r.pairs.filter((x) => p.picks[x.id]);
  const all = r.pairs.length > 0 && picked.length === r.pairs.length;
  return { kept: picked.filter((x) => p.picks[x.id].kept === "shaped").length, of: r.pairs.length, all, done: all && !p.open };
}

/** The round's one sentence once it is finished, with the last finished round before it: null until then. */
export function scoreSentence(out: string, n: number): string | null {
  const r = readRound(out, n);
  if (!r) return null;
  const t = tally(r, readPicks(out, n));
  if (!t.done) return null;
  const last = listRounds(out).filter((x) => x < n).reverse().map((x) => { const lr = readRound(out, x); return lr ? tally(lr, readPicks(out, x)) : null; }).find((x) => x?.done);
  return `Shaped with your taste: kept ${t.kept} of ${t.of}.${last ? ` Last round: ${last.kept} of ${last.of}.` : ""}`;
}

/** What the person's picks said, screen by screen, over the last few finished rounds: where they kept the original,
    what the shaped version had done there (so it is not done again), and where they kept the shaped one, what worked.
    Every pick counts, with or without a line of why. Null before any round is finished. */
export function picksText(out: string, rounds = 3): string | null {
  const done = listRounds(out).map((n) => ({ n, r: readRound(out, n), p: readPicks(out, n) }))
    .filter((x): x is { n: number; r: Round; p: Picks } => !!x.r && tally(x.r, x.p).done).slice(-rounds);
  if (!done.length) return null;
  const screens = new Map<string, { name: string; kept: Record<Side, number[]>; last: Partial<Record<Side, { n: number; changes: string[] }>>; why: string[] }>();
  for (const { n, r, p } of done) for (const x of r.pairs) {
    const k = p.picks[x.id]?.kept;
    if (!k) continue;
    const s = screens.get(x.id) ?? { name: x.name, kept: { plain: [], shaped: [] }, last: {}, why: [] };
    s.kept[k].push(n);
    s.last[k] = { n, changes: x.changes.map((c) => c.what).filter(Boolean).slice(0, 6) };
    const w = (p.why[x.id] ?? "").trim();
    if (w) s.why.push(`round ${n}: “${w}”`);
    screens.set(x.id, s);
  }
  const rs = (ns: number[]) => ns.length === 1 ? `round ${ns[0]}` : `rounds ${ns.slice(0, -1).join(", ")} and ${ns.at(-1)}`;
  const out_: string[] = [];
  for (const s of screens.values()) {
    out_.push(`${s.name}:`);
    if (s.kept.plain.length) {
      out_.push(`- They kept the original in ${rs(s.kept.plain)}${s.why.length ? `, saying ${s.why.join("; ")}` : ""}. What your version did there that lost (round ${s.last.plain!.n}):`);
      for (const c of s.last.plain!.changes) out_.push(`  - ${c}`);
    }
    if (s.kept.shaped.length) {
      out_.push(`- They kept your version in ${rs(s.kept.shaped)}. What it did that worked (round ${s.last.shaped!.n}):`);
      for (const c of s.last.shaped!.changes) out_.push(`  - ${c}`);
    }
  }
  return out_.join("\n");
}

/** Which side the shaped screen is on, pair by pair: a fair coin each time, recorded in round.json as it fell. */
export function sides(n: number, rng: () => number = Math.random): Side[] {
  return Array.from({ length: n }, () => (rng() < 0.5 ? "shaped" : "plain"));
}

export function plainPrompt(b: Brief, problem?: string): string {
  return [
    `Make this screen: ${b.brief}`,
    ...(problem ? ["", `Your last answer had a problem: ${problem} Make it again, fixing that.`] : []),
    "",
    "One self-contained HTML file for a desktop browser at 1440 wide: inline CSS and JS only, no request to anything outside the file (no web fonts, images, icons or scripts from the web; inline SVG is fine). Invented, realistic sample content; no real company or product names. Controls work where a script can make them work.",
    "",
    "Reply with only the HTML, in one ```html block.",
  ].join("\n");
}

/** The HTML in a model's answer: its ```html block, or the answer itself when it is a whole page. */
export function htmlOf(answer: string): string | null {
  const h = answer.indexOf("```html");
  const body = h >= 0 ? answer.slice(h + 7, answer.lastIndexOf("```") > h + 7 ? answer.lastIndexOf("```") : undefined) : answer;
  const html = body.trim();
  return /^<!doctype html|^<html/i.test(html) ? html : null;
}

/** The bench's plain screens: each made once and kept. Only a missing one is made; the others are never touched.
    A new one is rendered before it is kept: one that is blank or whose script throws is made again, once. */
export async function ensurePlain(o: { out: string; ask: Ask; bench?: Brief[]; log?: (l: string) => void }): Promise<string[]> {
  const missing = (o.bench ?? BENCH).filter((b) => !fs.existsSync(plainFile(o.out, b.id)));
  const made: string[] = [];
  if (!missing.length) return made;
  const browser = await launchChromium({ headless: true });
  try {
    await pool(missing, 4, async (b) => {
      o.log?.(`  making the plain screen for “${b.name}” (once: it stays the same every round)…`);
      let problem: string | undefined;
      for (let i = 0; i < 2; i++) {
        const html = htmlOf(await o.ask(plainPrompt(b, problem), []));
        if (!html || html.length < 400) { problem = "it was not one whole HTML page in one ```html block."; continue; }
        const f = plainFile(o.out, b.id), tmp = `${f}.new.html`;
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(tmp, html);
        const s = await shoot(browser, tmp, `${tmp}.png`, { offline: true }).finally(() => fs.rmSync(`${tmp}.png`, { force: true }));
        problem = s.errors.length ? `its script throws (${s.errors[0]}), so part of the screen does not work.` : s.text < 40 ? "the screen came out blank." : undefined;
        if (problem) { fs.rmSync(tmp, { force: true }); continue; }
        fs.renameSync(tmp, f);
        made.push(b.id);
        return;
      }
      throw new Error(`the plain screen for “${b.name}” could not be made: ${problem}`);
    });
  } finally { await browser.close(); }
  return made;
}

/**
 * A new round: every plain screen shaped with taste.md as it is now, both pictured at 1440 wide, sides random. A
 * screen that could not be shaped is left out of the round and named in `missed`, never shown as if it were.
 */
export async function prepareRound(o: { root: string; out: string; ask: Ask; rng?: () => number; bench?: Brief[]; log?: (l: string) => void; onProgress?: (done: number, total: number) => void }): Promise<Round> {
  const bench = o.bench ?? BENCH;
  await ensurePlain({ out: o.out, ask: o.ask, bench, log: o.log });
  const n = (listRounds(o.out).at(-1) ?? 0) + 1;
  const dir = roundDir(o.out, n);
  const taste = { ...readTaste(o.root), picks: picksText(o.out) };
  const hash = tasteHash(o.root);
  const coin = sides(bench.length, o.rng);
  const browser = await launchChromium({ headless: true });
  let done = 0;
  o.onProgress?.(0, bench.length);
  try {
    const results = await pool(bench, 4, async (b, i) => {
      try {
        const plain = plainFile(o.out, b.id);
        // The model reads a picture at 1×; the person judges both at 2×, so small text stays sharp at half size.
        const look = path.join(dir, `${b.id}.look.png`);
        const before = await shoot(browser, plain, look, { offline: true });
        await shoot(browser, plain, path.join(dir, `${b.id}.plain.png`), { offline: true, scale: 2 });
        const r = await shapeHtml({ html: fs.readFileSync(plain, "utf8"), picture: look, before, afterFile: path.join(dir, `${b.id}.shaped.html`), afterPng: path.join(dir, `${b.id}.shaped.png`), afterScale: 2, taste, ask: o.ask, browser });
        o.log?.(`  ✓ ${b.name}: ${r.changes.length} change${r.changes.length === 1 ? "" : "s"}`);
        return { pair: { id: b.id, name: b.name, brief: b.brief, left: coin[i], changes: r.changes } as Pair };
      } catch (e) {
        o.log?.(`  ✗ ${b.name}: ${(e as Error).message}`);
        return { missed: { id: b.id, name: b.name, why: (e as Error).message } };
      } finally { o.onProgress?.(++done, bench.length); }
    });
    const round: Round = { round: n, made: new Date().toISOString(), taste: hash, pairs: results.flatMap((r) => r.pair ? [r.pair] : []), missed: results.flatMap((r) => r.missed ? [r.missed] : []) };
    writeJson(path.join(dir, "round.json"), round);
    return round;
  } finally { await browser.close(); }
}

/** The picture on one side of a pair: the file round.json says is there. */
export function picture(out: string, r: Round, id: string, side: "left" | "right"): string | null {
  const p = r.pairs.find((x) => x.id === id);
  if (!p) return null;
  const which: Side = side === "left" ? p.left : p.left === "plain" ? "shaped" : "plain";
  return path.join(roundDir(out, r.round), `${id}.${which}.png`);
}

/** The person kept one side. A pick is final: pressing again keeps the first. `ask`: the plain one won, so "Why?". */
export function pick(o: { out: string; round: number; id: string; side: "left" | "right"; at?: Date }): { kept: Side; ask: boolean } {
  const r = readRound(o.out, o.round);
  const pair = r?.pairs.find((x) => x.id === o.id);
  if (!r || !pair) throw new Error("no such pair in this round");
  const p = readPicks(o.out, o.round);
  // While the round is open a pick can change; once it is finished, the first stands.
  if (!p.picks[o.id] || p.open) {
    const kept: Side = o.side === "left" ? pair.left : pair.left === "plain" ? "shaped" : "plain";
    if (p.picks[o.id]?.kept !== kept) delete p.why[o.id];
    p.picks[o.id] = { kept, side: o.side, at: (o.at ?? new Date()).toISOString() };
    writeJson(path.join(roundDir(o.out, o.round), "picks.json"), p);
  }
  const kept = p.picks[o.id].kept;
  return { kept, ask: kept === "plain" && !(o.id in p.why) };
}

/** The person has picked every pair and asks to see how it went: the round closes, its picks stand, and each line
    of why the plain one won goes into taste.md. Returns the taste file when a line went into it. */
export function finish(o: { root: string; out: string; round: number; at?: Date }): string | null {
  const r = readRound(o.out, o.round);
  const p = readPicks(o.out, o.round);
  if (!r || !tally(r, p).all) throw new Error("the round is not fully picked yet");
  if (!p.open) return null;
  delete p.open;
  writeJson(path.join(roundDir(o.out, o.round), "picks.json"), p);
  let file: string | null = null;
  for (const x of r.pairs) {
    const words = (p.why[x.id] ?? "").trim();
    if (p.picks[x.id].kept !== "plain" || !words) continue;
    const entry = scoreWhyEntry({ at: o.at ?? new Date(), screen: x.name, round: r.round, words });
    if (entry) file = appendTaste(o.root, entry) ?? file;
  }
  return file;
}

/** Why the plain one won, in their words: kept with the round, and appended to taste.md so the next round is shaped
    with it. Only for a pair the plain one won, once. Returns the taste file when a line went into it. */
export function why(o: { root: string; out: string; round: number; id: string; words: string; at?: Date }): string | null {
  const r = readRound(o.out, o.round);
  const pair = r?.pairs.find((x) => x.id === o.id);
  const p = readPicks(o.out, o.round);
  if (!r || !pair || p.picks[o.id]?.kept !== "plain" || (!p.open && o.id in p.why)) return null;
  const words = o.words.trim();
  p.why[o.id] = words;
  writeJson(path.join(roundDir(o.out, o.round), "picks.json"), p);
  // An open round keeps the line with its pick; it goes into taste.md when the round is finished.
  if (p.open) return null;
  const entry = scoreWhyEntry({ at: o.at ?? new Date(), screen: pair.name, round: r.round, words });
  return entry ? appendTaste(o.root, entry) : null;
}
