/**
 * Try it yourself: a journey where the person does the clicking.
 *
 * The journey script still runs, step by step, but its presses, typing and
 * choices are handed to the person instead of done by the script. The thing to
 * press is outlined on the page, and a small card in the corner says, in the
 * journey's own words, what this step is and what to do. Every value is
 * already there: copy it, or let Retake fill it in. Signing in, opening pages
 * and putting a test space back are done for them.
 *
 * Every Locator and Page action is a call on the page's Frame (see pace.ts), so
 * this works for every journey with nothing written for it. The script's own
 * checks still run after each step, so a run done by hand is still a check.
 */
import { spawn } from "node:child_process";
import type { ElementHandle, Frame, Page } from "playwright";

type Opts = { strict?: boolean; timeout?: number; force?: boolean; [k: string]: unknown } | undefined;
type AnyFn = (this: Frame, ...a: any[]) => Promise<any>;   // eslint-disable-line @typescript-eslint/no-explicit-any

export type GuideAction =
  | { kind: "idle"; label?: string }
  | { kind: "auto"; label: string }
  | { kind: "press"; label: string }
  | { kind: "type"; label: string; value: string | null; secret: boolean }
  | { kind: "choose"; label: string; value: string }
  | { kind: "tick"; label: string; on: boolean }
  | { kind: "lost"; label: string }
  /** Retake Prototype: a card that only points. What this version changes (say) and what to try in it (hint); nothing to press. */
  | { kind: "look"; label: string; say: string; hint: string }
  | { kind: "done"; passed: number; failed: number; total: number; next?: NextOffer | null; project?: string | null };

/** The test offered after this one, on the last card. `mail`: it sends real e-mail (onlyWhenAsked). */
export type NextOffer = { title: string; mail: boolean };

export type GuideState = {
  n: number; intent: string; expect: string;
  action: GuideAction;
  last: { n: number; ok: boolean; note: string } | null;
  /** Who the test is signed in as ("Test Staff"), and when that last changed. */
  who: string | null; whoAt: number;
  /** Which test this is, counted in this browser: a new one starts the bar afresh. */
  run: number;
};

