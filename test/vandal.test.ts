/** Vandal: the abuses a journey's own steps allow, what each outcome means, what is kept (only what broke),
    the live screenshot's frames, the refusals, the receipt, the one send path, retrying only what broke, and
    the screen's states. One test drives a real browser against a small app with a
    planted double-submit bug and proves the whole loop. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import {
  commitOf, commitMoves, deriveAbuses, readAttempt, liveWindow, keepWhatBroke, refuseJourney, swapIn, typedOf,
  receiptCounts, receiptText, receiptView, headlineOf, plainNote, damageLine, statusOf, toRetry, sendVandal, fixAll, sendToAgent, stateFile, vandalRoot,
  tidyAfter, scratchRoot, canBend, describeState, frameOf, LEFT_ROWS, pressBefore, newRows, provenance, receiptHtml, shareLayout, shareData, SHARE_DESIGNS, ONLY_ON_DEMOS, ON_JOURNEYS, LINES, letLoose, postText, worstOf, xIntent, SHARE_SIZES, type Trace, type VandalState, type Attempt, type Outcome,
} from "../src/ext/vandal.js";
import { LONG, WEIRD } from "../src/ext/destroy.js";
import { readFlagsIn, readMeta, queueFile } from "../src/watch/session.js";
import { madeOnApp, addToolMade } from "../src/watch/journeys.js";

const tmp = (p = "vandal-") => fs.mkdtempSync(path.join(os.tmpdir(), p));

// A data journey's happy path, as the hooks see it: sign-in left out, the order form filled, Place order pressed.
const order: Trace = {
  acts: [
    { kind: "click", selector: "nav >> text=Orders", label: "Orders", url: "http://localhost:4431/" },
    { kind: "fill", selector: "#name", label: "Name", text: true, value: "Watch check" },
    { kind: "fill", selector: "#qty", label: "Quantity", text: false, value: "2" },
    { kind: "click", selector: "#place", label: "Place order", url: "http://localhost:4431/orders" },
  ],
  results: [{ ok: true, after: 1, url: "http://localhost:4431/orders" }, { ok: true, after: 4, url: "http://localhost:4431/orders" }],
};

test("the press that commits is the last checked press whose words say it commits", () => {
  assert.equal(commitOf(order, true), 3);
  // A journey that only reads and never says so commits nothing, whatever it presses.
  const look: Trace = { acts: [{ kind: "click", selector: "text=Menu", label: "Menu", url: "http://x/" }], results: [{ ok: true, after: 1, url: "http://x/menu" }] };
  assert.equal(commitOf(look, false), null);
  // A data journey whose button says nothing still commits with its last checked press.
  const plain: Trace = { acts: [{ kind: "click", selector: "#go", label: "Go", url: "http://x/" }], results: [{ ok: true, after: 1, url: "http://x/" }] };
  assert.equal(commitOf(plain, true), 0);
  // A press never checked afterwards is not the commit.
  assert.notEqual(commitOf({ acts: order.acts, results: [{ ok: true, after: 1 }] }, true), 3);
});

test("the abuses come from the journey's own steps, and the rest say why", () => {
  const d = deriveAbuses(order, { changesData: true });
  const tried = d.tries.map((t) => t.shape);
  // Place order stays on /orders: Back would only leave the app, so it is not tried.
  assert.deepEqual(tried, ["double-submit", "reload-midway", "long-input", "awkward-input", "impatient"]);
  assert.match(d.skipped.find((s) => s.shape === "back-button")!.why, /stays on its page/);
  // Only the free-text field gets the long and awkward names; the quantity is left alone.
  assert.deepEqual(typedOf(order).map((f) => f.value), ["Watch check"]);
  assert.deepEqual(d.tries.find((t) => t.shape === "long-input")!.swap, [["Watch check", LONG]]);
  assert.deepEqual(d.tries.find((t) => t.shape === "awkward-input")!.swap, [["Watch check", WEIRD]]);
  // Every line says what is really being done, in the journey's own words.
  assert.equal(d.tries[0].words, "Double-clicking “Place order” like an impatient intern");
  assert.match(d.tries.find((t) => t.shape === "long-input")!.words, /540-character name into “Name”/);
  // The three that need a demo are named, each with its reason.
  for (const k of Object.keys(ONLY_ON_DEMOS)) assert.ok(d.skipped.some((s) => s.shape === k && /demo/.test(s.why)), k);
  assert.equal(ON_JOURNEYS.length + Object.keys(ONLY_ON_DEMOS).length, 9);
  // All nine have a line, none shouting.
  for (const [k, f] of Object.entries(LINES)) assert.doesNotMatch(f({ button: "“Save”", fields: "“Name”" }), /!|simply|just|powerful|magic/i, k);
});

test("Back is tried only when the press that commits moves to a new page", () => {
  const moves: Trace = { ...order, results: [order.results[0], { ok: true, after: 4, url: "http://localhost:4431/thanks" }] };
  assert.equal(commitMoves(moves, 3), true);
  assert.ok(deriveAbuses(moves, { changesData: true }).tries.some((t) => t.shape === "back-button"));
  // A journey that only looks around gets nothing.
  const look: Trace = { acts: [{ kind: "click", selector: "text=Menu", label: "Menu", url: "http://x/" }], results: [{ ok: true, after: 1, url: "http://x/menu" }] };
  assert.deepEqual(deriveAbuses(look, { changesData: false }).tries, []);
});

test("a check that looks for the typed value looks for what was typed instead", () => {
  const swap: [string, string][] = [["Watch check", LONG]];
  assert.equal(swapIn('internal:text="Watch check"s', swap), `internal:text=${JSON.stringify(LONG)}s`);
  assert.equal(swapIn("text=Watch check", swap), `text=${JSON.stringify(LONG)}`);
  assert.equal(swapIn('li:has-text("Watch check")', swap), `li:has-text(${JSON.stringify(LONG)})`);
  assert.equal(swapIn("#name", swap), "#name");
  // Quotes and backslashes in the awkward name stay a valid quoted string.
  assert.equal(JSON.parse(swapIn('"Watch check"', [["Watch check", WEIRD]])), WEIRD);
});

const out = (o: Partial<Outcome> = {}): Outcome => ({ failed: false, failNote: "", threw: null, made: null, ...o });
test("each outcome means what that abuse says it means", () => {
  // One go making more than the happy path made is broke, whatever the shape.
  assert.deepEqual(readAttempt("double-submit", out({ made: 2, second: "landed" }), 1, "“Watch check”"), { verdict: "broke", note: "One go made 2 “Watch check”.", moment: "after" });
  assert.equal(readAttempt("reload-midway", out({ made: 2 }), 1).verdict, "broke");
  // The button gone or locked after the first press is the app defending itself.
  assert.equal(readAttempt("double-submit", out({ second: "gone" }), 1).verdict, "held");
  assert.equal(readAttempt("double-submit", out({ second: "disabled" }), 1).verdict, "held");
  assert.equal(readAttempt("double-submit", out({ second: "landed", made: 1 }), 1).verdict, "held");
  // Without a count, a press that landed is for a person to look at.
  assert.equal(readAttempt("double-submit", out({ second: "landed" }), null).verdict, "look");
  // Anything the app throws is broke.
  assert.equal(readAttempt("impatient", out({ threw: "TypeError: x is undefined" }), 1).verdict, "broke");
  // A failed check reads in the voice: the step, its promise, the moment.
  const r = readAttempt("reload-midway", out({ failed: true, failNote: "step 1 broke. It promised “One more appears” and showed this: it did not appear. Here’s the moment it happened." }), 1);
  assert.equal(r.verdict, "broke");
  assert.match(r.note, /^After the reload, step 1 broke\. It promised/);
  // Refusing to be rushed is the app being careful.
  assert.equal(readAttempt("impatient", out({ failed: true }), 1).verdict, "held");
  // A check that fails only because Vandal typed something else is no break: the journey looks for what it typed.
  assert.equal(readAttempt("long-input", out({ failed: true, failNote: "step 5 broke. It promised “The form says what it is for” and showed this: Design review.", shown: 1 }), null).verdict, "held");
  assert.equal(readAttempt("long-input", out({ failed: true, shown: 0 }), null).verdict, "look");
  assert.equal(readAttempt("awkward-input", out({ failed: true, intact: true }), null).verdict, "held");
  assert.equal(readAttempt("awkward-input", out({ failed: true }), null).verdict, "look");
  // What the app really did is: the value cut, a page that would not go on.
  assert.deepEqual(readAttempt("long-input", out({ cut: true, shown: 1 }), null), { verdict: "broke", note: "540 characters went in, fewer came back.", moment: "end" });
  assert.equal(readAttempt("long-input", out({ failed: true, stuck: true, shown: 1 }), null).note, "With 540 characters, the page wouldn't go on.");
  assert.equal(readAttempt("awkward-input", out({ failed: true, stuck: true }), null).verdict, "broke");
  // Two of what it typed after one double press is named for what it is, even when the journey's check said "not in the list".
  assert.deepEqual(readAttempt("double-submit", out({ failed: true, failNote: "step 6 broke. It promised “Your bookings opens, with the new one” and showed this: The new booking is not in the list.", made: 2, second: "landed" }), 1, "“Design review”"),
    { verdict: "broke", note: "One go made 2 “Design review”.", moment: "after" });
  // Long names: measured, not guessed.
  assert.equal(readAttempt("long-input", out({ shown: 1, spills: 0 }), 1).verdict, "held");
  assert.equal(readAttempt("long-input", out({ shown: 1, spills: 1 }), 1).verdict, "broke");
  assert.equal(readAttempt("long-input", out({ sideways: true, shown: 1 }), 1).verdict, "broke");
  assert.equal(readAttempt("long-input", out({ shown: 0 }), 1).verdict, "look");
  // A tag that ran as a tag is broke; text read back intact held.
  assert.equal(readAttempt("awkward-input", out({ ranTag: true }), 1).verdict, "broke");
  assert.equal(readAttempt("awkward-input", out({ intact: true }), 1).verdict, "held");
  // Back to a blank page is broke; to the browser's resubmit page, worth a look.
  assert.equal(readAttempt("back-button", out({ blank: true }), 1).verdict, "broke");
  assert.equal(readAttempt("back-button", out({ resubmit: true }), 1).verdict, "look");
});

test("the live screenshot is the 2–3 seconds of frames before the moment, starting on what was showing", () => {
  const frames = [0, 500, 4000, 4300, 5200, 6100, 9000].map((t, i) => ({ file: `.frames/${i}.jpg`, t }));
  const w = liveWindow(frames, 6500);
  // 3900 … 6500: the frame showing at 3900 (t=500) opens it, then every frame inside, none after.
  assert.deepEqual(w.frames.map((f) => f.file), [".frames/1.jpg", ".frames/2.jpg", ".frames/3.jpg", ".frames/4.jpg", ".frames/5.jpg"]);
  assert.equal(w.frames[0].t, 0);
  assert.equal(w.frames[1].t, 100);
  assert.equal(w.ms, 2600);
  // Thinned evenly, never losing the last.
  const many = Array.from({ length: 300 }, (_, i) => ({ file: `${i}.jpg`, t: i * 10 }));
  const thin = liveWindow(many, 2990, { max: 20 });
  assert.equal(thin.frames.length, 20);
  assert.equal(thin.frames.at(-1)!.file, "299.jpg");
  assert.deepEqual(liveWindow([], 100), { frames: [], ms: 0 });
});

function fakeSession(root: string) {
  const dir = path.join(root, "scratch", "s1");
  fs.mkdirSync(path.join(dir, ".frames"), { recursive: true });
  const png = Buffer.alloc(40); png.writeUInt32BE(2560, 16); png.writeUInt32BE(1600, 20);
  fs.writeFileSync(path.join(dir, "vandal-after.png"), png);
  for (let i = 0; i < 6; i++) fs.writeFileSync(path.join(dir, ".frames", `00000${i}.jpg`), "jpg");
  fs.writeFileSync(path.join(dir, "session.json"), "{}");
  return { dir, frames: Array.from({ length: 6 }, (_, i) => ({ file: `.frames/00000${i}.jpg`, t: 1000 + i * 400 })), still: { file: path.join(dir, "vandal-after.png"), t: 3000 } };
}

test("keep only what broke: broke keeps 2× still and live screenshot, look one still, held nothing; the session goes", async () => {
  const root = tmp();
  const encoded: string[] = [];
  const encode = async (dir: string, _f: unknown, _ms: number, o: string) => { encoded.push(dir); fs.writeFileSync(o, "mp4"); };
  for (const verdict of ["broke", "look", "held"] as const) {
    const s = fakeSession(root);
    const dest = path.join(root, "kept", verdict);
    const k = await keepWhatBroke({ verdict, sessionDir: s.dir, dest, rel: `run/${verdict}`, still: s.still, frames: s.frames, encode });
    assert.equal(fs.existsSync(s.dir), false, `${verdict}: the session is deleted`);
    if (verdict === "held") { assert.deepEqual(k, {}); assert.equal(fs.existsSync(dest), false); continue; }
    assert.equal(k.still, `run/${verdict}/still@2x.png`);
    assert.equal(k.width, 2560);
    if (verdict === "look") { assert.equal(k.live, undefined); assert.deepEqual(fs.readdirSync(dest), ["still@2x.png"]); continue; }
    assert.ok(k.live && k.live.frames.length >= 4 && k.live.clip === "run/broke/live.mp4");
    assert.deepEqual(fs.readdirSync(dest).sort(), ["live", "live.mp4", "still@2x.png"]);
  }
  assert.equal(encoded.length, 1, "only the broke one is cut into a clip");
  // The screen just before the try acted is kept as the receipt's Before.
  const s = fakeSession(root);
  fs.writeFileSync(path.join(s.dir, "vandal-before.png"), "png");
  const k = await keepWhatBroke({ verdict: "broke", sessionDir: s.dir, dest: path.join(root, "kept", "b2"), rel: "run/b2", still: s.still, frames: s.frames, encode, before: { file: path.join(s.dir, "vandal-before.png") } });
  assert.equal(k.beforeStill, "run/b2/before@2x.png");
  assert.ok(fs.existsSync(path.join(root, "kept", "b2", "before@2x.png")));
});

test("tidying after a run leaves only this run's kept files", () => {
  const out = tmp();
  const v = vandalRoot(out, "shop");
  for (const d of ["20261201-100000", "20261230-120000"]) fs.mkdirSync(path.join(v, d), { recursive: true });
  fs.writeFileSync(path.join(v, "state.json"), "{}");
  fs.mkdirSync(path.join(scratchRoot(out, "shop"), "watch", "x"), { recursive: true });
  tidyAfter(out, "shop", "20261230-120000");
  assert.deepEqual(fs.readdirSync(v).sort(), ["20261230-120000", "state.json"]);
  assert.equal(fs.existsSync(path.join(out, ".vandal")), false);
});

function workspace() {
  const root = tmp("vandal-ws-");
  fs.mkdirSync(path.join(root, "watch", "shop"), { recursive: true });
  const j = (name: string, src: string) => { const f = path.join(root, "watch", "shop", `${name}.mjs`); fs.writeFileSync(f, src); return { name, file: f }; };
  return { root, j };
}

test("the refusals: nothing remote that is not a test space, nothing that e-mails people, nothing that does not say its app", () => {
  const { root, j } = workspace();
  assert.equal(refuseJourney(root, j("local", 'export const url = "http://127.0.0.1:4431";\nexport const changesData = true;\n')), null);
  assert.match(refuseJourney(root, j("mail", 'export const url = "http://127.0.0.1:4431";\nexport const onlyWhenAsked = true;\n'))!, /e-mails real people/);
  assert.equal(refuseJourney(root, j("nowhere", "export default async () => {};\n")), "it doesn't say which app it tests");
  // Reasons a person reads carry no code.
  for (const why of [refuseJourney(root, j("nowhere2", "export default async () => {};\n"))!]) assert.doesNotMatch(why, /export|const|\(|\)|`/);
  const remote = j("remote", 'export const url = "https://shop.example.com";\n');
  assert.match(refuseJourney(root, remote)!, /not on this computer and not marked as a test space/);
  fs.writeFileSync(path.join(root, "watch", ".spaces.json"), JSON.stringify({ "https://shop.example.com": { test: true, at: "2026-12-30" } }));
  assert.equal(refuseJourney(root, remote), null, "a test space the person declared is allowed");
});

test("what Vandal types into a test space is hidden from the nightly comparison", () => {
  const { root, j } = workspace();
  const one = j("a", 'export const url = "http://127.0.0.1:4431";\nexport const changesData = true;\nexport const makes = ["Watch check"];\n');
  assert.deepEqual(madeOnApp(root, one), ["Watch check"]);
  addToolMade(root, "http://127.0.0.1:4431", [LONG, WEIRD]);
  assert.deepEqual(madeOnApp(root, one), ["Watch check", LONG, WEIRD]);
});

const at = "2026-12-30T06:00:00.000Z";
const attempt = (n: number, shape: Attempt["shape"], verdict: Attempt["verdict"], extra: Partial<Attempt> = {}): Attempt =>
  ({ n, journey: "place-an-order", title: "Place an order", shape, words: `Words ${n}`, verdict, note: `Note ${n}.`, at, ...extra });
const stateOf = (attempts: Attempt[], o: Partial<VandalState> = {}): VandalState => ({
  project: "shop", name: "Shop", run: "20261230-060000", startedAt: at, endedAt: at, phase: "done", now: null, next: [],
  attempts, tally: { held: 0, broke: 0, look: 0 }, skipped: [], notTried: [], ...o,
});

test("the receipt counts only what happened, and ends on its total damage", () => {
  const s = stateOf([attempt(1, "double-submit", "broke"), attempt(2, "reload-midway", "held"), attempt(3, "long-input", "look"), attempt(4, "impatient", "held"), attempt(5, "awkward-input", "broke")]);
  assert.deepEqual(receiptCounts(s), { tried: 5, held: 2, broke: 2, look: 1, fixed: 0 });
  const v = receiptView(s);
  assert.equal(v.countsLine, "Tried 5 · Held 2 · Worth a look 1 · Broke 2");
  assert.equal(v.damage, "TOTAL DAMAGE: 2 things broke. 2 held. Softer than it looks.");
  assert.deepEqual(v.lines.map((l) => l.status), ["broke", "broke", "look"], "broke first, then worth a look; held is one line");
  assert.equal(v.held, "Held: the reload and no waiting.");
  assert.equal(v.unsent, 2);
  assert.equal(damageLine(0, 6), "Vandal gave up. Nothing broke.");
  assert.equal(damageLine(1, 4), "TOTAL DAMAGE: 1 thing broke. 4 held. Tougher than it looks.");
  // The wink matches the result: five of six broke is no praise.
  assert.equal(damageLine(5, 1), "TOTAL DAMAGE: 5 things broke. 1 held. Softer than it looks.");
});

test("Copy as text: the receipt as a till slip, the counts, each broken line, what held, the total", () => {
  const s = stateOf([attempt(1, "double-submit", "broke", { words: "Double-clicking “Place order” like an impatient intern", note: "One go made 2 “Watch check”." }), attempt(2, "reload-midway", "held")]);
  const t = receiptText(s);
  const lines = t.trimEnd().split("\n");
  assert.equal(lines[0], "VANDAL");
  assert.equal(lines[1], "Shop");
  assert.ok(lines.includes("Tried 2 · Held 1 · Broke 1"));
  assert.match(t, /BROKE {2}Double-clicking “Place order” like an\n {7}impatient intern\.\n {7}One go made 2 “Watch check”\.\n {7}Place an order/);
  assert.match(t, /Held: the reload\./);
  const total = lines.findIndex((l) => l.startsWith("TOTAL DAMAGE"));
  assert.equal(lines.slice(total, total + 2).join(" "), "TOTAL DAMAGE: 1 thing broke. 1 held. Softer than it looks.");
  // Signed by the work at its foot: where it was seen, and a small useretake.app.
  assert.match(t.replace(/\n/g, " "), /Seen in a real browser\. 2 tries, 30 Dec, \d\d:\d\d\. Retake\./);
  assert.equal(lines.at(-1), "useretake.app");
  assert.ok(lines.every((l) => l.length <= 44), "44 characters wide, like a slip");
  // No points, no scores: only counts.
  assert.doesNotMatch(t, /score|points|%/i);
});

test("Retry what broke: only the broken lines; each comes back FIXED or STILL BROKEN", () => {
  const s = stateOf([attempt(1, "double-submit", "broke"), attempt(2, "reload-midway", "held"), attempt(3, "long-input", "look"), attempt(4, "awkward-input", "broke")]);
  assert.deepEqual(toRetry(s).map((a) => a.n), [1, 4]);
  s.attempts[0].retry = { at, verdict: "held", note: "The button locked after the first press." };
  s.attempts[3].retry = { at, verdict: "broke", note: "It ran the tag." };
  assert.equal(statusOf(s.attempts[0]), "fixed");
  assert.equal(statusOf(s.attempts[3]), "broke");
  // Retrying again tries only what is still broken.
  assert.deepEqual(toRetry(s).map((a) => a.n), [4]);
  const v = receiptView(s);
  assert.deepEqual(receiptCounts(s), { tried: 4, held: 1, broke: 1, look: 1, fixed: 1 });
  assert.equal(v.countsLine, "Tried 4 · Held 1 · Fixed 1 · Worth a look 1 · Broke 1");
  const fixed = v.lines.find((l) => l.n === 1)!, still = v.lines.find((l) => l.n === 4)!;
  assert.equal(fixed.status, "fixed");
  assert.equal(fixed.note, "After the fix: The button locked after the first press.");
  assert.equal(fixed.was, "Before: Note 1.");
  assert.equal(still.again, true);
  const t = receiptText(s);
  assert.match(t, /FIXED {2}Words 1/);
  assert.match(t, /STILL BROKEN\n {7}Words 4/);
});

test("the page's words: one plain sentence per finding, and a retry as Before the fix / After the fix", () => {
  const old = "After the reload, step 3 broke. It promised “The slip is off the board and back in the box, to fix” and showed this: Still on the board. Here’s the moment it happened.";
  const now = "After the reload, step 3 broke. It promised “The slip is off the board and back in the box, to fix” and showed this: The words are gone: not on the board, not back in the box.";
  const a = attempt(7, "reload-midway", "broke", { words: "Reloading while “Undo” is still thinking", note: old, retry: { at, verdict: "broke", note: now } });
  assert.equal(headlineOf(a), "“Undo”, then a reload: the words are gone.");
  const l = receiptView(stateOf([a])).lines[0];
  assert.equal(l.headline, "“Undo”, then a reload: the words are gone.");
  assert.equal(l.before, "Still on the board.");
  assert.equal(l.after, "The words are gone: not on the board, not back in the box.");
  assert.equal(l.expected, "The slip is off the board and back in the box, to fix", "what the failing check promised, for the red outline's caption");
  assert.equal(headlineOf({ ...a, retry: undefined, words: "Hitting Back after “Save”, as if it never happened", shape: "back-button", note: "After Back, step 1 broke. It promised “Saved” and showed nothing." }), "“Save”, then Back: nothing showed.");
  // Notes from before are said the way they are said now: one sentence, no "its own check" or "Look whether".
  assert.equal(plainNote("Every press went through without waiting. Look whether anything went early."), "Every press went through before the page was ready: check nothing went early.");
  assert.equal(plainNote("540 characters went in, fewer came back."), "540 characters went in, fewer came back.");
  // What held, one short line each.
  const v = receiptView(stateOf([attempt(1, "double-submit", "held", { note: "The button locked after the first press." }), a]));
  assert.deepEqual(v.heldLines, [{ n: 1, shape: "double-submit", label: "Double-submit", title: "Place an order", note: "The button locked after the first press." }]);
  assert.equal(v.closer, "Softer than it looks.");
  for (const l of v.lines) assert.doesNotMatch(`${l.headline} ${l.before} ${l.after}`, /Here’s the moment|its own check/);
});

test("Send to agent and Fix all use Watch's own queue: one session, one request, every line a vandal note", () => {
  const { root } = workspace();
  const outRoot = path.join(root, "outputs");
  const s = stateOf([attempt(1, "double-submit", "broke"), attempt(2, "reload-midway", "held"), attempt(3, "awkward-input", "broke"), attempt(4, "long-input", "look")]);
  fs.mkdirSync(vandalRoot(outRoot, "shop"), { recursive: true });
  fs.writeFileSync(stateFile(outRoot, "shop"), JSON.stringify(s));
  assert.deepEqual(sendToAgent({ root, outRoot, project: "shop", n: 2 }), { error: "It held: there is nothing to fix." });
  // One line on its own.
  const one = sendToAgent({ root, outRoot, project: "shop", n: 4 });
  assert.ok("session" in one);
  // Fix all: every broken line not sent yet, in one request.
  const all = fixAll({ root, outRoot, project: "shop" });
  assert.ok("session" in all && all.sent === 2);
  const dir = path.join(outRoot, "watch", all.session);
  assert.deepEqual(readFlagsIn(dir).map((f) => f.source), ["vandal", "vandal"]);
  assert.equal(readMeta(dir)!.title, "Vandal · Shop: 2 things broke");
  const brief = JSON.parse(fs.readFileSync(path.join(dir, "fix-request.json"), "utf8"));
  assert.equal(brief.vandal.project, "shop");
  assert.equal(brief.vandal.all, true);
  // The queue the window and the agent already read: outputs/watch/fix-queue.jsonl.
  const q = fs.readFileSync(queueFile(path.join(outRoot, "watch")), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(q.length, 2);
  assert.ok(q.every((l) => l.status === "sent" && l.request === "fix-request"));
  assert.match(fs.readFileSync(all.md, "utf8"), /Vandal took one of this app's tests just off its happy path/);
  assert.deepEqual(fixAll({ root, outRoot, project: "shop" }), { error: "Nothing broken is left to send." });
});

test("the post, in Gleb's voice, and X's compose link carrying it", () => {
  const s = stateOf([attempt(1, "double-submit", "broke"), attempt(2, "reload-midway", "held"), attempt(3, "awkward-input", "broke")]);
  assert.equal(postText(s), "Let Vandal loose on Shop. 3 tries, 2 broke. Softer than it looks.");
  assert.equal(postText(stateOf([attempt(1, "reload-midway", "held")])), "Let Vandal loose on Shop. 1 try, nothing broke. Vandal gave up.");
  assert.equal(xIntent("A b. C"), "https://x.com/intent/tweet?text=A%20b.%20C");
  assert.ok(postText(s).length <= 280);
});

test("every share design renders from the run's real data: its name, its real counts, its breaks, the kept screenshot only", () => {
  const out = tmp();
  const v = vandalRoot(out, "shop");
  fs.mkdirSync(path.join(v, "r", "01"), { recursive: true });
  fs.mkdirSync(path.join(v, "r", "03"), { recursive: true });
  fs.writeFileSync(path.join(v, "r", "01", "still@2x.png"), "THE-KEPT-MASKED-STILL-01");
  fs.writeFileSync(path.join(v, "r", "03", "still@2x.png"), "THE-KEPT-MASKED-STILL-03");
  const s = stateOf([
    attempt(1, "long-input", "broke", { still: "r/01/still@2x.png", moment: "end", note: "540 characters spill out of their box." }),
    attempt(2, "reload-midway", "held"),
    attempt(3, "double-submit", "broke", { still: "r/03/still@2x.png", moment: "after", width: 2560, height: 1600, press: { x: 0.68, y: 0.12, width: 0.09, height: 0.05 }, note: "One go made 2 “Watch check”." }),
    attempt(4, "impatient", "held"),
    attempt(5, "awkward-input", "held"),
  ]);
  // One go making two is worse than a long name spilling out: it leads, with its own screenshot.
  assert.equal(worstOf(s)!.n, 3);
  const d = shareData(s, v);
  assert.deepEqual([d.tried, d.held, d.broke], [5, 3, 2]);
  assert.deepEqual(d.breaks.map((b) => b.label), ["Double-submit", "Long input"]);
  assert.deepEqual(d.heldLabels, ["Reload midway", "Impatient", "Awkward input"]);
  const kept = Buffer.from("THE-KEPT-MASKED-STILL-03").toString("base64");
  const flat = (h: string) => h.replace(/<style>[^]*?<\/style>/, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const counts: Record<string, RegExp> = {
    stamped: /Tried 5 · Held 3 · Broke 2/, evidence: /CASE FILE · SHOP · 5 TRIES · 2 EXHIBITS · 3 HELD/,
    tally: /Vandal tried five ways to wreck Shop\. 3 held\. 2 didn't\./, dare: /Broke 2\/5 .*Three held\. Two didn't\. Tougher than it looks\./, midair: /Tried 5 · Held 3 · Broke 2/,
  };
  for (const design of SHARE_DESIGNS) for (const shape of ["landscape", "portrait"] as const) {
    const h = shareLayout(s, v, shape, design);
    assert.match(h, new RegExp(`width:${SHARE_SIZES[shape].width}px;height:${SHARE_SIZES[shape].height}px`), `${design} ${shape}: its size`);
    assert.match(flat(h), counts[design], `${design}: the real counts`);
    assert.match(h, /useretake\.app/, `${design}: signed at the foot`);
    if (design !== "dare") assert.match(flat(h), /Double-submit|DOUBLE-SUBMIT/, `${design}: the break, named`);
    // Masks kept: the only picture is the kept screenshot, byte for byte (taken with every mask painted over).
    const pics = h.match(/data:image\/png;base64,[A-Za-z0-9+/=]+/g) || [];
    assert.ok(pics.every((x) => x.endsWith(kept)), `${design}: no picture but the kept one`);
    assert.equal(pics.length, design === "tally" || design === "dare" ? 0 : 1, `${design}: the worst break's screenshot`);
  }
  // Stamped puts the worst break's stamp on its own press; a break from elsewhere is never placed on a spot.
  const st = shareLayout(s, v, "landscape", "stamped");
  assert.match(st, /class="st" style="left:\d+px;top:\d+px/);
  // Too long for one line: the name, then what happened whole, never cut mid-word.
  assert.match(st, /<small>Double-submit<\/small><small>One go made 2 “Watch check”<\/small>/);
  // Nothing broken: the dare and the total say so, with nothing invented.
  const calm = stateOf([attempt(1, "reload-midway", "held"), attempt(2, "impatient", "held")]);
  assert.match(flat(shareLayout(calm, v, "landscape", "dare")), /Broke 0\/2 .*All two held\. Vandal gave up\./);
});

test("the click: brackets around what was pressed last before the moment, on the screen and in the receipt", () => {
  const a = { x: 0.1, y: 0.1, width: 0.2, height: 0.05 }, b = { x: 0.6, y: 0.4, width: 0.1, height: 0.05 };
  assert.deepEqual(pressBefore([{ t: 100, box: a }, { t: 900, box: b }, { t: 2000, box: a }], 1500), b);
  assert.equal(pressBefore([{ t: 2000, box: a }], 1500), null);
  const out = tmp();
  const v = vandalRoot(out, "shop");
  fs.mkdirSync(path.join(v, "r"), { recursive: true });
  fs.writeFileSync(path.join(v, "r", "s.png"), "png");
  const s = stateOf([attempt(1, "double-submit", "broke", { still: "r/s.png", press: b, note: "One go made 2 “Watch check”." }), attempt(2, "reload-midway", "held")], { host: "localhost:3000" });
  const h = receiptHtml(s, v);
  assert.match(h, /VANDAL · DAMAGE RECEIPT<\/span><span>2 TRIES/);
  assert.match(h, /localhost:3000 · /);
  assert.match(h, /<b>Double-submit<\/b><span>One go made 2 “Watch check”\.<\/span>/);
  assert.match(h, /class="br" style="left:60\.00%;top:40\.00%;width:10\.00%;height:5\.00%"/);
  assert.match(h, /<h5 class="h">HELD<\/h5><div class="held">Reload midway<\/div>/);
  assert.match(h, /<span class="stamp">BROKE 1<\/span>/);
  assert.ok(h.includes(provenance(s)));
  assert.match(h, /useretake\.app/);
  // In the window, on every screenshot of a line.
  const V = vandalPage();
  const M = V.model({ project: "shop", state: s, receipt: receiptView(s) });
  assert.match(V.view(M), /class="vd-press rm-focus rm-mark rm-quiet" data-word="Pressed" style="left:60\.00%;top:40\.00%;width:10\.00%;height:5\.00%"/);
});

test("a duplicate's picture outlines just the rows that one go made, so it counts what the line says", () => {
  const row = (sig: string, y: number) => ({ sig, y });
  // Added under the rows that were there, or above them; identical rows read the same either way.
  assert.deepEqual(newRows(["A", "Watch check"], [row("A", 0), row("Watch check", 1), row("Watch check", 2), row("Watch check", 3)])!.map((r) => r.y), [2, 3]);
  assert.deepEqual(newRows(["Old · 1"], [row("New · 2", 0), row("New · 2", 1), row("Old · 1", 2)])!.map((r) => r.y), [0, 1]);
  // Nothing new, or rows that changed under it: nothing is said to be new.
  assert.equal(newRows(["A"], [row("A", 0)]), null);
  assert.equal(newRows(["A", "B"], [row("B", 0), row("C", 1), row("A", 2)]), null);
  const out = tmp();
  const v = vandalRoot(out, "shop");
  fs.mkdirSync(path.join(v, "r"), { recursive: true });
  fs.writeFileSync(path.join(v, "r", "s.png"), "png");
  const made = [{ x: 0.1, y: 0.5, width: 0.8, height: 0.04 }, { x: 0.1, y: 0.54, width: 0.8, height: 0.04 }];
  const s = stateOf([attempt(1, "double-submit", "broke", { still: "r/s.png", made, note: "One go made 2 “Watch check”." })]);
  // On the receipt picture, in the window, and on the picture that goes out.
  assert.equal((receiptHtml(s, v).match(/class="mk"/g) || []).length, 2);
  const V = vandalPage();
  const h = V.view(V.model({ project: "shop", state: s, receipt: receiptView(s) }));
  assert.equal((h.match(/class="vd-made"/g) || []).length, 2);
  assert.match(h, /class="vd-made" style="left:10\.00%;top:50\.00%;width:80\.00%;height:4\.00%"/);
  assert.equal((shareLayout(s, v, "landscape", "stamped").match(/class="mk"/g) || []).length, 2);
});

test("the live picture is framed on where things happen, with room so no word is cut, and fixed for the journey", () => {
  // Larder: a 720-wide column in a 1280 × 800 screen, its header left out.
  const f = frameOf({ l: 280, t: 80, r: 1000, b: 420, vw: 1280, vh: 800 })!;
  assert.ok(f.width > (720 + 56) / 1280 - 1e-6 && f.width < 0.7, `wide enough for the column and its margin: ${f.width}`);
  assert.equal(f.height, f.width, "the pane's own shape");
  assert.ok(f.x <= (280 - 28) / 1280 + 1e-6 && f.x + f.width >= (1000 + 28) / 1280 - 1e-6, "nothing of the column is cut");
  assert.ok(f.y <= (80 - 28) / 800 + 1e-6);
  // Never past the screen's edges, never tighter than 45%, and no framing when it would be the whole screen.
  const corner = frameOf({ l: 1200, t: 740, r: 1270, b: 790, vw: 1280, vh: 800 })!;
  assert.equal(corner.width, 0.45);
  assert.ok(corner.x + corner.width <= 1 && corner.y + corner.height <= 1);
  assert.equal(frameOf({ l: 0, t: 0, r: 1280, b: 800, vw: 1280, vh: 800 }), null);
  assert.equal(frameOf(null), null);
  // In the window, the same framing on the live picture.
  const V = vandalPage();
  const running = V.model({ project: "shop", state: { ...stateOf([]), phase: "running", now: { journey: "x", title: "T", shape: "double-submit", words: "W", session: "vandal-s1", frame: { x: 0.2, y: 0.1, width: 0.5, height: 0.5 } } } });
  assert.match(V.view(running), /class="vd-app"[^>]*style="position:absolute;width:200\.000%;height:200\.000%;left:-40\.000%;top:-20\.000%/);
  // The finished picture is framed the same way, its brackets placed inside the framing, its caption under it.
  const fr = { x: 0.2, y: 0.1, width: 0.5, height: 0.5 };
  const st = stateOf([attempt(1, "double-submit", "broke", { still: "r/s.png", width: 2560, height: 1600, frame: fr, press: { x: 0.6, y: 0.2, width: 0.1, height: 0.05 }, live: { clip: null, frames: [{ file: "r/live/001.jpg", t: 0 }], ms: 2600 } })]);
  const done = V.view(V.model({ project: "shop", state: st, receipt: receiptView(st) }));
  // Before (the first frame of the seconds before it) and When it broke, side by side, each at its own shape.
  assert.match(done, /class="vd-shot pair"[^>]*role="button"[^>]*aria-label="See before and when it broke, large"/);
  assert.match(done, /<span class="vd-lab">Before<\/span><span class="vd-frm framed" style="aspect-ratio:2560 \/ 1600"><img class="vd-still" alt="" src="\/vandal-files\/shop\/r\/live\/001\.jpg"/);
  assert.match(done, /<span class="vd-lab">When it broke<\/span><span class="vd-frm framed" style="aspect-ratio:2560 \/ 1600"><img class="vd-still" alt="" src="\/vandal-files\/shop\/r\/s\.png"/);
  assert.equal((done.match(/<video|data-frames=|vd-chip/g) || []).length, 0, "nothing plays on the card");
  assert.match(done, /class="vd-still"[^>]*style="position:absolute;width:200\.000%;height:200\.000%;left:-40\.000%;top:-20\.000%/);
  assert.equal((done.match(/class="vd-press rm-focus rm-mark rm-quiet" data-word="Pressed" style="left:80\.00%;top:20\.00%;width:20\.00%;height:10\.00%"/g) || []).length, 2, "the control bracketed on both");
  assert.match(done, /<span class="vd-cap"><b>In amber:<\/b> what it pressed<\/span>/, "each still says what is marked");
  // Where it broke, when the failing check's element was on screen: outlined in red, said under the picture.
  const st2 = stateOf([attempt(1, "reload-midway", "broke", { words: "Reloading while “Undo” is still thinking", note: "After the reload, step 3 broke. It promised “The slip is back in the box” and showed this: Still on the board.", still: "r/s.png", width: 2560, height: 1600, press: { x: 0.6, y: 0.2, width: 0.1, height: 0.05 }, pressFrom: "control", where: { x: 0.1, y: 0.5, width: 0.4, height: 0.1 }, live: { clip: "r/live.mp4", frames: [{ file: "r/live/001.jpg", t: 0 }], ms: 2600 } })]);
  const d2 = V.view(V.model({ project: "shop", state: st2, receipt: receiptView(st2) }));
  // A mark outside the journey's framing moves the framing (never the zoom) so it is in the picture.
  const st4 = stateOf([{ ...st2.attempts[0], frame: fr, where: { x: 0.3, y: 0.05, width: 0.1, height: 0.05 } }]);
  assert.match(V.view(V.model({ project: "shop", state: st4, receipt: receiptView(st4) })), /src="\/vandal-files\/shop\/r\/s\.png"[^>]*style="position:absolute;width:200\.000%;height:200\.000%;left:-40\.000%;top:-6\.000%/);
  // With the screen just before the try acted kept, Before is that, its control bracketed where it was then.
  const st3 = stateOf([{ ...st2.attempts[0], beforeStill: "r/before@2x.png", beforePress: { x: 0.5, y: 0.5, width: 0.1, height: 0.05 } }]);
  const d3 = V.view(V.model({ project: "shop", state: st3, receipt: receiptView(st3) }));
  assert.match(d3, /<span class="vd-lab">Before<\/span><span class="vd-frm" style="aspect-ratio:2560 \/ 1600"><img class="vd-still" alt="" src="\/vandal-files\/shop\/r\/before%402x\.png"[^>]*><i class="vd-press rm-focus rm-mark rm-quiet" data-word="Pressed" style="left:50\.00%;top:50\.00%;width:10\.00%;height:5\.00%"/);
  assert.match(d3, /<b>In amber:<\/b> “Undo” pressed, just before/);
  assert.match(d2, /class="vd-where rm-focus rm-mark broke" data-word="Broke" style="left:10\.00%;top:50\.00%;width:40\.00%;height:10\.00%"/);
  assert.match(d2, /<span class="vd-lab">Before<\/span>[^]*?<span class="vd-cap"><b>In amber:<\/b> “Undo” pressed<\/span>/);
  assert.match(d2, /<span class="vd-lab">When it broke<\/span>[^]*?<span class="vd-cap"><b>In red:<\/b> still on the board\.<\/span>/, "the run's own words for what the red outline shows");
});

test("the receipt says once when Vandal's rows are left in the test copy, and the skipped tests in plain words", () => {
  const s = stateOf([attempt(1, "double-submit", "broke"), attempt(2, "reload-midway", "held")], { leftRows: true, skipped: [{ journey: "m", title: "Check the menu", why: "it only looks, so there's nothing to break" }] });
  assert.match(receiptText(s).replace(/\n/g, " "), /Vandal's test rows are left in the test copy, and comparisons don't see them\./);
  assert.equal(receiptView(s).leftRows, LEFT_ROWS);
  assert.equal(receiptView(stateOf([attempt(1, "double-submit", "broke")])).leftRows, null);
  const V = vandalPage();
  const M = V.model({ project: "shop", state: s, receipt: receiptView(s) });
  const h = V.view(M);
  assert.equal((h.match(/left in the test copy/g) || []).length, 1, "said once");
  assert.match(h, /Skipped Check the menu: it only looks, so there's nothing to break\./, "plain words");
  assert.doesNotMatch(h, /Left alone:/);
});

// ---------- the screen ----------

function vandalPage() {
  const src = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "ui", "vandal.js"), "utf8");
  const win: Record<string, unknown> = {};
  vm.runInNewContext(src, { window: win, URL, JSON, Date, Math, Set });
  return win.retakeVandal as { model: (a: unknown, o?: unknown) => Record<string, any>; view: (m: unknown, t?: string) => string }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

test("the screen: every state decided, one obvious move, and no versions left", () => {
  const V = vandalPage();
  // One screen: nothing switches it, nothing is named a version.
  const src = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "ui", "vandal.js"), "utf8") + fs.readFileSync(path.join(import.meta.dirname, "..", "src", "ui", "vandal.css"), "utf8");
  assert.doesNotMatch(src, /retake\.version|retake:version|Caught in the act|vd-caught|vd-loud|lifes|version/i);
  assert.equal(fs.existsSync(path.join(import.meta.dirname, "..", "prototype", "vandal.json")), false);
  const idle = V.model({ project: "shop", name: "Shop", state: null });
  assert.equal(idle.phase, "idle");
  assert.equal(idle.move.words, "Let Vandal loose");
  const running = V.model({ project: "shop", state: { ...stateOf([attempt(1, "double-submit", "broke")]), tally: { held: 0, broke: 1, look: 0 }, phase: "running", now: { journey: "x", title: "Place an order", shape: "reload-midway", words: "Reloading while “Place order” is still thinking", session: "vandal-s1", since: at } } }, { now: Date.parse(at) + 23_000 });
  assert.equal(running.phase, "running");
  assert.equal(running.headline, "Vandal is loose in Shop. Try not to watch.");
  assert.equal(running.tallyLine, "1 broke · 0 held");
  assert.equal(running.wait, "Still at it: 23 seconds on this one. No need to stare at it.");
  const s = stateOf([attempt(1, "double-submit", "broke", { still: "r/01/still@2x.png", width: 2560, height: 1600, live: { clip: "r/01/live.mp4", frames: [{ file: "r/01/live/001.jpg", t: 0 }], ms: 2600 } }), attempt(2, "reload-midway", "held")]);
  s.receipt = { text: "r/receipt.txt", image: "r/receipt.png", share: Object.fromEntries(SHARE_DESIGNS.map((k) => [k, { landscape: `r/share-${k}-landscape.png`, portrait: `r/share-${k}-portrait.png` }])) };
  const done = V.model({ project: "shop", state: s, receipt: receiptView(s) });
  assert.equal(done.share.text, "Let Vandal loose on Shop. 2 tries, 1 broke. Softer than it looks.");
  // Stamped first; the other four one press away; nothing chosen for them.
  assert.deepEqual(done.share.designs.map((x: { id: string }) => x.id), ["stamped", "evidence", "tally", "dare", "midair"]);
  assert.equal(done.phase, "done");
  assert.equal(done.move.words, "Fix it", "one broken line: Fix it is its Send to agent");
  const two = stateOf([...s.attempts, attempt(3, "awkward-input", "broke")]);
  assert.equal(V.model({ project: "shop", state: two, receipt: receiptView(two) }).move.words, "Fix all 2");
  const held = stateOf([attempt(1, "reload-midway", "held")]);
  const calm = V.model({ project: "shop", state: held, receipt: receiptView(held) });
  assert.equal(calm.headline, "Vandal gave up: nothing in Shop broke.");
  assert.equal(calm.move.kind, "again");
  const sentAll = stateOf([attempt(1, "double-submit", "broke", { sent: { session: "x", request: "fix-request" } })]);
  assert.equal(V.model({ project: "shop", state: sentAll, receipt: receiptView(sentAll) }).move.words, "Retry what broke");
  const refused = V.model({ project: "shop", state: { ...stateOf([]), phase: "refused", refused: "Nothing in Shop is Vandal's to touch.", skipped: [{ journey: "a", title: "Buy", why: "shop.example.com is not on this computer and not marked as a test space", origin: "https://shop.example.com" }] } });
  assert.equal(refused.move.words, "Yes, shop.example.com is a test space", "the refusal comes with its button");

  const r = V.view(running, "tok");
  assert.match(r, /live\.mjpg\?t=tok/, "the app live");
  assert.match(r, /Reloading while “Place order” is still thinking…/, "what is being tried");
  assert.match(r, /data-verdict="broke"/, "what landed, stamped");
  assert.match(r, /data-move="stop"/, "a way out");
  const d = V.view(done);
  // The top says what it is, once: the headline, the wink and when, the tally in big numbers.
  assert.match(d, /<span class="vd-verdict broke" aria-hidden="true">Broke<\/span><p class="rt-label">Vandal<\/p><h1 class="vd-h">Vandal broke 1 thing in Shop\.<\/h1><p class="vd-sub">Softer than it looks\.<\/p>/, "what this is");
  // The plate: when, one reading, a segment per try, a line from what broke to its name.
  assert.match(d, /<div class="vd-band"><span><b>Last go<\/b> · 2 tries<\/span><span>30 Dec 2026, \d\d:\d\d<\/span><\/div>/);
  assert.match(d, /<div class="vd-read"><b>1<\/b><span>of 2 held<\/span><\/div>/, "the reading");
  assert.match(d, /<div class="vd-bar" style="--n:2" aria-hidden="true"><i class="vd-seg broke"[^>]*><\/i><i class="vd-seg held"[^>]*><\/i><\/div>/, "a segment per try, in order");
  assert.match(d, /<span class="vd-call" style="--x:25\.000%"><b>Pressed twice<\/b><span class="vd-call-t"> · Place an order<\/span><\/span>/, "a line to what broke");
  assert.doesNotMatch(d, /vd-nums/, "the plate replaces the tally");
  // Each part under its label, Broke first; a held line has no picture.
  assert.match(d, /<h2 class="vd-part">Broke<\/h2><article class="vd-card big broke wide" id="vd-n-1" data-n="1">/, "Broke first; Before and When it broke take the width");
  // What Vandal tried: a row per test, a column per kind of try; held reads its line, broke goes to its card.
  assert.match(d, /<h2 class="vd-part">What Vandal tried<\/h2><p class="vd-tried-line">Every try on every test: what held, and the one thing that broke\.<\/p>/);
  assert.match(d, /<thead><tr><td><\/td><th scope="col">Pressed twice<\/th><th scope="col">Reload midway<\/th><\/tr><\/thead>/);
  assert.match(d, /<tr><th scope="row">Place an order<\/th><td><a class="vd-cell broke" href="#vd-n-1" data-to="1"[^>]*>[^]*?<\/a><\/td><td><span class="vd-cell held" tabindex="0" role="img" aria-label="Reload midway on Place an order: held\. Note 2\."/);
  assert.match(d, /id="vd-n-1"/, "the card the cell goes to");
  assert.doesNotMatch(d, /vd-held-rows/, "no list of what held");
  assert.doesNotMatch(d, /‹ |class="back"/, "no way back hanging on the left: the header names the app");
  assert.match(d, /still%402x\.png/, "the 2× screenshot");
  assert.match(d, /live%2F001\.jpg|live\/001\.jpg/, "Before: the first frame of the seconds before it");
  // Once it is over nothing says Live over the picture: the moment's caption sits under it.
  assert.doesNotMatch(d, /vd-live-tag|>Live</, "no Live over a finished picture");
  assert.match(d, /role="button"[^>]*aria-label="See before and when it broke, large"/, "the pictures open large");
  assert.equal((d.match(/rt-btn [^"]*go/g) || []).length, 1, "one obvious move");
  assert.match(d, /data-move="fix-all"[^>]*>Fix it</, "Fix it is that move");
  assert.match(d, /data-move="fix-all"[^]*?data-move="share">Share</, "Share, quietly, after Fix all");
  // Sharp, not crowded: the next move and Share are the receipt's only two controls.
  assert.equal((d.match(/<button\b/g) || []).length, 2, "Fix it and Share, nothing else");
  assert.doesNotMatch(d, /data-send|data-copy|data-clip|data-receipt|Retry what broke|Let Vandal loose again/, "no per-finding controls, nothing that competes");
  // What Share holds instead: the pictures, the receipt to copy or save, the moment's clip.
  assert.ok(done.share.files && done.share.clip === 1);
  // In the Share panel the picture's words and the receipt's words never repeat each other.
  const panel = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "ui", "vandal.js"), "utf8").split("\n").filter((l) => /data-share="x"|vd-share-rest|data-receipt="copy-text"/.test(l)).join("\n");
  const words = [...panel.matchAll(/>([A-Z][a-z][^<>$]*)<\/(?:button|a)>/g)].map((m) => m[1]);
  assert.deepEqual(words, ["Post on X", "Copy image", "Save image", "Copy receipt", "Save receipt", "Copy as text", "Save as text"]);
  assert.match(V.view(idle), /data-move="start"/, "idle starts it");
  assert.doesNotMatch(d + r + V.view(idle), /!(?!--)|simply|\bjust\b|powerful|magic/i, "the voice");
});

// ---------- the whole loop, for real ----------

test("for real: Vandal finds the planted double-submit, keeps only that, and holds the rest", { timeout: 240_000 }, async () => {
  let orders: string[] = [];
  const page = `<!doctype html><meta charset="utf-8"><title>Desk</title><p id="secret" style="position:fixed;top:0;left:0;margin:0;width:420px;height:70px;font:bold 48px sans-serif;color:#000;background:#fff">SECRET 4242</p><p id="control" style="position:fixed;top:0;right:0;margin:0;width:420px;height:70px;font:bold 48px sans-serif;color:#000;background:#fff">CONTROL</p><main style="margin-top:90px"><input id="name" aria-label="Name"><button id="place">Place order</button><ul id="list"></ul></main>
<script>
const list = document.getElementById('list');
const load = async () => { const all = await (await fetch('/api/orders')).json(); list.replaceChildren(...all.map((n) => { const li = document.createElement('li'); li.textContent = n; li.style.overflowWrap = 'anywhere'; return li; })); };
// Planted: nothing stops a second press while the first is saving.
document.getElementById('place').onclick = async () => { const name = document.getElementById('name').value; await fetch('/api/orders', { method: 'POST', body: name }); await load(); };
load();
</script>`;
  const server = http.createServer((req, res) => {
    if (req.url === "/api/orders" && req.method === "POST") { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { orders.push(b); setTimeout(() => { res.writeHead(201); res.end(); }, 600); }); return; }
    if (req.url === "/api/orders") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(orders)); }
    res.writeHead(200, { "content-type": "text/html" }); res.end(page);
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => ok()));
  const port = (server.address() as { port: number }).port;
  try {
    const { root, j } = workspace();
    fs.writeFileSync(path.join(root, "watch", "shop", "project.json"), JSON.stringify({ name: "Shop" }));
    j("place-an-order", `export const title = "Place an order";
export const url = "http://127.0.0.1:${port}";
export const changesData = true;
export const makes = ["Watch check"];
const grew = async (page, text, before) => { for (let i = 0; i < 12; i++) { if ((await page.getByText(text, { exact: true }).count()) > before) return true; await page.waitForTimeout(500); } return false; };
export default async function (page, w) {
  await w.mask("#secret");
  await w.step("Place an order", "One more “Watch check” appears");
  await page.goto(url);
  await page.fill("#name", "Watch check");
  const before = await page.getByText("Watch check", { exact: true }).count();
  await page.click("#place");
  const landed = await grew(page, "Watch check", before);
  await w.result(landed, landed ? "There" : "It did not appear");
}
`);
    const outRoot = path.join(root, "outputs");
    const s = await letLoose({ root, outRoot, project: "shop", ui: false });
    assert.equal(s.phase, "done", s.problem ?? s.refused);
    const by = Object.fromEntries(s.attempts.map((a) => [a.shape, a]));
    assert.equal(by["double-submit"].verdict, "broke");
    assert.equal(by["double-submit"].note, "One go made 2 “Watch check”.");
    // The happy path's own row is on the screen too: only the two this go made are outlined, one under the other.
    const made = by["double-submit"].made!;
    assert.equal(made?.length, 2, "the two rows one go made");
    assert.ok(made[0].y < made[1].y && made[0].height > 0);
    assert.equal(by["reload-midway"].verdict, "held");
    assert.equal(by["long-input"].verdict, "held");
    assert.equal(by["awkward-input"].verdict, "held");
    // Kept: the broke one's 2× still and its live screenshot; nothing of what held; no scratch left.
    const kept = path.join(vandalRoot(outRoot, "shop"), s.run);
    assert.ok(by["double-submit"].width! >= 2560, "the screenshot is at 2×");
    assert.ok(by["double-submit"].live!.frames.length > 3);
    // The brackets sit on the control the try used, on the screen they are drawn on: the Place order button.
    const pr = by["double-submit"].press!;
    assert.ok(pr, "the press is bracketed");
    {
      const { chromium } = await import("playwright");
      const b = await chromium.launch();
      try {
        const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
        await p.goto(`http://127.0.0.1:${port}`);
        const bb = (await p.locator("#place").boundingBox())!;
        const near = (a: number, e: number) => Math.abs(a - e) < 0.01;
        assert.ok(near(pr.x, bb.x / 1280) && near(pr.y, bb.y / 800) && near(pr.width, bb.width / 1280), `on #place: ${JSON.stringify(pr)} vs ${JSON.stringify(bb)}`);
      } finally { await b.close(); }
    }
    assert.deepEqual(fs.readdirSync(kept).filter((f) => !/^(receipt|share)/.test(f)), ["01-double-submit"]);
    assert.ok(fs.existsSync(path.join(kept, "receipt.txt")));
    assert.equal(fs.existsSync(path.join(outRoot, ".vandal")), false);
    assert.equal(fs.existsSync(path.join(outRoot, "watch")), false, "no sessions left behind");
    assert.match(fs.readFileSync(path.join(kept, "receipt.txt"), "utf8"), /TOTAL DAMAGE: 1 thing broke\./);
    // Every share design, at X's size and the portrait size.
    const size = (f: string) => { const b = fs.readFileSync(path.join(kept, f)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
    for (const design of SHARE_DESIGNS) {
      assert.deepEqual(size(`share-${design}-landscape.png`), [1200, 675], design);
      assert.deepEqual(size(`share-${design}-portrait.png`), [1080, 1350], design);
    }
    // Masks kept: in the kept screenshot (the one the share image uses) the masked secret is blurred past
    // reading, while the same black text left unmasked is still black.
    const { chromium } = await import("playwright");
    const b = await chromium.launch();
    try {
      const p = await b.newPage();
      const still = fs.readFileSync(path.join(vandalRoot(outRoot, "shop"), by["double-submit"].still!)).toString("base64");
      // As a string: the test runner rewrites named functions in a way the page cannot run.
      const darkest = await p.evaluate(`(async () => {
        const img = new Image(); img.src = "data:image/png;base64,${still}"; await img.decode();
        const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
        const x = c.getContext("2d"); x.drawImage(img, 0, 0);
        const range = (sx, sy, w, h) => { const d = x.getImageData(sx, sy, w, h).data; let lo = 255, hi = 0; for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; lo = Math.min(lo, v); hi = Math.max(hi, v); } return [lo, hi]; };
        // The secret's box is 840 × 140 device pixels from the top left; its right half holds no label of the mask's.
        return { secret: range(320, 10, 480, 110), control: range(${by["double-submit"].width!} - 820, 10, 780, 110) };
      })()`) as { secret: [number, number]; control: [number, number] };
      assert.ok(darkest.control[0] < 60 && darkest.control[1] > 230, `the unmasked text is black on white (${darkest.control})`);
      assert.ok(darkest.secret[1] - darkest.secret[0] < 40, `the masked text is covered: one flat fill, no letters on paper (${darkest.secret})`);
    } finally { await b.close(); }
  } finally { server.close(); }
});

test("Vandal is offered only where it can bend something, and a run that tries nothing says so plainly", async () => {
  const { root, j } = workspace();
  fs.writeFileSync(path.join(root, "watch", "shop", "project.json"), JSON.stringify({ name: "Shop" }));
  const server = http.createServer((_q, r) => { r.writeHead(200, { "content-type": "text/html" }); r.end("<h1>Team</h1><p>Ada, Ben</p>"); });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => ok()));
  const port = (server.address() as { port: number }).port;
  try {
    j("check-the-team", `export const title = "Check the team page";\nexport const url = "http://127.0.0.1:${port}";\nexport default async function (page, w) { await w.step("Open the team", "Ada is there"); await page.goto(url); await w.result(await page.getByText("Ada").first().isVisible(), "Ada"); }\n`);
    // Every test only looks: nothing to bend, so the project screen does not offer it.
    assert.equal(canBend(root, "shop"), false);
    const outRoot = path.join(root, "outputs");
    const s = await letLoose({ root, outRoot, project: "shop", ui: false });
    assert.equal(s.phase, "refused");
    assert.equal(s.nothing, true);
    assert.equal(s.refused, "Every test in Shop only looks, so there's nothing to break.");
    assert.equal(s.attempts.length, 0);
    // No receipt, so no damage total.
    assert.equal(s.receipt, undefined);
    const V = vandalPage();
    const M = V.model({ project: "shop", state: s });
    assert.equal(M.headline, "Nothing for Vandal to try.");
    const h = V.view(M);
    assert.doesNotMatch(h, /TOTAL DAMAGE|Tried 0|Let Vandal loose again/);
    assert.match(h, /Every test in Shop only looks, so there's nothing to break\./);
    assert.equal((h.match(/only looks/g) || []).length, 1, "said once");
    assert.match(describeState(s).join("\n"), /^Vandal tried nothing: Every test in Shop only looks/);
    // A test that types into a field, or changes data, is something to bend.
    j("add-a-note", `export const url = "http://127.0.0.1:${port}";\nexport default async function (page) { await page.fill("#n", "Hi"); }\n`);
    assert.equal(canBend(root, "shop"), true);
  } finally { server.close(); }
  // The project screen asks before it offers.
  const html = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "ui", "watch.html"), "utf8");
  assert.match(html.split("\n").find((l) => l.includes('href="/watch/vandal"'))!, /HS\.vandalCan\[J\.project\] === true/);
});

test("the project screen offers Vandal only when nothing needs you", () => {
  const html = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "ui", "watch.html"), "utf8");
  const line = html.split("\n").find((l) => l.includes('href="/watch/vandal"'));
  assert.ok(line, "the quiet link is on the project screen");
  assert.match(line!, /!need\b/, "while something is broken or different, fixing it is the one next move");
});

test("the same finding on two tests is said once: the second card says it is the same, its own test under it", () => {
  const early = "Every press went through before the page was ready: check nothing went early.";
  const st = stateOf([
    attempt(1, "impatient", "look", { journey: "undo-a-capture", title: "Undo a capture", note: early }),
    attempt(2, "impatient", "look", { journey: "search-the-board", title: "Search the board", note: early }),
  ]);
  const V = vandalPage();
  const html = V.view(V.model({ project: "shop", state: st, receipt: receiptView(st) }));
  const heads = [...html.matchAll(/<h3 class="vd-card-h">([^<]*)<\/h3>/g)].map((m) => m[1]);
  assert.deepEqual(heads, [early, "The same, in another test."]);
  assert.match(html, /The same, in another test\.<\/h3>[^]*?<p class="rt-label vd-test">Search the board<\/p>/, "the second card still names its test");
});
