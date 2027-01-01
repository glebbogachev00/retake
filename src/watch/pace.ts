/**
 * A person's pace for a watched page.
 *
 * Playwright acts the instant it is asked: a click lands before Watch's cursor
 * has glided there, and `fill` puts a whole value in at once, so the video
 * shows a page that jumps from one state to the next with nothing in between.
 * A test someone watches has to read as a flow: the cursor goes to the thing,
 * it is pressed, and text is typed where it is typed.
 *
 * Every Locator and Page action is a call on the page's Frame, so pacing the
 * Frame paces everything a journey does, with nothing to change in a journey.
 * Only pages handed to `humanPace` are paced; any other page in the process is
 * left exactly as Playwright made it.
 */
import type { Frame, Page } from "playwright";
import { AIM_SCRIPT } from "../cursor.js";

/** How long the cursor is given to arrive before a press (its glide is .45s), so the recording shows it get there. */
export const ARRIVE_MS = 560;
/** Time between keys, and the most a single value may take to type. */
export const KEY_MS = 45;
export const MAX_TYPE_MS = 1800;

/** The delay per key for a value of this length: steady, never endless. */
export function keyDelay(length: number): number {
  if (length <= 0) return 0;
  return Math.max(8, Math.min(KEY_MS, Math.floor(MAX_TYPE_MS / length)));
}

const paced = new WeakSet<Page>();
/** What a recording does the moment before each press, once the cursor is there: keep a still of the screen it
    is made on, and the time, on the video's clock, just before the action. */
const pressHooks = new WeakMap<Page, () => Promise<void>>();
export function onPress(page: Page, fn: () => Promise<void>): void { pressHooks.set(page, fn); }
let installed = false;

type Opts = { strict?: boolean; timeout?: number; force?: boolean; noWaitAfter?: boolean; [k: string]: unknown } | undefined;
type AnyFn = (this: Frame, ...a: any[]) => Promise<any>;   // eslint-disable-line @typescript-eslint/no-explicit-any

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** In the page: AIM_SCRIPT's point on an element as Playwright's `position` (from its padding box), or null at its centre. */
const AIM_POSITION = new Function(`return (el) => { const f = (${AIM_SCRIPT})(el); if (f[0] === 0.5 && f[1] === 0.5) return null;
  const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
  return { x: f[0] * r.width - parseFloat(cs.borderLeftWidth || "0"), y: f[1] * r.height - parseFloat(cs.borderTopWidth || "0") }; }`)() as (el: Element) => { x: number; y: number } | null;

/** Text fields a person types into. Anything else (dates, colours, files) is filled as before. */
const TYPED = new Set(["", "text", "email", "password", "search", "tel", "url", "number"]);

