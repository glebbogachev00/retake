/**
 * North stars — the demo a person already loves, held up as the one to copy.
 *
 * A north star used to be a video file and nothing else, so all Retake could
 * read off it was its format: size, frame rate, length, loudness and three
 * frames' worth of colour. None of that is why a demo works. The Ovid Library
 * cut works because it follows one book, the voice gives a reason to care
 * about the next action before the cursor does it, and there is time to see
 * what happened. That lives in the demo's manifest — its scenes, its lines and
 * its holds — so a north star here is a video AND the manifest behind it, and
 * what an agent is handed is the story read off that manifest.
 *
 * Three places a north star comes from, in this order:
 *   1. the routine's own reference (a project's own always wins);
 *   2. the person's library of approved cuts, by name — "like my Ovid Library
 *      one" from any project (kept per user, never in a workspace or the repo);
 *   3. Retake's two defaults, "captioned" and "narrated", picked by the
 *      routine's voice when a project has none of its own.
 * A default lends its story and pacing and never its colours.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import YAML from "yaml";
import { stateDir } from "./busy.js";
import { PKG_ROOT } from "./paths.js";

/** The one instruction that goes with every story an agent is handed. */
export const NORTH_STAR_RULE = "Copy the structure and pacing — one subject, the voice gives the reason before the action, time to see the result — never the product, its words or its colours.";

/** How an agent is told to use the library. */
export const LIKE_HOW = "When the person says 'like my <name> one', resolve it with the library (list it if unsure), then read its story before writing a step.";

const expand = (p: string) => path.resolve(p.replace(/^~(?=$|\/)/, os.homedir()));

/* ─── the story, read off a manifest ─────────────────────────────────────── */

export type StoryScene = {
  label: string;
  /** What the voice says over this scene (its paragraph of the script). */
  voice?: string;
  /** The words on screen, when the demo shows captions. */
  caption?: string;
  /** How long the caption stays up, when it is held short of the scene. */
  captionMs?: number;
  /** The actions the line leads into, in order, in plain words. */
  actions: string[];
  /** Waiting before the first action — the time the line gets to land. */
  leadMs: number;
  /** Waiting after the last action — the time to see what happened. */
  holdMs: number;
};

export type Story = {
  manifest: string;
  title?: string;
  /** Narrated (a voice script) or captioned (the captions carry it) or neither. */
  telling: "narrated" | "captioned" | "silent";
  cards: boolean;
  scenes: StoryScene[];
};

type RawStep = Record<string, unknown> & { action?: string };

const VISIBLE = new Set(["click", "type", "fill", "select", "drag", "scroll", "keyboard", "navigate", "reload", "upload", "download", "hover"]);
const quote = (s: string, n = 42) => {
  if (s.length <= n) return `“${s}”`;
  const cut = s.slice(0, n - 1);
  const word = cut.lastIndexOf(" ");
  return `“${(word > n / 2 ? cut.slice(0, word) : cut).replace(/[\s,.;:]+$/, "")}…”`;
};
const where = (p: unknown): string => {
  if (typeof p === "string") return p;
  if (p && typeof p === "object") {
    const o = p as { selector?: string; x?: number; y?: number };
    if (o.selector) return o.selector;
    if (typeof o.x === "number") return `${o.x},${o.y}`;
  }
  return "the page";
};

/** One step in a few plain words, the way a person would say what happened. */
export function sayAction(st: RawStep): string | null {
  switch (st.action) {
    case "click": return `click ${where(st.selector ?? st.at)}`;
    case "hover": return `point at ${where(st.selector ?? st.at)}`;
    case "type": case "fill": return `type ${quote(String(st.text ?? ""))}`;
    case "select": return `choose ${quote(String(st.value ?? ""))}`;
    case "keyboard": return `press ${String(st.key ?? "")}`;
    case "navigate": return `go to ${String(st.url ?? "")}`;
    case "reload": return "reload the page";
    case "scroll": return `scroll${st.to ? ` to ${where(st.to)}` : ""}`;
    case "drag": return `drag ${where(st.from)} to ${where(st.to)}`;
    case "upload": {
      const files = Array.isArray(st.files) ? st.files : [st.files];
      return `drop in ${files.map((f) => path.basename(String(f))).join(", ")}`;
    }
    case "download": return "download";
    default: return null;
  }
}

