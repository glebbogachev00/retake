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
    // Something Retake needs to record is missing: fixing it is the screen's one move, so the page's own ring rests.
    document.body.classList.toggle('rt-ill', !!(n && n.id === 'health'));
    if (!n && !said) { bar.hidden = true; bar.innerHTML = ''; return; }
    const text = said ? `<span class="rt-self-said">${esc(said)}</span>${n && n.id !== 'updated' ? ' ' + esc(n.line) : ''}` : esc(n.line);
    let html = `<span class="rt-self-text">${text}</span>`;
    if (n && n.link) html += `<a class="rt-quiet" href="${esc(n.link.href)}">${esc(n.link.label)}</a>`;
    if (n && n.button) html += `<button type="button" class="rt-btn go" data-act="${esc(n.button.action)}"${n.button.title ? ` title="${esc(n.button.title)}"` : ''}>${esc(n.button.label)}</button>`;
    // A prompt for the person's agent: the main button when Retake can't fix it itself, else quiet beside Fix it.
    if (n && n.copy) html += `<button type="button" class="${n.button ? 'rt-quiet' : 'rt-btn go'}" data-copy${n.copy.title ? ` title="${esc(n.copy.title)}"` : ''}>${esc(n.copy.label)}</button>`;
    if (!n || n.closable || (!n.button && !n.copy)) html += `<button type="button" class="rt-quiet" data-close aria-label="Close">Close</button>`;
    bar.innerHTML = html;
    bar.hidden = false;
    const b = bar.querySelector('[data-act]');
    if (b) b.onclick = () => (n.confirm ? confirmFirst(n, b) : act(n.button.action, b));
    const cp = bar.querySelector('[data-copy]');
    if (cp) cp.onclick = async () => {
      let ok = true;
      try { await navigator.clipboard.writeText(n.copy.text); } catch (e) { ok = false; }
      show(n, ok ? 'Copied. Paste it into your coding agent.' : 'Couldn\'t copy here. Ask your agent to run Retake\'s health check and fix what it says.');
    };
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
    b.textContent = action === 'update' ? 'Updating…' : action === 'restart' ? 'Restarting…' : action === 'health' ? 'Fixing…' : 'One moment…';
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
  const ask = () => fetch('/api/update', { headers: H }).then(r => (r.ok ? r.json() : null)).then(d => { if (d && (d.notice || bar.hidden)) show(d.notice); }).catch(() => {});
  ask();
  // The window checks its health a few seconds after it starts: a page opened before that asks once more.
  setTimeout(() => { if (bar.hidden) ask(); }, 12000);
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
    prototype: () => 'Make three working versions of a screen of my app with Retake Prototype: minimal, balanced and maximal. The screen: ',
  };
  // o.kind (demo, test, start, vandal, prototype): the page follows the agent once it starts (retakeFollow, below).
  // o.place: the card the agent's work takes the place of while it goes ("parent", or a selector); o.own: the words
  // that bring the card back ("Or do it yourself").
  const html = (words, o = {}) => `<p class="rt-ask${o.cls ? ' ' + esc(o.cls) : ''}"${o.id ? ` id="${esc(o.id)}"` : ''}${o.kind ? ` data-kind="${esc(o.kind)}"` : ''}${o.place ? ` data-place="${esc(o.place)}"` : ''}${o.own ? ` data-own="${esc(o.own)}"` : ''}><span class="rt-ask-lead">${esc(o.lead || 'Or ask your coding agent:')}</span> <span class="rt-ask-pair"><code class="rt-ask-words">${esc(words)}</code> <button type="button" class="rt-ask-copy">Copy</button></span></p>`;
  const set = (line, words) => {
    const c = line && line.querySelector('.rt-ask-words');
    if (!c || c.textContent === words) return;
    c.textContent = words;
    const b = line.querySelector('.rt-ask-copy'); if (b) b.textContent = 'Copy';
  };
  const mac = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '');
  // How long "Copied" stays in sight on the button before the agent's work takes the card's place.
  const COPIED_MS = 600;
  document.addEventListener('click', async (e) => {
    const b = e.target && e.target.closest ? e.target.closest('.rt-ask-copy') : null;
    if (!b) return;
    const code = b.closest('.rt-ask').querySelector('.rt-ask-words');
    let ok = true;
    try { await navigator.clipboard.writeText(code.textContent); b.textContent = 'Copied'; }
    catch (err) { ok = false; try { getSelection().selectAllChildren(code); } catch (x) {} b.textContent = mac ? 'Selected: press ⌘C' : 'Selected: press Ctrl+C'; }
    // What happens next: the page waits for the agent, and follows it when it starts. The button's own answer
    // ("Copied") is seen where it was pressed first, a moment before the wait takes the card's place.
    const line = b.closest('.rt-ask');
    if (window.retakeFollow) setTimeout(() => window.retakeFollow.copied(line, ok), line.dataset.place ? COPIED_MS : 0);
  });
  return { html, set, say, bare };
})();

