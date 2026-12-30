/**
 * The taste agent and its score.
 *
 * The score is only worth anything if it is honest: the same plain screens every round, the sides recorded as they
 * fell, the count right, the last round the last one finished, and the person's why line in taste.md in their words.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { brokenWhy, checkQuotes, parseShaped, shapePrompt, type Shot, type Taste } from "../src/ext/taste-shape.js";
import { ensurePlain, finish, listRounds, pick, picksText, picture, plainFile, prepareRound, readPicks, readRound, roundDir, scoreSentence, sides, tally, why, type Picks, type Round } from "../src/ext/taste-score.js";
import { scoreServer } from "../src/ext/taste-page.js";
import { tasteFile } from "../src/prototype/taste.js";
import { earlierRounds, readTaste } from "../src/ui/prototype-tab.js";
import type { Brief } from "../src/ext/taste-bench.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "retake-taste-"));
const BENCH: Brief[] = [
  { id: "sign-in", name: "Sign-in", brief: "A sign-in screen." },
  { id: "pricing", name: "Pricing", brief: "A pricing page." },
  { id: "inbox", name: "Support inbox", brief: "An inbox." },
];
const page = (title: string) => `<!DOCTYPE html><html><body><h1>${title}</h1>${"<p>Some words a person reads on this screen, enough of them to count.</p>".repeat(6)}<button>Go on</button></body></html>`;

/** A model that makes a plain screen from a brief and shapes one, counting what it was asked. */
function fakeModel() {
  const calls = { plain: 0, shape: 0 };
  const ask = async (prompt: string, images: string[]) => {
    if (!images.length) { calls.plain++; return "```html\n" + page(`Plain ${calls.plain}`) + "\n```"; }
    calls.shape++;
    return '```json\n{"changes":[{"what":"One main action","quote":"one obvious next move"}]}\n```\n```html\n' + page("Shaped") + "\n```";
  };
  return { ask, calls };
}

function round(out: string, n: number, pairs: [string, "plain" | "shaped"][], picks: Record<string, "plain" | "shaped"> = {}): void {
  const r: Round = { round: n, made: new Date().toISOString(), taste: "abc", pairs: pairs.map(([id, left]) => ({ id, name: id, brief: id, left, changes: [] })), missed: [] };
  const p: Picks = { picks: Object.fromEntries(Object.entries(picks).map(([id, kept]) => [id, { kept, side: "left" as const, at: "" }])), why: {} };
  fs.mkdirSync(roundDir(out, n), { recursive: true });
  fs.writeFileSync(path.join(roundDir(out, n), "round.json"), JSON.stringify(r));
  fs.writeFileSync(path.join(roundDir(out, n), "picks.json"), JSON.stringify(p));
}

test("the score counts the shaped screens kept, and names the last finished round", () => {
  const out = tmp();
  round(out, 1, [["a", "plain"], ["b", "shaped"], ["c", "plain"], ["d", "shaped"]], { a: "shaped", b: "plain", c: "plain", d: "plain" });
  assert.deepEqual(tally(readRound(out, 1)!, readPicks(out, 1)), { kept: 1, of: 4, all: true, done: true });
  assert.equal(scoreSentence(out, 1), "Shaped with your taste: kept 1 of 4.", "the first round has no last");

  round(out, 2, [["a", "plain"], ["b", "shaped"], ["c", "plain"], ["d", "shaped"]], { a: "shaped", b: "shaped", c: "shaped" });
  assert.equal(scoreSentence(out, 2), null, "a round with a pair left has no sentence yet");
  assert.equal(tally(readRound(out, 2)!, readPicks(out, 2)).done, false);

  round(out, 3, [["a", "plain"], ["b", "shaped"], ["c", "plain"], ["d", "shaped"]], { a: "shaped", b: "shaped", c: "shaped", d: "plain" });
  assert.equal(scoreSentence(out, 3), "Shaped with your taste: kept 3 of 4. Last round: 1 of 4.", "an unfinished round is never the last round");
  assert.deepEqual(listRounds(out), [1, 2, 3]);
});

