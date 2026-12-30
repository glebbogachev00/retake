/* Vandal's screen in the Watch window (/watch/vandal): let Retake loose on a project's app and see what broke.
 *
 * One model, three views across the spectrum, switched in place by Retake Prototype's one name:
 * localStorage["retake.version"] and the `retake:version` event (docs/prototype.md). The views share the
 * model, the data and every control; nothing set is the current view.
 *
 *   current     The ledger         minimal    the app live, one typed line, a ledger stamped line by line;
 *                                             then the receipt as a till slip, screenshots in it
 *   caught      Caught in the act  balanced   the app live beside a stack of attempts that land stamped;
 *                                             then the chosen line's live screenshot large beside the slip
 *   damage      Total damage       maximal    "Vandal is loose in <App>." in large type, each verdict stamped
 *                                             across the live app; then TOTAL DAMAGE, poster-sized
 *
 * When it finishes, the result is a receipt ("Total damage"): the app and the time, Tried · Held · Broke,
 * one line per broken thing with its screenshot and live screenshot, one line of what held, and TOTAL
 * DAMAGE. Every number is a count of something that happened. Its main move is Fix all.
 *
 * The words are in the voice Gleb picked (30 Dec 2026): few words, total confidence, one wink. The joke is
 * on the app or the bug, never the person; every line says what is really being tried; no exclamation marks.
 *
 * The model and the views are plain functions of the window's answer (GET /api/vandal), so they can be
 * read without a browser: window.retakeVandal.model(answer) and .view(model, version).
 */
