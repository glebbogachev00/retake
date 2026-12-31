/* The spec sheet (balanced): what it adds over the screen, all of it from the screen's own state and nothing
   pressable. A stamp on every real verdict (BROKE, FIXED, LOOKS DIFFERENT, ALL HELD) and, while a run goes, a
   CHECKING label instead; the verdict naming its test, the row that would only repeat it folded away; and the
   spec plate's own row (how long the run took, added up from it). The time is said once, on
   the plate. Every control stays the screen's own (docs/prototype.md, "Concepts"). */
(() => {
  const ID = 'sheet';
  const took = (sec) => sec < 60 ? `${Math.round(sec)} s` : `${Math.floor(sec / 60)} min${sec % 60 >= 1 ? ` ${Math.round(sec % 60)} s` : ''}`;
  const el = (tag, cls, html) => { const e = document.createElement(tag); e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function clear(root) {
    root.querySelectorAll('.sh-stamp, .sh-row, .sh-checking, .dna-h, .sh-sub').forEach((e) => e.remove());
    root.querySelectorAll('.sh-n0, .sh-broke, .sh-diff, .sh-quiet, .sh-fixed, .sh-said, .dna-gone, .dna-sub, .dna-fixed').forEach((e) => e.classList.remove('sh-n0', 'sh-broke', 'sh-diff', 'sh-quiet', 'sh-fixed', 'sh-said', 'dna-gone', 'dna-sub', 'dna-fixed'));
  }
  retakeConcept(ID, {
    paint(screen, s) {
      clear(screen);
      // The frames' captions: a fix in its own green, and "of 6" already says how many steps there are.
      for (const c of screen.querySelectorAll('.tcard')) {
        const st = c.querySelector('.tmeta .s');
        if (!st) continue;
        if (/^Fixed\b/.test(st.textContent || '')) c.classList.add('sh-fixed');
        if (/\bof \d+\b/.test(st.textContent || '')) for (const sp of c.querySelectorAll('.tmeta .sp')) if (/\bsteps?$/.test(sp.textContent || '')) sp.classList.add('sh-said');
      }
      const side = screen.querySelector('[data-part="side"]');
      if (!side) return;
      const card = side.querySelector('.card');
      // The verdict and its stamp. Never a time here: the plate says when.
      let stamp = '';
      if (card) {
        const ct = card.querySelector('.ct'), words = ct ? ct.textContent.replace(/^[✓✕△]\s*/, '').trim() : '';
        let head = '', sub = '';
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
          // One way to see it: what changed, when the screen can show it; the frame on the strip plays the run.
          if (card.querySelector('#showme')) for (const a of card.querySelectorAll('.btns a.rt-quiet')) if (/^Watch/.test(a.textContent || '')) a.classList.add('dna-gone');
        } else if (/^Fixed:/.test(words)) {
          stamp = 'fixed';
          // The verdict is the test, as in every state; what happened to it is the line under it.
          const said = words.replace(/^Fixed:\s*/, '').replace(/ since .*$/, '').replace(/, the last .*$/, '').replace(/\.$/, '');
          const named = said.match(/^“([^”]+)”\s*(.*)$/);
          head = named ? named[1] : said;
          const rest = named && named[2] ? named[2] : '';
          if (rest) sub = rest.charAt(0).toUpperCase() + rest.slice(1) + '.';
          card.classList.add('dna-fixed');
        } else if (s.card.kind === 'passed' && !s.working && /went as it did before/.test(words)) { stamp = 'held'; card.classList.add('sh-quiet'); }
        if (head) card.appendChild(el('p', 'dna-h', esc(head)));
        if (sub) card.appendChild(el('p', 'sh-sub', esc(sub)));
        const W = { broke: 'Broke', fixed: 'Fixed', different: 'Looks different', held: 'All held' };
        if (stamp) {
          const st = el('span', `sh-stamp ${stamp}`, W[stamp]);
          st.setAttribute('aria-hidden', 'true');
          card.appendChild(st);
        }
      }
      // "Latest results" says nothing the stamp doesn't; a name ("Maya's results") stays.
      const whose = side.querySelector('.ins-whose');
      if (whose && /^latest results$/i.test((whose.textContent || '').trim())) whose.classList.add('dna-gone');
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
          if (/^Look(s)? different$/i.test((row.querySelector('dt') || {}).textContent || '')) row.classList.add('sh-diff');
          if (v === '0') row.classList.add('sh-n0');
          else if (/^(Broke|Didn’t start)$/.test((row.querySelector('dt') || {}).textContent || '')) row.classList.add('sh-broke');
        }
        const ran = s.tests.filter((t) => t.status && t.status !== 'skipped');
        const secs = ran.reduce((a, t) => a + (t.seconds || 0), 0);
        const rows = [['Run time', secs ? took(secs) : '']].filter(([, v]) => v);
        if (!s.working) for (const [k, v] of rows) marks.appendChild(el('div', 'sh-row', `<dt>${k}</dt><dd>${esc(v)}</dd>`));
      }
    },
    leave() { clear(document); },
  });
})();