/** Read the story a demo tells: its title, each scene's line, the actions the
    line leads into, and the waits either side of them. Plain YAML, not the
    full schema — a north star from an older Retake still has a story. */
export function readStory(manifestPath: string): Story {
  const file = expand(manifestPath);
  const doc = (YAML.parse(fs.readFileSync(file, "utf8")) ?? {}) as Record<string, unknown>;
  const steps = (Array.isArray(doc.steps) ? doc.steps : []) as RawStep[];
  const vo = doc.voiceover && typeof doc.voiceover === "object" ? doc.voiceover as { script?: string; captionScript?: string } : null;
  const paragraphs = vo?.script ? vo.script.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean) : [];
  const shown = vo?.captionScript ? vo.captionScript.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean) : [];
  const captionsOn = doc.captions !== undefined && doc.captions !== false;
  const telling: Story["telling"] = paragraphs.length ? "narrated" : captionsOn ? "captioned" : "silent";

  const scenes: StoryScene[] = [];
  let narrated = 0;
  let cur: (StoryScene & { seenAction: boolean; trailing: number }) | null = null;
  const close = () => {
    if (!cur) return;
    const { seenAction: _s, trailing, ...sc } = cur;
    scenes.push({ ...sc, holdMs: cur.seenAction ? trailing : 0 });
    cur = null;
  };
  for (const st of steps) {
    if (!st || typeof st !== "object") continue;
    if (st.action === "scene") {
      close();
      const caption = typeof st.caption === "string" && st.caption.trim() ? st.caption.trim() : undefined;
      const voice = caption && paragraphs.length ? paragraphs[narrated] : undefined;
      const onScreen = caption && shown.length ? shown[narrated] : caption;
      if (caption) narrated++;
      cur = {
        label: String(st.label ?? `scene ${scenes.length + 1}`),
        ...(voice ? { voice } : {}),
        ...(captionsOn && onScreen ? { caption: onScreen } : !paragraphs.length && onScreen ? { caption: onScreen } : {}),
        ...(typeof st.holdMs === "number" ? { captionMs: st.holdMs } : {}),
        actions: [], leadMs: Number(st.pauseAfter ?? 0) || 0, holdMs: 0, seenAction: false, trailing: 0,
      };
      continue;
    }
    if (!cur) continue;   // setup before the first scene is not part of the story
    const c = cur as StoryScene & { seenAction: boolean; trailing: number };
    const pause = Number(st.pauseAfter ?? 0) || 0;
    if (st.action === "wait") {
      const ms = Number(st.ms ?? 1000) || 0;
      if (c.seenAction) c.trailing += ms; else c.leadMs += ms;
      continue;
    }
    if (st.action && VISIBLE.has(st.action)) {
      const said = sayAction(st);
      if (said) c.actions.push(said);
      c.seenAction = true;
      c.trailing = pause;
      continue;
    }
    if (c.seenAction) c.trailing += pause;
  }
  close();
  return {
    manifest: file,
    ...(typeof doc.title === "string" ? { title: doc.title } : {}),
    telling,
    cards: Boolean(doc.intro || doc.outro),
    scenes,
  };
}

const secs = (ms: number) => `${(ms / 1000).toFixed(ms % 1000 === 0 ? 0 : 1)}s`;

