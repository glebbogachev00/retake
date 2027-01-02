/**
 * What Watch mode puts into the page under test: a mask over the regions a
 * viewer must never see, and a cursor a person can follow.
 *
 * Both are drawn by the page itself, so they are in everything that is a
 * picture of the page — the live stream, every screenshot and the video —
 * with no second pass that could miss a frame. Both are installed with
 * `context.addInitScript`, so they survive navigations and are there before
 * the page's first paint.
 *
 * A page whose Content-Security-Policy forbids inline styles would silently
 * drop a <style> element — a mask meant to hide a password would show it.
 * So styles go in through a constructed stylesheet (not subject to
 * style-src) and element properties set from script, never markup.
 */
import fs from "node:fs";
import { ARROW_PNG as ARROW_FILE, GOLD } from "../cursor.js";
import { PAGE_NAME_JS } from "./page-name.js";

/** Installs the mask machinery once per document, then applies `ops` in
    order. Each call to mask()/unmask() adds one more init script carrying
    just its own op, so the order of calls is the order on every page. */
export function maskScript(ops: { add?: string[]; remove?: string[]; quiet?: boolean }): string {
  return `(() => {
  const W = window;
  if (!W.__retakeMask) {
    const sels = [];
    // Ignored, not covered: left out of the comparison like any mask, but never blurred or boxed.
    const quiet = new Set();
    let sheet = null;
    const restyle = () => {
      try {
        if (!sheet) { sheet = new CSSStyleSheet(); document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; }
        // One rule at a time: a selector this engine rejects must not take the others with it.
        while (sheet.cssRules.length) sheet.deleteRule(0);
        for (const s of sels) { if (quiet.has(s)) continue; try { sheet.insertRule(s + "{filter:blur(16px) grayscale(1)!important}", sheet.cssRules.length); } catch {} }
      } catch {}
    };
    let layer = null;
    const boxes = [];
    const set = (el, o) => { for (const k in o) el.style.setProperty(k, o[k], "important"); };
    const ensureLayer = () => {
      if (layer && layer.isConnected) return layer;
      const root = document.body || document.documentElement;
      if (!root) return null;
      layer = document.createElement("div");
      layer.setAttribute("data-retake", "mask");
      set(layer, { position: "fixed", left: "0", top: "0", width: "0", height: "0", overflow: "visible", "pointer-events": "none", "z-index": "2147483646" });
      boxes.length = 0;
      root.appendChild(layer);
      return layer;
    };
    const draw = () => {
      const L = sels.length ? ensureLayer() : layer;
      if (L) {
        const rects = [], whats = [];
        // What a box hides, in a word, so a covered field never reads as a broken one: "Hidden: password".
        const whatOf = (el) => {
          const t = (el.getAttribute && (el.getAttribute("type") || "")).toLowerCase();
          if (t === "password") return "password";
          if (t === "email" || /email|username/i.test(el.getAttribute && (el.getAttribute("autocomplete") || el.getAttribute("name") || "") || "")) return "email";
          const w = ((el.getAttribute && (el.getAttribute("aria-label") || el.getAttribute("placeholder"))) || "").trim().toLowerCase();
          return w && w.length <= 24 ? w : "";
        };
        for (const s of sels) {
          if (quiet.has(s)) continue;
          let found;
          try { found = document.querySelectorAll(s); } catch { continue; }
          for (const el of found) {
            if (L.contains(el)) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 1 || r.height < 1) continue;
            rects.push(r); whats.push(whatOf(el));
          }
        }
        while (boxes.length < rects.length) {
          const b = document.createElement("div");
          set(b, { position: "fixed", background: "#111", "border-radius": "4px", "pointer-events": "none", color: "#B9B4AA", font: "500 11px/1 -apple-system, BlinkMacSystemFont, system-ui, sans-serif", display: "flex", "align-items": "center", "padding-left": "10px", "box-sizing": "border-box", overflow: "hidden", "white-space": "nowrap" });
          L.appendChild(b);
          boxes.push(b);
        }
        boxes.forEach((b, i) => {
          const r = rects[i];
          if (!r) { b.style.setProperty("display", "none", "important"); return; }
          set(b, { display: "flex", left: (r.left - 4) + "px", top: (r.top - 4) + "px", width: (r.width + 8) + "px", height: (r.height + 8) + "px" });
          const label = r.width >= 70 && r.height >= 12 ? (whats[i] ? "Hidden: " + whats[i] : "Hidden") : "";
          if (b.textContent !== label) b.textContent = label;
        });
      }
      requestAnimationFrame(draw);
    };
    W.__retakeMask = {
      add(s, q) { if (!sels.includes(s)) { sels.push(s); if (q) quiet.add(s); restyle(); } },
      remove(s) { const i = sels.indexOf(s); if (i >= 0) { sels.splice(i, 1); quiet.delete(s); restyle(); } },
      list() { return [...sels]; },
    };
    restyle();
    requestAnimationFrame(draw);
  }
  for (const s of ${JSON.stringify(ops.add ?? [])}) W.__retakeMask.add(s, ${ops.quiet ? "true" : "false"});
  for (const s of ${JSON.stringify(ops.remove ?? [])}) W.__retakeMask.remove(s);
})();`;
}