export type Guide = {
  step(intent: string, expect: string): Promise<void>;
  result(ok: boolean, note: string): Promise<void>;
  auto<T>(label: string, fn: () => Promise<T>): Promise<T>;
  /** Who the test is signed in as from now on: shown on the bar, and lit up when it changes. */
  who(label: string): Promise<void>;
  /** True once the person pressed Stop test: what is left of the journey runs by itself. */
  readonly stopped: boolean;
  /** The last card, settled when they press Close (or close the browser): "close"; or, when a next
      test is offered, Next: "next". `project` alone (no next) says this was its last test.
      `autoNext`: the autopilot presses Next rather than Close. */
  done(summary: { passed: number; failed: number; total: number }, chain?: { next: NextOffer | null; project: string | null; autoNext?: boolean }): Promise<"next" | "close">;
  readonly n: number;
  /** Retake is between tests: one line on the bar while the next one is made ready. */
  moving(label: string): Promise<void>;
  /** Retake Prototype: the card for the version shown, numbered `n` (its notes say which). The person
      can turn the guide off on the card; turned on again, it shows the card for the version they are on. */
  look(card: { n: number; label: string; say: string; hint: string }): Promise<void>;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const POLL_MS = 300;

/** The words a person reads on the card, from the step as the journey wrote it. */
export function cardWords(a: GuideAction): { say: string; button: string | null; quiet?: string; line?: string } {
  switch (a.kind) {
    case "press": return { say: `Press “${a.label}”. It’s outlined on the page.`, button: "Do it for me" };
    case "type": return { say: `Type in “${a.label}”.`, button: "Fill it in" };
    case "choose": return { say: `Choose “${a.value}” in “${a.label}”.`, button: "Do it for me" };
    case "tick": return { say: `${a.on ? "Tick" : "Untick"} “${a.label}”.`, button: "Do it for me" };
    case "auto": return { say: a.label, button: null };
    case "lost": return { say: `That left this step. Go back to press “${a.label}”.`, button: "Go back" };
    case "look": return { say: a.say, button: null };
    case "done": {
      const say = a.failed ? `${a.passed} of ${a.total} steps went as expected. ${a.failed === 1 ? "One" : a.failed} didn’t.` : a.total === 1 ? "The one step went as expected." : `All ${a.total} steps went as expected.`;
      // The next test is the next move; Close stays, quietly, for stopping here.
      if (a.next) return { say, button: `Next: ${a.next.title}`, quiet: "Close", ...(a.next.mail ? { line: "Sends real e-mail." } : {}) };
      return { say, button: "Close", ...(a.project ? { line: `That was the last test in ${a.project}.` } : {}) };
    }
    default: return { say: a.label ?? "Nothing to do here. Retake is checking the page, and the next step appears by itself.", button: null };
  }
}

/** Put on the page before it paints. The card lives in the top frame; the outline in every frame. */
export const GUIDE_SCRIPT = `(() => {
  if (window.__retakeGuideFrame) return;
  window.__retakeGuideFrame = true;
  const act = (k, a) => { try { window.__retakeGuideAct(k, a == null ? null : a); } catch (e) {} };
  let sheet = null;
  const outline = () => {
    if (sheet) return;
    try {
      sheet = new CSSStyleSheet();
      sheet.insertRule('[data-retake-target]{outline:3px solid #E8A33D!important;outline-offset:3px!important;border-radius:6px}');
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    } catch (e) {}
  };
  // The person pressing the outlined thing, or sending its form with Enter.
  addEventListener('click', (e) => { const t = e.target && e.target.closest ? e.target.closest('[data-retake-target]') : null; if (t) act('clicked'); }, true);
  addEventListener('submit', (e) => { const t = document.querySelector('[data-retake-target]'); const by = e.submitter; if (t && by && (by === t || t.contains(by))) act('clicked'); }, true);
  const mark = (el) => {
    outline();
    document.querySelectorAll('[data-retake-target]').forEach((x) => { if (x !== el) x.removeAttribute('data-retake-target'); });
    if (!el || el.hasAttribute('data-retake-target')) return;
    el.setAttribute('data-retake-target', '');
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) el.scrollIntoView({ block: 'center', inline: 'nearest' });
  };
  const unmark = () => document.querySelectorAll('[data-retake-target]').forEach((x) => x.removeAttribute('data-retake-target'));
  window.__retakeGuideMark = { mark, unmark };
  if (window.top !== window) return;

  let host = null, root = null, state = null, noting = false, noted = false, sentAt = 0, small = false, top = false;
  // A prototype's guide can be turned off by the person; it stays off across a reload until they turn it on.
  const guideOff = () => { try { return localStorage.getItem('retake.guide') === 'off'; } catch (e) { return false; } };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // A slim bar along the bottom of the window, never a box over the page. The page gets the same
  // room at its end, so nothing is out of reach behind it.
  const CSS = \`
    :host { all: initial; }
    /* One height whatever it says: the room kept for it at the page's end never changes while it is open,
       so the page never jumps between steps. Every line is one line, cut short with an ellipsis. */
    .bar { box-sizing: border-box; width: 100vw; height: 84px; overflow: hidden; display: flex; align-items: center; gap: 20px; padding: 12px 20px;
      background: #1D1C1A; color: #F4F1EA; font: 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
    .text { flex: 1; min-width: 0; }
    .who { flex: none; display: flex; flex-direction: column; justify-content: center; gap: 2px; padding: 6px 12px; border-radius: 8px; background: #2B2A27; max-width: 22%; }
    .who span { font-size: 11px; color: #A8A39A; text-transform: uppercase; letter-spacing: .04em; }
    .whoin { display: none; }
    .who b { font-size: 14px; font-weight: 600; color: #FFFFFF; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .who.fresh { animation: fresh 3s ease-out; }
    @keyframes fresh { 0%, 40% { background: #E8A33D; } 100% { background: #2B2A27; } }
    .who.fresh span, .who.fresh b { animation: freshText 3s ease-out; }
    @keyframes freshText { 0%, 40% { color: #1D1C1A; } }
    @media (prefers-reduced-motion: reduce) { .who.fresh, .who.fresh span, .who.fresh b { animation: none; } }
    .meta { margin: 0 0 2px; font-size: 12px; color: #A8A39A; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .meta .ok { color: #9CC58F; } .meta .bad { color: #F0A58F; }
    .say { margin: 0; font-size: 15px; font-weight: 600; color: #FFFFFF; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .say.auto { font-weight: 500; color: #C9C4BA; }
    .say .typed, .say .cur, .say.auto .words, .none { display: none !important; }
    .say.auto .typed { display: inline !important; } .say.auto .cur { display: inline-block !important; }
    /* Waiting looks as it does in the Watch window: a faded monospaced line and a block cursor. */
    .say.auto { font: 500 14px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; }
    .cur { display: inline-block; width: 7px; height: 15px; margin-left: 3px; vertical-align: -2px; background: #C9C4BA; animation: blink 1s steps(1) infinite; }
    @keyframes blink { 50% { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .cur { animation: none; } }
    .expect { margin: 2px 0 0; font-size: 12.5px; color: #A8A39A; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .value { display: flex; align-items: center; gap: 8px; max-width: 34%; padding: 6px 6px 6px 12px; border-radius: 8px; background: #2B2A27; }
    .value code { min-width: 0; font: 13px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; color: #FFFFFF; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .acts { display: flex; align-items: center; gap: 16px; flex: none; }
    button { all: unset; box-sizing: border-box; cursor: pointer; font: 600 13px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; white-space: nowrap; }
    .btn { height: 34px; padding: 0 16px; border-radius: 8px; display: inline-flex; align-items: center; background: #F4F1EA; color: #1D1C1A; }
    .btn.amber { background: #E8A33D; }
    .quiet { font-weight: 500; color: #C9C4BA; }
    .quiet:hover { color: #FFFFFF; }
    .copy { height: 26px; padding: 0 10px; border-radius: 6px; background: #3A3935; color: #F4F1EA; display: inline-flex; align-items: center; font-weight: 500; }
    .min { width: 28px; height: 28px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; color: #A8A39A; font-size: 18px; }
    .min:hover { background: #2B2A27; color: #FFFFFF; }
    button:focus-visible { outline: 2px solid #E8A33D; outline-offset: 2px; }
    .note { flex: 1; display: flex; gap: 12px; align-items: flex-start; }
    .note { align-items: center; }
    textarea { box-sizing: border-box; flex: 1; height: 56px; padding: 8px 10px; border: 0; border-radius: 8px; resize: none;
      background: #2B2A27; color: #FFFFFF; font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
    textarea:focus { outline: 2px solid #E8A33D; }
    .pill { display: inline-flex; align-items: center; gap: 10px; height: 36px; padding: 0 14px; border-radius: 18px; background: #1D1C1A; color: #F4F1EA;
      font: 600 13px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
    /* A phone: the words, then the value, then the buttons, each on its own row, in one fixed height. */
    @media (max-width: 640px) {
      .bar { height: 136px; flex-wrap: wrap; align-items: flex-start; align-content: flex-start; gap: 8px 14px; padding: 10px 14px; }
      .text, .acts { flex: 1 1 100%; } .value { flex: 1 1 100%; max-width: 100%; box-sizing: border-box; }
      .who { display: none; } .whoin { display: inline; } .expect { display: none; } .done .expect { display: block; }
    }
  \`;
  // Waiting writes itself: one faded line types a short phrase, holds it, erases it, moves to the next.
  let typer = 0;
  const typeOut = (el, phrases) => {
    clearTimeout(typer);
    if (!el) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = phrases[0]; return; }
    // The same rhythm as the Watch window's waiting line: typed at 45 ms a letter, held 1.6 s,
    // erased at 18 ms a letter, 0.3 s before the next. A single phrase stays once typed.
    let i = 0, j = 0, dir = 1;
    const tick = () => {
      if (!el.isConnected) return;
      const p = phrases[i % phrases.length];
      j += dir;
      el.textContent = p.slice(0, j);
      if (dir > 0 && j >= p.length) { if (phrases.length < 2) return; dir = -1; typer = setTimeout(tick, 1600); return; }
      if (dir < 0 && j <= 0) { dir = 1; i++; typer = setTimeout(tick, 300); return; }
      typer = setTimeout(tick, dir > 0 ? 45 : 18);
    };
    tick();
  };
  let room = null, roomFor = -1;
  const keepRoom = (h) => {
    // Only when it changes: setting it again restyles the whole page, which is what made it stutter.
    if (h === roomFor && room) return;
    roomFor = h;
    try {
      if (!room) { room = new CSSStyleSheet(); document.adoptedStyleSheets = [...document.adoptedStyleSheets, room]; }
      room.replaceSync(h ? 'html{scroll-padding-bottom:' + (h + 12) + 'px!important}body{padding-bottom:' + h + 'px!important}' : '');
    } catch (e) {}
  };
  const place = () => {
    if (!host) return;
    const h = small ? 0 : host.getBoundingClientRect().height;
    keepRoom(top ? 0 : h);
    // The thing to press is never under the bar: scroll it clear, and if it cannot move, the bar goes to the top.
    const t = document.querySelector('[data-retake-target]');
    if (!t || small) return;
    const r = t.getBoundingClientRect();
    const under = (b) => b ? r.top < h + 8 : r.bottom > innerHeight - h - 8;
    if (under(top)) { t.scrollIntoView({ block: 'center', inline: 'nearest' }); const r2 = t.getBoundingClientRect(); if (top ? r2.top < h + 8 : r2.bottom > innerHeight - h - 8) { top = !top; setSide(); } }
  };
  const setSide = () => { if (!host) return; host.style.top = top ? '0' : ''; host.style.bottom = top ? '' : '0'; host.style.left = small ? '' : '0'; host.style.right = small ? '16px' : ''; if (small) { host.style.bottom = '16px'; host.style.top = ''; } };
  const ensure = () => {
    if (host && host.isConnected) return true;
    const p = document.body || document.documentElement;
    if (!p) return false;
    host = document.createElement('div');
    host.setAttribute('data-retake', 'guide');
    host.style.cssText = 'position:fixed;z-index:2147483646;';
    root = host.attachShadow({ mode: 'open' });
    // A constructed stylesheet, not a <style> element: a page whose security policy forbids inline
    // styles (the sign-in pages do) would drop a <style> and leave the bar bare.
    try { const sh = new CSSStyleSheet(); sh.replaceSync(CSS); root.adoptedStyleSheets = [sh]; } catch (e) {}
    root.addEventListener('click', onClick);
    // Typing a note must not reach the app's own shortcuts.
    for (const k of ['keydown', 'keyup', 'keypress', 'input']) root.addEventListener(k, (e) => e.stopPropagation());
    p.appendChild(host);
    setSide();
    return true;
  };
  function onClick(e) {
    const b = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const k = b.getAttribute('data-act');
    if (k === 'min') { small = true; setSide(); draw(); return; }
    if (k === 'max') { small = false; setSide(); draw(); return; }
    if (k === 'note-open') { noting = true; small = false; setSide(); draw(); const ta = root.querySelector('textarea'); if (ta) ta.focus(); return; }
    if (k === 'note-cancel') { noting = false; draw(); return; }
    if (k === 'note-save') { const ta = root.querySelector('textarea'); const t = ta ? ta.value.trim() : ''; if (t) { act('note', t); noted = true; sentAt = state ? state.n : 0; } noting = false; draw(); return; }
    if (k === 'copy') { act('copy'); b.textContent = 'Copied'; return; }
    if (k === 'guide-off') { try { localStorage.setItem('retake.guide', 'off'); } catch (er) {} noting = false; act('guide', 'off'); draw(); try { dispatchEvent(new CustomEvent('retake:guide', { detail: 'off' })); } catch (er) {} return; }
    act(k);
  }
  const draw = () => {
    if (!state) return;
    // Off: nothing of the guide on the page, and no room kept for it.
    if (state.action.kind === 'look' && guideOff()) { if (host) host.remove(); host = null; keepRoom(0); clearTimeout(typer); typedEl = null; return; }
    if (!ensure()) return;
    const a = state.action, w = state.words;
    const step = a.kind === 'done' ? 'Done' : state.n ? 'Step ' + state.n : 'Getting ready';
    if (small) {
      paint('<button class="pill" data-act="max" title="Show the guide">' + (state.who ? esc(state.who) + ' · ' : '') + step + (state.n && a.kind !== 'done' ? ' · ' + esc(w.say) : '') + ' ▴</button>');
      clearTimeout(typer); typedEl = null;
      place(); return;
    }
    let html = '';
    if (a.kind === 'done') {
      html = '<div class="text done"><p class="meta">Try it yourself · Done' + (noted ? ' · Your notes went to your agent, which will check each one and decide what to fix.' : '') + '</p><p class="say">That’s the whole test. ' + esc(w.say) + '</p>' +
        (w.line ? '<p class="expect">' + esc(w.line) + '</p>' : '') + '</div>' +
        // The accent is the next move: the next test when there is one, else Close.
        '<div class="acts">' + (w.quiet ? '<button class="btn amber" data-act="next">' + esc(w.button) + '</button><button class="quiet" data-act="close">' + esc(w.quiet) + '</button>' : '<button class="btn amber" data-act="close">' + esc(w.button) + '</button>') + '</div>';
    } else if (noting) {
      html = '<div class="note"><textarea placeholder="' + (a.kind === 'look' ? 'What do you think of this version?' : 'What looks wrong or unclear on this step?') + '"></textarea><div class="acts"><button class="btn" data-act="note-save">Save note</button><button class="quiet" data-act="note-cancel">Cancel</button></div></div>';
    } else if (a.kind === 'look') {
      // A version of a screen: its name, what it changes, what to try. The page is the person's to touch.
      const saved = noted && sentAt === state.n ? ' · Note saved' : '';
      html = '<div class="text"><p class="meta">' + esc(a.label) + '<span class="ok">' + saved + '</span></p><p class="say" title="' + esc(a.say) + '">' + esc(a.say) + '</p>' +
        '<p class="expect" title="' + esc(a.hint) + '">' + (a.hint ? 'Try: ' + esc(a.hint) : '') + '</p></div>' +
        '<div class="acts"><button class="quiet" data-act="note-open">' + (noted ? 'Add a note' : 'Leave a note') + '</button>' +
        '<button class="quiet" data-act="guide-off">Turn the guide off</button></div>';
    } else {
      // Every step has the same parts, shown or hidden, so the next step changes words, not elements.
      const lastOn = !!(state.last && state.last.n !== state.n);
      const last = lastOn ? (state.last.ok ? ' · ✓ Step ' + state.last.n + ' went as expected' : ' · ✗ Step ' + state.last.n + ' didn’t: ' + esc(state.last.note)) : '';
      const saved = noted && sentAt === state.n ? ' · Note saved' : '';
      const doing = a.kind === 'auto' || a.kind === 'idle';
      const btn = !doing && w.button;
      const val = a.kind === 'type';
      // Who the test is signed in as, lit up for a moment when it has just changed.
      html += '<div class="who' + (state.who ? (Date.now() - state.whoAt < 3000 ? ' fresh' : '') : ' none') + '" title="The account this step is done as"><span>You are</span><b>' + esc(state.who || '') + '</b></div>';
      html += '<div class="text"><p class="meta"><span class="whoin">' + (state.who ? esc(state.who) + ' · ' : '') + '</span>' + step + (state.n ? ' · ' + esc(state.intent) : '') +
        '<span class="' + (lastOn ? (state.last.ok ? 'ok' : 'bad') : '') + '">' + last + '</span><span class="ok">' + saved + '</span></p>' +
        '<p class="say' + (doing ? ' auto' : '') + '"><span class="words">' + (doing ? '' : esc(w.say)) + '</span><span class="typed"></span><span class="cur"></span></p>' +
        '<p class="expect" title="' + esc(state.n ? state.expect : '') + '">' + (state.n && state.expect ? 'You should see: ' + esc(state.expect) : '') + '</p></div>';
      html += '<div class="value' + (val ? '' : ' none') + '"><code title="' + (val && !a.secret ? esc(a.value) : '') + '">' + (val ? (a.secret ? '••••••••' : esc(a.value)) : '') + '</code><button class="copy' + (val && !a.secret ? '' : ' none') + '" data-act="copy">Copy</button></div>';
      html += '<div class="acts"><button class="btn' + (a.kind === 'lost' ? ' amber' : '') + (btn ? '' : ' none') + '" data-act="' + (a.kind === 'lost' ? 'back' : 'doit') + '">' + esc(btn || '') + '</button>' +
        '<button class="quiet" data-act="note-open">' + (noted ? 'Add a note' : 'Something’s off?') + '</button>' +
        '<button class="quiet" data-act="stop" title="End the test here. Retake puts back anything it made.">Stop test</button>' +
        '<button class="min" data-act="min" title="Make the guide small" aria-label="Make the guide small">–</button></div>';
    }
    const keep = noting && root.querySelector('textarea') ? root.querySelector('textarea').value : null;
    paint('<div class="bar' + (noting ? ' noting' : '') + '">' + html + '</div>');
    if (keep != null) { const ta = root.querySelector('textarea'); if (ta && ta.value !== keep) { ta.value = keep; ta.focus(); } }
    // The waiting line types on; it starts again only for a new line or a new element.
    const typed = a.kind === 'auto' || a.kind === 'idle' ? root.querySelector('.say.auto .typed') : null;
    const phrases = a.kind === 'auto' ? [w.say] : ['Nothing to do. Retake is checking the page…', 'The next step appears by itself…'];
    if (!typed) { clearTimeout(typer); typedEl = null; }
    else if (typed !== typedEl || phrases.join('|') !== typedKey) { typedEl = typed; typedKey = phrases.join('|'); typeOut(typed, phrases); }
    place();
  };
  // A new state with the same parts changes their words in place: nothing is rebuilt, so nothing flickers.
  let typedEl = null, typedKey = '';
  const sameShape = (x, y) => {
    if (x.nodeType !== y.nodeType || x.nodeName !== y.nodeName) return false;
    if (x.nodeType !== 1 || x.classList.contains('typed')) return true;
    if (!x.firstElementChild && !y.firstElementChild) return true;   // words only: changed in place
    if (x.childNodes.length !== y.childNodes.length) return false;
    for (let i = 0; i < x.childNodes.length; i++) if (!sameShape(x.childNodes[i], y.childNodes[i])) return false;
    return true;
  };
  const update = (x, y) => {
    if (x.nodeType === 3) { if (x.nodeValue !== y.nodeValue) x.nodeValue = y.nodeValue; return; }
    if (x.nodeType !== 1) return;
    for (const at of [...x.attributes]) if (!y.hasAttribute(at.name)) x.removeAttribute(at.name);
    for (const at of [...y.attributes]) if (x.getAttribute(at.name) !== at.value) x.setAttribute(at.name, at.value);
    if (x.classList.contains('typed')) return;
    if (!x.firstElementChild && !y.firstElementChild) { if (x.textContent !== y.textContent) x.textContent = y.textContent; return; }
    for (let i = 0; i < x.childNodes.length; i++) update(x.childNodes[i], y.childNodes[i]);
  };
  const paint = (markup) => {
    const t = document.createElement('template');
    t.innerHTML = markup;
    const was = root.childNodes.length === 1 ? root.firstChild : null, now = t.content.firstChild;
    if (was && now && t.content.childNodes.length === 1 && sameShape(was, now)) update(was, now);
    else root.innerHTML = markup;
  };
  let drawn = '';
  const show = () => { drawn = ''; draw(); };
  window.__retakeGuide = { show, render(s) { const was = state; if (was && was.run !== s.run) { noting = false; noted = false; sentAt = 0; small = false; } state = s; if (noting && was && was.n === s.n && was.action.kind === s.action.kind) return; const k = JSON.stringify(s); if (k === drawn && host && host.isConnected) return; drawn = k; draw(); }, place };
  addEventListener('scroll', place, { passive: true, capture: true });
  addEventListener('resize', place, { passive: true });
})();`;

const guided = new WeakMap<Page, Controller>();

/** The person pressed Stop test. Not a failure of the app. */
export class StoppedByPerson extends Error {
  constructor() { super("stopped by the person"); this.name = "StoppedByPerson"; }
}
let installed = false;
let runs = 0;
/** Pages and contexts the guide is already wired into: a next test in the same browser reuses the wiring. */
const bound = new WeakSet<Page>();
const scripted = new WeakSet<object>();

class Controller {
  state: GuideState = { n: 0, intent: "", expect: "", action: { kind: "idle" }, last: null, who: null, whoAt: 0, run: ++runs };
  depth = 0;
  waiting: ((k: string) => void) | null = null;
  closing: ((k: "next" | "close") => void) | null = null;
  stopped = false;
  /** The journey has been told (once): from then on its remaining actions, its tidy-up, run by themselves. */
  stopSent = false;
  /** Puts the caret back in the field the card asks for (after Copy, say). */
  refocus: (() => Promise<void>) | null = null;
  constructor(readonly page: Page, readonly onNote: (text: string, n: number) => unknown) {}

  async render() {
    // A test that has ended keeps quiet: the next one in this browser owns the bar.
    if (guided.get(this.page) !== this) return;
    const words = cardWords(this.state.action);
    await this.page.evaluate((s) => (window as unknown as { __retakeGuide?: { render(x: unknown): void } }).__retakeGuide?.render(s), { ...this.state, words }).catch(() => {});
  }
  private idleTimer: NodeJS.Timeout | null = null;
  /** An action is over: the bar goes back to "getting ready" only if nothing newer took its place. */
  async finish(mine: GuideAction) { if (this.state.action === mine) await this.set({ kind: "idle" }); }
  async set(action: GuideAction) {
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; }
    this.state = { ...this.state, action };
    // Between two things to do, the card keeps the last one for a moment instead of
    // flicking to "getting ready" and back.
    if (action.kind === "idle") { this.idleTimer = setTimeout(() => { this.idleTimer = null; void this.render(); }, 700); return; }
    await this.render();
  }

  async from(kind: string, arg: unknown) {
    if (kind === "note" && typeof arg === "string") { await Promise.resolve(this.onNote(arg.slice(0, 2000), this.state.n)).catch(() => {}); return; }
    if (kind === "copy" && this.state.action.kind === "type" && this.state.action.value) { copy(this.state.action.value); await this.refocus?.(); return; }
    if (kind === "close" || kind === "next") { this.closing?.(kind); return; }
    if (kind === "stop") {
      this.stopped = true;
      this.waiting?.("stop");
      await this.set({ kind: "auto", label: "Stopping the test. Retake is putting back anything it made." });
      return;
    }
    this.waiting?.(kind);
  }

  /** Waits for the person (or their "Do it for me") while keeping the outline on the element, however the page re-renders. */
  async handOver(f: Frame, selector: string, o: Opts, realWait: AnyFn, done: () => Promise<boolean>): Promise<"them" | "doit"> {
    let got: string | null = null;
    const asked = this.state.action;
    let missingSince = 0, lost = false, focused = false;
    // A value to type or a choice to make: the caret goes to that field, so what the person types or
    // pastes lands there, not in the field the last step used.
    const wantsFocus = asked.kind === "type" || asked.kind === "choose";
    const focusIt = async (h: ElementHandle) => h.evaluate((el: Element) => {
      const e = el as HTMLInputElement;
      e.scrollIntoView({ block: "center", inline: "nearest" });
      e.focus({ preventScroll: true });
      try { if (typeof e.setSelectionRange === "function" && typeof e.value === "string") e.setSelectionRange(e.value.length, e.value.length); } catch { /* not a text field */ }
    }).catch(() => {});
    if (wantsFocus) this.refocus = async () => { const h = (await f.$(selector).catch(() => null)) as ElementHandle | null; if (h) { await focusIt(h); await h.dispose().catch(() => {}); } };
    this.waiting = (k) => { if (k === "clicked" || k === "doit" || k === "stop") got = k; if (k === "back") void this.page.goBack({ waitUntil: "domcontentloaded" }).catch(() => {}); };
    try {
      for (;;) {
        if (this.page.isClosed()) throw new Error("the browser was closed before the test finished");
        const h = (await realWait.call(f, selector, { strict: o?.strict, state: "attached", timeout: 1200 }).catch(() => null)) as ElementHandle | null;
        // Off the path (another button, another page): say so, and offer the way back. Back on it: carry on.
        if (!h) { missingSince ||= Date.now(); if (!lost && Date.now() - missingSince > 2500 && asked.kind !== "idle" && asked.kind !== "auto" && asked.kind !== "done" && asked.kind !== "lost") { lost = true; await this.set({ kind: "lost", label: asked.label }); } }
        else { missingSince = 0; if (lost) { lost = false; await this.set(asked); } }
        if (h) {
          await h.evaluate((el: Node) => (window as unknown as { __retakeGuideMark?: { mark(e: Node): void } }).__retakeGuideMark?.mark(el)).catch(() => {});
          if (wantsFocus && !focused) { focused = true; await focusIt(h); }
          await h.dispose().catch(() => {});
        } else if (lost) focused = false;   // back on the path later: the caret goes there again
        await this.page.evaluate(() => (window as unknown as { __retakeGuide?: { place(): void } }).__retakeGuide?.place()).catch(() => {});
        // For Retake's own checks: presses "Do it for me" at every step, with no browser shown.
        if (process.env.RETAKE_TRY_AUTOPILOT === "1") { await sleep(250); return "doit"; }
        if (got === "stop") { this.stopSent = true; throw new StoppedByPerson(); }
        if (got === "doit") return "doit";
        if (got === "clicked" || (await done().catch(() => false))) return "them";
        await sleep(POLL_MS);
      }
    } finally {
      this.waiting = null;
      this.refocus = null;
      if (lost) this.state = { ...this.state, action: asked };   // so the action that asked can close itself
      await f.evaluate(() => (window as unknown as { __retakeGuideMark?: { unmark(): void } }).__retakeGuideMark?.unmark()).catch(() => {});
    }
  }
}

