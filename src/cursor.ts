/**
 * Retake's one pointer: Gold (picked 1 Jan 2027 from a round of six). An amber arrow with an ink edge, and on each
 * press a bold amber ring that opens from its tip while the arrow dips to 86%. It is the only pointer Retake ever
 * draws: Watch live (src/watch/page-scripts.ts), every replay, the client page and Split Click (src/ui/motion.js),
 * Mac app recordings (src/drivers/native-record.ts), and demo videos and Screening runs (testreel, taught to draw
 * it by scripts/patch-testreel.mjs).
 *
 * Its look lives in assets/cursor-arrow.svg, drawn at 4x into assets/cursor-arrow.png (scripts/make-cursor.mjs):
 * 32 × 32 CSS pixels, square so a video recorder can scale it by one number, its tip at (2.3, 2.3).
 *
 * It aims at the lower right of what it presses, so the tip never sits on the label it is pressing (AIM); a video,
 * at its middle, so the press plays it rather than landing on its player's bar.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** The arrow, 128 × 128 (32 CSS px at 4x). */
export const ARROW_PNG = path.join(HERE, "..", "assets", "cursor-arrow.png");

export const GOLD = Object.freeze({
  /** The arrow's box in CSS pixels, and where its tip is in it. */
  box: 32,
  hot: Object.freeze([2.3, 2.3] as const),
  /** The press ring: 38 px across with a 4 px amber edge and a faint ink rim either side of it, opening from 30% to
      115% on an ease-out over 640 ms, fully there for 300 ms and then fading. Drawn under the arrow. */
  ring: Object.freeze({ size: 38, stroke: 4, from: 0.3, to: 1.15, ms: 640, hold: 300, color: "#e8b04b", rim: 1, rimColor: "#252720", rimAlpha: 0.28 }),
  /** The press: the arrow dips to 86% at 35% of 340 ms, anchored at its tip, and comes back. */
  press: Object.freeze({ ms: 340, scale: 0.86, at: 0.35 }),
  /** A video fades the arrow out when nothing happens for a while: after a press, only once its ring has played out. */
  linger: 900,
});

/** The arrow drawn at this many pixels square (the video's pixels): its tip, in those pixels. */
export const hotAt = (size: number) => ({ x: (GOLD.hot[0] / GOLD.box) * size, y: (GOLD.hot[1] / GOLD.box) * size });

const hex = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];

/** What testreel's patched compositor draws (scripts/patch-testreel.mjs): the Gold arrow at `size` video pixels,
    its tip, its ring and its dip, all scaled with it. A manifest's `rippleColor` (an rgba() colour) and `rippleSize`
    (the ring's radius when fully open, in video pixels; 0 for none) still apply, to the ring; a colour may also be
    written #rrggbb. */
export type GoldLook = {
  image: string;
  hot: { x: number; y: number };
  ring: { d: number; stroke: number; rim: number; from: number; to: number; ms: number; hold: number; rgb: [number, number, number]; alpha: number; rimRgb: [number, number, number]; rimAlpha: number } | null;
  dip: { ms: number; scale: number; at: number };
  /** When it goes idle after a press, how long it stays (ms) before it fades: its ring plays out under it. */
  linger: number;
  /** How the ring and the dip are drawn (below), handed to the compositor with the look so it has no copy of its own. */
  filters: { ring: typeof goldRingFilters; dip: typeof goldDipFilters; windows: typeof dipWindows };
};
export function goldLook(size: number, o: { rippleColor?: string; rippleSize?: number } = {}): GoldLook {
  const k = size / GOLD.box, R = GOLD.ring;
  const m = o.rippleColor ? /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)/.exec(o.rippleColor) : null;
  const h = o.rippleColor && /^#[0-9a-f]{6}$/i.test(o.rippleColor.trim()) ? hex(o.rippleColor.trim()) : null;
  const rgb: [number, number, number] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : h ?? hex(R.color);
  const alpha = m && m[4] ? Number(m[4]) : 1;
  // rippleSize is how far the ring reaches when fully open; its edge and rim keep their proportion.
  const d = o.rippleSize != null ? (2 * o.rippleSize) / R.to : R.size * k;
  const s = d / R.size;
  return {
    image: ARROW_PNG,
    hot: { x: GOLD.hot[0] / GOLD.box, y: GOLD.hot[1] / GOLD.box },
    ring: o.rippleSize === 0 ? null : { d, stroke: R.stroke * s, rim: R.rim * s, from: R.from, to: R.to, ms: R.ms, hold: R.hold, rgb, alpha, rimRgb: hex(R.rimColor), rimAlpha: R.rimAlpha },
    dip: { ...GOLD.press },
    linger: GOLD.linger,
    filters: { ring: goldRingFilters, dip: goldDipFilters, windows: dipWindows },
  };
}