/** Retake's one pointer, Gold (assets/cursor-arrow.png, src/cursor.ts), as every Retake replay draws it. */
const ARROW_PNG = (() => {
  try { return `data:image/png;base64,${fs.readFileSync(ARROW_FILE).toString("base64")}`; }
  catch { return ""; }
})();

/** A clear cursor that glides to wherever the mouse goes, and presses the way every Retake replay shows a press
    (src/ui/motion.js): Gold dips to 86% and back over 340 ms, anchored at its tip, while its bold amber ring (38 px,
    a 4 px edge and a faint ink rim either side) opens out under it from the tip, holds and fades, gone at 640 ms.
    The arrow is assets/cursor-arrow.png, 32 px square, its tip at (2.3, 2.3) on the point. Playwright moves the
    mouse instantly; the glide (.45 s, which the watched run's pace waits for) is what lets a person see where it
    went. Never in the way: no pointer events. Built from script, so no page's rules can block it. Top frame only.
    `window.__retakeCursorTo(x, y, press)` moves it (and presses) with no event sent to the page. */
export const CURSOR_SCRIPT = `(() => {
  if (window.top !== window || window.__retakeCursor) return;
  window.__retakeCursor = true;
  const set = (el, o) => { for (const k in o) el.style.setProperty(k, o[k], "important"); };
  const ARROW = ${JSON.stringify(ARROW_PNG)};
  const BOX = ${GOLD.box}, HX = ${GOLD.hot[0]}, HY = ${GOLD.hot[1]}, R = ${JSON.stringify(GOLD.ring)}, P = ${JSON.stringify(GOLD.press)};
  const still = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };
  let dot = null, img = null;
  const ensure = () => {
    if (dot && dot.isConnected) return dot;
    const root = document.body || document.documentElement;
    if (!root) return null;
    dot = document.createElement("div");
    dot.setAttribute("data-retake", "cursor");
    set(dot, { position: "fixed", left: "0", top: "0", width: BOX + "px", height: BOX + "px", margin: -HY + "px 0 0 " + -HX + "px", "pointer-events": "none", "z-index": "2147483647", transition: still() ? "opacity .2s" : "transform .45s cubic-bezier(.3,.7,.2,1), opacity .2s", opacity: "0" });
    img = document.createElement("img");
    img.alt = ""; img.src = ARROW;
    set(img, { display: "block", width: BOX + "px", height: BOX + "px", "pointer-events": "none", "transform-origin": HX + "px " + HY + "px" });
    dot.appendChild(img);
    root.appendChild(dot);
    return dot;
  };
  const move = (x, y) => { const d = ensure(); if (!d) return; set(d, { transform: "translate(" + x + "px," + y + "px)", opacity: "1" }); };
  const press = (x, y) => {
    move(x, y);
    const root = document.body || document.documentElement;
    if (!root || still()) return;
    if (img && img.animate) img.animate([{ transform: "scale(1)" }, { transform: "scale(" + P.scale + ")", offset: P.at }, { transform: "scale(1)" }], { duration: P.ms, easing: "linear" });
    // The press: Gold's ring, opening out from the tip under the arrow, holding, then fading.
    const ring = document.createElement("div");
    ring.setAttribute("data-retake", "cursor");
    const rim = "rgba(37,39,32," + R.rimAlpha + ")";
    set(ring, { position: "fixed", left: x + "px", top: y + "px", width: R.size + "px", height: R.size + "px", margin: -R.size / 2 + "px 0 0 " + -R.size / 2 + "px", "border-radius": "50%", border: R.stroke + "px solid " + R.color, "box-shadow": "0 0 0 " + R.rim + "px " + rim + ", inset 0 0 0 " + R.rim + "px " + rim, "box-sizing": "border-box", "pointer-events": "none", "z-index": "2147483646" });
    // Not !important, so the animation below can show it (an important value would win over it).
    ring.style.opacity = "0";
    root.appendChild(ring);
    if (ring.animate) {
      ring.animate([{ transform: "scale(" + R.from + ")" }, { transform: "scale(" + R.to + ")" }], { duration: R.ms, easing: "cubic-bezier(.5,1,.89,1)" });
      ring.animate([{ opacity: 1 }, { opacity: 1, offset: R.hold / R.ms }, { opacity: 0 }], { duration: R.ms, easing: "linear" });
    }
    setTimeout(() => ring.remove(), R.ms + 60);
  };
  addEventListener("mousemove", (e) => move(e.clientX, e.clientY), { capture: true, passive: true });
  addEventListener("mousedown", (e) => press(e.clientX, e.clientY), { capture: true, passive: true });
  window.__retakeCursorTo = (x, y, p) => (p ? press(x, y) : move(x, y));
})();`;

