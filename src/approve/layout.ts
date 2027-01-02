/**
 * The layout a person sees, checked in the page itself (1 Jan). Gleb was shown pages whose columns did not line up,
 * text squeezed to the left and marks that missed what they marked; these two checks find those, as sentences.
 * The layout gate test runs them on every page of the window; Screening's gate (gate.ts) runs them on every still it
 * takes, and an item with anything found is held back, "Looks off", until it is laid out again.
 */

/** Screening's rail: every stop's mark (pending, kept, retake, later, Send) centred on one line, the rail's line
    through that centre, and every name on one baseline, within half a pixel (2 Jan: a kept dot sat 2px above Send's,
    its name 4px above, and the line ran through Send's centre, not the kept one's). Run with the rail element. */
export const RAIL_FAULTS = String.raw`(rail) => {
  const out = [];
  const stops = [...rail.querySelectorAll('button')];
  if (!stops.length) return out;
  const r = rail.getBoundingClientRect(), ln = getComputedStyle(rail, '::before');
  const line = r.bottom - parseFloat(ln.bottom) - parseFloat(ln.height) / 2;
  const mid = (b) => (b.top + b.bottom) / 2;
  stops.forEach((b, i) => {
    const name = (b.querySelector('.nm') || b).textContent.trim() || 'stop ' + (i + 1);
    const d = b.querySelector('.dot');
    if (!d) { out.push('rail: ' + name + ' has no mark'); return; }
    const c = mid(d.getBoundingClientRect());
    if (Math.abs(c - line) > 0.5) out.push('rail: ' + name + '’s mark (' + (d.className.replace('dot', '').trim() || 'pending') + ') is ' + (line - c).toFixed(1) + 'px off the line');
  });
  const names = stops.map((b) => b.querySelector('.nm')).filter(Boolean).map((n) => n.getBoundingClientRect().bottom);
  if (names.length && Math.max(...names) - Math.min(...names) > 0.5) out.push('rail: the names are not on one baseline (' + names.map((y) => y.toFixed(1)).join(', ') + ')');
  return out;
}`;

/** What is wrong with the page's layout, as sentences; [] when nothing is. Run in the page: `(${LAYOUT_FAULTS})(kind)`.
    `kind`: wide (content on the header's column), narrow (one centred column), phone (neither), or auto: the phone
    below 600px, else narrow or wide by how much of the column the content takes. A page with no Retake header is
    only checked for what is wrong on any page: sideways scrolling, squeezed text, a mark off its mark. */
