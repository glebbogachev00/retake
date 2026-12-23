/* The dailies (minimal). The morning after a night's run is the editing room's morning: yesterday's footage on a
   contact sheet, and a grease-pencil mark on each frame that needs a look. The sheet is the run's own rows, laid out
   as frames (dailies.css); this file only adds what shows things: the pencil marks (a loop round a test that broke,
   a stroke under one that looks different), drawn once, by hand as it were; and, while a run goes, which frames are
   this run's, which one is being checked, which are still last run's, and about how long is left, from the real
   start times. Nothing here is a control, and nothing changes a word of the screen. */
(() => {
  const ID = 'dailies';
  const NS = 'http://www.w3.org/2000/svg';
  const drawn = new Set();   // marks already drawn in this page: a redraw never draws them again
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** A small steady random from a word, so a test's mark has the same hand every time it is drawn. */
  function hand(word) {
    let h = 2166136261;
    for (const c of word) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
    return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; };
  }
  /** A loop round the frame, the way a pencil goes: a little more than once round, the end passing the start. */
  function loop(r) {
    const a0 = -2.2 + r() * 0.8, turn = Math.PI * 2 + 0.45 + r() * 0.25, k = 2 + Math.floor(r() * 2), ph = r() * 6;
    const pts = [];
    for (let i = 0; i <= 64; i++) {
      const t = i / 64, a = a0 + turn * t, w = 1 + 0.025 * Math.sin(k * a + ph) - 0.045 * t;
      pts.push([50 + 48.5 * w * Math.cos(a), 50 + 47 * w * Math.sin(a)]);
    }
    return 'M' + pts.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L');
  }
  /** A stroke under the frame, with the flick at its end. */
  function under(r) {
    const y = 99 + r() * 1.2, pts = [];
    for (let i = 0; i <= 24; i++) { const t = i / 24; pts.push([8 + 84 * t, y - 1.6 * t + 0.6 * Math.sin(t * 9 + r())]); }
    pts.push([94, y - 6], [90.5, y - 9]);
    return 'M' + pts.map(([x, y2]) => `${x.toFixed(2)} ${y2.toFixed(2)}`).join('L');
  }
  function mark(kind, key) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', `dl-mark ${kind}${drawn.has(key) || reduced() ? '' : ' fresh'}`);
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', (kind === 'broke' ? loop : under)(hand(key)));
    p.setAttribute('pathLength', '1');
    svg.appendChild(p);
    drawn.add(key);
    return svg;
  }

  /** While a run goes: which tests are this run's (the n-1 most recently started, besides the one being checked),
      which one is being checked, and about how long is left at the pace so far. */
  function live(state) {
    const C = state.checking;
    if (!state.working || !C) return null;
    const T = state.tests, cur = T.findIndex((t) => t.title === C.title);
    const ms = (t) => (t && t.at ? Date.parse(t.at) : NaN);
    const others = T.map((t, i) => ({ i, at: ms(t) })).filter((x) => x.i !== cur && !Number.isNaN(x.at)).sort((a, b) => b.at - a.at);
    const done = others.slice(0, Math.max(0, Math.min(C.n - 1, others.length)));
    const doneSet = new Set(done.map((x) => x.i));
    // The starts we know of in this run, oldest first; the one being checked counts once its own start is the newest of all.
    const starts = done.map((x) => x.at).sort((a, b) => a - b);
    const curAt = cur >= 0 ? ms(T[cur]) : NaN;
    let k = starts.length;   // the run's place of the newest known start
    if (!Number.isNaN(curAt) && (!others.length || curAt >= others[0].at)) { starts.push(curAt); k = C.n; }
    // The pace: this run's own, once two of its starts are known (the last run's is not whole any more: the tests
    // already checked again have lost their last starts). Before that, nothing is guessed.
    const spread = (xs) => xs.length >= 2 ? (xs[xs.length - 1] - xs[0]) / (xs.length - 1) : 0;
    let pace = spread(starts);
    let left = null;
    if (pace > 1000 && pace < 15 * 60000) {
      left = Math.max(0, pace * (C.total - k + 1) - (Date.now() - starts[starts.length - 1]));
    }
    return { cur, done: doneSet, left };
  }
  const leftWords = (ms) => ms == null ? '' : ms < 60000 ? 'Under a minute to go' : `About ${Math.ceil(ms / 60000)} min to go`;

  function clear(screen) {
    (screen || document).querySelectorAll('.dl-eta').forEach((e) => e.remove());
    (screen || document).querySelectorAll('[data-dl]').forEach((e) => e.removeAttribute('data-dl'));
  }

  function paint(screen, state) {
    const home = screen.querySelector('[data-part="screen"]');
    if (!home) return;
    const L = live(state);
    clear(home);
    // Each test's frame, by its title (the rows are in chapter order, the marks in the run's).
    const byTitle = new Map();
    home.querySelectorAll('[data-part="run"] a.trow[data-journey]').forEach((a) => { const t = a.querySelector('.t'); if (t) byTitle.set(t.textContent.trim(), a); });
    state.tests.forEach((t, i) => {
      const a = byTitle.get(t.title);
      if (!a) return;
      const kind = t.status === 'failed' ? 'broke' : t.status === 'changed' ? 'different' : null;
      const have = a.querySelector(':scope > .dl-mark');
      if (have && (!kind || !have.classList.contains(kind))) have.remove();
      if (kind && !a.querySelector(':scope > .dl-mark')) a.appendChild(mark(kind, `${t.title}|${t.status}|${t.at}`));
      if (L) a.setAttribute('data-dl', i === L.cur ? 'now' : L.done.has(i) ? 'done' : 'before');
    });
    if (L) {
      home.querySelectorAll('[data-part="marks"] > i').forEach((m, i) => m.setAttribute('data-dl', i === L.cur ? 'now' : L.done.has(i) ? 'done' : 'before'));
      const words = leftWords(L.left), check = home.querySelector('[data-part="status"]');
      if (words && check) { const p = document.createElement('p'); p.className = 'dl-eta'; p.textContent = words; check.after(p); }
    }
  }

  function leave() {
    clear(document);
    document.querySelectorAll('.dl-mark').forEach((e) => e.remove());
  }

  window.retakeConcept(ID, { paint, leave });
})();
