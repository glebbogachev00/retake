/* The camera (minimal): the cinema camera's monitor. One instrument line over the status: a tally light
   that is lit only while a run is really going, and a running timecode, the time of day to the frame, so
   any moment on the screen can be found again by its time. While a run goes, the marks show how far it
   got and which test is being checked, and the line says about how long is left once the pace is known.
   Only shows things; every control, word and link of the screen stays as it is (docs/prototype.md). */
(() => {
  const ID = 'camera';
  const FPS = 25;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pad = (n) => String(n).padStart(2, '0');
  let hud = null, tcEl = null, leftEl = null, raf = 0, tick = 0, lastText = '';
  // The run's pace, from what this page has seen: when each test started being checked.
  let pace = null;   // { n, at, firstN, firstAt }

  function make() {
    hud = document.createElement('div');
    hud.className = 'cam-hud';
    hud.setAttribute('aria-hidden', 'true');
    hud.innerHTML = '<i class="cam-tally" title="Lit while a run is going"></i><b class="cam-rec">REC</b><span class="cam-tc" title="Time of day: every time on this screen can be found by it"></span><span class="cam-left"></span>';
    tcEl = hud.querySelector('.cam-tc');
    leftEl = hud.querySelector('.cam-left');
  }

  function tc() {
    const d = new Date();
    const hms = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    const t = reduced() ? hms : `${hms}:${pad(Math.floor(d.getMilliseconds() / (1000 / FPS)))}`;
    if (t !== lastText && tcEl) { tcEl.textContent = t; lastText = t; }
  }
  function loop() { tc(); raf = requestAnimationFrame(loop); }
  function start() {
    stop();
    tc();
    // Reduced motion: the seconds still tick, once a second; otherwise the frames run.
    if (reduced()) tick = setInterval(tc, 1000);
    else raf = requestAnimationFrame(loop);
  }
  function stop() { cancelAnimationFrame(raf); clearInterval(tick); raf = 0; tick = 0; }

  function left(s) {
    const C = s.checking;
    if (!C) { pace = null; return ''; }
    const now = Date.now();
    // When each test moved on, as this page saw it; the first move only starts the clock.
    if (!pace || C.n < pace.n || C.total !== pace.total) pace = { n: C.n, total: C.total, at: 0, firstN: 0, firstAt: 0 };
    else if (C.n > pace.n) { pace.n = C.n; pace.at = now; if (!pace.firstAt) { pace.firstAt = now; pace.firstN = C.n; } }
    // The pace: from the times of the tests this run already checked, else from what this page watched.
    const R = runMarks(s), ats = [...R.done].map((i) => Date.parse(s.tests[i].at || '')).filter((t) => !isNaN(t)).sort((a, b) => a - b);
    let per = 0, since = pace.at || now;
    if (ats.length >= 2) { per = (ats.at(-1) - ats[0]) / (ats.length - 1); since = Math.max(ats.at(-1), pace.at || 0); }
    else if (pace.firstAt && pace.n > pace.firstN) per = (pace.at - pace.firstAt) / (pace.n - pace.firstN);
    if (!per) return '';
    const ms = Math.max(0, per * (C.total - C.n + 1) - (now - since));
    return ms < 45000 ? 'under a minute left' : `about ${Math.round(ms / 60000)} min left`;
  }

  function clear(screen) {
    (screen || document).querySelectorAll('.cam-now, .cam-done, .cam-live').forEach((e) => e.classList.remove('cam-now', 'cam-done', 'cam-live'));
    (screen || document).querySelectorAll('.cam-head').forEach((e) => e.remove());
  }

  // Which marks belong to this run: the one being checked (by its title), and the n - 1 checked before it,
  // which are the tests with the newest times. Tests run in their own order, not always the screen's.
  function runMarks(s) {
    const C = s.checking, at = s.tests.findIndex((t) => t.title === C.title);
    const done = s.tests.map((t, i) => [i, t.at ? Date.parse(t.at) : 0]).filter(([i]) => i !== at)
      .sort((a, b) => b[1] - a[1]).slice(0, Math.max(0, C.n - 1)).map(([i]) => i);
    return { at, done: new Set(done) };
  }

  retakeConcept(ID, {
    paint(screen, s) {
      const side = screen.querySelector('[data-part="side"]');
      if (!side) return;
      if (!hud) make();
      if (hud.parentNode !== side) side.prepend(hud);
      hud.classList.toggle('on', !!s.working);
      leftEl.textContent = left(s);
      if (!raf && !tick) start();

      clear(screen);
      const C = s.checking;
      if (!C) return;
      // The marks: the ones already checked in this run stand out, the one being checked carries the light.
      const marks = [...screen.querySelectorAll('[data-part="marks"] > i')];
      const R = runMarks(s);
      marks.forEach((m, i) => { if (R.done.has(i)) m.classList.add('cam-done'); else if (i === R.at) m.classList.add('cam-now'); });
      const segs = screen.querySelector('[data-part="marks"]');
      if (segs && R.at >= 0 && marks.length) {
        const head = document.createElement('span');
        head.className = 'cam-head';
        head.style.left = `${((R.at + 0.5) / marks.length) * 100}%`;
        segs.appendChild(head);
      }
      // The test being checked, in the run's list.
      for (const r of screen.querySelectorAll('a.trow[data-journey]')) {
        const t = r.querySelector('.t');
        if (t && t.textContent.trim() === C.title) { r.classList.add('cam-live'); break; }
      }
    },
    leave() {
      stop();
      hud?.remove();
      hud = null; tcEl = null; leftEl = null; lastText = ''; pace = null;
      clear(document);
    },
  });
})();