export const LAYOUT_FAULTS = String.raw`(kind) => {
  const out = [];
  const W = innerWidth, top = document.querySelector('.rt-top, header');
  if (kind === 'auto' && W < 600) kind = 'phone';
  if (document.documentElement.scrollWidth > W + 1) out.push('the page scrolls sideways: ' + document.documentElement.scrollWidth + 'px wide in a ' + W + 'px window');
  const ours = !!document.querySelector('.rt-top');
  const cs = top ? getComputedStyle(top) : null;
  const colL = cs ? parseFloat(cs.paddingLeft) : 0, colR = cs ? W - parseFloat(cs.paddingRight) : W;
  const skip = (e) => e.closest('.rt-top, nav.subnav, .rt-tabs, header, .rt-self, .place, dialog, [hidden], .rt-menu, .vd-view, .vd-share');
  const shown = (e) => { if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false; const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight * 3; };
  const boxy = (e) => { const st = getComputedStyle(e); return !e.children.length || /^(IMG|VIDEO|BUTTON|INPUT|TEXTAREA|SELECT)$/.test(e.tagName) || st.borderTopWidth !== '0px' || (st.backgroundColor !== 'rgba(0, 0, 0, 0)' && st.backgroundColor !== 'transparent'); };
  let L = Infinity, Rr = -Infinity;
  for (const e of document.body.querySelectorAll('*')) {
    if (!ours) break;
    if (skip(e) || !shown(e) || !boxy(e)) continue;
    // a mark, a picture inside a zoomed frame, a fill: drawn inside its picture, judged there
    if (e.closest('.rm-mark, .zoomer, .vd-frm, .slide, .stage .pair .appbody, .scursor')) continue;
    const r = e.getBoundingClientRect();
    if (r.width >= W - 2) continue;
    if (r.left < colL - 2 || r.right > colR + 2) out.push('pokes out of the column (' + Math.round(colL) + '–' + Math.round(colR) + '): ' + (e.className || e.tagName) + ' at ' + Math.round(r.left) + '–' + Math.round(r.right));
    L = Math.min(L, r.left); Rr = Math.max(Rr, r.right);
  }
  if (isFinite(L)) {
    if (kind === 'auto') kind = Rr - L < 0.85 * (colR - colL) ? 'narrow' : 'wide';
    if (kind === 'wide' && (Math.abs(L - colL) > 2 || Math.abs(Rr - colR) > 2)) out.push('not on the column: content ' + Math.round(L) + '–' + Math.round(Rr) + ', column ' + Math.round(colL) + '–' + Math.round(colR));
    if (kind === 'narrow' && W > 760 && Math.abs((L + Rr) / 2 - W / 2) > 2) out.push('narrow column not centred: ' + Math.round(L) + '–' + Math.round(Rr));
  }
  // squeezed text
  for (const e of document.body.querySelectorAll('p, h1, h2, li, dd')) {
    if (skip(e) || !shown(e) || e.closest('.rm-mark, .zoomer, .vd-frm, .slide')) continue;
    const t = (e.textContent || '').replace(/\s+/g, ' ').trim(); if (t.length < 60) continue;
    const st = getComputedStyle(e), lh = parseFloat(st.lineHeight) || parseFloat(st.fontSize) * 1.4, r = e.getBoundingClientRect();
    const lines = Math.max(1, Math.round(r.height / lh));
    const room = (e.parentElement || e).getBoundingClientRect().width;
    if (lines > 1 && t.length / lines < 35 && r.width < room * 0.6) out.push('squeezed: "' + t.slice(0, 40) + '…" ' + Math.round(t.length / lines) + ' characters a line');
    // a measure past about 70ch is hard to read
    if (lines > 1 && t.length / lines > 100) out.push('lines too long: "' + t.slice(0, 40) + '…" ' + Math.round(t.length / lines) + ' characters a line');
    // centred words in balanced lines: no last line left hanging short under the others
    if (lines > 1 && st.textAlign === 'center') {
      const rg = document.createRange(); rg.selectNodeContents(e);
      const rows = []; for (const q of rg.getClientRects()) { const k = Math.round(q.top); const x = rows.find((w) => Math.abs(w.top - k) < lh / 2); if (x) { x.l = Math.min(x.l, q.left); x.r = Math.max(x.r, q.right); } else rows.push({ top: k, l: q.left, r: q.right }); }
      rows.sort((p, q) => p.top - q.top);
      const widths = rows.map((w) => w.r - w.l), last = widths.at(-1), most = Math.max(...widths);
      if (rows.length > 1 && last < most * 0.4) out.push('centred words not balanced: "' + t.slice(0, 40) + '…" ends on a line ' + Math.round(last) + 'px wide under ' + Math.round(most));
    }
  }
  // the moves under a centred title sit centred too: a lone row of two or three buttons off to one side reads as lopsided
  const h1 = document.querySelector('h1');
  if (ours && h1 && shown(h1) && getComputedStyle(h1).textAlign === 'center') {
    for (const row of document.body.querySelectorAll('.actions, .vd-moves, .btns, .moves')) {
      if (skip(row) || !shown(row)) continue;
      const bs = [...row.querySelectorAll('button, a.rt-btn')].filter(shown);
      if (!bs.length || bs.length > 3) continue;
      const l = Math.min(...bs.map((b) => b.getBoundingClientRect().left)), r = Math.max(...bs.map((b) => b.getBoundingClientRect().right));
      const mid = (colL + colR) / 2;
      if (Math.abs((l + r) / 2 - mid) > 40) out.push('moves off centre under a centred title: ' + bs.map((b) => (b.textContent || '').trim()).join(' / ') + ' at ' + Math.round(l) + '–' + Math.round(r));
    }
  }
  // a label said twice: the same words in two labels or headings one above the other
  const labels = [...document.body.querySelectorAll('h1, h2, h3, .rt-label, .vd-part, legend')].filter((e) => !skip(e) && shown(e) && !e.closest('.rm-mark, .zoomer, .vd-frm, .slide'))
    .map((e) => ({ t: (e.textContent || '').replace(/[\[\]\s]+/g, ' ').trim().toLowerCase(), r: e.getBoundingClientRect() })).filter((x) => x.t.length > 2);
  for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++)
    if (labels[i].t === labels[j].t && Math.abs(labels[i].r.top - labels[j].r.top) < 120) out.push('said twice: "' + labels[i].t + '"');
  // dead gaps in the top of the page: between one block and the next below it
  const blocks = !ours ? [] : [...document.querySelectorAll('main > *, #app > *, #app > * > *, main > * > *')].filter((e) => !skip(e) && shown(e)).map((e) => e.getBoundingClientRect()).filter((r) => r.top < 700 && r.height > 4).sort((a, b) => a.top - b.top);
  for (let i = 1; i < blocks.length; i++) {
    const above = blocks.slice(0, i).reduce((m, r) => Math.max(m, r.bottom), -Infinity);
    const gap = blocks[i].top - above;
    if (gap > 80) out.push('a dead gap of ' + Math.round(gap) + 'px at y ' + Math.round(above));
  }
  // the rail
  const rail = document.querySelector('.place');
  if (rail && shown(rail) && rail.querySelectorAll('button').length <= 8) { const r = rail.getBoundingClientRect(); if (Math.abs((r.left + r.right) / 2 - (colL + colR) / 2) > 2) out.push('rail not centred: ' + Math.round(r.left) + '–' + Math.round(r.right)); }
  if (rail && shown(rail)) out.push(...(${RAIL_FAULTS})(rail));
  // change marks on one picture never overlap (2 Jan: four or five stacked on a card), and a test that was not
  // checked carries none: nothing was compared, so nothing changed
  const pics = new Set([...document.querySelectorAll('.rm-mark')].filter(shown).map((m) => m.parentElement));
  for (const host of pics) {
    const ms = [...host.children].filter((m) => m.classList.contains('rm-mark') && shown(m)).map((m) => m.getBoundingClientRect());
    for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
      const a = ms[i], b = ms[j];
      if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) out.push('two marks overlap in one picture (' + (host.closest('[data-journey]') ? host.closest('[data-journey]').dataset.journey : host.className) + ')');
    }
    if (ms.length > 2) out.push('more than two marks on one picture (' + ms.length + ')');
  }
  // one move a screen: at most one control carries the amber ring
  // (the ring is brand.css's peaking: a solid amber spread round a control, whatever the control's own class)
  const probe = document.createElement('i'); probe.style.color = 'var(--amber)'; document.body.appendChild(probe);
  const amber = getComputedStyle(probe).color; probe.remove();
  const rings = [...document.querySelectorAll('button, a, [role="button"], input[type="submit"]')].filter((e) => {
    const r = e.getBoundingClientRect(), bs = getComputedStyle(e).boxShadow;
    return shown(e) && r.top < innerHeight && r.bottom > 0 && bs !== 'none' && bs.split(/,(?![^(]*\))/).some((x) => x.includes(amber) && /0px 0px 0px [1-9]/.test(x));
  });
  if (rings.length > 1) out.push('more than one move ringed: ' + rings.map((e) => (e.textContent || '').trim().slice(0, 24)).join(', '));
  for (const c of document.querySelectorAll('[data-status="not-checked"]')) if ([...c.querySelectorAll('.rm-mark, .bx')].some(shown)) out.push('a mark on a test that was not checked: ' + (c.dataset.journey || ''));
  return out;
}`;