/** Copies on this Mac (the page's own clipboard needs a gesture the binding has lost). */
function copy(text: string) {
  try { const p = spawn("pbcopy"); p.on("error", () => {}); p.stdin.end(text); } catch { /* not a Mac: the person reads it off the card */ }
}

const NAME_OF = `(el) => {
  const clean = (s) => String(s == null ? '' : s).replace(/\\s+/g, ' ').trim();
  const field = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
  let label = clean(el.getAttribute('aria-label'));
  if (!label && field) {
    const byFor = el.id ? document.querySelector('label[for="' + CSS.escape(el.id) + '"]') : null;
    const lab = byFor || el.closest('label');
    // The label's own words: not the help text inside it, nor the field (or a list's options) it wraps.
    let own = '';
    if (lab) {
      const c = lab.cloneNode(true);
      const hints = 'small, .help, .hint, [class*="help"], [class*="hint"], [id$="-help"], [id$="-hint"], input, select, textarea, button';
      c.querySelectorAll(hints).forEach((n) => n.remove());
      for (const id of (el.getAttribute('aria-describedby') || '').split(/\\s+/).filter(Boolean)) c.querySelectorAll('[id="' + CSS.escape(id) + '"]').forEach((n) => n.remove());
      own = clean(c.textContent);
    }
    label = own || clean(el.placeholder) || clean(el.getAttribute('name'));
  }
  if (!label) label = clean(el.innerText) || clean(el.getAttribute('title')) || clean(el.value);
  const type = (el.getAttribute('type') || '').toLowerCase();
  return { label: label.length > 60 ? label.slice(0, 57) + '…' : label, secret: type === 'password' || el.getAttribute('autocomplete') === 'one-time-code', typed: el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement };
}`;

