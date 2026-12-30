/**
 * The taste agent: a screen an AI made, reshaped to the person's taste.
 *
 * Taste memory (`taste.md`, written by Retake from the person's Prototype picks and notes, in their words) says what
 * they call good. This turns it into action: the screen's picture and its HTML go to the model with that file and the
 * workspace's design rules (`watch/design.md`, the file Watch's spotting reads), and come back reshaped, with a short
 * list of what changed and the line of theirs each change came from, quoted. A quote that is not in either file, word
 * for word, is said to be from no line of theirs: nothing is credited to them that they did not write.
 *
 * The model is the person's own signed-in `claude` CLI (`claude -p --output-format json --model opus`), isolated from
 * their own agent instructions so only the taste and the rules shape the screen. Never an API key.
 */
import fs from "node:fs";
import path from "node:path";
import type { Browser } from "playwright";
import { launchChromium } from "../browser-home.js";
import { claudeProvider } from "../describe.js";
import { tasteFile } from "../prototype/taste.js";
import { rulesText } from "../watch/spotted.js";
import { askAsync } from "./judge.js";

/** One question to the model, with pictures it may read: text back. Injected in tests. */
export type Ask = (prompt: string, images: string[]) => Promise<string>;

/** The model the taste agent uses: the signed-in claude CLI, Opus, isolated. Null when claude is not installed. */
export function claudeAsk(model = "opus"): Ask | null {
  const p = claudeProvider(model);
  if (!p) return null;
  // One more try after a pause when the CLI stops short: a busy moment should not end a whole round.
  return async (prompt, images) => {
    try { return await askAsync(p, prompt, images, 900_000, { json: true, isolated: true }); }
    catch { await new Promise((ok) => setTimeout(ok, 20_000)); return askAsync(p, prompt, images, 900_000, { json: true, isolated: true }); }
  };
}

// `picks`: what their choices in the taste score said, screen by screen (taste-score.ts, picksText), when there are any.
export type Taste = { taste: string | null; tasteFile: string; rules: string | null; rulesFile: string | null; picks?: string | null };

/** The workspace's taste.md and its design rules (watch/<project>/design.md, else watch/design.md), as written. */
export function readTaste(root: string, projectFolder: string | null = null): Taste {
  const f = tasteFile(root);
  let taste: string | null = null;
  try { taste = fs.readFileSync(f, "utf8"); } catch { /* none yet */ }
  const r = rulesText(root, projectFolder);
  return { taste, tasteFile: f, rules: r?.text ?? null, rulesFile: r?.file ?? null };
}

/** What changed, and the line it came from: taste.md, the rules, or none of theirs (the quote was not found). */
export type Change = { what: string; quote: string | null; from: "taste" | "rules" | null };

export function shapePrompt(t: Taste, html: string, problem?: string): string {
  const block = (name: string, text: string | null) => text ? `${name}\n<<<\n${text.trim()}\n>>>\n` : `${name}\n(none)\n`;
  return [
    "You are a taste agent. An AI made the screen below. Reshape it so that it fits one person's taste.",
    "",
    "Their taste is in two parts:",
    "- TASTE: what they called good and bad, in their own words, while choosing between versions of screens. Much of it is about other screens: carry over what it says about how a screen should look, read and work, never those screens' particular features.",
    "- RULES: the design rules they wrote for everything they make. Anything under a heading that says \"Not yet decided\" is not a rule: never act on it.",
    "- PICKS: what they chose when shown an original screen beside a version you shaped, with or without words. Where they kept the original, the changes your version made there lost: don't make those changes again, on that screen or one like it, whatever line seems to allow them. Where they kept your version, its changes worked. PICKS outrank TASTE and RULES, because they are what the person did.",
    "",
    "How to shape it:",
    "1. Look at the screenshot first (the screen as it renders at 1440 wide), then read its HTML.",
    "2. Make the changes their taste asks for, and only those. Every change comes from a line of TASTE or RULES, and you name that line.",
    "3. Keep what the screen is for: the same task, the content and data a person needs for it, every control needed to do it, and a way out. Add no features, explanations, badges, counters or decoration. Removing something is a change too and needs its line.",
    "4. Keep the screen's own look (its colours, type and brand) unless a line asks for something else. Never bring in another product's look.",
    "5. The result must be clearer and more pleasant to use than the original, never emptier for its own sake: sense before cool. Where applying a line would make this screen worse, don't apply it. When you take things away, rebalance what is left, so no area is left standing empty with nothing to do. Every text shows whole: nothing cut off, ellipsed or pushed onto a line it did not need.",
    "6. Apply a line only to the kind of screen it is about. Some lines are about one kind of tool (a guided try of a demo, a book being read, music playing): never carry them to a screen they are not about. A real sign-in never fills in anyone's password.",
    "7. A line that allows something (an exception, something that may happen) is never a reason to add it. Add no motion, animation or sound.",
    "8. One self-contained HTML file: inline CSS and JS only, no request to anything outside the file (no web fonts, images, icons or scripts from the web; inline SVG is fine). Everything that worked still works: buttons, fields, any script the screen had.",
    ...(problem ? ["", `Your last answer had a problem: ${problem} Do it again, fixing that.`] : []),
    "",
    "Answer in exactly two parts and nothing else:",
    "```json",
    "{\"changes\":[{\"what\":\"<what you changed, one short plain sentence>\",\"quote\":\"<the words of the line it came from, copied exactly, 4 to 25 words>\"}]}",
    "```",
    "```html",
    "<!DOCTYPE html>",
    "…the whole reshaped screen…",
    "```",
    "",
    block("TASTE (taste.md)", t.taste),
    block("RULES (design.md)", t.rules),
    block("PICKS (the taste score)", t.picks ?? null),
    block("THE SCREEN'S HTML", html),
  ].join("\n");
}

