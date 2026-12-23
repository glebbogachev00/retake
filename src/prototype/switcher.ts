/**
 * The panel Retake puts beside a page being prototyped: its own column on
 * the right edge. The screen narrows beside it; the panel never covers it.
 * Below 900px wide it is a sheet along the bottom instead, and the page keeps
 * room for it there.
 *
 * Top to bottom, each thing on its own line:
 *   - what this is, in one line ("Versions of this screen. Try each one, keep one.");
 *   - the versions, one per line: key, name, where it sits on the spectrum; the one
 *     shown marked in amber; each one a button (keys 1 to 7 too, never while typing);
 *   - under the shown version only: what it changes, "Try: …", Keep this one (the pick,
 *     for the taste file; it ends nothing) and Leave a note (the note box opens there);
 *   - at the foot, the guide's one switch and Done, the way out.
 *
 * "Turn the guide off" hides only the guidance (what it changes, Try). The list,
 * the notes and Done stay: switching is not guidance.
 *
 * Switching writes localStorage["retake.version"] and sends a `retake:version`
 * event on window with the new value. The app redraws from it, without
 * reloading, so the scroll, the selection and any half-typed text stay. The
 * panel changes in place: a note being typed stays typed through a switch.
 */
import { GUIDE_KEY, OPENING, SWITCH_LOGIC, VERSION_EVENT, VERSION_KEY, versionLabel, type Prototype } from "./versions.js";

/** The panel's width beside the page; below NARROW_PX it is a sheet along the bottom. */
export const PANEL_PX = 320;
export const NARROW_PX = 900;

