/* Vandal's screen in the Watch window (/watch/vandal): let Retake loose on a project's app and see what broke.
 *
 * The app live, framed on where things happen; one typed line saying what is being tried; a ledger stamped
 * Held or Broke line by line. When it finishes, the result is the receipt at full width: what it is on top
 * (the verdict stamped, the headline, the spec sheet's plate, the one move), then each finding as a card under
 * its amber label (Broke with Before / When it broke, Worth a look), and What Vandal tried as a grid. Every
 * number is a count of something that happened. Its main move is Fix all.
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
        small: 'Only on this computer or a test space. Never a test that e\u2011mails real people.',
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
    return { n: l.n, status: l.status, again: !!l.again, headline: l.headline || l.note, before: l.before || '', after: l.after || '', label: l.label || l.shape, press: l.press || null, pressFrom: l.pressFrom || null, where: l.where || null, beforeStill: l.beforeStill || null, beforePress: l.beforePress || null, expected: l.expected || null, made: l.made || null, frame: l.frame || null, title: l.title, words: l.words, note: l.note, was: l.was, shape: l.shape, still: l.still || null, width: l.width || 0, height: l.height || 0,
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
  /** A framing shifted the least so a box sits inside it, with a little room; the same size, so both stills of a
      finding stay at one zoom. */
  function toward(f, b) {
    if (!f || !b) return f;
    const w = f.width, pad = 0.02;
    const axis = (at, lo, len) => (lo >= at && lo + len <= at + w) ? at : Math.min(Math.max(0, len + 2 * pad > w ? lo + len / 2 - w / 2 : lo - pad < at ? lo - pad : lo + len + pad - w), 1 - w);
    return { ...f, x: axis(f.x, b.x, b.width), y: axis(f.y, b.y, b.height) };
  }
  /** One finished still, framed the way the live view was, so the app reads at its own size; what was pressed
      and what one go made are marked only on the moment it broke. */
  function still(M, c, src, o) {
    o = o || {};
    const box = o.box !== undefined ? o.box : c.press;
    // The journey's framing, moved (never zoomed) so what is marked on this still is inside it.
    const f = toward(c.frame && c.frame.width > 0 && c.frame.width < 1 ? c.frame : null, (o.marks && c.where) || (o.press && box) || null);
    const fit = framing(f);
    const inFrame = (b) => (f ? { x: (b.x - f.x) / f.width, y: (b.y - f.y) / f.width, width: b.width / f.width, height: b.height / f.width } : b);
    const p = o.press && box ? inFrame(box) : null;
    const wh = o.marks && c.where ? inFrame(c.where) : null;
    // A duplicate: a faint outline on just the rows that one go made, so the picture counts what the line says.
    const made = o.marks ? (c.made || []).map((b) => `<i class="vd-made" style="${at(inFrame(b))}" aria-hidden="true"></i>`).join('') : '';
    const shape = c.width && c.height ? ` style="aspect-ratio:${c.width} / ${c.height}"` : '';
    return `<span class="${['vd-frm', f && 'framed'].filter(Boolean).join(' ')}"${shape}><img class="vd-still" alt="" src="${src}"${c.width ? ` width="${Math.round(c.width / 2)}" height="${Math.round(c.height / 2)}"` : ''}${fit}>`
      // The click: corner brackets snap around what was pressed, on the moment (Balanced, the brand board's pick).
      + made + (wh ? `<i class="vd-where rm-focus rm-mark broke" data-word="Broke"${wh.r ? ` data-r="${wh.r}"` : ''} style="${at(wh)}" aria-hidden="true"></i>` : '') + (p ? `<i class="vd-press rm-focus rm-mark rm-quiet" data-word="Pressed" style="${at(p)}" aria-hidden="true"></i>` : '') + '</span>';
  }
  /** A finding's pictures: with the seconds before it kept, "Before" and "When it broke" side by side at one
      height, so the difference shows without playing anything; else its one screenshot. Clicking, or Enter,
      opens them large (openViewer). */
  function liveShot(M, c, cls) {
    if (!c.still) return '';
    // Before and When it broke for what broke; Worth a look keeps its one screenshot.
    const before = c.status === 'broke' ? beforeOf(M, c) : null;
    const cap = captions(c);
    const one = (w, pic, line) => `<span class="vd-one"><span class="vd-lab">${w}</span>${pic}${line ? `<span class="vd-cap">${line}</span>` : ''}</span>`;
    const body = before
      ? `<span class="vd-two">${one('Before', still(M, c, before, { press: true, box: c.beforeStill ? c.beforePress : c.press }), cap.before)}${one('When it broke', still(M, c, file(M, c.still), { marks: true, press: !c.where }), cap.broke)}</span>`
      : `<span class="vd-one">${still(M, c, file(M, c.still), { marks: true, press: true })}${cap.single ? `<span class="vd-cap">${cap.single}</span>` : ''}</span>`;
    return `<figure class="${['vd-shot', cls, before && 'pair'].filter(Boolean).join(' ')}" tabindex="0" role="button" data-shot="${c.n}" aria-label="${before ? 'See before and when it broke, large' : 'See the picture large'}">${body}</figure>`;
  }
  /** The Before picture: the screen just before the try acted; for receipts made before that was kept, the
      first frame of the seconds before it broke. */
  const beforeOf = (M, c) => c.beforeStill ? file(M, c.beforeStill) : c.live && c.live.frames && c.live.frames.length ? file(M, c.live.frames[0].file) : null;
  /** One line under each still naming what is marked on it: the control in amber brackets, where it broke in red. */
  function captions(c) {
    const q = /“[^”]+”/.exec(c.words || '');
    const typing = c.shape === 'long-input' || c.shape === 'awkward-input';
    const control = q ? (typing ? `typed into ${escH(q[0])}` : `${escH(q[0])} pressed`) : (typing ? 'the field it typed into' : 'what it pressed');
    const pressed = c.press ? (c.pressFrom === 'last' ? `<b>In amber:</b> the last press` : `<b>In amber:</b> ${control}`) : '';
    const beforeMarked = c.beforeStill ? (c.beforePress ? `<b>In amber:</b> ${control}, just before` : 'Just before Vandal acted') : '';
    // what the picture shows where it broke, in the run's own words, when it said them
    const showed = /showed this: (.+?)\s*$/.exec(c.note || '');
    const saw = showed ? showed[1].replace(/^./, (x) => x.toLowerCase()) : null;
    const where = c.where ? `<b>In red:</b> ${saw ? escH(saw) : c.expected ? `it should show “${escH(c.expected.replace(/[.\s]+$/, ''))}”` : c.shape === 'long-input' ? 'where the 540 characters came back shorter' : 'what its check looked at'}` : '';
    const earlier = c.live && c.live.ms ? `${(c.live.ms / 1000).toFixed(1)} s earlier` : '';
    return { before: c.beforeStill ? beforeMarked : (pressed || earlier), broke: where || pressed, single: where || pressed };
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
  // Beside Let Vandal loose, the other way in: the person's coding agent runs it (brand.js, retakeAsk).
  const askLine = (M) => M.move && M.move.kind === 'start' && window.retakeAsk ? window.retakeAsk.html(window.retakeAsk.say.vandal(M.name), { id: 'askvandal', kind: 'vandal', place: 'parent' }) : '';
  const idle = (M) => `<section class="vd-idle"><p class="rt-label">Vandal</p><h1 class="vd-h">${escH(M.headline)}</h1>${M.line ? `<p class="vd-line">${escH(M.line)}</p>` : ''}<div class="vd-moves">${moveBtn(M)}</div>${M.small ? `<p class="vd-small">${escH(M.small)}</p>` : ''}${askLine(M)}</section>`;
  const refused = (M) => `<section class="vd-idle"><p class="rt-label">Vandal</p><h1 class="vd-h">${escH(M.headline)}</h1><p class="vd-line">${escH(M.line)}</p><div class="vd-moves">${moveBtn(M)}</div>${leftLine(M)}</section>`;

  /** Each kind of try in plain words, in the order Vandal tries them. */
  const KIND = { 'double-submit': 'Pressed twice', 'reload-midway': 'Reload midway', 'back-button': 'Back', 'long-input': 'Long text', 'awkward-input': 'Odd text', impatient: 'Not waiting' };
  const kindOf = (shape, label) => KIND[shape] || label || shape;
  /** Every try in the order it was made: the findings and what held, from the one receipt. */
  function triesOf(M) {
    const R = M.receipt;
    return [...R.lines.map((l) => ({ n: l.n, shape: l.shape, label: l.label, title: l.title, status: l.again ? 'broke' : l.status, again: l.again, said: l.headline })),
      ...(M.held || []).map((h) => ({ n: h.n, shape: h.shape, label: h.label, title: h.title, status: 'held', said: h.note }))].sort((a, b) => a.n - b.n);
  }
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  /** The top, as the spec sheet's plate (the look kept for Watch): the verdict stamped, the headline, then the
      plate: when, one reading, a segment per try with a line from each that broke to its name; then the move. */
  function plate(M) {
    const R = M.receipt, T = triesOf(M);
    const tried = T.length, broke = T.filter((t) => t.status === 'broke').length, look = T.filter((t) => t.status === 'look').length;
    const segs = T.map((t) => `<i class="vd-seg ${t.status}" title="${escH(`${kindOf(t.shape, t.label)} · ${t.title}`)}"></i>`).join('');
    const calls = T.map((t, i) => t.status !== 'broke' ? '' : `<span class="vd-line" style="--x:${((i + 0.5) / tried * 100).toFixed(3)}%"></span><span class="vd-call" style="--x:${((i + 0.5) / tried * 100).toFixed(3)}%"><b>${escH(kindOf(t.shape, t.label))}</b><span class="vd-call-t"> · ${escH(t.title)}</span></span>`).join('');
    const all = !broke && !look;
    return `<div class="vd-plate${all ? ' vd-all' : ''}"><div class="vd-band"><span><b>Last go</b> · ${count(tried, 'try', 'tries')}</span>${R.when ? `<span>${escH(R.when)}</span>` : ''}</div>`
      + `<div class="vd-read"><b>${tried - broke}</b><span>of ${tried} held</span>${look ? `<em>${count(look, 'worth a look', 'worth a look')}</em>` : ''}</div>`
      + (all ? '' : `<div class="vd-bar" style="--n:${tried}" aria-hidden="true">${segs}</div>`)
      + (calls ? `<div class="vd-calls">${calls}</div>` : '') + '</div>';
  }

  /** What Vandal tried: one row per test, one column per kind of try, each cell how it went. Held reads its line
      on hover or focus; broke and worth a look go to their card. */
  function triedGrid(M) {
    const T = triesOf(M);
    if (!T.length) return '';
    const kinds = Object.keys(KIND).filter((k) => T.some((t) => t.shape === k)).concat([...new Set(T.map((t) => t.shape))].filter((k) => !KIND[k]));
    const tests = [...new Set(T.map((t) => t.title))];
    const mark = { held: '✓', fixed: '✓', broke: '✕', look: '△' };
    const word = { held: 'held', fixed: 'fixed', broke: 'broke', look: 'worth a look' };
    const cell = (t, k) => {
      if (!t) return '<td><span class="vd-cell none" aria-label="Not tried">–</span></td>';
      const label = `${kindOf(k, t.label)} on ${t.title}: ${word[t.status]}. ${t.said || ''}`;
      const inner = `<i aria-hidden="true">${mark[t.status]}</i><span class="vd-tip" aria-hidden="true">${escH(t.said || '')}</span>`;
      return t.status === 'held' ? `<td><span class="vd-cell held" tabindex="0" role="img" aria-label="${escH(label)}" data-said="${escH(t.said || '')}">${inner}</span></td>`
        : `<td><a class="vd-cell ${t.status}" href="#vd-n-${t.n}" data-to="${t.n}" aria-label="${escH(label)}" data-said="${escH(t.said || '')}">${inner}</a></td>`;
    };
    const rows = tests.map((title) => `<tr><th scope="row">${escH(title)}</th>${kinds.map((k) => cell(T.find((t) => t.title === title && t.shape === k), k)).join('')}</tr>`).join('');
    const broke = T.filter((t) => t.status === 'broke').length;
    const line = broke ? `Every try on every test: what held, and the ${broke === 1 ? 'one thing' : `${broke} things`} that broke.` : 'Every try on every test: nothing broke.';
    return `<p class="vd-tried-line">${line}</p><div class="vd-tried-wrap"><table class="vd-tried"><thead><tr><td></td>${kinds.map((k) => `<th scope="col">${escH(kindOf(k))}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div><p class="vd-tip-line" data-tipline aria-live="polite"></p>`;
  }

  /** The receipt, full size: what this is and the one move on top, then each finding as a card under its label. */
  function receipt(M) {
    const R = M.receipt;
    const sec = (label, body, cls) => body ? `<section class="vd-sec ${cls || ''}"><h2 class="vd-part">${label}</h2>${body}</section>` : '';
    const anyBroke = R.lines.some((l) => l.status === 'broke');
    const head = `<header class="vd-head"><span class="vd-verdict${anyBroke ? ' broke' : ''}" aria-hidden="true">${anyBroke ? 'Broke' : 'All held'}</span><p class="rt-label">Vandal</p><h1 class="vd-h">${escH(M.headline)}</h1>`
      + `<p class="vd-sub">${escH(M.closer || '')}${M.stopped ? ' Stopped before the end.' : ''}</p>${plate(M)}${moves(M)}</header>`;
    // The same finding on another test is said once: the next card says it is the same, its test under it.
    const said = new Set();
    const card = (c, size) => {
      const heading = said.has(c.status + '|' + c.headline) ? 'The same, in another test.' : c.headline;
      said.add(c.status + '|' + c.headline);
      const pic = c.status === 'fixed' ? '' : liveShot(M, c);
      const pair = /class="vd-shot[^"]*pair/.test(pic);
      const two = c.before ? `<dl class="vd-ba"><div><dt>Before the fix</dt><dd>${escH(c.before)}</dd></div><div><dt>After the fix</dt><dd>${escH(c.after)}</dd></div></dl>` : '';
      return `<article class="vd-card ${size} ${c.status}${pic ? '' : ' bare'}${pair && size === 'big' ? ' wide' : ''}" id="vd-n-${c.n}" data-n="${c.n}">${pic ? `<div class="vd-pic">${pic}</div>` : ''}`
        + `<div class="vd-txt">${stamp(c.again ? 'still' : c.status)}<h3 class="vd-card-h">${escH(heading)}</h3>`
        + `<p class="vd-did">${escH(c.words)}.</p>${two}<p class="rt-label vd-test">${escH(c.title)}</p></div></article>`;
    };
    const of = (st) => R.lines.filter((c) => c.status === st);
    const broke = of('broke').map((c) => card(c, 'big')).join('');
    const fixed = of('fixed').map((c) => card(c, 'small')).join('');
    const look = of('look').map((c) => card(c, 'small')).join('');
    const foot = [M.problem, ...(M.left || []), R.leftRows].filter(Boolean);
    return head + sec('Broke', broke) + sec('Fixed', fixed ? `<div class="vd-grid">${fixed}</div>` : '') + sec('Worth a look', look ? `<div class="vd-grid">${look}</div>` : '')
      + sec('What Vandal tried', triedGrid(M), 'vd-tried-sec')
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


  /** Retake's motion (/motion.js, loaded by the window): the timings every replay shares. */
  const motion = () => (typeof window !== 'undefined' && window.RetakeMotion) || null;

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
        // Into the ledger: the run's last screen fades out over the receipt, already drawn under it.
        const Mo = motion(), into = Mo && (shownPhase === 'running' || shownPhase === 'starting') && M.phase !== shownPhase;
        if (into) Mo.ghost(root, () => { root.innerHTML = html; }, Mo.T.fade.ledger, { height: false, freeze: 'img.vd-app' });
        else root.innerHTML = html;
        drawnKey = key; wire();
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
            // Once the next one has painted, it is shown under the last, which fades out over it (Retake's frame change).
            const show = () => {
              if (!n.isConnected || !n.classList.contains('next')) return;
              const old = Array.from(here.querySelectorAll('img.vd-app')).filter((x) => x !== n), Mo = motion();
              n.classList.remove('next');
              if (!Mo || Mo.reduced() || !old.length) { old.forEach((x) => x.remove()); return; }
              here.insertBefore(n, here.firstChild);
              for (const x of old) {
                if (!x.getAttribute('style')) Object.assign(x.style, { position: 'absolute', inset: '0' });
                x.animate([{ opacity: 1 }, { opacity: 0 }], { duration: Mo.T.fade.frames, easing: Mo.T.framesEase, fill: 'forwards' }).addEventListener('finish', () => x.remove());
              }
            };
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
    /** Each change mark's room, word and number kept clear of what it sits over (RetakeMotion.placeMark). */
    /** On a phone each marked picture is shown close on what it marks (the app's words about 9px), the whole mark
        in view with 12px of room, and its edges moved out to plain columns and rows so no word or line is cut. The
        two pictures of a pair are framed the same, on both their marks, at one zoom. */
    function closeUp(pairs) {
      if (innerWidth >= 600) return null;
      const all = pairs.flatMap(({ frm }) => [...frm.querySelectorAll('.rm-mark')]);
      const img = pairs[0].img, frm0 = pairs[0].frm;
      if (!all.length || !img.naturalWidth) return null;
      const pc = (v) => (parseFloat(v) || 0) / 100;
      const boxOf = (e) => { const o = e.dataset.at ? JSON.parse(e.dataset.at) : { x: pc(e.style.left), y: pc(e.style.top), w: pc(e.style.width), h: pc(e.style.height) }; e.dataset.at = JSON.stringify(o); return o; };
      const bs = all.map(boxOf);
      const x0 = Math.min(...bs.map((b) => b.x)), y0 = Math.min(...bs.map((b) => b.y)), x1 = Math.max(...bs.map((b) => b.x + b.w)), y1 = Math.max(...bs.map((b) => b.y + b.h));
      const W = frm0.clientWidth, room = 12 / W, NW = img.naturalWidth, NH = img.naturalHeight;
      // every picture's pixels: an edge is plain only where it is plain in each of them
      const pxs = pairs.map(({ img: im }) => { try { const c = document.createElement('canvas'); c.width = NW; c.height = NH; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, NW, NH); return g.getImageData(0, 0, NW, NH).data; } catch (e) { return null; } }).filter(Boolean);
      const lum = (px, x, y) => { const i = (y * NW + x) * 4; return 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]; };
      const flat = (pts) => pxs.every((px) => { let lo = 255, hi = 0; for (const [x, y] of pts) { const l = lum(px, x, y); lo = Math.min(lo, l); hi = Math.max(hi, l); } return hi - lo < 18; });
      const col = (fx, a, b) => { const x = Math.max(0, Math.min(NW - 1, Math.round(fx * NW))), pts = []; for (let y = Math.max(0, Math.round(a * NH)); y < Math.min(NH, Math.round(b * NH)); y += 2) pts.push([x, y]); return flat(pts); };
      const row = (fy, a, b) => { const y = Math.max(0, Math.min(NH - 1, Math.round(fy * NH))), pts = []; for (let x = Math.max(0, Math.round(a * NW)); x < Math.min(NW, Math.round(b * NW)); x += 2) pts.push([x, y]); return flat(pts); };
      const read = 9 / (13 * W / (NW / 2));
      let f = Math.max(1, Math.min(3, read, (1 - 2 * room) / Math.max(0.02, x1 - x0), (1 - 2 * room) / Math.max(0.02, y1 - y0)));
      let cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      for (let pass = 0; pass < 3; pass++) {
        let L = cx - 0.5 / f, R = cx + 0.5 / f, T = cy - 0.5 / f, B = cy + 0.5 / f;
        while (L > 0 && !col(L, T, B)) L -= 2 / NW;
        while (R < 1 && !col(R, T, B)) R += 2 / NW;
        const span = Math.min(1, Math.max(R - L, B - T));
        f = Math.max(1, Math.min(f, 1 / span)); cx = (L + R) / 2;
      }
      // the top and bottom on plain rows: the centre moved, a little at a time, until both edges are between lines
      const h = 0.5 / f; let best = cy;
      for (let d = 0; d <= 0.2; d += 1 / NH) { const ok = (c) => row(Math.max(0, c - h), cx - h, cx + h) && row(Math.min(1, c + h) - 1 / NH, cx - h, cx + h); if (ok(cy + d)) { best = cy + d; break; } if (ok(cy - d)) { best = cy - d; break; } }
      cy = best;
      const cl = (v, lo) => Math.max(lo, Math.min(0, v));
      const tx = cl(0.5 - f * cx, 1 - f), ty = cl(0.5 - f * cy, 1 - f);
      for (const { frm, img: im } of pairs) {
        im.style.transformOrigin = '0 0'; im.style.transform = `translate(${tx * 100}%, ${ty * 100}%) scale(${f})`;
        frm.querySelectorAll('.rm-mark').forEach((e) => { const b = boxOf(e); Object.assign(e.style, { left: (tx + f * b.x) * 100 + '%', top: (ty + f * b.y) * 100 + '%', width: f * b.w * 100 + '%', height: f * b.h * 100 + '%' }); });
      }
      return { f, tx, ty };
    }
    function placeMarks() {
      const Mo = motion(); if (!Mo || !Mo.placeMark) return;
      // each figure's pictures together (a pair is framed alike), else each picture on its own
      const groups = [...root.querySelectorAll('.vd-shot')].map((fig) => [...fig.querySelectorAll('.vd-frm')].map((frm) => ({ frm, img: frm.querySelector('img') })).filter((x) => x.img))
        .filter((g) => g.length && g.some((x) => x.frm.querySelector('.rm-mark')));
      for (const g of groups) {
        const go = () => {
          if (!g.every((x) => x.img.complete && x.img.naturalWidth)) return;
          const view = closeUp(g);
          for (const { frm, img } of g) {
            const k = img.naturalWidth ? frm.clientWidth / (img.naturalWidth / 2) * (view ? view.f : 1) : 1;
            frm.querySelectorAll('.rm-mark').forEach((e) => Mo.placeMark(e, { img, fit: true, ...(view ? { view } : {}), ...(e.dataset.r ? { radius: Number(e.dataset.r) * k } : {}) }));
          }
        };
        if (g.every((x) => x.img.complete && x.img.naturalWidth)) go(); else g.forEach((x) => x.img.addEventListener('load', go, { once: true }));
      }
    }
    function wire() {
      placeMarks();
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
        const open = () => { const M = model(A), c = M.receipt && M.receipt.lines.find((x) => String(x.n) === fig.dataset.shot); if (c) openViewer(M, c, fig); };
        fig.addEventListener('click', open);
        fig.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); open(); } });
      });
      // What Vandal tried: a held cell reads its line; broke and worth a look go to their card and ring it.
      const tipLine = root.querySelector('[data-tipline]');
      root.querySelectorAll('.vd-cell[data-said]').forEach((cell) => {
        const show = () => { if (tipLine) tipLine.textContent = cell.dataset.said; };
        cell.addEventListener('focus', show);
        cell.addEventListener('pointerenter', show);
        if (cell.dataset.to) cell.addEventListener('click', (e) => {
          const card = root.querySelector(`#vd-n-${cell.dataset.to}`);
          if (!card) return;
          e.preventDefault();
          card.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
          card.classList.remove('rung'); void card.offsetWidth; card.classList.add('rung');
          setTimeout(() => card.classList.remove('rung'), 1800);
        });
      });
      layAll();
    }
    // The plate's lines, laid out again when the width changes.
    const layAll = () => root.querySelectorAll('.vd-calls').forEach(lay);
    addEventListener('resize', () => { clearTimeout(layAll.t); layAll.t = setTimeout(layAll, 120); });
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
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** The plate's lines laid out so none crosses a name (as the spec sheet's lay): a name runs right from its line,
      or hangs left of it near the plate's right edge, and sits on a row below every line its words pass over,
      so a line never runs through a name; two names on one row never overlap. Always ends: a name that would
      pass over a line which passes over it in turn is cut short with an ellipsis instead. */
  function lay(calls) {
    const W = calls.clientWidth;
    if (!W) return;
    const it = [...calls.querySelectorAll('.vd-call')].map((c) => {
      c.style.maxWidth = ''; c.classList.remove('right');
      const x = parseFloat(c.style.getPropertyValue('--x')) / 100 * W, w = Math.min(c.scrollWidth + 14, W);
      return { c, line: c.previousElementSibling, x, w, right: false, a: x, b: Math.min(W, x + w), row: 0 };
    });
    const over = (p, q) => q.x >= p.a - 4 && q.x <= p.b + 4;
    // A name runs right from its line; one that would run off the edge hangs left instead, but only over open
    // plate (no other line under it), else it is cut short. So no two names ever sit over each other's lines.
    for (const p of it) if (p.x + p.w > W && p.x - p.w >= 0) {
      const a = p.x - p.w;
      if (!it.some((q) => q !== p && q.x >= a - 4 && q.x <= p.x + 4)) Object.assign(p, { right: true, a, b: p.x });
    }
    for (let k = 0, moved = true; moved && k < it.length * 3; k++) {
      moved = false;
      for (const p of it) {
        let row = 0;
        for (const q of it) if (q !== p && over(p, q)) row = Math.max(row, q.row + 1);
        for (const q of it) if (q !== p && q.row === row && !(p.b < q.a - 8 || p.a > q.b + 8) && q.x < p.x) row = Math.max(row, q.row + 1);
        if (row !== p.row) { p.row = row; moved = true; }
      }
    }
    for (const p of it) {
      for (const e of [p.c, p.line]) e.style.setProperty('--row', String(p.row));
      p.c.classList.toggle('right', p.right);
      p.c.style.maxWidth = `${Math.max(24, p.b - p.a)}px`;
    }
    calls.style.setProperty('--rows', String(Math.max(0, ...it.map((p) => p.row)) + 1));
  }

  /** The pictures, large, over the page: Before and When it broke side by side, with a quiet "Play the moment,
      slowed" that plays the seconds between them at half speed, once; else the one screenshot at full size.
      Esc, Close or a click outside closes it, and focus goes back to the picture. */
  function openViewer(M, c, from) {
    if (document.querySelector('.vd-view')) return;
    const frames = c.live && c.live.frames ? c.live.frames.map((f) => [file(M, f.file), f.t]) : [];
    const bracket = (x) => x ? `<i class="vd-press rm-focus rm-mark rm-quiet" data-word="Pressed" style="${at(x)}" aria-hidden="true"></i>` : '';
    const brackets = bracket(c.press), beforeSrc = c.status === 'broke' ? beforeOf(M, c) : null;
    const marks = (c.made || []).map((b) => `<i class="vd-made" style="${at(b)}" aria-hidden="true"></i>`).join('')
      + (c.where ? `<i class="vd-where rm-focus rm-mark broke" data-word="Broke"${c.where.r ? ` data-r="${c.where.r}"` : ''} style="${at(c.where)}" aria-hidden="true"></i>` : brackets);
    const cap = captions(c), capLine = (x) => x ? `<p class="vd-cap">${x}</p>` : '';
    const ar = c.width && c.height ? c.width / c.height : 1.6;
    const pic = (src, alt, extra) => `<div class="vd-view-pic" style="aspect-ratio:${ar.toFixed(4)}"><img class="vd-still" alt="${escH(alt)}" src="${src}">${extra || ''}</div>`;
    const pair = !!beforeSrc;
    const box = document.createElement('div');
    box.className = 'vd-view' + (pair ? ' pair' : '');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', c.headline);
    box.innerHTML = `<div class="vd-view-in" style="--ar:${(pair ? ar * 2 : ar).toFixed(4)}"><div class="vd-view-top">${stamp(c.again ? 'still' : c.status)}<p class="vd-view-h">${escH(c.headline)}</p><button class="rt-btn" type="button" data-view="close">Close</button></div>`
      + (pair ? `<div class="vd-view-two"><div><p class="vd-lab">Before</p>${pic(beforeSrc, 'Before', bracket(c.beforeStill ? c.beforePress : c.press))}${capLine(cap.before)}</div><div><p class="vd-lab">When it broke</p>${pic(file(M, c.still), 'When it broke', `${marks}<img class="vd-play" alt="" hidden>${c.live && c.live.clip ? '<video class="vd-clip" muted playsinline preload="auto" hidden></video>' : ''}`)}${capLine(cap.broke)}</div></div>`
        : pic(file(M, c.still), c.headline, marks) + capLine(cap.single))
      + (frames.length ? '<p class="vd-view-cap"><button class="rt-quiet" type="button" data-view="play">Play the moment, slowed</button></p>' : '')
      + '</div>';
    document.body.appendChild(box);
    let stopPlay = () => {};
    if (frames.length) {
      const btn = box.querySelector('[data-view="play"]'), right = box.querySelectorAll('.vd-view-pic')[1];
      const still = right.querySelector('.vd-still'), video = right.querySelector('.vd-clip'), play = right.querySelector('.vd-play');
      const done = () => { box.classList.remove('playing'); btn.textContent = 'Play the moment, slowed'; btn.disabled = false; };
      btn.onclick = () => {
        btn.disabled = true; btn.textContent = 'Playing at half speed…'; box.classList.add('playing');
        if (video) {
          video.src = file(M, c.live.clip);
          const end = () => { video.hidden = true; still.style.visibility = ''; done(); };
          video.onended = end; video.onerror = end;
          video.hidden = false; still.style.visibility = 'hidden';
          video.currentTime = 0; video.playbackRate = 0.5;
          const p = video.play(); if (p && p.catch) p.catch(end);
          stopPlay = () => { video.pause(); end(); };
        } else {
          // No clip: the frames themselves, at half speed.
          const P = player(frames.map(([src, t]) => [src, t * 2]), play, still, (c.live.ms || 2600) * 2);
          P.start(done); stopPlay = () => { P.stop(); done(); };
        }
      };
    }
    const close = () => { stopPlay(); box.remove(); removeEventListener('keydown', key, true); if (from && from.isConnected) from.focus({ preventScroll: true }); };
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
