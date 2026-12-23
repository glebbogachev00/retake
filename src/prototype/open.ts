/**
 * `retake watch prototype <file>`: opens the screen in a browser for the
 * person, with the switcher over it and Watch's guide card ("Try it
 * yourself", src/watch/guide.ts) under it. Nothing is recorded.
 *
 * Every note typed on the card is kept with the version it was written on,
 * the page and a picture, in a Watch session folder; when the browser is
 * closed they go to the agent together, as one fix request on Watch's queue
 * (fix-request.md, fix-queue.jsonl), the way a test tried by hand sends its notes.
 */
import fs from "node:fs";
import path from "node:path";
import type { Page } from "playwright";
import { launchChromium } from "../browser-home.js";
import { startGuide } from "../watch/guide.js";
import { appendFlag, readFlagsIn, safeId, sessionId, writeFixRequest, writeMeta, writeSteps, type StepRecord } from "../watch/session.js";
import { switcherScript } from "./switcher.js";
import { cardFor, doneWords, openingCard, switchLogic, versionLabel, type Prototype, type VersionId } from "./versions.js";

export type PrototypeResult = { dir: string; notes: number; request: string | null };

/** The session folder's steps: one per version, so each note names the version it was written on. */
export function versionSteps(p: Prototype, at: string, url: string): StepRecord[] {
  return p.versions.map((v, i) => ({
    n: i + 1, scenario: p.screen, intent: versionLabel(v), expect: v.idea, result: null, note: "",
    startedAt: at, endedAt: null, t: 0, tEnd: null, url, screenshot: null,
  }));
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
  let shown = ids[0] as VersionId;
  // Until the first switch the card says what this is and what to do here; then what each version changes.
  let opening = true;
  let pressedDone: (() => void) | null = null;

  // A window the person uses: it follows the size they give it.
  // Ctrl-C is ours, not Playwright's: the notes already written still go to the agent before it exits.
  const browser = await launchChromium({ headless: process.env.RETAKE_PROTOTYPE_HEADLESS === "1", args: ["--window-size=1440,960"], handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false });
  const context = await browser.newContext({ viewport: process.env.RETAKE_PROTOTYPE_HEADLESS === "1" ? { width: 1440, height: 900 } : null });
  const page: Page = await context.newPage();
  let guide: Awaited<ReturnType<typeof startGuide>> | null = null;
  const show = async (v: VersionId) => {
    if (v !== shown) opening = false;
    shown = v;
    await guide?.look(opening ? openingCard(p, v) : cardFor(p, v)).catch(() => {});
  };
  await page.exposeBinding("__retakeProtoAct", (_src, kind: string, arg: unknown) => {
    // The switcher says which version is shown: on every switch, and as each page loads.
    if (kind === "version") void show(L.pick(arg, ids) as VersionId);
    // Done: the same end as closing the window.
    if (kind === "done") pressedDone?.();
  });
  await context.addInitScript(switcherScript(p));
  // Opened before the guide takes over the page's actions: opening it is Retake's part.
  await page.goto(p.url, { waitUntil: "domcontentloaded" });
  const t0 = Date.now();
  guide = await startGuide(page, {
    onNote: async (note) => {
      const step = ids.indexOf(shown) + 1;
      let shot: string | null = null;
      // The picture is the version as the person sees it, without Retake's card or switcher on it.
      const hide = (on: boolean) => page.evaluate((h) => { for (const el of document.querySelectorAll<HTMLElement>('[data-retake="guide"], [data-retake="prototype"]')) el.style.visibility = h ? "hidden" : ""; }, on).catch(() => {});
      try {
        await hide(true);
        const rel = `shots/note-${Date.now()}.jpg`;
        fs.mkdirSync(path.join(dir, "shots"), { recursive: true });
        fs.writeFileSync(path.join(dir, rel), await page.screenshot({ type: "jpeg", quality: 75, timeout: 5000 }));
        shot = rel;
      } catch { /* the note still goes, without a picture */ }
      await hide(false);
      appendFlag(dir, { kind: "note", step, time: (Date.now() - t0) / 1000, at: new Date().toISOString(), note, screenshot: shot, url: page.url(), source: "prototype" });
    },
  });
  await show(L.pick(await page.evaluate((k) => { try { return localStorage.getItem(k); } catch { return null; } }, "retake.version").catch(() => null), ids) as VersionId);
  o.onOpen?.(page);

  // Until the person closes the window (or stops the command).
  await new Promise<void>((done) => {
    pressedDone = () => {
      // The last moment says what happened, then the window goes.
      const words = doneWords(readFlagsIn(dir).length);
      void page.evaluate((w) => (window as unknown as { __retakeSwitcher?: { finish(x: string): void } }).__retakeSwitcher?.finish(w), words)
        .catch(() => {}).then(() => setTimeout(done, Number(process.env.RETAKE_PROTOTYPE_DONE_MS ?? 1800)));
    };
    page.once("close", () => done());
    browser.once("disconnected", () => done());
    for (const sig of ["SIGINT", "SIGTERM"] as const) process.once(sig, () => done());
  });
  await browser.close().catch(() => {});
  writeMeta(dir, { id, title: `${p.screen} · versions`, startedAt: now.toISOString(), endedAt: new Date().toISOString(), video: null });
  const notes = readFlagsIn(dir).length;
  // No notes, nothing kept: trying versions leaves no empty session in the list.
  if (!notes) { fs.rmSync(dir, { recursive: true, force: true }); return { dir, notes, request: null }; }
  const sent = writeFixRequest(dir);
  if (sent) log(`  ${sent.notes} note${sent.notes === 1 ? "" : "s"} went to your agent: ${sent.md}`);
  return { dir, notes, request: sent?.name ?? null };
}
