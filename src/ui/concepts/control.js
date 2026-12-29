/* The control room (maximal): the live TV gallery. The run's tests are a wall of monitors, each with its
   tally strip; the headline and status are the big monitor, and an ON AIR sign over it lights only while a
   run is really going. While it goes, the wall switches as a director would: the test being checked is
   "Now" (red, live), the ones already checked in this run are lit and the rest wait dimmed, and the big
   monitor says about how long is left once the pace is known. Only shows things; every control, word and link stays (docs/prototype.md). */
(() => {
  const ID = 'control';
  let sign = null, leftEl = null, pace = null;

  function left(s) {
    const C = s.checking;
    if (!C) { pace = null; return ''; }
    const now = Date.now();
    // When each test moved on, as this page saw it; the first move only starts the clock.
    if (!pace || C.n < pace.n || C.total !== pace.total) pace = { n: C.n, total: C.total, at: 0, firstN: 0, firstAt: 0 };
    else if (C.n > pace.n) { pace.n = C.n; pace.at = now; if (!pace.firstAt) { pace.firstAt = now; pace.firstN = C.n; } }
    // The pace: from the times of the tests this run already checked, else from what this page watched.
    const R = runMarks(s), ats = [...R.done].map((i) => Date.parse(s.tests[i].at || '')).filter((t) => !isNaN(t)).sort((a, b) => a - b);
    let per = 0, since = pace.at || now;
    if (ats.length >= 2) { per = (ats.at(-1) - ats[0]) / (ats.length - 1); since = Math.max(ats.at(-1), pace.at || 0); }
    else if (pace.firstAt && pace.n > pace.firstN) per = (pace.at - pace.firstAt) / (pace.n - pace.firstN);
    if (!per) return '';
    const ms = Math.max(0, per * (C.total - C.n + 1) - (now - since));
    return ms < 45000 ? 'Under a minute left' : `About ${Math.round(ms / 60000)} min left`;
  }

  function clear(root) {
    root.querySelectorAll('.cr-now, .cr-done, .cr-at').forEach((e) => e.classList.remove('cr-now', 'cr-done', 'cr-at'));
  }

  // Which marks belong to this run: the one being checked (by its title), and the n - 1 checked before it,
  // which are the tests with the newest times. Tests run in their own order, not always the screen's.
  function runMarks(s) {
    const C = s.checking, at = s.tests.findIndex((t) => t.title === C.title);
    const done = s.tests.map((t, i) => [i, t.at ? Date.parse(t.at) : 0]).filter(([i]) => i !== at)
      .sort((a, b) => b[1] - a[1]).slice(0, Math.max(0, C.n - 1)).map(([i]) => i);
    return { at, done: new Set(done) };
  }

  retakeConcept(ID, {
    paint(screen, s) {
      const head = screen.querySelector('[data-part="side"] .head');
      if (!head) return;
      if (!sign) {
        sign = document.createElement('div');
        sign.className = 'cr-air';
        sign.setAttribute('aria-hidden', 'true');
        sign.innerHTML = '<span class="cr-sign" title="Lit while a run is going">On air</span><span class="cr-left"></span>';
        leftEl = sign.querySelector('.cr-left');
      }
      if (sign.parentNode !== head) head.prepend(sign);
      sign.classList.toggle('on', !!s.working);
      leftEl.textContent = left(s);

      clear(screen);
      const C = s.checking;
      if (!C) return;
      // The bus of tally lamps: done in this run, and the one live now.
      const marks = [...screen.querySelectorAll('[data-part="marks"] > i')];
      const R = runMarks(s);
      marks.forEach((m, i) => { if (R.done.has(i)) m.classList.add('cr-done'); else if (i === R.at) m.classList.add('cr-at'); });
      // The wall: Now on the test being checked; the ones checked in this run lit, the rest waiting.
      const rows = [...screen.querySelectorAll('a.trow[data-journey]')];
      const byTitle = (t) => t && rows.find((r) => r.querySelector('.t')?.textContent.trim() === t);
      const now = byTitle(C.title);
      if (now) now.classList.add('cr-now');
      for (const i of R.done) { const r = byTitle(s.tests[i] && s.tests[i].title); if (r && r !== now) r.classList.add('cr-done'); }
    },
    leave() {
      sign?.remove();
      sign = null; leftEl = null; pace = null;
      clear(document);
    },
  });
})();
