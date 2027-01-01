/**
 * `retake watch prototype <file>`: opens the screen in a browser for the
 * person, with Retake's bar and stepper over it (src/prototype/switcher.ts): the
 * versions, what the shown one changes and what to try, notes, and Done.
 * Nothing is recorded.
 *
 * Every note typed in the bar is kept with the version it was written on,
 * the page and a picture, in a Watch session folder; when the browser is
 * closed they go to the agent together, as one fix request on Watch's queue
 * (fix-request.md, fix-queue.jsonl), the way a test tried by hand sends its notes.
 */
import fs from "node:fs";
import path from "node:path";
import type { Page } from "playwright";
import { TRY_WINDOWS, launchChromium } from "../browser-home.js";
import { appendFlag, readFlagsIn, safeId, sessionId, writeFixRequest, writeMeta, writeSteps, type StepRecord } from "../watch/session.js";
import { switcherScript } from "./switcher.js";
import { appendTaste, tasteEntry } from "./taste.js";
import { doneWords, switchLogic, versionLabel, type Prototype, type VersionId } from "./versions.js";

export type PrototypeResult = { dir: string; notes: number; request: string | null; kept: VersionId | null; taste: string | null };

/** The session folder's steps: one per version, so each note names the version it was written on. */
export function versionSteps(p: Prototype, at: string, url: string): StepRecord[] {
  return p.versions.map((v, i) => ({
    n: i + 1, scenario: p.screen, intent: versionLabel(v), expect: v.idea, result: null, note: "",
    startedAt: at, endedAt: null, t: 0, tEnd: null, url, screenshot: null,
  }));
}

/**
 * A review made in the window's Prototype tab, recorded the way a try in its own window ends: the pick and the
 * notes into taste.md (one entry, its round named), and the notes, each with its version, to the agent as one
 * Watch fix request. Nothing is recorded when there is neither.
 */
export function recordReview(o: { root: string; out: string; prototype: Prototype; kept: VersionId | null; notes: { version: VersionId; words: string }[]; at?: Date }): { taste: string | null; request: string | null } {
  const p = o.prototype, now = o.at ?? new Date();
  const entry = tasteEntry(p, { at: now, kept: o.kept, notes: o.notes });
  const taste = entry ? appendTaste(o.root, entry) : null;
  if (!o.notes.length) return { taste, request: null };
  const watchRoot = path.join(o.out, "watch");
  fs.mkdirSync(watchRoot, { recursive: true });
  const id = sessionId(`${p.screen} prototype`, now, (x) => !safeId(x) || fs.existsSync(path.join(watchRoot, x)));
  const dir = path.join(watchRoot, id);
  fs.mkdirSync(dir, { recursive: true });
  writeMeta(dir, { id, title: `${p.screen} · versions`, startedAt: now.toISOString(), endedAt: new Date().toISOString(), video: null });
  writeSteps(dir, versionSteps(p, now.toISOString(), p.url));
  const ids = p.versions.map((v) => v.id);
  for (const n of o.notes) appendFlag(dir, { kind: "note", step: Math.max(1, ids.indexOf(n.version) + 1), time: 0, at: new Date().toISOString(), note: n.words, screenshot: null, url: p.url, source: "prototype" });
  const sent = writeFixRequest(dir);
  return { taste, request: sent?.name ?? null };
}

