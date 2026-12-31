/**
 * Vandal's share pictures: the five designs from the brand board ("The share picture, with more nerve",
 * 30 Dec 2026), all kept, picked by the person when they share. Each is drawn from one run's real data:
 * the app's name, the real counts, each real break, and the worst break's real screenshot exactly as it
 * was kept (taken with every mask painted over, so a secret hidden in the run stays hidden here). Each is a
 * page drawn at exactly 1200 × 675 or 1080 × 1350, signed only by a small useretake.app at its foot.
 *
 *   stamped   Stamped on the scene  the app's screen, BROKE stamped on the spot it broke, HELD tags,
 *                                   the receipt taped in a corner
 *   evidence  Evidence              the screen faded, Exhibit tags on strings, a case-file line
 *   tally     The tally             one stroke per try, the broken ones red and slashed and named
 *   dare      A dare                a crooked "BROKE 1/5" and "Four held. One didn't."
 *   midair    Caught mid-air        the receipt tilted over the blurred app, the stamp landing
 *
 * A stamp sits on a spot only when it is that break's own press on that screen: the worst break's, and any
 * other break of the same test. Nothing is placed where it did not happen.
 */

/** The picture's signature: the bracketed name, then the address. */
const SIGN = `<span class="wm"><i class="b l"></i>Retake<i class="b r"></i></span>useretake.app`;

export const SHARE_SIZES = { landscape: { width: 1200, height: 675 }, portrait: { width: 1080, height: 1350 } } as const;
export type ShareShape = keyof typeof SHARE_SIZES;
export const SHARE_DESIGNS = ["stamped", "evidence", "tally", "dare", "midair"] as const;
export type ShareDesign = typeof SHARE_DESIGNS[number];
export const SHARE_NAMES: Record<ShareDesign, string> = { stamped: "Stamped on the scene", evidence: "Evidence", tally: "The tally", dare: "A dare", midair: "Caught mid-air" };

type Box = { x: number; y: number; width: number; height: number };
/** Everything a share picture may show: what the receipt shows, nothing more. */
export type ShareData = {
  name: string;
  /** "30 Dec 2026 · 13:24". */
  when: string;
  tried: number; held: number; broke: number;
  /** Each broken thing, the worst first. `onScreen`: its press can be placed on the worst break's screenshot. */
  breaks: { label: string; note: string; again: boolean; press: Box | null; onScreen: boolean }[];
  heldLabels: string[];
  /** The worst break's kept screenshot, as a data URL, and its height over its width. */
  pic: string; aspect: number;
  /** On that screenshot, the rows one go made, when it made too many: outlined so they can be counted. */
  made?: Box[];
  damage: string;
  /** The wink at the end, true to the result. */
  closer: string;
};

const esc = (x: string) => x.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]!));
const NUM = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const word = (n: number) => NUM[n] ?? String(n);
const Word = (n: number) => { const w = word(n); return w[0].toUpperCase() + w.slice(1); };
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