/** Put on the page before it paints, in the top frame only. */
export function switcherScript(p: Prototype): string {
  const data = { screen: p.screen, opening: OPENING, versions: p.versions.map((v) => ({ id: v.id, label: versionLabel(v), spectrum: v.spectrum ?? "", idea: v.idea, try: v.try })) };
  // JSON inside a script: nothing in the words can close it.
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return `(() => {
  if (window.top !== window || window.__retakeSwitcher) return;
  const P = ${json};
  const L = ${SWITCH_LOGIC};
  const KEY = ${JSON.stringify(VERSION_KEY)}, GKEY = ${JSON.stringify(GUIDE_KEY)}, EVENT = ${JSON.stringify(VERSION_EVENT)}, W = ${PANEL_PX}, NARROW = ${NARROW_PX};
  const ids = P.versions.map((v) => v.id);
  const read = () => { try { return L.pick(localStorage.getItem(KEY), ids); } catch (e) { return ids[0]; } };
  const guideOff = () => { try { return localStorage.getItem(GKEY) === 'off'; } catch (e) { return false; } };
  const act = (k, a) => { try { window.__retakeProtoAct(k, a == null ? null : a); } catch (e) {} };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let shown = read(), host = null, root = null, ending = null, open = false, noting = false, kept = null;
  const saved = new Set();

  const set = (v) => {
    if (ids.indexOf(v) < 0 || ending) return;
    const was = shown;
    shown = v; open = false;
    try { localStorage.setItem(KEY, v); } catch (e) {}
    draw();
    if (v === was) return;
    window.dispatchEvent(new CustomEvent(EVENT, { detail: v }));
    act('version', v);
  };
  // The last moment, after Done: one line saying what happened, then Retake closes the window.
  const finish = (words) => { ending = String(words || 'Done.'); draw(); };
  window.__retakeSwitcher = { set, finish, get shown() { return shown; } };

  const CSS = \`
    :host { all: initial; }
    * { box-sizing: border-box; }
    .panel { position: fixed; top: 0; right: 0; bottom: 0; width: \${W}px; display: flex; flex-direction: column; background: #1D1C1A; color: #F4F1EA;
      font: 14px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; border-left: 1px solid #2B2A27; }
    button { all: unset; box-sizing: border-box; cursor: pointer; font: inherit; }
    button:focus-visible, textarea:focus-visible { outline: 2px solid #E8A33D; outline-offset: 2px; }
    .top { padding: 24px 20px 16px; }
    .what { margin: 0; font-size: 15px; font-weight: 600; color: #FFFFFF; }
    .list { list-style: none; margin: 0; padding: 0 12px; flex: 1; min-height: 0; overflow-y: auto; }
    .row { border-radius: 10px; margin: 0 0 2px; }
    .row.on { background: #2B2A27; }
    .v { width: 100%; min-height: 44px; padding: 0 8px; display: grid; grid-template-columns: 22px minmax(0,1fr) auto; align-items: center; gap: 12px; border-radius: 10px; color: #E4E0D7; }
    .row:not(.on) .v:hover { background: #262522; color: #FFFFFF; }
    .v kbd { width: 22px; height: 22px; border-radius: 6px; background: #2B2A27; color: #C9C4BA; display: inline-flex; align-items: center; justify-content: center; font: 600 12px/1 ui-monospace, SFMono-Regular, Menlo, monospace; }
    .row.on .v kbd { background: #E8A33D; color: #1D1C1A; }
    .nm { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .row.on .nm { font-weight: 600; color: #FFFFFF; }
    .sp { font-size: 12px; color: #A8A39A; }
    .chg { display: none; font-size: 12px; color: #C9C4BA; }
    /* Under the shown version: what it changes, what to try, and the note. Lined up with its name. */
    .more { padding: 0 12px 14px 42px; display: grid; gap: 6px; }
    .idea { margin: 0; color: #E4E0D7; }
    .try { margin: 0; font-size: 13px; color: #A8A39A; }
    .off .idea, .off .try { display: none; }
    .quiet { height: 30px; display: inline-flex; align-items: center; font-size: 13px; font-weight: 500; color: #C9C4BA; }
    .quiet:hover { color: #FFFFFF; }
    .ok { margin: 0; font-size: 13px; color: #9CC58F; }
    .pick { display: flex; align-items: center; gap: 16px; margin-top: 2px; }
    .pick .note { flex: 1; min-width: 0; }
    .keep { height: 30px; padding: 0 12px; border-radius: 7px; display: inline-flex; align-items: center; background: #F4F1EA; color: #1D1C1A; font-size: 13px; font-weight: 600; }
    .kept { height: 30px; display: inline-flex; align-items: center; font-size: 13px; font-weight: 600; color: #E8A33D; }
    .kt { font-size: 12px; font-weight: 600; color: #E8A33D; }
    .kt:empty { display: none; }
    .ok:empty { display: none; }
    .nbox { display: grid; gap: 8px; }
    textarea { width: 100%; height: 84px; padding: 8px 10px; border: 0; border-radius: 8px; resize: none; background: #1D1C1A; color: #FFFFFF;
      font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
    .nact { display: flex; align-items: center; gap: 14px; }
    .btn { height: 30px; padding: 0 12px; border-radius: 7px; display: inline-flex; align-items: center; background: #F4F1EA; color: #1D1C1A; font-size: 13px; font-weight: 600; }
    .foot { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 20px; border-top: 1px solid #2B2A27; }
    .foot .quiet { height: 34px; }
    .done { height: 34px; padding: 0 16px; border-radius: 8px; display: inline-flex; align-items: center; background: #F4F1EA; color: #1D1C1A; font-weight: 600; font-size: 13px; }
    .end { margin: 0; padding: 24px 20px; font-weight: 600; color: #FFFFFF; }
    /* Narrow: a sheet along the bottom. Only the shown version until "Change" opens the list. */
    @media (max-width: \${NARROW - 1}px) {
      .panel { top: auto; left: 0; width: auto; max-height: 72vh; border-left: 0; border-top: 1px solid #2B2A27; }
      .top { padding: 14px 16px 8px; }
      .list { padding: 0 8px; }
      .panel:not(.open) .row:not(.on) { display: none; }
      .row.on .chg { display: inline; }
      .row.on .sp { display: none; }
      .foot { padding: 10px 16px; }
    }
  \`;

  let built = false;
  const draw = () => {
    if (!ensure()) return;
    if (ending) { root.innerHTML = '<aside class="panel" role="status"><p class="end">' + esc(ending) + '</p></aside>'; built = false; fit(); return; }
    if (!built) {
      const rows = P.versions.map((v, i) => '<li class="row" data-row="' + esc(v.id) + '"><button class="v" type="button" data-v="' + esc(v.id) + '" aria-pressed="false" title="' + esc(v.idea) + '"><kbd>' + (i + 1) + '</kbd><span class="nm">' + esc(v.label) + '</span><span class="sp">' + esc(v.spectrum) + '<span class="kt"></span></span><span class="chg">Change</span></button></li>').join('');
      root.innerHTML = '<aside class="panel" aria-label="' + esc('Versions of ' + P.screen) + '"><div class="top"><p class="what">' + esc(P.opening) + '</p></div>' +
        '<ol class="list">' + rows + '</ol>' +
        '<div class="more"><p class="idea"></p><p class="try"></p><div class="pick"><span class="kp"></span><div class="note"></div></div><p class="ok"></p></div>' +
        '<div class="foot"><button class="quiet" type="button" data-g=""></button><button class="done" type="button" data-done="">Done</button></div></aside>';
      built = true;
      drawNote();
    }
    const panel = root.querySelector('.panel');
    panel.classList.toggle('open', open);
    const v = P.versions.find((x) => x.id === shown) || P.versions[0];
    for (const li of root.querySelectorAll('.row')) {
      const on = li.getAttribute('data-row') === shown;
      li.classList.toggle('on', on);
      li.querySelector('.v').setAttribute('aria-pressed', String(on));
    }
    // The guidance and the note sit under the shown version, moved there, not drawn again.
    const more = root.querySelector('.more');
    const row = root.querySelector('.row.on');
    if (row && more.parentNode !== row) row.appendChild(more);
    more.classList.toggle('off', guideOff());
    more.querySelector('.idea').textContent = v.idea;
    const t = more.querySelector('.try');
    t.textContent = v.try ? 'Try: ' + v.try : '';
    t.hidden = !v.try;
    more.querySelector('.ok').textContent = saved.has(shown) ? 'Note saved' : '';
    // Keep this one: the version shown, once; the list says which one is kept.
    more.querySelector('.kp').innerHTML = kept === shown ? '<span class="kept">Kept</span>' : noting ? '' : '<button class="keep" type="button" data-keep="">Keep this one</button>';
    for (const li of root.querySelectorAll('.row')) { const x = P.versions.find((y) => y.id === li.getAttribute('data-row')); li.querySelector('.kt').textContent = x && x.id === kept ? (x.spectrum ? ' · kept' : 'kept') : ''; }
    const g = root.querySelector('[data-g]');
    g.setAttribute('data-g', guideOff() ? 'on' : 'off');
    g.textContent = guideOff() ? 'Turn the guide on' : 'Turn the guide off';
    fit();
  };
  const drawNote = () => {
    const box = root.querySelector('.note');
    if (!box) return;
    box.innerHTML = noting
      ? '<div class="nbox"><textarea aria-label="Your note on this version" placeholder="What do you think of this version?"></textarea><div class="nact"><button class="btn" type="button" data-note="save">Save note</button><button class="quiet" type="button" data-note="cancel">Cancel</button></div></div>'
      : '<button class="quiet" type="button" data-note="open">' + (saved.size ? 'Add a note' : 'Leave a note') + '</button>';
  };
  // The page keeps room for the panel: beside it when wide, under it when narrow.
  let room = null, roomFor = '';
  const fit = () => {
    if (!room || !host) return;
    const narrow = innerWidth < NARROW;
    const panel = root && root.querySelector('.panel');
    const h = narrow && panel ? Math.ceil(panel.getBoundingClientRect().height) : 0;
    // And when the page brings something into view (a jump, the keyboard), it stops above the sheet, not under it.
    const css = ending ? '' : narrow ? 'html{padding-bottom:' + h + 'px!important;scroll-padding-bottom:' + (h + 12) + 'px!important}' : 'html{padding-right:' + W + 'px!important}';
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
      if (!b) return;
      e.preventDefault(); e.stopPropagation();
      if (b.hasAttribute('data-v')) {
        const v = b.getAttribute('data-v');
        // Narrow: the shown version opens the list; any other one is picked.
        if (v === shown && innerWidth < NARROW) { open = !open; draw(); return; }
        set(v); return;
      }
      if (b.hasAttribute('data-g')) {
        try { if (b.getAttribute('data-g') === 'on') localStorage.removeItem(GKEY); else localStorage.setItem(GKEY, 'off'); } catch (er) {}
        act('guide', guideOff() ? 'off' : 'on'); draw(); return;
      }
      if (b.hasAttribute('data-note')) {
        const k = b.getAttribute('data-note');
        if (k === 'open') { noting = true; drawNote(); draw(); const ta = root.querySelector('textarea'); if (ta) ta.focus(); return; }
        if (k === 'cancel') { noting = false; drawNote(); draw(); return; }
        if (k === 'save') { const ta = root.querySelector('textarea'); const t = ta ? ta.value.trim() : ''; if (t) { act('note', t.slice(0, 2000)); saved.add(shown); } noting = false; drawNote(); draw(); return; }
      }
      if (b.hasAttribute('data-keep')) { kept = shown; act('keep', shown); draw(); return; }
      if (b.hasAttribute('data-done')) { finish('Done. Sending your notes to your agent…'); act('done'); }
    });
    // Typing a note never reaches the app's own shortcuts; Escape puts the note away.
    for (const k of ['keydown', 'keyup', 'keypress', 'input']) root.addEventListener(k, (e) => {
      if (k === 'keydown' && e.key === 'Escape' && noting) { noting = false; drawNote(); draw(); }
      e.stopPropagation();
    });
    p.appendChild(host);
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