export async function openPrototype(o: { root: string; out: string; prototype: Prototype; log?: (l: string) => void; onOpen?: (page: Page) => void }): Promise<PrototypeResult> {
  const p = o.prototype;
  const log = o.log ?? (() => {});
  const watchRoot = path.join(o.out, "watch");
  fs.mkdirSync(watchRoot, { recursive: true });
  const now = new Date();
  const id = sessionId(`${p.screen} prototype`, now, (x) => !safeId(x) || fs.existsSync(path.join(watchRoot, x)));
  const dir = path.join(watchRoot, id);
  fs.mkdirSync(dir, { recursive: true });
  writeMeta(dir, { id, title: `${p.screen} · versions`, startedAt: now.toISOString(), endedAt: null, video: null });
  writeSteps(dir, versionSteps(p, now.toISOString(), p.url));

  const ids = p.versions.map((v) => v.id);
  const L = switchLogic();
  let shown: VersionId = ids[0];
  let pressedDone: (() => void) | null = null;
  // The version they kept, when they pressed Keep this one: a pick for the taste file, nothing more.
  let kept: VersionId | null = null;
  // Notes are kept one after another, each with its picture; Done waits for the last one.
  let keeping: Promise<unknown> = Promise.resolve();

  // A window the person uses: it follows the size they give it.
  // Ctrl-C is ours, not Playwright's: the notes already written still go to the agent before it exits.
  const browser = await launchChromium({ headless: process.env.RETAKE_PROTOTYPE_HEADLESS === "1", args: ["--window-size=1440,960"], handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false }, { what: TRY_WINDOWS.versions });
  const context = await browser.newContext({ viewport: process.env.RETAKE_PROTOTYPE_HEADLESS === "1" ? { width: 1440, height: 900 } : null });
  const page: Page = await context.newPage();
  const t0 = Date.now();
  const keepNote = async (note: string) => {
    const step = ids.indexOf(shown) + 1;
    let shot: string | null = null;
    // The picture is the version as the person sees it, without Retake's bar or stepper on it.
    const hide = (on: boolean) => page.evaluate((h) => { for (const el of document.querySelectorAll<HTMLElement>('[data-retake="prototype"]')) el.style.visibility = h ? "hidden" : ""; }, on).catch(() => {});
    try {
      await hide(true);
      const rel = `shots/note-${Date.now()}.jpg`;
      fs.mkdirSync(path.join(dir, "shots"), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), await page.screenshot({ type: "jpeg", quality: 75, timeout: 5000 }));
      shot = rel;
    } catch { /* the note still goes, without a picture */ }
    await hide(false);
    appendFlag(dir, { kind: "note", step, time: (Date.now() - t0) / 1000, at: new Date().toISOString(), note, screenshot: shot, url: page.url(), source: "prototype" });
  };
  await page.exposeBinding("__retakeProtoAct", (_src, kind: string, arg: unknown) => {
    // The stepper says which version is shown: on every switch, and as each page loads.
    if (kind === "version") shown = L.pick(arg, ids);
    // A note, on the version shown. The person's words: kept as data, never run.
    if (kind === "note" && typeof arg === "string" && arg.trim()) keeping = keeping.then(() => keepNote(arg.slice(0, 2000))).catch(() => {});
    // Keep this one: the version shown. It ends nothing and changes no code.
    if (kind === "keep") kept = L.pick(arg, ids) === arg ? String(arg) : kept;
    // Done: the same end as closing the window.
    if (kind === "done") pressedDone?.();
  });
  // Opened on one version (the Prototype tab's picture of it): that version from the first paint; anything else, Current.
  const start = process.env.RETAKE_PROTOTYPE_START?.trim();
  if (start && start !== "current" && ids.includes(start)) {
    await context.addInitScript(({ key, id }) => { try { if (!sessionStorage.getItem("retake.started")) { localStorage.setItem(key, id); sessionStorage.setItem("retake.started", "1"); } } catch { /* no storage */ } }, { key: "retake.version", id: start });
    shown = start;
  }
  await context.addInitScript(switcherScript(p));
  await page.goto(p.url, { waitUntil: "domcontentloaded" });
  o.onOpen?.(page);

  // Until the person closes the window (or stops the command).
  await new Promise<void>((done) => {
    pressedDone = () => void keeping.then(() => {
      // The last moment says what happened, then the window goes.
      const words = doneWords(readFlagsIn(dir).length, kept ? versionLabel(p.versions.find((v) => v.id === kept)!) : null);
      return page.evaluate((w) => (window as unknown as { __retakeSwitcher?: { finish(x: string): void } }).__retakeSwitcher?.finish(w), words)
        .catch(() => {}).then(() => { setTimeout(done, Number(process.env.RETAKE_PROTOTYPE_DONE_MS ?? 1800)); });
    });
    page.once("close", () => done());
    browser.once("disconnected", () => done());
    for (const sig of ["SIGINT", "SIGTERM"] as const) process.once(sig, () => done());
  });
  await keeping;
  await browser.close().catch(() => {});
  writeMeta(dir, { id, title: `${p.screen} · versions`, startedAt: now.toISOString(), endedAt: new Date().toISOString(), video: null });
  const flags = readFlagsIn(dir);
  const notes = flags.length;
  // Taste memory: their notes, word for word, each with its version, and what they kept.
  const entry = tasteEntry(p, { at: now, kept, notes: flags.map((f) => ({ version: ids[(f.step ?? 1) - 1] ?? ids[0], words: f.note })) });
  const taste = entry ? appendTaste(o.root, entry) : null;
  if (taste) log(`  What you noted${kept ? " and kept" : ""} is in ${taste}, for your agents to build by.`);
  // No notes: trying versions leaves no empty session in the list.
  if (!notes) { fs.rmSync(dir, { recursive: true, force: true }); return { dir, notes, request: null, kept, taste }; }
  const sent = writeFixRequest(dir);
  if (sent) log(`  ${sent.notes} note${sent.notes === 1 ? "" : "s"} went to your agent: ${sent.md}`);
  return { dir, notes, request: sent?.name ?? null, kept, taste };
}
