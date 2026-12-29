/* The rehearsal (balanced): see rehearsal.css. A stage manager's prompt book over the same screen. This only marks
   up what the screen already shows: each chapter's act number and each test's scene number (their places in the
   run, as Watch the run numbers them: the row's own link, /watch/run#n), the scene on now (the one the status
   line names), the status line's parts while a run goes, and, in the margin under a scene that broke or looks
   different, the row's own line about why (its hover text, shown; the card's own subject is left to the card).
   No word, link or control changes, and leave() puts everything back as it was. */
(() => {
  const ID = 'rehearsal';
  const ADD = 'rh-add', WRAP = 'rh-wrap';
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];
  let root = null;

  const add = (tag, cls, text) => { const e = document.createElement(tag); e.className = `${cls} ${ADD}`; e.setAttribute('aria-hidden', 'true'); if (text != null) e.textContent = text; return e; };
  const wrap = (cls, text) => { const s = document.createElement('span'); s.className = `${cls} ${WRAP}`; if (text != null) s.textContent = text; return s; };

  /** While a run goes: "Checking now: 3 of 8, Pay" in its parts, the same words. */
  function markStatus(screen, st) {
    const status = screen.querySelector('[data-part="status"]');
    if (!status || !st.checking || status.querySelector(`.${WRAP}`)) return;
    const t = [...status.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    const m = t && /^(.*?:\s*)(\d+\s+of\s+\d+)(,\s*)([\s\S]*)$/.exec(t.textContent);
    if (!m) return;
    const frag = document.createDocumentFragment();
    frag.append(wrap('rh-pre', m[1]), wrap('rh-count', m[2]), wrap('rh-sep', m[3]), wrap('rh-post', m[4]));
    t.replaceWith(frag);
  }

  /** Acts: the chapters heading the run's rows, in order (never "Not run" or "After the run"). */
  function markActs(screen, st) {
    const run = screen.querySelector('[data-part="run"]');
    if (!run) return;
    let k = 0, ch = null;
    for (const x of st.tests) {
      if (!x.status || x.status === 'skipped') continue;
      if ((x.chapter || '') !== ch) { ch = x.chapter || ''; if (ch) k++; }
    }
    [...run.querySelectorAll(':scope > .day')].forEach((d, i) => { if (i < k) d.dataset.rhAct = ROMAN[i] || String(i + 1); else delete d.dataset.rhAct; });
  }

  /** Scenes: each test's number in the margin; a cue's own line under it. */
  function markScenes(screen) {
    const subject = (screen.querySelector('[data-part="card"] .ct')?.textContent || '').trim();
    for (const row of screen.querySelectorAll('a.trow[data-journey]')) {
      if (row.querySelector(`.rh-sc.${ADD}`)) continue;
      const n = /\/watch\/run#(\d+)$/.exec(row.getAttribute('href') || '');
      const ran = row.dataset.status && row.dataset.status !== 'none' && row.dataset.status !== 'skipped';
      row.prepend(add('span', 'rh-sc', ran && n ? n[1] : ''));
      const cue = row.dataset.status === 'failed' || row.dataset.status === 'changed';
      const why = (row.getAttribute('title') || '').trim();
      const title = (row.querySelector('.t')?.textContent || '').trim();
      if (cue && why && title !== subject) row.append(add('span', 'rh-note', why));
    }
  }

  /** The scene on now: the one test the status line names. */
  function markNow(screen, st) {
    screen.querySelectorAll('[data-rh-now]').forEach((e) => delete e.dataset.rhNow);
    const title = st.checking && st.checking.title;
    if (!title) return;
    const rows = [...screen.querySelectorAll('[data-part="run"] a.trow[data-journey]')].filter((r) => (r.querySelector('.t')?.textContent || '').trim() === title);
    if (rows.length === 1) rows[0].dataset.rhNow = '';
    const at = st.tests.map((x, i) => x.title === title ? i : -1).filter((i) => i >= 0);
    const marks = screen.querySelectorAll('[data-part="marks"] i');
    if (at.length === 1 && marks[at[0]]) marks[at[0]].dataset.rhNow = '';
  }

  function clean(where) {
    if (!where) return;
    where.querySelectorAll(`.${ADD}`).forEach((e) => e.remove());
    let w;
    while ((w = where.querySelector(`.${WRAP}`))) { const p = w.parentNode; w.replaceWith(...w.childNodes); p.normalize(); }
    where.querySelectorAll('[data-rh-now]').forEach((e) => delete e.dataset.rhNow);
    where.querySelectorAll('[data-rh-act]').forEach((e) => delete e.dataset.rhAct);
  }

  window.retakeConcept(ID, {
    paint(screen, st) {
      root = screen;
      markStatus(screen, st);
      markActs(screen, st);
      markScenes(screen);
      markNow(screen, st);
    },
    leave() { clean(root); root = null; },
  });
})();