/** What a page did that is not a press, said on the page itself so the footage never jumps in silence
    (31 Dec 2026: "we don't have any visual way to show a refresh. It just looks like it goes to the next step
    and then there is an error"). A reload dips the page for a moment and says "Refreshed" near the top; a new
    page (a link, an address, the app moving to another screen) says where it went; Back says where it went
    back to. Said only for what the browser itself reports (the navigation's own type, the app's own history
    calls): nothing is guessed. The first page of a site in a tab is not announced: it is where the run starts.

    `window.__retakeSay(kind, words)` says something from outside (a new tab opened), and
    `window.__retakeReloadCue()` puts Retake's own small "Refresh" pill at the top centre (where the words always
    sit) for the drawn arrow to press before a reload Retake makes; the reloaded page says "Refreshed" there.
    The words never sit on the app's own controls: they move down until nothing pressable is under them. All of it carries `data-retake="cursor"`, so every still is taken without it,
    and none of it takes a press meant for the page: only the Refresh pill does, and it does nothing itself.
    It says nothing until the recording turns it on (the `__retakeSaying` binding): a demo's setup (a seed's
    reload) and a dry run stay silent, with the same page underneath. */
/** How long the last words said on a page stay before a recording may end: read, never cut off (they leave at 1.78 s). */
export const SAY_READ_MS = 1700;

/** A recording about to end waits, only as long as the page's last words need to be read. Presentation time only:
    nothing more happens on the page, and no recorded event moves. */
export async function holdLastWords(page: { evaluate: (s: string) => Promise<unknown>; waitForTimeout: (ms: number) => Promise<void> }): Promise<number> {
  const ago = await page.evaluate("window.__retakeSaidAt ? performance.now() - window.__retakeSaidAt : -1").catch(() => -1);
  const left = typeof ago === "number" && ago >= 0 ? Math.ceil(SAY_READ_MS - ago) : 0;
  if (left > 0) await page.waitForTimeout(left);
  return Math.max(0, left);
}