/** What is wrong with the page's change marks. */
export const MARK_FAULTS = String.raw`() => {
  const out = [];
  const cap = (document.getElementById('caption') || {}).textContent || '';
  for (const e of document.querySelectorAll('.rm-mark')) {
    const host = e.offsetParent; if (!host) continue;
    const r = e.getBoundingClientRect(), h = host.getBoundingClientRect(), st = getComputedStyle(e);
    if (r.left < h.left - 1 || r.right > h.right + 1 || r.top < h.top - 1 || r.bottom > h.bottom + 1) out.push('a mark outside its picture: ' + e.className);
    const pads = ['Top', 'Right', 'Bottom', 'Left'].map((k) => parseFloat(st['padding' + k]) || 0);
    // the same room on every side, within 1px: 4px clear inside the ring (its width on top), as it is drawn; less
    // only where the picture shows a tight parent round it (data-room, read off the picture), and then never past
    // that parent's edge
    const ring = parseFloat(st.getPropertyValue('--rm-w')) || 2, zoom = r.width / (e.offsetWidth || r.width);
    if (!e.classList.contains('gap')) {
      const room = (e.dataset.room || '').split(' ').map(Number).filter((n) => !Number.isNaN(n));
      const tight = room.length === 4 && Math.min(...room) - 1 < 4 + ring;
      if (Math.max(...pads) - Math.min(...pads) > 1) out.push('a mark with uneven room: ' + pads.map((p) => p.toFixed(1)).join(' '));
      if (tight) { const k = [0, 1, 2, 3].find((i) => pads[i] > room[i] - 0.5); if (k !== undefined) out.push('a ring crosses its parent\u2019s edge: ' + pads[k].toFixed(1) + 'px of room where ' + room[k] + ' fits'); }
      else if (Math.abs((pads[0] - ring) * zoom - 4) > 0.6) out.push('a mark without 4px clear on every side: ' + pads.map((p) => p.toFixed(1)).join(' '));
    }
    // its word: on a tag that is shown, or in the caption
    const word = e.dataset.word;
    if (word && !e.classList.contains('rm-quiet')) {
      const says = { Missing: 'missing', New: 'new', Fixed: 'works', Broke: 'broke', Changed: 'changed', Pressed: 'pressed' }[word] || word.toLowerCase();
      if (document.getElementById('caption') && !cap.toLowerCase().includes(says)) out.push('the caption does not say what "' + word + '" marks');
    }
  }
  // its outline meets no other line of text (the fix page knows each picture's lines)
  if (typeof V !== 'undefined' && V.steps) {
    for (const k of ['before', 'after']) {
      const marksEl = document.getElementById(k + 'Marks'); if (!marksEl) continue;
      const W = marksEl.clientWidth, H = marksEl.clientHeight, i = V.steps.findIndex((s) => s[k] && s[k].marks && s[k].marks.length);
      const d = i >= 0 ? V.steps[i][k] : null; if (!d || !d.texts) continue;
      for (const e of marksEl.querySelectorAll('.rm-mark:not(.gap)')) {
        const pc = (v) => (parseFloat(v) || 0) / 100, st = getComputedStyle(e);
        const T = { x: pc(e.style.left) * W, y: pc(e.style.top) * H, w: pc(e.style.width) * W, h: pc(e.style.height) * H };
        const P = { x: T.x - parseFloat(st.paddingLeft), y: T.y - parseFloat(st.paddingTop), w: T.w + parseFloat(st.paddingLeft) + parseFloat(st.paddingRight), h: T.h + parseFloat(st.paddingTop) + parseFloat(st.paddingBottom) };
        for (const t of d.texts) { const b = { x: t[0] * W, y: t[1] * H, w: t[2] * W, h: t[3] * H };
          const inT = b.x >= T.x - 1 && b.y >= T.y - 1 && b.x + b.w <= T.x + T.w + 1 && b.y + b.h <= T.y + T.h + 1;
          const meets = b.x < P.x + P.w && b.x + b.w > P.x && b.y < P.y + P.h && b.y + b.h > P.y;
          if (meets && !inT) out.push('a mark\u2019s outline meets a line of text it does not mark'); }
      }
    }
  }
  return out;
}`;
