/* Lights Out (minimal): the screening room. One large screen, in a dark room, plays the test that needs you most
   (or, while a run goes, the one being checked), from its real video at its moment. The rest of the run runs under
   it as a strip of frames, each its own picture. Watch first, read second: the sentence sits above the room, the
   next move and the rest of the screen below it.

   What a press does, decided once:
   - a frame's picture puts that test on the big screen (it plays there, from its moment);
   - a frame's name, the screen itself and "Open its moment" open that test's moment (its href), as its card does;
   - hovering or focusing a frame previews it in place (the sixth motion exception), and the screen waits meanwhile:
     one video at a time. Reduced motion: nothing grows and nothing plays until a picture is pressed. */
(() => {
  const ID = 'screening';
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pad = (n) => String(n).padStart(2, '0');
  const hm = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const secs = (n) => n ? `${Math.round(n)} s` : '';
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MARK = { unchanged: '✓', changed: '△', failed: '✕', skipped: '–' };

  let S = null, room = null, scr = null, cap = null, strip = null, vid = null;
  let quiet = null, picked = null, pickedFor = null, on = '', stripKey = '', prev = null, prevVid = null, held = false, clicked = false;

  const said = (t, s) => s.working && t.now ? 'Checking now'
    : t.status === 'failed' ? (t.failAt ? `Broke at step ${t.failAt}` : 'Broke')
    : t.status === 'changed' ? 'Looks different' : t.status === 'unchanged' ? 'Passed' : t.status === 'skipped' ? 'Skipped' : 'Not run';
  const short = (t, s) => s.working && t.now ? 'Checking now' : t.status === 'failed' ? 'Broke' : said(t, s);

  /* ---------- what is on the screen ---------- */
  function needsYou(s) {
    const T = s.tests;
    if (s.working) { const n = T.find((t) => t.now) || T.find((t) => t.title === s.current); if (n) return n; }
    return T.find((t) => t.status === 'failed') || T.find((t) => t.status === 'changed')
      || [...T].filter((t) => t.at).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] || T[0] || null;
  }
  function subject(s) {
    // A frame pressed stays on the screen until the run moves on to another test.
    const moment = `${s.working}|${s.current || ''}`;
    if (picked && pickedFor !== moment) { picked = null; clicked = false; }
    return (picked && s.tests.find((t) => t.name === picked)) || needsYou(s);
  }

  function make() {
    room = document.createElement('div');
    room.className = 'lo-room';
    room.setAttribute('aria-hidden', 'true');
    scr = document.createElement('a');
    scr.className = 'lo-screen';
    scr.innerHTML = '<img class="lo-still" alt="">';
    vid = document.createElement('video');
    // The listeners keep their own video: after leave() the shared one is gone (null), and a late event must not throw.
    const el = vid;
    vid.muted = true; vid.playsInline = true; vid.preload = 'auto'; vid.setAttribute('aria-hidden', 'true');
    vid.addEventListener('loadedmetadata', () => { seek(vid); go(); });
    vid.addEventListener('timeupdate', () => { const f = Number(el.dataset.from || 0); if (el.currentTime > f + 12) el.currentTime = f; });
    vid.addEventListener('ended', () => { el.currentTime = Number(el.dataset.from || 0); go(); });
    vid.addEventListener('playing', () => scr.classList.add('rolling'));
    vid.addEventListener('pause', () => scr.classList.remove('rolling'));
    vid.addEventListener('error', () => { scr.classList.remove('rolling'); el.removeAttribute('src'); });
    scr.appendChild(vid);
    cap = document.createElement('div');
    cap.className = 'lo-cap';
    cap.innerHTML = '<div class="lo-what"><span class="lo-name"></span><span class="lo-about"></span><span class="lo-specs"></span></div><a class="lo-open">Open its moment <span aria-hidden="true">›</span></a>';
    strip = document.createElement('div');
    strip.className = 'lo-strip';
    strip.setAttribute('role', 'list');
    strip.addEventListener('click', onStripClick);
    strip.addEventListener('pointerover', (e) => preview(frameOf(e.target)));
    strip.addEventListener('pointerleave', () => preview(null));
    strip.addEventListener('focusin', (e) => preview(frameOf(e.target)));
    strip.addEventListener('focusout', (e) => { if (prev && !prev.contains(e.relatedTarget)) preview(null); });
  }
  const seek = (v) => { try { const f = Number(v.dataset.from || 0); v.currentTime = Math.min(f, Math.max(0, (v.duration || 0) - 0.5)); } catch (e) {} };
  const from = (t) => String(Math.max(0, (t.moment ?? 0) - 1.5));
  // The screen plays by itself unless the person asked for less motion; a pressed picture plays it anyway.
  function go() { if (vid && !held && vid.isConnected && vid.getAttribute('src') && (!reduced() || clicked)) vid.play().catch(() => {}); }

  function drawScreen(s) {
    const t = subject(s);
    for (const el of [scr, cap]) el.hidden = !t;
    if (!t) { vid.pause(); return; }
    const link = (a) => { a.dataset.journey = t.name; if (t.href) a.setAttribute('href', t.href); else a.removeAttribute('href'); };
    link(scr); link(cap.querySelector('.lo-open'));
    scr.dataset.status = t.status || 'none';
    scr.classList.toggle('live', !!(s.working && t.now));
    scr.title = `${t.title}: ${said(t, s)}. Open its moment`;
    cap.dataset.status = t.status || 'none';
    cap.classList.toggle('live', !!(s.working && t.now));
    cap.querySelector('.lo-name').textContent = t.title;
    const about = cap.querySelector('.lo-about');
    about.textContent = t.about || '';
    about.hidden = !t.about;
    const broke = t.status === 'failed' && t.failAt && !(s.working && t.now);
    const sp = [broke ? 'Broke' : said(t, s)];
    if (t.steps) sp.push(broke ? `step ${t.failAt} of ${t.steps}` : `${t.steps} step${t.steps === 1 ? '' : 's'}`);
    if (t.seconds) sp.push(secs(t.seconds));
    if (t.at) sp.push(s.working && t.now ? `last take ${hm(t.at)}` : hm(t.at));
    cap.querySelector('.lo-specs').innerHTML = sp.map((x) => `<span>${esc(x)}</span>`).join('');
    const still = scr.querySelector('.lo-still');
    if (t.picture) { if (still.getAttribute('src') !== t.picture) still.src = t.picture; still.hidden = false; } else { still.removeAttribute('src'); still.hidden = true; }
    const key = t.video || '';
    if (key !== on) {
      on = key; vid.pause(); scr.classList.remove('rolling');
      if (key) { vid.dataset.from = from(t); vid.src = key; } else { vid.removeAttribute('src'); vid.load(); }
    } else if (vid.paused) go();
    for (const f of strip.children) f.classList.toggle('lo-onscreen', f.dataset.name === t.name);
  }

  /* ---------- the strip: every test as a small frame, in the run's order ---------- */
  function drawStrip(s) {
    const key = JSON.stringify(s.tests.map((t) => [t.name, t.status, t.at, t.picture, t.video, t.href, t.now, t.about || '']));
    if (key === stripKey) return;
    preview(null);
    stripKey = key;
    strip.innerHTML = s.tests.map((t) => {
      const word = short(t, s), spec = [secs(t.seconds), t.steps ? `${t.steps} step${t.steps === 1 ? '' : 's'}` : ''].filter(Boolean);
      return `<div class="lo-frame${t.now ? ' lo-now' : ''}" role="listitem" data-name="${esc(t.name)}" data-status="${esc(t.status || 'none')}">`
        + `<button class="lo-fpic" type="button" aria-label="Play ${esc(t.title)} on the screen">${t.picture ? `<img src="${esc(t.picture)}" alt="">` : ''}</button>`
        + `<a class="lo-fcap" data-journey="${esc(t.name)}"${t.href ? ` href="${esc(t.href)}"` : ''} title="${esc(`${t.title}: ${said(t, s)}`)}">`
        + `<span class="lo-fname">${esc(t.title)}</span>`
        + `<span class="lo-fmeta"><i aria-hidden="true">${s.working && t.now ? '●' : MARK[t.status] || '–'}</i>${esc(word)}</span>`
        + (spec.length ? `<span class="lo-fspec">${spec.map(esc).join(' · ')}</span>` : '')
        + '</a></div>';
    }).join('');
  }
  const frameOf = (el) => el && el.closest ? el.closest('.lo-frame') : null;
  function onStripClick(e) {
    const b = e.target.closest && e.target.closest('.lo-fpic');
    if (!b) return;
    const f = frameOf(b);
    picked = f.dataset.name; pickedFor = `${S.working}|${S.current || ''}`; clicked = true;
    preview(null);
    quiet = f;
    on = '';   // play it from its moment, even when it is the one already showing
    drawScreen(S);
  }

  /* the sixth exception: a frame previews itself, muted, in place; the screen waits */
  function stopPrev() {
    if (prev) { prev.classList.remove('playing'); if (prevVid) { prevVid.pause(); prevVid.removeAttribute('src'); prevVid.remove(); } }
    prev = null; prevVid = null;
  }
  function preview(f) {
    // A frame just put on the screen stays still under the pointer: the screen is playing it.
    if (f && f === quiet) { if (prev) { stopPrev(); if (held) { held = false; go(); } } return; }
    if (f !== quiet) quiet = null;
    if (f === prev) return;
    stopPrev();
    const t = f && S ? S.tests.find((x) => x.name === f.dataset.name) : null;
    if (!t || !t.video || reduced()) { if (held) { held = false; go(); } return; }
    prev = f; f.classList.add('playing');
    held = true; if (vid) vid.pause();
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.setAttribute('aria-hidden', 'true');
    v.dataset.from = from(t);
    v.addEventListener('loadedmetadata', () => { seek(v); v.play().catch(() => {}); }, { once: true });
    v.addEventListener('timeupdate', () => { const fr = Number(v.dataset.from); if (v.currentTime > fr + 8) v.currentTime = fr; });
    v.addEventListener('error', () => v.remove(), { once: true });
    v.src = t.video;
    f.querySelector('.lo-fpic').appendChild(v);
    prevVid = v;
  }

  retakeConcept(ID, {
    paint(screen, s) {
      S = s;
      const home = screen.querySelector('[data-part="screen"]');
      if (!home) return;
      if (!room) make();
      const y = scrollY;
      const anchor = home.querySelector('[data-part="share"]');
      const want = [room, scr, cap, strip];
      const moved = want.some((el) => el.parentNode !== home);
      if (moved) { let at = anchor; for (const el of want) { at ? at.after(el) : home.prepend(el); at = el; } }
      document.documentElement.classList.add('lo-on');
      drawStrip(s);
      drawScreen(s);
      if (moved) { if (scrollY !== y) scrollTo(scrollX, y); go(); }
    },
    leave() {
      preview(null);
      const y = scrollY;
      if (vid) { vid.pause(); vid.removeAttribute('src'); vid.load(); }
      for (const el of [room, scr, cap, strip]) el?.remove();
      document.documentElement.classList.remove('lo-on');
      if (scrollY !== y) scrollTo(scrollX, y);
      room = scr = cap = strip = vid = null;
      S = null; quiet = null; picked = null; pickedFor = null; on = ''; stripKey = ''; held = false; clicked = false;
    },
  });
})();