// eslint-disable-next-line @typescript-eslint/no-implied-eval
const nameOfFn = new Function("el", `return (${NAME_OF})(el);`) as (el: Element) => unknown;

/** A plain name for what to press or fill, as the person sees it. */
async function nameOf(f: Frame, selector: string, o: Opts, realWait: AnyFn): Promise<{ label: string; secret: boolean; typed: boolean }> {
  // As long as the script itself would have waited, and no longer: a thing that never appears ends
  // the step with a plain reason, instead of leaving the person looking at a bar that waits forever.
  const limit = o?.timeout || 30_000;
  const h = (await realWait.call(f, selector, { strict: o?.strict, state: "visible", timeout: limit }).catch((e: Error) => {
    if (e?.name !== "TimeoutError") throw e;
    throw new Error(`the next thing to do never appeared on the page (waited ${Math.round(limit / 1000)} seconds for ${selector})`);
  })) as ElementHandle | null;
  if (!h) return { label: "the highlighted item", secret: false, typed: false };
  // A string, not a function: a bundler's helpers around named functions don't exist in the page.
  const r = (await h.evaluate(nameOfFn).catch(() => null)) as { label: string; secret: boolean; typed: boolean } | null ?? { label: "", secret: false, typed: false };
  await h.dispose().catch(() => {});
  return { ...r, label: r.label || "the highlighted item" };
}

