/* Vandal's screen in the Watch window (/watch/vandal): let Retake loose on a project's app and see what broke.
 *
 * The app live, framed on where things happen; one typed line saying what is being tried; a ledger stamped
 * Held or Broke line by line. When it finishes, the result is the receipt at full width: what it is on top
 * (what broke, in which app, when, the tally as big numbers, the one move), then each finding as a card under
 * its amber label (Broke, Worth a look, Held), the picture large and opening larger. Every number is a count
 * of something that happened. Its main move is Fix all.
 *
 * The words are in the voice Gleb picked (30 Dec 2026): few words, total confidence, one wink. The joke is
 * on the app or the bug, never the person; every line says what is really being tried; no exclamation marks.
 *
 * The model and the view are plain functions of the window's answer (GET /api/vandal), so they can be read
 * without a browser: window.retakeVandal.model(answer) and .view(model).
 */
(function () {
  'use strict';
  const escH = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const STAMP = { broke: 'Broke', held: 'Held', look: 'Look', fixed: 'Fixed', still: 'Still broken' };

  function tallyLine(t) {
    if (!t) return '';
    return [t.broke ? `${t.broke} broke` : '', t.look ? `${t.look} worth a look` : '', `${t.held} held`].filter(Boolean).join(' · ');
  }
  function hostOf(u) { try { return new URL(u).host; } catch (e) { return u; } }

  /**
   * The screen, decided: what phase it is in, the one next move, and every line it shows. A pure function
   * of the window's answer, so every state can be checked without a browser.
   */
  function model(a, o) {
    o = o || {};
    const S = a && a.state;
    const name = (S && S.name) || (a && a.name) || o.name || 'this project';
    const base = { name, project: (a && a.project) || o.project || '', busy: !!(a && a.busy) };
    const loose = `Vandal is loose in ${name}. Try not to watch.`;
    if (a && a.starting) return { ...base, phase: 'starting', headline: loose, now: { words: 'Starting', session: null }, landed: [], next: [], tally: null, tallyLine: '', move: { kind: 'stop', words: 'Stop' } };
    if (!S) {
      return { ...base, phase: 'idle', headline: `Let Vandal loose on ${name}.`,
        line: 'It does what people really do: presses twice, reloads, goes Back, types 540 characters. It keeps only what breaks.',
        small: 'Only on this computer or a test space. Never a test that e-mails real people.',
        move: base.busy ? { kind: 'wait', words: 'Vandal is loose on another project' } : { kind: 'start', words: 'Let Vandal loose' } };
    }
    const attempts = S.attempts || [];
    const tally = S.tally || { held: 0, broke: 0, look: 0 };
    if (S.phase === 'running') {
      return { ...base, phase: 'running', retrying: !!S.retrying, run: S.run,
        headline: S.retrying ? `Vandal is back in ${name}, for what broke.` : loose,
        now: S.now ? { words: S.now.words, title: S.now.title, shape: S.now.shape, session: S.now.session, frame: S.now.frame || null } : { words: 'Getting ready', session: null },
        // A long one says so, truthfully, and asks nobody to keep watching.
        wait: S.now && S.now.since && (o.now || Date.now()) - Date.parse(S.now.since) > 15000 ? `Still at it: ${Math.round(((o.now || Date.now()) - Date.parse(S.now.since)) / 1000)} seconds on this one. No need to stare at it.` : '',
        landed: S.retrying ? attempts.filter((x) => x.retry && Date.parse(x.retry.at) >= Date.parse(S.startedAt)).map((x) => ({ n: x.n, words: x.words, verdict: x.retry.verdict === 'held' ? 'fixed' : x.retry.verdict }))
          : attempts.map((x) => ({ n: x.n, words: x.words, verdict: x.verdict, title: x.title })),
        next: S.next || [], tally, tallyLine: S.retrying ? '' : tallyLine(tally), move: { kind: 'stop', words: 'Stop' } };
    }
    if (S.phase === 'refused') {
      const space = (S.skipped || []).find((k) => k.origin);
      return { ...base, phase: 'refused', headline: S.nothing ? 'Nothing for Vandal to try.' : 'Vandal didn’t start.', line: S.refused || '', nothing: !!S.nothing,
        // Nothing tried: the one line says why; the skipped tests are not listed again under it.
        left: S.nothing ? [] : (S.skipped || []).map((k) => `Skipped ${k.title}: ${k.why}.`),
        move: space ? { kind: 'space', words: `Yes, ${hostOf(space.origin)} is a test space`, origin: space.origin } : { kind: 'back', words: `Back to ${name}` } };
    }
    // Finished: the receipt, decided. Its main move is Fix all; once everything broken is with the agent, Retry what broke.
    const R = a.receipt || { when: '', counts: { tried: 0, held: 0, broke: 0, look: 0, fixed: 0 }, countsLine: 'Tried 0', damage: 'TOTAL DAMAGE: nothing broke', held: null, lines: [], unsent: 0, files: null };
    const broke = R.lines.filter((l) => l.status === 'broke');
    const sentAll = broke.length > 0 && R.unsent === 0;
    const move = R.unsent ? { kind: 'fix-all', words: R.unsent === 1 && broke.length === 1 ? 'Fix it' : `Fix all ${R.unsent}` }
      : sentAll ? { kind: 'retry', words: 'Retry what broke' } : { kind: 'again', words: 'Let Vandal loose again' };
    return { ...base, phase: S.phase === 'failed' ? 'failed' : 'done', stopped: S.phase === 'stopped', run: S.run, problem: S.problem || '',
      // The top says what this is, once, in plain words: what broke, in which app.
      headline: broke.length ? `Vandal broke ${broke.length} thing${broke.length === 1 ? '' : 's'} in ${name}.` : `Vandal gave up: nothing in ${name} broke.`,
      closer: R.closer || '', held: R.heldLines || [],
      receipt: { ...R, lines: R.lines.map(line) }, counts: R.counts, damage: R.damage, sentAll,
      after: sentAll ? 'With your agent. Once it is fixed, retry what broke.' : '',
      left: (S.skipped || []).map((k) => `Skipped ${k.title}: ${k.why}.`), move,
      // One next move, and everything else behind one quiet Share: the pictures to post, the receipt to copy
      // or save, the clip of the moment. Sharing is the person's press, never automatic.
      share: R.files ? { designs: R.designs || [], text: R.post ? R.post.text : '', files: R.files,
        clip: (R.lines.find((l) => l.status === 'broke' && l.live && l.live.clip) || {}).n || null } : null };
  }
  function line(l) {
    return { n: l.n, status: l.status, again: !!l.again, headline: l.headline || l.note, before: l.before || '', after: l.after || '', label: l.label || l.shape, press: l.press || null, made: l.made || null, frame: l.frame || null, title: l.title, words: l.words, note: l.note, was: l.was, shape: l.shape, still: l.still || null, width: l.width || 0, height: l.height || 0,
      live: l.live && l.live.frames && l.live.frames.length ? l.live : null, sent: !!l.sent };
  }

  // ---------- the pieces of the screen ----------

  const file = (M, rel) => `/vandal-files/${encodeURIComponent(M.project)}/${rel.split('/').map(encodeURIComponent).join('/')}`;
  const stamp = (v, cls) => `<span class="vd-stamp ${cls || ''}" data-verdict="${escH(v)}">${STAMP[v] || ''}</span>`;
  /** The app, live: the attempt's own Watch session, streamed by the window. */
  // Framed on the part of the app where things happen (the same for the journey's whole run), so its text reads.
  const framing = (f) => f && f.width > 0 && f.width < 1 ? ` style="position:absolute;width:${(100 / f.width).toFixed(3)}%;height:${(100 / f.width).toFixed(3)}%;left:${(-f.x / f.width * 100).toFixed(3)}%;top:${(-f.y / f.width * 100).toFixed(3)}%;object-fit:fill"` : '';
  const liveApp = (M, T) => M.now && M.now.session
    ? `<img class="vd-app" alt="The app, live" data-session="${escH(M.now.session)}"${framing(M.now.frame)} src="/api/watch/${encodeURIComponent(M.now.session)}/live.mjpg?t=${encodeURIComponent(T || '')}">`
    : `<span class="vd-app vd-app-wait">${escH(M.phase === 'starting' ? 'Opening the app…' : 'Opening the next one…')}</span>`;
  /** A finished picture: the moment, framed the way the live view was, so the app reads at its own size.
      Hovering it plays the seconds before it in place (DESIGN-LANGUAGE, the sixth exception); clicking it, or
      Enter, opens it large (openViewer). */
  function liveShot(M, c, cls) {
    if (!c.still) return '';
    const frames = c.live ? escH(JSON.stringify(c.live.frames.map((f) => [file(M, f.file), f.t]))) : '';
    const secs = c.live ? (c.live.ms / 1000).toFixed(1) : '';
    const f = c.frame && c.frame.width > 0 && c.frame.width < 1 ? c.frame : null;
    const fit = framing(f);
    // What was pressed, placed inside the framing.
    const inFrame = (b) => (f ? { x: (b.x - f.x) / f.width, y: (b.y - f.y) / f.width, width: b.width / f.width, height: b.height / f.width } : b);
    const p = c.press ? inFrame(c.press) : null;
    // A duplicate: a faint outline on just the rows that one go made, so the picture counts what the line says.
    const made = (c.made || []).map((b) => `<i class="vd-made" style="${at(inFrame(b))}" aria-hidden="true"></i>`).join('');
    // Its own shape: the framing keeps the screenshot's proportions.
    const shape = c.width && c.height ? ` style="aspect-ratio:${c.width} / ${c.height}"` : '';
    return `<figure class="${['vd-shot', cls, c.live && 'is-live', f && 'framed'].filter(Boolean).join(' ')}" tabindex="0" role="button" data-shot="${c.n}"${shape}${c.live ? ` data-frames="${frames}" data-ms="${c.live.ms}"` : ''} aria-label="${c.live ? `See it large, with the ${secs} seconds before it broke` : 'See the picture large'}">`
      + `<img class="vd-still" alt="" src="${file(M, c.still)}"${c.width ? ` width="${Math.round(c.width / 2)}" height="${Math.round(c.height / 2)}"` : ''}${fit}>`
      // The click: corner brackets snap around what was pressed, on the moment (Balanced, the brand board's pick).
      + made + (p ? `<i class="vd-press" style="${at(p)}" aria-hidden="true"><b></b><b></b><b></b><b></b></i>` : '')
      + (c.live ? `<img class="vd-play" alt="" hidden${fit}>` : '')
      + (c.live ? `<span class="vd-chip" aria-hidden="true"><i class="vd-tri"></i>${secs} s</span>` : '')
      + '</figure>';
  }
  const at = (b) => `left:${(b.x * 100).toFixed(2)}%;top:${(b.y * 100).toFixed(2)}%;width:${(b.width * 100).toFixed(2)}%;height:${(b.height * 100).toFixed(2)}%`;
  const moveBtn = (M, cls) => {
    const m = M.move;
    if (m.kind === 'wait') return `<p class="vd-small">${escH(m.words)}.</p>`;
    if (m.kind === 'back') return `<a class="rt-btn" href="/watch">${escH(m.words)}</a>`;
    if (m.kind === 'stop') return `<button class="rt-quiet vd-stop" type="button" data-move="stop">${escH(m.words)}</button>`;
    return `<button class="rt-btn ${cls || 'go'}" type="button" data-move="${m.kind}"${m.origin ? ` data-origin="${escH(m.origin)}"` : ''}>${escH(m.words)}</button>`;
  };
  const moves = (M, cls) => `<div class="vd-moves">${moveBtn(M, cls)}${M.share ? '<button class="rt-quiet" type="button" data-move="share">Share</button>' : ''}<span class="vd-said" data-said="move" role="status"></span></div>${M.after ? `<p class="vd-small">${escH(M.after)}</p>` : ''}`;
  const leftLine = (M) => M.left && M.left.length ? `<p class="vd-left">${escH(M.left.join(' '))}</p>` : '';
  const ledgerRows = (M) => (M.landed || []).map((x) => `<li class="vd-row" data-n="${x.n}"><span class="vd-w">${escH(x.words)}</span>${stamp(x.verdict)}</li>`).join('');
  const nowLine = (M, cls) => `<p class="vd-now ${cls || ''}" data-typed="${escH(M.now.words)}">${escH(M.now.words)}…</p>${M.wait ? `<p class="vd-small vd-wait">${escH(M.wait)}</p>` : ''}`;
  const tallyOf = (M, cls) => `<p class="vd-tally ${cls || ''}" aria-live="polite">${escH(M.tallyLine || (M.retrying ? 'Trying again' : 'Nothing back yet'))}</p>`;
  const idle = (M) => `<section class="vd-idle"><p class="rt-label">Vandal</p><h1 class="vd-h">${escH(M.headline)}</h1>${M.line ? `<p class="vd-line">${escH(M.line)}</p>` : ''}<div class="vd-moves">${moveBtn(M)}</div>${M.small ? `<p class="vd-small">${escH(M.small)}</p>` : ''}</section>`;
  const refused = (M) => `<section class="vd-idle"><p class="rt-label">Vandal</p><h1 class="vd-h">${escH(M.headline)}</h1><p class="vd-line">${escH(M.line)}</p><div class="vd-moves">${moveBtn(M)}</div>${leftLine(M)}</section>`;

  /** The receipt, full size: what this is and the one move on top, then each finding as a card under its label. */
  function receipt(M) {
    const R = M.receipt;
    const C = R.counts || {};
    const sec = (label, body, cls) => body ? `<section class="vd-sec ${cls || ''}"><h2 class="vd-part">${label}</h2>${body}</section>` : '';
    const nums = [['Tried', C.tried], ['Held', C.held], ...(C.fixed ? [['Fixed', C.fixed]] : []), ...(C.look ? [['Worth a look', C.look]] : []), ['Broke', C.broke]];
    const tally = `<dl class="vd-nums" aria-label="${escH(R.countsLine)}">${nums.map(([w, n]) => `<div class="vd-num"><dd>${n || 0}</dd><dt>${w}</dt></div>`).join('')}</dl>`;
    const head = `<header class="vd-head"><p class="rt-label">Vandal</p><h1 class="vd-h">${escH(M.headline)}</h1>`
      + `<p class="vd-sub">${escH([M.closer, R.when].filter(Boolean).join(' · '))}${M.stopped ? ' · Stopped before the end.' : ''}</p>${tally}${moves(M)}</header>`;
    const card = (c, size) => {
      const pic = c.status === 'fixed' ? '' : liveShot(M, c);
      const two = c.before ? `<dl class="vd-ba"><div><dt>Before the fix</dt><dd>${escH(c.before)}</dd></div><div><dt>After the fix</dt><dd>${escH(c.after)}</dd></div></dl>` : '';
      return `<article class="vd-card ${size} ${c.status}${pic ? '' : ' bare'}" data-n="${c.n}">${pic ? `<div class="vd-pic">${pic}</div>` : ''}`
        + `<div class="vd-txt">${stamp(c.again ? 'still' : c.status)}<h3 class="vd-card-h">${escH(c.headline)}</h3>`
        + `<p class="vd-did">${escH(c.words)}.</p>${two}<p class="rt-label vd-test">${escH(c.title)}</p></div></article>`;
    };
    const of = (st) => R.lines.filter((c) => c.status === st);
    const broke = of('broke').map((c) => card(c, 'big')).join('');
    const fixed = of('fixed').map((c) => card(c, 'small')).join('');
    const look = of('look').map((c) => card(c, 'small')).join('');
    const held = M.held.length ? `<ul class="vd-held-rows">${M.held.map((h) => `<li><span class="vd-held-k">${escH(h.label)}</span><span class="vd-held-w">${escH(h.note)}</span><span class="vd-held-t">${escH(h.title)}</span></li>`).join('')}</ul>`
      : R.held ? `<p class="vd-held-w">${escH(R.held)}</p>` : '';
    const foot = [M.problem, ...(M.left || []), R.leftRows].filter(Boolean);
    return head + sec('Broke', broke) + sec('Fixed', fixed ? `<div class="vd-grid">${fixed}</div>` : '') + sec('Worth a look', look ? `<div class="vd-grid">${look}</div>` : '') + sec('Held', held)
      + (foot.length ? `<footer class="vd-foot">${foot.map((x) => `<p>${escH(x)}</p>`).join('')}</footer>` : '');
  }

  // ---------- the screen ----------

  /** The app live, one typed line, the ledger under it. Done: the receipt, screenshots in it. */
  function view(M, T) {
    if (M.phase === 'idle') return `<div class="vd vd-ledger">${idle(M)}</div>`;
    if (M.phase === 'refused') return `<div class="vd vd-ledger">${refused(M)}</div>`;
    if (M.phase === 'running' || M.phase === 'starting') {
      return `<div class="vd vd-ledger working"><div class="vd-top"><p class="rt-label rec"><i class="dot"></i>Vandal · live</p><div data-k="tally">${tallyOf(M)}</div>${moveBtn(M)}</div><h1 class="vd-h3">${escH(M.headline)}</h1>`
        + `<div class="vd-frame" data-k="app">${liveApp(M, T)}</div>`
        + `<div data-k="now">${nowLine(M, 'typed')}</div>`
        + `<ol class="vd-ledger-rows" data-k="rows">${ledgerRows(M)}</ol></div>`;
    }
    return `<div class="vd vd-ledger done">${receipt(M)}</div>`;
  }

  // ---------- in the window ----------

  function mount(root, ctx) {
    let A = null, drawnKey = null, timer = null, pressed = false, shownPhase = null;
    const projectId = () => ctx.project() || '';
    async function load() {
      clearTimeout(timer);
      if (!projectId()) { const J = await ctx.listOf(null).catch(() => null); if (J && J.project) ctx.setProject(J.project); }
      A = await ctx.api('/api/vandal?project=' + encodeURIComponent(projectId())).catch(() => null);
      draw();
      const M = A ? model(A) : null;
      timer = setTimeout(load, M && (M.phase === 'running' || M.phase === 'starting') ? 700 : 5000);
    }
    function draw() {
      if (!A) return;
      const M = model(A);
      document.documentElement.dataset.vandal = M.phase;
      document.title = `Vandal · ${M.name}`;
      const key = [M.phase, M.run || '', JSON.stringify(M.receipt || null), M.move && M.move.kind].join('|');
      const html = view(M, ctx.T);
      if (key !== drawnKey || !root.querySelector('.vd')) {
        root.innerHTML = html; drawnKey = key; wire();
        // A new phase is a new screen: it starts at its top, wherever the press that started it was.
        if (M.phase !== shownPhase) { if (shownPhase !== null) scrollTo(0, 0); shownPhase = M.phase; }
      }
      else patch(html);
      typing();
    }
    /** While it runs only the parts that changed are drawn again: the live picture keeps streaming. */
    function patch(html) {
      const t = document.createElement('div');
      t.innerHTML = html;
      for (const part of t.querySelectorAll('[data-k]')) {
        const here = root.querySelector(`[data-k="${part.dataset.k}"]`);
        if (!here) { root.innerHTML = html; wire(); return; }
        // The line being typed is typed once: only new words replace it.
        if (part.dataset.k === 'now') {
          const a = part.querySelector('.vd-now'), b = here.querySelector('.vd-now');
          if (a && b && a.dataset.typed === b.dataset.typed && a.className === b.className) continue;
        }
        if (part.dataset.k === 'app') {
          const a = part.querySelector('[data-session]'), b = here.querySelector('img.vd-app:not(.next)');
          if ((a && a.dataset.session) === (b && b.dataset.session)) continue;
          // Between tries the last painted picture stays until the next one has painted: never a blank pane.
          if (b && !a) continue;
          if (b && a) {
            if (here.querySelector(`img.next[data-session="${a.dataset.session}"]`)) continue;
            here.querySelectorAll('img.next').forEach((x) => x.remove());
            const n = a.cloneNode(true); n.classList.add('next');
            const show = () => { if (!n.isConnected) return; here.querySelectorAll('img.vd-app').forEach((x) => { if (x !== n) x.remove(); }); n.classList.remove('next'); };
            n.addEventListener('load', show, { once: true });
            setTimeout(show, 2500);
            here.appendChild(n);
            continue;
          }
        }
        if (here.innerHTML !== part.innerHTML) here.innerHTML = part.innerHTML;
      }
    }
    /** Waiting writes itself (DESIGN-LANGUAGE, the second exception): the attempt's words, typed once. */
    let typed = null, typeTimer = null;
    function typing() {
      const el = root.querySelector('.vd-now.typed');
      if (!el) { typed = null; return; }
      const words = el.dataset.typed + '…';
      if (typed === words && el.querySelector('.vd-caret')) return;
      typed = words;
      clearInterval(typeTimer);
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = words; return; }
      let i = 0;
      el.innerHTML = '<span></span><i class="vd-caret"></i>';
      const s = el.firstChild;
      typeTimer = setInterval(() => { i++; s.textContent = words.slice(0, i); if (i >= words.length) clearInterval(typeTimer); }, 26);
    }
    const say = (k, words) => { const el = root.querySelector(`[data-said="${k}"]`); if (el) el.textContent = words; };
    const start = async (b, retry) => {
      if (pressed) return;
      pressed = true; b.disabled = true;
      const r = await ctx.api('/api/vandal', { project: projectId(), ...(retry ? { retry: true } : {}) }).catch(() => null);
      pressed = false;
      if (r && r.error) { b.disabled = false; say('move', r.error); }
      load();
    };
    function wire() {
      root.querySelectorAll('[data-move]').forEach((b) => b.onclick = async () => {
        const k = b.dataset.move;
        if (k === 'start' || k === 'again') start(b, false);
        else if (k === 'retry') start(b, true);
        else if (k === 'stop') { b.disabled = true; b.textContent = 'Stopping…'; await ctx.api('/api/vandal/stop', { project: projectId() }).catch(() => null); load(); }
        else if (k === 'space') { b.disabled = true; await ctx.api('/api/watch/spaces', { url: b.dataset.origin, test: true }).catch(() => null); start(b, false); }
        else if (k === 'share') openShare(model(A));
        else if (k === 'fix-all') {
          b.disabled = true;
          const r = await ctx.api('/api/vandal/fix-all', { project: projectId() }).catch(() => null);
          if (r && r.session) { drawnKey = null; await load(); say('move', `Sent ${r.sent === 1 ? 'it' : `all ${r.sent}`} to your agent.`); }
          else { b.disabled = false; say('move', (r && r.error) || 'It could not be sent.'); }
        }
      });
      root.querySelectorAll('.vd-shot').forEach((fig) => {
        preview(fig);
        const open = () => { const M = model(A), c = M.receipt && M.receipt.lines.find((x) => String(x.n) === fig.dataset.shot); if (c) openViewer(M, c, fig); };
        fig.addEventListener('click', open);
        fig.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); open(); } });
      });
    }
    /** Share: the picture they are about to post (Stamped first, the other designs one press away), the post's
        words to edit, then X, Copy or Save. Nothing is chosen for them and nothing is remembered. */
    function openShare(M) {
      if (!M.share || root.querySelector('.vd-share')) return;
      const D = M.share.designs, F = M.share.files;
      let design = D.length ? D[0].id : null, shape = 'landscape', blob = null;
      const now = () => D.find((x) => x.id === design) || D[0];
      const src = () => D.length ? file(M, now()[shape]) : '';
      const warm = () => { blob = null; const want = src(); fetch(want).then((r) => r.blob()).then((b) => { if (want === src()) blob = b; }).catch(() => {}); };
      const box = document.createElement('div');
      box.className = 'vd-share';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', 'Share the receipt');
      const pics = D.length ? `<p class="vd-small">This is the picture that goes out: only what is on the receipt, secrets still hidden.</p>`
        + `<img class="vd-share-img" alt="The share picture" src="${src()}">`
        + `<div class="vd-designs" role="group" aria-label="Design">${D.map((x, i) => `<button type="button" class="vd-design${i ? '' : ' on'}" data-design="${escH(x.id)}" aria-pressed="${i ? 'false' : 'true'}"><img alt="" src="${file(M, x.landscape)}"><span>${escH(x.name)}</span></button>`).join('')}</div>`
        + `<div class="vd-shape" role="group" aria-label="Shape"><button type="button" class="on" data-shape="landscape">Landscape</button><button type="button" data-shape="portrait">Portrait</button></div>`
        + `<label class="vd-post"><span class="rt-label">The post</span><textarea rows="2" maxlength="280">${escH(M.share.text)}</textarea></label>`
        + `<div class="vd-moves"><button class="rt-btn go" type="button" data-share="x">Post on X</button><button class="rt-quiet" type="button" data-share="copy">Copy image</button><a class="rt-quiet" data-share="save" href="${src()}">Save image</a></div>` : '';
      // The receipt itself, for a bug report or a message, and the moment's clip.
      const rest = `<div class="vd-share-rest">${F.image ? '<button class="rt-quiet" type="button" data-receipt="copy-image">Copy receipt</button>' : ''}`
        + `${F.image ? `<a class="rt-quiet" download="vandal-receipt-${escH(M.project)}.png" href="${file(M, F.image)}">Save receipt</a>` : ''}<button class="rt-quiet" type="button" data-receipt="copy-text">Copy as text</button><a class="rt-quiet" download="vandal-receipt-${escH(M.project)}.txt" href="${file(M, F.text)}">Save as text</a>`
        + `${M.share.clip ? `<button class="rt-quiet" type="button" data-clip="${M.share.clip}">Copy the moment as a clip</button>` : ''}</div>`;
      box.innerHTML = `<div class="vd-share-in"><div class="vd-top"><h2 class="vd-h2">Share</h2><button class="rt-quiet" type="button" data-share="close">Close</button></div>`
        + pics + rest + `<p class="vd-said" data-said="share" role="status"></p></div>`;
      root.appendChild(box);
      const img = box.querySelector('.vd-share-img'), save = box.querySelector('[data-share="save"]'), text = box.querySelector('textarea');
      const said = (w) => { box.querySelector('[data-said="share"]').textContent = w; };
      const show = () => { if (!img) return; img.src = src(); save.href = src(); save.download = `vandal-${M.project}-${design}-${shape}.png`; said(''); warm(); };
      show();
      box.querySelectorAll('[data-receipt]').forEach((b) => b.onclick = async () => {
        try {
          if (b.dataset.receipt === 'copy-text') await navigator.clipboard.writeText(A.receipt.text);
          else { const r = await fetch(file(M, F.image)).then((x) => x.blob()); await navigator.clipboard.write([new ClipboardItem({ 'image/png': r })]); }
          said(b.dataset.receipt === 'copy-text' ? 'Copied the receipt as text.' : 'Copied the receipt.');
        } catch (e) { said('It could not be copied here. Save it instead.'); }
      });
      box.querySelectorAll('[data-clip]').forEach((b) => b.onclick = async () => {
        const r = await ctx.api('/api/vandal/copy-clip', { project: projectId(), n: Number(b.dataset.clip) }).catch(() => null);
        said(r && r.ok ? 'Copied the clip. Paste it anywhere.' : (r && r.error) || 'It could not be copied.');
      });
      const close = () => { box.remove(); removeEventListener('keydown', esc); };
      const esc = (e) => { if (e.key === 'Escape') close(); };
      addEventListener('keydown', esc);
      box.addEventListener('click', (e) => { if (e.target === box) close(); });
      box.querySelectorAll('[data-design]').forEach((b) => b.onclick = () => {
        design = b.dataset.design;
        box.querySelectorAll('[data-design]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
        show();
      });
      box.querySelectorAll('[data-shape]').forEach((b) => b.onclick = () => {
        shape = b.dataset.shape;
        box.querySelectorAll('[data-shape]').forEach((x) => x.classList.toggle('on', x === b));
        show();
      });
      const copy = async () => { const b = blob || await fetch(src()).then((r) => r.blob()); await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]); };
      box.querySelector('[data-share="close"]').onclick = close;
      if (!D.length) return;
      box.querySelector('[data-share="copy"]').onclick = async () => { try { await copy(); said('Image copied.'); } catch (e) { said('It could not be copied here. Save it instead.'); } };
      // X's compose page carries words, not pictures: the picture is copied first, then the page opens with the post.
      box.querySelector('[data-share="x"]').onclick = async () => {
        let copied = true;
        try { await copy(); } catch (e) { copied = false; }
        window.open(`https://x.com/intent/tweet?text=${encodeURIComponent(text.value.trim())}`, '_blank', 'noopener');
        said(copied ? 'Image copied: paste it into the post.' : 'The post is open. Save the image and add it there.');
      };
    }
    load();
  }

  /** Plays the seconds before the moment into `play`, over `still`; `done` when it rests on the moment again. */
  function player(frames, play, still, ms) {
    let timers = [];
    const stop = () => { timers.forEach(clearTimeout); timers = []; play.hidden = true; still.style.visibility = ''; };
    const start = (done) => {
      stop();
      play.src = frames[0][0]; play.hidden = false; still.style.visibility = 'hidden';
      for (const [src, t] of frames.slice(1)) timers.push(setTimeout(() => { play.src = src; }, t));
      timers.push(setTimeout(() => { stop(); if (done) done(); }, Number(ms || 2600) + 250));
    };
    return { start, stop };
  }
  const framesOf = (el) => { try { return JSON.parse(el.dataset.frames || '[]'); } catch (e) { return []; } };
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** A card's picture previews itself (DESIGN-LANGUAGE, the sixth exception): hovered or focused, it grows a
      little and plays the seconds before the moment in place, muted, once; left, it is the moment again. */
  function preview(fig) {
    const frames = framesOf(fig);
    if (!frames.length) return;
    const P = player(frames, fig.querySelector('.vd-play'), fig.querySelector('.vd-still'), fig.dataset.ms);
    let warm = false;
    const preload = () => { if (warm) return; warm = true; for (const [src] of frames) { const i = new Image(); i.src = src; } };
    const on = () => { if (fig.dataset.back) { delete fig.dataset.back; return; } if (reducedMotion()) return; preload(); fig.classList.add('playing'); P.start(() => fig.classList.remove('playing')); };
    const off = () => { P.stop(); fig.classList.remove('playing'); };
    fig.addEventListener('pointerenter', on);
    fig.addEventListener('pointerleave', off);
    fig.addEventListener('focus', on);
    fig.addEventListener('blur', off);
  }

  /** The picture, large, over the page: the moment it broke playing when there is one, else the screenshot at
      full size. Esc, Close or a click outside it closes it, and focus goes back to the picture. */
  function openViewer(M, c, from) {
    if (document.querySelector('.vd-view')) return;
    const frames = c.live ? c.live.frames.map((f) => [file(M, f.file), f.t]) : [];
    const marks = (c.made || []).map((b) => `<i class="vd-made" style="${at(b)}" aria-hidden="true"></i>`).join('')
      + (c.press ? `<i class="vd-press" style="${at(c.press)}" aria-hidden="true"><b></b><b></b><b></b><b></b></i>` : '');
    const secs = c.live ? (c.live.ms / 1000).toFixed(1) : '';
    const box = document.createElement('div');
    box.className = 'vd-view';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', c.headline);
    box.innerHTML = `<div class="vd-view-in"${c.width && c.height ? ` style="--ar:${(c.width / c.height).toFixed(4)}"` : ''}><div class="vd-view-top">${stamp(c.again ? 'still' : c.status)}<p class="vd-view-h">${escH(c.headline)}</p><button class="rt-btn" type="button" data-view="close">Close</button></div>`
      + `<div class="vd-view-pic"${c.width && c.height ? ` style="aspect-ratio:${c.width} / ${c.height}"` : ''}><img class="vd-still" alt="${escH(c.headline)}" src="${file(M, c.still)}">${marks}${frames.length ? '<img class="vd-play" alt="" hidden>' : ''}</div>`
      + (frames.length ? `<p class="vd-view-cap"><span data-view="said">The ${secs} seconds before it broke</span><button class="rt-quiet" type="button" data-view="again">Play again</button></p>` : '')
      + '</div>';
    document.body.appendChild(box);
    const said = box.querySelector('[data-view="said"]');
    let P = null;
    if (frames.length) {
      P = player(frames, box.querySelector('.vd-play'), box.querySelector('.vd-still'), c.live.ms);
      const run = () => { box.classList.add('playing'); if (said) said.textContent = `The ${secs} seconds before it broke`; P.start(() => { box.classList.remove('playing'); if (said) said.textContent = 'The moment it broke'; }); };
      box.querySelector('[data-view="again"]').onclick = run;
      run();
    }
    const close = () => { if (P) P.stop(); box.remove(); removeEventListener('keydown', key, true); if (from && from.isConnected) { from.dataset.back = '1'; from.focus({ preventScroll: true }); } };
    const key = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      // Focus stays inside while it is open.
      if (e.key === 'Tab') { const all = [...box.querySelectorAll('button')]; const i = all.indexOf(document.activeElement); if (e.shiftKey ? i <= 0 : i === all.length - 1) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus(); } }
    };
    addEventListener('keydown', key, true);
    box.addEventListener('click', (e) => { if (e.target === box) close(); });
    box.querySelector('[data-view="close"]').onclick = close;
    box.querySelector('[data-view="close"]').focus({ preventScroll: true });
  }

  const api = { model, view, tallyLine, mount };
  if (typeof window !== 'undefined') window.retakeVandal = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
