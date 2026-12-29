/* Cyclops (minimal): the camera, one eye. Round 1's left side is kept as it was liked: a tally light and REC lit only
   while a run is really recording, a clock that counts this run's own time (and stops at the run's length when it
   ends), and what is being recorded right now. The run itself becomes one big monitor: it plays the test being
   checked (during a run) or the one that needs you (after a run), from its real video at its moment, with its specs
   printed under it. The takes sit under the monitor, small and quiet; hovering one plays it in place, and the
   monitor waits while it does (one video at a time). Everything is read from the state; nothing is invented. */
(() => {
  const ID = 'camera2';
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pad = (n) => String(n).padStart(2, '0');
  const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? `${h}:${pad(m)}` : pad(m)) + ':' + pad(s % 60); };
  const len = (sec) => { const s = Math.round(sec || 0); return `${Math.floor(s / 60)}:${pad(s % 60)}`; };
  const hm = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let S = null, hud = null, mon = null, vid = null, tick = 0, wait = 0, yielded = false, on = null;

  /* ---------- the left side, kept: tally, REC, the run's own clock, what is being recorded ---------- */
  function makeHud() {
    hud = document.createElement('div');
    hud.className = 'c2-hud';
    hud.innerHTML = '<div class="c2-line"><i class="c2-tally" aria-hidden="true"></i><b class="c2-rec">REC</b><span class="c2-lab"></span><span class="c2-clock" role="timer"></span></div><div class="c2-now"><span class="c2-what"></span><span class="c2-n"></span></div>';
  }
  // When this run started and, once it has stopped, how long it took: from the tests' own times and lengths.
  function span(s) {
    const start = Date.parse(s.run && s.run.startedAt || '');
    if (isNaN(start)) return null;
    if (s.working) return { start, end: null };
    let end = start;
    for (const t of s.tests) { const a = Date.parse(t.at || ''); if (!isNaN(a) && a >= start) end = Math.max(end, a + (t.seconds || 0) * 1000); }
    return { start, end };
  }
  function drawClock() {
    if (!hud || !S) return;
    const sp = span(S), el = hud.querySelector('.c2-clock');
    el.textContent = sp ? clock((sp.end ?? Date.now()) - sp.start) : '';
  }
  function drawHud(s) {
    hud.classList.toggle('on', !!s.working);
    hud.querySelector('.c2-lab').textContent = s.working ? '' : 'Run';
    const C = s.checking;
    hud.querySelector('.c2-what').textContent = s.working && s.current ? s.current : '';
    hud.querySelector('.c2-n').textContent = C ? `${C.n} of ${C.total}` : '';
    hud.querySelector('.c2-now').hidden = !(s.working && s.current);
    hud.title = s.working ? 'Recording now: this run\u2019s own time' : 'The last run took this long';
    drawClock();
    // The clock moves only while the run does; once it stops, it holds the run's length.
    if (s.working && !tick) tick = setInterval(drawClock, 1000);
    if (!s.working && tick) { clearInterval(tick); tick = 0; }
  }

  /* ---------- the monitor: the one test that matters now, playing ---------- */
  function subject(s) {
    const T = s.tests;
    if (s.working) return T.find((t) => t.now) || T.find((t) => t.title === s.current) || null;
    return T.find((t) => t.status === 'failed') || T.find((t) => t.status === 'changed')
      || [...T].filter((t) => t.at).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] || T[0] || null;
  }
  const said = (t, s) => s.working && t.now ? 'Checking now'
    : t.status === 'failed' ? (t.failAt ? `Broke at step ${t.failAt}` : 'Broke')
    : t.status === 'changed' ? 'Looks different' : t.status === 'unchanged' ? 'Passed' : t.status === 'skipped' ? 'Skipped' : 'Not run';
  function specs(t, s) {
    const broke = t.status === 'failed' && t.failAt && !(s.working && t.now);
    const out = [broke ? 'Broke' : said(t, s)];
    if (t.steps) out.push(broke ? `step ${t.failAt} of ${t.steps}` : `${t.steps} step${t.steps === 1 ? '' : 's'}`);
    if (t.seconds) out.push(len(t.seconds));
    if (t.at) out.push(s.working && t.now ? `last take ${hm(t.at)}` : hm(t.at));
    return out;
  }
  function makeMon() {
    mon = document.createElement('a');
    mon.className = 'c2-mon';
    mon.innerHTML = '<span class="c2-scr"><img class="c2-pic" alt=""><span class="c2-guides" aria-hidden="true"></span><span class="c2-tc" aria-hidden="true"></span></span>'
      + '<span class="c2-plate"><span class="c2-title"></span><span class="c2-open">Open its moment <span aria-hidden="true">›</span></span><span class="c2-specs"></span></span>';
    vid = document.createElement('video');
    // The listeners keep their own video: after leave() the shared one is gone (null), and a late event must not throw.
    const el = vid;
    vid.muted = true; vid.playsInline = true; vid.preload = 'auto'; vid.setAttribute('aria-hidden', 'true');
    // On a phone the monitor takes the take's own shape (a phone's take is tall); on a laptop it stays 16:10.
    vid.addEventListener('loadedmetadata', () => { if (el.videoWidth) mon.style.setProperty('--c2-ar', `${el.videoWidth} / ${el.videoHeight}`); seekFrom(); play(); });
    vid.addEventListener('timeupdate', () => {
      const from = Number(el.dataset.from || 0);
      if (el.currentTime > from + 12) el.currentTime = from;
      const tc = mon.querySelector('.c2-tc'); if (tc) tc.textContent = clock(el.currentTime * 1000);
    });
    vid.addEventListener('ended', () => { el.currentTime = Number(el.dataset.from || 0); play(); });
    vid.addEventListener('playing', () => mon.classList.add('rolling'));
    vid.addEventListener('pause', () => mon.classList.remove('rolling'));
    vid.addEventListener('error', () => { mon.classList.remove('has-vid'); el.removeAttribute('src'); });
    mon.querySelector('.c2-scr').insertBefore(vid, mon.querySelector('.c2-guides'));
  }
  function seekFrom() { try { const f = Number(vid.dataset.from || 0); vid.currentTime = Math.min(f, Math.max(0, (vid.duration || 0) - 0.5)); } catch (e) {} }
  function play() { if (!reduced() && !yielded && vid && vid.isConnected && vid.getAttribute('src')) vid.play().catch(() => {}); }
  function drawMon(s) {
    const t = subject(s);
    mon.hidden = !t;
    if (!t) { vid.pause(); return; }
    mon.dataset.journey = t.name;
    if (t.href) mon.setAttribute('href', t.href); else mon.removeAttribute('href');
    mon.dataset.status = t.status || 'none';
    mon.classList.toggle('live', !!(s.working && t.now));
    mon.title = `${t.title}: ${said(t, s)}`;
    mon.querySelector('.c2-title').textContent = t.title;
    mon.querySelector('.c2-specs').innerHTML = specs(t, s).map((x) => `<span>${esc(x)}</span>`).join('');
    const pic = mon.querySelector('.c2-pic');
    if (t.picture) { if (pic.getAttribute('src') !== t.picture) pic.src = t.picture; pic.hidden = false; } else { pic.removeAttribute('src'); pic.hidden = true; }
    const key = t.video || '';
    if (key !== on) {
      on = key;
      vid.pause();
      mon.querySelector('.c2-tc').textContent = '';
      mon.classList.remove('rolling');
      mon.style.removeProperty('--c2-ar');
      if (key) { vid.dataset.from = String(Math.max(0, (t.moment ?? 0) - 1.5)); vid.src = key; mon.classList.add('has-vid'); }
      else { vid.removeAttribute('src'); vid.load(); mon.classList.remove('has-vid'); }
    } else if (vid.paused) play();
  }

  /* ---------- one video at a time: a take previewing under the pointer holds the monitor ---------- */
  function onPlay(e) {
    if (!vid || e.target === vid || !(e.target instanceof HTMLVideoElement)) return;
    yielded = true; vid.pause();
    if (!wait) wait = setInterval(() => {
      const other = [...document.querySelectorAll('video')].some((v) => v !== vid && v.isConnected && !v.paused);
      if (!other) { clearInterval(wait); wait = 0; yielded = false; play(); }
    }, 400);
  }

  retakeConcept(ID, {
    paint(screen, s) {
      S = s;
      const side = screen.querySelector('[data-part="side"]'), main = screen.querySelector('[data-part="main"]');
      if (!side || !main) return;
      if (!hud) { makeHud(); document.addEventListener('play', onPlay, true); }
      if (hud.parentNode !== side) side.prepend(hud);
      drawHud(s);
      if (!mon) makeMon();
      const resume = mon.parentNode !== main || main.firstElementChild !== mon;
      // Adding the monitor above what is on screen keeps the place: the scroll stays where it was.
      const y = scrollY;
      if (resume) { main.prepend(mon); if (scrollY !== y) scrollTo(scrollX, y); }
      drawMon(s);
      if (resume) play();
    },
    leave() {
      clearInterval(tick); clearInterval(wait); tick = 0; wait = 0; yielded = false;
      document.removeEventListener('play', onPlay, true);
      if (vid) { vid.pause(); vid.removeAttribute('src'); vid.load(); }
      const y = scrollY;
      hud?.remove(); mon?.remove();
      if (scrollY !== y) scrollTo(scrollX, y);
      hud = null; mon = null; vid = null; on = null; S = null;
    },
  });
})();