function install(page: Page) {
  if (installed) return;
  installed = true;
  const proto = Object.getPrototypeOf(page.mainFrame()) as Record<string, AnyFn>;
  const real = {
    click: proto.click, dblclick: proto.dblclick, tap: proto.tap, check: proto.check, uncheck: proto.uncheck, setChecked: proto.setChecked,
    selectOption: proto.selectOption, fill: proto.fill, goto: proto.goto,
    waitForSelector: proto.waitForSelector, inputValue: proto.inputValue, isChecked: proto.isChecked,
    waitForTimeout: proto.waitForTimeout, waitForLoadState: proto.waitForLoadState,
  };
  const ctl = (f: Frame): Controller | null => {
    let c: Controller | undefined;
    try { c = guided.get(f.page()); } catch { return null; }
    if (!c) return null;
    // Stop test pressed between steps: the journey's next action is where it stops.
    if (c.stopped && !c.stopSent) { c.stopSent = true; throw new StoppedByPerson(); }
    return c.depth === 0 && !c.stopped ? c : null;
  };

  for (const name of ["click", "dblclick", "tap"] as const) {
    const fn = real[name];
    proto[name] = async function (this: Frame, selector: string, o?: Opts) {
      const c = ctl(this);
      if (!c || o?.force || (o as { trial?: boolean } | undefined)?.trial) return fn.call(this, selector, o);
      const { label } = await nameOf(this, selector, o, real.waitForSelector);
      const mine: GuideAction = { kind: "press", label };
      await c.set(mine);
      const who = await c.handOver(this, selector, o, real.waitForSelector, async () => false);
      await c.finish(mine);
      if (who === "doit") return fn.call(this, selector, o);
    };
  }

  const tick = (on: boolean | null) => async function (this: Frame, selector: string, a?: unknown, b?: Opts) {
    const want = on ?? Boolean(a);
    const o = (on === null ? b : a) as Opts;
    const c = ctl(this);
    const doIt = () => (on === null ? real.setChecked.call(this, selector, want, o) : (on ? real.check : real.uncheck).call(this, selector, o));
    if (!c || o?.force) return doIt();
    const { label } = await nameOf(this, selector, o, real.waitForSelector);
    const mine: GuideAction = { kind: "tick", label, on: want };
    await c.set(mine);
    const who = await c.handOver(this, selector, o, real.waitForSelector, async () => (await real.isChecked.call(this, selector, { strict: o?.strict, timeout: 1000 })) === want);
    await c.finish(mine);
    if (who === "doit") return doIt();
  };
  proto.check = tick(true);
  proto.uncheck = tick(false);
  proto.setChecked = tick(null);

  proto.selectOption = async function (this: Frame, selector: string, values: unknown, o?: Opts) {
    const c = ctl(this);
    // One option, however it is named: "x" (its value or label), { label }, { value }, { index }, or a list of one.
    // Several at once (a multi-select) or element handles are done as asked.
    const one = Array.isArray(values) ? (values.length === 1 ? values[0] : undefined) : values;
    type Want = { value?: string; label?: string; index?: number; any?: string };
    const want: Want | null = typeof one === "string" ? { any: one }
      : one && typeof one === "object" && !("asElement" in (one as object)) && (["value", "label", "index"] as const).some((k) => k in (one as object)) ? one as Want : null;
    if (!c || o?.force || !want) return real.selectOption.call(this, selector, values, o);
    const { label } = await nameOf(this, selector, o, real.waitForSelector);
    const match = `(s, w) => [...(s.options || [])].findIndex((x, i) => w.any != null ? (x.value === w.any || x.label === w.any) : (w.value == null || x.value === w.value) && (w.label == null || x.label === w.label) && (w.index == null || i === w.index))`;
    // The option's words, which is what a person sees in the list.
    const shown = await this.$eval(selector, new Function("el", "w", `const s = el; const i = (${match})(s, w); return i >= 0 ? s.options[i].label : (w.label ?? w.any ?? w.value ?? '');`) as (el: Element, w: Want) => string, want).catch(() => String(want.label ?? want.any ?? want.value ?? ""));
    const mine: GuideAction = { kind: "choose", label, value: shown };
    await c.set(mine);
    const who = await c.handOver(this, selector, o, real.waitForSelector, async () =>
      this.$eval(selector, new Function("el", "w", `const s = el; const i = (${match})(s, w); return i >= 0 && s.selectedIndex === i;`) as (el: Element, w: Want) => boolean, want).catch(() => false));
    await c.finish(mine);
    if (who === "doit") return real.selectOption.call(this, selector, values, o);
    return [await this.$eval(selector, (el) => (el as HTMLSelectElement).value).catch(() => "")];
  };

  proto.fill = async function (this: Frame, selector: string, value: string, o?: Opts) {
    const c = ctl(this);
    if (!c || o?.force || typeof value !== "string" || !value) return real.fill.call(this, selector, value, o);
    const { label, secret } = await nameOf(this, selector, o, real.waitForSelector);
    const mine: GuideAction = { kind: "type", label, value: secret ? null : value, secret };
    await c.set(mine);
    const who = await c.handOver(this, selector, o, real.waitForSelector, async () => (await real.inputValue.call(this, selector, { strict: o?.strict, timeout: 1000 })) === value);
    await c.finish(mine);
    if (who === "doit") return real.fill.call(this, selector, value, o);
  };

  // A person sets the pace: a journey's pauses for a viewer shrink, and "wait until the page is quiet"
  // gives up sooner (a page that polls is never quiet). Waits for a thing to appear are untouched.
  const handHeld = (f: Frame) => { try { return guided.has(f.page()); } catch { return false; } };
  proto.waitForTimeout = async function (this: Frame, ms: number) {
    return real.waitForTimeout.call(this, handHeld(this) ? Math.min(ms, 300) : ms);
  };
  proto.waitForLoadState = async function (this: Frame, state?: string, o?: { timeout?: number }) {
    if (state !== "networkidle" || !handHeld(this)) return real.waitForLoadState.call(this, state, o);
    // Not quiet by then counts as quiet enough: the journey's own checks still wait for what they need.
    return real.waitForLoadState.call(this, state, { ...o, timeout: Math.min(o?.timeout ?? 30_000, 2500) })
      .catch((e: Error) => { if (e?.name === "TimeoutError") return; throw e; });
  };

  // Opening a page is Retake's part, not theirs.
  proto.goto = async function (this: Frame, url: string, o?: Opts) {
    const c = ctl(this);
    if (!c) return real.goto.call(this, url, o);
    const mine: GuideAction = { kind: "auto", label: "Retake is opening the page for this step." };
    await c.set(mine);
    try { return await real.goto.call(this, url, o); } finally { await c.finish(mine); }
  };
}

