/* The dial (maximal): the one reading that matters, how many tests need you, in the centre of a big dial, with
   a mark for every test round it (bone passed, amber looks different, red broke, dim not run), read in order:
   the number, "needs you", "of 4 tests". While a run goes the dial says only that: cream, one arc for how far
   the run has got and "Checking 1 of 4" in the centre, never a number that could be read as needing you. It
   also names the test in the verdict, folds away the row that would only repeat it, and says the last run's
   numbers as the last run's. Drawn from the screen's own state; nothing in it is pressable, every control
   stays the screen's own (docs/prototype.md, "Concepts"). */
(() => {
  const ID = 'dial';
  let dial = null;
  const R = 132, W = 20, C = 160;
  const pt = (a, r) => [C + r * Math.sin(a), C - r * Math.cos(a)];
  function arc(a0, a1, r) {
    const [x0, y0] = pt(a0, r), [x1, y1] = pt(a1, r);
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  }
  const kind = (t) => t.status === 'failed' ? 'fail' : t.status === 'changed' ? 'chg' : t.status === 'unchanged' ? 'ok' : 'none';
  const el = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text != null) e.textContent = text; return e; };
  function draw(s) {
    const tests = s.tests, n = Math.max(tests.length, 1);
    const C0 = s.checking;
    // The chronograph's own scale: sixty fine ticks, every fifth longer, under the marks.
    let ticks = '';
    for (let k = 0; k < 60; k++) { const a = (k / 60) * Math.PI * 2, long = k % 5 === 0; const [x0, y0] = pt(a, R - W / 2 - 8), [x1, y1] = pt(a, R - W / 2 - (long ? 20 : 13)); ticks += `<line class="tick${long ? ' long' : ''}" x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}"/>`; }
    const face = `<svg viewBox="0 0 320 320" aria-hidden="true" focusable="false"><circle class="face" cx="${C}" cy="${C}" r="${R + W / 2 + 10}"/><circle class="bezel" cx="${C}" cy="${C}" r="${R + W / 2 + 10}"/>${ticks}`;
    if (C0) {
      // A run going: one arc, as far as the run has got, in cream; nothing to read as a result.
      const done = Math.max(0.02, Math.min(1, (C0.n - 0.5) / Math.max(C0.total, 1)));
      return face + `<path class="track" d="${arc(0.001, Math.PI * 2 - 0.001, R)}"/><path class="prog" d="${arc(0.001, Math.max(0.05, done * Math.PI * 2 - 0.001), R)}"/>`
        + `<text class="under" x="${C}" y="${C - 22}">Checking</text><text class="mid" x="${C}" y="${C + 34}">${C0.n} of ${C0.total}</text></svg>`;
    }
    const gap = n > 1 ? Math.min(0.12, 1.2 / n) : 0;
    const segs = tests.map((t, i) => {
      const a0 = (i / n) * Math.PI * 2 + gap / 2, a1 = ((i + 1) / n) * Math.PI * 2 - gap / 2;
      return `<path class="seg ${kind(t)}" d="${n === 1 ? arc(0.001, Math.PI * 2 - 0.001, R) : arc(a0, a1, R)}"><title>${t.title.replace(/[<&]/g, '')}</title></path>`;
    }).join('');
    const need = s.broke + s.different;
    const big = s.ran ? String(need) : '–';
    const tone = s.broke ? 'fail' : s.different ? 'chg' : 'ok';
    const under = s.ran ? (need === 1 ? 'Needs you' : 'Need you') : 'Not run yet';
    const of = s.ran ? `of ${s.ran} ${s.ran === 1 ? 'test' : 'tests'}` : '';
    return face + segs + `<text class="big ${tone}" x="${C}" y="${C + 18}">${big}</text><text class="under" x="${C}" y="${C + 54}">${under}</text><text class="top" x="${C}" y="${C + 76}">${of}</text></svg>`;
  }
  function clear(root) {
    root.querySelectorAll('.dna-h, .dna-last, .dl-left').forEach((e) => e.remove());
    root.querySelectorAll('.dna-gone, .dna-sub, .dna-fixed').forEach((e) => e.classList.remove('dna-gone', 'dna-sub', 'dna-fixed'));
  }
  retakeConcept(ID, {
    paint(screen, s) {
      const side = screen.querySelector('[data-part="side"]');
      if (!side) return;
      clear(screen);
      if (!dial) { dial = document.createElement('div'); dial.className = 'dl-dial'; dial.setAttribute('aria-hidden', 'true'); }
      const html = draw(s);
      if (dial.dataset.html !== html) { dial.innerHTML = html; dial.dataset.html = html; }
      if (dial.parentNode !== side || side.lastElementChild !== dial) side.appendChild(dial);
      // The verdict names its test; the quoted words of the page are never set in capitals here.
      const card = side.querySelector('.card');
      if (card) {
        const ct = card.querySelector('.ct'), words = ct ? ct.textContent.replace(/^[✓✕△]\s*/, '').trim() : '';
        let head = '';
        if (s.card.kind === 'different') {
          const diff = s.tests.filter((t) => t.status === 'changed'), one = diff.length === 1 ? diff[0].title : null;
          head = one ? `${one} looks different.` : `${diff.length} tests look different.`;
          if (one) for (const row of side.querySelectorAll('.ins-row.chg')) {
            const name = (row.querySelector('.ins-name') || {}).textContent || '';
            if (name.replace(/^[△✕]\s*/, '').replace(/ · laptop and phone$/, '').trim() === one) row.classList.add('dna-gone');
          }
          card.classList.add('dna-sub');
        } else if (/^Fixed:/.test(words)) {
          head = words.replace(/^Fixed:\s*/, '').replace(/ since .*$/, '').replace(/, the last .*$/, '').replace(/[“”]/g, '').replace(/\.$/, '') + '.';
          card.classList.add('dna-fixed');
        }
        if (head) card.appendChild(el('p', 'dna-h', head));
      }
      if (s.working) {
        // How long is left, in the screen's own words; "1 of 4" is said once, in the dial.
        const v = side.querySelector('.ins-run .ins-v');
        const left = v ? (v.textContent.split(' · ')[1] || '') : '';
        if (left) side.appendChild(el('p', 'dl-left', left));
        const n = (st) => s.tests.filter((t) => t.status === st).length;
        const parts = [[n('unchanged'), 'passed'], [n('failed'), 'broke'], [n('changed'), n('changed') === 1 ? 'looks different' : 'look different']].filter(([x]) => x).map(([x, w]) => `${x} ${w}`);
        if (parts.length) side.appendChild(el('p', 'dna-last', `Last run: ${parts.join(', ')}`));
      }
    },
    leave() { dial?.remove(); dial = null; clear(document); },
  });
})();
