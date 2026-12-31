/* Paste a link (/watch/loose): one field, and Vandal goes. The front door to Vandal's own screen.
 *
 * Every state has one next move. An app on this computer just runs; anywhere else, the one question Watch
 * already asks, with one plain sentence of why, before anything opens it. The run and its receipt are
 * Vandal's own screen (/watch/vandal): once it is going, this page hands over to it.
 *
 * The model is a pure function of the window's answer, like vandal.js: window.retakeVandalLink.view(state).
 */
(function () {
  'use strict';
  const escH = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const label = (words, live) => `<p class="rt-label${live ? ' rec' : ''}">${live ? '<i class="dot"></i>' : ''}${escH(words)}</p>`;

  /** Each state, drawn. `S.kind`: paste, ask, no, writing, nothing, failed. */
  function view(S) {
    if (S.kind === 'ask') {
      return `<section class="add vlink">${label('Vandal')}<h1 class="display">${escH(S.question)}</h1><p class="sub">${escH(S.why)}</p>`
        + `<div class="btnrow"><button class="rt-btn go" type="button" data-a="yes">Yes, it’s my test copy</button><button class="rt-quiet" type="button" data-a="no">No</button></div></section>`;
    }
    if (S.kind === 'no' || S.kind === 'failed') {
      return `<section class="add vlink">${label('Vandal')}<h1 class="display">${escH(S.line)}</h1>`
        + `${S.kind === 'no' ? '<p class="sub">Paste a copy on this computer, or a staging copy you own.</p>' : ''}`
        + `<div class="btnrow"><button class="rt-btn go" type="button" data-a="again">Paste another link</button></div></section>`;
    }
    if (S.kind === 'writing') {
      return `<section class="add vlink">${label('Vandal · getting ready', true)}<h1 class="display">${escH(S.host)}</h1>`
        + `<p class="wait">${escH(S.line || 'Getting ready')}<span class="cur"></span></p></section>`;
    }
    if (S.kind === 'nothing') {
      return `<section class="add vlink">${label('Vandal')}<h1 class="display">Nothing on ${escH(S.host)} for Vandal to bend yet.</h1><p class="sub">${escH(S.line)} Write a test that types into it, and Vandal takes it from there.</p>`
        + `<div class="btnrow"><a class="rt-btn go" href="/watch/add?url=${encodeURIComponent(S.origin || '')}">Write its tests</a></div></section>`;
    }
    return `<section class="add vlink">${label('Vandal')}<h1 class="display">Paste a link. Vandal does the rest.</h1>`
      + `<p class="sub">It presses twice, reloads, goes Back and types 540 characters, then keeps only what broke.</p>`
      + `<form id="vlf"><input id="vlu" type="text" inputmode="url" autocomplete="url" spellcheck="false" placeholder="localhost:3000" aria-label="The app’s address" value="${escH(S.url || '')}"><button class="rt-btn go" type="submit">Let Vandal loose</button></form>`
      + `<p class="err" id="vle" role="alert">${escH(S.error || '')}</p></section>`;
  }

  function mount(root, ctx) {
    let S = { kind: 'paste', url: new URLSearchParams(location.search).get('url') || '' };
    let timer = null;
    const hand = (project) => { ctx.setProject(project); location.href = '/watch/vandal'; };
    function draw() {
      root.innerHTML = view(S);
      document.title = 'Vandal · paste a link';
      const f = root.querySelector('#vlf');
      if (f) {
        const u = root.querySelector('#vlu');
        u.focus();
        f.onsubmit = (e) => { e.preventDefault(); if (!u.value.trim()) { u.focus(); return; } S.url = u.value.trim(); send(); };
      }
      root.querySelectorAll('[data-a]').forEach((b) => {
        b.onclick = () => {
          if (b.dataset.a === 'again') { S = { kind: 'paste', url: '' }; draw(); return; }
          b.disabled = true;
          send(b.dataset.a === 'yes');
        };
      });
    }
    async function send(test) {
      const r = await ctx.api('/api/vandal/link', test === undefined ? { url: S.url } : { url: S.url, test }).catch(() => ({ error: 'The window didn’t answer. Try again.' }));
      if (r.error) { S = { kind: 'paste', url: S.url, error: r.error }; draw(); return; }
      if (r.ask) { S = { kind: 'ask', url: S.url, ...r.ask }; draw(); return; }
      if (r.no) { S = { kind: 'no', url: S.url, line: r.no.line }; draw(); return; }
      if (r.started) { hand(r.started); return; }
      if (r.writing) { S = { kind: 'writing', url: S.url, host: r.writing, line: '' }; draw(); follow(); }
    }
    /** The tests are being written: one line says what it is doing, until Vandal has its project. */
    async function follow() {
      clearTimeout(timer);
      const r = await ctx.api('/api/vandal/link').catch(() => null);
      const L = r && r.link;
      if (L && L.phase === 'going' && L.project) { hand(L.project); return; }
      if (L && (L.phase === 'nothing' || L.phase === 'failed')) { S = { kind: L.phase, host: L.host, origin: L.origin, line: L.line }; draw(); return; }
      if (L && L.line !== S.line) { S = { ...S, line: L.line }; const w = root.querySelector('.wait'); if (w) w.innerHTML = `${escH(L.line)}<span class="cur"></span>`; }
      if (r && !r.going && !L) { S = { kind: 'failed', line: 'Vandal stopped before it began.' }; draw(); return; }
      timer = setTimeout(follow, 700);
    }
    // An address in the link only fills the field: opening a link never lets Vandal loose by itself, the press does.
    draw();
  }

  window.retakeVandalLink = { view, mount };
})();
