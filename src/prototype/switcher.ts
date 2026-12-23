/**
 * The switcher Retake draws over a page being prototyped: the Retake mark,
 * with one bar per version, the one shown amber and the longest. Nothing else
 * is drawn until the pointer is over it; then each version's name and idea.
 * Keys 1, 2 and 3 switch (never while typing in a field).
 *
 * Switching writes localStorage["retake.version"] and sends a
 * `retake:version` event on window with the new value. The app redraws from
 * it, without reloading, so the scroll, the selection and any half-typed text
 * stay where they were. The switcher never scrolls, focuses or covers more
 * than its own corner.
 */
import { GUIDE_KEY, SWITCH_LOGIC, VERSION_EVENT, VERSION_KEY, versionLabel, type Prototype } from "./versions.js";

/** Put on the page before it paints, in the top frame only. */
export function switcherScript(p: Prototype): string {
  const data = { screen: p.screen, versions: p.versions.map((v) => ({ id: v.id, label: versionLabel(v), idea: v.idea })) };
  // JSON inside a script: nothing in the words can close it.
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return `(() => {
  if (window.top !== window || window.__retakeSwitcher) return;
  const P = ${json};
  const L = ${SWITCH_LOGIC};
  const KEY = ${JSON.stringify(VERSION_KEY)}, GKEY = ${JSON.stringify(GUIDE_KEY)}, EVENT = ${JSON.stringify(VERSION_EVENT)};
  const ids = P.versions.map((v) => v.id);
  const read = () => { try { return L.pick(localStorage.getItem(KEY), ids); } catch (e) { return ids[0]; } };
  const guideOff = () => { try { return localStorage.getItem(GKEY) === 'off'; } catch (e) { return false; } };
  const act = (k, a) => { try { window.__retakeProtoAct(k, a == null ? null : a); } catch (e) {} };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let shown = read(), host = null, root = null;

  const set = (v) => {
    if (ids.indexOf(v) < 0) return;
    const was = shown;
    shown = v;
    try { localStorage.setItem(KEY, v); } catch (e) {}
    draw();
    if (v === was) return;
    window.dispatchEvent(new CustomEvent(EVENT, { detail: v }));
    act('version', v);
  };
  window.__retakeSwitcher = { set, get shown() { return shown; } };

  const CSS = \`
    :host { all: initial; }
    .sw { position: relative; font: 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
    button { all: unset; box-sizing: border-box; cursor: pointer; }
    .mark { display: block; width: 40px; height: 40px; border-radius: 10px; box-shadow: 0 0 0 1px rgba(255,255,255,.14); }
    .mark svg { display: block; width: 40px; height: 40px; }
    .mark:focus-visible { outline: 2px solid #E8A33D; outline-offset: 3px; }
    /* The names wait until the pointer is over the mark. The space between them keeps the hover. */
    .pw { position: absolute; right: 100%; top: 50%; transform: translateY(-50%); padding-right: 10px; display: none; }
    .sw:hover .pw, .sw:focus-within .pw { display: block; }
    .panel { box-sizing: border-box; width: 340px; padding: 6px; border-radius: 12px; background: #1D1C1A; color: #F4F1EA; display: grid; gap: 2px; }
    .scr { margin: 0; padding: 8px 10px 6px; font-size: 12px; color: #A8A39A; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .row { display: grid; grid-template-columns: 22px minmax(0,1fr); gap: 12px; align-items: start; padding: 9px 10px; border-radius: 8px; }
    .row:hover { background: #2B2A27; }
    .row:focus-visible { outline: 2px solid #E8A33D; outline-offset: -2px; }
    .row kbd { box-sizing: border-box; width: 22px; height: 22px; border-radius: 6px; background: #2B2A27; color: #C9C4BA; display: inline-flex; align-items: center; justify-content: center; font: 600 12px/1 ui-monospace, SFMono-Regular, Menlo, monospace; }
    .row.on kbd { background: #E8A33D; color: #1D1C1A; }
    .row b { display: block; font-weight: 600; color: #FFFFFF; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 22px; }
    .row i { display: block; font-style: normal; font-size: 12.5px; color: #A8A39A; margin-top: 1px; }
    .row.on i { color: #C9C4BA; }
    .guide { padding: 10px 10px 8px; margin-top: 4px; border-top: 1px solid #2B2A27; border-radius: 0 0 8px 8px; font-size: 13px; font-weight: 500; color: #C9C4BA; }
    .guide:hover { color: #FFFFFF; }
  \`;
  const mark = () => {
    const bars = L.bars(ids, shown).map((b) => '<rect x="' + b.x + '" y="' + b.y + '" width="' + b.w + '" height="' + b.h + '" rx="3.5" fill="' + (b.on ? '#E8B04B' : '#ECEEE9') + '"' + (b.on ? '' : ' opacity=".55"') + '/>').join('');
    return '<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#1A1C1E"/>' + bars + '</svg>';
  };
  const draw = () => {
    if (!ensure()) return;
    const now = P.versions.find((v) => v.id === shown) || P.versions[0];
    const rows = P.versions.map((v, i) => '<button class="row' + (v.id === shown ? ' on' : '') + '" type="button" data-v="' + esc(v.id) + '" role="menuitemradio" aria-checked="' + (v.id === shown) + '"><kbd>' + (i + 1) + '</kbd><span><b>' + esc(v.label) + '</b><i>' + esc(v.idea) + '</i></span></button>').join('');
    root.innerHTML = '<div class="sw"><div class="pw"><div class="panel" role="menu" aria-label="Versions"><p class="scr">' + esc(P.screen) + '</p>' + rows +
      (guideOff() ? '<button class="guide" type="button" data-g="on">Turn the guide on</button>' : '') + '</div></div>' +
      '<button class="mark" type="button" aria-label="' + esc('Versions of ' + P.screen + '. Showing ' + now.label) + '">' + mark() + '</button></div>';
  };
  const ensure = () => {
    if (host && host.isConnected) return true;
    const p = document.body || document.documentElement;
    if (!p) return false;
    host = document.createElement('div');
    host.setAttribute('data-retake', 'prototype');
    host.style.cssText = 'position:fixed;right:16px;top:50%;transform:translateY(-50%);z-index:2147483645;';
    root = host.attachShadow({ mode: 'open' });
    try { const sh = new CSSStyleSheet(); sh.replaceSync(CSS); root.adoptedStyleSheets = [sh]; } catch (e) {}
    root.addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('[data-v], [data-g]') : null;
      if (!b) return;
      e.preventDefault(); e.stopPropagation();
      if (b.hasAttribute('data-g')) {
        try { localStorage.removeItem(GKEY); } catch (er) {}
        try { window.__retakeGuide && window.__retakeGuide.show && window.__retakeGuide.show(); } catch (er) {}
        act('guide', 'on'); draw(); return;
      }
      set(b.getAttribute('data-v'));
    });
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
  // The guide turned off in its card: the way back on is here, under the names.
  addEventListener('retake:guide', () => draw());
  const start = () => { draw(); act('version', shown); };
  if (document.body) start(); else addEventListener('DOMContentLoaded', start, { once: true });
})();`;
}