/** The two parts of the model's answer, or null when either is missing. */
export function parseShaped(answer: string): { html: string; changes: { what: string; quote: string }[] } | null {
  const h = answer.indexOf("```html");
  if (h < 0) return null;
  const rest = answer.slice(h + "```html".length);
  const end = rest.lastIndexOf("```");
  const html = (end >= 0 ? rest.slice(0, end) : rest).trim();
  if (!/^<!doctype html|^<html/i.test(html)) return null;
  const j = /```json\s*([\s\S]*?)```/.exec(answer.slice(0, h));
  let changes: { what: string; quote: string }[] = [];
  try {
    const v = JSON.parse(j?.[1] ?? "") as { changes?: unknown };
    if (Array.isArray(v.changes)) changes = v.changes.filter((c): c is { what: string; quote: string } => !!c && typeof (c as { what?: unknown }).what === "string").map((c) => ({ what: c.what.trim(), quote: String(c.quote ?? "").trim() }));
  } catch { return null; }
  return { html, changes };
}

const norm = (s: string) => s.toLowerCase().replace(/[’‘`]/g, "'").replace(/[“”]/g, "\"").replace(/\*\*/g, "").replace(/\s+/g, " ").trim();

/** Where each quote is, word for word (case, curly quotes, emphasis and line breaks aside; an ellipsis may join
    parts of one line): taste.md first, then the rules. A quote found in neither is from no line of theirs. */
export function checkQuotes(changes: { what: string; quote: string }[], t: Taste): Change[] {
  // A change that rests on their picks quotes the picks: that counts as their taste.
  const taste = norm([t.taste ?? "", t.picks ?? ""].join("\n")), rules = norm(t.rules ?? "");
  return changes.map((c) => {
    const q = c.quote.replace(/^["“”'‘’\s]+|["“”'‘’\s.]+$/g, "");
    const parts = q.split(/…|\.\.\./).map(norm).filter((p) => p.length >= 3);
    const isIn = (text: string) => parts.length > 0 && parts.every((p) => text.includes(p));
    const from = isIn(taste) ? "taste" : isIn(rules) ? "rules" : null;
    return { what: c.what, quote: from ? q : null, from };
  });
}

/** What a screen looked like: how much text, how many controls, how tall, what its script threw, which texts are
    cut off (clipped or ellipsed), and how many lines each short text takes. Texts are keyed by their words. */
export type Shot = { text: number; controls: number; height: number; errors: string[]; clipped: string[]; lines: Record<string, number> };

const OFFLINE = /^(file|data|blob|about):/;

/** Pictures are taken whole, up to this height (CSS pixels), the same for every screen. */
export const MAX_HEIGHT = 6000;

// A string, not a function: tsx's keepNames would inject a helper that does not exist in the page.
const MEASURE = `(() => {
  const key = (el) => (el.textContent || "").replace(/\\s+/g, " ").trim();
  const shown = (el, r) => { const cs = getComputedStyle(el); return r.width > 2 && r.height > 2 && cs.visibility !== "hidden" && Number(cs.opacity) > 0; };
  const cuts = (v) => v === "hidden" || v === "clip";
  const clipped = [], lines = {};
  const all = Array.from(document.body ? document.body.querySelectorAll("*") : []).slice(0, 4000);
  for (const el of all) {
    if (el.closest("script, style, svg, noscript, template")) continue;
    const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    const k = key(el);
    if (!k || k.length > 80) continue;
    const r = el.getBoundingClientRect();
    if (!shown(el, r)) continue;
    const cs = getComputedStyle(el);
    // An ellipsis shows the moment the words are even a pixel wider than their box, so measure the words themselves.
    const words = document.createRange();
    words.selectNodeContents(el);
    const inner = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    let cut = (cuts(cs.overflowX) || cs.textOverflow === "ellipsis") && (el.scrollWidth > el.clientWidth || words.getBoundingClientRect().width > inner + 0.5)
      || (cuts(cs.overflowY) || cs.webkitLineClamp !== "none" && cs.webkitLineClamp) && el.scrollHeight > el.clientHeight + 1;
    for (let a = el.parentElement, i = 0; !cut && a && a !== document.body && i < 5; a = a.parentElement, i++) {
      const ac = getComputedStyle(a);
      if (!cuts(ac.overflowX) && !cuts(ac.overflowY)) continue;
      const ar = a.getBoundingClientRect();
      if (cuts(ac.overflowX) && (r.right > ar.right + 1 || r.left < ar.left - 1)) cut = true;
      if (cuts(ac.overflowY) && (r.bottom > ar.bottom + 1 || r.top < ar.top - 1) && r.height < ar.height) cut = true;
    }
    if (cut) clipped.push(k);
    // Lines, for a short text laid out inline only (a block inside it makes lines of its own).
    if (k.length <= 60 && !Array.from(el.querySelectorAll("*")).some((d) => !/^inline|^none|^contents/.test(getComputedStyle(d).display))) {
      const range = document.createRange();
      range.selectNodeContents(el);
      const tops = new Set(Array.from(range.getClientRects()).filter((x) => x.width > 1 && x.height > 1).map((x) => Math.round(x.top / 6)));
      lines[k] = Math.max(lines[k] || 0, tops.size);
    }
  }
  return { text: (document.body?.innerText || "").trim().length,
    controls: document.querySelectorAll("button, a[href], input, select, textarea, [role=button]").length,
    height: document.documentElement.scrollHeight, clipped: Array.from(new Set(clipped)), lines };
})()`;

/** A whole-page picture of a screen at 1440 wide (up to MAX_HEIGHT tall), with what it measured. `offline`: nothing
    outside the file loads. `scale`: device pixels per CSS pixel (2 for pictures a person reads; the model gets 1). */
export async function shoot(browser: Browser, target: string, png: string, o: { offline: boolean; scale?: number }): Promise<Shot> {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: o.scale ?? 1 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e.message).split("\n")[0].slice(0, 160)));
  try {
    if (o.offline) await page.route("**/*", (r) => OFFLINE.test(r.request().url()) ? r.continue() : r.abort());
    await page.goto(/^https?:|^file:/.test(target) ? target : `file://${path.resolve(target)}`, { waitUntil: "load", timeout: 30_000 });
    await page.waitForTimeout(400);
    const s = await page.evaluate(MEASURE) as Omit<Shot, "errors">;
    fs.mkdirSync(path.dirname(png), { recursive: true });
    await page.screenshot({ path: png, fullPage: true, ...(s.height > MAX_HEIGHT ? { clip: { x: 0, y: 0, width: 1440, height: MAX_HEIGHT } } : {}) });
    return { ...s, errors };
  } finally { await page.close(); }
}

