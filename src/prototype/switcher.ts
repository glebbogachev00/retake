/**
 * What Retake puts over a page being prototyped: two small things, and no column taken from the
 * screen (docs/design.md: "the screen's room is the screen's").
 *
 * The bar along the foot, in Watch's guide-bar look. On first open it says what this is ("Versions of
 * this screen. Try each one, keep one."); after the first switch, the shown version's name, what it
 * changes and "Try: …". On the right: Keep this one and Leave a note (the note box opens in the bar),
 * then Turn the guide off and Done. "Turn the guide off" hides only what it changes and Try.
 *
 * The stepper, floating on the right edge, vertically centred: an up arrow, the shown version's
 * number, a down arrow, and a thin track with one tick per version (the shown one amber). Hovering or
 * focusing any part of it shows only that version's name. The arrows, a tick, the mouse wheel over it,
 * ArrowUp/ArrowDown while it has focus, and keys 1 to 7 anywhere (never while typing) all switch. It sits
 * in the page's margin on a quiet backing of its own. Below 900px wide there is no margin, so it moves
 * into the bar instead, at its right end, lying flat: ‹ 3 ›.
 *
 * Switching writes localStorage["retake.version"] and sends a `retake:version` event on window with the
 * new value. The app redraws from it, without reloading, so the scroll, the selection and any half-typed
 * text stay. Both change in place: a note being typed stays typed through a switch.
 */
import { GUIDE_KEY, OPENING, SWITCH_LOGIC, VERSION_EVENT, VERSION_KEY, versionLabel, type Prototype } from "./versions.js";

/** Below this width the stepper lies flat in the bar instead of standing on the edge. */
export const NARROW_PX = 900;

/**
 * Put on the page before it paints, in the top frame only. `sample`: the Prototype tab's sample round, in a
 * frame of the tab: it runs there, and leaves out notes (a sample's note would go to nobody).
 */
