/**
 * The switcher Retake draws over a page being prototyped: a strip along the
 * foot of the window, in words. Each version is a button with its name
 * ("Current", "A · Every test as its picture"), the one shown marked in
 * amber; hovering or focusing one says its idea. Keys 1, 2 and 3 switch too
 * (never while typing in a field). On the right, the guide's one switch
 * ("Turn the guide off" / "Turn the guide on") and Done, the way out.
 *
 * Watch's guide card sits on top of the strip, so together they read as one
 * bar; with the guide off the strip stays, because switching is not guidance.
 *
 * Switching writes localStorage["retake.version"] and sends a
 * `retake:version` event on window with the new value. The app redraws from
 * it, without reloading, so the scroll, the selection and any half-typed text
 * stay where they were. The strip never scrolls, focuses or covers more than
 * the room it keeps for itself at the page's end.
 */
import { GUIDE_KEY, SWITCH_LOGIC, VERSION_EVENT, VERSION_KEY, versionLabel, type Prototype } from "./versions.js";

/** The strip's height: the guide card sits on top of it, and the page keeps this much room at its end. */
export const STRIP_PX = 56;

/** Put on the page before it paints, in the top frame only. */
export function switcherScript(p: Prototype): string {
  const data = { screen: p.screen, versions: p.versions.map((v) => ({ id: v.id, label: versionLabel(v), idea: v.idea })) };
  // JSON inside a script: nothing in the words can close it.
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return `(() => {
  if (window.top !== window || window.__retakeSwitcher) return;
  const P = ${json};
  const L = ${SWITCH_LOGIC};
  const KEY = ${JSON.stringify(VERSION_KEY)}, GKEY = ${JSON.stringify(GUIDE_KEY)}, EVENT = ${JSON.stringify(VERSION_EVENT)}, H = ${STRIP_PX};
  const ids = P.versions.map((v) => v.id);
  const read = () => { try { return L.pick(localStorage.getItem(KEY), ids); } catch (e) { return ids[0]; } };
  const guideOff = () => { try { return localStorage.getItem(GKEY) === 'off'; } catch (e) { return false; } };
  const act = (k, a) => { try { window.__retakeProtoAct(k, a == null ? null : a); } catch (e) {} };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let shown = read(), host = null, root = null, ending = null;

  const set = (v) => {
    if (ids.indexOf(v) < 0 || ending) return;
    const was = shown;
    shown = v;
    try { localStorage.setItem(KEY, v); } catch (e) {}
    draw();
    if (v === was) return;
    window.dispatchEvent(new CustomEvent(EVENT, { detail: v }));
    act('version', v);
  };
  const setGuide = (on) => {
    try { if (on) localStorage.removeItem(GKEY); else localStorage.setItem(GKEY, 'off'); } catch (e) {}
    try { window.__retakeGuide && window.__retakeGuide.show && window.__retakeGuide.show(); } catch (e) {}
    act('guide', on ? 'on' : 'off');
    draw();
  };
  // The last moment, after Done: one line saying what happened, then Retake closes the window.
  const finish = (words) => {
    ending = String(words || 'Done.');
    try { localStorage.setItem(GKEY, 'off'); window.__retakeGuide && window.__retakeGuide.show && window.__retakeGuide.show(); localStorage.removeItem(GKEY); } catch (e) {}
    draw();
  };
  window.__retakeSwitcher = { set, finish, get shown() { return shown; } };

  const CSS = \`
    :host { all: initial; }
    .strip { box-sizing: border-box; width: 100vw; min-height: \${H}px; display: flex; align-items: center; gap: 16px; padding: 10px 20px 11px;
      background: #1D1C1A; color: #F4F1EA; border-top: 1px solid #2B2A27; font: 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
    button { all: unset; box-sizing: border-box; cursor: pointer; font: 600 13px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; white-space: nowrap; }
    button:focus-visible { outline: 2px solid #E8A33D; outline-offset: 2px; }
    .vs { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; overflow-x: auto; scrollbar-width: none; }
    .vs::-webkit-scrollbar { display: none; }
    /* Each version an ordinary button: a quiet fill until it is the one shown, which is amber. */
    .v { height: 34px; padding: 0 14px; border-radius: 8px; display: inline-flex; align-items: center; background: #2B2A27; color: #E4E0D7; font-weight: 500; }
    .v:hover { background: #3A3935; color: #FFFFFF; }
    .v[aria-pressed="true"] { background: #E8A33D; color: #1D1C1A; font-weight: 600; }
    .acts { flex: none; display: flex; align-items: center; gap: 16px; }
    .quiet { height: 34px; display: inline-flex; align-items: center; font-weight: 500; color: #C9C4BA; }
    .quiet:hover { color: #FFFFFF; }
    .done { height: 34px; padding: 0 16px; border-radius: 8px; display: inline-flex; align-items: center; background: #F4F1EA; color: #1D1C1A; }
    .end { flex: 1; font-weight: 600; color: #FFFFFF; line-height: 34px; }
    /* What a control does, under the pointer or the keyboard: one line just above it. */
    .tip { position: fixed; bottom: calc(var(--up, 0px) + 6px); max-width: 360px; padding: 8px 12px; border-radius: 8px; background: #2B2A27; color: #F4F1EA;
      font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; pointer-events: none; }
    .tip b { font-weight: 600; color: #FFFFFF; }
    /* Narrow: every name stays whole and in view. The versions wrap, and the two controls take their own line. */
    @media (max-width: 760px) { .strip { flex-wrap: wrap; gap: 8px; padding: 10px 12px; } .vs { flex: 1 1 100%; flex-wrap: wrap; overflow: visible; } .acts { flex: 1 1 100%; justify-content: flex-end; gap: 14px; } .v { padding: 0 12px; } }
  \`;
  const tipFor = (b) => {
    if (b.hasAttribute('data-v')) { const v = P.versions.find((x) => x.id === b.getAttribute('data-v')); return v ? '<b>' + esc(v.label) + '</b> · ' + esc(v.idea) + ' (key ' + (ids.indexOf(v.id) + 1) + ')' : ''; }
    if (b.hasAttribute('data-done')) return 'End here. Your notes go to your agent, and this window closes.';
    return '';
  };
  // Built once, then changed in place: a button keeps its focus and its hover while the page switches.
  let built = false, tipEl = null;
  const draw = () => {
    if (!ensure()) return;
    if (ending) { root.querySelector('.strip').outerHTML = '<div class="strip" role="status"><span class="end">' + esc(ending) + '</span></div>'; if (tipEl) tipEl.hidden = true; built = false; return; }
    if (!built) {
      const vs = P.versions.map((v) => '<button class="v" type="button" data-v="' + esc(v.id) + '" aria-pressed="false">' + esc(v.label) + '</button>').join('');
      root.innerHTML = '<div class="strip" role="toolbar" aria-label="' + esc('Versions of ' + P.screen) + '"><div class="vs">' + vs + '</div>' +
        '<div class="acts"><button class="quiet" type="button" data-g=""></button><button class="done" type="button" data-done="">Done</button></div></div><div class="tip" hidden></div>';
      tipEl = root.querySelector('.tip');
      built = true;
    }
    for (const b of root.querySelectorAll('[data-v]')) b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === shown));
    const g = root.querySelector('[data-g]');
    g.setAttribute('data-g', guideOff() ? 'on' : 'off');
    g.textContent = guideOff() ? 'Turn the guide on' : 'Turn the guide off';
  };
  const tip = (b) => {
    const html = b ? tipFor(b) : '';
    if (!tipEl) return;
    if (!html) { tipEl.hidden = true; return; }
    const r = b.getBoundingClientRect();
    tipEl.innerHTML = html;
    // Lined up with its control: from its left edge, or for the controls on the right, to its right edge.
    const right = r.left > innerWidth / 2;
    tipEl.style.left = right ? 'auto' : Math.round(r.left) + 'px';
    tipEl.style.right = right ? Math.round(innerWidth - r.right) + 'px' : 'auto';
    tipEl.style.setProperty('--up', Math.round(innerHeight - r.top) + 'px');
    tipEl.hidden = false;
  };
  const ensure = () => {
    if (host && host.isConnected) return true;
    const p = document.body || document.documentElement;
    if (!p) return false;
    host = document.createElement('div');
    host.setAttribute('data-retake', 'prototype');
    host.style.cssText = 'position:fixed;left:0;bottom:0;z-index:2147483647;';
    root = host.attachShadow({ mode: 'open' });
    try { const sh = new CSSStyleSheet(); sh.replaceSync(CSS); root.adoptedStyleSheets = [sh]; } catch (e) {}
    // The page keeps room for the strip at its end, and the guide card sits on top of it: as tall as the strip is.
    try {
      const room = new CSSStyleSheet();
      let was = -1;
      const fit = () => { const h = Math.ceil(host.getBoundingClientRect().height) || H; if (h === was) return; was = h; room.replaceSync(':root{--retake-foot:' + h + 'px}html{padding-bottom:' + h + 'px!important}'); };
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, room];
      fit();
      new ResizeObserver(fit).observe(host);
    } catch (e) {}
    root.addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('button') : null;
      if (!b) return;
      e.preventDefault(); e.stopPropagation();
      if (b.hasAttribute('data-v')) { set(b.getAttribute('data-v')); return; }
      if (b.hasAttribute('data-g')) { setGuide(b.getAttribute('data-g') === 'on'); return; }
      if (b.hasAttribute('data-done')) { finish('Done. Sending your notes to your agent…'); act('done'); }
    });
    const near = (e) => { const b = e.target && e.target.closest ? e.target.closest('button') : null; return b && root.contains(b) ? b : null; };
    root.addEventListener('pointerover', (e) => tip(near(e)));
    host.addEventListener('pointerleave', () => tip(null));
    root.addEventListener('focusin', (e) => tip(near(e)));
    root.addEventListener('focusout', () => tip(null));
    p.appendChild(host);
    return true;
  };
  // 1, 2, 3 switch, but never while the person is typing into the page (or into Retake's own card).
  addEventListener('keydown', (e) => {
    const t = e.composedPath ? e.composedPath()[0] : e.target;
    const typing = !!(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || '')));
    const v = L.forKey({ key: e.key, typing, mods: e.metaKey || e.ctrlKey || e.altKey, repeat: e.repeat }, ids);
    if (!v) return;
    e.preventDefault(); e.stopPropagation();
    set(v);
  }, true);
  const start = () => { draw(); act('version', shown); };
  if (document.body) start(); else addEventListener('DOMContentLoaded', start, { once: true });
})();`;
}
