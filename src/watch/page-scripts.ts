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

/** A clear cursor that glides to wherever the mouse goes, with an amber ring on every press:
    an arrow large enough to follow at a glance (the same drawn arrow as Retake's demos, in ink
    with a white edge), so the recording shows what each step touched. Playwright moves the mouse
    instantly; the glide is what lets a person see where it went. Never in the way: no pointer
    events. Drawn as SVG from script, so no page's rules can block it. Top frame only. */
export const CURSOR_SCRIPT = `(() => {
  if (window.top !== window || window.__retakeCursor) return;
  window.__retakeCursor = true;
  const set = (el, o) => { for (const k in o) el.style.setProperty(k, o[k], "important"); };
  const NS = "http://www.w3.org/2000/svg";
  let dot = null;
  const ensure = () => {
    if (dot && dot.isConnected) return dot;
    const root = document.body || document.documentElement;
    if (!root) return null;
    dot = document.createElement("div");
    dot.setAttribute("data-retake", "cursor");
    set(dot, { position: "fixed", left: "0", top: "0", width: "28px", height: "32px", margin: "-2px 0 0 -3px", "pointer-events": "none", "z-index": "2147483647", transition: "transform .45s cubic-bezier(.3,.7,.2,1), opacity .2s", opacity: "0", filter: "drop-shadow(0 2px 3px rgba(0,0,0,.35))" });
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 28 32"); svg.setAttribute("width", "28"); svg.setAttribute("height", "32");
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", "M3 2 L3 26 L9.5 20 L14 30 L18.5 28 L14 18.5 L23 18.5 Z");
    path.setAttribute("fill", "#1D1C1A"); path.setAttribute("stroke", "#FFFFFF"); path.setAttribute("stroke-width", "2"); path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path); dot.appendChild(svg);
    root.appendChild(dot);
    return dot;
  };
  const move = (e) => { const d = ensure(); if (!d) return; set(d, { transform: "translate(" + e.clientX + "px," + e.clientY + "px)", opacity: "1" }); };
  const press = (e) => {
    move(e);
    const root = document.body || document.documentElement;
    if (!root) return;
    // The press, unmistakable: an amber ring that opens out from the point, then fades.
    const ring = document.createElement("div");
    ring.setAttribute("data-retake", "cursor");
    // A filled amber dot that opens out with its ring, holds, then fades.
    set(ring, { position: "fixed", left: e.clientX + "px", top: e.clientY + "px", width: "56px", height: "56px", margin: "-28px 0 0 -28px", "border-radius": "50%", border: "3px solid #E8A33D", background: "rgba(232,163,61,.55)", "box-sizing": "border-box", "pointer-events": "none", "z-index": "2147483646", transition: "transform .4s ease-out, opacity .5s ease-out .5s", transform: "scale(.2)", opacity: "1" });
    root.appendChild(ring);
    requestAnimationFrame(() => requestAnimationFrame(() => set(ring, { transform: "scale(1)", opacity: "0" })));
    setTimeout(() => ring.remove(), 1200);
  };
  addEventListener("mousemove", move, { capture: true, passive: true });
  addEventListener("mousedown", press, { capture: true, passive: true });
})();`;
