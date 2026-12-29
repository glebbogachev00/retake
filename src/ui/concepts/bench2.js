/* Redline (maximal). The run as a dyno pull, read the way a driver reads a tachometer: one instrument, central
   and largest. Across it, the trace: x is the run's own test time (each test as wide as it took), y is how many
   have passed; it climbs one square for each test that passed and runs flat where one broke, against the dashed
   line of every test passing, and the gap between the two is filled: what needs a look. The number at the end of
   the trace is the one reading that matters. Under it the run's frame is left exposed: its chapters, and every
   test's steps, the broken step marked. Each test is a point on the trace you can press (it opens that test's
   moment, as its card does); pointing at it lifts its card over the sheet and plays its video from that moment.
   A spec plate beside the headline prints the run's specs. While a run goes the pen sits on the test being checked
   and moves with that test's own time; what the run has not reached yet is last run's, faint, ahead of the pen.
   Below: every test as a proper card, chapter by chapter. Everything from the real state; nothing is guessed. */
(() => {
  const ID = 'bench2';
  const NS = 'http://www.w3.org/2000/svg';
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ms = (iso) => (iso ? Date.parse(iso) : NaN);
  const pad = (n) => String(n).padStart(2, '0');
  const hm = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const dur = (s) => { s = Math.max(0, Math.round(s)); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${pad(s % 60)}s`; };
  const clock = (msv) => { const s = Math.max(0, Math.floor(msv / 1000)); const h = Math.floor(s / 3600); return h ? `${h}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };
  const passes = (s) => s === 'unchanged' || s === 'changed';
  const ran = (t) => t.status && t.status !== 'skipped';
  const cls = (s) => (s === 'failed' ? 'fail' : s === 'changed' ? 'chg' : s === 'unchanged' ? 'ok' : 'none');
  const word = (t) => (t.status === 'failed' ? (t.failAt ? `Broke at step ${t.failAt}` : 'Broke') : t.status === 'changed' ? 'Looks different' : t.status === 'unchanged' ? 'Passed' : t.status === 'skipped' ? 'Skipped' : 'Not run');

  let S = null, home = null, wrap = null, plate = null, sheet = null, grid = null, pop = null, ro = null, tick = 0;
  let keyPlate = '', keySheet = '', keyGrid = '', geo = null;

  // ---------- the run, as the trace reads it ----------
  /** The tests on the trace, in the order the run checked them, and where a run going now has got. */
  function model(s) {
    const C = s.checking;
    if (s.working && C && C.order && C.order.length) {
      const byTitle = new Map(s.tests.map((t) => [t.title, t]));
      const seq = C.order.map((title) => byTitle.get(title)).filter(Boolean);
      const cur = seq.findIndex((t) => t.title === C.title);
      const done = seq.slice(0, Math.max(0, cur));
      const runStart = ms(C.startedAt || (s.run && s.run.startedAt));
      // The test being checked began when the last one this run finished ended (or when the run began).
      const ends = done.map((t) => ms(t.at) + (t.seconds || 0) * 1000).filter((x) => !Number.isNaN(x));
      const curStart = ends.length ? Math.max(...ends, Number.isNaN(runStart) ? 0 : runStart) : runStart;
      return { live: true, seq, cur, runStart, curStart };
    }
    const seq = s.tests.filter((t) => ran(t) && !Number.isNaN(ms(t.at))).sort((a, b) => ms(a.at) - ms(b.at));
    return { live: false, seq, cur: -1 };
  }

  /** Each test's segment on the trace: where it starts and ends in test time, and the count at its end. */
  function segments(M, now) {
    const known = M.seq.map((t) => t.seconds).filter((x) => x > 0);
    const avg = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 10;
    let x = 0, c = 0, ideal = 0;
    return M.seq.map((t, k) => {
      const phase = !M.live ? 'done' : k < M.cur ? 'done' : k === M.cur ? 'now' : 'ahead';
      let w = t.seconds > 0 ? t.seconds : avg;
      let elapsed = 0;
      if (phase === 'now') { elapsed = Number.isNaN(M.curStart) ? 0 : Math.max(0, (now - M.curStart) / 1000); w = Math.max(w, elapsed); }
      const x0 = x, c0 = c, i0 = ideal;
      x += w; ideal += 1;
      // the one being checked has no result yet: ahead of the pen the count goes on as it went last time
      c += passes(t.status) ? 1 : 0;
      return { t, k, phase, x0, x1: x, c0, c1: c, i0, i1: ideal, elapsed };
    });
  }

  // ---------- the instrument ----------
  const el = (tag, attrs, kids) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, String(v));
    for (const c of kids || []) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    return e;
  };

  function drawSheet() {
    if (!sheet || !S) return;
    const W = Math.max(280, Math.round(sheet.clientWidth));
    const phone = W < 560;
    const H = phone ? 236 : 330;
    const padL = phone ? 18 : 30, padR = phone ? 76 : 150, padT = phone ? 30 : 40, padB = phone ? 62 : 74;
    const M = model(S), now = Date.now(), segs = segments(M, now);
    const N = Math.max(1, segs.length), X1 = segs.length ? segs[segs.length - 1].x1 : 1;
    const pw = W - padL - padR, ph = H - padT - padB;
    const X = (v) => padL + pw * v / X1, Y = (c) => padT + ph - ph * c / N;
    geo = { M, segs, X, Y, W, H, padT, ph };
    const svg = el('svg', { class: 'b2-svg', width: W, height: H, viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' });
    // the face: a firm line at each count, and one at each test's edge (the frame, exposed)
    const g = el('g', { class: 'b2-grid' });
    for (let c = 0; c <= N; c++) g.appendChild(el('line', { x1: padL, x2: padL + pw, y1: Y(c), y2: Y(c) }));
    for (const sg of segs) g.appendChild(el('line', { x1: X(sg.x0), x2: X(sg.x0), y1: padT, y2: padT + ph }));
    g.appendChild(el('line', { x1: X(X1), x2: X(X1), y1: padT, y2: padT + ph }));
    svg.appendChild(g);
    if (!segs.length) { sheet.querySelector('.b2-svg')?.remove(); sheet.prepend(svg); points([]); return; }
    // every test passing, and the gap to it: what needs a look
    const reach = segs.filter((sg) => sg.phase === 'done');
    const ideal = el('polyline', { class: 'b2-ideal', points: [[X(0), Y(0)], ...segs.map((sg) => [X(sg.x1), Y(sg.i1)])].map((p) => p.join(',')).join(' ') });
    if (reach.length) {
      const top = [[X(0), Y(0)], ...reach.map((sg) => [X(sg.x1), Y(sg.i1)])];
      const bot = [...reach].reverse().map((sg) => [X(sg.x1), Y(sg.c1)]).concat([[X(0), Y(0)]]);
      svg.appendChild(el('polygon', { class: 'b2-loss', points: top.concat(bot).map((p) => p.join(',')).join(' ') }));
    }
    svg.appendChild(ideal);
    // the trace: this run's (or the last run's), a segment a test
    const tr = el('g', { class: 'b2-trace' });
    const ghost = el('g', { class: 'b2-ghost' });
    let penX = null, penY = null;
    for (const sg of segs) {
      if (sg.phase === 'now') {
        penX = X(sg.x0 + sg.elapsed); penY = Y(sg.c0);
        tr.appendChild(el('line', { x1: X(sg.x0), y1: Y(sg.c0), x2: penX, y2: penY, class: 'b2-seg live' }));
        // ahead of the pen, as this test went last time
        ghost.appendChild(el('line', { x1: X(sg.x0), y1: Y(sg.c0), x2: X(sg.x1), y2: Y(sg.c1), class: 'b2-seg' }));
        continue;
      }
      const line = el('line', { x1: X(sg.x0), y1: Y(sg.c0), x2: X(sg.x1), y2: Y(sg.c1), class: `b2-seg ${cls(sg.t.status)}` });
      (sg.phase === 'ahead' ? ghost : tr).appendChild(line);
    }
    svg.appendChild(ghost);
    svg.appendChild(tr);
    // the axes: few words, all of them counts and times from the run
    const ax = (x, y, s, a) => svg.appendChild(el('text', { x, y, class: `b2-ax${a ? ' ' + a : ''}` }, [s]));
    ax(padL, padT - 14, `${N} test${N === 1 ? '' : 's'}`);
    ax(padL + pw, padT - 14, 'all passing', 'end');
    ax(padL, padT + ph + 18, '0');
    if (!M.live) ax(padL + pw, padT + ph + 18, dur(X1), 'end');
    // the frame under the axis: every test's steps, the broken one marked; and the chapters as brackets
    const fr = el('g', { class: 'b2-truss' });
    const combY = padT + ph + 30;
    for (const sg of segs) {
      const n = sg.t.steps || 0, a = X(sg.x0) + 3, b = X(sg.x1) - 3;
      if (n && b - a > 4) for (let i = 1; i <= n; i++) {
        const x = a + (b - a) * (i - 0.5) / n;
        fr.appendChild(el('line', { x1: x, x2: x, y1: combY - 4, y2: combY + 4, class: `b2-step${sg.t.status === 'failed' && sg.t.failAt === i && sg.phase !== 'ahead' ? ' fail' : ''}${sg.phase === 'ahead' ? ' ahead' : ''}` }));
      }
    }
    if (!phone) {
      const groups = [];
      for (const sg of segs) { const ch = (sg.t.chapter || '').split(' · ')[0]; const g0 = groups[groups.length - 1]; if (g0 && g0.ch === ch) g0.x1 = sg.x1; else groups.push({ ch, x0: sg.x0, x1: sg.x1 }); }
      const by = combY + 18;
      for (const gr of groups) {
        if (!gr.ch) continue;
        const a = X(gr.x0) + 2, b = X(gr.x1) - 2;
        fr.appendChild(el('path', { d: `M${a} ${by - 5}V${by}H${b}V${by - 5}`, class: 'b2-brk' }));
        if (b - a > gr.ch.length * 7 + 10) fr.appendChild(el('text', { x: (a + b) / 2, y: by + 14, class: 'b2-ax mid' }, [gr.ch]));
      }
    }
    svg.appendChild(fr);
    // the pen, while a run goes: on the test being checked, at its own time
    if (penX != null) {
      const sg = segs[M.cur];
      svg.appendChild(el('line', { x1: penX, x2: penX, y1: padT - 4, y2: padT + ph + 4, class: 'b2-needle' }));
      svg.appendChild(el('circle', { cx: penX, cy: penY, r: phone ? 4 : 5, class: 'b2-head' }));
      if (!phone) svg.appendChild(el('text', { x: Math.min(penX + 8, padL + pw - 4), y: padT + 12, class: `b2-ax now${penX + 8 > padL + pw - 120 ? ' end' : ''}` }, [`${sg.t.title} · ${dur(Math.floor(sg.elapsed))}`]));
    }
    // the one reading that matters, at the end of the trace
    const endSeg = M.live ? (M.cur > 0 ? segs[M.cur - 1] : null) : segs[segs.length - 1];
    const endC = endSeg ? endSeg.c1 : 0;
    const big = el('text', { x: W - padR + (phone ? 10 : 22), y: Y(endC) + (phone ? 10 : 16), class: `b2-read${phone ? ' sm' : ''}` }, [String(endC)]);
    big.appendChild(el('tspan', { class: 'b2-of' }, [`/${N}`]));
    svg.appendChild(big);
    svg.appendChild(el('text', { x: W - padR + (phone ? 10 : 24), y: Y(endC) + (phone ? 26 : 38), class: 'b2-ax' }, [M.live ? 'so far' : 'passed']));
    sheet.querySelector('.b2-svg')?.remove();
    sheet.prepend(svg);
    points(segs);
  }

  /** The points: one pressable link a test, on the trace where it ended. */
  function points(segs) {
    let box = sheet.querySelector('.b2-pts');
    if (!box) { box = document.createElement('div'); box.className = 'b2-pts'; sheet.appendChild(box); }
    const want = segs.map((sg) => sg.t.name).join('|');
    if (box.dataset.names !== want) {
      box.dataset.names = want;
      box.innerHTML = segs.map((sg) => `<a class="b2-pt" data-journey="${esc(sg.t.name)}" href="${esc(sg.t.href || '#')}" aria-label="${esc(`${sg.t.title}: ${sg.phase === 'now' ? 'being checked now' : word(sg.t)}`)}"><i></i></a>`).join('');
    }
    const as = box.children;
    segs.forEach((sg, k) => {
      const a = as[k]; if (!a) return;
      const x = sg.phase === 'now' ? geo.X(sg.x0 + sg.elapsed) : geo.X(sg.x1);
      // the one being checked rides the pen; ahead of it a point sits where last run's line ends
      const y = sg.phase === 'now' ? geo.Y(sg.c0) : geo.Y(sg.c1);
      a.style.left = `${x}px`; a.style.top = `${y}px`;
      a.dataset.status = sg.t.status || 'none';
      a.dataset.phase = sg.phase;
    });
  }

  // ---------- the spec plate ----------
  function drawPlate() {
    if (!plate || !S) return;
    const s = S, M = model(s);
    const cell = (k, v, sub, c) => `<div class="${c || ''}"><dt>${esc(k)}</dt><dd>${esc(v)}${sub ? `<small>${esc(sub)}</small>` : ''}</dd></div>`;
    let h = '';
    if (M.live) {
      const C = s.checking, done = M.seq.slice(0, M.cur), brokeSoFar = done.filter((t) => t.status === 'failed').length;
      const el0 = Number.isNaN(M.runStart) ? null : Date.now() - M.runStart;
      h += cell('Running', el0 == null ? '–' : clock(el0), '', 'rec');
      h += cell('Checked', String(C.n - 1), `/${C.total}`);
      h += cell('Broke', String(brokeSoFar), ' so far', brokeSoFar ? 'fail' : '');
      h += cell('To go', String(C.total - C.n + 1));
    } else {
      const R = s.tests.filter(ran), secs = R.reduce((a, t) => a + (t.seconds || 0), 0), steps = R.reduce((a, t) => a + (t.steps || 0), 0);
      const notRun = s.tests.length - R.length;
      h += cell('Passed', String(s.passed), `/${s.ran}`);
      h += cell('Different', String(s.different), '', s.different ? 'chg' : '');
      h += cell('Broke', String(s.broke), '', s.broke ? 'fail' : '');
      if (notRun) h += cell('Not run', String(notRun));
      h += cell('Test time', secs ? dur(secs) : '–');
      h += cell('Steps', String(steps));
    }
    const key = h;
    if (key === keyPlate) return;
    keyPlate = key;
    plate.innerHTML = `<dl>${h}</dl>`;
  }

  // ---------- the cards ----------
  function card(t, phase, tag) {
    const pic = t.picture ? `<img src="${esc(t.picture)}" alt="" decoding="async">` : '<span class="b2-nopic">Not run</span>';
    const specs = [t.seconds ? dur(t.seconds) : '', t.steps ? `${t.steps} step${t.steps === 1 ? '' : 's'}` : '', t.at ? hm(t.at) : ''].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('');
    const st = phase === 'now' ? 'Checking now' : word(t);
    const inner = `<span class="b2-frame">${pic}</span><span class="b2-nm">${esc(t.title)}</span>${t.about ? `<span class="b2-ab">${esc(t.about)}</span>` : ''}<span class="b2-sp"><b class="${phase === 'now' ? 'now' : cls(t.status)}">${esc(st)}</b>${specs}</span>`;
    if (tag === 'div') return `<div class="b2-card b2-popcard" data-status="${esc(t.status || 'none')}">${inner}</div>`;
    return `<a class="b2-card" data-journey="${esc(t.name)}" data-status="${esc(t.status || 'none')}" data-phase="${phase}" href="${esc(t.href || '#')}">${inner}</a>`;
  }

  function drawGrid() {
    if (!grid || !S) return;
    const M = model(S);
    const phaseOf = new Map();
    if (M.live) M.seq.forEach((t, k) => phaseOf.set(t.name, k < M.cur ? 'done' : k === M.cur ? 'now' : 'ahead'));
    const ranT = S.tests.filter(ran), notRun = S.tests.filter((t) => !ran(t));
    let h = '', ch = null, open = false;
    for (const t of ranT) {
      const c = (t.chapter || '').split(' · ')[0];
      if (c !== ch || !open) { if (open) h += '</div></section>'; ch = c; h += `<section class="b2-ch">${c ? `<h3>${esc(c)}</h3>` : ''}<div class="b2-cards">`; open = true; }
      h += card(t, phaseOf.get(t.name) || 'done');
    }
    if (open) h += '</div></section>';
    if (notRun.length) h += `<section class="b2-ch"><h3>Not run</h3><div class="b2-cards">${notRun.map((t) => card(t, phaseOf.get(t.name) || 'done')).join('')}</div></section>`;
    if (h === keyGrid) return;
    keyGrid = h;
    if (player.inside(grid)) player.stop();
    grid.innerHTML = h;
  }

  // ---------- one video at a time ----------
  const player = (() => {
    let v = null, host = null;
    const stop = () => {
      if (v) { v.pause(); v.removeAttribute('src'); v.load?.(); v.remove(); }
      if (host) host.closest('.b2-card')?.classList.remove('playing');
      v = null; host = null;
    };
    const play = (frame, t) => {
      if (!frame || host === frame) return;
      stop();
      if (reduced() || !t || !t.video) return;
      host = frame;
      frame.closest('.b2-card')?.classList.add('playing');
      const x = document.createElement('video');
      x.muted = true; x.playsInline = true; x.preload = 'auto'; x.setAttribute('aria-hidden', 'true');
      const from = Number(t.moment || 0);
      x.addEventListener('loadedmetadata', () => { try { x.currentTime = Math.min(from, Math.max(0, (x.duration || 0) - 0.5)); } catch (e) {} x.play().catch(() => {}); }, { once: true });
      // a preview from the moment that matters, again while it stays pointed at
      x.addEventListener('timeupdate', () => { if (x.currentTime > from + 8) x.currentTime = from; });
      x.addEventListener('error', () => { if (v === x) { x.remove(); v = null; } }, { once: true });
      x.src = t.video;
      frame.appendChild(x);
      v = x;
    };
    return { play, stop, inside: (n) => !!(host && n.contains(host)), resume() { if (v && v.paused && v.isConnected) v.play().catch(() => {}); }, get host() { return host; } };
  })();

  const testOf = (name) => S && S.tests.find((t) => t.name === name);
  function hot(name, on) {
    if (!wrap) return;
    wrap.querySelectorAll('.hot').forEach((e) => e.classList.remove('hot'));
    if (on && name) wrap.querySelectorAll(`[data-journey="${CSS.escape(name)}"]`).forEach((e) => e.classList.add('hot'));
  }
  function showPop(a) {
    const t = testOf(a.dataset.journey);
    if (!t || !pop) return;
    pop.innerHTML = card(t, a.dataset.phase, 'div');
    pop.hidden = false;
    const W = sheet.clientWidth, pw = Math.min(300, W - 16), x = parseFloat(a.style.left), y = parseFloat(a.style.top);
    pop.style.width = `${pw}px`;
    const left = Math.max(8, Math.min(W - pw - 8, x - pw / 2));
    const h = pop.offsetHeight;
    const above = y - h - 18 >= 6;
    pop.style.left = `${left}px`;
    pop.style.top = `${above ? y - h - 18 : Math.min(sheet.clientHeight - h - 6, y + 18)}px`;
    player.play(pop.querySelector('.b2-frame'), t);
  }
  function hidePop() { if (pop) { if (player.inside(pop)) player.stop(); pop.hidden = true; pop.innerHTML = ''; } }

  function onOver(e) {
    const a = e.target.closest && e.target.closest('[data-journey]');
    if (!a || !wrap.contains(a)) return;
    hot(a.dataset.journey, true);
    if (a.classList.contains('b2-pt')) { if (!reduced()) showPop(a); }
    else { hidePop(); player.play(a.querySelector('.b2-frame'), testOf(a.dataset.journey)); }
  }
  function onOut(e) {
    const a = e.target.closest && e.target.closest('[data-journey]');
    if (!a) return;
    const to = e.relatedTarget;
    if (to && a.contains(to)) return;
    hot(null, false);
    if (a.classList.contains('b2-pt')) hidePop();
    else if (player.inside(a)) player.stop();
  }

  // ---------- building and keeping the view ----------
  function build() {
    wrap = document.createElement('div');
    wrap.className = 'b2-wrap';
    plate = document.createElement('div'); plate.className = 'b2-plate';
    sheet = document.createElement('div'); sheet.className = 'b2-sheet';
    pop = document.createElement('div'); pop.className = 'b2-pop'; pop.hidden = true; pop.setAttribute('aria-hidden', 'true');
    sheet.appendChild(pop);
    grid = document.createElement('div'); grid.className = 'b2-run';
    wrap.appendChild(sheet);
    for (const n of [sheet, grid]) {
      n.addEventListener('pointerover', onOver);
      n.addEventListener('pointerout', onOut);
      n.addEventListener('focusin', onOver);
      n.addEventListener('focusout', onOut);
    }
    ro = new ResizeObserver(() => { keySheet = ''; drawSheet(); });
    ro.observe(sheet);
  }

  function place(screen) {
    home = screen.querySelector('[data-part="screen"]');
    if (!home) return false;
    const head = home.querySelector('[data-part="side"] .head');
    const run = home.querySelector('[data-part="run"]');
    if (!head || !run) return false;
    if (plate.parentNode !== head) head.appendChild(plate);
    if (wrap.parentNode !== head.parentNode || wrap.previousElementSibling !== head) head.after(wrap);
    const gh = run.querySelector(':scope > .gh');
    if (gh && grid.previousElementSibling !== gh) gh.after(grid);
    else if (!gh && grid.parentNode !== run) run.prepend(grid);
    player.resume();
    return true;
  }

  function startTick() {
    stopTick();
    if (!S || !S.working) return;
    // the pen and the run's clock move with real time, only while a run is going
    tick = setInterval(() => { drawSheet(); keyPlate = ''; drawPlate(); }, reduced() ? 1000 : 500);
  }
  function stopTick() { clearInterval(tick); tick = 0; }

  function paint(screen, state) {
    S = state;
    if (!wrap) build();
    if (!place(screen)) return;
    const k = JSON.stringify([state.tests, state.checking, state.working]);
    if (k !== keySheet) { keySheet = k; drawSheet(); hidePop(); }
    drawPlate();
    drawGrid();
    if (state.working && !tick) startTick();
    if (!state.working && tick) { stopTick(); drawSheet(); }
  }

  function leave() {
    stopTick();
    player.stop();
    if (ro) ro.disconnect();
    for (const n of [wrap, plate, grid]) n?.remove();
    wrap = plate = sheet = grid = pop = ro = null; home = null; S = null; geo = null;
    keyPlate = keySheet = keyGrid = '';
  }

  window.retakeConcept(ID, { paint, leave });
})();