test("sides fall by a fair coin and are recorded as they fell; a pick means the side it was on", async () => {
  assert.deepEqual(sides(4, (() => { const v = [0.1, 0.9, 0.49, 0.5]; let i = 0; return () => v[i++]; })()), ["shaped", "plain", "shaped", "plain"]);
  const root = tmp(), out = path.join(root, "outputs");
  fs.writeFileSync(tasteFile(root), "# Taste\n\n## 1 Dec 2026 · a screen\n\n- “one obvious next move”\n");
  const m = fakeModel();
  const coins = [0.2, 0.8, 0.3];
  let i = 0;
  const r = await prepareRound({ root, out, ask: m.ask, bench: BENCH, rng: () => coins[i++] });
  const saved = readRound(out, r.round)!;
  assert.deepEqual(saved.pairs.map((p) => p.left), ["shaped", "plain", "shaped"]);
  assert.equal(saved.taste.length, 12, "the taste.md hash it was shaped with is kept");
  assert.equal(saved.pairs[0].changes[0].from, "taste", "the quote was found in taste.md");
  // The picture served on each side is the screen round.json says is there.
  assert.equal(picture(out, saved, "sign-in", "left"), path.join(roundDir(out, 1), "sign-in.shaped.png"));
  assert.equal(picture(out, saved, "sign-in", "right"), path.join(roundDir(out, 1), "sign-in.plain.png"));
  assert.ok(fs.existsSync(picture(out, saved, "pricing", "left")!) && fs.existsSync(picture(out, saved, "pricing", "right")!));
  assert.deepEqual(pick({ out, round: 1, id: "sign-in", side: "left" }), { kept: "shaped", ask: false });
  assert.deepEqual(pick({ out, round: 1, id: "pricing", side: "left" }), { kept: "plain", ask: true }, "pricing's left was the plain one");
  // While the round is open a pick can change, and a why for a pick that changed is dropped with it.
  why({ root, out, round: 1, id: "pricing", words: "Calmer at the top" });
  assert.equal(readPicks(out, 1).why.pricing, "Calmer at the top");
  assert.ok(!fs.readFileSync(tasteFile(root), "utf8").includes("Calmer at the top"), "an open round writes nothing into taste.md");
  assert.deepEqual(pick({ out, round: 1, id: "pricing", side: "right" }), { kept: "shaped", ask: false }, "an open round lets a pick change");
  assert.equal(readPicks(out, 1).why.pricing, undefined);
  assert.deepEqual(pick({ out, round: 1, id: "pricing", side: "left" }), { kept: "plain", ask: true }, "back to plain asks why again");
  why({ root, out, round: 1, id: "pricing", words: "Calmer at the top" });
  assert.throws(() => finish({ root, out, round: 1 }), /not fully picked/);
  for (const p of saved.pairs) if (!readPicks(out, 1).picks[p.id]) pick({ out, round: 1, id: p.id, side: "right" });
  assert.equal(tally(saved, readPicks(out, 1)).done, false, "every pair picked is not finished until they ask to see how it went");
  finish({ root, out, round: 1 });
  assert.equal(tally(saved, readPicks(out, 1)).done, true);
  assert.ok(fs.readFileSync(tasteFile(root), "utf8").includes("Calmer at the top"), "finishing puts the why lines into taste.md");
  assert.deepEqual(pick({ out, round: 1, id: "pricing", side: "right" }).kept, "plain", "once finished, a pick is final");
  assert.equal(readPicks(out, 1).picks.pricing.side, "left");
});

test("the plain screens are made once and kept the same every round", async () => {
  const root = tmp(), out = path.join(root, "outputs");
  fs.writeFileSync(tasteFile(root), "# Taste\n\n- “one obvious next move”\n");
  const m = fakeModel();
  await prepareRound({ root, out, ask: m.ask, bench: BENCH });
  const first = BENCH.map((b) => fs.readFileSync(plainFile(out, b.id), "utf8"));
  assert.equal(m.calls.plain, 3);
  await prepareRound({ root, out, ask: m.ask, bench: BENCH });
  assert.equal(m.calls.plain, 3, "no plain screen is made again");
  assert.equal(m.calls.shape, 6, "but every round shapes all of them again");
  assert.deepEqual(BENCH.map((b) => fs.readFileSync(plainFile(out, b.id), "utf8")), first);
  assert.deepEqual(listRounds(out), [1, 2]);
  assert.deepEqual(await ensurePlain({ out, ask: m.ask, bench: BENCH }), []);
});

