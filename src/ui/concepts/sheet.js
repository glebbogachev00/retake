/* The spec sheet (balanced): what it adds over the screen, all of it from the screen's own state and nothing
   pressable. A stamp on every real verdict (BROKE, FIXED, LOOKS DIFFERENT, ALL HELD) and, while a run goes, a
   CHECKING label instead; the verdict naming its test, the row that would only repeat it folded away; and the
   spec plate's own rows (how many steps, how long they took, added up from the run). The time is said once, on
   the plate. Every control stays the screen's own (docs/prototype.md, "Concepts"). */
(() => {
  const ID = 'sheet';
  const took = (sec) => sec < 60 ? `${Math.round(sec)} s` : `${Math.floor(sec / 60)} min${sec % 60 >= 1 ? ` ${Math.round(sec % 60)} s` : ''}`;
  const el = (tag, cls, html) => { const e = document.createElement(tag); e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function clear(root) {
    root.querySelectorAll('.sh-stamp, .sh-row, .sh-checking, .dna-h').forEach((e) => e.remove());
    root.querySelectorAll('.sh-n0, .sh-broke, .dna-gone, .dna-sub, .dna-fixed').forEach((e) => e.classList.remove('sh-n0', 'sh-broke', 'dna-gone', 'dna-sub', 'dna-fixed'));
  }
  retakeConcept(ID, {
    paint(screen, s) {
      clear(screen);
      const side = screen.querySelector('[data-part="side"]');
      if (!side) return;
      const card = side.querySelector('.card');
      // The verdict and its stamp. Never a time here: the plate says when.
      let stamp = '';
      if (card) {
        const ct = card.querySelector('.ct'), words = ct ? ct.textContent.replace(/^[✓✕△]\s*/, '').trim() : '';
        let head = '';
        if (card.classList.contains('loud') && s.card.kind === 'broke') stamp = 'broke';
        else if (s.card.kind === 'different') {
          stamp = 'different';
          const diff = s.tests.filter((t) => t.status === 'changed'), one = diff.length === 1 ? diff[0].title : null;
          head = one || `${diff.length} tests`;
          if (one) for (const row of side.querySelectorAll('.ins-row.chg')) {
            const name = (row.querySelector('.ins-name') || {}).textContent || '';
            if (name.replace(/^[△✕]\s*/, '').replace(/ · laptop and phone$/, '').trim() === one) row.classList.add('dna-gone');
          }
          card.classList.add('dna-sub');
        } else if (/^Fixed:/.test(words)) {
          stamp = 'fixed';
          head = words.replace(/^Fixed:\s*/, '').replace(/ since .*$/, '').replace(/, the last .*$/, '').replace(/\.$/, '') + '.';
          card.classList.add('dna-fixed');
        } else if (s.card.kind === 'passed' && !s.working && /went as it did before/.test(words)) stamp = 'held';
        if (head) card.appendChild(el('p', 'dna-h', esc(head)));
        const W = { broke: 'Broke', fixed: 'Fixed', different: 'Looks different', held: 'All held' };
        if (stamp) {
          const st = el('span', `sh-stamp ${stamp}`, `${W[stamp]}<small>Seen in the run</small>`);
          st.setAttribute('aria-hidden', 'true');
          card.appendChild(st);
        }
      }
      // While a run goes: no stamp on a verdict not reached yet, only the run's own label.
      if (s.working && !stamp) {
        const c = el('span', 'sh-checking', 'Checking');
        c.setAttribute('aria-hidden', 'true');
        side.appendChild(c);
      }
      // The plate: its numbers, quiet when nothing; and what the run adds up to.
      const marks = side.querySelector('[data-part="marks"]');
      if (marks) {
        for (const row of marks.querySelectorAll(':scope > div')) {
          const v = (row.querySelector('dd') || {}).textContent;
          if (v === '0') row.classList.add('sh-n0');
          else if (/^(Broke|Didn’t start)$/.test((row.querySelector('dt') || {}).textContent || '')) row.classList.add('sh-broke');
        }
        const ran = s.tests.filter((t) => t.status && t.status !== 'skipped');
        const steps = ran.reduce((a, t) => a + (t.steps || 0), 0), secs = ran.reduce((a, t) => a + (t.seconds || 0), 0);
        const rows = [['Steps', steps ? String(steps) : ''], ['Run time', secs ? took(secs) : '']].filter(([, v]) => v);
        if (!s.working) for (const [k, v] of rows) marks.appendChild(el('div', 'sh-row', `<dt>${k}</dt><dd>${esc(v)}</dd>`));
      }
    },
    leave() { clear(document); },
  });
})();