/** The story as an agent reads it: one block per scene, then the rule. */
export function describeStory(story: Story, o: { name?: string; video?: string; link?: string; at?: (number | undefined)[]; rule?: boolean } = {}): string {
  const lines: string[] = [];
  const heading = o.name ? `“${o.name}”` : "the north star";
  lines.push(`${heading}${story.title ? ` — ${story.title}` : ""} · ${story.telling}, ${story.scenes.length} scene${story.scenes.length === 1 ? "" : "s"}${story.cards ? ", opening and closing cards" : ""}`);
  if (o.video) lines.push(`  video     ${o.video.replace(os.homedir(), "~")}`);
  lines.push(`  its demo  ${story.manifest.replace(os.homedir(), "~")}`);
  if (o.link) lines.push(`  posted    ${o.link}`);
  lines.push("");
  for (const [i, sc] of story.scenes.entries()) {
    const at = o.at?.[i];
    lines.push(`  ${i + 1}. ${sc.label}${at !== undefined ? ` · from ${at.toFixed(1)}s` : ""}`);
    if (sc.voice) lines.push(`     voice    ${quote(sc.voice, 220)}`);
    if (sc.caption) lines.push(`     caption  ${quote(sc.caption, 120)}${sc.captionMs ? ` — up for ${secs(sc.captionMs)}, then gone` : ""}`);
    if (!sc.voice && !sc.caption) lines.push(`     (no line)`);
    lines.push(`     then     ${sc.actions.length ? sc.actions.join(" → ") : "nothing is done — the screen is held"}`);
    lines.push(`     timing   ${secs(sc.leadMs)} for the line to land before the first action · ${secs(sc.holdMs)} held on the result`);
  }
  if (o.rule !== false) {
    lines.push("");
    lines.push(`  ${NORTH_STAR_RULE}`);
  }
  return lines.join("\n");
}

/* ─── which manifest is behind a video ───────────────────────────────────── */

/** The demo file behind a video: the one whose rendered output IS this video
    (same folder, or a render of the same size — a copy moved to where the
    person posts from), else one with the same base name in demos/. */
export function manifestForVideo(video: string, demosDir: string): string | undefined {
  const v = expand(video);
  const size = (() => { try { return fs.statSync(v).size; } catch { return -1; } })();
  const dir = path.dirname(v);
  const base = path.basename(v).replace(/\.[^.]+$/, "");
  const roots = [...new Set([path.dirname(path.resolve(demosDir)), path.dirname(path.dirname(dir))])];
  // 1 · rendered right here: outputs/<name>/demo.mp4 → demos/<name>.yaml
  for (const root of roots) {
    const own = path.join(root, "demos", `${path.basename(dir)}.yaml`);
    if (path.basename(v) === "demo.mp4" && fs.existsSync(own)) return own;
  }
  if (path.basename(v) === "demo.mp4" && fs.existsSync(path.join(dir, "manifest.used.yaml"))) return path.join(dir, "manifest.used.yaml");
  // 2 · a render the same size as this file, in the workspace's outputs/.
  if (size > 0) {
    const outputs = path.join(path.dirname(path.resolve(demosDir)), "outputs");
    let names: string[] = [];
    try { names = fs.readdirSync(outputs); } catch { /* no outputs */ }
    for (const n of names) {
      const own = path.join(path.resolve(demosDir), `${n}.yaml`);
      if (!fs.existsSync(own)) continue;
      try {
        const facts = JSON.parse(fs.readFileSync(path.join(outputs, n, "facts.json"), "utf8")) as { sizes?: Record<string, number> };
        if (facts.sizes?.["demo.mp4"] === size) return own;
      } catch { /* not rendered */ }
    }
  }
  // 3 · the same base name in demos/.
  const same = path.join(path.resolve(demosDir), `${base}.yaml`);
  if (fs.existsSync(same)) return same;
  return undefined;
}

/** Where each scene starts in the video. Exact when the render recorded it
    (facts.json beside the video, or the demo's own output); else read off the
    take and fitted to the video's length — marked as an estimate. */