test("why the plain one won goes into taste.md in their words, whole, once; never for a shaped win", () => {
  const root = tmp(), out = path.join(root, "outputs");
  round(out, 1, [["sign-in", "plain"], ["pricing", "plain"]], {});
  pick({ out, round: 1, id: "sign-in", side: "left" });   // the plain one
  pick({ out, round: 1, id: "pricing", side: "right" });  // the shaped one
  const words = "the shaped one hides the\nbutton, I can't find it";
  assert.ok(why({ root, out, round: 1, id: "sign-in", words, at: new Date(2026, 11, 29, 14, 5) }));
  assert.equal(why({ root, out, round: 1, id: "sign-in", words: "again" }), null, "once per pair");
  assert.equal(why({ root, out, round: 1, id: "pricing", words: "nice" }), null, "the shaped one won: nothing to teach");
  const text = fs.readFileSync(tasteFile(root), "utf8");
  assert.match(text, /^# Taste/);
  assert.match(text, /## 29 Dec 2026, 14:05 · sign-in · taste score, round 1\n\n- Chose the screen made without this file over the one shaped with it: “the shaped one hides the button, I can't find it”\n$/);
  assert.equal(readPicks(out, 1).why["sign-in"], words.trim());
  // The Prototype tab reads it as a note, never as a round of versions it would list.
  assert.equal(readTaste(root).length, 1);
  assert.deepEqual(earlierRounds(root, out, readTaste(root), []), []);
  // An empty why is recorded as said-nothing and writes nothing.
  round(out, 2, [["inbox", "plain"]], {});
  pick({ out, round: 2, id: "inbox", side: "left" });
  assert.equal(why({ root, out, round: 2, id: "inbox", words: "  " }), null);
  assert.equal(fs.readFileSync(tasteFile(root), "utf8"), text);
  assert.equal(pick({ out, round: 2, id: "inbox", side: "left" }).ask, false, "and is not asked again");
});

test("a change is credited to a line only when that line says it, word for word", () => {
  const t: Taste = { taste: "- Kept: B — “the menu on the right, is really good. At the bottom is great.”", tasteFile: "", rules: "- At every moment there is exactly one obvious next move.", rulesFile: "" };
  const c = checkQuotes([
    { what: "a", quote: "“The menu on the right, is really good.”" },
    { what: "b", quote: "exactly one obvious\nnext move" },
    { what: "c", quote: "the menu on the right … At the bottom is great" },
    { what: "d", quote: "make everything bigger" },
    { what: "e", quote: "" },
  ], t);
  assert.deepEqual(c.map((x) => x.from), ["taste", "rules", "taste", null, null]);
  assert.equal(c[3].quote, null);
});

test("the shaper's answer is read as its two parts, or refused", () => {
  const ok = parseShaped('Here.\n```json\n{"changes":[{"what":"x","quote":"y"}]}\n```\n```html\n<!DOCTYPE html><html><body>```code```</body></html>\n```');
  assert.equal(ok?.changes.length, 1);
  assert.match(ok!.html, /^<!DOCTYPE html>.*<\/html>$/s);
  assert.equal(parseShaped("```html\n<!DOCTYPE html><p>no list</p>\n```"), null);
  assert.equal(parseShaped('```json\n{"changes":[]}\n```\n```html\nnot a page\n```'), null);
});

test("the pick page keeps which was which on the server until the round is finished", async () => {
  const root = tmp(), out = path.join(root, "outputs");
  round(out, 1, [["sign-in", "shaped"], ["pricing", "plain"]], {});
  fs.writeFileSync(path.join(roundDir(out, 1), "sign-in.shaped.png"), "S");
  fs.writeFileSync(path.join(roundDir(out, 1), "sign-in.plain.png"), "P");
  const { server } = scoreServer({ root, out, port: 0, ask: null });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => ok()));
  const port = (server.address() as AddressInfo).port;
  try {
    // The port is only known now; a second server on it carries the right one for the guard.
    server.close();
    const { server: s2 } = scoreServer({ root, out, port, ask: null });
    await new Promise<void>((ok) => s2.listen(port, "127.0.0.1", () => ok()));
    const base = `http://127.0.0.1:${port}`;
    const html = await (await fetch(base + "/")).text();
    const token = /const TOKEN = "([^"]+)"/.exec(html)![1];
    const H = { "x-retake-token": token, "content-type": "application/json" };
    assert.equal((await fetch(base + "/api/state")).status, 401, "nothing but the page answers without its token");
    const st = await (await fetch(base + "/api/state", { headers: H })).json() as Record<string, unknown>;
    assert.deepEqual(st.next, { id: "sign-in", name: "sign-in", n: 1 });
    assert.ok(!JSON.stringify(st).includes("shaped"), "the state never says which side is which");
    assert.equal(await (await fetch(base + "/pic/1/sign-in/left?t=" + encodeURIComponent(token))).text(), "S");
    assert.equal((await fetch(base + "/api/reveal?round=1", { headers: H })).status, 409);
    assert.equal((await fetch(base + "/api/pick", { method: "POST", headers: { ...H, "content-type": "text/plain" }, body: "{}" })).status, 415);
    assert.deepEqual(await (await fetch(base + "/api/pick", { method: "POST", headers: H, body: JSON.stringify({ round: 1, id: "sign-in", side: "left" }) })).json(), { kept: "shaped", ask: false });
    await fetch(base + "/api/pick", { method: "POST", headers: H, body: JSON.stringify({ round: 1, id: "pricing", side: "right" }) });
    const done = await (await fetch(base + "/api/state", { headers: H })).json() as Record<string, unknown>;
    assert.equal(done.sentence, "Shaped with your taste: kept 2 of 2.");
    const rv = await (await fetch(base + "/api/reveal?round=1", { headers: H })).json() as { pairs: { left: string; kept: string }[] };
    assert.deepEqual(rv.pairs.map((p) => [p.left, p.kept]), [["shaped", "shaped"], ["plain", "shaped"]]);
    s2.close();
  } finally { server.close(); }
});

