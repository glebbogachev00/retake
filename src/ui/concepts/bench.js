/* The test bench (maximal). On a dynamometer the printed sheet is the proof: a measured trace, not a claim. Here the
   run is the pull: one trace across the tests in the order they ran, climbing one square for each that passed and
   running flat where one broke, against the dashed line of every test passing; the gap at the end is what needs a
   look. Readouts beside it are counts from the run. While a run goes, the trace draws as the tests finish, the pen
   sits on the one being checked, and the rest of the line is last run's, faint, ahead of it.
   Everything here only shows things: from the real state (tests, statuses, start times, checking n of total). */
(() => {
  const ID = 'bench';
  const NS = 'http://www.w3.org/2000/svg';
  let onResize = null, lastKey = '', drewOnce = false;

  const ms = (t) => (t && t.at ? Date.parse(t.at) : NaN);
  const passes = (s) => s === 'unchanged' || s === 'changed';
  const ran = (s) => s && s !== 'skipped';
  const hm = (v) => { const d = new Date(v); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const word = (s) => s === 'failed' ? 'Broke' : s === 'changed' ? 'Looks different' : s === 'unchanged' ? 'Passed' : s === 'skipped' ? 'Skipped' : 'Not run';

  /** While a run goes: which tests are this run's (the n-1 most recently started, besides the one being checked),
      which one is being checked, and about how long is left, from real start times. */
  function live(state) {
    const C = state.checking;
    if (!state.working || !C) return null;
    const T = state.tests, cur = T.findIndex((t) => t.title === C.title);
    const others = T.map((t, i) => ({ i, at: ms(t) })).filter((x) => x.i !== cur && !Number.isNaN(x.at)).sort((a, b) => b.at - a.at);
    const done = others.slice(0, Math.max(0, Math.min(C.n - 1, others.length)));
    const starts = done.map((x) => x.at).sort((a, b) => a - b);
    const curAt = cur >= 0 ? ms(T[cur]) : NaN;
    let k = starts.length;
    if (!Number.isNaN(curAt) && (!others.length || curAt >= others[0].at)) { starts.push(curAt); k = C.n; }
    // This run's own pace, once two of its starts are known; before that, nothing is guessed.
    const spread = (xs) => xs.length >= 2 ? (xs[xs.length - 1] - xs[0]) / (xs.length - 1) : 0;
    let pace = spread(starts);
    let left = null;
    if (pace > 1000 && pace < 15 * 60000) {
      left = Math.max(0, pace * (C.total - k + 1) - (Date.now() - starts[starts.length - 1]));
    }
    return { cur, done: new Set(done.map((x) => x.i)), left };
  }

  /** The order the trace runs in: the order the tests started. While a run goes: this run's, the one being checked,
      then the rest as they ran last time. Tests that never ran come last. */
  function order(state, L) {
    const T = state.tests.map((t, i) => ({ t, i, at: ms(t) }));
    const byAt = (a, b) => (Number.isNaN(a.at) ? 1 : 0) - (Number.isNaN(b.at) ? 1 : 0) || a.at - b.at;
    if (!L) return T.sort(byAt);
    const done = T.filter((x) => L.done.has(x.i)).sort(byAt), cur = T.filter((x) => x.i === L.cur);
    const rest = T.filter((x) => !L.done.has(x.i) && x.i !== L.cur).sort(byAt);
    return [...done, ...cur, ...rest];
  }

  const el = (tag, attrs, kids) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, String(v));
    for (const c of kids || []) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    return e;
  };

  /** The sheet: graph paper, the dashed line of every test passing, and the trace. */
  function plot(width, state, L) {
    const seq = order(state, L), N = Math.max(seq.length, 1);
    const H = width < 500 ? 186 : 226, padL = 30, padR = 46, padT = 22, padB = 28;
    const W = width, pw = W - padL - padR, ph = H - padT - padB;
    const X = (k) => padL + pw * k / N, Y = (c) => padT + ph - ph * c / N;
    const svg = el('svg', { class: 'bn-plot', width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img' });
    const passedEnd = seq.filter((x) => passes(x.t.status) && (!L || L.done.has(x.i))).length;
    svg.appendChild(el('title', {}, [L ? `So far this run: ${passedEnd} passed of ${N}` : `${passedEnd} of ${N} passed, in the order they ran`]));
    // graph paper: a fine grid of fifths inside each test's square, a firm line at each test and each count
    const g = el('g', { class: 'bn-paper' });
    for (let k = 0; k <= N * 5; k++) { const x = padL + pw * k / (N * 5); g.appendChild(el('line', { x1: x, x2: x, y1: padT, y2: padT + ph, class: k % 5 ? 'f' : 'm' })); }
    for (let c = 0; c <= N * 5; c++) { const y = padT + ph - ph * c / (N * 5); g.appendChild(el('line', { x1: padL, x2: padL + pw, y1: y, y2: y, class: c % 5 ? 'f' : 'm' })); }
    svg.appendChild(g);
    svg.appendChild(el('rect', { x: padL, y: padT, width: pw, height: ph, class: 'bn-frame' }));
    // every test passing
    svg.appendChild(el('line', { x1: X(0), y1: Y(0), x2: X(N), y2: Y(N), class: 'bn-ideal' }));
    svg.appendChild(el('text', { x: X(N), y: padT - 5, class: 'bn-ax end' }, ['all passing']));
    // the axes' words: few
    svg.appendChild(el('text', { x: padL - 8, y: Y(N) + 4, class: 'bn-ax end' }, [String(N)]));
    svg.appendChild(el('text', { x: padL - 8, y: Y(0) + 4, class: 'bn-ax end' }, ['0']));
    const at0 = seq.find((x) => !Number.isNaN(x.at)), atN = [...seq].reverse().find((x) => !Number.isNaN(x.at) && (!L || L.done.has(x.i) || x.i === L.cur));
    if (at0) svg.appendChild(el('text', { x: X(0), y: H - 8, class: 'bn-ax' }, [hm(at0.at)]));
    if (atN && atN !== at0 && !L) svg.appendChild(el('text', { x: X(N), y: H - 8, class: 'bn-ax end' }, [hm(atN.at)]));
    // the trace, a segment a test
    let c = 0, endC = 0, endK = 0;
    const tr = el('g', { class: `bn-trace${drewOnce ? '' : ' fresh'}` }), ghost = el('g', { class: 'bn-ghost' });
    seq.forEach((x, k) => {
      const s = x.t.status, up = passes(s) ? 1 : 0;
      const isNow = L && x.i === L.cur, isPast = L && !L.done.has(x.i) && !isNow;
      const cls = s === 'failed' ? 'fail' : s === 'changed' ? 'chg' : s === 'unchanged' ? 'ok' : 'none';
      const tip = el('title', {}, [`${x.t.title}: ${isNow ? 'being checked now' : word(s)}${isPast ? ' (last run)' : ''}${!Number.isNaN(x.at) ? ' · ' + hm(x.at) : ''}`]);
      if (isNow) {
        endC = c; endK = k;
        const pen = el('g', { class: 'bn-pen' }, [tip]);
        // ahead of the pen, as this test went last time
        const was = passes(s) ? 1 : 0;
        pen.appendChild(el('line', { x1: X(k), y1: Y(c), x2: X(k + 1), y2: Y(c + was), class: 'bn-reach' }));
        pen.appendChild(el('line', { x1: X(k), y1: Y(c) - 9, x2: X(k), y2: Y(c) + 9, class: 'bn-needle' }));
        pen.appendChild(el('circle', { cx: X(k), cy: Y(c), r: 4.5, class: 'bn-head' }));
        tr.appendChild(pen);
        c += was;
        return;
      }
      const seg = el('line', { x1: X(k), y1: Y(c), x2: X(k + 1), y2: Y(c + up), class: `bn-seg ${cls}` });
      const hit = el('rect', { x: X(k), y: padT, width: pw / N, height: ph, class: 'bn-hit' }, [tip]);
      if (isPast) { ghost.appendChild(seg); ghost.appendChild(hit); }
      else {
        tr.appendChild(seg);
        if (s === 'failed') { const mx = (X(k) + X(k + 1)) / 2; tr.appendChild(el('path', { d: `M${mx - 4} ${Y(c) - 4}l8 8m0 -8l-8 8`, class: 'bn-x' })); }
        tr.appendChild(el('circle', { cx: X(k + 1), cy: Y(c + up), r: 2.6, class: `bn-pt ${cls}` }));
        tr.appendChild(hit);
      }
      c += up;
      if (!L || L.done.has(x.i)) { endC = c; endK = k + 1; }
    });
    svg.appendChild(ghost);
    svg.appendChild(tr);
    if (!L) {
      svg.appendChild(el('circle', { cx: X(endK), cy: Y(endC), r: 3.5, class: 'bn-end' }));
      svg.appendChild(el('text', { x: X(endK) + 8, y: Y(endC) + 5, class: 'bn-val' }, [String(endC)]));
    }
    return svg;
  }

  function readouts(state, L) {
    const box = document.createElement('dl');
    box.className = 'bn-read';
    const cell = (k, v, sub, cls) => { const d = document.createElement('div'); if (cls) d.className = cls; d.innerHTML = '<dt></dt><dd></dd>'; d.firstChild.textContent = k; d.lastChild.textContent = v; if (sub) { const s = document.createElement('small'); s.textContent = sub; d.lastChild.appendChild(s); } box.appendChild(d); };
    if (L) {
      const C = state.checking, brokeSoFar = state.tests.filter((t, i) => L.done.has(i) && t.status === 'failed').length;
      cell('Checked', String(C.n - 1), `/${C.total}`);
      cell('Broke so far', String(brokeSoFar), '', brokeSoFar ? 'bn-c-fail' : '');
      const togo = C.total - C.n + 1;
      cell('To go', L.left == null ? String(togo) : L.left < 60000 ? '<1' : `~${Math.ceil(L.left / 60000)}`, L.left == null ? (togo === 1 ? ' test' : ' tests') : ' min', 'bn-c-now');
    } else {
      const notRun = state.tests.filter((t) => !ran(t.status)).length;
      cell('Passed', String(state.passed), `/${state.ran}`);
      cell('Different', String(state.different), '', state.different ? 'bn-c-chg' : '');
      cell('Broke', String(state.broke), '', state.broke ? 'bn-c-fail' : '');
      cell('Not run', String(notRun));
    }
    return box;
  }

  function clear(root) {
    root.querySelectorAll('.bn-sheet, .bn-read').forEach((e) => e.remove());
    root.querySelectorAll('[data-bn]').forEach((e) => e.removeAttribute('data-bn'));
    root.querySelectorAll('[data-part="progress"]').forEach((e) => { e.style.removeProperty('--bn-n'); e.style.removeProperty('--bn-d'); });
  }

  function paint(screen, state) {
    const home = screen.querySelector('[data-part="screen"]');
    const run = home && home.querySelector('[data-part="run"]');
    if (!home || !run) return;
    const L = live(state);
    const width = Math.round(run.clientWidth);
    const key = JSON.stringify([state.tests, state.checking, width, L && L.left != null ? Math.ceil(L.left / 60000) : null]);
    const fresh = !home.querySelector('.bn-sheet') || key !== lastKey;
    lastKey = key;
    // rows and marks: this run's, the one being checked, last run's
    const byTitle = new Map();
    run.querySelectorAll('a.trow[data-journey]').forEach((a) => { const t = a.querySelector('.t'); if (t) byTitle.set(t.textContent.trim(), a); });
    const marks = [...home.querySelectorAll('[data-part="marks"] > i')];
    state.tests.forEach((t, i) => {
      const v = !L ? null : i === L.cur ? 'now' : L.done.has(i) ? 'done' : 'before';
      for (const e of [byTitle.get(t.title), marks[i]]) if (e) { if (v) e.setAttribute('data-bn', v); else e.removeAttribute('data-bn'); }
    });
    const bar = home.querySelector('[data-part="progress"]');
    if (bar && state.checking) { bar.style.setProperty('--bn-n', String(state.checking.total)); bar.style.setProperty('--bn-d', String(state.checking.n - 1)); }
    if (!fresh) return;
    home.querySelectorAll('.bn-sheet, .bn-read').forEach((e) => e.remove());
    const sheet = document.createElement('div');
    sheet.className = 'bn-sheet';
    sheet.appendChild(plot(width, state, L));
    run.prepend(sheet);
    drewOnce = true;
    const card = home.querySelector('[data-part="card"]');
    if (card) card.before(readouts(state, L));
  }

  function leave() {
    clear(document);
    if (onResize) removeEventListener('resize', onResize);
    onResize = null; lastKey = '';
  }

  // A new width draws the sheet again at that width (its words stay their size).
  let last = null;
  const look = {
    paint(screen, state) {
      last = [screen, state];
      if (!onResize) { onResize = () => { if (last) { lastKey = ''; paint(last[0], last[1]); } }; addEventListener('resize', onResize); }
      paint(screen, state);
    },
    leave() { leave(); last = null; },
  };
  window.retakeConcept(ID, look);
})();
