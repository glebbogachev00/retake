/* The spec sheet (balanced): what it adds over the screen, all of it from the screen's own state and nothing
   pressable. The stamp on the verdict (BROKE or FIXED, with when it was seen), the spec plate's own rows (how many
   steps, how long they took, all of them added up from the run), and the provenance line that
   signs the sheet. Every control stays the screen's own (docs/prototype.md, "Concepts"). */
(() => {
  const ID = 'sheet';
  const when = (s) => { const m = /^Checked (.+?)(?: ·|$)/.exec(s.status || ''); return s.checked || (m ? m[1] : null); };
  const took = (sec) => sec < 60 ? `${Math.round(sec)} s` : `${Math.floor(sec / 60)} min${sec % 60 >= 1 ? ` ${Math.round(sec % 60)} s` : ''}`;
  const el = (tag, cls, html) => { const e = document.createElement(tag); e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function clear(root) {
    root.querySelectorAll('.sh-stamp, .sh-row, .sh-prov').forEach((e) => e.remove());
    root.querySelectorAll('.sh-n0, .sh-broke').forEach((e) => e.classList.remove('sh-n0', 'sh-broke'));
  }
  retakeConcept(ID, {
    paint(screen, s) {
      clear(screen);
      const at = when(s);
      // The stamp: the one verdict worth stamping, on the verdict itself.
      const card = screen.querySelector('[data-part="side"] .card');
      if (card) {
        const fixed = !!card.querySelector('.ct .mk.ok') && /^\W*Fixed:/.test(card.querySelector('.ct').textContent.trim());
        const word = card.classList.contains('loud') && s.card.kind === 'broke' ? 'Broke' : fixed ? 'Fixed' : '';
        if (word) {
          const st = el('span', `sh-stamp${word === 'Broke' ? ' broke' : ''}`, `${word}<small>Seen in the run${at ? ' · ' + esc(at) : ''}</small>`);
          st.setAttribute('aria-hidden', 'true');
          card.appendChild(st);
        }
      }
      // The plate: its numbers, quiet when nothing; and what the run adds up to.
      const marks = screen.querySelector('[data-part="marks"]');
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
      // The provenance line: what was seen and when, and the name last.
      const side = screen.querySelector('[data-part="side"]');
      if (side && at && s.ran && !s.working) {
        const p = el('p', 'sh-prov', `Seen in a real browser. ${s.ran} test${s.ran === 1 ? '' : 's'}, ${esc(at)}. <b>Retake.</b>`);
        side.appendChild(p);
      }
    },
    leave() { clear(document); },
  });
})();