export function switcherScript(p: Prototype, o: { sample?: boolean } = {}): string {
  const data = { screen: p.screen, opening: OPENING, versions: p.versions.map((v) => ({ id: v.id, label: versionLabel(v), spectrum: v.spectrum ?? "", idea: v.idea, try: v.try })) };
  // JSON inside a script: nothing in the words can close it.
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return `(() => {
  const SAMPLE = ${o.sample ? "true" : "false"};
  if ((window.top !== window && !SAMPLE) || window.__retakeSwitcher) return;
  const P = ${json};
  const L = ${SWITCH_LOGIC};
  const KEY = ${JSON.stringify(VERSION_KEY)}, GKEY = ${JSON.stringify(GUIDE_KEY)}, EVENT = ${JSON.stringify(VERSION_EVENT)}, NARROW = ${NARROW_PX};
  const ids = P.versions.map((v) => v.id);
  const read = () => { try { return L.pick(localStorage.getItem(KEY), ids); } catch (e) { return ids[0]; } };
  const guideOff = () => { try { return localStorage.getItem(GKEY) === 'off'; } catch (e) { return false; } };
  const act = (k, a) => { try { window.__retakeProtoAct(k, a == null ? null : a); } catch (e) {} };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const opened = (() => { try { return sessionStorage.getItem('retake.switched') === '1'; } catch (e) { return false; } })();
  // A sample says what it is on the page around it: its bar starts on the version shown, with no guide to turn off.
  let shown = read(), host = null, root = null, ending = null, noting = false, kept = null, first = !opened && !SAMPLE;
  const saved = new Set();
  const at = (id) => P.versions.find((v) => v.id === id) || P.versions[0];

  const set = (v) => {
    if (ids.indexOf(v) < 0 || ending) return;
    const was = shown;
    shown = v;
    try { localStorage.setItem(KEY, v); } catch (e) {}
    if (v !== was) { first = false; try { sessionStorage.setItem('retake.switched', '1'); } catch (e) {} }
    draw();
    if (v === was) return;
    window.dispatchEvent(new CustomEvent(EVENT, { detail: v }));
    act('version', v);
  };
  const step = (d) => { const i = ids.indexOf(shown) + d; if (i >= 0 && i < ids.length) set(ids[i]); };
  // The last moment, after Done: one line saying what happened, then Retake closes the window.
  const finish = (words) => { ending = String(words || 'Done.'); draw(); };
  window.__retakeSwitcher = { set, finish, get shown() { return shown; } };

  const CSS = \`
    :host { all: initial; }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    button { all: unset; box-sizing: border-box; cursor: pointer; font: inherit; }
    button:focus-visible, textarea:focus-visible, .num:focus-visible { outline: 2px solid #E8A33D; outline-offset: 2px; }
    button:disabled { cursor: default; opacity: .35; }
    .font { font: 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }

    /* ---- the bar, along the foot, as Watch's guide bar ---- */
    .bar { position: fixed; left: 0; right: 0; bottom: 0; min-height: 84px; display: flex; align-items: center; gap: 24px; padding: 12px 20px;
      background: #1D1C1A; color: #F4F1EA; }
    .bar.slim { min-height: 56px; }
    .text { flex: 1; min-width: 0; }
    .meta { margin: 0 0 2px; font-size: 12px; color: #A8A39A; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .slim .meta { margin: 0; font-size: 14px; font-weight: 600; color: #FFFFFF; }
    .say { margin: 0; font-size: 15px; font-weight: 600; color: #FFFFFF; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .try { margin: 2px 0 0; font-size: 12.5px; color: #A8A39A; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .slim .say, .slim .try { display: none; }
    .acts { flex: none; display: flex; align-items: center; gap: 32px; }
    .grp { display: flex; align-items: center; gap: 16px; }
    .quiet { height: 34px; display: inline-flex; align-items: center; font-size: 13px; font-weight: 500; color: #C9C4BA; white-space: nowrap; }
    .quiet:hover { color: #FFFFFF; }
    .keep { height: 34px; padding: 0 14px; border-radius: 8px; display: inline-flex; align-items: center; font-size: 13px; font-weight: 600; color: #F4F1EA; box-shadow: inset 0 0 0 1px #4A4843; white-space: nowrap; }
    .keep:hover { box-shadow: inset 0 0 0 1px #A8A39A; }
    .kept { height: 34px; display: inline-flex; align-items: center; font-size: 13px; font-weight: 600; color: #E8A33D; white-space: nowrap; }
    .saved { font-size: 13px; color: #9CC58F; white-space: nowrap; }
    .done { height: 34px; padding: 0 16px; border-radius: 8px; display: inline-flex; align-items: center; background: #F4F1EA; color: #1D1C1A; font-size: 13px; font-weight: 600; }
    .note { flex: 1; display: flex; align-items: center; gap: 16px; }
    textarea { flex: 1; height: 56px; padding: 8px 10px; border: 0; border-radius: 8px; resize: none; background: #2B2A27; color: #FFFFFF; font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
    .save { height: 34px; padding: 0 14px; border-radius: 8px; display: inline-flex; align-items: center; background: #F4F1EA; color: #1D1C1A; font-size: 13px; font-weight: 600; }
    .end { margin: 0; font-size: 15px; font-weight: 600; color: #FFFFFF; }
    .bar .sp { flex: 1; }

    /* ---- the stepper, standing in the right margin, on a quiet backing of its own ---- */
    .stepper { position: fixed; right: 16px; top: 50%; transform: translateY(-50%); width: 40px; padding: 4px 0 8px; border-radius: 12px; display: flex; flex-direction: column; align-items: center;
      background: #1D1C1A; color: #F4F1EA; }
    .arrow { width: 32px; height: 32px; border-radius: 8px; display: grid; place-items: center; color: #C9C4BA; }
    .arrow:not(:disabled):hover { background: #2B2A27; color: #FFFFFF; }
    .arrow svg { width: 14px; height: 14px; }
    .num { width: 32px; height: 26px; display: grid; place-items: center; font: 600 14px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; font-variant-numeric: tabular-nums; color: #FFFFFF; border-radius: 6px; }
    /* Never a bare number: "2" and "of 4" under it ("2 of 4" lying flat), the version's name in the bar. */
    .of { font: 500 10.5px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; color: #A8A39A; white-space: nowrap; }
    .stepper .of { margin: -2px 0 2px; }
    .flat .of { margin: 0 4px 0 1px; font-size: 12px; }
    .track { margin-top: 6px; display: flex; flex-direction: column; align-items: center; }
    .tick { width: 32px; height: 18px; display: grid; place-items: center; border-radius: 6px; }
    .tick i { display: block; width: 14px; height: 3px; border-radius: 2px; background: #5A5852; }
    .tick:hover i { background: #C9C4BA; }
    .tick[aria-pressed="true"] i { background: #E8A33D; width: 20px; }
    .name { position: fixed; padding: 6px 10px; border-radius: 7px; background: #1D1C1A; color: #FFFFFF; font: 600 13px/1.3 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
      white-space: nowrap; pointer-events: none; box-shadow: 0 0 0 1px #2B2A27; }

    /* ---- narrow: the stepper lies flat at the bar's right end; the bar wraps, nothing is cut ---- */
    .flat { display: none; align-items: center; gap: 2px; }
    .flat .num { width: auto; min-width: 24px; padding: 0 2px; }
    @media (max-width: \${NARROW - 1}px) {
      .stepper { display: none; }
      .bar { flex-wrap: wrap; gap: 8px 16px; padding: 10px 14px; }
      .text { flex: 1 1 calc(100% - 120px); }
      .say, .try, .meta { white-space: normal; }
      .flat { display: flex; order: 2; }
      .acts { order: 3; flex: 1 1 100%; flex-wrap: wrap; justify-content: space-between; gap: 6px 16px; }
      .acts .grp:last-child { margin-left: auto; }
      .note { flex: 1 1 100%; order: 4; flex-wrap: wrap; }
    }
  \`;
  const UP = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 9l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const DOWN = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 5l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const LEFT = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M9 3L5 7l4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const RIGHT = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M5 3l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  let built = false, nameEl = null;
  const draw = () => {
    if (!ensure()) return;
    if (ending) {
      root.innerHTML = '<div class="bar font" role="status"><p class="end">' + esc(ending) + '</p>' + (SAMPLE ? '<span class="sp"></span><button class="quiet" type="button" data-again="">Try it again</button>' : '') + '</div>';
      built = false; nameEl = null; fit(); return;
    }
    if (!built) {
      const ticks = P.versions.map((v) => '<button class="tick" type="button" data-v="' + esc(v.id) + '" aria-label="' + esc(v.label) + '" aria-pressed="false"><i></i></button>').join('');
      root.innerHTML =
        '<div class="stepper font" role="group" aria-label="' + esc('Versions of ' + P.screen) + '">' +
          '<button class="arrow" type="button" data-step="-1" aria-label="Previous version">' + UP + '</button>' +
          '<span class="num" tabindex="0" role="status"></span><span class="of" aria-hidden="true">of ' + ids.length + '</span>' +
          '<button class="arrow" type="button" data-step="1" aria-label="Next version">' + DOWN + '</button>' +
          '<div class="track">' + ticks + '</div>' +
        '</div>' +
        '<div class="bar font"><div class="text"><p class="meta"></p><p class="say"></p><p class="try"></p></div><div class="note" hidden></div>' +
          '<div class="flat"><button class="arrow" type="button" data-step="-1" aria-label="Previous version">' + LEFT + '</button><span class="num"></span><span class="of" aria-hidden="true">of ' + ids.length + '</span><button class="arrow" type="button" data-step="1" aria-label="Next version">' + RIGHT + '</button></div>' +
          '<div class="acts"><div class="grp"><span class="kp"></span><button class="quiet" type="button" data-note="open"></button><span class="saved"></span></div>' +
          '<div class="grp"><button class="quiet" type="button" data-g=""></button><button class="done" type="button" data-done="" title="${o.sample ? "End the sample." : "End here. Your notes go to your agent, and this window closes."}">Done</button></div></div>' +
        '</div>' +
        '<div class="name" hidden></div>';
      nameEl = root.querySelector('.name');
      built = true;
    }
    const v = at(shown), i = ids.indexOf(shown);
    // The stepper.
    for (const n of root.querySelectorAll('.num')) { n.textContent = String(i + 1); n.setAttribute('aria-label', 'Version ' + (i + 1) + ' of ' + ids.length + ': ' + v.label); }
    for (const b of root.querySelectorAll('[data-step]')) b.disabled = (Number(b.getAttribute('data-step')) < 0 ? i <= 0 : i >= ids.length - 1);
    for (const t of root.querySelectorAll('.tick')) t.setAttribute('aria-pressed', String(t.getAttribute('data-v') === shown));
    // The bar: what this is, first; then the version's name, what it changes, and what to try.
    const bar = root.querySelector('.bar'), off = guideOff();
    bar.classList.toggle('slim', off && !noting);
    root.querySelector('.meta').textContent = first && !off ? P.screen : v.label + (v.spectrum ? ' · ' + v.spectrum : '');
    root.querySelector('.say').textContent = first ? P.opening : v.idea;
    root.querySelector('.try').textContent = first ? 'Switch with the arrows, or press 1 to ' + ids.length + '.' : v.try ? 'Try: ' + v.try : '';
    root.querySelector('.text').hidden = noting;
    const note = root.querySelector('.note');
    note.hidden = !noting;
    if (noting && !note.firstChild) note.innerHTML = '<textarea aria-label="Your note on this version" placeholder="What do you think of this version?"></textarea><button class="save" type="button" data-note="save">Save note</button><button class="quiet" type="button" data-note="cancel">Cancel</button>';
    if (!noting) note.innerHTML = '';
    root.querySelector('.acts').hidden = noting;
    root.querySelector('.kp').innerHTML = kept === shown ? '<span class="kept">Kept</span>' : '<button class="keep" type="button" data-keep="">Keep this one</button>';
    root.querySelector('[data-note="open"]').textContent = saved.size ? 'Add a note' : 'Leave a note';
    root.querySelector('[data-note="open"]').hidden = SAMPLE;
    root.querySelector('[data-g]').hidden = SAMPLE;
    root.querySelector('.saved').textContent = saved.has(shown) ? 'Note saved' : '';
    const g = root.querySelector('[data-g]');
    g.setAttribute('data-g', off ? 'on' : 'off');
    g.textContent = off ? 'Turn the guide on' : 'Turn the guide off';
    fit();
  };
  // Only the version's name, beside what the pointer or the keyboard is on.
  const tip = (b) => {
    if (!nameEl) return;
    const id = !b ? null : b.hasAttribute('data-v') ? b.getAttribute('data-v') : b.hasAttribute('data-step') ? ids[ids.indexOf(shown) + Number(b.getAttribute('data-step'))] : b.classList.contains('num') ? shown : null;
    if (!id || (b.disabled)) { nameEl.hidden = true; return; }
    nameEl.textContent = at(id).label;
    nameEl.hidden = false;
    const r = b.getBoundingClientRect(), w = nameEl.getBoundingClientRect();
    if (b.closest('.stepper')) { nameEl.style.left = Math.round(r.left - w.width - 10) + 'px'; nameEl.style.top = Math.round(r.top + r.height / 2 - w.height / 2) + 'px'; }
    else { nameEl.style.left = Math.round(Math.min(r.left, innerWidth - w.width - 8)) + 'px'; nameEl.style.top = Math.round(r.top - w.height - 8) + 'px'; }
  };
  // The page keeps room at its end for the bar, as tall as the bar is. Nothing is kept beside it.
  let room = null, roomFor = '';
  const fit = () => {
    if (!room || !root) return;
    const bar = root.querySelector('.bar');
    const h = bar ? Math.ceil(bar.getBoundingClientRect().height) : 0;
    // (--retake-room: for a page whose parts scroll on their own, inside the window, above the bar.)
    const css = ':root{--retake-room:' + h + 'px}html{padding-bottom:' + h + 'px!important;scroll-padding-bottom:' + (h + 12) + 'px!important}';
    if (css === roomFor) return;
    roomFor = css;
    room.replaceSync(css);
  };
  const ensure = () => {
    if (host && host.isConnected) return true;
    const p = document.body || document.documentElement;
    if (!p) return false;
    host = document.createElement('div');
    host.setAttribute('data-retake', 'prototype');
    host.style.cssText = 'position:fixed;z-index:2147483647;';
    root = host.attachShadow({ mode: 'open' });
    try { const sh = new CSSStyleSheet(); sh.replaceSync(CSS); root.adoptedStyleSheets = [sh]; } catch (e) {}
    try { room = new CSSStyleSheet(); document.adoptedStyleSheets = [...document.adoptedStyleSheets, room]; } catch (e) {}
    root.addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('button') : null;
      if (!b || b.disabled) return;
      e.preventDefault(); e.stopPropagation();
      if (b.hasAttribute('data-v')) { set(b.getAttribute('data-v')); tip(b); return; }
      if (b.hasAttribute('data-step')) { step(Number(b.getAttribute('data-step'))); tip(b); return; }
      if (b.hasAttribute('data-g')) {
        try { if (b.getAttribute('data-g') === 'on') localStorage.removeItem(GKEY); else localStorage.setItem(GKEY, 'off'); } catch (er) {}
        act('guide', guideOff() ? 'off' : 'on'); draw(); return;
      }
      if (b.hasAttribute('data-keep')) { kept = shown; act('keep', shown); draw(); return; }
      if (b.hasAttribute('data-note')) {
        const k = b.getAttribute('data-note');
        if (k === 'open') { noting = true; draw(); const ta = root.querySelector('textarea'); if (ta) ta.focus(); return; }
        if (k === 'cancel') { noting = false; draw(); return; }
        if (k === 'save') { const ta = root.querySelector('textarea'); const t = ta ? ta.value.trim() : ''; if (t) { act('note', t.slice(0, 2000)); saved.add(shown); } noting = false; draw(); return; }
      }
      if (b.hasAttribute('data-done')) { finish(SAMPLE ? 'That was the sample.' : 'Done. Sending your notes to your agent…'); act('done'); }
      // A sample's end: it starts again only when asked.
      if (b.hasAttribute('data-again')) { try { location.reload(); } catch (er) {} }
    });
    // Typing a note never reaches the app's own shortcuts; Escape puts the note away.
    for (const k of ['keydown', 'keyup', 'keypress', 'input']) root.addEventListener(k, (e) => {
      if (k === 'keydown' && e.key === 'Escape' && noting) { noting = false; draw(); }
      // On the stepper, the arrow keys step through the versions, as a number field does.
      if (k === 'keydown' && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.composedPath()[0] && e.composedPath()[0].closest && e.composedPath()[0].closest('.stepper, .flat')) {
        e.preventDefault(); step(e.key === 'ArrowUp' ? -1 : 1); const f = root.activeElement; if (f) tip(f);
      }
      e.stopPropagation();
    });
    // The wheel over the stepper steps through the versions, one notch at a time; the page does not scroll.
    let wheelAt = 0;
    host.addEventListener('wheel', (e) => {
      const t = e.composedPath()[0];
      if (!(t && t.closest && t.closest('.stepper'))) return;
      e.preventDefault();
      const now = Date.now();
      if (now - wheelAt < 220 || Math.abs(e.deltaY) < 1) return;
      wheelAt = now;
      step(e.deltaY > 0 ? 1 : -1);
      const n = root.querySelector('.stepper .num'); if (n) tip(n);
    }, { passive: false });
    const near = (e) => { const b = e.target && e.target.closest ? e.target.closest('button, .num') : null; return b && root.contains(b) ? b : null; };
    root.addEventListener('pointerover', (e) => tip(near(e)));
    host.addEventListener('pointerleave', () => tip(null));
    root.addEventListener('focusin', (e) => tip(near(e)));
    root.addEventListener('focusout', () => tip(null));
    p.appendChild(host);
    try { new ResizeObserver(() => fit()).observe(host); } catch (e) {}
    return true;
  };
  // 1 to 7 switch, but never while the person is typing into the page (or into the note).
  addEventListener('keydown', (e) => {
    const t = e.composedPath ? e.composedPath()[0] : e.target;
    const typing = !!(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || '')));
    const v = L.forKey({ key: e.key, typing, mods: e.metaKey || e.ctrlKey || e.altKey, repeat: e.repeat }, ids);
    if (!v) return;
    e.preventDefault(); e.stopPropagation();
    set(v);
  }, true);
  addEventListener('resize', () => fit(), { passive: true });
  const start = () => { draw(); act('version', shown); };
  if (document.body) start(); else addEventListener('DOMContentLoaded', start, { once: true });
})();`;
}