export const SAY_SCRIPT = `(() => {
  if (window.top !== window || window.__retakeSay) return;
  const set = (el, o) => { for (const k in o) el.style.setProperty(k, o[k], "important"); };
  const still = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };
  const NS = "http://www.w3.org/2000/svg";
  const GLYPH = { reload: "M20 11a8 8 0 1 0-2.34 5.66M20 4v7h-7", nav: "M5 12h14M13 6l6 6-6 6", back: "M19 12H5M11 6l-6 6 6 6", tab: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" };
  const glyph = (kind, size) => {
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("width", size); svg.setAttribute("height", size);
    svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor"); svg.setAttribute("stroke-width", "2.2");
    svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round");
    const p = document.createElementNS(NS, "path"); p.setAttribute("d", GLYPH[kind] || GLYPH.nav); svg.appendChild(p);
    return svg;
  };
  // On <html> itself, beside <body>: an app that redraws its whole body never takes the words with it.
  const root = () => document.documentElement;
  const when = (f) => { if (root()) f(); else addEventListener("DOMContentLoaded", f, { once: true }); };
  const on = () => typeof window.__retakeSaying === "function";
  let pill = null, gone = null;
  const PRESSABLE = "a,button,input,select,textarea,label,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=search],[contenteditable=true]";
  /** Off the app's own controls: down in steps until nothing pressable lies under the pill (or a third of the way down). */
  const clear = (el) => {
    try {
      for (let k = 0; k < 8; k++) {
        const r = el.getBoundingClientRect();
        const xs = [r.left + 3, r.left + r.width / 2, r.right - 3], ys = [r.top + 3, r.bottom - 3];
        const hit = xs.some((x) => ys.some((y) => document.elementsFromPoint(x, y).some((n) => !(n.closest && n.closest("[data-retake]")) && n.closest && n.closest(PRESSABLE))));
        if (!hit || r.bottom > innerHeight / 3) return;
        el.style.setProperty("top", (r.top + r.height + 6) + "px", "important");
      }
    } catch (e) {}
  };
  const pillStyle = (el) => set(el, { position: "fixed", top: "12px", left: "50%", transform: "translate(-50%,-4px)", display: "flex", "align-items": "center", gap: "7px", padding: "7px 13px 7px 10px", "border-radius": "999px", background: "rgba(29,28,26,.92)", color: "#fff", font: "600 13px/1.2 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif", "letter-spacing": "0", "white-space": "nowrap", "max-width": "calc(100vw - 32px)", overflow: "hidden", "text-overflow": "ellipsis", "box-shadow": "0 2px 10px rgba(0,0,0,.22)", "pointer-events": "none", "z-index": "2147483645", opacity: "0", transition: still() ? "none" : "opacity .18s ease, transform .18s ease" });
  const fill = (el, kind, words) => {
    const g = glyph(kind, "15"); set(g, { flex: "none", color: "#dda547" });
    const t = document.createElement("span"); t.textContent = words; set(t, { overflow: "hidden", "text-overflow": "ellipsis" });
    el.append(g, t);
  };
  /** The words near the top: in over 180 ms, held 1.6 s, out over 220 ms. A new one replaces the last. */
  const say = (kind, words, top) => when(() => {
    if (!on()) return;
    clearTimeout(gone);
    if (pill) pill.remove();
    pill = document.createElement("div");
    pill.setAttribute("data-retake", "cursor");
    pill.setAttribute("aria-hidden", "true");
    pillStyle(pill);
    fill(pill, kind, words);
    root().appendChild(pill);
    if (top && +top > 0) pill.style.setProperty("top", +top + "px", "important");
    else { clear(pill); const me0 = pill; if (document.readyState === "loading") addEventListener("DOMContentLoaded", () => setTimeout(() => clear(me0), 60), { once: true }); }
    const me = pill;
    // When it was said, so a recording that ends right after keeps it on screen long enough to read (SAY_READ_MS).
    window.__retakeSaidAt = performance.now();
    requestAnimationFrame(() => requestAnimationFrame(() => set(me, { opacity: "1", transform: "translate(-50%,0)" })));
    gone = setTimeout(() => { set(me, { opacity: "0", transition: still() ? "none" : "opacity .22s ease" }); setTimeout(() => me.remove(), 260); }, 1780);
  });
  /** The page dips: a light veil over all of it that clears over 420 ms, as the new page arrives. */
  const dip = () => when(() => {
    if (still() || !on()) return;
    const v = document.createElement("div");
    v.setAttribute("data-retake", "cursor");
    set(v, { position: "fixed", inset: "0", background: "rgba(21,21,18,.2)", "pointer-events": "none", "z-index": "2147483644", opacity: "1", transition: "opacity .42s cubic-bezier(.35,0,.25,1)" });
    root().appendChild(v);
    requestAnimationFrame(() => requestAnimationFrame(() => set(v, { opacity: "0" })));
    setTimeout(() => v.remove(), 700);
  });
  // Where it went, the way a person names the page (page-name.ts): "Bookings", not "/bookings".
  ${PAGE_NAME_JS}
  const where = (u) => { try { return pageName(new URL(u, location.href).href); } catch (e) { return "the next page"; } };
  let seen = false;
  try { seen = sessionStorage.getItem("__retakeSeen") === "1"; sessionStorage.setItem("__retakeSeen", "1"); } catch (e) { /* no storage here: not said */ }
  let how = null, cueTop = null;
  try { how = sessionStorage.getItem("__retakeHow"); sessionStorage.removeItem("__retakeHow"); cueTop = sessionStorage.getItem("__retakeSayTop"); sessionStorage.removeItem("__retakeSayTop"); } catch (e) {}
  const nav = (performance.getEntriesByType && performance.getEntriesByType("navigation")[0]) || null;
  const type = nav ? nav.type : "navigate";
  // Once every script the page starts with has run, so the recording's switch is there to read.
  setTimeout(() => {
    if (type === "reload") { dip(); say("reload", "Refreshed", cueTop); }
    else if (type === "back_forward") say("back", (how === "forward" ? "Forward to " : "Back to ") + where(location.href));
    else if (seen) say("nav", "Opened " + where(location.href));
  }, 0);
  // A page restored from the back-forward cache runs no script again: it says so when it is shown.
  addEventListener("pageshow", (e) => { if (e.persisted) say("back", "Back to " + where(location.href)); });
  // An app that moves to another screen without loading a page: only a change of path is a new place.
  let path = location.pathname;
  const moved = (kind, verb) => { if (location.pathname === path) return; path = location.pathname; say(kind, verb + where(location.href)); };
  try {
    const push = history.pushState;
    history.pushState = function () { const r = push.apply(this, arguments); moved("nav", "Opened "); return r; };
  } catch (e) {}
  addEventListener("popstate", () => moved("back", "Back to "));
  window.__retakeSay = (kind, words) => say(kind, String(words || ""));
  /** Retake's small "Refresh" pill at the top centre, for the drawn arrow to press. It takes the
      press and does nothing with it: the reload itself is Retake's, made the moment after. */
  window.__retakeReloadCue = () => new Promise((ok) => when(() => {
    if (!on()) { ok(false); return; }
    document.querySelectorAll("[data-retake-reload]").forEach((e) => e.remove());
    const b = document.createElement("div");
    b.setAttribute("data-retake", "cursor");
    b.setAttribute("data-retake-reload", "");
    b.setAttribute("aria-hidden", "true");
    pillStyle(b);
    set(b, { "pointer-events": "auto", cursor: "default" });
    fill(b, "reload", "Refresh");
    const swallow = (e) => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
    for (const k of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) b.addEventListener(k, swallow, true);
    root().appendChild(b);
    clear(b);
    // The reloaded page's "Refreshed" goes exactly where this was.
    try { sessionStorage.setItem("__retakeSayTop", String(Math.round(b.getBoundingClientRect().top))); } catch (e) {}
    requestAnimationFrame(() => requestAnimationFrame(() => { set(b, { opacity: "1", transform: "translate(-50%,0)" }); setTimeout(() => ok(true), 180); }));
  }));
  window.__retakeSay.how = (h) => { try { sessionStorage.setItem("__retakeHow", h); } catch (e) {} };
})();`;
