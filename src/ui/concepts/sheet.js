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
    root.querySelectorAll('.sh-stamp, .sh-row, .sh-plate, .sh-checking, .dna-h, .sh-sub').forEach((e) => e.remove());
    root.querySelectorAll('.sh-n0, .sh-broke, .sh-diff, .sh-quiet, .sh-fixed, .sh-said, .dna-gone, .dna-sub, .dna-fixed').forEach((e) => e.classList.remove('sh-n0', 'sh-broke', 'sh-diff', 'sh-quiet', 'sh-fixed', 'sh-said', 'dna-gone', 'dna-sub', 'dna-fixed'));
  }
  retakeConcept(ID, {
    paint(screen, s) {
      clear(screen);
      // The lines laid out so none crosses another: each label on the first row where it sits clear of every
      // line passing down through that row, and its own line clear of every label above it; a label that would
      // run off the plate's right edge hangs to the left of its line instead.
      function lay(calls) {
        const W = calls.clientWidth;
        if (!W) return;
        const items = [...calls.querySelectorAll('.sh-call')].map((c) => {
          const x = parseFloat(c.style.getPropertyValue('--x')) / 100 * W, w = Math.min(c.scrollWidth + 14, W);
          const right = x + w > W && x - w >= 0;
          return { c, line: c.previousElementSibling, x, right, a: right ? x - w : x, b: right ? x : Math.min(W, x + w), row: 0 };
        }).sort((p, q) => q.x - p.x);
        const placed = [];
        for (const it of items) {
          for (let r = 0; ; r++) {
            const ok = placed.every((p) => (p.row < r ? !(it.x >= p.a - 4 && it.x <= p.b + 4) : true)
              && (p.row > r ? !(p.x >= it.a - 4 && p.x <= it.b + 4) : true)
              && (p.row === r ? (it.b < p.a - 8 || it.a > p.b + 8) : true));
            if (ok) { it.row = r; break; }
          }
          placed.push(it);
        }
        for (const it of placed) {
          for (const e of [it.c, it.line]) e.style.setProperty('--row', String(it.row));
          it.c.classList.toggle('right', it.right);
          if (!it.right) it.c.style.maxWidth = `${W - it.x}px`;
        }
        calls.style.setProperty('--rows', String(Math.max(...placed.map((p) => p.row)) + 1));
      }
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
        const W = { broke: 'Broke', fixed: 'Fixed', different: 'Looks different', held: 'All passed' };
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
      // The plate: what it is about (the project's last run, and when), how many tests held as one big reading,
      // the run as a bar with one segment per test, and a line from each test that needs you to its name and what
      // happened to it, in Watch's own words. It replaces the screen's counts, which say the same less plainly.
      const marks = side.querySelector('[data-part="marks"]');
      if (marks && s.tests.length) {
        const proj = ((document.querySelector('.rt-proj') || {}).textContent || '').replace(/[▾▼⌄]/g, '').trim();
        const card = (t) => screen.querySelector(`.tcard[data-journey="${CSS.escape(t.name)}"]`);
        const said = (t) => ((card(t) || document).querySelector('.tmeta .s') || {}).textContent || '';
        const kind = (t) => t.now ? 'now' : t.status === 'failed' ? 'broke' : t.status === 'changed' ? 'chg' : (card(t) || { classList: { contains: () => false } }).classList.contains('sh-fixed') ? 'fixed' : t.status === 'unchanged' ? 'held' : 'none';
        const ran = s.tests.filter((t) => t.status && t.status !== 'skipped');
        const held = ran.filter((t) => t.status === 'unchanged').length, notRun = s.tests.length - ran.length;
        const secs = ran.reduce((a, t) => a + (t.seconds || 0), 0);
        const plate = el('div', 'sh-plate');
        // When: the screen's own "Checked" line, which it keeps whether or not checks are scheduled.
        let when = s.checked || '';
        for (const d of side.querySelectorAll('.ins-reads > div')) if (/^Checked$/i.test(((d.querySelector('dt') || {}).textContent || '').trim())) when = ((d.querySelector('dd') || {}).textContent || '').trim() || when;
        // The band says what the plate is about; the project's name is in the header right above it.
        const band = el('div', 'sh-band', `<span><b>Last run</b> · ${s.tests.length} test${s.tests.length === 1 ? '' : 's'}</span>${when ? `<span>${esc(when)}</span>` : ''}`);
        const read = el('div', 'sh-read', `<b>${held}</b><span>of ${ran.length} passed</span>`);
        const bar = el('div', 'sh-bar');
        bar.style.setProperty('--n', String(s.tests.length));
        const calls = el('div', 'sh-calls');
        const named = ((side.querySelector('.dna-h') || side.querySelector('.card.loud .ct') || {}).textContent || '').replace(/^[✓✕△]\s*/, '').trim();
        let row = 0;
        s.tests.forEach((t, i) => {
          const k = kind(t);
          const seg = el('i', `sh-seg ${k}`);
          seg.title = t.title;
          bar.appendChild(seg);
          if (k === 'held' || k === 'none') return;
          // What happened, in the run's own words: why it broke or what now reads differently, never the caption again.
          const why = (t.happened || '').replace(/\.$/, '');
          const what = k === 'now' ? 'checking now' : k === 'fixed' ? 'passes again' : why ? why.replace(/^./, (c) => c.toLowerCase()) : (said(t) || (k === 'broke' ? 'Broke' : 'Looks different')).replace(/^./, (c) => c.toLowerCase());
          const x = (i + 0.5) / s.tests.length * 100;
          // The test the verdict is about is named only: the verdict above already says what happened to it.
          const c = el('span', `sh-call ${k}`, t.title === named ? `<b>${esc(t.title)}</b>` : `<b>${esc(t.title)}</b>: ${esc(what)}`);
          const line = el('span', `sh-line ${k}`);
          for (const e of [c, line]) e.style.setProperty('--x', `${x}%`);
          row++;
          calls.append(line, c);
        });
        const foot = el('div', 'sh-foot', [secs ? `Took ${esc(took(secs))}` : '', notRun ? `${notRun} not run` : ''].filter(Boolean).join(' · '));
        plate.append(band, read, bar);
        if (row) plate.appendChild(calls);
        if (foot.textContent) plate.appendChild(foot);
        // When nothing needs you, the reading says it all: no bar of segments that all look the same.
        if (!row && !notRun && !s.working) plate.classList.add('sh-all');
        marks.before(plate);
        if (row) lay(calls);
      }
    },
    leave() { clear(document); },
  });
})();
