/* The dial (maximal): the one reading that matters, how many tests need you, in the centre of a big dial, with
   a mark for every test round it (bone passed, amber looks different, red broke, dim not run). While a run goes
   the centre counts where it is, the marks this run has checked light up and the one being checked pulses: it
   moves because the run moves. Drawn from the screen's own state; nothing in it is pressable, every control
   stays the screen's own (docs/prototype.md, "Concepts"). */
(() => {
  const ID = 'dial';
  const NS = 'http://www.w3.org/2000/svg';
  let dial = null;
  const R = 132, W = 20, C = 160;
  const pt = (a, r) => [C + r * Math.sin(a), C - r * Math.cos(a)];
  function arc(a0, a1, r) {
    const [x0, y0] = pt(a0, r), [x1, y1] = pt(a1, r);
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  }
  const kind = (t) => t.status === 'failed' ? 'fail' : t.status === 'changed' ? 'chg' : t.status === 'unchanged' ? 'ok' : 'none';
  function draw(s) {
    const tests = s.tests, n = Math.max(tests.length, 1);
    const gap = n > 1 ? Math.min(0.12, 1.2 / n) : 0;
    const C0 = s.checking, start = C0 && C0.startedAt ? Date.parse(C0.startedAt) : 0;
    const segs = tests.map((t, i) => {
      const a0 = (i / n) * Math.PI * 2 + gap / 2, a1 = ((i + 1) / n) * Math.PI * 2 - gap / 2;
      let cls = kind(t);
      if (C0) cls += t.now ? ' now' : t.at && start && Date.parse(t.at) >= start ? ' done' : ' wait';
      return `<path class="seg ${cls}" d="${n === 1 ? arc(0.001, Math.PI * 2 - 0.001, R) : arc(a0, a1, R)}"><title>${t.title.replace(/[<&]/g, '')}</title></path>`;
    }).join('');
    // The chronograph's own scale: sixty fine ticks, every fifth longer, under the marks.
    let ticks = '';
    for (let k = 0; k < 60; k++) { const a = (k / 60) * Math.PI * 2, long = k % 5 === 0; const [x0, y0] = pt(a, R - W / 2 - 8), [x1, y1] = pt(a, R - W / 2 - (long ? 20 : 13)); ticks += `<line class="tick${long ? ' long' : ''}" x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}"/>`; }
    const need = s.broke + s.different;
    const big = C0 ? String(C0.n) : s.ran ? String(need) : '–';
    const tone = C0 ? 'run' : s.broke ? 'fail' : s.different ? 'chg' : 'ok';
    const top = C0 ? `of ${C0.total}` : s.ran ? `of ${s.ran} ${s.ran === 1 ? 'test' : 'tests'}` : '';
    const under = C0 ? 'Checking' : s.ran ? (need === 1 ? 'Needs you' : 'Need you') : 'Not run yet';
    return `<svg viewBox="0 0 320 320" aria-hidden="true" focusable="false"><circle class="face" cx="${C}" cy="${C}" r="${R + W / 2 + 10}"/><circle class="bezel" cx="${C}" cy="${C}" r="${R + W / 2 + 10}"/>${ticks}${segs}`
      + `<text class="top" x="${C}" y="${C - 74}">${top}</text><text class="big ${tone}" x="${C}" y="${C + 40}">${big}</text><text class="under" x="${C}" y="${C + 72}">${under}</text></svg>`;
  }
  retakeConcept(ID, {
    paint(screen, s) {
      const side = screen.querySelector('[data-part="side"]');
      if (!side) return;
      if (!dial) { dial = document.createElement('div'); dial.className = 'dl-dial'; dial.setAttribute('aria-hidden', 'true'); }
      const html = draw(s);
      if (dial.dataset.html !== html) { dial.innerHTML = html; dial.dataset.html = html; }
      if (dial.parentNode !== side || side.lastElementChild !== dial) side.appendChild(dial);
    },
    leave() { dial?.remove(); dial = null; },
  });
})();
