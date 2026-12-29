/* Hardmount (balanced). The camera bolted to the car: the left side is the camera's, as Gleb kept it (a tally and
   REC lit only while a run is really recording, this run's own clock counting from when it began and stopping when
   it ends, and what is being recorded: the test's own picture, its name and its time so far), and under the
   headline a compact measured trace in place of the marks: one point a test, climbing for each that passed, flat
   where one broke, against the dashed line of all passing. The right side is the run as proper cards with their
   real pictures; pointing at one lifts it and plays its video inside its frame; the one being recorded wears the
   light. Everything from the real state; nothing is guessed. */
(() => {
  const ID = 'both2';
  const NS = 'http://www.w3.org/2000/svg';
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ms = (iso) => (iso ? Date.parse(iso) : NaN);
  const pad = (n) => String(n).padStart(2, '0');
  const hm = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const dur = (s) => { s = Math.max(0, Math.round(s)); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${pad(s % 60)}s`; };
  const clock = (v) => { const s = Math.max(0, Math.floor(v / 1000)); const h = Math.floor(s / 3600); return h ? `${h}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };
  const passes = (s) => s === 'unchanged' || s === 'changed';
  const ran = (t) => t.status && t.status !== 'skipped';
  const cls = (s) => (s === 'failed' ? 'fail' : s === 'changed' ? 'chg' : s === 'unchanged' ? 'ok' : 'none');
  const word = (t) => (t.status === 'failed' ? (t.failAt ? `Broke at step ${t.failAt}` : 'Broke') : t.status === 'changed' ? 'Looks different' : t.status === 'unchanged' ? 'Passed' : t.status === 'skipped' ? 'Skipped' : 'Not run');

  let S = null, cam = null, trace = null, grid = null, ro = null, tick = 0, keyTrace = '', keyGrid = '', keyMon = '';

  /** The tests in the order the run checks them, and where a run going now has got (as in Redline). */
  function model(s) {
    const C = s.checking;
    if (s.working && C && C.order && C.order.length) {
      const byTitle = new Map(s.tests.map((t) => [t.title, t]));
      const seq = C.order.map((title) => byTitle.get(title)).filter(Boolean);
      const cur = seq.findIndex((t) => t.title === C.title);
      const done = seq.slice(0, Math.max(0, cur));
      const runStart = ms(C.startedAt || (s.run && s.run.startedAt));
      const ends = done.map((t) => ms(t.at) + (t.seconds || 0) * 1000).filter((x) => !Number.isNaN(x));
      const curStart = ends.length ? Math.max(...ends, Number.isNaN(runStart) ? 0 : runStart) : runStart;
      return { live: true, seq, cur, runStart, curStart };
    }
    const seq = s.tests.filter((t) => ran(t) && !Number.isNaN(ms(t.at))).sort((a, b) => ms(a.at) - ms(b.at));
    return { live: false, seq, cur: -1 };
  }
  const elapsedNow = (M) => (Number.isNaN(M.curStart) ? 0 : Math.max(0, Date.now() - M.curStart));

  // ---------- the camera's side: tally, REC, this run's clock, what is being recorded ----------
  function drawCam() {
    if (!cam || !S) return;
    const M = model(S);
    cam.classList.toggle('on', M.live);
    const tc = cam.querySelector('.h2-tc'), lab = cam.querySelector('.h2-rec'), left = cam.querySelector('.h2-left');
    if (M.live) {
      lab.textContent = 'REC';
      tc.textContent = Number.isNaN(M.runStart) ? '' : clock(Date.now() - M.runStart);
      // how long is left, from this run's own pace once one test of it has finished
      const C = S.checking;
      let say = '';
      if (C.n > 1 && !Number.isNaN(M.runStart) && !Number.isNaN(M.curStart)) {
        const per = (M.curStart - M.runStart) / (C.n - 1);
        if (per > 1000) { const l = per * (C.total - C.n + 1) - elapsedNow(M); say = l < 45000 ? 'under a minute left' : `about ${Math.round(l / 60000)} min left`; }
      }
      left.textContent = say;
    } else {
      // the run on screen, as long as it took from its first test's start to its last test's end
      const R = S.tests.filter((t) => ran(t) && !Number.isNaN(ms(t.at)));
      const a = Math.min(...R.map((t) => ms(t.at))), b = Math.max(...R.map((t) => ms(t.at) + (t.seconds || 0) * 1000));
      lab.textContent = 'RUN';
      tc.textContent = R.length && b - a < 6 * 3600e3 ? clock(b - a) : '';
      left.textContent = '';
    }
    // what is being recorded: the test's own picture, its name, its time so far
    const mon = cam.querySelector('.h2-mon');
    const t = M.live ? M.seq[M.cur] : null;
    const k = t ? `${t.name}|${t.picture}` : '';
    if (k !== keyMon) {
      keyMon = k;
      mon.innerHTML = t ? `<span class="h2-mpic">${t.picture ? `<img src="${esc(t.picture)}" alt="">` : ''}</span><span class="h2-mt"><b>${esc(t.title)}</b><span class="h2-me"></span></span>` : '';
    }
    mon.hidden = !t;
    if (t) mon.querySelector('.h2-me').textContent = clock(elapsedNow(M));
    // the card being recorded wears the light, with its own time so far
    if (grid) grid.querySelectorAll('.h2-live').forEach((e) => { e.textContent = clock(elapsedNow(M)); });
  }

  // ---------- the compact trace ----------
  const el = (tag, attrs, kids) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, String(v));
    for (const c of kids || []) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    return e;
  };
  function drawTrace() {
    if (!trace || !S) return;
    const M = model(S);
    const W = Math.max(240, Math.round(trace.clientWidth)), H = 112, padL = 2, padR = 58, padT = 10, padB = 12;
    const known = M.seq.map((t) => t.seconds).filter((x) => x > 0), avg = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 10;
    const el0 = M.live ? elapsedNow(M) / 1000 : 0;
    let x = 0, c = 0;
    const segs = M.seq.map((t, k) => {
      const phase = !M.live ? 'done' : k < M.cur ? 'done' : k === M.cur ? 'now' : 'ahead';
      let w = t.seconds > 0 ? t.seconds : avg;
      if (phase === 'now') w = Math.max(w, el0);
      const s0 = { t, phase, x0: x, c0: c };
      x += w; c += passes(t.status) ? 1 : 0;
      return { ...s0, x1: x, c1: c };
    });
    const N = Math.max(1, segs.length), X1 = x || 1, pw = W - padL - padR, ph = H - padT - padB;
    const X = (v) => padL + pw * v / X1, Y = (v) => padT + ph - ph * v / N;
    const svg = el('svg', { class: 'h2-svg', width: W, height: H, viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' });
    for (let k = 0; k <= N; k++) svg.appendChild(el('line', { x1: padL, x2: padL + pw, y1: Y(k), y2: Y(k), class: k === 0 ? 'h2-base' : 'h2-rule' }));
    // the gap to all passing, where this run (or the last) fell short
    const reach = segs.map((sg, k) => ({ sg, k })).filter(({ sg }) => sg.phase === 'done');
    if (reach.length) {
      const top = [[X(0), Y(0)], ...reach.map(({ sg, k }) => [X(sg.x1), Y(k + 1)])];
      const bot = [...reach].reverse().map(({ sg }) => [X(sg.x1), Y(sg.c1)]).concat([[X(0), Y(0)]]);
      svg.appendChild(el('polygon', { class: 'h2-loss', points: top.concat(bot).map((p) => p.join(',')).join(' ') }));
    }
    svg.appendChild(el('polyline', { class: 'h2-ideal', points: [[X(0), Y(0)], ...segs.map((sg, k) => [X(sg.x1), Y(k + 1)])].map((p) => p.join(',')).join(' ') }));
    let penX = null, penY = null;
    for (const sg of segs) {
      if (sg.phase === 'now') { penX = X(sg.x0 + el0); penY = Y(sg.c0); svg.appendChild(el('line', { x1: X(sg.x0), y1: Y(sg.c0), x2: penX, y2: penY, class: 'h2-seg live' })); continue; }
      svg.appendChild(el('line', { x1: X(sg.x0), y1: Y(sg.c0), x2: X(sg.x1), y2: Y(sg.c1), class: `h2-seg ${sg.phase === 'ahead' ? 'ahead' : cls(sg.t.status)}` }));
    }
    if (penX != null) svg.appendChild(el('line', { x1: penX, x2: penX, y1: padT - 4, y2: padT + ph + 4, class: 'h2-needle' }));
    const endSeg = M.live ? (M.cur > 0 ? segs[M.cur - 1] : null) : segs[segs.length - 1];
    const endC = endSeg ? endSeg.c1 : 0;
    const big = el('text', { x: W - padR + 12, y: Y(endC) + 8, class: 'h2-read' }, [String(endC)]);
    big.appendChild(el('tspan', { class: 'h2-of' }, [`/${N}`]));
    svg.appendChild(big);
    trace.querySelector('.h2-svg')?.remove();
    trace.prepend(svg);
    // the points: each test, pressable where it ended
    let box = trace.querySelector('.h2-pts');
    if (!box) { box = document.createElement('div'); box.className = 'h2-pts'; trace.appendChild(box); }
    const want = segs.map((sg) => sg.t.name).join('|');
    if (box.dataset.names !== want) {
      box.dataset.names = want;
      box.innerHTML = segs.map((sg) => `<a class="h2-pt" data-journey="${esc(sg.t.name)}" href="${esc(sg.t.href || '#')}" title="${esc(sg.t.title)}" aria-label="${esc(`${sg.t.title}: ${sg.phase === 'now' ? 'being recorded now' : word(sg.t)}`)}"><i></i></a>`).join('');
    }
    segs.forEach((sg, k) => {
      const a = box.children[k]; if (!a) return;
      a.style.left = `${sg.phase === 'now' ? penX : X(sg.x1)}px`;
      a.style.top = `${sg.phase === 'now' ? penY : Y(sg.c1)}px`;
      a.dataset.status = sg.t.status || 'none';
      a.dataset.phase = sg.phase;
    });
  }

  // ---------- the run, as proper cards ----------
  function card(t, phase) {
    const pic = t.picture ? `<img src="${esc(t.picture)}" alt="" decoding="async">` : '<span class="h2-nopic">Not run</span>';
    const specs = [t.seconds ? dur(t.seconds) : '', t.steps ? `${t.steps} step${t.steps === 1 ? '' : 's'}` : '', t.at ? hm(t.at) : ''].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('');
    const rec = phase === 'now' ? '<span class="h2-tally"><i></i>REC <span class="h2-live"></span></span>' : '';
    const st = phase === 'now' ? 'Recording now' : word(t);
    return `<a class="h2-card" data-journey="${esc(t.name)}" data-status="${esc(t.status || 'none')}" data-phase="${phase}" href="${esc(t.href || '#')}">`
      + `<span class="h2-frame">${pic}${rec}</span><span class="h2-nm">${esc(t.title)}</span>${t.about ? `<span class="h2-ab">${esc(t.about)}</span>` : ''}`
      + `<span class="h2-sp"><b class="${phase === 'now' ? 'now' : cls(t.status)}">${esc(st)}</b>${specs}</span></a>`;
  }
  function drawGrid() {
    if (!grid || !S) return;
    const M = model(S), phaseOf = new Map();
    if (M.live) M.seq.forEach((t, k) => phaseOf.set(t.name, k < M.cur ? 'done' : k === M.cur ? 'now' : 'ahead'));
    const ranT = S.tests.filter(ran), notRun = S.tests.filter((t) => !ran(t));
    let h = '', ch = null, open = false;
    for (const t of ranT) {
      const c = (t.chapter || '').split(' · ')[0];
      if (c !== ch || !open) { if (open) h += '</div>'; ch = c; h += `${c ? `<div class="day">${esc(c)}</div>` : ''}<div class="h2-cards">`; open = true; }
      h += card(t, phaseOf.get(t.name) || 'done');
    }
    if (open) h += '</div>';
    if (notRun.length) h += `<div class="day">Not run</div><div class="h2-cards">${notRun.map((t) => card(t, phaseOf.get(t.name) || 'done')).join('')}</div>`;
    if (h === keyGrid) return;
    keyGrid = h;
    if (player.inside(grid)) player.stop();
    grid.innerHTML = h;
  }

  // ---------- one video at a time ----------
  const player = (() => {
    let v = null, host = null;
    const stop = () => {
      if (v) { v.pause(); v.removeAttribute('src'); v.remove(); }
      if (host) host.closest('.h2-card')?.classList.remove('playing');
      v = null; host = null;
    };
    const play = (frame, t) => {
      if (!frame || host === frame) return;
      stop();
      if (reduced() || !t || !t.video) return;
      host = frame;
      frame.closest('.h2-card')?.classList.add('playing');
      const x = document.createElement('video');
      x.muted = true; x.playsInline = true; x.preload = 'auto'; x.setAttribute('aria-hidden', 'true');
      const from = Number(t.moment || 0);
      x.addEventListener('loadedmetadata', () => { try { x.currentTime = Math.min(from, Math.max(0, (x.duration || 0) - 0.5)); } catch (e) {} x.play().catch(() => {}); }, { once: true });
      x.addEventListener('timeupdate', () => { if (x.currentTime > from + 8) x.currentTime = from; });
      x.addEventListener('error', () => { if (v === x) { x.remove(); v = null; } }, { once: true });
      x.src = t.video;
      frame.prepend(x);
      v = x;
    };
    return { play, stop, inside: (n) => !!(host && n.contains(host)), resume() { if (v && v.paused && v.isConnected) v.play().catch(() => {}); } };
  })();

  const testOf = (name) => S && S.tests.find((t) => t.name === name);
  const inView = (e) => { const r = e.getBoundingClientRect(); return r.bottom > 60 && r.top < innerHeight - 90; };
  function hot(name) {
    document.querySelectorAll('.h2-hot').forEach((e) => e.classList.remove('h2-hot'));
    if (name) for (const e of [trace, grid]) e && e.querySelectorAll(`[data-journey="${CSS.escape(name)}"]`).forEach((x) => x.classList.add('h2-hot'));
  }
  function onOver(e) {
    const a = e.target.closest && e.target.closest('[data-journey]');
    if (!a) return;
    hot(a.dataset.journey);
    // a point plays its card when the card is in sight; a card plays itself
    const c = a.classList.contains('h2-card') ? a : grid && grid.querySelector(`.h2-card[data-journey="${CSS.escape(a.dataset.journey)}"]`);
    if (c && (c === a || inView(c))) player.play(c.querySelector('.h2-frame'), testOf(a.dataset.journey));
  }
  function onOut(e) {
    const a = e.target.closest && e.target.closest('[data-journey]');
    if (!a || (e.relatedTarget && a.contains(e.relatedTarget))) return;
    hot(null);
    player.stop();
  }

  function build() {
    cam = document.createElement('div');
    cam.className = 'h2-cam';
    cam.innerHTML = '<div class="h2-line"><i class="h2-dot"></i><b class="h2-rec"></b><span class="h2-tc"></span><span class="h2-left"></span></div><div class="h2-mon" hidden></div>';
    trace = document.createElement('div'); trace.className = 'h2-trace';
    grid = document.createElement('div'); grid.className = 'h2-run';
    for (const n of [trace, grid]) {
      n.addEventListener('pointerover', onOver); n.addEventListener('pointerout', onOut);
      n.addEventListener('focusin', onOver); n.addEventListener('focusout', onOut);
    }
    ro = new ResizeObserver(() => drawTrace());
    ro.observe(trace);
  }
  function place(screen) {
    const home = screen.querySelector('[data-part="screen"]');
    const side = home && home.querySelector('[data-part="side"]'), run = home && home.querySelector('[data-part="run"]');
    const marks = side && side.querySelector('[data-part="marks"]');
    if (!side || !run) return false;
    if (side.firstElementChild !== cam) side.prepend(cam);
    if (marks) { if (trace.nextElementSibling !== marks) marks.before(trace); }
    else if (trace.parentNode !== side) side.querySelector('.head')?.after(trace);
    const gh = run.querySelector(':scope > .gh');
    if (gh) { if (grid.previousElementSibling !== gh) gh.after(grid); } else if (grid.parentNode !== run) run.prepend(grid);
    player.resume();
    return true;
  }
  function startTick() { stopTick(); tick = setInterval(() => { drawCam(); drawTrace(); }, reduced() ? 1000 : 500); }
  function stopTick() { clearInterval(tick); tick = 0; }

  function paint(screen, state) {
    S = state;
    if (!cam) build();
    if (!place(screen)) return;
    drawGrid();
    drawCam();
    const k = JSON.stringify([state.tests, state.checking, state.working]);
    if (k !== keyTrace) { keyTrace = k; drawTrace(); }
    // the clock runs only while a run is recording, and stops when it stops
    if (state.working && !tick) startTick();
    if (!state.working && tick) { stopTick(); drawCam(); drawTrace(); }
  }
  function leave() {
    stopTick();
    player.stop();
    if (ro) ro.disconnect();
    for (const n of [cam, trace, grid]) n?.remove();
    document.querySelectorAll('.h2-hot').forEach((e) => e.classList.remove('h2-hot'));
    cam = trace = grid = ro = null; S = null; keyTrace = keyGrid = keyMon = '';
  }
  window.retakeConcept(ID, { paint, leave });
})();
