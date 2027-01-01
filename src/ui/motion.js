/* Retake's motion: how a demonstrated interaction moves, in one place.
 *
 * Every surface that shows a person what a run did (the Fix review, Watch's replay, Vandal's ledger) moves
 * the same way, taken from the practice exercises Gleb picked (30 Dec 2026: "I actually prefer this version
 * to what we currently have"). The arrow glides from where it is to what the step touched, settles, presses
 * (it dips and a thin ring opens out), and the control it pressed is outlined a beat after the press begins.
 * Two windows share one arrow until the seam between them, where it splits into one per window. When a value
 * is read, the arrow moves just below or beside it and holds so it can be read. A screen that changes fades
 * its old content out over the new one, ready underneath; nothing around it moves.
 *
 * These are presentation timings only: they never change what a run did, in what order, or how fast the
 * checks themselves went. Footage that already has its pointer drawn in gets no second one from here.
 *
 * A surface uses it, never copies it: `RetakeMotion.stage(layer)` gives arrows over a positioned layer with
 * press, read, rest, pause, resume and cancel; `RetakeMotion.swap` and `RetakeMotion.ghost` change a picture
 * or a part of the page. With reduced motion everything lands in its final state: no travel, ring or fade.
 *
 * A plain script with no imports, so the window loads it as /motion.js and an exported review inlines it.
 */