export function sceneTimes(video: string, manifest: string | undefined, seconds: number, count: number): { at: number[]; exact: boolean } | null {
  const v = expand(video);
  const facts = (f: string) => { try { return JSON.parse(fs.readFileSync(f, "utf8")) as { scenes?: { at: number }[]; sizes?: Record<string, number> }; } catch { return null; } };
  const size = (() => { try { return fs.statSync(v).size; } catch { return -1; } })();
  const candidates: string[] = [path.join(path.dirname(v), "facts.json")];
  let outDir: string | undefined;
  if (manifest) {
    const m = expand(manifest);
    const name = path.basename(m).replace(/\.ya?ml$/, "");
    outDir = path.basename(m) === "manifest.used.yaml" ? path.dirname(m) : path.join(path.dirname(path.dirname(m)), "outputs", name);
    candidates.push(path.join(outDir, "facts.json"));
  }
  for (const c of candidates) {
    const f = facts(c);
    if (f?.scenes?.length && (c === candidates[0] ? true : f.sizes?.["demo.mp4"] === size)) return { at: f.scenes.map((s) => s.at), exact: true };
  }
  if (!outDir) return null;
  try {
    const take = JSON.parse(fs.readFileSync(path.join(outDir, "take.json"), "utf8")) as { timeline: { action: string; start: number }[]; trimBefore?: number; duration?: number };
    const raw = take.timeline.filter((t) => t.action === "scene").map((t) => Math.max(0, t.start - (take.trimBefore ?? 0)));
    if (!raw.length || raw.length !== count) return null;
    const doc = YAML.parse(fs.readFileSync(expand(manifest!), "utf8")) as { intro?: { ms?: number }; outro?: { ms?: number } };
    const intro = doc?.intro ? (doc.intro.ms ?? 2600) / 1000 : 0;
    const outro = doc?.outro ? (doc.outro.ms ?? 2600) / 1000 : 0;
    const body = Math.max(1, seconds - intro - outro);
    const length = Math.max(raw[raw.length - 1] + 1, (take.duration ?? 0) - (take.trimBefore ?? 0));
    // The render may pace the take (idle compressed, narration holds), so the
    // take's clock is fitted to the body of the video rather than trusted.
    const k = length > body ? body / length : 1;
    return { at: raw.map((t) => Math.round((intro + t * k) * 10) / 10), exact: false };
  } catch {
    return null;
  }
}

/* ─── the person's library of approved cuts ──────────────────────────────── */

export type Liked = {
  name: string;
  video: string;
  manifest?: string;
  link?: string;
  /** Scene starts in the video, seconds, read when it was added. */
  scenes?: number[];
  exact?: boolean;
  added: string;
};

export type NorthStar = Liked & { builtin?: boolean };

/** Per user, beside Retake's other state (~/.config/retake) — the person's
    approved cuts follow them into every project, and never into a repo. */
export const libraryFile = (env: NodeJS.ProcessEnv = process.env) => path.join(stateDir(env), "north-stars.json");

export function readLibrary(env: NodeJS.ProcessEnv = process.env): Liked[] {
  try {
    const d = JSON.parse(fs.readFileSync(libraryFile(env), "utf8")) as { liked?: Liked[] };
    return Array.isArray(d.liked) ? d.liked : [];
  } catch {
    return [];
  }
}

function writeLibrary(liked: Liked[], env: NodeJS.ProcessEnv = process.env): void {
  const f = libraryFile(env);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ liked }, null, 2) + "\n");
}