test("a shaped screen that cuts off text, or pushes a one-line text onto two, is sent back", () => {
  const shot = (o: Partial<Shot>): Shot => ({ text: 500, controls: 4, height: 900, errors: [], clipped: [], lines: {}, ...o });
  const before = shot({ clipped: ["Today"], lines: { "Oat · Medium · Qty 1": 1, "A long line that wrapped already": 2 } });
  assert.equal(brokenWhy(before, shot({ clipped: ["Today"], lines: { "Oat · Medium · Qty 1": 1, "A long line that wrapped already": 3 } })), null, "what was already so is not the shaping's doing");
  assert.match(brokenWhy(before, shot({ clipped: ["Today", "Invoice keeps failing with the card on file"] }))!, /cut off or clipped: “Invoice keeps failing with the card on file”/);
  assert.match(brokenWhy(before, shot({ lines: { "Oat · Medium · Qty 1": 2 } }))!, /wrap onto a second line.*“Oat · Medium · Qty 1”/);
  assert.match(brokenWhy(before, shot({ lines: { "Dana Whitfield · Fieldnote Collective": 2 } }))!, /“Dana Whitfield · Fieldnote Collective”/, "a new short label it cannot fit");
  assert.equal(brokenWhy(before, shot({ lines: { "A new sentence that is long enough to wrap where it sits, as text does": 2 } })), null, "a new long text may wrap");
  assert.match(brokenWhy(before, shot({ errors: ["x is null"] }))!, /script throws/);
  assert.match(brokenWhy(before, shot({ text: 10 }))!, /blank/);
});

test("the outlines mark only the text one side has, on that side, a few at most", async () => {
  const { differences, gather } = await import("../src/ext/taste-diff.js");
  const { launchChromium } = await import("../src/browser-home.js");
  const dir = tmp();
  const page = (extra: string) => `<!DOCTYPE html><html><body style="margin:0;font:16px sans-serif"><h1 style="margin:20px">Profile</h1><p style="margin:20px">Your name shows next to every message.</p>${extra}</body></html>`;
  fs.writeFileSync(path.join(dir, "a.html"), page(`<button style="margin:20px">Shortcuts</button>`));
  fs.writeFileSync(path.join(dir, "b.html"), page(""));
  const browser = await launchChromium({ headless: true });
  try {
    const d = await differences(browser, path.join(dir, "a.html"), path.join(dir, "b.html"));
    assert.equal(d.width, 1440);
    assert.equal(d.plain.length, 1, "only the button the other side lacks is marked");
    assert.ok(d.plain[0].y > 100, "it sits where the button is, below the heading and the line");
    assert.deepEqual(d.shaped, [], "the other side has nothing of its own");
  } finally { await browser.close(); }
  // Spots close together join; at most twelve stay.
  assert.equal(gather([{ x: 0, y: 0, w: 10, h: 10 }, { x: 15, y: 0, w: 10, h: 10 }]).length, 1);
  assert.equal(gather(Array.from({ length: 30 }, (_, i) => ({ x: 0, y: i * 100, w: 10, h: 10 }))).length, 12);
});

test("every finished pick goes back into the shaping, with or without a why: what lost, and what worked", () => {
  const out = tmp();
  round(out, 1, [["a", "plain"], ["b", "shaped"]], { a: "plain", b: "shaped" });
  const r = readRound(out, 1)!;
  r.pairs[0].changes = [{ what: "Cut the line that explains the form.", quote: null, from: null }];
  r.pairs[1].changes = [{ what: "Removed the unread badges.", quote: null, from: null }];
  fs.writeFileSync(path.join(roundDir(out, 1), "round.json"), JSON.stringify(r));
  const t = picksText(out)!;
  assert.match(t, /kept the original in round 1\. What your version did there that lost[^\n]*\n  - Cut the line that explains the form\./);
  assert.match(t, /kept your version in round 1\. What it did that worked[^\n]*\n  - Removed the unread badges\./);
  assert.equal(picksText(tmp()), null, "no finished round, no picks");
  assert.ok(shapePrompt({ taste: null, tasteFile: "", rules: null, rulesFile: null, picks: t }, "<html></html>").includes("Cut the line that explains the form."));
});
