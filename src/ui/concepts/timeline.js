/* Hard Cut (balanced): the run as an editor's timeline. A viewer on top, the timeline under it, read at a glance:
   every test a clip in the order the run checks them, as long as its real seconds, its own picture run along it as
   a filmstrip, chapters as bands over the track, a mark where it broke or looks different. Hover a clip and the
   viewer plays its real video from the moment that matters, its burned-in time counting the run's own seconds and a
   thin line running along the clip with it. While a run goes, a red playhead stands in the test being checked,
   moved by the run's own clock (run.startedAt); at rest there is no playhead and nothing moves.
   Everything drawn comes from the state; every control of the screen stays where it is (docs/prototype.md). */
(() => {
  const ID = 'timeline';
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const tc = (sec) => { const s = Math.max(0, Math.floor(sec)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const ran = (t) => t.status && t.status !== 'skipped';
  const word = (t) => t.status === 'failed' ? (t.failAt ? `Broke at step ${t.failAt}` : 'Broke') : t.status === 'changed' ? 'Looks different'
    : t.status === 'unchanged' ? 'Passed' : t.status === 'skipped' ? 'Skipped' : 'Not run';
  const cls = (t) => t.status === 'failed' ? 'fail' : t.status === 'changed' ? 'chg' : ran(t) ? 'ok' : 'none';

  let S = null, viewer = null, wrap = null, track = null, ro = null, raf = 0, tick = 0;
  let sig = '', laid = [], total = 0, pick = null, vid = null, hot = false, opened = false;

  // ---------- the order and the lengths ----------
  /** The clips, in the order the run checks them (while one goes) or ran them; tests not run come last, apart. */
  function clips(s) {
    const T = [...s.tests];
    let order = T.filter(ran);
    if (s.checking && s.checking.order && s.checking.order.length) {
      const byTitle = new Map(T.map((t) => [t.title, t]));
      const seen = new Set();
      order = s.checking.order.map((x) => byTitle.get(x)).filter((t) => t && !seen.has(t.name) && seen.add(t.name));
      for (const t of T) if (ran(t) && !seen.has(t.name)) { order.push(t); seen.add(t.name); }
    }
    const inRun = new Set(order.map((t) => t.name));
    return { order, rest: T.filter((t) => !inRun.has(t.name)) };
  }

  /** Where each clip sits: its seconds set its length; a clip too short to touch keeps a minimum, the rest share
      what is left. On a narrow screen the track keeps a readable pace and scrolls in its own frame. */
  function layout(width, s) {
    const { order, rest } = clips(s);
    const GAP = 3, MIN = width < 600 ? 34 : 40, APART = 18;
    const secs = order.map((t) => Math.max(0, t.seconds || 0));
    total = secs.reduce((a, b) => a + b, 0);
    const room = Math.max(120, width - GAP * Math.max(0, order.length - 1) - (rest.length ? APART + rest.length * (MIN + GAP) : 0));
    let k = total ? room / total : 0;
    for (let it = 0; it < 6 && total; it++) {
      const small = secs.filter((x) => x * k < MIN);
      const big = total - small.reduce((a, b) => a + b, 0);
      if (!big) break;
      k = (room - small.length * MIN) / big;
    }
    k = Math.max(k, width < 600 ? 7 : 0);
    let x = 0, t = 0;
    const out = [];
    order.forEach((c, i) => {
      const w = Math.max(MIN, secs[i] * k);
      out.push({ c, x0: x, x1: x + w, t0: t, t1: t + secs[i], i });
      x += w + GAP; t += secs[i];
    });
    if (rest.length) x += APART - GAP;
    rest.forEach((c) => { out.push({ c, x0: x, x1: x + MIN, t0: null, t1: null, apart: true }); x += MIN + GAP; });
    return { clips: out, width: Math.max(width, x - GAP) };
  }
  /** A second of the run, as a place on the track (piecewise: clips keep their minimum). */
  function xAt(sec) {
    const L = laid.filter((l) => !l.apart);
    if (!L.length) return 0;
    for (const l of L) if (sec <= l.t1) return l.t1 > l.t0 ? l.x0 + (sec - l.t0) / (l.t1 - l.t0) * (l.x1 - l.x0) : l.x0;
    return L.at(-1).x1;
  }

  // ---------- building it ----------
  function make() {
    viewer = document.createElement('a');
    viewer.className = 'tl-viewer';
    viewer.innerHTML = '<span class="tl-frame"><img alt="" decoding="async"><b class="tl-burn"></b></span>'
      + '<span class="tl-cap"><span class="tl-name"></span><span class="tl-spec"></span></span><span class="tl-about"></span>';
    wrap = document.createElement('section');
    wrap.className = 'tl-wrap';
    wrap.setAttribute('aria-label', 'The run, as a timeline');
    wrap.innerHTML = '<div class="tl-head"><span class="tl-when"></span><span class="tl-clock"></span><span class="tl-count"></span></div>'
      + '<div class="tl-scroll"><div class="tl-track"><div class="tl-ruler"></div><div class="tl-bands"></div><div class="tl-clips"></div>'
      + '<i class="tl-skim" hidden></i><span class="tl-head-line" hidden><b></b></span></div></div>';
    track = wrap.querySelector('.tl-track');
    // A phone's picture stands upright: shown whole in the frame, not cut to its top.
    const img = viewer.querySelector('img');
    img.addEventListener('load', () => viewer.querySelector('.tl-frame').classList.toggle('tall', img.naturalHeight > img.naturalWidth * 1.1));
    // Hover or focus a clip: the viewer shows it and plays its video. Leaving both, the video stops; the pick stays.
    const clipOf = (e) => e.target && e.target.closest ? e.target.closest('.tl-clip') : null;
    wrap.addEventListener('pointerover', (e) => { const c = clipOf(e); if (c) show(c.dataset.journey, true); });
    wrap.addEventListener('focusin', (e) => { const c = clipOf(e); if (c) show(c.dataset.journey, true); });
    viewer.addEventListener('pointerenter', () => { if (pick) show(pick, true); });
    const out = (e) => { const to = e.relatedTarget; if (!to || !(wrap.contains(to) || viewer.contains(to))) { hot = false; stopVideo(); } };
    wrap.addEventListener('pointerout', out);
    viewer.addEventListener('pointerout', out);
    wrap.addEventListener('focusout', out);
    ro = new ResizeObserver(() => { sig = ''; if (S) draw(S); });
    ro.observe(wrap);
  }

  /** What the viewer shows unless the person picked: the test being checked; else what broke, what looks
      different, the first that ran. */
  function lead(s) {
    const T = s.tests;
    return (s.working && T.find((t) => t.now)) || T.find((t) => t.status === 'failed') || T.find((t) => t.status === 'changed') || T.find(ran) || T[0] || null;
  }
  const byName = (n) => S && S.tests.find((t) => t.name === n);

  function draw(s) {
    const width = wrap.querySelector('.tl-scroll').clientWidth || 600;
    const key = JSON.stringify([width, s.working, s.current, s.checking && s.checking.order, s.run && s.run.startedAt,
      s.tests.map((t) => [t.name, t.status, t.seconds, t.picture, t.moment, t.at, t.now, t.href, t.chapter, t.failAt])]);
    if (key === sig) return;
    sig = key;
    const L = layout(width, s);
    laid = L.clips;
    track.style.width = `${L.width}px`;
    const start = s.run && s.run.startedAt ? Date.parse(s.run.startedAt) : NaN;
    // Clips: the picture as a filmstrip, the mark where it matters.
    const H = width < 600 ? 52 : 64, tile = Math.round(H * 1.6);
    wrap.querySelector('.tl-clips').innerHTML = laid.map((l) => {
      const t = l.c, w = l.x1 - l.x0, n = Math.min(24, Math.ceil(w / tile));
      const fresh = s.working && t.at && !isNaN(start) && Date.parse(t.at) >= start - 1000;
      const ahead = s.working && !t.now && !fresh && !l.apart;
      const strip = t.picture ? Array.from({ length: n }, () => `<i style="background-image:url(${JSON.stringify(t.picture).replace(/"/g, '&quot;')})"></i>`).join('') : '';
      const mk = (t.status === 'failed' || t.status === 'changed') && t.moment != null && t.seconds
        ? `<b class="tl-mark ${cls(t)}" style="left:${Math.min(w - 2, Math.max(2, (t.moment + 1) / t.seconds * w)).toFixed(1)}px"></b>` : '';
      return `<a class="tl-clip ${cls(t)}${t.now ? ' tl-now' : ''}${ahead ? ' ahead' : ''}${l.apart ? ' apart' : ''}${pick === t.name ? ' picked' : ''}" data-journey="${esc(t.name)}" data-status="${esc(t.status || 'none')}"`
        + `${t.href ? ` href="${esc(t.href)}"` : ''} aria-label="${esc(`${t.title}: ${word(t)}`)}" style="left:${l.x0.toFixed(1)}px;width:${w.toFixed(1)}px">`
        + `<span class="tl-strip">${strip}</span>${mk}</a>`;
    }).join('');
    // Chapters: one band over their clips; the tests not run, apart, under their own.
    const bands = [];
    for (const l of laid) {
      const name = l.apart ? 'Not run' : (l.c.chapter || '').split(' · ')[0];
      const b = bands.at(-1);
      if (b && b.name === name && b.apart === !!l.apart) b.x1 = l.x1; else bands.push({ name, x0: l.x0, x1: l.x1, apart: !!l.apart });
    }
    wrap.querySelector('.tl-bands').innerHTML = bands.map((b) => `<span class="tl-band${b.apart ? ' apart' : ''}" style="left:${b.x0.toFixed(1)}px;width:${(b.x1 - b.x0).toFixed(1)}px"><span>${esc(b.name)}</span></span>`).join('');
    // The ruler: the run's own seconds, a tick where each clip starts, numbers spaced so they never touch.
    const step = total <= 30 ? 5 : total <= 120 ? 10 : total <= 300 ? 30 : 60;
    let ticks = '', lastX = -99;
    for (let sec = 0; sec <= total; sec += step) {
      const x = xAt(sec);
      const label = x - lastX >= 38;
      if (label) lastX = x;
      ticks += `<i style="left:${x.toFixed(1)}px"${label ? ` data-t="${tc(sec)}"` : ''}></i>`;
    }
    wrap.querySelector('.tl-ruler').innerHTML = ticks;
    // The head: when the run was, how many passed, and its length or the clock of the one going now.
    const when = document.querySelector('[data-part="run"] > .gh > span');
    wrap.querySelector('.tl-when').textContent = when ? when.textContent : '';
    wrap.querySelector('.tl-count').textContent = s.ran ? `${s.passed} of ${s.ran} passed` : '';
    // On a narrow screen, the first time: the timeline's own frame opens at the clip the viewer shows. Once only.
    const sc = wrap.querySelector('.tl-scroll');
    if (!opened && L.width > width + 4) {
      opened = true;
      const t = lead(s), l = t && laid.find((x) => x.c.name === t.name);
      if (l) sc.scrollLeft = Math.max(0, l.x0 - 24);
    }
    view();
    clock();
  }

  // ---------- the viewer ----------
  function show(name, play) {
    if (!name) return;
    const was = pick;
    pick = name;
    if (was !== name) wrap.querySelectorAll('.tl-clip').forEach((c) => c.classList.toggle('picked', c.dataset.journey === name));
    hot = !!play;
    view();
  }
  function view() {
    if (!S || !viewer) return;
    const t = (pick && byName(pick)) || lead(S);
    if (!t) { viewer.hidden = true; return; }
    viewer.hidden = false;
    if (viewer.dataset.journey !== t.name) stopVideo();
    viewer.dataset.journey = t.name;
    viewer.dataset.status = t.status || 'none';
    if (t.href) viewer.setAttribute('href', t.href); else viewer.removeAttribute('href');
    viewer.className = `tl-viewer ${cls(t)}${t.now ? ' tl-now' : ''}${vid ? ' playing' : ''}`;
    const img = viewer.querySelector('img');
    if (t.picture) { if (img.getAttribute('src') !== t.picture) img.src = t.picture; img.hidden = false; } else { img.removeAttribute('src'); img.hidden = true; }
    viewer.querySelector('.tl-name').textContent = t.title;
    const l = laid.find((x) => x.c.name === t.name);
    const spec = [t.now ? 'Checking now' : word(t), ran(t) && t.seconds ? `${t.seconds} s` : '', ran(t) && t.steps ? `${t.steps} step${t.steps === 1 ? '' : 's'}` : ''].filter(Boolean);
    viewer.querySelector('.tl-spec').innerHTML = spec.map((x, i) => `<span${i === 0 ? ` class="tl-w ${cls(t)}${t.now ? ' tl-now' : ''}"` : ''}>${esc(x)}</span>`).join('');
    viewer.querySelector('.tl-about').textContent = t.about || '';
    burn(l && l.t0 != null ? l.t0 + (vid ? vid.currentTime : Math.max(0, (t.moment ?? 0))) : null);
    if (hot && t.video && !reduced() && !vid) startVideo(t);
  }
  function burn(sec) {
    const b = viewer.querySelector('.tl-burn');
    b.textContent = sec == null ? '' : tc(sec);
  }
  function startVideo(t) {
    stopVideo();
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.setAttribute('aria-hidden', 'true');
    const from = Number(t.moment || 0);
    v.addEventListener('loadedmetadata', () => { viewer.querySelector('.tl-frame').classList.toggle('tall', v.videoHeight > v.videoWidth * 1.1); try { v.currentTime = Math.min(from, Math.max(0, (v.duration || 0) - 0.5)); } catch (e) {} v.play().catch(() => {}); }, { once: true });
    v.addEventListener('ended', () => { try { v.currentTime = from; v.play().catch(() => {}); } catch (e) {} });
    v.addEventListener('timeupdate', () => skim(t, v));
    v.addEventListener('error', () => { if (vid === v) stopVideo(); }, { once: true });
    v.src = t.video;
    viewer.querySelector('.tl-frame').appendChild(v);
    viewer.classList.add('playing');
    vid = v;
  }
  function stopVideo() {
    if (vid) { vid.pause(); vid.removeAttribute('src'); vid.load(); vid.remove(); }
    vid = null;
    if (viewer) viewer.classList.remove('playing');
    const k = wrap && wrap.querySelector('.tl-skim');
    if (k) k.hidden = true;
  }
  /** While the viewer plays: its time burned in, and a thin line at that second along the clip. */
  function skim(t, v) {
    const l = laid.find((x) => x.c.name === t.name), k = wrap.querySelector('.tl-skim');
    if (!l || l.t0 == null || !v.duration) { k.hidden = true; return; }
    const f = Math.min(1, v.currentTime / v.duration);
    k.hidden = false;
    k.style.transform = `translateX(${(l.x0 + f * (l.x1 - l.x0)).toFixed(1)}px)`;
    burn(l.t0 + Math.min(t.seconds || v.duration, v.currentTime));
  }

  // ---------- the playhead: only while a run goes ----------
  function clock() {
    const head = wrap.querySelector('.tl-head-line'), c = wrap.querySelector('.tl-clock');
    const start = S && S.run && S.run.startedAt ? Date.parse(S.run.startedAt) : NaN;
    const live = S && S.working && !isNaN(start);
    if (!live) {
      stopClock();
      head.hidden = true;
      c.className = 'tl-clock';
      c.textContent = total ? tc(total) : '';
      return;
    }
    const sec = (Date.now() - start) / 1000;
    // Inside the clip being checked: by the run's clock, held at its edges (it may be quicker or slower than last time).
    const cur = laid.find((l) => l.c.now) || laid.find((l) => l.c.title === S.current);
    let x = null;
    if (cur && cur.t0 != null) x = xAt(Math.min(Math.max(sec, cur.t0), cur.t1));
    else if (cur) x = cur.x0 + (cur.x1 - cur.x0) / 2;
    head.hidden = x == null;
    if (x != null) head.style.transform = `translateX(${x.toFixed(1)}px)`;
    head.querySelector('b').textContent = tc(sec);
    c.className = 'tl-clock live';
    c.textContent = tc(sec);
    if (!raf && !tick) {
      if (reduced()) tick = setInterval(clock, 1000);
      else { const loop = () => { raf = requestAnimationFrame(loop); if (Math.floor(performance.now() / 250) !== loop.q) { loop.q = Math.floor(performance.now() / 250); clock(); } }; raf = requestAnimationFrame(loop); }
    }
  }
  function stopClock() { cancelAnimationFrame(raf); clearInterval(tick); raf = 0; tick = 0; }

  retakeConcept(ID, {
    paint(screen, s) {
      S = s;
      const side = screen.querySelector('[data-part="side"]');
      const beside = side && side.parentElement;
      if (!beside) return;
      if (!viewer) make();
      // The screen is drawn again while a run goes: the viewer and the timeline go back where they were.
      if (viewer.parentNode !== beside) { beside.insertBefore(viewer, side.nextSibling); if (vid) vid.play().catch(() => {}); }
      if (wrap.parentNode !== beside) beside.insertBefore(wrap, viewer.nextSibling);
      if (pick && !byName(pick)) pick = null;
      draw(s);
      view();
      clock();
    },
    leave() {
      stopClock();
      stopVideo();
      ro?.disconnect();
      viewer?.remove(); wrap?.remove();
      S = null; viewer = null; wrap = null; track = null; ro = null; sig = ''; laid = []; total = 0; pick = null; hot = false; opened = false;
    },
  });
})();