/** "my Ovid Library one", "Ovid library", "ovid-library" → one key. */
export function likeKey(name: string): string {
  return name.toLowerCase()
    .replace(/[’']s\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/^\s*(like\s+)?(my|the|our)\s+/, "")
    .replace(/\s+(one|demo|video|cut)\s*$/, "")
    .trim();
}

/** Retake's two defaults, shipped with the package: a project with no north
    star of its own is shown one of these, by the routine's voice. */
export const BUILT_IN_DIR = path.join(PKG_ROOT, "assets", "north-stars");
export function builtIns(): NorthStar[] {
  const out: NorthStar[] = [];
  for (const name of ["captioned", "narrated"] as const) {
    const video = path.join(BUILT_IN_DIR, `${name}.mp4`);
    const manifest = path.join(BUILT_IN_DIR, `${name}.yaml`);
    let scenes: number[] | undefined;
    try { scenes = (JSON.parse(fs.readFileSync(path.join(BUILT_IN_DIR, `${name}.json`), "utf8")) as { scenes: { at: number }[] }).scenes.map((s) => s.at); } catch { /* none */ }
    out.push({ name, video, manifest, ...(scenes ? { scenes, exact: true } : {}), added: "built in", builtin: true });
  }
  return out;
}

/** Which default a routine gets: a voice narrates, silence is captioned. */
export function defaultNorthStar(voice: string | undefined): "captioned" | "narrated" {
  return !voice || voice === "silent" ? "captioned" : "narrated";
}

/** A name from the person's library first, then Retake's defaults. Exact
    (after `likeKey`) wins; else the one entry whose key contains it. */
export function findLiked(name: string, env: NodeJS.ProcessEnv = process.env): NorthStar | null {
  const k = likeKey(name);
  if (!k) return null;
  const all: NorthStar[] = [...readLibrary(env), ...builtIns()];
  const exact = all.find((l) => likeKey(l.name) === k);
  if (exact) return exact;
  const near = all.filter((l) => likeKey(l.name).includes(k) || k.includes(likeKey(l.name)));
  return near.length === 1 ? near[0] : null;
}

export function addLiked(entry: Omit<Liked, "added">, env: NodeJS.ProcessEnv = process.env): Liked {
  if (!likeKey(entry.name)) throw new Error("give it a name a person would say — “Ovid Library”");
  if (["captioned", "narrated"].includes(likeKey(entry.name))) throw new Error(`“${entry.name}” is one of Retake's own defaults — pick another name`);
  const video = expand(entry.video);
  if (!fs.existsSync(video)) throw new Error(`no such video: ${video}`);
  const manifest = entry.manifest ? expand(entry.manifest) : undefined;
  if (manifest && !fs.existsSync(manifest)) throw new Error(`no such demo file: ${manifest}`);
  const liked: Liked = { ...entry, video, ...(manifest ? { manifest } : {}), added: new Date().toISOString().slice(0, 10) };
  const rest = readLibrary(env).filter((l) => likeKey(l.name) !== likeKey(entry.name));
  writeLibrary([...rest, liked], env);
  return liked;
}

export function removeLiked(name: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const all = readLibrary(env);
  const rest = all.filter((l) => likeKey(l.name) !== likeKey(name));
  if (rest.length === all.length) return false;
  writeLibrary(rest, env);
  return true;
}

/** The library as a person reads it. */
export function describeLibrary(env: NodeJS.ProcessEnv = process.env): string {
  const mine = readLibrary(env);
  const lines: string[] = [];
  if (mine.length) {
    lines.push("your approved demos — say “like my <name> one” in any project:");
    const w = Math.max(...mine.map((l) => l.name.length));
    for (const l of mine) {
      const gone = !fs.existsSync(l.video) ? "  ✗ the video isn't there any more" : !l.manifest ? "  · no demo file: its format only, not its story" : l.manifest && !fs.existsSync(l.manifest) ? "  ✗ its demo file isn't there any more" : "";
      lines.push(`  ${l.name.padEnd(w)}  ${l.video.replace(os.homedir(), "~")}${l.link ? `  ${l.link}` : ""}${gone}`);
    }
  } else {
    lines.push("no approved demos of your own yet — `retake demo like add \"<name>\" <video> [--manifest <yaml>] [--link <url>]`");
  }
  lines.push("");
  lines.push("Retake's defaults, for a project with none of its own: captioned (silent routines), narrated (a voice).");
  return lines.join("\n");
}

/** A story to hand an agent for one north star, with its scene times when
    known. Null when it has no demo file to read a story from. */
export function storyFor(ns: { video: string; manifest?: string; scenes?: number[]; exact?: boolean }): { story: Story; at?: number[]; exact: boolean } | null {
  if (!ns.manifest || !fs.existsSync(ns.manifest)) return null;
  const story = readStory(ns.manifest);
  if (ns.scenes?.length === story.scenes.length) return { story, at: ns.scenes, exact: ns.exact ?? false };
  return { story, exact: false };
}

/* ─── what an agent is handed ────────────────────────────────────────────── */

type RoutineLike = { voice?: string; reference?: string; referenceManifest?: string; referenceName?: string };

export type Resolved = {
  /** Where it came from: the project's own, the library, or a default. */
  from: "own" | "library" | "default";
  name: string;
  video: string;
  manifest?: string;
  link?: string;
  scenes?: number[];
  exact?: boolean;
  /** The project's own reference is set but its file is not there. */
  missing?: string;
};

/** The north star an agent should copy, for this routine — or for a name the
    person said. A project's own always wins; a missing one is said, and the
    default stands in for the story only (it is never judged against). */
export function resolveNorthStar(r: RoutineLike | undefined, root: string, like?: string, env: NodeJS.ProcessEnv = process.env): Resolved | { unknown: string } {
  if (like) {
    const l = findLiked(like, env);
    if (!l) return { unknown: like };
    return { from: l.builtin ? "default" : "library", name: l.name, video: l.video, manifest: l.manifest, link: l.link, scenes: l.scenes, exact: l.exact };
  }
  const fallback = (missing?: string): Resolved => {
    const d = builtIns().find((b) => b.name === defaultNorthStar(r?.voice))!;
    return { from: "default", name: d.name, video: d.video, manifest: d.manifest, scenes: d.scenes, exact: d.exact, ...(missing ? { missing } : {}) };
  };
  if (r?.reference) {
    const video = path.resolve(root, r.reference.replace(/^~(?=$|\/)/, os.homedir()));
    if (!fs.existsSync(video)) return fallback(`the reference isn't at ${video}, so nothing was compared`);
    const manifest = r.referenceManifest ? path.resolve(root, r.referenceManifest.replace(/^~(?=$|\/)/, os.homedir())) : undefined;
    const lib = r.referenceName ? findLiked(r.referenceName, env) : null;
    return { from: "own", name: r.referenceName ?? path.basename(video), video, manifest, link: lib?.link, scenes: lib && lib.video === video ? lib.scenes : undefined, exact: lib?.exact };
  }
  return fallback();
}

/** Scene starts for a resolved north star: recorded, read off its render or
    take, or — last — spread evenly over the video. */
export async function timesFor(ns: Resolved, story: Story): Promise<{ at: number[]; exact: boolean; seconds: number }> {
  const { measure } = await import("./routine.js");
  const { ffmpegBin } = await import("./media-bin.js");
  const [m] = await measure([{ name: "reference", file: ns.video }], ffmpegBin());
  const n = story.scenes.length;
  if (ns.scenes?.length === n) return { at: ns.scenes, exact: ns.exact ?? false, seconds: m.seconds };
  const t = sceneTimes(ns.video, ns.manifest, m.seconds, n);
  if (t) return { ...t, seconds: m.seconds };
  const intro = story.cards ? 2.6 : 0;
  const body = Math.max(1, m.seconds - 2 * intro);
  return { at: story.scenes.map((_s, i) => Math.round((intro + (body * i) / Math.max(1, n)) * 10) / 10), exact: false, seconds: m.seconds };
}

/** The north-star part of the `routine` tool's answer. */
export async function northStarBrief(r: RoutineLike | undefined, root: string, env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const ns = resolveNorthStar(r, root, undefined, env) as Resolved;
  const out: string[] = ["────────── north star — read it before writing a step ──────────", ""];
  if (ns.missing) out.push(`✗ ${ns.missing}. Every cut is "not compared" until \`retake demo routine reference <video>\` sets it again. Until then, the story below is Retake's ${ns.name} default.`, "");
  else if (ns.from === "default") out.push(`This project has no north star of its own, so it uses Retake's ${ns.name} default (picked by the routine's voice: ${ns.name === "captioned" ? "silent, so the captions carry it" : "narrated"}). Its story and pacing — never its colours.`, "");
  else out.push(`This project's own north star. Watch it with \`look_reference\` before writing a step.`, "");
  const s = ns.manifest && fs.existsSync(ns.manifest) ? readStory(ns.manifest) : null;
  if (s) {
    let at: number[] | undefined;
    try { at = (await timesFor(ns, s)).at; } catch { /* no video to time */ }
    out.push(describeStory(s, { name: ns.name, video: ns.video, link: ns.link, at }));
  } else {
    out.push(`${ns.video}\n  no demo file behind it, so only its format is known — \`retake demo routine reference <video> --manifest <yaml>\` gives agents its story.`);
    out.push("", `  ${NORTH_STAR_RULE}`);
  }
  out.push("", `  \`look_reference\` shows its frames at each scene's start. ${LIKE_HOW}`);
  const mine = readLibrary(env);
  out.push(`  The person's approved demos: ${mine.length ? mine.map((l) => `“${l.name}”`).join(", ") : "none yet"}; Retake's defaults: “captioned”, “narrated”.`);
  out.push("  Format — size, length, loudness — is not what makes a demo good; the story is.");
  return out.join("\n");
}