/**
 * Where a press lands on a box: near its lower right, as the picked round drew it, so the drawn tip sits below and
 * beside the words it presses rather than on them: a fifth of the way in from the right and the bottom edge (about
 * 80% across and down), but never more than 12 px in from them, and never closer than 8 px (a quarter of a small
 * side). A box under 24 px both ways is pressed at its centre, and so is either side under 24 px. Given as shares.
 */
export const AIM = Object.freeze({ x: 0.78, y: 0.78, tiny: 24, edge: 8, far: 12 });
export function aimShares(w: number, h: number): [number, number] {
  if (w < AIM.tiny && h < AIM.tiny) return [0.5, 0.5];
  // How far in from its right (bottom) edge: a fifth of the way, at least clear of the edge, at most AIM.far px.
  const axis = (size: number, f: number) => {
    if (size < AIM.tiny) return 0.5;
    return (size - Math.min(AIM.far, Math.max(Math.min(AIM.edge, size * 0.25), size * (1 - f)))) / size;
  };
  return [axis(w, AIM.x), axis(h, AIM.y)];
}
export function aimPoint(b: { x: number; y: number; width: number; height: number }): { x: number; y: number } {
  const [fx, fy] = aimShares(b.width, b.height);
  return { x: b.x + fx * b.width, y: b.y + fy * b.height };
}

/**
 * The same, in the page, for an element: the point is kept only where a press there reaches the element itself (or
 * something inside it that is not a control of its own), so it never misses and never presses a button nested in a
 * card's corner. Failing that it comes in towards the centre, and at the centre it is what it always was. Text fields
 * are aimed the same way: the caret lands after a value that does not reach that far (typing adds to the end, as a
 * person's would), and `clear` still selects all of it. A video is pressed at its middle: the strip along its bottom
 * is its player's own bar (pause, sound, full screen), and a press in the middle plays it. Returns shares of the
 * element's box.
 *
 * scripts/patch-testreel.mjs carries a copy of this function, word for word (test/cursor.test.ts holds them equal).
 */
export const AIM_SCRIPT = `(el) => {
  const r = el.getBoundingClientRect(), W = r.width, H = r.height;
  if (!(W > 0 && H > 0) || (W < 24 && H < 24)) return [0.5, 0.5];
  if (el.tagName === "VIDEO") return [0.5, 0.5];
  const axis = (s, f) => s < 24 ? 0.5 : (s - Math.min(12, Math.max(Math.min(8, s * 0.25), s * (1 - f)))) / s;
  const ax = axis(W, 0.78), ay = axis(H, 0.78);
  const OWN = "a[href],button,input,select,textarea,summary,label,[role=button],[role=link],[role=checkbox],[role=radio],[role=switch],[role=tab],[role=menuitem],[role=option],[contenteditable=''],[contenteditable=true]";
  const root = el.getRootNode && el.getRootNode().elementFromPoint ? el.getRootNode() : document;
  const lands = (fx, fy) => {
    const x = r.left + fx * W, y = r.top + fy * H;
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
    const hit = root.elementFromPoint(x, y);
    if (!hit || !(hit === el || el.contains(hit))) return false;
    for (let n = hit; n && n !== el; n = n.parentElement) if (n.matches && n.matches(OWN)) return false;
    return true;
  };
  for (const k of [1, 0.66, 0.33]) { const fx = 0.5 + (ax - 0.5) * k, fy = 0.5 + (ay - 0.5) * k; if (lands(fx, fy)) return [fx, fy]; }
  return [0.5, 0.5];
}`;

/** Presses on a video: when (seconds) and where the tip was (video pixels). */
export type Press = { t: number; x: number; y: number };
const n4 = (x: number) => (Math.round(x * 1e4) / 1e4).toString();
const FPS = 60;

/**
 * Gold's ring on a video, as ffmpeg filters: one ring drawn once (a geq over a small transparent canvas, the same
 * ring motion.js draws, antialiased, with its ink rim) and laid over the video at each press. `from` is the video's
 * label, `to` the result's. scripts/patch-testreel.mjs builds the same graph inside testreel for demo videos.
 */