(function () {
  'use strict';
  const IDS = ['current', 'caught', 'damage'];
  const NAMES = { current: 'The ledger', caught: 'Caught in the act', damage: 'Total damage' };
  const escH = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const STAMP = { broke: 'Broke', held: 'Held', look: 'Look', fixed: 'Fixed', still: 'Still broken' };

  function pickVersion(raw) { return IDS.indexOf(raw) >= 0 ? raw : 'current'; }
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
      return { ...base, phase: 'refused', headline: 'Vandal didn’t start.', line: S.refused || '',
        left: (S.skipped || []).map((k) => `Skipped ${k.title}: ${k.why}.`),
        move: space ? { kind: 'space', words: `Yes, ${hostOf(space.origin)} is a test space`, origin: space.origin } : { kind: 'back', words: `Back to ${name}` } };
    }
    // Finished: the receipt, decided. Its main move is Fix all; once everything broken is with the agent, Retry what broke.
    const R = a.receipt || { when: '', counts: { tried: 0, held: 0, broke: 0, look: 0, fixed: 0 }, countsLine: 'Tried 0', damage: 'TOTAL DAMAGE: nothing broke', held: null, lines: [], unsent: 0, files: null };
    const broke = R.lines.filter((l) => l.status === 'broke');
    const sentAll = broke.length > 0 && R.unsent === 0;
    const move = R.unsent ? { kind: 'fix-all', words: R.unsent === 1 && broke.length === 1 ? 'Fix it' : `Fix all ${R.unsent}` }
      : sentAll ? { kind: 'retry', words: 'Retry what broke' } : { kind: 'again', words: 'Let Vandal loose again' };
    return { ...base, phase: S.phase === 'failed' ? 'failed' : 'done', stopped: S.phase === 'stopped', run: S.run, problem: S.problem || '',
      headline: broke.length ? `Total damage: ${broke.length} thing${broke.length === 1 ? '' : 's'} broke.` : R.damage,
      receipt: { ...R, lines: R.lines.map(line) }, counts: R.counts, damage: R.damage,
      // One broken line: Fix it is its Send to agent, so the line does not carry a second one.
      lineSend: broke.length > 1, sentAll,
      after: sentAll ? 'With your agent. Once it is fixed, retry what broke.' : '',
      left: (S.skipped || []).map((k) => `Skipped ${k.title}: ${k.why}.`), move,
      // Sharing is the person's press, never automatic, and shows the picture before anything leaves.
      // Every design from the board, Stamped first; nothing chosen is remembered.
      share: R.designs && R.designs.length ? { designs: R.designs, text: R.post ? R.post.text : '' } : null,
      quiet: [move.kind !== 'retry' && broke.length ? { kind: 'retry', words: 'Retry what broke' } : null, move.kind !== 'again' ? { kind: 'again', words: 'Let Vandal loose again' } : null].filter(Boolean) };
  }
  function line(l) {
    return { n: l.n, status: l.status, again: !!l.again, label: l.label || l.shape, press: l.press || null, frame: l.frame || null, title: l.title, words: l.words, note: l.note, was: l.was, shape: l.shape, still: l.still || null, width: l.width || 0, height: l.height || 0,
      live: l.live && l.live.frames && l.live.frames.length ? l.live : null, sent: !!l.sent };
  }

  // ---------- pieces every view uses ----------

  const file = (M, rel) => `/vandal-files/${encodeURIComponent(M.project)}/${rel.split('/').map(encodeURIComponent).join('/')}`;
  const stamp = (v, cls) => `<span class="vd-stamp ${cls || ''}" data-verdict="${escH(v)}">${STAMP[v] || ''}</span>`;
  /** The app, live: the attempt's own Watch session, streamed by the window. */
  // Framed on the part of the app where things happen (the same for the journey's whole run), so its text reads.
  const framing = (f) => f && f.width > 0 && f.width < 1 ? ` style="position:absolute;width:${(100 / f.width).toFixed(3)}%;height:${(100 / f.width).toFixed(3)}%;left:${(-f.x / f.width * 100).toFixed(3)}%;top:${(-f.y / f.width * 100).toFixed(3)}%;object-fit:fill"` : '';
  const liveApp = (M, T) => M.now && M.now.session
    ? `<img class="vd-app" alt="The app, live" data-session="${escH(M.now.session)}"${framing(M.now.frame)} src="/api/watch/${encodeURIComponent(M.now.session)}/live.mjpg?t=${encodeURIComponent(T || '')}">`
    : `<span class="vd-app vd-app-wait">${escH(M.phase === 'starting' ? 'Opening the app…' : 'Opening the next one…')}</span>`;
  /** A live screenshot: the moment at 2×, and the 2–3 seconds before it, played while it is held. */
  /** The moment's caption: the run is over, so it is a moment to replay, never "Live". */
  const holdLine = (c, cls) => c.live ? `<p class="vd-hold${cls ? ' ' + cls : ''}">Hold to play the moment it broke · ${(c.live.ms / 1000).toFixed(1)} s</p>` : '';
  /** A live screenshot: the moment at 2×, and the 2–3 seconds before it, played while it is held. Framed the
      way the live view was, so the app reads at its own size; the caption under it unless `caption` is false. */
  function liveShot(M, c, cls, o) {
    if (!c.still) return '';
    o = o || {};
    const frames = c.live ? escH(JSON.stringify(c.live.frames.map((f) => [file(M, f.file), f.t]))) : '';
    const secs = c.live ? (c.live.ms / 1000).toFixed(1) : '';
    const f = c.frame && c.frame.width > 0 && c.frame.width < 1 ? c.frame : null;
    const fit = framing(f);
    // What was pressed, placed inside the framing.
    const p = c.press ? (f ? { x: (c.press.x - f.x) / f.width, y: (c.press.y - f.y) / f.width, width: c.press.width / f.width, height: c.press.height / f.width } : c.press) : null;
    return `<figure class="vd-shot ${cls || ''}${c.live ? ' is-live' : ''}${f ? ' framed' : ''}" tabindex="0" data-shot="${c.n}"${c.live ? ` data-frames="${frames}" data-ms="${c.live.ms}" aria-label="Live screenshot. Hold to play the ${secs} seconds before it broke."` : ' aria-label="Screenshot"'}>`
      + `<img class="vd-still" alt="" src="${file(M, c.still)}"${c.width ? ` width="${Math.round(c.width / 2)}" height="${Math.round(c.height / 2)}"` : ''}${fit}>`
      // The click: corner brackets snap around what was pressed, on the moment (Balanced, the brand board's pick).
      + (p ? `<i class="vd-press" style="left:${(p.x * 100).toFixed(2)}%;top:${(p.y * 100).toFixed(2)}%;width:${(p.width * 100).toFixed(2)}%;height:${(p.height * 100).toFixed(2)}%" aria-hidden="true"><b></b><b></b><b></b><b></b></i>` : '')
      + (c.live ? `<img class="vd-play" alt="" hidden${fit}>` : '')
      + '</figure>'
      + (o.caption === false ? '' : holdLine(c));
  }
  /** A line's own moves: Send to agent (when Fix all is not the same press), Copy, Copy as clip. */
  function acts(M, c) {
    const canSend = c.status === 'look' || (c.status === 'broke' && M.lineSend);
    const send = c.sent ? '<span class="vd-sent">With your agent</span>' : canSend ? `<button class="rt-quiet vd-send" type="button" data-send="${c.n}">Send to agent</button>` : '';
    const copy = c.still && c.status !== 'fixed' ? `<button class="rt-quiet" type="button" data-copy="${c.n}">Copy</button>` : '';
    const clip = c.live && c.live.clip && c.status !== 'fixed' ? `<button class="rt-quiet" type="button" data-clip="${c.n}">Copy as clip</button>` : '';
    return send || copy || clip ? `<div class="vd-acts">${send}${copy}${clip}<span class="vd-said" data-said="${c.n}" role="status"></span></div>` : '';
  }
  const moveBtn = (M, cls) => {
    const m = M.move;
    if (m.kind === 'wait') return `<p class="vd-small">${escH(m.words)}.</p>`;
    if (m.kind === 'back') return `<a class="rt-btn" href="/watch">${escH(m.words)}</a>`;
    if (m.kind === 'stop') return `<button class="rt-quiet vd-stop" type="button" data-move="stop">${escH(m.words)}</button>`;
    return `<button class="rt-btn ${cls || 'go'}" type="button" data-move="${m.kind}"${m.origin ? ` data-origin="${escH(m.origin)}"` : ''}>${escH(m.words)}</button>`;
  };
  const quietMoves = (M) => (M.quiet || []).map((q) => `<button class="rt-quiet" type="button" data-move="${q.kind}">${escH(q.words)}</button>`).join('');
  const moves = (M, cls) => `<div class="vd-moves">${moveBtn(M, cls)}${M.share ? '<button class="rt-quiet" type="button" data-move="share">Share</button>' : ''}${quietMoves(M)}<span class="vd-said" data-said="move" role="status"></span></div>${M.after ? `<p class="vd-small">${escH(M.after)}</p>` : ''}`;
  const backLink = (M) => `<a class="back" href="/watch">‹ ${escH(M.name)}</a>`;
  const leftLine = (M) => M.left && M.left.length ? `<p class="vd-left">${escH(M.left.join(' '))}</p>` : '';
  const ledgerRows = (M) => (M.landed || []).map((x) => `<li class="vd-row" data-n="${x.n}"><span class="vd-w">${escH(x.words)}</span>${stamp(x.verdict)}</li>`).join('');
  const nowLine = (M, cls) => `<p class="vd-now ${cls || ''}" data-typed="${escH(M.now.words)}">${escH(M.now.words)}…</p>${M.wait ? `<p class="vd-small vd-wait">${escH(M.wait)}</p>` : ''}`;
  const tallyOf = (M, cls) => `<p class="vd-tally ${cls || ''}" aria-live="polite">${escH(M.tallyLine || (M.retrying ? 'Trying again' : 'Nothing back yet'))}</p>`;
  const idle = (M, cls) => `<section class="vd-idle ${cls || ''}"><p class="rt-label">Vandal</p><h1 class="vd-h">${escH(M.headline)}</h1>${M.line ? `<p class="vd-line">${escH(M.line)}</p>` : ''}<div class="vd-moves">${moveBtn(M)}</div>${M.small ? `<p class="vd-small">${escH(M.small)}</p>` : ''}</section>`;
  const refused = (M, cls) => `<section class="vd-idle ${cls || ''}"><p class="rt-label">Vandal</p><h1 class="vd-h">${escH(M.headline)}</h1><p class="vd-line">${escH(M.line)}</p><div class="vd-moves">${moveBtn(M)}</div>${leftLine(M)}</section>`;

  /** The receipt: a till slip. `pics`: how each line shows its screenshot (full, thumb, poster or none). */
  function slip(M, o) {
    const R = M.receipt;
    const rows = R.lines.map((c) => `<div class="vd-ln ${c.status}${o.on === c.n ? ' on' : ''}" data-n="${c.n}"${o.pick ? ' data-pick="1"' : ''}>`
      + `<p class="vd-ln-top">${stamp(c.again ? 'still' : c.status, o.big ? 'big' : '')}<span class="vd-ln-w">${escH(c.words)}.</span></p>`
      + `${c.was ? `<p class="vd-ln-of">${escH(c.was)}</p>` : ''}<p class="vd-ln-note">${escH(c.note)}</p><p class="vd-ln-of">${escH(c.title)}</p>`
      + (o.pics === 'none' || c.status === 'fixed' ? '' : liveShot(M, c, o.pics))
      + (c.status === 'fixed' ? '' : acts(M, c)) + '</div>').join('');
    const F = R.files;
    const out = F ? `<div class="vd-slip-foot"><span>Copy</span>${F.image ? '<button class="rt-quiet" type="button" data-receipt="copy-image">image</button>·' : ''}<button class="rt-quiet" type="button" data-receipt="copy-text">text</button>`
      + `<span class="vd-gap">Save</span>${F.image ? `<a class="rt-quiet" download="vandal-receipt-${escH(M.project)}.png" href="${file(M, F.image)}">image</a>·` : ''}<a class="rt-quiet" download="vandal-receipt-${escH(M.project)}.txt" href="${file(M, F.text)}">text</a><span class="vd-said" data-said="receipt" role="status"></span></div>` : '';
    return `<section class="vd-slip ${o.cls || ''}" aria-label="Receipt"><p class="vd-slip-h">Vandal</p><p class="vd-c">${escH(M.name)}</p><p class="vd-c vd-dim">${escH(R.when)}</p>`
      + `<hr><p class="vd-c vd-counts-line">${escH(R.countsLine)}</p><hr>${rows}${rows ? '<hr>' : ''}${R.held ? `<p class="vd-held">${escH(R.held)}</p><hr>` : ''}`
      + `<p class="vd-total">${escH(R.damage)}</p>${M.stopped ? '<p class="vd-c vd-dim">Stopped before the end.</p>' : ''}${R.leftRows ? `<p class="vd-c vd-dim vd-rows">${escH(R.leftRows)}</p>` : ''}${out}</section>`;
  }

  /** The receipt in the Balanced look picked on the brand board: an ink bar, the score, BROKE and HELD,
      TOTAL DAMAGE, Fix all beside the red BROKE stamp, and the line of where it was seen at the foot. */
  function slipBalanced(M, sel) {
    const R = M.receipt, c = R.counts;
    const row = (l) => `<div class="vd-brk ${l.status}${sel === l.n ? ' on' : ''}" data-n="${l.n}" data-pick="1">`
      + (l.status === 'fixed' ? '' : `<div class="vd-brk-p">${liveShot(M, l, 'thumb', { caption: false })}</div>`)
      + `<div class="vd-brk-t"><b>${escH(l.label)}${l.status === 'fixed' ? ` ${stamp('fixed')}` : l.again ? ` ${stamp('still')}` : ''}</b><span>${escH(l.note)}</span>${l.was ? `<span class="vd-dim">${escH(l.was)}</span>` : ''}<span class="vd-of">${escH(l.title)} · ${escH(l.words)}</span>${l.status === 'fixed' ? '' : acts(M, l)}</div>${l.status === 'fixed' ? '' : holdLine(l, 'vd-span')}</div>`;
    const sec = (h, cls, ls) => ls.length ? `<h5 class="${cls}">${h}</h5>${ls.map(row).join('')}` : '';
    const broke = R.lines.filter((l) => l.status === 'broke'), look = R.lines.filter((l) => l.status === 'look'), fixed = R.lines.filter((l) => l.status === 'fixed');
    const main = M.move.kind === 'fix-all' || M.move.kind === 'retry' || M.move.kind === 'again' ? `<button class="rt-btn go" type="button" data-move="${M.move.kind}">${escH(M.move.words)}</button>` : '';
    const F = R.files;
    return `<section class="vd-rcpt" aria-label="Damage receipt"><div class="vd-bar"><span>Vandal · damage receipt</span><span>${c.tried} ${c.tried === 1 ? 'try' : 'tries'}</span></div>`
      + `<p class="vd-rapp">${escH(M.name)}</p><p class="vd-meta">${escH([R.host, R.when].filter(Boolean).join(' · '))}</p><hr>`
      + `<p class="vd-rscore">Tried ${c.tried}<i>·</i><span class="h">Held ${c.held + c.fixed}</span><i>·</i><span class="b">Broke ${c.broke}</span></p><hr>`
      + sec('Broke', '', broke) + sec('Worth a look', 'l', look) + sec('Fixed', 'h', fixed)
      + (R.heldLabels && R.heldLabels.length ? `<h5 class="h">Held</h5><p class="vd-heldl">${escH(R.heldLabels.join(' · '))}</p>` : '') + '<hr>'
      + `<p class="vd-damage">${escH(R.damage)}</p>`
      + `<div class="vd-fixrow">${main}${c.broke ? `<span class="vd-stamp vd-rstamp" data-verdict="broke">Broke ${c.broke}</span>` : ''}</div>`
      + `<span class="vd-said" data-said="move" role="status"></span>${M.after ? `<p class="vd-small">${escH(M.after)}</p>` : ''}`
      + (R.leftRows ? `<p class="vd-rnote">${escH(R.leftRows)}</p>` : '')
      + `<p class="vd-rfoot">${escH(R.provenance || '')}</p><p class="vd-rfoot faint">useretake.app</p>`
      + (F ? `<div class="vd-slip-foot"><span>Copy</span>${F.image ? '<button class="rt-quiet" type="button" data-receipt="copy-image">image</button>·' : ''}<button class="rt-quiet" type="button" data-receipt="copy-text">text</button><span class="vd-gap">Save</span>${F.image ? `<a class="rt-quiet" download="vandal-receipt-${escH(M.project)}.png" href="${file(M, F.image)}">image</a>·` : ''}<a class="rt-quiet" download="vandal-receipt-${escH(M.project)}.txt" href="${file(M, F.text)}">text</a><span class="vd-said" data-said="receipt" role="status"></span></div>` : '')
      + '</section>';
  }

  // ---------- the three views ----------

  /** Minimal: the app live, one typed line, the ledger under it. Done: the receipt, screenshots in it. */
  function ledger(M, T) {
    if (M.phase === 'idle') return `<div class="vd vd-ledger">${backLink(M)}${idle(M)}</div>`;
    if (M.phase === 'refused') return `<div class="vd vd-ledger">${backLink(M)}${refused(M)}</div>`;
    if (M.phase === 'running' || M.phase === 'starting') {
      return `<div class="vd vd-ledger working"><div class="vd-top"><p class="rt-label rec"><i class="dot"></i>Vandal · live</p><div data-k="tally">${tallyOf(M)}</div>${moveBtn(M)}</div><h1 class="vd-h3">${escH(M.headline)}</h1>`
        + `<div class="vd-frame" data-k="app">${liveApp(M, T)}</div>`
        + `<div data-k="now">${nowLine(M, 'typed')}</div>`
        + `<ol class="vd-ledger-rows" data-k="rows">${ledgerRows(M)}</ol></div>`;
    }
    return `<div class="vd vd-ledger done">${backLink(M)}${slip(M, { pics: 'full' })}${moves(M)}${M.problem ? `<p class="vd-left">${escH(M.problem)}</p>` : ''}${leftLine(M)}</div>`;
  }

  /** Balanced: the app live on the left, the attempts stacking up on the right. Done: a line's live screenshot beside the slip. */
  function caught(M, T, sel) {
    if (M.phase === 'idle') return `<div class="vd vd-caught">${backLink(M)}${idle(M, 'wide')}</div>`;
    if (M.phase === 'refused') return `<div class="vd vd-caught">${backLink(M)}${refused(M, 'wide')}</div>`;
    if (M.phase === 'running' || M.phase === 'starting') {
      const next = (M.next || []).map((w) => `<li class="vd-pile next"><span class="vd-w">${escH(w)}</span></li>`).join('');
      const landed = (M.landed || []).slice().reverse().map((x) => `<li class="vd-pile" data-n="${x.n}"><span class="vd-w">${escH(x.words)}</span>${stamp(x.verdict)}</li>`).join('');
      return `<div class="vd vd-caught working"><div class="vd-split"><div class="vd-left-col"><p class="rt-label rec"><i class="dot"></i>Live</p>`
        + `<div class="vd-frame" data-k="app">${liveApp(M, T)}</div></div>`
        + `<aside class="vd-right-col"><div class="vd-top"><h1 class="vd-h2">${escH(M.headline)}</h1>${moveBtn(M)}</div><div data-k="tally">${counts(M)}</div>`
        + `<ol class="vd-piles" data-k="rows"><li class="vd-pile now"><span class="vd-w">${escH(M.now.words)}…</span><span class="vd-trying">Trying</span></li>${landed}</ol>`
        + `<div data-k="next">${next ? `<p class="rt-label vd-to-come">Still to come</p><ol class="vd-piles">${next}</ol>` : ''}</div></aside></div></div>`;
    }
    const shown = M.receipt.lines.filter((c) => c.still && c.status !== 'fixed');
    const pick = shown.find((c) => c.n === sel) || shown[0];
    // The line it shows is marked on the slip: its words stand once, there.
    const hero = pick ? `<div class="vd-left-col vd-hero-col">${liveShot(M, pick, 'hero')}</div>` : '';
    const quiet = `<div class="vd-moves quiet">${M.share ? '<button class="rt-quiet" type="button" data-move="share">Share</button>' : ''}${quietMoves(M)}</div>`;
    return `<div class="vd vd-caught done">${backLink(M)}<div class="vd-split${hero ? '' : ' solo'}">${hero}<aside class="vd-right-col">${slipBalanced(M, pick ? pick.n : null)}${quiet}${M.problem ? `<p class="vd-left">${escH(M.problem)}</p>` : ''}${leftLine(M)}</aside></div></div>`;
  }
  const counts = (M) => {
    const t = M.tally || { held: 0, broke: 0, look: 0 };
    if (M.retrying) { const f = (M.landed || []).filter((x) => x.verdict === 'fixed').length, b = (M.landed || []).length - f; return `<dl class="vd-counts"><div><dt>Fixed</dt><dd>${f}</dd></div><div><dt>Still broke</dt><dd>${b}</dd></div></dl>`; }
    return `<dl class="vd-counts"><div><dt>Broke</dt><dd>${t.broke}</dd></div>${t.look ? `<div><dt>Worth a look</dt><dd>${t.look}</dd></div>` : ''}<div><dt>Held</dt><dd>${t.held}</dd></div></dl>`;
  };

  /** Maximal: the run's line, large; each verdict stamped across the live app. Done: TOTAL DAMAGE, poster-sized. */
  function lifesWork(M, T) {
    if (M.phase === 'idle') return `<div class="vd vd-loud"><section class="vd-band"><p class="rt-label">Vandal</p><h1 class="vd-huge">${escH(M.headline)}</h1><p class="vd-line">${escH(M.line)}</p><div class="vd-moves">${moveBtn(M, 'go loud')}</div><p class="vd-small">${escH(M.small)}</p></section><div class="vd-under">${backLink(M)}</div></div>`;
    if (M.phase === 'refused') return `<div class="vd vd-loud"><section class="vd-band"><p class="rt-label">Vandal</p><h1 class="vd-huge">${escH(M.headline)}</h1><p class="vd-line">${escH(M.line)}</p><div class="vd-moves">${moveBtn(M, 'go loud')}</div>${leftLine(M)}</section><div class="vd-under">${backLink(M)}</div></div>`;
    if (M.phase === 'running' || M.phase === 'starting') {
      const last = (M.landed || [])[M.landed.length - 1];
      return `<div class="vd vd-loud working"><section class="vd-band"><div class="vd-top"><p class="rt-label rec"><i class="dot"></i>Vandal · live</p>${moveBtn(M)}</div><h1 class="vd-huge">${escH(M.headline)}</h1>`
        + `<div data-k="tally"><p class="vd-score">${escH(M.tallyLine || (M.retrying ? 'Trying again' : 'Nothing back yet'))}</p></div></section>`
        + `<div class="vd-stage"><div class="vd-frame" data-k="app">${liveApp(M, T)}</div><div class="vd-over" data-k="over">${last ? `<span class="vd-slam" data-n="${last.n}">${stamp(last.verdict, 'huge')}</span>` : ''}</div></div>`
        + `<div data-k="now">${nowLine(M, 'loud')}</div><ol class="vd-ledger-rows loud" data-k="rows">${ledgerRows(M)}</ol></div>`;
    }
    return `<div class="vd vd-loud done"><section class="vd-band"><p class="rt-label">Vandal · ${escH(M.name)}</p><h1 class="vd-huge">${escH(M.headline)}</h1><p class="vd-line">${escH(M.receipt.countsLine)}</p>${moves(M, 'go loud')}</section>`
      + `<div class="vd-under">${slip(M, { pics: 'poster', big: true, cls: 'wide' })}${M.problem ? `<p class="vd-left">${escH(M.problem)}</p>` : ''}${leftLine(M)}${backLink(M)}</div></div>`;
  }

  const VIEWS = { current: ledger, caught, damage: lifesWork };
  function view(M, version, T, sel) { return (VIEWS[pickVersion(version)] || ledger)(M, T, sel); }

  // ---------- in the window ----------

  function mount(root, ctx) {
    let A = null, version = readVersion(), drawnKey = null, timer = null, pressed = false, sel = null, shownPhase = null;
    function readVersion() { try { return pickVersion(localStorage.getItem('retake.version')); } catch (e) { return 'current'; } }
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
      const key = [version, M.phase, M.run || '', JSON.stringify(M.receipt || null), M.move && M.move.kind, sel].join('|');
      const html = view(M, version, ctx.T, sel);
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
      // The verdict that just landed is stamped across the picture, once, as it lands.
      root.querySelectorAll('.vd-slam').forEach((s) => { if (!s.dataset.done) { s.dataset.done = '1'; s.classList.add('in'); setTimeout(() => s.classList.add('out'), 1700); } });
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
      root.querySelectorAll('[data-send]').forEach((b) => b.onclick = async (e) => {
        e.stopPropagation();
        b.disabled = true;
        const r = await ctx.api('/api/vandal/send', { project: projectId(), n: Number(b.dataset.send) }).catch(() => null);
        if (r && r.session) { drawnKey = null; await load(); }
        else { b.disabled = false; say(b.dataset.send, (r && r.error) || 'It could not be sent.'); }
      });
      root.querySelectorAll('[data-copy]').forEach((b) => b.onclick = async (e) => {
        e.stopPropagation();
        const img = root.querySelector(`[data-shot="${b.dataset.copy}"] .vd-still`);
        try {
          const blob = await fetch(img.src).then((r) => r.blob());
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          say(b.dataset.copy, 'Copied the screenshot.');
        } catch (err) { say(b.dataset.copy, 'It could not be copied here.'); }
      });
      root.querySelectorAll('[data-clip]').forEach((b) => b.onclick = async (e) => {
        e.stopPropagation();
        const r = await ctx.api('/api/vandal/copy-clip', { project: projectId(), n: Number(b.dataset.clip) }).catch(() => null);
        say(b.dataset.clip, r && r.ok ? 'Copied the clip. Paste it anywhere.' : (r && r.error) || 'It could not be copied.');
      });
      root.querySelectorAll('[data-receipt]').forEach((b) => b.onclick = async () => {
        const F = A && A.receipt && A.receipt.files;
        if (!F) return;
        const M = model(A);
        try {
          if (b.dataset.receipt === 'copy-text') await navigator.clipboard.writeText(A.receipt.text);
          else { const blob = await fetch(file(M, F.image)).then((r) => r.blob()); await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); }
          say('receipt', b.dataset.receipt === 'copy-text' ? 'Copied the receipt as text.' : 'Copied the receipt.');
        } catch (err) { say('receipt', 'It could not be copied here.'); }
      });
      // Caught in the act: a line of the slip puts its live screenshot large beside it.
      root.querySelectorAll('[data-pick]').forEach((ln) => ln.onclick = (e) => { if (e.target.closest('button, a, figure')) return; const n = Number(ln.dataset.n); if (root.querySelector(`[data-shot="${n}"]`)) { sel = n; draw(); } });
      root.querySelectorAll('.vd-shot.is-live').forEach(holdToPlay);
    }
    /** Share: the picture they are about to post (Stamped first, the other designs one press away), the post's
        words to edit, then X, Copy or Save. Nothing is chosen for them and nothing is remembered. */
    function openShare(M) {
      if (!M.share || root.querySelector('.vd-share')) return;
      const D = M.share.designs;
      let design = D[0].id, shape = 'landscape', blob = null;
      const now = () => D.find((x) => x.id === design) || D[0];
      const src = () => file(M, now()[shape]);
      const warm = () => { blob = null; const want = src(); fetch(want).then((r) => r.blob()).then((b) => { if (want === src()) blob = b; }).catch(() => {}); };
      const box = document.createElement('div');
      box.className = 'vd-share';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', 'Share the receipt');
      box.innerHTML = `<div class="vd-share-in"><div class="vd-top"><h2 class="vd-h2">Share the receipt</h2><button class="rt-quiet" type="button" data-share="close">Close</button></div>`
        + `<p class="vd-small">This is the picture that goes out: only what is on the receipt, secrets still hidden.</p>`
        + `<img class="vd-share-img" alt="The share picture" src="${src()}">`
        + `<div class="vd-designs" role="group" aria-label="Design">${D.map((x, i) => `<button type="button" class="vd-design${i ? '' : ' on'}" data-design="${escH(x.id)}" aria-pressed="${i ? 'false' : 'true'}"><img alt="" src="${file(M, x.landscape)}"><span>${escH(x.name)}</span></button>`).join('')}</div>`
        + `<div class="vd-shape" role="group" aria-label="Shape"><button type="button" class="on" data-shape="landscape">Landscape</button><button type="button" data-shape="portrait">Portrait</button></div>`
        + `<label class="vd-post"><span class="rt-label">The post</span><textarea rows="2" maxlength="280">${escH(M.share.text)}</textarea></label>`
        + `<div class="vd-moves"><button class="rt-btn go" type="button" data-share="x">Post on X</button><button class="rt-quiet" type="button" data-share="copy">Copy image</button><a class="rt-quiet" data-share="save" href="${src()}">Save image</a></div>`
        + `<p class="vd-said" data-said="share" role="status"></p></div>`;
      root.appendChild(box);
      const img = box.querySelector('.vd-share-img'), save = box.querySelector('[data-share="save"]'), text = box.querySelector('textarea');
      const said = (w) => { box.querySelector('[data-said="share"]').textContent = w; };
      const show = () => { img.src = src(); save.href = src(); save.download = `vandal-${M.project}-${design}-${shape}.png`; said(''); warm(); };
      show();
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
      box.querySelector('[data-share="copy"]').onclick = async () => { try { await copy(); said('Image copied.'); } catch (e) { said('It could not be copied here. Save it instead.'); } };
      // X's compose page carries words, not pictures: the picture is copied first, then the page opens with the post.
      box.querySelector('[data-share="x"]').onclick = async () => {
        let copied = true;
        try { await copy(); } catch (e) { copied = false; }
        window.open(`https://x.com/intent/tweet?text=${encodeURIComponent(text.value.trim())}`, '_blank', 'noopener');
        said(copied ? 'Image copied: paste it into the post.' : 'The post is open. Save the image and add it there.');
      };
    }
    addEventListener('retake:version', () => { version = readVersion(); drawnKey = null; draw(); });
    addEventListener('storage', (e) => { if (e.key === 'retake.version') { version = readVersion(); drawnKey = null; draw(); } });
    load();
  }

  /** Held, it plays the seconds before the moment, as they were; let go, it is the moment again. */
  function holdToPlay(fig) {
    let frames = [];
    try { frames = JSON.parse(fig.dataset.frames || '[]'); } catch (e) { frames = []; }
    if (!frames.length) return;
    const play = fig.querySelector('.vd-play'), still = fig.querySelector('.vd-still');
    let timers = [], warm = false;
    const preload = () => { if (warm) return; warm = true; for (const [src] of frames) { const i = new Image(); i.src = src; } };
    const stop = () => { timers.forEach(clearTimeout); timers = []; play.hidden = true; still.style.visibility = ''; fig.classList.remove('playing'); };
    const start = (e) => {
      if (e && e.button > 0) return;
      if (e && e.cancelable) e.preventDefault();
      stop(); preload();
      fig.classList.add('playing');
      play.src = frames[0][0]; play.hidden = false; still.style.visibility = 'hidden';
      for (const [src, t] of frames.slice(1)) timers.push(setTimeout(() => { play.src = src; }, t));
      timers.push(setTimeout(stop, Number(fig.dataset.ms || 2600) + 250));
    };
    fig.addEventListener('pointerenter', preload);
    fig.addEventListener('pointerdown', start);
    fig.addEventListener('pointerup', stop);
    fig.addEventListener('pointerleave', stop);
    fig.addEventListener('pointercancel', stop);
    fig.addEventListener('contextmenu', (e) => e.preventDefault());
    fig.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); start(); } });
    fig.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') stop(); });
  }

  const api = { IDS, NAMES, model, view, pickVersion, tallyLine, mount };
  if (typeof window !== 'undefined') window.retakeVandal = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