const few = (xs: string[]) => xs.slice(0, 5).map((x) => `“${x.length > 50 ? x.slice(0, 50) + "…" : x}”`).join(", ");

/** Why a shaped screen is not fit to show, or null: blank, its controls gone, its script throwing, or text the
    shaping cut off or pushed onto a second line (measured against the same text on the screen before). */
export function brokenWhy(before: Shot, after: Shot): string | null {
  if (after.text < 40) return "the screen came out blank or nearly blank.";
  if (before.controls > 0 && after.controls === 0) return "every control of the screen is gone, so nobody can use it.";
  if (after.text < before.text * 0.25) return "most of the screen's content is gone; keep what a person needs for its task.";
  const thrown = after.errors.filter((e) => !before.errors.includes(e));
  if (thrown.length) return `its script throws (${thrown[0]}), so part of the screen does not work.`;
  const cut = after.clipped.filter((k) => !before.clipped.includes(k));
  // A text that fitted on one line and now takes two; or a new short label the shaping made that it cannot fit.
  const wrapped = Object.keys(after.lines).filter((k) => after.lines[k] > 1 && (before.lines[k] === 1 || !(k in before.lines) && k.length <= 40));
  const said = [cut.length ? `these texts are now cut off or clipped: ${few(cut)}` : "", wrapped.length ? `these texts now wrap onto a second line where they fitted on one: ${few(wrapped)}` : ""].filter(Boolean);
  return said.length ? `${said.join("; and ")}. Lay them out so every text shows whole, on the line it had.` : null;
}

export type Shaped = { html: string; changes: Change[]; shot: Shot; tries: number };

/**
 * Shape one screen's HTML. `picture`: its screenshot, which the model reads. The result is rendered (offline) to
 * `afterPng` and checked; a blank, unusable or cut-off result is asked for again (up to three tries), with what was
 * wrong, then refused.
 */