/* "Or ask your coding agent", followed. Once the words are copied the page says what happens next and waits; as soon
   as the agent does its first thing through Retake, it says so ("Your agent is on it"), what it is doing now
   ("Recording"), how far when Retake knows, and the page's clock; then the result's one button, or what stopped it.
   The server reads the agent's Activity for the page (/api/agent/follow, src/agent-follow.ts); every line drawn with a
   kind (retakeAsk.html(words, { kind })) is followed, whatever page draws it.
   One screen, one thing: a line drawn with a place (retakeAsk.html(words, { kind, place })) gives the agent's work
   that card's place while it goes, centred in the one column, and the card steps back to one quiet line ("Or do it
   yourself") that brings it back. Needs you, stopped and done hold the same place, each with its one button.
   The moment is the logo's own focus lock: while it waits, the focus mark stands open and its amber point breathes;
   when the agent starts, the brackets close round the point, once. Reduced motion: it is simply there. */
window.retakeFollow = (function () {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const KEY = 'retake:ask-copied', OWN = 'retake:follow-own', opened = Date.now();
  const copiedAt = (kind) => { try { const t = Number(sessionStorage.getItem(KEY + ':' + kind)); return t && Date.now() - t < 30 * 60e3 ? t : 0; } catch (e) { return 0; } };
  // Since the page opened, or since the words were copied on an earlier page of this visit (a reload keeps following).
  const since = (kind) => Math.min(opened, copiedAt(kind) || opened);
  // The person chose to do it themselves: the card stays, and the agent's work is one small line under it.
  const own = (kind) => { try { return !!sessionStorage.getItem(OWN + ':' + kind); } catch (e) { return false; } };
  const setOwn = (kind, on) => { try { if (on) sessionStorage.setItem(OWN + ':' + kind, '1'); else sessionStorage.removeItem(OWN + ':' + kind); } catch (e) {} };
  // Each corner stands open along its diagonal while it waits (--sx, --sy: which way), by --open (brand.css).
  const corner = (c, d) => `<g class="c" style="--sx:${d[0]};--sy:${d[1]}">${c}</g>`;
  const MARK = '<svg class="rt-follow-mark" viewBox="0 0 48 48" width="28" height="28" aria-hidden="true" focusable="false">'
    + corner('<rect x="3" y="3" width="15" height="6"/><rect x="3" y="3" width="6" height="15"/>', [-1, -1])
    + corner('<rect x="30" y="3" width="15" height="6"/><rect x="39" y="3" width="6" height="15"/>', [1, -1])
    + corner('<rect x="3" y="39" width="15" height="6"/><rect x="3" y="30" width="6" height="15"/>', [-1, 1])
    + corner('<rect x="30" y="39" width="15" height="6"/><rect x="39" y="30" width="6" height="15"/>', [1, 1])
    + '<rect class="a" x="18" y="18" width="12" height="12"/></svg>';
  const last = new Map();   // kind → { f, drawn }: the newest answer, and the state drawn before (the lock plays once)
  const pad = (n) => String(n).padStart(2, '0');
  const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };
  const lines = () => [...document.querySelectorAll('.rt-ask[data-kind]')];
  function block(line) {
    if (line.__follow && line.__follow.isConnected) return line.__follow;
    const b = document.createElement('div');
    b.className = 'rt-follow';
    b.dataset.for = line.dataset.kind;
    b.setAttribute('role', 'status');
    b.innerHTML = MARK + '<div class="rt-follow-body"><p class="rt-follow-say"></p><p class="rt-follow-sub" hidden></p>'
      + '<p class="rt-ask rt-follow-words" hidden><span class="rt-ask-pair"><code class="rt-ask-words"></code> <button type="button" class="rt-ask-copy">Copy</button></span></p>'
      + '<p class="rt-follow-stage"><span class="w"></span><span class="d" aria-hidden="true" hidden>·</span><span class="n"></span><span class="tc" aria-hidden="true"></span></p>'
      + '<span class="rt-follow-bar" hidden><i></i></span><p class="rt-follow-err" hidden></p><a class="rt-btn go rt-follow-go" hidden></a>'
      + '<button type="button" class="rt-btn go rt-follow-mine" hidden></button><i class="rt-follow-gap" aria-hidden="true"></i><button type="button" class="rt-quiet rt-follow-back" hidden></button></div>';
    line.__follow = b;
    return b;
  }
  // The card this line's agent work takes the place of, while the way in is on screen (a page that put the line away,
  // as Show does once its own draft is making, keeps its card), unless the person chose to do it themselves.
  function placeOf(line) {
    const p = line.dataset.place, up = line.parentElement;
    if (!p || own(line.dataset.kind) || !up || !up.getClientRects().length) return null;
    return p === 'parent' ? up : document.querySelector(p);
  }
  function release(line) {
    const pl = line.__place;
    line.__place = null;
    if (!pl) return;
    pl.classList.remove('rt-following');
    for (const c of pl.querySelectorAll(':scope > .rt-follow-off')) c.classList.remove('rt-follow-off');
  }
  /** Seat the block: first in its place, the place's other parts put away (true when any was), or right after the line. */
  function seat(line, b, place) {
    if (line.__place && line.__place !== place) release(line);
    if (!place) {
      if (line.nextElementSibling !== b) line.after(b);
      b.classList.remove('stage');
      b.classList.toggle('mid', getComputedStyle(line).textAlign === 'center');
      return false;
    }
    if (place.firstElementChild !== b) place.prepend(b);
    b.classList.add('stage'); b.classList.remove('mid');
    let hid = false;
    for (const c of place.children) {
      if (c === b || c === line || c.contains(line)) continue;
      c.classList.add('rt-follow-off'); hid = true;
    }
    place.classList.add('rt-following');
    line.__place = place;
    return hid;
  }
  const put = (el, text) => { if (el.textContent !== text) el.textContent = text; el.hidden = !text; };
  // The headline changes with a short, calm cross-fade (brand.css: the old words fade out where they stood, then the
  // new ones fade in, about 150ms in all); the first words, and reduced motion, simply appear.
  const swap = (el, text) => {
    const was = el.hidden ? '' : el.textContent;
    put(el, text);
    if (!was || was === text || !text) return;
    el.dataset.was = was;
    el.classList.remove('swap'); void el.offsetWidth; el.classList.add('swap');
  };
  const BEFORE = new Set(['idle', 'waiting']), STATES = new Set(['idle', 'working', 'needs', 'ready', 'stopped']);
  function paint(line, f) {
    const kind = line.dataset.kind, before = (last.get(kind) || {}).drawn;
    let state = f.state;
    if (state === 'idle' && (line.dataset.copied || copiedAt(kind))) state = 'waiting';
    if (state === 'idle') { release(line); if (line.__follow) line.__follow.remove(); line.hidden = false; last.set(kind, { f, drawn: 'idle' }); return; }
    const b = block(line), place = placeOf(line), hid = seat(line, b, place), stage = !!place;
    // The lock plays when the agent is first heard from on this page, never again on a redraw.
    if (state !== 'waiting' && before !== undefined && BEFORE.has(before)) { b.classList.remove('lock'); void b.offsetWidth; b.classList.add('lock'); }
    b.dataset.state = state;
    line.hidden = stage || state !== 'waiting';
    const q = (c) => b.querySelector(c);
    const row = q('.rt-follow-stage'), bar = q('.rt-follow-bar'), go = q('.rt-follow-go'), mine = q('.rt-follow-mine'), back = q('.rt-follow-back');
    const byHand = line.dataset.copied === 'by-hand';
    const live = state === 'working' || state === 'needs';
    let say = f.say, sub = '', words = '';
    if (state === 'waiting') {
      const next = byHand ? 'Copy it, then paste it into your coding agent; this page follows along once it starts.' : 'Copied. Paste it into your coding agent; this page follows along once it starts.';
      if (stage) { say = 'Waiting for your agent'; sub = next; if (byHand) words = (line.querySelector('.rt-ask-words') || {}).textContent || ''; }
      else say = next;
    } else if (stage && state === 'needs') sub = f.stage || '';
    else if (stage && state === 'stopped') sub = f.error || 'It did not say why. Ask it what happened.';
    swap(q('.rt-follow-say'), say);
    put(q('.rt-follow-sub'), sub);
    const w = q('.rt-follow-words');
    if (w.querySelector('.rt-ask-words').textContent !== words) w.querySelector('.rt-ask-words').textContent = words;
    w.hidden = !words;
    // What it is doing now, as a slate reads: the stage, how far, the clock. On the stage, needs you says it in words.
    const slate = state === 'waiting' ? !stage : live && !(stage && state === 'needs');
    put(row.querySelector('.w'), state === 'waiting' ? 'Waiting for your agent' : slate ? f.stage || '' : '');
    // What is counted, said: "Recording · step 3 of 9".
    put(row.querySelector('.n'), live && f.total ? `step ${f.step} of ${f.total}` : '');
    row.querySelector('.d').hidden = row.querySelector('.w').hidden || row.querySelector('.n').hidden;
    // The clock runs while the agent works; while it waits on the person, it is theirs to move, not a clock's.
    put(row.querySelector('.tc'), state === 'working' && f.startedAt ? clock(Date.now() - f.startedAt) : '');
    row.hidden = !slate || (state !== 'waiting' && !f.stage && !f.startedAt);
    bar.hidden = !(live && f.total);
    if (!bar.hidden) bar.firstChild.style.width = Math.min(100, Math.round((f.step / f.total) * 100)) + '%';
    put(q('.rt-follow-err'), !stage && state === 'stopped' ? (f.error || 'It did not say why. Ask it what happened.') : '');
    // One button: the result, or the form it waits on; stopped, or done with nowhere to go, the card back.
    go.hidden = !((state === 'ready' || state === 'needs') && f.href);
    if (!go.hidden) { if (go.getAttribute('href') !== f.href) go.setAttribute('href', f.href); put(go, f.button || 'Open it'); }
    put(mine, hid && state === 'stopped' ? 'Do it yourself' : hid && state === 'ready' && go.hidden ? 'Continue' : '');
    put(back, hid && (state === 'waiting' || live) ? (line.dataset.own || 'Or do it yourself') : '');
    last.set(kind, { f, drawn: state });
    // The page hears each change of state (Show keeps the line in sight while the agent works).
    if (before !== state || b.dataset.told !== state) { b.dataset.told = state; line.dispatchEvent(new CustomEvent('retake:follow', { bubbles: true, detail: { ...f, state } })); }
  }
  async function look() {
    const all = lines();
    if (!all.length || document.hidden) return;
    for (const kind of new Set(all.map((l) => l.dataset.kind))) {
      let f = null;
      try {
        const r = await fetch(`/api/agent/follow?kind=${encodeURIComponent(kind)}&since=${since(kind)}`, { headers: { 'x-retake-token': window.__retakeToken || '' } });
        if (r.ok) f = await r.json();
      } catch (e) { /* the window is restarting: the next look */ }
      // An answer that says nothing about the agent is no answer: the page stays as it is.
      if (!f || !STATES.has(f.state)) continue;
      for (const l of all) if (l.dataset.kind === kind && l.isConnected) paint(l, f);
    }
  }
  // The clock moves every second; the agent is asked after every other second.
  let tick = 0;
  setInterval(() => {
    tick++;
    if (tick % 2 === 0) { look(); return; }
    for (const l of lines()) { const s = last.get(l.dataset.kind); if (s && s.f && s.drawn !== 'idle') paint(l, s.f); }
  }, 1000);
  setTimeout(look, 300);
  // A page that draws its card afresh (Watch's home, Vandal) gets the agent's work back in its place before it is
  // painted, never a flash of the card it stands in for.
  let seating = false;
  new MutationObserver(() => {
    if (seating) return;
    seating = true;
    try { for (const l of lines()) { if (l.__follow && l.__follow.isConnected) continue; const s = last.get(l.dataset.kind); if (s && s.f && s.drawn !== 'idle') paint(l, s.f); } } finally { seating = false; }
  }).observe(document.documentElement, { childList: true, subtree: true });
  const lineOf = (el) => { const b = el.closest('.rt-follow'); return b && lines().find((l) => l.__follow === b); };
  document.addEventListener('click', (e) => {
    const t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    // Or do it yourself: the card comes back, ready to use, and the agent's work is one small line under it.
    const mineBtn = t.closest('.rt-follow-back, .rt-follow-mine');
    if (mineBtn) {
      const line = lineOf(mineBtn);
      if (!line) return;
      const pl = line.__place;
      setOwn(line.dataset.kind, true);
      release(line);
      const s = last.get(line.dataset.kind);
      if (s && s.f) paint(line, s.f);
      const first = pl && pl.querySelector('input:not([type=hidden]):not([disabled]), textarea, .rt-btn.go, button.primary');
      if (first && first.getClientRects().length) first.focus({ preventScroll: true });
      return;
    }
    // A result on the page already open (/demos#demo=…): the page opens it afresh.
    const a = t.closest('.rt-follow-go');
    if (!a) return;
    const to = new URL(a.href, location.href);
    if (to.pathname === location.pathname && to.hash) { e.preventDefault(); location.href = to.href; location.reload(); }
  });
  return {
    /** The words were copied from this line: say what comes next, and wait. */
    copied(line, ok = true) {
      if (!line || !line.dataset.kind) return;
      line.dataset.copied = ok ? '1' : 'by-hand';
      setOwn(line.dataset.kind, false);
      try { sessionStorage.setItem(KEY + ':' + line.dataset.kind, String(Date.now())); } catch (e) {}
      const s = last.get(line.dataset.kind);
      paint(line, s && s.f ? s.f : { state: 'idle' });
      // Refused the clipboard: the words the person must copy by hand are the ones in sight, selected, with the keys.
      const b = line.__follow;
      if (!ok && b && b.classList.contains('stage')) {
        const code = b.querySelector('.rt-follow-words .rt-ask-words'), keys = line.querySelector('.rt-ask-copy');
        try { getSelection().selectAllChildren(code); } catch (e) {}
        if (keys) b.querySelector('.rt-follow-words .rt-ask-copy').textContent = keys.textContent;
      }
    },
    clock,
  };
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

/** Retake's player, the one both areas play a video with (Watch the run, and Show's takes): the same
    controls and the same look. On the video: a large play button in the middle while it is paused,
    a click anywhere on it to play or pause, and whatever the page puts in it (Next).
    Under the video, one quiet line: play/pause, the timeline with a mark for each step (its
    number and name on hover; a click jumps there), the clock, then the page's extra (speed),
    sound when the video has any (o.sound), and full screen. In full screen the line lies over the video's bottom edge.
    box: holds the stage and the line. o.host: what goes full screen (default box). stage: the box around the video.
    steps(): the marks, [{ t (ms), n, intent, result }].
    o.toggle: what Play/Pause does. o.playing(): whether it is playing. o.extra: markup before full screen. */
window.retakePlayer = function retakePlayer(box, stage, video, steps, o) {
  o = o || {};
  if (!document.getElementById('rp-style')) {
    const st = document.createElement('style'); st.id = 'rp-style';
    st.textContent = `
.pl-big { position:absolute; left:50%; top:50%; width:64px; height:64px; margin:-32px 0 0 -32px; border-radius:50%; border:0; background:rgba(20,20,18,.55); color:#fff; display:grid; place-items:center; cursor:pointer; z-index:3; transition:opacity .15s, transform .12s var(--ease, cubic-bezier(.2,.8,.2,1)); }
.pl-big svg { width:22px; height:22px; margin-left:4px; }
.pl-big[hidden] { display:none; }
.pl-big:active { transform:scale(.96); }
.pl-ctrl { display:flex; align-items:center; gap:10px; margin-top:16px; font:var(--small, 13px)/1 var(--sans); color:var(--muted); }
.pl-ctrl > * { flex:none; }
.pl-ic { width:34px; height:34px; border:0; border-radius:8px; background:var(--soft); color:var(--ink); display:grid; place-items:center; cursor:pointer; padding:0; }
.pl-ic svg { width:14px; height:14px; }
.pl-ic:hover { background:color-mix(in srgb, var(--ink) 9%, var(--soft)); }
.pl-track { position:relative; flex:1 1 auto; height:34px; cursor:pointer; touch-action:none; min-width:60px; }
.pl-track .pl-bar, .pl-track .pl-done { position:absolute; left:0; top:15px; height:4px; border-radius:2px; }
.pl-track .pl-bar { right:0; background:var(--line); }
.pl-track .pl-done { background:var(--muted); }
.pl-track .pl-mark { position:absolute; top:9px; width:12px; height:16px; margin-left:-6px; padding:0; border:0; background:none; cursor:pointer; }
.pl-track .pl-mark::after { content:""; position:absolute; left:5px; top:0; width:2px; height:16px; border-radius:1px; background:var(--faint); transition:transform .12s var(--ease, cubic-bezier(.2,.8,.2,1)), background-color .16s ease; }
.pl-track .pl-mark.fail::after { background:var(--fail); width:3px; left:4.5px; }
.pl-track .pl-mark:hover::after { background:var(--amber); transform:scaleY(1.25); }
.pl-track .pl-head { position:absolute; top:11px; width:12px; height:12px; margin-left:-6px; border-radius:50%; background:var(--ink); pointer-events:none; }
.pl-tip { position:absolute; bottom:34px; transform:translateX(-50%); white-space:nowrap; max-width:60vw; overflow:hidden; text-overflow:ellipsis; background:var(--ink); color:var(--on-ink); padding:6px 8px; border-radius:6px; font-size:12px; pointer-events:none; z-index:5; }
.pl-tip[hidden] { display:none; }
.pl-clock { white-space:nowrap; font-variant-numeric:tabular-nums; }
.pl-ctrl select { height:34px; border:0; border-radius:8px; background:var(--soft); color:var(--ink); padding:0 8px; font:var(--small, 13px) var(--sans); cursor:pointer; }
.pl-ic:focus-visible, .pl-big:focus-visible, .pl-ctrl select:focus-visible, .pl-mark:focus-visible { outline:2px solid var(--amber-ink); outline-offset:2px; }
.pl-ctrl select:focus:not(:focus-visible), .pl-ctrl button:focus:not(:focus-visible) { outline:none; }
@media (max-width: 600px) { .pl-ctrl { flex-wrap:wrap; } .pl-track { flex:1 1 100%; order:-1; } .pl-clock { margin-right:auto; } .pl-big { width:52px; height:52px; margin:-26px 0 0 -26px; } }
/* Next, in the video: a quiet glass pill. At the end it names the next test and counts down. */
.vnext { position:absolute; right:14px; bottom:14px; z-index:3; display:inline-flex; align-items:center; gap:8px; max-width:calc(100% - 28px); border:0; padding:9px 13px 9px 16px; border-radius:999px; background:rgba(22,23,19,.6); color:#fff; font:600 var(--small, 13px)/1.2 var(--sans); cursor:pointer;
  -webkit-backdrop-filter:blur(12px) saturate(1.4); backdrop-filter:blur(12px) saturate(1.4); box-shadow:0 10px 26px -12px rgba(0,0,0,.6); transition:background-color .16s ease, transform .12s var(--ease, cubic-bezier(.2,.8,.2,1)); overflow:hidden; }
.vnext:hover { background:rgba(22,23,19,.82); }
.vnext svg { width:12px; height:12px; flex:none; }
.vnext b { font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }
.vnext .vt { font-weight:400; opacity:.72; }
.vnext.soon { animation:pop .2s var(--ease, cubic-bezier(.2,.8,.2,1)); }
.vnext.soon::after { content:""; position:absolute; left:16px; right:14px; bottom:5px; height:2px; border-radius:1px; background:var(--amber); transform-origin:left; animation:count 2s linear forwards; }
@keyframes count { from { transform:scaleX(0); } to { transform:scaleX(1); } }
.vnext:focus-visible { outline:2px solid #fff; outline-offset:2px; }
/* Full screen: the video fills it; the line lies over its bottom edge; the step playing now says its name above it. */
.pl-fullhost:fullscreen { background:#000; }
.pl-fullhost:fullscreen .screen { position:fixed; inset:0; width:100vw; height:100vh; aspect-ratio:auto; border-radius:0; outline:0; background:#000; z-index:10; }
.pl-fullhost:fullscreen .screen video { background:#000; }
.pl-fullhost:fullscreen .pl-ctrl { position:fixed; left:0; right:0; bottom:0; z-index:11; margin:0; padding:36px 16px 16px; background:linear-gradient(to top, rgba(14,14,12,.88), rgba(14,14,12,0)); color:rgba(255,255,255,.82); }
.pl-fullhost:fullscreen .pl-ic, .pl-fullhost:fullscreen .pl-ctrl select { background:rgba(255,255,255,.14); color:#fff; }
.pl-fullhost:fullscreen .pl-track .pl-bar { background:rgba(255,255,255,.3); }
.pl-fullhost:fullscreen .pl-track .pl-done, .pl-fullhost:fullscreen .pl-track .pl-head { background:#fff; }
.pl-fullhost:fullscreen .pl-track .pl-mark::after { background:#fff; }
.pl-fullhost:fullscreen .vnext { bottom:84px; z-index:12; position:fixed; }
.pl-now { display:none; position:absolute; left:16px; bottom:84px; max-width:calc(100% - 32px); padding:8px 12px; border-radius:8px; background:rgba(14,14,12,.82); color:#fff; font:500 15px/1.4 var(--sans); pointer-events:none; z-index:12; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.pl-now:empty { visibility:hidden; }
.pl-fullhost:fullscreen .pl-now { display:block; position:fixed; }
/* While it plays in full screen, the controls step aside after a moment of stillness; a move brings them back. */
.pl-fullhost.pl-idle .pl-ctrl, .pl-fullhost.pl-idle .pl-now, .pl-fullhost.pl-idle .vnext { opacity:0; pointer-events:none; }
.pl-fullhost.pl-idle { cursor:none; }
.pl-ctrl, .pl-now { transition:opacity .2s; }`;
    document.head.append(st);
  }
  const playing = o.playing || (() => !video.paused);
  const toggle = o.toggle || (() => { if (video.paused) video.play().catch(() => {}); else video.pause(); });
  const icon = p => p
    ? '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 1.5h2.5v9H2.5zM7 1.5h2.5v9H7z" fill="currentColor"/></svg>'
    : '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.5v9l7.5-4.5z" fill="currentColor"/></svg>';
  const big = document.createElement('button');
  big.type = 'button'; big.className = 'pl-big'; big.setAttribute('aria-label', 'Play'); big.innerHTML = icon(false);
  const strip = document.createElement('div');
  strip.className = 'pl-ctrl';
  strip.innerHTML = `<button type="button" class="pl-ic pl-pp" aria-label="Play"></button><div class="pl-track"><div class="pl-bar"></div><div class="pl-done"></div><div class="pl-marks"></div><div class="pl-head"></div><div class="pl-tip" hidden></div></div><span class="pl-clock"></span>${o.extra || ''}${o.sound ? '<button type="button" class="pl-ic pl-snd" hidden></button>' : ''}<button type="button" class="pl-ic pl-fs" aria-label="Full screen"></button>`;
  const now = document.createElement('div');
  now.className = 'pl-now';
  // What goes full screen: a box of the page's that outlives each test, so the run goes on in full screen.
  const host = o.host || box;
  host.classList.add('pl-fullhost');
  stage.append(big, now);
  box.append(strip);
  const pp = strip.querySelector('.pl-pp'), track = strip.querySelector('.pl-track'), tip = strip.querySelector('.pl-tip'), fsb = strip.querySelector('.pl-fs'), clockEl = strip.querySelector('.pl-clock');
  const clock = s => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  // Full screen: the icon, a double click on the video, or F; Esc leaves, as it always does.
  const fsIcon = on => on
    ? '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 1.5V6H1.5M10 1.5V6h4.5M6 14.5V10H1.5M10 14.5V10h4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    : '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 6V1.5H6M14.5 6V1.5H10M1.5 10v4.5H6M14.5 10v4.5H10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const isFull = () => (document.fullscreenElement || document.webkitFullscreenElement) === host;
  const full = () => {
    if (isFull()) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
    const go = host.requestFullscreen || host.webkitRequestFullscreen;
    if (go) { const r = go.call(host); if (r && r.catch) r.catch(() => {}); }
    else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();   // an iPhone: the video alone
  };
  let idle = 0;
  const wake = () => { host.classList.remove('pl-idle'); clearTimeout(idle); if (isFull() && playing()) idle = setTimeout(() => host.classList.add('pl-idle'), 2500); };
  const onFull = () => { if (!stage.isConnected) { document.removeEventListener('fullscreenchange', onFull); return; } fsb.innerHTML = fsIcon(isFull()); fsb.setAttribute('aria-label', isFull() ? 'Leave full screen' : 'Full screen'); wake(); };
  document.addEventListener('fullscreenchange', onFull);
  document.addEventListener('webkitfullscreenchange', onFull);
  const onKey = e => {
    if (!stage.isConnected) { document.removeEventListener('keydown', onKey); return; }
    const t = e.target;
    if ((e.key !== 'f' && e.key !== 'F') || e.metaKey || e.ctrlKey || e.altKey || (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable))) return;
    e.preventDefault(); full();
  };
  document.addEventListener('keydown', onKey);
  fsb.innerHTML = fsIcon(isFull()); fsb.setAttribute('aria-label', isFull() ? 'Leave full screen' : 'Full screen');
  fsb.onclick = () => full();
  // Sound, only on a video that has some (a narrated take): off and on, in one press. A silent one shows nothing.
  const snd = strip.querySelector('.pl-snd');
  if (snd) {
    const sndIcon = off => off
      ? '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6h2.5L8 3v10L4.5 10H2z" fill="currentColor"/><path d="M11 6l4 4M15 6l-4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'
      : '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6h2.5L8 3v10L4.5 10H2z" fill="currentColor"/><path d="M10.5 5.5a3.5 3.5 0 0 1 0 5M12.5 3.5a6.3 6.3 0 0 1 0 9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
    const heard = () => !!(video.mozHasAudio || (video.audioTracks && video.audioTracks.length) || video.webkitAudioDecodedByteCount > 0);
    const drawSnd = () => { snd.hidden = !heard(); snd.innerHTML = sndIcon(video.muted); snd.setAttribute('aria-label', video.muted ? 'Sound on' : 'Sound off'); };
    snd.onclick = () => { video.muted = !video.muted; drawSnd(); };
    for (const ev of ['loadeddata', 'playing', 'timeupdate', 'volumechange', 'emptied']) video.addEventListener(ev, drawSnd);
    drawSnd();
  }
  video.addEventListener('dblclick', () => full());
  host.addEventListener('pointermove', wake);
  const draw = () => {
    const p = playing();
    big.hidden = p;
    pp.innerHTML = icon(p); pp.setAttribute('aria-label', p ? 'Pause' : 'Play');
    if (video.duration) { const x = Math.min(100, video.currentTime / video.duration * 100) + '%'; strip.querySelector('.pl-done').style.width = x; strip.querySelector('.pl-head').style.left = x; }
    const words = `${clock(video.currentTime)} / ${clock(video.duration)}`;
    if (clockEl.textContent !== words) clockEl.textContent = words;
    const ms = video.currentTime * 1000; let cur = null; for (const y of steps()) if (y.t <= ms + 1) cur = y;
    const line = cur ? `${cur.n} · ${cur.intent || ''}` : '';
    if (now.textContent !== line) now.textContent = line;
    if (!p) { host.classList.remove('pl-idle'); clearTimeout(idle); } else if (isFull() && !idle) wake();
  };
  const marks = () => {
    const d = video.duration; if (!d) return;
    strip.querySelector('.pl-marks').innerHTML = steps().map(s => `<button type="button" class="pl-mark${s.result === 'fail' ? ' fail' : ''}" data-t="${s.t / 1000}" data-tip="${String(s.n).replace(/"/g, '')} · ${(s.intent || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}" aria-label="Step ${s.n}" style="left:${Math.min(100, s.t / 1000 / d * 100)}%"></button>`).join('');
  };
  const seekTo = t => { video.currentTime = Math.max(0, Math.min(video.duration || t, t)); draw(); if (o.onSeek) o.onSeek(); };
  // A mark jumps to its step; anywhere else on the timeline, to that moment.
  track.addEventListener('pointerdown', e => {
    const m = e.target.closest('.pl-mark');
    if (m) { seekTo(Number(m.dataset.t)); return; }
    if (!video.duration) return;
    const at = ev => { const r = track.getBoundingClientRect(); seekTo(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * video.duration); };
    at(e); track.setPointerCapture(e.pointerId);
    const mv = ev => at(ev);
    track.addEventListener('pointermove', mv);
    track.addEventListener('pointerup', () => track.removeEventListener('pointermove', mv), { once: true });
  });
  // A mark pressed with the mouse does not keep the focus, so Space goes on playing and pausing.
  track.addEventListener('click', e => { const m = e.target.closest('.pl-mark'); if (m && e.detail > 0) m.blur(); });
  // A step's number and name over its mark, kept inside the line at either end.
  track.addEventListener('mouseover', e => {
    const m = e.target.closest('.pl-mark'); if (!m) return;
    tip.textContent = m.dataset.tip; tip.hidden = false;
    const half = tip.offsetWidth / 2, x = m.offsetLeft + m.offsetWidth / 2;
    tip.style.left = Math.max(half, Math.min(track.clientWidth - half, x)) + 'px';
  });
  track.addEventListener('mouseout', e => { if (e.target.closest('.pl-mark')) tip.hidden = true; });
  big.onclick = () => toggle();
  pp.onclick = () => toggle();
  video.onclick = () => toggle();
  for (const ev of ['play', 'pause', 'timeupdate', 'seeked', 'durationchange']) video.addEventListener(ev, draw);
  video.addEventListener('loadedmetadata', () => { marks(); draw(); });
  if (video.readyState >= 1) marks();
  draw();
  return { draw, strip };
};
