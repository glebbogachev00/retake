/* One sentence (minimal): the words it adds over the screen, from the screen's own state and nothing pressable.
   The sentence names the test it is about ("Book a room looks different.", "“Book a room” passes again."), the
   row that would only say it again is folded away, and while a run goes the numbers read as the last run's
   ("Last run: 4 passed"). Every control stays the screen's own (docs/prototype.md, "Concepts"). */
(() => {
  const ID = 'sentence';
  const el = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text != null) e.textContent = text; return e; };
  /** The headline: the test's name in it, never a time; and the one row that only repeats it, folded. */
  function headline(side, s, o) {
    const card = side.querySelector('.card');
    if (!card) return;
    const ct = card.querySelector('.ct'), words = ct ? ct.textContent.replace(/^[✓✕△]\s*/, '').trim() : '';
    let text = '';
    if (s.card.kind === 'different') {
      const diff = s.tests.filter((t) => t.status === 'changed');
      const one = diff.length === 1 ? diff[0].title : null;
      text = one ? o.different(one) : `${diff.length} tests look different.`;
      if (one) for (const row of side.querySelectorAll('.ins-row.chg')) {
        const name = (row.querySelector('.ins-name') || {}).textContent || '';
        if (name.replace(/^[△✕]\s*/, '').replace(/ · laptop and phone$/, '').trim() === one) row.classList.add('dna-gone');
      }
      card.classList.add('dna-sub');
    } else if (/^Fixed:/.test(words)) {
      text = o.fixed(words.replace(/^Fixed:\s*/, '').replace(/ since .*$/, '').replace(/, the last .*$/, '').replace(/\.$/, ''));
      card.classList.add('dna-fixed');
    }
    if (text) card.appendChild(el('p', 'dna-h', text));
  }
  /** While a run goes: how the last run went, said as the last run's. */
  function lastRun(side, s) {
    if (!s.working) return;
    const n = (st) => s.tests.filter((t) => t.status === st).length;
    const parts = [[n('unchanged'), 'passed'], [n('failed'), 'broke'], [n('changed'), n('changed') === 1 ? 'looks different' : 'look different']].filter(([v]) => v).map(([v, w]) => `${v} ${w}`);
    if (parts.length) side.appendChild(el('p', 'dna-last', `Last run: ${parts.join(', ')}`));
  }
  function clear(root) {
    root.querySelectorAll('.dna-h, .dna-last').forEach((e) => e.remove());
    root.querySelectorAll('.dna-gone, .dna-sub, .dna-fixed').forEach((e) => e.classList.remove('dna-gone', 'dna-sub', 'dna-fixed'));
  }
  retakeConcept(ID, {
    paint(screen, s) {
      clear(screen);
      const side = screen.querySelector('[data-part="side"]');
      if (!side) return;
      headline(side, s, { different: (name) => `${name} looks different.`, fixed: (what) => `${what}.` });
      lastRun(side, s);
    },
    leave() { clear(document); },
  });
})();