export function goldRingFilters(ring: NonNullable<GoldLook["ring"]>, presses: Press[], from: string, to: string): string[] {
  if (!presses.length) return [`[${from}]copy[${to}]`];
  const R = ring, S = 2 * Math.ceil((R.d * R.to) / 2 + R.rim * R.to + 3), c = S / 2, ms = R.ms / 1000, ho = R.hold / 1000;
  const pre = `st(0,hypot(X+0.5-${c},Y+0.5-${c}));st(1,${n4(R.from)}+${n4(R.to - R.from)}*(1-pow(1-clip(T/${n4(ms)},0,1),2)));st(2,${n4(R.d / 2)}*ld(1));st(3,${n4(Math.max(0, R.d / 2 - R.stroke))}*ld(1));st(4,${n4(R.rim)}*ld(1));st(5,clip(ld(2)-ld(0)+0.5,0,1)*clip(ld(0)-ld(3)+0.5,0,1)*${n4(R.alpha)});st(6,(clip(ld(2)+ld(4)-ld(0)+0.5,0,1)*clip(ld(0)-ld(2)+0.5,0,1)+clip(ld(3)-ld(0)+0.5,0,1)*clip(ld(0)-ld(3)+ld(4)+0.5,0,1))*${n4(R.rimAlpha)});`;
  const ch = (i: number) => `${pre}(ld(5)*${R.rgb[i]}+ld(6)*${R.rimRgb[i]})/max(ld(5)+ld(6),0.000001)`;
  const al = `${pre}255*clip(ld(5)+ld(6),0,1)*if(lt(T,${n4(ho)}),1,clip(1-(T-${n4(ho)})/${n4(Math.max(0.001, ms - ho))},0,1))`;
  const f = [`color=c=black@0:s=${S}x${S}:d=${n4(ms)}:r=${FPS},format=rgba,geq=r='${ch(0)}':g='${ch(1)}':b='${ch(2)}':a='${al}'[gold_ring]`,
    presses.length === 1 ? "[gold_ring]copy[gold_ring0]" : `[gold_ring]split=${presses.length}${presses.map((_, i) => `[gold_ring${i}]`).join("")}`];
  let h = from;
  presses.forEach((p, i) => {
    const o = i === presses.length - 1 ? to : `gold_rung${i}`;
    f.push(`[gold_ring${i}]setpts=PTS+${p.t.toFixed(4)}/TB[gold_r${i}]`, `[${h}][gold_r${i}]overlay=x=${Math.round(p.x - c)}:y=${Math.round(p.y - c)}:enable='between(t,${p.t.toFixed(4)},${(p.t + ms).toFixed(4)})':eof_action=pass:format=auto[${o}]`);
    h = o;
  });
  return f;
}

/** While the arrow dips: the windows, as an ffmpeg expression that is 1 inside any of them. */
export const dipWindows = (look: GoldLook, presses: Press[]) =>
  presses.map((p) => `between(t,${p.t.toFixed(4)},${(p.t + look.dip.ms / 1000).toFixed(4)})`).join("+") || "0";

/**
 * Gold's dip on a video, as ffmpeg filters: the arrow (`arrow`, already `size` pixels square) drawn pressed in at
 * each press, scaled about its tip to look.dip.scale and back, over `from`. The arrow that glides must be hidden in
 * dipWindows meanwhile.
 */
export function goldDipFilters(look: GoldLook, size: number, presses: Press[], arrow: string, from: string, to: string): string[] {
  if (!presses.length) return [`[${from}]copy[${to}]`];
  const P = look.dip, dm = P.ms / 1000, a = dm * P.at;
  const k = `st(0,if(lt(N/${FPS},${n4(a)}),1-${n4(1 - P.scale)}*N/${FPS}/${n4(a)},${n4(P.scale)}+${n4(1 - P.scale)}*clip((N/${FPS}-${n4(a)})/${n4(dm - a)},0,1)));`;
  const hx = `${n4(look.hot.x)}*W`, hy = `${n4(look.hot.y)}*H`;
  const at = (q: string) => `${k}${q}(${hx}+(X-${hx})/ld(0),${hy}+(Y-${hy})/ld(0))`;
  const f = [`[${arrow}]format=gbrap,loop=loop=${Math.ceil(dm * FPS)}:size=1:start=0,setpts=N/${FPS}/TB,geq=r='${at("r")}':g='${at("g")}':b='${at("b")}':a='${at("alpha")}'[gold_dip]`,
    presses.length === 1 ? "[gold_dip]copy[gold_dip0]" : `[gold_dip]split=${presses.length}${presses.map((_, i) => `[gold_dip${i}]`).join("")}`];
  let h = from;
  presses.forEach((p, i) => {
    const o = i === presses.length - 1 ? to : `gold_dipt${i}`;
    f.push(`[gold_dip${i}]setpts=PTS+${p.t.toFixed(4)}/TB[gold_d${i}]`, `[${h}][gold_d${i}]overlay=x=${Math.round(p.x - look.hot.x * size)}:y=${Math.round(p.y - look.hot.y * size)}:enable='between(t,${p.t.toFixed(4)},${(p.t + dm).toFixed(4)})':eof_action=pass:format=auto[${o}]`);
    h = o;
  });
  return f;
}