(function (root) {
  'use strict';

  /** Every timing, easing and size of the motion, in milliseconds and CSS pixels. Nothing else holds a number. */
  const T = Object.freeze({
    /** The arrow's glide from wherever it is to the target. */
    glide: 650, glideEase: 'cubic-bezier(.3,.7,.2,1)',
    /** How long it rests on the target before pressing. */
    settle: 135,
    /** The press: the arrow dips to 84% at 35% of the way, anchored at its tip. */
    press: 340, pressScale: 0.84, pressOrigin: '12% 8%',
    /** The ring that opens from the tip as it presses: thin, amber, gone in a little over half a second. */
    ring: 550, ringSize: 32, ringStroke: 2, ringColor: '#dda547', ringFrom: 0.3, ringTo: 1.15, ringOpacity: 0.9,
    /** The pressed control is outlined this long after the press begins, and the next state follows this long after. */
    outlineAfter: 245, nextAfter: 145,
    /** An arrow coming in for one window: from up and to the left of the target, after a short beat. */
    enter: Object.freeze([-96, -55]), enterHold: 160,
    /** Split Click: one arrow holds, glides to the seam between the windows, splits there, and both go on. */
    splitFrom: Object.freeze([-28, -72]), splitHold: 120, splitGlide: 510, splitAfter: 85,
    /** Reading a value: the arrow moves just below or beside it and holds long enough to read it. */
    read: 500, readHold: 460,
    /** A part of the screen changing: the old content fades out over the new, ready underneath. */
    fade: Object.freeze({ tabs: 210, versions: 255, ledger: 245, frames: 230 }),
    fadeEase: 'cubic-bezier(.35,0,.25,1)', framesEase: 'ease',
    /** When the panel's height changes with it, it eases over the fade and a little more. */
    heightExtra: 55, heightEase: 'cubic-bezier(.32,0,.22,1)',
    /** The arrow appearing and leaving. */
    show: 180, hide: 180,
    /** When the demonstration ends, the arrows fade this long after; the last result stays. */
    hideAfter: 1500,
    /** With reduced motion a moving beat is at most this long, so the order still reads; reading holds stay. */
    reducedBeat: 95,
    /** What a step did besides a press, said near the top of its window so nothing jumps in silence: in, held, out. */
    say: Object.freeze({ in: 180, hold: 1600, out: 220 }),
    /** A reload: the page dips under a light veil that clears as the new page arrives. */
    dip: 420, dipShade: 'rgba(21,21,18,.2)',
    /** Where the words sit: at the top centre of their window, this far down. A reload is pressed there too, on
        Retake's own small "Refresh" pill, which then says "Refreshed": never on the app's own controls. */
    sayTop: 10,
    /** Typing: one key after another, never longer than keyMax for the whole value; the arrow parks beside the field. */
    key: 42, keyMax: 1300, park: 8,
    /** Where it broke, beside the amber of where to look. */
    brokeColor: '#b5432f',
    /** Retake's one highlight: four amber corner brackets, like a camera's focus frame, that lock onto what to look
        at: in from this far outside, over this long, on the glide's curve. Corners this long, at most a third of a side. */
    focus: Object.freeze({ from: 8, ms: 160, corner: 12, stroke: 2 }),
    /** How a change is marked on a picture (a question to Gleb, 1 Jan): the focus brackets as they are, or one of four
        others, minimal to maximal. One switch for every change mark (.rm-mark); ?mark= or localStorage retake.mark try one. */
    mark: 'brackets',
    /** The arrow's width: desktop, at 740 px and below, at 370 px and below. */
    arrow: Object.freeze({ wide: 26, narrow: 22, phone: 21 }),
    breakpoints: Object.freeze({ narrow: 740, phone: 370 }),
    /** Where the tip of assets/cursor-arrow.png is, from its top left corner. */
    hotspot: Object.freeze([3, 2]),
  });

  const CANCEL = 'retake-motion:cancel';
  const px = (n) => `${n}px`;

  /** The change mark in use: ?mark= or localStorage["retake.mark"] to try one, else T.mark. */
  const MARKS = ['brackets', 'outline', 'outline-tag', 'spotlight'];
  function markStyle() {
    try {
      const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('mark') : null;
      if (q && MARKS.includes(q)) return q;
      const l = typeof localStorage !== 'undefined' ? localStorage.getItem('retake.mark') : null;
      if (l && MARKS.includes(l)) return l;
    } catch (e) { /* no page */ }
    return T.mark;
  }
  /** A change mark's look, minimal to maximal: an outline (its word in the caption), the outline with its word on a
      tag, or a spotlight (the rest of the screenshot under a 55% veil, the change lit). Green where it is new or
      fixed, red where it broke or is missing, amber for look here. Its room, corners and tag are set by placeMark. */
  function markCss(m) {
    if (m === 'brackets') return '';
    const tag = 'content:attr(data-word);left:var(--tx,0);top:var(--ty,-22px);padding:2px 8px;border-radius:5px;background:var(--rm-c);color:var(--rm-tag-ink);font:650 11px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;letter-spacing:.01em;white-space:nowrap;box-shadow:0 1px 3px rgba(0,0,0,.25);transform:scale(var(--rm-s,1));transform-origin:0 0';
    return '.rm-focus.rm-mark{background-image:none!important;animation:none!important;margin:-6px;padding:6px;border-radius:var(--rm-r,8px);--rm-tag-ink:#151512;box-shadow:inset 0 0 0 var(--rm-w,2px) var(--rm-c)}'
      + '.rm-focus.rm-mark.broke,.rm-focus.rm-mark.pass,.rm-focus.rm-mark.fail{--rm-tag-ink:#fff}'
      + '.bracket.rm-mark.main{background-color:transparent}'
      // a row that is missing: a dashed place at a row's height, the rows pushed apart round it, its word in the middle
      + '.rm-focus.rm-mark.gap{margin:0;padding:0;box-shadow:none;border:calc(1.5px * var(--rm-s,1)) dashed var(--rm-c)!important;background-color:color-mix(in srgb,var(--rm-c) 7%,transparent)!important}'
      + '.rm-mark::after{position:absolute;pointer-events:none}'
      + (m === 'outline' ? '.rm-mark::after{display:none}' : `.rm-mark::after{${tag}}.rm-mark:not([data-word])::after,.rm-mark[data-word=""]::after,.rm-mark[data-tag="off"]::after,.rm-mark.rm-quiet::after{display:none}`)

      + (m === 'spotlight' ? '.rm-focus.rm-mark:not(.rm-quiet):not(.gap){box-shadow:inset 0 0 0 1.5px var(--rm-c),0 0 0 9999px rgba(10,10,8,.4)}.rm-focus.rm-mark.gap{box-shadow:0 0 0 9999px rgba(10,10,8,.4)}' : '');
  }

  /** The look of the arrows, the ring, the outline and a fading part, from T. */
  function css() {
    const ring = T.ringSize;
    return `
.scursor{position:absolute;left:0;top:0;width:${px(T.arrow.wide)};z-index:8;pointer-events:none!important;opacity:0;transform:translate(${px(-T.hotspot[0])},${px(-T.hotspot[1])});transition:opacity ${T.hide}ms ease}
.scursor.on{opacity:1;transition:opacity ${T.show}ms ease}
.scursor img{display:block;width:100%;height:auto;pointer-events:none;filter:drop-shadow(0 1px 1.5px rgba(21,21,18,.2))}
.scursor .ripple{position:absolute;left:${px(T.hotspot[0])};top:${px(T.hotspot[1])};width:${px(ring)};height:${px(ring)};box-sizing:border-box;border-radius:50%;border:${px(T.ringStroke)} solid ${T.ringColor};transform:translate(-50%,-50%) scale(${T.ringFrom});opacity:0;z-index:-1;pointer-events:none}
.scursor.click img{animation:rm-down ${T.press}ms ease;transform-origin:${T.pressOrigin}}
.scursor.click .ripple{animation:rm-ring ${T.ring}ms ease-out}
@keyframes rm-down{0%,100%{transform:scale(1)}35%{transform:scale(${T.pressScale})}}
@keyframes rm-ring{0%{opacity:${T.ringOpacity};transform:translate(-50%,-50%) scale(${T.ringFrom})}100%{opacity:0;transform:translate(-50%,-50%) scale(${T.ringTo})}}
.rm-held .scursor img,.rm-held .scursor .ripple{animation-play-state:paused}
.acted{position:absolute;pointer-events:none;z-index:4}
.acted,.rm-focus{--rm-c:${T.ringColor};--rm-k:min(${T.focus.corner}px,34%);--rm-t:${T.focus.stroke}px;pointer-events:none;box-sizing:content-box;border:0!important;border-radius:0;background-image:linear-gradient(var(--rm-c),var(--rm-c)),linear-gradient(var(--rm-c),var(--rm-c)),linear-gradient(var(--rm-c),var(--rm-c)),linear-gradient(var(--rm-c),var(--rm-c)),linear-gradient(var(--rm-c),var(--rm-c)),linear-gradient(var(--rm-c),var(--rm-c)),linear-gradient(var(--rm-c),var(--rm-c)),linear-gradient(var(--rm-c),var(--rm-c));background-repeat:no-repeat;background-size:var(--rm-k) var(--rm-t),var(--rm-t) var(--rm-k),var(--rm-k) var(--rm-t),var(--rm-t) var(--rm-k),var(--rm-k) var(--rm-t),var(--rm-t) var(--rm-k),var(--rm-k) var(--rm-t),var(--rm-t) var(--rm-k);background-position:0 0,0 0,100% 0,100% 0,100% 100%,100% 100%,0 100%,0 100%;animation:rm-focus ${T.focus.ms}ms ${T.glideEase} backwards}
.acted.broke,.rm-focus.broke{--rm-c:${T.brokeColor}}
.rm-focus.small{--rm-k:min(6px,34%);--rm-t:1.5px}${markCss(markStyle())}
@keyframes rm-focus{from{margin:-${T.focus.from}px;padding:${T.focus.from}px;opacity:0}to{margin:0;padding:0;opacity:1}}
.rm-say{position:absolute;z-index:7;display:flex;align-items:center;gap:6px;padding:6px 12px 6px 9px;border-radius:999px;background:rgba(29,28,26,.92);color:#fff;font:600 12.5px/1.2 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;letter-spacing:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 2px 10px rgba(0,0,0,.2);pointer-events:none;transform:translate(-50%,-3px);opacity:0;transition:opacity ${T.say.out}ms ease,transform ${T.say.out}ms ease}
.rm-say.cue{pointer-events:none}.rm-say.pressed{box-shadow:0 0 0 2px ${T.ringColor},0 0 0 5px rgba(221,165,71,.18),0 2px 10px rgba(0,0,0,.2)}.rm-say.on{opacity:1;transform:translate(-50%,0);transition:opacity ${T.say.in}ms ease,transform ${T.say.in}ms ease}
.rm-say svg{flex:none;width:14px;height:14px;color:${T.ringColor}}.rm-say span{overflow:hidden;text-overflow:ellipsis}
.rm-dip{position:absolute;z-index:6;background:${T.dipShade};pointer-events:none}
.rm-typed{position:absolute;z-index:5;box-sizing:border-box;display:flex;align-items:center;padding:0 7px;overflow:hidden;white-space:pre;background:#fff;color:#1D1C1A;border-radius:4px;font:500 13px/1 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;pointer-events:none}
.rm-typed b{display:inline-block;width:1.5px;height:1.05em;margin-left:1px;background:#1D1C1A;font-weight:inherit}
.rm-host{position:relative}
.rm-fadeout{position:absolute!important;left:0;right:0;top:0;z-index:5;margin:0!important;overflow:hidden;pointer-events:none!important}
@media(max-width:${px(T.breakpoints.narrow)}){.scursor{width:${px(T.arrow.narrow)}}}
@media(max-width:${px(T.breakpoints.phone)}){.scursor{width:${px(T.arrow.phone)}}}
@media(prefers-reduced-motion:reduce){.acted,.rm-focus{animation:none!important}.rm-say,.rm-say.on{transition:none!important}.rm-dip{display:none}.scursor,.scursor.on{transition:none!important}.scursor img,.scursor .ripple{animation:none!important}.scursor .ripple{opacity:0!important}}
`;
  }

  /** The look, once per document. */
  function install(doc) {
    doc = doc || (typeof document !== 'undefined' ? document : null);
    if (!doc || doc.getElementById('retake-motion')) return;
    const s = doc.createElement('style');
    s.id = 'retake-motion';
    s.textContent = css();
    (doc.head || doc.documentElement).appendChild(s);
  }

  function reduced() {
    try { return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }

  const api = { T, CANCEL, css, install, reduced, markStyle, placeMark, stage, ghost, swap, rectIn, glyph, arrow: '/cursor-arrow.png' };

  /** The small drawings beside what a step did: a reload, a new page, back, a new tab (24 × 24, stroked). */
  const GLYPH = { reload: 'M20 11a8 8 0 1 0-2.34 5.66M20 4v7h-7', nav: 'M5 12h14M13 6l6 6-6 6', back: 'M19 12H5M11 6l-6 6 6 6', tab: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5' };
  function glyph(kind) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + (GLYPH[kind] || GLYPH.nav) + '"/></svg>';
  }

  /** One arrow: the drawn arrow (assets/cursor-arrow.png) and its press ring. */
  function arrowEl(doc, id) {
    const c = doc.createElement('span');
    c.className = 'scursor';
    if (id) c.id = id;
    c.setAttribute('aria-hidden', 'true');
    const img = doc.createElement('img');
    img.alt = '';
    img.src = api.arrow;
    const ring = doc.createElement('i');
    ring.className = 'ripple';
    c.append(img, ring);
    return c;
  }

  /** An element's box in a layer's own coordinates, through any frame it sits in. */
  /** Places a change mark on its picture (1 Jan): even room round its target (6px on a laptop, 4 on a phone), less on
      any side within reach of other content, never under 2px, never across its picture's edge; corners rounded to
      suit; its word on a tag centred on its top edge, lifted into the gap above, else at an outside top corner, else
      handed back for the caption. Nothing is put where the picture has text: `texts` (its text boxes, as shares) where
      they are known, and always the picture itself (`img`): a place is free only where its pixels are plain. */
  function placeMark(el, o) {
    o = o || {};
    const style = markStyle();
    const word = el.dataset.word || '';
    if (style === 'brackets') return '';
    const box = el.offsetParent || el.parentElement;
    const W = box ? box.clientWidth : 0, H = box ? box.clientHeight : 0;
    // Drawn inside a zoomed layer (the fix page's camera): sizes are given as they should look on the screen.
    const S = o.scale && o.scale > 0 ? o.scale : 1;
    if (!W || !H || (o.img && !(o.img.complete && o.img.naturalWidth))) {
      // Not drawn yet: placed once it is, and a word with no room then told (onLost) for the caption.
      if ((o.tries || 0) < 40) setTimeout(() => { const w = placeMark(el, { ...o, tries: (o.tries || 0) + 1 }); if (w && o.onLost) o.onLost(w); }, 100);
      return '';
    }
    const pc = (v) => (parseFloat(v) || 0) / 100;
    const T = { x: pc(el.style.left) * W, y: pc(el.style.top) * H, w: pc(el.style.width) * W, h: pc(el.style.height) * H };
    const meets = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    const over = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    const texts = (o.texts || []).map((t) => ({ x: t[0] * W, y: t[1] * H, w: t[2] * W, h: t[3] * H }))
      .filter((t) => t.w > 0 && t.h > 0 && over(t, T) < 0.5 * t.w * t.h);
    // The picture's own pixels, at the size it is shown: a place is plain when its brightness barely varies.
    let px = null;
    if (o.img) {
      try {
        const c = document.createElement('canvas'); c.width = Math.round(W); c.height = Math.round(H);
        const g = c.getContext('2d', { willReadFrequently: true });
        // A picture shown zoomed in its frame (a phone's close-up): read it as it is shown.
        if (o.view) g.setTransform(o.view.f, 0, 0, o.view.f, o.view.tx * c.width, o.view.ty * c.height);
        g.drawImage(o.img, 0, 0, c.width, c.height);
        px = g.getImageData(0, 0, c.width, c.height).data;
      } catch (e) { px = null; }
    }
    // Plain: no more than one line of pixels with contrast in it (a row's divider or a card's edge is a line; text is
    // many lines of them).
    const plain = (r) => {
      if (!px) return true;
      const x0 = Math.max(0, Math.floor(r.x)), y0 = Math.max(0, Math.floor(r.y)), x1 = Math.min(Math.round(W) - 1, Math.ceil(r.x + r.w)), y1 = Math.min(Math.round(H) - 1, Math.ceil(r.y + r.h));
      // a line of pixels with contrast is a divider (plain) when its odd pixels run most of the way across, else text
      const n = x1 - x0 + 1;
      for (let y = y0; y <= y1; y++) {
        const ls = [];
        for (let x = x0; x <= x1; x++) { const i = (y * Math.round(W) + x) * 4; ls.push(0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]); }
        const sorted = [...ls].sort((p, q) => p - q), mid = sorted[sorted.length >> 1];
        const odd = ls.filter((l) => Math.abs(l - mid) >= 14).length;
        if (odd && odd < 0.7 * n) return false;
      }
      return true;
    };
    // Within the picture, and within the part of it that shows (a close-up shows only some of it).
    const V0 = o.visible || { x: 0, y: 0, w: W, h: H };
    const inside = (r) => r.x >= Math.max(0, V0.x) && r.y >= Math.max(0, V0.y) && r.x + r.w <= Math.min(W, V0.x + V0.w) && r.y + r.h <= Math.min(H, V0.y + V0.h);
    // free: in the picture, 4px clear of any line of text, and plain underneath
    const near = (r) => ({ x: r.x - clear, y: r.y - clear, w: r.w + 2 * clear, h: r.h + 2 * clear });
    const free = (r) => inside(r) && !texts.some((t) => meets(near(r), t)) && plain(r);
    const gap = el.classList.contains('gap');
    const want = 4 / S, least = 2 / S, clear = 4 / S;
    const room = { t: want, r: want, b: want, l: want };
    if (gap) room.t = room.r = room.b = room.l = 0;
    // even: the same room on every side, outward, whatever is next to it (clipped only by the picture)
    else if (o.even) room.t = room.r = room.b = room.l = want;
    else {
      // Each side: the strip it would add, and 4px beyond it, must be plain and in the picture; else less, down to 2px.
      const strip = { t: (d) => ({ x: T.x - d, y: T.y - d - clear, w: T.w + 2 * d, h: d + clear }), b: (d) => ({ x: T.x - d, y: T.y + T.h, w: T.w + 2 * d, h: d + clear }),
        l: (d) => ({ x: T.x - d - clear, y: T.y, w: d + clear, h: T.h }), r: (d) => ({ x: T.x + T.w, y: T.y, w: d + clear, h: T.h }) };
      // At its container's edge (a row as wide as its card) a side gets no room, so the outline stays inside the card.
      for (const k of ['t', 'r', 'b', 'l']) { let d = want; while (d > least && !free(strip[k](d))) d -= 1 / S; room[k] = Math.max(least, d); if ((k === 'l' || k === 'r') && room[k] <= least && !free(strip[k](least))) room[k] = 0; }
      // Never out of its card (the list the row is in): no more room on a side than there is to the card's edge.
      if (o.clamp) { const c = o.clamp; room.t = Math.max(0, Math.min(room.t, T.y - c.y)); room.l = Math.max(0, Math.min(room.l, T.x - c.x)); room.r = Math.max(0, Math.min(room.r, c.x + c.w - (T.x + T.w))); room.b = Math.max(0, Math.min(room.b, c.y + c.h - (T.y + T.h))); }
    }
    el.style.margin = `-${room.t}px -${room.r}px -${room.b}px -${room.l}px`;
    el.style.padding = `${room.t}px ${room.r}px ${room.b}px ${room.l}px`;
    // Its corners: the target's own radius and the room round it (a square row gets 4px), when the page said it.
    const rr = o.radius !== undefined ? o.radius / S + Math.min(room.t, room.l) : Math.min(10 / S, Math.min(room.t, room.l) + 4 / S);
    el.style.setProperty('--rm-r', `${Math.max(2 / S, Math.min(rr, (T.h + room.t + room.b) / 2))}px`);
    el.style.setProperty('--rm-w', `${(innerWidth < 600 ? 1.5 : 2) / S}px`);
    el.style.setProperty('--rm-s', String(1 / S));
    el.dataset.tag = '';
    if (!word || el.classList.contains('rm-quiet')) return '';
    if (style === 'outline') return word;
    // the app already says it (its own "New" on the row): the outline, no tag
    if (el.dataset.says === '1') { el.dataset.tag = 'off'; return ''; }
    const P = { x: T.x - room.l, y: T.y - room.t, w: T.w + room.l + room.r, h: T.h + room.t + room.b };
    // The tag on the outline's top edge, straddling the line, 12px in from its left corner; where that would cover
    // text, lifted above the edge, still touching the line; where that would too, the word goes in the caption.
    const tw = Math.round(word.length * 6.8 + 18) / S, th = 19 / S, x0 = P.x + 12 / S;
    // (12px in first; if text is there, further along the same edge, the first place it covers none)
    const xs = []; for (let x = x0; x <= P.x + P.w - tw - 12 / S; x += 8 / S) xs.push(x);
    const spots = [...xs.map((x) => ({ x, y: P.y - th / 2, w: tw, h: th })), ...xs.map((x) => ({ x, y: P.y - th, w: tw, h: th }))];
    const at = spots.find((r) => free(r));
    if (at) { el.style.setProperty('--tx', `${at.x - P.x}px`); el.style.setProperty('--ty', `${at.y - P.y}px`); return ''; }
    el.dataset.tag = 'off'; return word;
  }

  function rectIn(layer, el) {
    const r = el.getBoundingClientRect(), L = layer.getBoundingClientRect();
    let x = { left: r.left, top: r.top, width: r.width, height: r.height };
    const fr = el.ownerDocument !== layer.ownerDocument && el.ownerDocument.defaultView ? el.ownerDocument.defaultView.frameElement : null;
    if (fr) { const f = fr.getBoundingClientRect(), s = fr.offsetWidth ? f.width / fr.offsetWidth : 1; x = { left: f.left + r.left * s, top: f.top + r.top * s, width: r.width * s, height: r.height * s }; }
    return { left: x.left - L.left - layer.clientLeft, top: x.top - L.top - layer.clientTop, width: x.width, height: x.height };
  }

  /**
   * Arrows over one layer (a positioned element the pictures sit in), and the clock they move on.
   * `o.single`: the one arrow that comes in (made if not given); `o.sides`: one arrow per window, for Split Click.
   * Points are { left, top } in the layer's pixels, where the tip goes.
   */
  function stage(layer, o) {
    o = o || {};
    const doc = layer.ownerDocument;
    install(doc);
    const made = (id) => { const c = arrowEl(doc, id); layer.appendChild(c); return c; };
    const single = o.single || made();
    const sides = (o.sides || []).slice();
    let seq = 0, held = false, resumes = [], travels = [], later = null;
    /** What a stage draws for a moment (words, the reload control, a dip, typed text): gone on cancel or clear. */
    const passing = new Set();
    const drawn = (cls, box) => {
      const e = doc.createElement('span');
      e.className = cls;
      e.setAttribute('aria-hidden', 'true');
      if (box) Object.assign(e.style, { left: px(box.left), top: px(box.top), width: px(box.width), height: px(box.height) });
      layer.appendChild(e);
      passing.add(e);
      return e;
    };
    const drop = (e) => { passing.delete(e); e.remove(); };
    /** Retake's pill of words at the top centre of a window: { box, kind, words }. */
    const pill = (x) => {
      const e = drawn('rm-say');
      e.innerHTML = glyph(x.kind) + '<span></span>';
      e.lastChild.textContent = x.words;
      Object.assign(e.style, { left: px(x.box.left + x.box.width / 2), top: px(x.box.top + T.sayTop), maxWidth: px(Math.max(80, x.box.width - 24)) });
      return e;
    };
    /** Words shown: held to be read, then gone, on the motion's clock; resolves once they can be read. */
    const heard = async (shown, t) => {
      if (!shown.length) return;
      const gone = () => { for (const e of shown) { e.classList.remove('on'); setTimeout(() => drop(e), reduced() ? 0 : T.say.out + 40); } };
      wait(T.say.in + T.say.hold, t, { hold: true }).then(gone, () => {});
      await wait(T.say.in + T.readHold, t, { hold: true });
    };
    const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const isOn = (c) => c.classList.contains('on');
    const at = (c) => ({ left: parseFloat(c.style.left) || 0, top: parseFloat(c.style.top) || 0 });
    const show = (c) => c.classList.add('on');
    const off = (c) => c.classList.remove('on', 'click', 'resting');
    const arrowFor = (x) => (x.side == null ? single : sides[x.side]);

    function ensure(t) { if (t !== seq) throw CANCEL; }
    /** A pause-aware wait on the motion's own clock. A moving beat shrinks with reduced motion; a reading hold (`hold`) never does. */
    async function wait(ms, t, w) {
      ensure(t);
      let left = reduced() && !(w && w.hold) ? Math.min(ms, T.reducedBeat) : ms;
      while (left > 0) {
        if (held) await new Promise((r) => resumes.push(r));
        ensure(t);
        const a = now();
        await sleep(Math.min(38, left));
        ensure(t);
        if (!held) left -= Math.max(1, now() - a);
      }
      if (held) await new Promise((r) => resumes.push(r));
      ensure(t);
    }
    /** An animation that pauses, resumes and is cancelled with the arrows. */
    function track(a) {
      travels.push(a);
      const done = () => { travels = travels.filter((x) => x !== a); };
      a.addEventListener('finish', done);
      a.addEventListener('cancel', done);
      if (held) a.pause();
      return a;
    }
    /** Without its fade (`now`): where an arrow takes over from one drawn in the footage, at the same place. */
    function instantly(c, f) { c.style.transition = 'none'; f(); void c.offsetWidth; requestAnimationFrame(() => { c.style.transition = ''; }); }
    function put(c, p, po) {
      const go = () => { c.style.left = px(p.left); c.style.top = px(p.top); show(c); };
      if (po && po.now) instantly(c, go); else go();
    }
    async function glide(c, p, t, ms) {
      ensure(t);
      ms = ms == null ? T.glide : ms;
      const from = at(c), was = isOn(c);
      put(c, p);
      if (was && !reduced() && typeof c.animate === 'function') track(c.animate([{ left: px(from.left), top: px(from.top) }, { left: px(p.left), top: px(p.top) }], { duration: ms, easing: T.glideEase }));
      await wait(ms, t);
    }
    function ring(c) { c.classList.remove('click'); void c.offsetWidth; c.classList.add('click'); }
    function hide(ho) { for (const c of [single, ...sides]) { if (ho && ho.now) instantly(c, () => off(c)); else off(c); } }

    const S = {
      T, single, sides, ring, put, hide, glide, wait, track,
      /** A new demonstration: whatever was playing stops, and this one's token is returned. An arrow resting
          by its first control stays where it is; `keep` keeps every arrow where it is, to glide on from there. */
      begin(bo) {
        const r = single.classList.contains('resting') ? at(single) : null;
        S.cancel(bo);
        if (r && !(bo && bo.keep)) put(single, r);
        return seq;
      },
      /** Whether a demonstration is still the current one. */
      alive: (t) => t === seq,
      held: () => held,
      /** Pause: both arrows stop where they are, mid-glide or mid-press, and every wait stands still. */
      pause() {
        if (held) return;
        held = true;
        layer.classList.add('rm-held');
        // Held at this very moment, not at the next frame: resume goes on from exactly here.
        for (const a of travels) if (a.playState === 'running') { a.pause(); try { a.currentTime = a.currentTime; } catch (e) { /* held at the next frame */ } }
      },
      /** Resume from exactly where it paused. */
      resume() {
        if (!held) return;
        held = false;
        layer.classList.remove('rm-held');
        for (const a of travels) if (a.playState === 'paused') a.play();
        resumes.splice(0).forEach((f) => f());
      },
      /** Stop: a step chosen, a restart or a replay. Nothing stale goes on moving. */
      cancel(co) {
        seq++;
        held = false;
        layer.classList.remove('rm-held');
        clearTimeout(later);
        for (const a of travels.slice()) a.cancel();
        travels = [];
        resumes.splice(0).forEach((f) => f());
        for (const e of Array.from(passing)) drop(e);
        if (co && co.keep) for (const c of [single, ...sides]) c.classList.remove('click', 'resting');
        else hide();
      },
      /** Fade the arrows out a moment after the end; the last result stays as it is. */
      hideLater(t, ms) { clearTimeout(later); later = setTimeout(() => { if (t === seq && !held) hide(); }, ms == null ? T.hideAfter : ms); },
      /** Before Play: the arrow at rest near the control it will press first. It does not move until Play. */
      rest(p) {
        clearTimeout(later);
        for (const c of sides) off(c);
        put(single, p);
        single.classList.add('resting');
      },
      /** Where a resting arrow sits by a control's box: its lower right, never past the layer's edge. */
      restBy(b) {
        const W = layer.clientWidth, H = layer.clientHeight;
        return { left: Math.min(W - 27, b.left + b.width * 0.85), top: Math.min(H - 38, b.top + b.height * 0.8) };
      },
      /** Where the arrows split: in the gap between two windows (side by side or stacked), level with the targets. */
      seam(a, b, pts) {
        const A = rectIn(layer, a), B = rectIn(layer, b);
        const mid = (k) => pts.reduce((s, p) => s + p[k], 0) / pts.length;
        return B.left >= A.left + A.width - 2 ? { left: (A.left + A.width + B.left) / 2, top: mid('top') } : { left: mid('left'), top: (A.top + A.height + B.top) / 2 };
      },
      /**
       * Press: `targets` are [{ at: point, side?, click? }], one per window that did the same thing. One target
       * comes in on one arrow; two split from one at `o.seam`. Each glides, settles and presses; the control is
       * outlined (`o.outline`) after the press begins, and the next state follows. No click, no press: a choice
       * from a list is outlined where it was made, with no ring.
       */
      async press(targets, t, po) {
        po = po || {};
        ensure(t);
        clearTimeout(later);
        const arrows = targets.map(arrowFor), pts = targets.map((x) => x.at);
        if (arrows.length > 1 && !arrows.every(isOn)) {
          const seam = po.seam || { left: pts.reduce((s, p) => s + p.left, 0) / pts.length, top: pts.reduce((s, p) => s + p.top, 0) / pts.length };
          const lead = isOn(single) ? null : arrows.find(isOn);
          if (!isOn(single)) put(single, lead ? at(lead) : { left: seam.left + T.splitFrom[0], top: Math.max(22, seam.top + T.splitFrom[1]) });
          single.classList.remove('resting');
          for (const c of sides) off(c);
          await wait(T.splitHold, t);
          await glide(single, seam, t, T.splitGlide);
          for (const c of arrows) put(c, seam);
          off(single);
          await wait(T.splitAfter, t);
        } else if (arrows.length === 1 && !isOn(arrows[0])) {
          if (isOn(single) && arrows[0] !== single) { put(arrows[0], at(single)); off(single); }
          else { put(arrows[0], { left: Math.max(16, pts[0].left + T.enter[0]), top: Math.max(26, pts[0].top + T.enter[1]) }); await wait(T.enterHold, t); }
        }
        single.classList.remove('resting');
        await Promise.all(arrows.map((c, i) => glide(c, pts[i], t)));
        await wait(T.settle, t);
        const clicks = arrows.filter((c, i) => targets[i].click !== false);
        if (clicks.length) {
          clicks.forEach(ring);
          await wait(T.outlineAfter, t);
          if (po.outline) po.outline();
          await wait(T.nextAfter, t);
        } else if (po.outline) po.outline();
      },
      /** A second press where the arrows already are (a double tap): the ring again, at the recorded gap. */
      async again(sideList, t, gap) {
        await wait(gap, t);
        for (const c of (sideList || [single]).map((s) => (s == null ? single : sides[s]))) if (isOn(c)) ring(c);
      },
      /**
       * Read: each arrow that is showing moves just below and to the right of the value's box, `targets`
       * [{ box, side? }], and holds long enough to read it. An arrow not on screen is not brought in to read.
       */
      async read(targets, t, ro) {
        ro = ro || {};
        const H = layer.clientHeight;
        const moves = targets.filter((x) => x.box && isOn(arrowFor(x))).map((x) => {
          const b = x.box;
          return glide(arrowFor(x), { left: Math.max(14, b.left + b.width - 9), top: Math.min(H - 34, b.top + b.height + 4) }, t, T.read);
        });
        if (!moves.length) return;
        await Promise.all(moves);
        await wait(ro.hold == null ? T.readHold : ro.hold, t, { hold: true });
      },
      /** A fade on this stage's clock: paused and cancelled with the arrows. */
      /**
       * Say what a step did besides a press, near the top of each window it happened in: `items`
       * [{ box (the window's picture, in the layer's pixels), kind: reload | nav | back | tab, words }]. The words
       * come in, are read, and leave on the motion's clock; resolves once they can be read.
       */
      async say(items, t) {
        ensure(t);
        const shown = items.filter((x) => x && x.box && x.words).map((x) => {
          const e = pill(x);
          // Never over an arrow (it has just pressed something near the top): just below it instead.
          const r = e.getBoundingClientRect();
          for (const c of [single, ...sides]) {
            if (!isOn(c)) continue;
            const a = c.getBoundingClientRect();
            if (a.right > r.left - 6 && a.left < r.right + 6 && a.bottom > r.top - 6 && a.top < r.bottom + 6) e.style.top = px(Math.max(x.box.top + T.sayTop, at(c).top + a.height + 8));
          }
          void e.offsetWidth;
          e.classList.add('on');
          return e;
        });
        await heard(shown, t);
      },
      /**
       * A reload, shown as one: a small "Refresh" pill of Retake's own at the top centre of each window `wins`
       * [{ side?, box }], where the words always sit; the arrows go to it and press it (splitting between two
       * windows as any press does), `o.swap()` brings the reloaded page in, the page dips under a light veil that
       * clears, and the pill says "Refreshed". Never shown unless the run recorded the reload.
       */
      async reload(wins, t, o) {
        o = o || {};
        ensure(t);
        const cues = wins.map((w) => { const e = pill({ box: w.box, kind: 'reload', words: 'Refresh' }); e.classList.add('cue'); void e.offsetWidth; e.classList.add('on'); return e; });
        const centre = (e) => { const r = rectIn(layer, e); return { left: r.left + r.width / 2, top: r.top + r.height / 2 }; };
        // Outlined a beat after the press begins, as any pressed control is.
        await S.press(wins.map((w, i) => ({ side: w.side, at: centre(cues[i]) })), t, { seam: o.seam, outline: () => cues.forEach((e) => e.classList.add('pressed')) });
        // `quiet`: only the press, where the reloaded page is shown later on a picture of its own (`arrived`).
        if (o.quiet) return;
        if (o.swap) await o.swap();
        ensure(t);
        await S.arrived(wins, t, { ...o, cues });
      },
      /** The reloaded page in: it dips under a light veil that clears, and says "Refreshed" at the top centre (the
          pill that was pressed, `o.cues`, when there is one). */
      async arrived(wins, t, o) {
        o = o || {};
        ensure(t);
        if (!reduced()) for (const w of wins) {
          const v = drawn('rm-dip', w.box);
          if (typeof v.animate === 'function') track(v.animate([{ opacity: 1 }, { opacity: 0 }], { duration: T.dip, easing: T.fadeEase, fill: 'forwards' })).addEventListener('finish', () => drop(v));
          else drop(v);
        }
        if (o.cues) {
          for (const e of o.cues) { e.lastChild.textContent = o.words || 'Refreshed'; e.classList.remove('cue', 'pressed'); }
          await heard(o.cues, t);
        } else await S.say(wins.map((w) => ({ box: w.box, kind: 'reload', words: o.words || 'Refreshed' })), t);
      },
      /**
       * Typing: each arrow parks just beside its field `targets` [{ side?, box (the field), text, secret }] and the
       * text appears in it key by key (a secret as dots), as it was typed; then `o.outline` marks the field. The
       * typed text stays over the field until `clear`, when the next picture (with the text in it) is in.
       */
      async type(targets, t, o) {
        o = o || {};
        ensure(t);
        clearTimeout(later);
        const W = layer.clientWidth, H = layer.clientHeight;
        const live = targets.filter((x) => x && x.box && x.box.width > 4 && x.box.height > 4);
        if (!live.length) return;
        await Promise.all(live.map((x) => {
          const c = arrowFor(x), b = x.box;
          const p = { left: Math.min(W - 24, b.left + b.width + T.park), top: Math.min(H - 30, b.top + b.height * 0.45) };
          if (!isOn(c)) { put(c, { left: Math.max(16, p.left + T.enter[0]), top: Math.max(26, p.top + T.enter[1]) }); single.classList.remove('resting'); }
          return glide(c, p, t);
        }));
        const fields = live.map((x) => {
          const b = x.box, e = drawn('rm-typed', { left: b.left + 2, top: b.top + 2, width: Math.max(0, b.width - 4), height: Math.max(0, b.height - 4) });
          e.style.fontSize = px(Math.max(9, Math.min(15, b.height * 0.42)));
          e.innerHTML = '<span></span><b></b>';
          return { e, text: x.secret ? '\u2022'.repeat(8) : String(x.text || '') };
        });
        const most = Math.max(...fields.map((f) => f.text.length));
        const step = most ? Math.max(12, Math.min(T.key, T.keyMax / most)) : 0;
        if (reduced()) for (const f of fields) f.e.firstChild.textContent = f.text;
        else for (let k = 1; k <= most; k++) { for (const f of fields) f.e.firstChild.textContent = f.text.slice(0, k); await wait(step, t, { hold: true }); }
        for (const f of fields) f.e.lastChild.remove();
        if (o.outline) o.outline();
        await wait(T.nextAfter, t);
      },
      /** What a stage drew for a moment, gone: typed text once the picture with it is in (`fade`: over a frame change). */
      clear(co) {
        for (const e of Array.from(passing)) {
          if (!e.classList.contains('rm-typed')) continue;
          if (co && co.fade && !reduced() && typeof e.animate === 'function') e.animate([{ opacity: 1 }, { opacity: 0 }], { duration: T.fade.frames, easing: T.framesEase, fill: 'forwards' }).addEventListener('finish', () => drop(e));
          else drop(e);
        }
      },
      fade(el, ms, t, fo) {
        fo = fo || {};
        if (reduced() || typeof el.animate !== 'function') return Promise.resolve();
        const a = track(el.animate([{ opacity: fo.from == null ? 1 : fo.from }, { opacity: fo.to == null ? 0 : fo.to }], { duration: ms, easing: fo.easing || T.fadeEase, fill: 'forwards' }));
        return wait(ms, t, { hold: true }).then(() => a);
      },
    };
    return S;
  }

  /**
   * A picture's next frame: loaded and decoded first, then shown under the old one, which fades out over it.
   * `o.over`: an image element over it to fade (made if not given); `o.duration`, `o.easing`; `o.stage` and
   * `o.t` put the fade on a stage's clock. Resolves when the new picture is the one showing.
   */
  async function swap(img, src, o) {
    o = o || {};
    if (!src) return;
    const old = img.currentSrc || img.getAttribute('src');
    if (old === src || !old || reduced()) { img.src = src; if (img.decode) { try { await img.decode(); } catch (e) { /* drawn when it loads */ } } return; }
    const pre = new Image();
    pre.src = src;
    try { await pre.decode(); } catch (e) { /* a picture that will not decode is shown as it is */ }
    if (o.stage && o.t != null && !o.stage.alive(o.t)) throw CANCEL;
    const over = o.over || img.cloneNode(false);
    if (!o.over) { over.removeAttribute('id'); over.setAttribute('aria-hidden', 'true'); over.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'; img.after(over); }
    over.src = old;
    try { await over.decode(); } catch (e) { /* already drawn */ }
    over.style.opacity = '1';
    over.hidden = false;
    img.src = src;
    const ms = o.duration == null ? T.fade.frames : o.duration, easing = o.easing || T.framesEase;
    try {
      if (o.stage) await o.stage.fade(over, ms, o.t, { easing });
      else if (typeof over.animate === 'function') await over.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing, fill: 'forwards' }).finished;
    } finally {
      if (o.over) { over.getAnimations().forEach((a) => a.cancel()); over.style.opacity = '0'; over.removeAttribute('src'); }
      else over.remove();
    }
  }

  /** The colour under an element: its own background, else the nearest one above it that is not see-through. */
  function paperOf(el) {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const b = getComputedStyle(n).backgroundColor;
      if (b && b !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(b)) return b;
    }
    return '#fff';
  }

  /**
   * A part of the page changing: `mutate` draws the new content at once, ready, and a copy of the old content
   * fades out over it (`duration`, default the ledger's). If the part's height changes, it eases to the new one.
   */
  function ghost(el, mutate, duration, o) {
    o = o || {};
    duration = duration == null ? T.fade.ledger : duration;
    if (reduced() || !el.firstElementChild || typeof el.animate !== 'function') { mutate(); return; }
    install(el.ownerDocument);
    for (const n of Array.from(el.children)) if (n.classList.contains('rm-fadeout')) n.remove();
    const wrap = el.ownerDocument.createElement('div');
    wrap.className = 'rm-fadeout';
    wrap.setAttribute('aria-hidden', 'true');
    wrap.inert = true;
    wrap.style.height = px(el.offsetHeight);
    wrap.style.background = paperOf(el);
    for (const n of Array.from(el.childNodes)) wrap.append(n.cloneNode(true));
    // A picture that streams (`o.freeze`, a selector) is copied as the frame it shows, never opened again.
    if (o.freeze) {
      const from = Array.from(el.querySelectorAll(o.freeze)), to = Array.from(wrap.querySelectorAll(o.freeze));
      to.forEach((c, i) => {
        const im = from[i], cv = el.ownerDocument.createElement('canvas');
        cv.className = c.className;
        cv.setAttribute('style', c.getAttribute('style') || '');
        try { cv.width = im.naturalWidth || im.width; cv.height = im.naturalHeight || im.height; cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); } catch (e) { /* left blank */ }
        c.replaceWith(cv);
      });
    }
    wrap.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    wrap.querySelectorAll('iframe,video').forEach((n) => n.remove());
    const before = el.getBoundingClientRect().height;
    mutate();
    const after = el.getBoundingClientRect().height;
    el.classList.add('rm-host');
    el.append(wrap);
    if (o.height !== false && Math.abs(after - before) > 2) {
      const ov = el.style.overflow;
      el.style.overflow = 'hidden';
      el.animate([{ height: px(before) }, { height: px(after) }], { duration: duration + T.heightExtra, easing: T.heightEase }).addEventListener('finish', () => { el.style.overflow = ov; });
    }
    wrap.animate([{ opacity: 1 }, { opacity: 0 }], { duration, easing: T.fadeEase, fill: 'forwards' }).addEventListener('finish', () => wrap.remove());
  }

  root.RetakeMotion = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
