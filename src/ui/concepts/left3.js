/* The instrument (maximal): the left side of the project screen, a calm panel: how many need you, the readings, the run with its time left, then the problems.
   Real data only, from the screen's own state; the screen's card keeps its controls and becomes the first of
   the problems; every other problem gets the moves the window already has for it. Every rule is in left3.css. */
(() => {
  const ID = 'left3', VARIANT = 'instrument';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const MARK = { failed: '✕', changed: '△' };
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;

  /** What is happening now, in one line: a run going (how far, and about how long is left, from its own pace), else when it was checked and when it is next. */
  function now(state) {
    const C = state.checking;
    if (C) {
      let left = '';
      if (C.startedAt && C.n > 1) {
        const per = (Date.now() - Date.parse(C.startedAt)) / (C.n - 1);
        const ms = per * (C.total - C.n + 1);
        if (Number.isFinite(ms) && ms > 0) left = ms < 60000 ? 'under a minute left' : `about ${Math.round(ms / 60000)} min left`;
      }
      return { words: ['Checking now', `${C.n} of ${C.total}`, left].filter(Boolean).join(' · '), part: Math.max(0, Math.min(1, (C.n - 1) / C.total)), left };
    }
    if (state.checked && state.next) return { words: `Checked ${state.checked} · next ${state.next}`, part: null, left: '' };
    return { words: state.status || '', part: null, left: '' };
  }
  /** The run's verdict, said once, so it is never read as the run going now. */
  function verdict(state, counts) {
    const word = (state.headline.split(':')[0] || 'The run').trim();
    const whose = state.working ? 'Latest results' : /^(Today|Yesterday|Last night)$/.test(word) ? `${word}’s run` : `The run on ${word}`;
    const bits = [counts.broke ? n(counts.broke, 'broke', 'broke') : '', counts.different ? `${counts.different} ${counts.different === 1 ? 'looks' : 'look'} different` : '', counts.passed ? `${counts.passed} passed` : ''].filter(Boolean);
    if (!bits.length) return { whose, words: 'Nothing has run yet.' };
    return { whose, words: `${whose}: ${bits.join(', ')}.` };
  }

  // A phrase never breaks inside itself ("1 looks different"): the line wraps only between phrases.
  const keep = (words) => esc(words).split(', ').map((x) => x.replace(/ /g, '\u00a0')).join(', ').replace(/:\u00a0/, ': ');
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

  function paint(screen, state) {
    const side = screen.querySelector('[data-part="side"]');
    if (!side) return;
    side.querySelectorAll('.lx').forEach((e) => e.remove());
    const card = side.querySelector('[data-part="card"]');
    const T = state.tests;
    const counts = { broke: state.broke, different: state.different, passed: T.filter((t) => t.status === 'unchanged').length };
    const problems = T.filter((t) => t.status === 'failed').concat(T.filter((t) => t.status === 'changed'));
    const N = now(state);
    const kind = state.card.kind;
    const first = kind === 'broke' ? problems.find((t) => t.name === state.card.journey) : null;
    const rest = problems.filter((t) => t !== first);

    // ---- what is happening, and the verdict ----
    const top = el('div', 'lx lx-top');
    if (VARIANT === 'instrument') {
      const need = problems.length;
      const readings = [['Passed', counts.passed], ['Broke', counts.broke], ['Look different', counts.different]]
        .map(([k, v]) => `<div class="lx-read"><dt>${k}</dt><dd>${v}</dd></div>`).join('');
      const when = N.part != null
        ? `<div class="lx-run"><p class="lx-k">Checking now</p><p class="lx-v">${esc(state.checking.n)} of ${esc(state.checking.total)}${N.left ? ` <span>· ${esc(N.left)}</span>` : ''}</p><span class="lx-bar"><i style="width:${Math.round(N.part * 100)}%"></i></span></div>`
        : state.checked && state.next ? `<dl class="lx-when"><div class="lx-read"><dt>Checked</dt><dd>${esc(state.checked)}</dd></div><div class="lx-read"><dt>Next check</dt><dd>${esc(state.next)}</dd></div></dl>` : `<p class="lx-k">${esc(state.status)}</p>`;
      top.innerHTML = `<div class="lx-panel"><p class="lx-k">${need ? 'Need you' : 'Nothing needs you'}</p><p class="lx-big">${need}</p>`
        + `<dl class="lx-reads">${readings}</dl>${when}</div>`;
      // The readings are the verdict: said once, in the panel, under whose run they are.
      top.querySelector('.lx-panel').prepend(el('p', 'lx-whose', esc(verdict(state, counts).whose)));
    } else {
      top.innerHTML = `<p class="lx-now">${esc(N.words)}</p>${N.part != null ? `<span class="lx-bar" role="progressbar" aria-valuenow="${Math.round(N.part * 100)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${Math.round(N.part * 100)}%"></i></span>` : ''}`
        + `<p class="lx-verdict">${keep(verdict(state, counts).words)}</p>`;
    }
    side.prepend(top);

    // ---- the screen's card: the first problem, or what to do when nothing needs you ----
    if (card) {
      card.classList.add('lx-card');
      card.querySelectorAll('.lx-in').forEach((e) => e.remove());
      const ct = card.querySelector('.ct');
      if (first && ct) {
        ct.prepend(el('span', 'lx-in lx-mk fail', MARK.failed));
        if (VARIANT === 'one' && first.picture) card.prepend(el('span', 'lx-in lx-pic', `<img src="${esc(first.picture)}" alt="">`));
      }
      if (kind === 'different' && ct) ct.prepend(el('span', 'lx-in lx-mk chg', MARK.changed));
      if ((kind === 'passed' || kind === 'none') && ct) {
        ct.classList.add('lx-quiet');
        const nb = el('p', 'lx-in lx-nothing', esc(`Nothing needs you.${state.next ? ` The next check is ${state.next}.` : ''}`));
        ct.after(nb);
      }
    }

    // ---- every other problem: what happened, and the moves the window has for it ----
    if (rest.length) {
      const list = el('div', 'lx lx-rows');
      for (const t of rest) {
        const row = el('div', `lx-row ${t.status === 'failed' ? 'fail' : 'chg'}`);
        // A broken one is sent to the agent with the card's own Tell your agent (it sends every one that broke).
        const accept = t.status === 'changed' && kind === 'broke' ? `<button class="rt-btn lx-ok" type="button" data-accept="${esc(t.name)}">That’s expected</button>` : '';
        row.innerHTML = (VARIANT === 'one' && t.picture ? `<span class="lx-pic"><img src="${esc(t.picture)}" alt=""></span>` : '')
          + `<div class="lx-body"><p class="lx-name"><span class="lx-mk ${t.status === 'failed' ? 'fail' : 'chg'}" aria-hidden="true">${MARK[t.status]}</span>${esc(t.title)}</p>`
          + (t.happened ? `<p class="lx-what">${esc(t.happened)}</p>` : '')
          + `<div class="lx-moves">${accept}<a class="rt-quiet" href="${esc(t.href)}" data-journey="${esc(t.name)}">Watch it</a></div></div>`;
        list.appendChild(row);
      }
      list.addEventListener('click', (e) => {
        const b = e.target.closest && e.target.closest('[data-accept]');
        if (b && window.retakeScreen) window.retakeScreen.expected(b.getAttribute('data-accept'), b);
      });
      (card || top).after(list);
    }
  }

  function leave() {
    document.querySelectorAll('.lx').forEach((e) => e.remove());
    document.querySelectorAll('.lx-in').forEach((e) => e.remove());
    document.querySelectorAll('.lx-card').forEach((e) => e.classList.remove('lx-card'));
    document.querySelectorAll('.lx-quiet').forEach((e) => e.classList.remove('lx-quiet'));
  }

  window.retakeConcept(ID, { paint, leave });
})();