export function humanPace(page: Page): void {
  paced.add(page);
  if (installed) return;
  installed = true;

  const proto = Object.getPrototypeOf(page.mainFrame()) as Record<string, AnyFn>;
  const orig = {
    click: proto.click, dblclick: proto.dblclick, tap: proto.tap, check: proto.check, uncheck: proto.uncheck,
    setChecked: proto.setChecked, selectOption: proto.selectOption, fill: proto.fill, type: proto.type,
    hover: proto.hover, waitForSelector: proto.waitForSelector, inputValue: proto.inputValue,
  };
  const mine = (f: Frame) => { try { return paced.has(f.page()); } catch { return false; } };

  /** Where to press the element: near its lower right, where the drawn tip leaves its words readable (src/cursor.ts
      AIM_SCRIPT, which keeps only a point that reaches the element itself), as Playwright's `position` (from the
      element's padding box). Nothing (its centre, as before) when it cannot be worked out, or the caller chose. */
  const aimAt = async (f: Frame, selector: string, o: Opts): Promise<{ x: number; y: number } | undefined> => {
    if (o?.force || o?.position) return undefined;
    let h: Awaited<ReturnType<Frame["waitForSelector"]>> = null;
    try {
      h = await orig.waitForSelector.call(f, selector, { strict: o?.strict, state: "visible", timeout: Math.min(Number(o?.timeout ?? 5000) || 5000, 5000) });
      if (!h) return undefined;
      await h.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
      const pos = await h.evaluate(AIM_POSITION) as { x: number; y: number } | null;
      return pos && Number.isFinite(pos.x) && Number.isFinite(pos.y) ? pos : undefined;
    } catch { return undefined; }
    finally { await h?.dispose().catch(() => {}); }
  };

  /** Move the mouse onto the element (at `position`) and give the cursor time to get there. Never fails the action. */
  const arrive = async (f: Frame, selector: string, o: Opts, position?: { x: number; y: number }) => {
    if (o?.force) return;
    try {
      await orig.hover.call(f, selector, { strict: o?.strict, timeout: Math.min(Number(o?.timeout ?? 5000) || 5000, 5000), ...(position ? { position } : {}) });
      await sleep(ARRIVE_MS);
    } catch { /* the action itself will say what is wrong */ }
    try { await pressHooks.get(f.page())?.(); } catch { /* the press goes ahead without its still */ }
  };

  for (const name of ["click", "dblclick", "tap", "check", "uncheck"] as const) {
    const real = orig[name];
    if (!real) continue;
    proto[name] = async function (this: Frame, selector: string, o?: Opts) {
      if (!mine(this)) return real.call(this, selector, o);
      const position = await aimAt(this, selector, o);
      await arrive(this, selector, o, position ?? (o?.position as { x: number; y: number } | undefined));
      return real.call(this, selector, position ? { ...o, position } : o);
    };
  }
  for (const name of ["setChecked", "selectOption"] as const) {
    const real = orig[name];
    if (!real) continue;
    proto[name] = async function (this: Frame, selector: string, value: unknown, o?: Opts) {
      if (!mine(this)) return real.call(this, selector, value, o);
      // A checkbox is pressed where the arrow shows it; a list is chosen from, not pressed at a point.
      const position = name === "setChecked" ? await aimAt(this, selector, o) : undefined;
      await arrive(this, selector, o, position);
      return real.call(this, selector, value, position ? { ...o, position } : o);
    };
  }

  proto.fill = async function (this: Frame, selector: string, value: string, o?: Opts) {
    if (!mine(this) || typeof value !== "string" || !value || o?.force) return orig.fill.call(this, selector, value, o);
    let typed = false;
    try {
      const h = await orig.waitForSelector.call(this, selector, { strict: o?.strict, state: "visible", timeout: o?.timeout });
      const kind = h ? await h.evaluate((el: Element) => {
        if (el instanceof HTMLTextAreaElement) return el.readOnly || el.disabled ? null : "";
        if (el instanceof HTMLInputElement) return el.readOnly || el.disabled ? null : (el.getAttribute("type") ?? "").toLowerCase();
        return null;
      }) : null;
      await h?.dispose().catch(() => {});
      if (kind !== null && TYPED.has(kind)) {
        const position = await aimAt(this, selector, o);
        await arrive(this, selector, o, position);
        await orig.click.call(this, selector, { strict: o?.strict, timeout: o?.timeout, ...(position ? { position } : {}) });
        await orig.fill.call(this, selector, "", o);
        await orig.type.call(this, selector, value, { strict: o?.strict, timeout: o?.timeout, delay: keyDelay(value.length) });
        typed = true;
        // A field that formats what is typed gets the exact value; one whose page moved on
        // by itself (a code that submits on its last digit) is left alone.
        const now = await orig.inputValue.call(this, selector, { strict: o?.strict, timeout: 1000 }).catch(() => value);
        if (now !== value) typed = false;
      }
    } catch { typed = false; }
    // Whatever happened on the way, the field ends up holding exactly what was asked.
    if (!typed) return orig.fill.call(this, selector, value, o);
  };
}