/** Hands this page's presses and typing to the person. Returns the guide that the journey's steps drive. */
export async function startGuide(page: Page, o: { onNote(text: string, step: number): unknown }): Promise<Guide> {
  install(page);
  const c = new Controller(page, o.onNote);
  guided.set(page, c);
  // Wired once per page and per browser context; each call goes to the test that is on now.
  if (!bound.has(page)) {
    bound.add(page);
    await page.exposeBinding("__retakeGuideAct", (_src, kind: string, arg: unknown) => { void guided.get(page)?.from(String(kind), arg); });
    page.on("domcontentloaded", () => { void guided.get(page)?.render(); });
    page.on("load", () => { void guided.get(page)?.render(); });
  }
  if (!scripted.has(page.context())) { scripted.add(page.context()); await page.context().addInitScript(GUIDE_SCRIPT); }
  await page.evaluate(GUIDE_SCRIPT).catch(() => {});
  await c.set({ kind: "idle", label: "Retake is getting the test ready." });
  return {
    get n() { return c.state.n; },
    get stopped() { return c.stopped; },
    async step(intent, expect) { c.state = { ...c.state, n: c.state.n + 1, intent: String(intent ?? ""), expect: String(expect ?? "") }; await c.set({ kind: "idle" }); },
    async result(ok, note) { c.state = { ...c.state, last: { n: c.state.n, ok, note: String(note ?? "") } }; await c.render(); },
    async auto(label, fn) {
      c.depth++;
      await c.set({ kind: "auto", label }).catch(() => {});
      try { return await fn(); } finally { c.depth--; await c.set({ kind: "idle" }).catch(() => {}); }
    },
    async who(label) {
      const l = String(label ?? "").trim();
      if (!l || l === c.state.who) return;
      c.state = { ...c.state, who: l, whoAt: c.state.who ? Date.now() : 0 };
      await c.render();
    },
    async done(summary, chain) {
      c.state = { ...c.state, last: null };
      const next = chain?.next ?? null;
      await c.set({ kind: "done", ...summary, next, project: chain?.project ?? null });
      if (process.env.RETAKE_TRY_AUTOPILOT === "1") {
        // The card stays up for a moment, as it would for a person reading it, then the press.
        await sleep(1500);
        return next && chain?.autoNext ? "next" : "close";
      }
      return new Promise<"next" | "close">((ok) => {
        c.closing = (k) => ok(k === "next" && next ? "next" : "close");
        page.once("close", () => ok("close"));
        setTimeout(() => ok("close"), 15 * 60_000).unref?.();
      });
    },
    async moving(label) { await c.set({ kind: "auto", label }); },
    async look(card) {
      c.state = { ...c.state, n: card.n, intent: card.label, expect: card.hint, last: null };
      await c.set({ kind: "look", label: card.label, say: card.say, hint: card.hint });
    },
  };
}
