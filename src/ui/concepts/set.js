/* The set (balanced): see set.css. This only marks up what the screen already shows, so the look can reach it:
   each test's shot number (its place in the run, as Watch the run numbers it: the row's own link, /watch/run#n),
   each chapter's scene number (its place in the run), the times in the status line, the status line's parts
   while a run goes, and the shot rolling now (the test the status line names). No word, link or control
   changes: wrapped text keeps its exact words, and leave() puts everything back as it was. */
(() => {
  const ID = 'set';
  const ADD = 'st-add', WRAP = 'st-wrap';
  let root = null;

  const el = (tag, cls, text) => { const e = document.createElement(tag); e.className = `${cls} ${ADD}`; e.setAttribute('aria-hidden', 'true'); if (text != null) e.textContent = text; return e; };
  const wrap = (cls, text) => { const s = document.createElement('span'); s.className = `${cls} ${WRAP}`; s.textContent = text; return s; };

  /** The status line's own text node (the bar beside it is left alone). */
  const statusText = (status) => [...status.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());

  /** While a run goes: "Checking now: 3 of 8, Pay" in four parts, the same words. After: each time as a slate number. */
  function markStatus(screen, st) {
    const status = screen.querySelector('[data-part="status"]');
    if (!status || status.querySelector(`.${WRAP}`)) return;
    const t = statusText(status);
    if (!t) return;
    const text = t.textContent;
    const frag = document.createDocumentFragment();
    const m = st.checking && /^(.*?:\s*)(\d+)(\s+of\s+)(\d+)(,\s*)([\s\S]*)$/.exec(text);
    if (m) {
      frag.append(wrap('st-pre', m[1]));
      const big = wrap('st-big', '');
      big.textContent = '';
      big.append(wrap('st-cur', m[2]), wrap('st-of', m[3]), wrap('st-total', m[4]));
      frag.append(big, wrap('st-sep', m[5]), wrap('st-post', m[6]));
    } else {
      let at = 0;
      for (const x of text.matchAll(/\b\d{1,2}:\d{2}\b/g)) {
        if (x.index > at) frag.append(document.createTextNode(text.slice(at, x.index)));
        frag.append(wrap('st-time', x[0]));
        at = x.index + x[0].length;
      }
      if (!at) return;
      if (at < text.length) frag.append(document.createTextNode(text.slice(at)));
    }
    t.replaceWith(frag);
  }

  /** Each test's shot number, from its own link; a test not run has none. */
  function markShots(screen) {
    for (const row of screen.querySelectorAll('a.trow[data-journey]')) {
      if (row.querySelector(`.st-n.${ADD}`)) continue;
      const n = /\/watch\/run#(\d+)$/.exec(row.getAttribute('href') || '');
      const shot = row.dataset.status && row.dataset.status !== 'none' && row.dataset.status !== 'skipped' && n ? n[1] : '';
      row.prepend(el('span', 'st-n', shot));
    }
  }

  /** The chapters that head the run's rows (never "Not run" or "After the run"): their scene numbers, in order. */
  function markScenes(screen, st) {
    const run = screen.querySelector('[data-part="run"]');
    if (!run) return;
    let k = 0, ch = null;
    for (const x of st.tests) {
      if (!x.status || x.status === 'skipped') continue;
      if ((x.chapter || '') !== ch) { ch = x.chapter || ''; if (ch) k++; }
    }
    [...run.querySelectorAll(':scope > .day')].forEach((d, i) => { if (i < k) d.dataset.stScene = String(i + 1); else delete d.dataset.stScene; });
  }

  /** The shot rolling now: the one test the status line names. */
  function markRolling(screen, st) {
    screen.querySelectorAll('[data-st-rolling]').forEach((e) => delete e.dataset.stRolling);
    const title = st.checking && st.checking.title;
    if (!title) return;
    const rows = [...screen.querySelectorAll('[data-part="run"] a.trow[data-journey]')].filter((r) => (r.querySelector('.t')?.textContent || '').trim() === title);
    if (rows.length === 1) rows[0].dataset.stRolling = '';
    const at = st.tests.map((x, i) => x.title === title ? i : -1).filter((i) => i >= 0);
    const marks = screen.querySelectorAll('[data-part="marks"] i');
    if (at.length === 1 && marks[at[0]]) marks[at[0]].dataset.stRolling = '';
  }

  function clean(where) {
    if (!where) return;
    where.querySelectorAll(`.${ADD}`).forEach((e) => e.remove());
    // Unwrap from the outside in, so the status line is one text node again, with its exact words.
    let w;
    while ((w = where.querySelector(`.${WRAP}`))) { const p = w.parentNode; w.replaceWith(...w.childNodes); p.normalize(); }
    where.querySelectorAll('[data-st-rolling]').forEach((e) => delete e.dataset.stRolling);
    where.querySelectorAll('[data-st-scene]').forEach((e) => delete e.dataset.stScene);
  }

  window.retakeConcept(ID, {
    paint(screen, st) {
      root = screen;
      markStatus(screen, st);
      markShots(screen);
      markScenes(screen, st);
      markRolling(screen, st);
    },
    leave() { clean(root); root = null; },
  });
})();
