/* The header's two controls, the same on both areas of the window.

   The theme button: System → Light → Dark, remembered in localStorage for
   Watch and Demos alike. Each page applies the saved choice in <head>
   before it paints; this only draws the button and changes it.

   The project switcher: the project Watch shows, picked from a list. With
   one project it is just its name. The window remembers the last one. */
(function () {
  const KEY = 'retake-theme', NAMES = { system: 'System', light: 'Light', dark: 'Dark' };
  const ICON = {
    system: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 1.75a6.25 6.25 0 0 1 0 12.5z" fill="currentColor"/></svg>',
    light: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3.05 3.05l1.4 1.4M11.55 11.55l1.4 1.4M3.05 12.95l1.4-1.4M11.55 4.45l1.4-1.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    dark: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 9.6A5.75 5.75 0 0 1 6.4 2.5a5.75 5.75 0 1 0 7.1 7.1z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  };
  const theme = document.getElementById('theme');
  if (theme) {
    const get = () => { try { const t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : 'system'; } catch (e) { return 'system'; } };
    const apply = m => {
      if (m === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = m;
      theme.innerHTML = ICON[m]; theme.title = 'Theme: ' + NAMES[m]; theme.setAttribute('aria-label', 'Theme: ' + NAMES[m]);
    };
    theme.onclick = () => {
      const m = { system: 'light', light: 'dark', dark: 'system' }[get()];
      try { if (m === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, m); } catch (e) {}
      apply(m);
    };
    addEventListener('storage', e => { if (e.key === KEY) apply(get()); });
    apply(get());
  }
})();

/** The project Watch shows: the one last opened, kept for both areas. An address may name it (?project=<id>), so
    a link (or a still Retake takes of the page) opens on that project. */
try { const q = new URLSearchParams(location.search).get('project'); if (q && /^[a-z0-9][a-z0-9-]{0,63}$/.test(q)) localStorage.setItem('retake-project', q); } catch (e) {}
/** The project Watch shows: the one last opened, kept for both areas. */
window.retakeProject = {
  get() { try { return localStorage.getItem('retake-project'); } catch (e) { return null; } },
  set(id) { try { if (id) localStorage.setItem('retake-project', id); } catch (e) {} },
  /** Draw the switcher from the projects Watch knows. `pick` is what choosing one does. */
  draw(projects, current, pick, opts) {
    const el = document.getElementById('proj');
    if (!el) return;
    const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const cur = projects.find(p => p.id === current) || projects[0];
    if (!cur) { el.innerHTML = ''; return; }
    // Watch keeps the list even for one project: adding an app lives there, and only there.
    const one = projects.length < 2 && !(opts && opts.always);
    document.body.classList.toggle('one-project', one);
    el.innerHTML = one
      ? `<span class="rt-proj">${esc(cur.name)}</span>`
      : `<button class="rt-proj" id="projBtn" type="button" aria-haspopup="true" aria-expanded="false">${esc(cur.name)}<span class="rt-caret" aria-hidden="true">▾</span></button>`
        + `<div class="rt-menu" id="projMenu" role="menu" hidden>${projects.map(p => `<button type="button" role="menuitem" data-p="${esc(p.id)}"${p.id === cur.id ? ' aria-current="true"' : ''}><i class="rt-dot${p.loud ? ' loud' : ''}" aria-hidden="true"></i>${esc(p.name)}${p.loud ? '<span class="rt-sr"> — needs a look</span>' : ''}</button>`).join('')}<a role="menuitem" href="/watch/add">Add an app…</a></div>`;
    if (one) return;
    const btn = document.getElementById('projBtn'), menu = document.getElementById('projMenu');
    const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
    btn.onclick = e => { e.stopPropagation(); menu.hidden = !menu.hidden; btn.setAttribute('aria-expanded', String(!menu.hidden)); };
    menu.onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; close(); window.retakeProject.set(b.dataset.p); pick(b.dataset.p); };
    document.addEventListener('click', e => { if (!el.contains(e.target)) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  },
};

/* The window's third area, Prototype: versions of a screen, tried and kept here.
   Every page's areas (the header's, and Watch's own row on a phone) get it after
   Show, so it is one click from anywhere; it is the current one on its own page. */
(function () {
  const here = location.pathname === '/prototype' || location.pathname.startsWith('/prototype/');
  for (const nav of document.querySelectorAll('nav[aria-label="Areas"]')) {
    if (nav.querySelector('a[href="/prototype"]')) continue;
    const demos = nav.querySelector('a[href="/demos"]');
    if (!demos) continue;
    const a = document.createElement('a');
    a.href = '/prototype'; a.textContent = 'Prototype';
    if (here) { for (const o of nav.querySelectorAll('a[aria-current]')) o.removeAttribute('aria-current'); a.setAttribute('aria-current', 'page'); }
    demos.after(a);
  }
})();

/* On a phone the areas go to a second row under the header, the same on every page: Watch draws its own
   (with Share and Sessions); any other page gets this one, kept in step with the header's areas (a page
   may show or hide one later). The header itself then holds the mark and the project only. A page's own
   header buttons marked `data-rt-row` (Show: Guide, Routine, What's new, Bug?) come along at the row's
   right end behind one More, in the project menu's look: four words do not fit beside the areas at a
   phone's width, and a row that wraps one word onto a line of its own reads as broken. */
(function () {
  if (document.querySelector('nav.subnav')) return;
  const top = document.querySelector('.rt-top'), areas = top && top.querySelector('nav.rt-areas');
  if (!areas) return;
  const extras = [...top.querySelectorAll('[data-rt-row]')];
  const row = document.createElement('nav');
  row.className = 'rt-tabs'; row.setAttribute('aria-label', 'Areas');
  let open = false;
  const sync = () => {
    row.innerHTML = areas.hidden ? '' : areas.innerHTML;
    if (extras.length) {
      const sp = document.createElement('span'); sp.className = 'rt-sp'; row.append(sp);
      const wrap = document.createElement('span'); wrap.className = 'rt-morew';
      const dot = extras.some((el) => !el.hidden && el.querySelector('.ndot'));
      wrap.innerHTML = `<button type="button" class="rt-more" aria-haspopup="true" aria-expanded="${open}">More<span class="rt-caret" aria-hidden="true">▾</span>${dot ? '<i class="ndot" aria-hidden="true"></i>' : ''}</button><div class="rt-menu" role="menu"${open ? '' : ' hidden'}></div>`;
      const menu = wrap.querySelector('.rt-menu'), more = wrap.querySelector('.rt-more');
      for (const el of extras) {
        const b = document.createElement('button');
        b.type = 'button'; b.setAttribute('role', 'menuitem'); b.innerHTML = el.innerHTML; b.dataset.for = el.id; b.hidden = el.hidden;
        if (el.title) b.title = el.title;
        b.onclick = () => { open = false; sync(); el.click(); };
        menu.append(b);
      }
      more.onclick = (e) => { e.stopPropagation(); open = !open; menu.hidden = !open; more.setAttribute('aria-expanded', String(open)); };
      row.append(wrap);
    }
    row.hidden = areas.hidden && !extras.length;
  };
  sync();
  top.after(row);
  document.body.classList.add('rt-rowed');
  const close = () => { if (open) { open = false; sync(); } };
  document.addEventListener('click', (e) => { if (!row.contains(e.target)) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  const watch = new MutationObserver(sync);
  watch.observe(areas, { attributes: true, childList: true, subtree: true });
  for (const el of extras) watch.observe(el, { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true });
})();

/* Retake itself: one line under the header when there is something to say about Retake (it was updated, it is
   behind, it couldn't update, or the shell or the agents reach a different Retake), with the one button that deals
   with it. The server decides what, and at most one at a time (src/ui/update-routes.ts). Renaming a shell alias
   shows the line before and after first; nothing is changed until that second press. */
(function () {
  const T = window.__retakeToken;
  const top = document.querySelector('.rt-top');
  if (!T || !top) return;
  const H = { 'content-type': 'application/json', 'x-retake-token': T };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const bar = document.createElement('div');
  bar.className = 'rt-self'; bar.id = 'rtNote'; bar.hidden = true; bar.setAttribute('role', 'status');
  (document.querySelector('nav.subnav') || document.querySelector('nav.rt-tabs') || top).after(bar);
  const closed = (n) => { try { return !!n && !!n.closable && localStorage.getItem('retake.closed.' + n.id) === (n.line || ''); } catch (e) { return false; } };
  const show = (n, said) => {
    if (!said && closed(n)) n = null;
    if (!n && !said) { bar.hidden = true; bar.innerHTML = ''; return; }
    const text = said ? `<span class="rt-self-said">${esc(said)}</span>${n && n.id !== 'updated' ? ' ' + esc(n.line) : ''}` : esc(n.line);
    let html = `<span class="rt-self-text">${text}</span>`;
    if (n && n.link) html += `<a class="rt-quiet" href="${esc(n.link.href)}">${esc(n.link.label)}</a>`;
    if (n && n.button) html += `<button type="button" class="rt-btn go" data-act="${esc(n.button.action)}">${esc(n.button.label)}</button>`;
    if (!n || n.closable || !n.button) html += `<button type="button" class="rt-quiet" data-close aria-label="Close">Close</button>`;
    bar.innerHTML = html;
    bar.hidden = false;
    const b = bar.querySelector('[data-act]');
    if (b) b.onclick = () => (n.confirm ? confirmFirst(n, b) : act(n.button.action, b));
    const c = bar.querySelector('[data-close]');
    // Closed stays closed: the same message never comes back in this browser; a different one does.
    if (c) c.onclick = () => { if (n && n.id) { try { localStorage.setItem('retake.closed.' + n.id, n.line || ''); } catch (e) { /* private mode */ } } show(null); };
  };
  // The rename is the one action that edits a person's own file: say exactly what changes, then wait for the press.
  const confirmFirst = (n, b) => {
    const c = n.confirm;
    const lines = document.createElement('dl');
    lines.className = 'rt-self-lines';
    lines.innerHTML = `<dt>File</dt><dd>${esc(c.file)}, line ${esc(c.line)}</dd><dt>Before</dt><dd>${esc(c.before)}</dd><dt>After</dt><dd>${esc(c.after)}</dd><dt></dt><dd>A copy of the file is kept first.</dd>`;
    bar.append(lines);
    b.textContent = 'Rename it now';
    b.onclick = () => act(n.button.action, b);
  };
  const act = async (action, b) => {
    b.disabled = true;
    const was = b.textContent;
    b.textContent = action === 'update' ? 'Updating…' : action === 'restart' ? 'Restarting…' : 'One moment…';
    let r = null;
    try { r = await fetch('/api/update', { method: 'POST', headers: H, body: JSON.stringify({ action }) }).then(x => x.json()); } catch (e) { r = null; }
    if (!r) { b.disabled = false; b.textContent = was; show(null, 'The window didn\'t answer. Try again.'); return; }
    if (action === 'restart' && r.ok) return waitForNew();
    if (!r.ok) { show(r.notice, r.message || 'That didn\'t work.'); return; }
    show(r.notice, r.message || '');
  };
  // After a restart the window comes back on the same address as a new process, with a token of its own
  // inlined in its pages: reload once a page no longer carries this one.
  const waitForNew = async () => {
    for (let i = 0; i < 120; i++) {
      await new Promise(ok => setTimeout(ok, 500));
      try {
        const r = await fetch('/demos', { method: 'GET', cache: 'no-store' });
        if (r.ok && r.headers.get('x-retake-version') && !(await r.text()).includes(JSON.stringify(T))) { location.reload(); return; }
      } catch (e) { /* not back yet */ }
    }
    show(null, 'The window didn\'t come back. Start Retake again.');
  };
  fetch('/api/update', { headers: H }).then(r => (r.ok ? r.json() : null)).then(d => { if (d) show(d.notice); }).catch(() => {});
})();

/* Screening, from every page: when anything waits for the person (any project, any release), a small amber
   "Screening · N" at the right of the header opens it; when nothing waits there is nothing. It follows along as
   items arrive or are sent. Not on Screening itself, nor on a page with no window behind it. */
(function () {
  const top = document.querySelector('.rt-top');
  if (!top || !window.__retakeToken || location.pathname.replace(/\/$/, '') === '/watch/screening') return;
  let a = null;
  const draw = (n) => {
    if (!n) { if (a) { a.remove(); a = null; } return; }
    if (!a) { a = document.createElement('a'); a.className = 'rt-screening'; a.href = '/watch/screening'; top.appendChild(a); }
    a.textContent = `Screening \u00b7 ${n}`;
    a.setAttribute('aria-label', `Screening: ${n} to look at`);
  };
  const ask = () => fetch('/api/approve/count', { headers: { 'x-retake-token': window.__retakeToken } })
    .then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && typeof j.waiting === 'number') draw(j.waiting); }).catch(() => {});
  ask();
  setInterval(() => { if (!document.hidden) ask(); }, 4000);
  addEventListener('focus', ask);
})();

/* The focus brackets (RetakeMotion's .rm-focus, /motion.js): one way Retake points at something, on every page.
   retakeFocus.html(box, kind) is a bracket at a box given as parts of its picture (x, y, w, h from 0 to 1), for a
   frame whose picture fills it; retakeFocus.over(img, box, kind) places one over a picture shown any way
   (contained, cropped, letterboxed), scaled to the size it is drawn at, and again when that size changes. */
window.retakeFocus = (function () {
  const look = () => { if (window.RetakeMotion) window.RetakeMotion.install(document); };
  // Brackets written straight into a page need the look too, once /motion.js has loaded.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', look); else setTimeout(look);
  const cls = (kind, small) => 'rm-focus rm-mark' + (kind === 'broke' ? ' broke' : '') + (small ? ' small' : '');
  const pct = (v) => (Math.round(v * 100000) / 1000) + '%';
  const html = (b, kind, small) => `<i class="${cls(kind, small)}" data-word="${kind === 'broke' ? 'Broke' : 'Look here'}" style="position:absolute;left:${pct(b.x)};top:${pct(b.y)};width:${pct(b.w)};height:${pct(b.h)}" aria-hidden="true"></i>`;
  // Where the picture is drawn inside its own box, for object-fit fill, contain and cover and its position.
  function drawn(img) {
    const W = img.clientWidth, H = img.clientHeight, nw = img.naturalWidth, nh = img.naturalHeight;
    if (!W || !H || !nw || !nh) return null;
    const cs = getComputedStyle(img), fit = cs.objectFit;
    let w = W, h = H;
    if (fit === 'contain' || fit === 'scale-down') { const k = Math.min(W / nw, H / nh); w = nw * k; h = nh * k; }
    else if (fit === 'cover') { const k = Math.max(W / nw, H / nh); w = nw * k; h = nh * k; }
    else if (fit === 'none') { w = nw; h = nh; }
    const pos = (cs.objectPosition || '50% 50%').split(/\s+/).map((v) => (/%$/.test(v) ? parseFloat(v) / 100 : NaN));
    const fx = Number.isFinite(pos[0]) ? pos[0] : 0.5, fy = Number.isFinite(pos[1]) ? pos[1] : 0.5;
    return { x: img.offsetLeft + (W - w) * fx, y: img.offsetTop + (H - h) * fy, w, h };
  }
  const placed = new WeakMap();
  function over(img, boxes, kind) {
    const list = Array.isArray(boxes) ? boxes : [boxes];
    const host = img.parentElement;
    if (!host || !list.length) return;
    look();
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    let once = false;
    const draw = () => {
      // It locks on once; a resize only moves it.
      const again = once; once = true;
      for (const e of placed.get(img) || []) e.remove();
      const r = drawn(img);
      if (!r) return;
      const els = list.map((b) => {
        const t = document.createElement('template');
        t.innerHTML = html({ x: 0, y: 0, w: 0, h: 0 }, b.kind || kind, r.w < 260);
        const e = t.content.firstChild;
        e.style.left = (r.x + b.x * r.w) + 'px'; e.style.top = (r.y + b.y * r.h) + 'px';
        e.style.width = (b.w * r.w) + 'px'; e.style.height = (b.h * r.h) + 'px';
        if (again) e.style.animation = 'none';
        host.appendChild(e);
        return e;
      });
      placed.set(img, els);
    };
    if (img.complete && img.naturalWidth) draw(); else img.addEventListener('load', draw, { once: true });
    if (window.ResizeObserver) new ResizeObserver(() => draw()).observe(img);
  }
  return { html, over, drawn };
})();

/* "Or ask your coding agent": one quiet line beside a main action, the same on every page. The manual button stays the
   one move; the line is the other way in, never louder than it: the words to paste into the agent, with Copy, which
   says how to copy them by hand when the clipboard is refused. retakeAsk.html(words, o) draws one (o.lead: its first
   words; o.id; o.cls), retakeAsk.set(line, words) changes its words in place. retakeAsk.say holds each prompt, filled
   with what the agent needs to land on the right first tool (src/guide.ts; test/ask-line.test.ts checks). */
window.retakeAsk = (function () {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // An address as a person types it: no scheme, no trailing slash.
  const bare = (u) => String(u || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const say = {
    /** Show's New demo, once an address is typed. */
    demo: (address) => `Record a short demo of ${bare(address) || 'my app'} with Retake.`,
    /** Watch's Add an app and Add tests. */
    test: (address) => `Test ${bare(address) || 'my app'} with Retake: suggest the flows to check and let me pick.`,
    /** Watch's Find out how, when Retake doesn't know how to start the app. */
    start: (app, folder) => `Find how ${app || 'my app'} starts${folder ? ` in ${folder}` : ''} and tell Retake how to start it for its tests.`,
    /** Vandal. */
    vandal: (project) => `Run Retake's Vandal on ${project || 'my app'} and show me the receipt.`,
    /** Prototype's New prototype: the person finishes the sentence in the agent. */
    prototype: () => 'Use Retake Prototype: make three working versions of a screen of my app (minimal, balanced and maximal), each with every control working, and write its prototype file in prototype/. The screen: ',
  };
  const html = (words, o = {}) => `<p class="rt-ask${o.cls ? ' ' + esc(o.cls) : ''}"${o.id ? ` id="${esc(o.id)}"` : ''}><span class="rt-ask-lead">${esc(o.lead || 'Or ask your coding agent:')}</span> <code class="rt-ask-words">${esc(words)}</code> <button type="button" class="rt-ask-copy">Copy</button></p>`;
  const set = (line, words) => {
    const c = line && line.querySelector('.rt-ask-words');
    if (!c || c.textContent === words) return;
    c.textContent = words;
    const b = line.querySelector('.rt-ask-copy'); if (b) b.textContent = 'Copy';
  };
  const mac = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '');
  document.addEventListener('click', async (e) => {
    const b = e.target && e.target.closest ? e.target.closest('.rt-ask-copy') : null;
    if (!b) return;
    const code = b.closest('.rt-ask').querySelector('.rt-ask-words');
    try { await navigator.clipboard.writeText(code.textContent); b.textContent = 'Copied'; }
    catch (err) { try { getSelection().selectAllChildren(code); } catch (x) {} b.textContent = mac ? 'Selected: press ⌘C' : 'Selected: press Ctrl+C'; }
  });
  return { html, set, say, bare };
})();

/* The one more download (the browser that opens for you): its line, how far it has got and Cancel, the same wherever a
   window waits on it (signing in by hand, Try it yourself, Prototype's own window). retakeFetch.html(words, progress)
   draws it; retakeFetch.update(el, progress) moves it on. Cancel stops the download cleanly (the server's
   /api/browser/stop), and the line says it starts again next time; the page hears 'retake:fetch-stopped' on it. */
window.retakeFetch = (function () {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pct = (p) => (p ? Math.max(0, Math.min(99, Math.round(p.percent))) : 0);
  const word = (p) => !p ? 'Starting' : p.placing ? 'Putting it in place' : `${pct(p)}%`;
  const html = (words, progress) => `<div class="rt-fetch" role="status"><p class="rt-fetch-words">${esc(words)}</p>`
    + `<div class="rt-fetch-row"><span class="rt-fetch-bar" aria-hidden="true"><i style="width:${progress && progress.placing ? 100 : pct(progress)}%"></i></span>`
    + `<span class="rt-fetch-n">${esc(word(progress))}</span><button type="button" class="rt-fetch-stop">Cancel</button></div></div>`;
  const update = (el, progress) => {
    if (!el || el.dataset.stopped) return;
    const i = el.querySelector('.rt-fetch-bar i'), n = el.querySelector('.rt-fetch-n');
    if (i) i.style.width = (progress && progress.placing ? 100 : pct(progress)) + '%';
    if (n && n.textContent !== word(progress)) n.textContent = word(progress);
  };
  document.addEventListener('click', async (e) => {
    const b = e.target && e.target.closest ? e.target.closest('.rt-fetch-stop') : null;
    if (!b) return;
    const el = b.closest('.rt-fetch'), host = el.closest('[data-file]');
    b.disabled = true;
    let said = 'Stopped. The download starts again the next time a window opens for you.';
    try {
      const r = await fetch('/api/browser/stop', { method: 'POST', headers: { 'content-type': 'application/json', 'x-retake-token': window.__retakeToken || '' }, body: '{}' });
      const d = r.ok ? await r.json() : null;
      if (d && d.said) said = d.said;
    } catch (x) { /* the line still says it */ }
    el.dataset.stopped = '1';
    el.innerHTML = `<p class="rt-fetch-words">${esc(said)}</p>`;
    // A page that redrew the line meanwhile still hears it, with the card it was on.
    (el.isConnected ? el : document).dispatchEvent(new CustomEvent('retake:fetch-stopped', { bubbles: true, detail: { said, file: host ? host.dataset.file : null } }));
  });
  return { html, update };
})();