const GRAIN = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='240'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.75' numOctaves='2' seed='4'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -2.6 2.35'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`;
const BASE = (w: number, h: number) => `
  html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden}
  body{position:relative;background:#fbfaf6;color:#252720;font:16px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif}
  .mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
  .cond{font-family:"Avenir Next Condensed","DIN Condensed","Arial Narrow",sans-serif}
  .url{position:absolute;right:30px;bottom:24px;font:500 19px ui-monospace,SFMono-Regular,Menlo,monospace;color:#72736b;background:rgba(251,250,246,.9);padding:6px 12px;border-radius:6px}
  .url{display:flex;align-items:center;gap:12px}
  .wm{position:relative;display:inline-flex;align-items:center;padding:4px 10px;color:#252720;font:800 18px/1 "Avenir Next Condensed","DIN Condensed","Arial Narrow",sans-serif;letter-spacing:.05em;text-transform:uppercase}
  .wm .b{position:absolute;width:7px;height:7px;border:0 solid #252720}.wm .b.l{left:0;top:0;border-width:2.5px 0 0 2.5px}.wm .b.r{right:0;bottom:0;border-width:0 2.5px 2.5px 0;border-color:#e8b04b}
  .stamp{display:inline-flex;flex-direction:column;align-items:center;color:#b5432f;border:5px solid currentColor;border-radius:10px;outline:2px solid currentColor;outline-offset:5px;
    padding:12px 26px 10px;font:800 64px/.9 "Avenir Next Condensed","DIN Condensed","Arial Narrow",sans-serif;letter-spacing:.06em;text-transform:uppercase;white-space:nowrap;-webkit-mask-image:${GRAIN};mask-image:${GRAIN};background:rgba(251,250,246,.55)}
  .stamp small{font:700 15px/1.3 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;margin-top:8px}
  .held{display:inline-block;color:#5d6f48;border:2px solid currentColor;border-radius:5px;background:rgba(237,241,229,.92);font:700 17px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.08em;padding:3px 9px}`;

/** The worst break's screen as a layer covering the picture (full width in landscape; full height in a
    portrait, kept on the press that broke it), and where a press box lands on it, in pixels. */
function screen(d: ShareData, width: number, height: number) {
  const aspect = d.aspect || 0.625;
  let w = width, h = Math.round(width * aspect), ox = 0;
  if (h < height * 0.8) {
    h = height; w = Math.round(height / aspect);
    const focus = d.breaks.find((b) => b.onScreen && b.press)?.press;
    const cx = focus ? (focus.x + focus.width / 2) * w : w / 2;
    ox = Math.round(Math.min(0, Math.max(width - w, width / 2 - cx)));
  }
  const at = (b: Box) => ({ x: ox + b.x * w, y: b.y * h, w: b.width * w, h: b.height * h });
  return { w, h, ox, at, css: `left:${ox}px;top:0;width:${w}px;height:${h}px` };
}

function stamped(d: ShareData, shape: ShareShape): string {
  const { width, height } = SHARE_SIZES[shape];
  const land = shape === "landscape";
  const sc = screen(d, width, height);
  // Each break placed on the screen where it was pressed; one that happened elsewhere waits in the free corner.
  const placed: string[] = [];
  let free = 0;
  const used: { x: number; y: number }[] = [];
  d.breaks.slice(0, 3).forEach((b, i) => {
    // Its name and what happened, on one line when both fit, else on two, so the line is never cut mid-word.
    const note = b.note.replace(/[.]$/, ""), both = `${b.label} · ${note}`;
    const small = both.length <= 34 ? `<small>${esc(both)}</small>` : `<small>${esc(b.label)}</small><small>${esc(cut(note, 34))}</small>`;
    let x: number, y: number, right = false;
    if (b.onScreen && b.press && d.pic) {
      const p = sc.at(b.press);
      x = Math.min(width - 330, Math.max(30, p.x + p.w / 2 - 170)); y = Math.min(sc.h - 120, Math.max(60, p.y - 30));
      while (used.some((u) => Math.abs(u.x - x) < 200 && Math.abs(u.y - y) < 110)) y += 130;
      used.push({ x, y });
    } else { x = land ? 60 : 50; y = (land ? 210 : 330) + free++ * 150; right = true; }
    placed.push(`<div class="st" style="${right ? `right:${x}px` : `left:${Math.round(x)}px`};top:${Math.round(y)}px;transform:rotate(${i % 2 ? 4 : -6}deg)"><span class="stamp">${b.again ? "Still broken" : "Broke"}${small}</span></div>`);
  });
  // What held, as tags stacked up from the foot on the right, clear of the stamps on the screen.
  const shown = d.heldLabels.slice(0, land ? 3 : 4), more = d.heldLabels.length - shown.length;
  const tagsList = [...shown.map((h) => `HELD · ${esc(h.toLowerCase())}`), ...(more > 0 ? [`+${more} more held`] : [])];
  const held = tagsList.map((t, i) => `<span class="held" style="bottom:${(tagsList.length - 1 - i) * 40}px">${t}</span>`).join("");
  return `<!doctype html><meta charset="utf-8"><style>${BASE(width, height)}
    .bg{position:absolute;display:block;${sc.css}}
    .st{position:absolute;transform-origin:center}
    .st small+small{margin-top:2px}
    .mk{position:absolute;box-sizing:border-box;border:3px solid rgba(181,67,47,.6);border-radius:6px}
    .helds{position:absolute;right:30px;bottom:84px}.helds .held{position:absolute;right:0;white-space:nowrap}
    .slip{position:absolute;left:${land ? 60 : 50}px;bottom:${land ? 56 : 90}px;width:${land ? 400 : 560}px;background:#fffefb;box-shadow:0 26px 50px -24px rgba(0,0,0,.45);transform:rotate(-3deg);font:${land ? 15 : 20}px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;padding:0 22px 18px}
    .slip .bar{background:#252720;color:#fffefb;margin:0 -22px 14px;padding:9px 22px;font-weight:700;font-size:.78em;letter-spacing:.18em}
    .slip .sc{font-weight:700;font-size:1.3em}.slip .sc .h{color:#5d6f48}.slip .sc .b{color:#b5432f}
    .tape{position:absolute;left:-34px;top:-14px;width:110px;height:36px;background:rgba(221,165,71,.55);transform:rotate(-38deg)}
  </style>${d.pic ? `<img class="bg" src="${d.pic}" alt="">` : ""}${d.pic ? (d.made ?? []).map((b) => { const p = sc.at(b); return `<i class="mk" style="left:${Math.round(p.x)}px;top:${Math.round(p.y)}px;width:${Math.round(p.w)}px;height:${Math.round(p.h)}px"></i>`; }).join("") : ""}<div class="helds">${held}</div>${placed.join("")}
  <div class="slip"><i class="tape"></i><div class="bar">VANDAL · DAMAGE RECEIPT</div><div>${esc(d.name)} · ${esc(d.when)}</div>
  <div class="sc">Tried ${d.tried} · <span class="h">Held ${d.held}</span> · <span class="b">Broke ${d.broke}</span></div><div>${esc(d.damage)}</div></div>
  <div class="url">${SIGN}</div>`;
}

function evidence(d: ShareData, shape: ShareShape): string {
  const { width, height } = SHARE_SIZES[shape];
  const land = shape === "landscape";
  const sc = screen(d, width, height);
  const L = "ABCDEFG";
  const tags: string[] = [], boxes: string[] = [], strings: string[] = [];
  let side = 0;
  d.breaks.slice(0, 3).forEach((b, i) => {
    const tagX = i % 2 ? (land ? 690 : 560) : (land ? 380 : 60);
    const tagY = (land ? 80 : 160) + side++ * (land ? 210 : 300);
    tags.push(`<div class="tag" style="left:${tagX}px;top:${tagY}px;transform:rotate(${i % 2 ? 3 : -3}deg)"><i></i><b>EXHIBIT ${L[i]}</b><strong>${esc(cut(b.label, 28))}</strong><span>${esc(cut(b.note, 54))}</span></div>`);
    if (b.onScreen && b.press && d.pic) {
      const p = sc.at(b.press);
      boxes.push(`<div class="box" style="left:${Math.round(p.x - 10)}px;top:${Math.round(p.y - 10)}px;width:${Math.round(p.w + 20)}px;height:${Math.round(p.h + 20)}px"></div>`);
      const tx = tagX + 30, ty = tagY + 40;
      strings.push(`<path d="M${tx} ${ty} Q ${(tx + p.x) / 2} ${Math.max(ty, p.y) + 60} ${Math.round(p.x + p.w / 2)} ${Math.round(p.y + p.h + 10)}" />`);
    }
  });
  const exhibits = d.breaks.length === 1 ? "1 EXHIBIT" : d.breaks.length ? `${d.breaks.length} EXHIBITS` : "NO EXHIBITS";
  return `<!doctype html><meta charset="utf-8"><style>${BASE(width, height)}
    .bg{position:absolute;display:block;${sc.css};filter:grayscale(.65) contrast(.9);opacity:.55}
    .box{position:absolute;border:3px dashed #b5432f;border-radius:8px}
    svg{position:absolute;inset:0;overflow:visible}svg path{fill:none;stroke:#7c7d70;stroke-width:2.5}
    .tag{position:absolute;width:${land ? 330 : 440}px;background:#fffefb;border-radius:8px 14px 14px 8px;box-shadow:0 18px 34px -18px rgba(0,0,0,.45);padding:18px 22px 18px 58px}
    .tag i{position:absolute;left:20px;top:50%;width:18px;height:18px;margin-top:-9px;border-radius:50%;border:2.5px solid #9d9c91}
    .tag b{display:block;font:800 24px "Avenir Next Condensed","DIN Condensed","Arial Narrow",sans-serif;letter-spacing:.14em;color:#b5432f}
    .tag strong{display:block;font-size:${land ? 20 : 24}px}.tag span{display:block;font:${land ? 15 : 18}px ui-monospace,SFMono-Regular,Menlo,monospace;color:#45463d}
    .case{position:absolute;left:28px;bottom:${land ? 26 : 40}px;font:600 ${land ? 19 : 22}px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.06em;background:rgba(251,250,246,.92);padding:6px 12px;border-radius:6px}
  </style>${d.pic ? `<img class="bg" src="${d.pic}" alt="">` : ""}${boxes.join("")}<svg width="${width}" height="${height}">${strings.join("")}</svg>${tags.join("")}
  <div class="case">${esc(`CASE FILE · ${d.name.toUpperCase()} · ${d.tried} ${d.tried === 1 ? "TRY" : "TRIES"} · ${exhibits} · ${d.held} HELD`)}</div>
  <div class="url" style="${land ? "top:24px;bottom:auto" : ""}">${SIGN}</div>`;
}

function tally(d: ShareData, shape: ShareShape): string {
  const { width, height } = SHARE_SIZES[shape];
  const land = shape === "landscape";
  const n = Math.max(1, d.tried);
  // The strokes in the order tried; the broken ones are the breaks, in their own order after the held ones' places.
  const marks: ({ label: string } | null)[] = Array.from({ length: n }, () => null);
  const brokeAt = d.breaks.map((_, i) => Math.min(n - 1, Math.round(((i + 1) * n) / (d.breaks.length + 1)) - (d.breaks.length > 1 ? 0 : 0)));
  d.breaks.forEach((b, i) => { let k = brokeAt[i]; while (marks[k] && k < n - 1) k++; marks[k] = { label: b.label }; });
  const area = land ? 880 : 900, gap = area / n, sw = Math.min(46, gap * 0.48), top = land ? 80 : 260, sh = land ? 300 : 420;
  const x0 = (width - gap * (n - 1)) / 2;
  const strokes = marks.map((m, i) => {
    const x = x0 + i * gap, tilt = ((i * 7) % 5) - 2;
    return `<g transform="rotate(${tilt} ${x} ${top + sh / 2})"><rect x="${x - sw / 2}" y="${top}" width="${sw}" height="${sh}" rx="${sw / 3}" fill="${m ? "#c24b35" : "#2a2b25"}"/>${m ? `<rect x="${x - sw * 1.2}" y="${top + sh * 0.45}" width="${sw * 2.4}" height="${sw * 0.55}" rx="${sw * 0.27}" fill="#b5432f" transform="rotate(-52 ${x} ${top + sh * 0.6})"/>` : ""}</g>`
      + (m ? `<text x="${x}" y="${top + sh + 44}" text-anchor="middle">${esc(m.label.toUpperCase())}</text>` : "");
  }).join("");
  const sub = d.broke ? `${d.held} held. ${d.broke} didn't. ${d.when.replace(" · ", ", ")}.` : `All ${d.held} held. ${d.when.replace(" · ", ", ")}.`;
  return `<!doctype html><meta charset="utf-8"><style>${BASE(width, height)}
    svg{position:absolute;inset:0}svg rect{-webkit-mask-image:${GRAIN};mask-image:${GRAIN}}
    svg text{font:700 ${land ? 19 : 22}px ui-monospace,SFMono-Regular,Menlo,monospace;fill:#b5432f;letter-spacing:.06em}
    h1{position:absolute;left:40px;right:40px;top:${land ? 460 : 820}px;margin:0;text-align:center;font:700 ${land ? 34 : 46}px/1.2 ui-monospace,SFMono-Regular,Menlo,monospace}
    p{position:absolute;left:40px;right:40px;top:${land ? 520 : (820 + 140)}px;margin:0;text-align:center;font:${land ? 21 : 26}px ui-monospace,SFMono-Regular,Menlo,monospace;color:#72736b}
  </style><svg width="${width}" height="${height}" filter="url(#f)">${strokes}</svg>
  <h1>${esc(`Vandal tried ${word(d.tried)} way${d.tried === 1 ? "" : "s"} to wreck ${d.name}.`)}</h1><p>${esc(sub)}</p><div class="url">${SIGN}</div>`;
}

function dare(d: ShareData, shape: ShareShape): string {
  const { width, height } = SHARE_SIZES[shape];
  const land = shape === "landscape";
  const line = d.broke ? `${Word(d.held)} held. ${Word(d.broke)} didn't. ${d.closer}` : `All ${word(d.held)} held. Vandal gave up.`;
  return `<!doctype html><meta charset="utf-8"><style>${BASE(width, height)}
    .big{position:absolute;left:50%;top:${land ? 48 : 230}px;transform:translateX(-50%) rotate(-7deg)}
    .big .stamp{font-size:${land ? 230 : 280}px;line-height:.85;padding:${land ? "20px 70px 12px" : "30px 80px 18px"};border-width:12px;outline-width:4px;outline-offset:10px;border-radius:22px;background:transparent}
    .big .stamp small{order:-1;font:800 ${land ? 52 : 64}px/1 "Avenir Next Condensed","DIN Condensed","Arial Narrow",sans-serif;letter-spacing:.2em;margin:0 0 6px}
    .meta{position:absolute;left:60px;bottom:${land ? 96 : 230}px;font:500 ${land ? 19 : 24}px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.08em;color:#72736b;text-transform:uppercase}
    .line{position:absolute;left:60px;right:60px;bottom:${land ? 50 : 130}px;font:700 ${land ? 28 : 40}px/1.25 ui-monospace,SFMono-Regular,Menlo,monospace}
  </style><div class="big"><span class="stamp"><small>Broke</small>${d.broke}/${d.tried}</span></div>
  <div class="meta">${esc(`${d.name} · Vandal · ${d.tried} ${d.tried === 1 ? "try" : "tries"} · ${d.when}`)}</div><div class="line">${esc(line)}</div><div class="url">${SIGN}</div>`;
}

function midair(d: ShareData, shape: ShareShape): string {
  const { width, height } = SHARE_SIZES[shape];
  const land = shape === "landscape";
  const sc = screen(d, width, height);
  const rows = d.breaks.slice(0, 3).map((b) => `<p class="r"><b>${esc(b.label)}</b> ${esc(cut(b.note, 70))}</p>`).join("") + (d.breaks.length > 3 ? `<p class="r">and ${d.breaks.length - 3} more</p>` : "");
  const held = d.heldLabels.length ? (d.heldLabels.length <= 3 ? d.heldLabels.join(" · ") : `The other ${word(d.heldLabels.length)}, ${d.heldLabels.slice(0, 2).join(" and ").toLowerCase()} included.`) : "";
  return `<!doctype html><meta charset="utf-8"><style>${BASE(width, height)}
    body{background:#d9d8d0}
    .bg{position:absolute;${sc.css};transform:scale(1.05);filter:blur(9px) saturate(.6);opacity:.75}
    .shadow{position:absolute;left:50%;bottom:${land ? 30 : 80}px;width:${land ? 380 : 520}px;height:60px;margin-left:-${land ? 190 : 260}px;border-radius:50%;background:rgba(0,0,0,.28);filter:blur(20px)}
    .slip{position:absolute;left:50%;top:${land ? 44 : 150}px;width:${land ? 390 : 620}px;margin-left:-${land ? 230 : 330}px;transform:rotate(-5deg);background:#fffefb;font:${land ? 15 : 22}px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;padding:0 26px 34px;box-shadow:0 40px 70px -30px rgba(0,0,0,.55);
      -webkit-mask:linear-gradient(#000 0 0) top/100% calc(100% - 12px) no-repeat,conic-gradient(from -45deg at bottom,#0000,#000 1deg 89deg,#0000 90deg) bottom/18px 12px repeat-x}
    .bar{display:flex;justify-content:space-between;background:#252720;color:#fffefb;margin:0 -26px 16px;padding:12px 26px;font-weight:700;font-size:.78em;letter-spacing:.18em}
    .app{font:700 ${land ? 24 : 34}px -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif}
    .when{color:#72736b;font-size:.85em}.rule{border-top:1px dashed #b3b2a7;margin:12px 0}
    .sc{font-weight:700;font-size:1.35em}.sc .h{color:#5d6f48}.sc .b{color:#b5432f}
    h5{margin:6px 0;font-size:.72em;letter-spacing:.16em;color:#b5432f}h5.h{color:#5d6f48}
    .r{margin:4px 0}.hl{color:#72736b;font-size:.9em}.tot{font-weight:700;margin-top:10px}
    .land{position:absolute;right:${land ? 90 : 80}px;bottom:${land ? 40 : 170}px;transform:rotate(-8deg)}
    .land .stamp{font-size:${land ? 74 : 96}px}
  </style>${d.pic ? `<img class="bg" src="${d.pic}" alt="">` : ""}<div class="shadow"></div>
  <div class="slip"><div class="bar"><span>VANDAL · DAMAGE RECEIPT</span><span>${d.tried} ${d.tried === 1 ? "TRY" : "TRIES"}</span></div>
  <div class="app">${esc(d.name)}</div><div class="when">${esc(d.when)}</div><div class="rule"></div>
  <div class="sc">Tried ${d.tried} · <span class="h">Held ${d.held}</span> · <span class="b">Broke ${d.broke}</span></div><div class="rule"></div>
  ${rows ? `<h5>BROKE</h5>${rows}` : ""}${held ? `<h5 class="h">HELD</h5><p class="hl">${esc(held)}</p>` : ""}<div class="rule"></div><div class="tot">${esc(d.damage)}</div></div>
  ${d.broke ? `<div class="land"><span class="stamp">Broke ${d.broke}<small>Seen in the run</small></span></div>` : ""}<div class="url">${SIGN}</div>`;
}

const DESIGNS: Record<ShareDesign, (d: ShareData, shape: ShareShape) => string> = { stamped, evidence, tally, dare, midair };

/** The share picture: one design, one shape, from one run's data. The one function to swap or extend. */
export function shareDesign(d: ShareData, shape: ShareShape, design: ShareDesign = "stamped"): string {
  return (DESIGNS[design] ?? stamped)(d, shape);
}