export async function shapeHtml(o: { html: string; picture: string; before: Shot; afterFile: string; afterPng: string; afterScale?: number; taste: Taste; ask: Ask; browser: Browser }): Promise<Shaped> {
  let problem: string | undefined;
  for (let tries = 1; tries <= 3; tries++) {
    const answer = await o.ask(shapePrompt(o.taste, o.html, problem), [o.picture]);
    const got = parseShaped(answer);
    if (!got) { problem = "it was not one ```json part followed by one ```html part holding the whole screen."; continue; }
    fs.mkdirSync(path.dirname(o.afterFile), { recursive: true });
    fs.writeFileSync(o.afterFile, got.html);
    const shot = await shoot(o.browser, o.afterFile, o.afterPng, { offline: true, scale: o.afterScale });
    const broken = brokenWhy(o.before, shot);
    if (broken) { problem = broken; continue; }
    return { html: got.html, changes: checkQuotes(got.changes, o.taste), shot, tries };
  }
  throw new Error(`the screen could not be shaped: ${problem}`);
}

export type ShapeResult = { input: string; shaped: string; before: string; after: string; changes: Change[]; taste: Taste };

/**
 * `retake taste shape <file.html|url>`: the shaped screen next to the input (`x.html` → `x.shaped.html`; a live
 * address → `outputs/taste/<name>.shaped.html`), its two pictures in `outputs/taste/<name>/`, and what changed.
 */
// `picks`: what their taste-score picks said (taste-score.ts, picksText); the caller reads it, so the two stay apart.
export async function shapeScreen(o: { root: string; out: string; input: string; ask?: Ask; projectFolder?: string | null; picks?: string | null }): Promise<ShapeResult> {
  const taste = { ...readTaste(o.root, o.projectFolder ?? null), picks: o.picks ?? null };
  if (!taste.taste && !taste.rules) throw new Error(`there is no taste here yet: ${tasteFile(o.root)} is written when you pick between versions of a screen with Retake Prototype`);
  const ask = o.ask ?? claudeAsk();
  if (!ask) throw new Error("shaping needs the claude CLI signed in on this machine (it uses your own subscription, never a key)");
  const isUrl = /^https?:\/\//i.test(o.input);
  const name = isUrl ? (new URL(o.input).host + new URL(o.input).pathname).replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "screen" : path.basename(o.input).replace(/\.html?$/i, "");
  const dir = path.join(o.out, "taste", name);
  const shaped = isUrl ? path.join(o.out, "taste", `${name}.shaped.html`) : path.join(path.dirname(path.resolve(o.input)), `${name}.shaped.html`);
  const before = path.join(dir, "before.png"), after = path.join(dir, "after.png");
  if (!isUrl && !fs.existsSync(o.input)) throw new Error(`no file at ${o.input}`);
  const browser = await launchChromium({ headless: true });
  try {
    const shot = await shoot(browser, isUrl ? o.input : path.resolve(o.input), before, { offline: !isUrl });
    let html: string;
    if (isUrl) {
      // The page as it rendered, with its own address as the base, so what it links to still resolves.
      const page = await browser.newPage();
      try { await page.goto(o.input, { waitUntil: "load", timeout: 30_000 }); html = await page.content(); } finally { await page.close(); }
      html = html.replace(/<head([^>]*)>/i, `<head$1><base href="${o.input.replace(/"/g, "&quot;")}">`);
    } else html = fs.readFileSync(o.input, "utf8");
    if (html.length > 250_000) throw new Error("the screen's HTML is over 250 KB, too big to reshape whole; shape one screen of it saved as a file");
    const r = await shapeHtml({ html, picture: before, before: shot, afterFile: shaped, afterPng: after, taste, ask, browser });
    return { input: o.input, shaped, before, after, changes: r.changes, taste };
  } finally { await browser.close(); }
}

/** What shaping did, in lines: where the shaped screen is, then each change and the line it came from. */
export function shapeReport(r: ShapeResult, rel: (f: string) => string = (f) => f): string[] {
  const used = [r.taste.taste ? rel(r.taste.tasteFile) : null, r.taste.rulesFile ? rel(r.taste.rulesFile) : null].filter(Boolean).join(" and ");
  const out = [`✓ Shaped with ${used}: ${rel(r.shaped)}`, `  Pictures: ${rel(r.before)} (before), ${rel(r.after)} (after)`];
  if (!r.changes.length) out.push("  It changed nothing it could name a line for.");
  for (const c of r.changes) out.push(`  - ${c.what}`, c.quote ? `    from ${c.from === "taste" ? "taste.md" : "the rules"}: “${c.quote}”` : "    (from no line of yours: the line it quoted is not in taste.md or the rules)");
  return out;
}
