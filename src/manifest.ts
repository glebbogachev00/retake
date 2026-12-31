/**
 * The demo manifest — the one file a human (or later, an agent) writes.
 *
 * It is a superset of a testreel recording definition: the browser/steps
 * vocabulary is testreel's, plus Retake's own layers on top:
 *   - `seed`     what state the app should be in before the camera rolls
 *   - `scene`    step markers that become burned-in captions + the proof log
 *   - `outputs`  which artifacts to produce and how
 */
import { appAddress, nativeTargetProblem } from "./native-target.js";
import { LOGIN_FIELDS, readLogin, siteOf } from "./logins.js";
import fs from "node:fs";
import { createHmac } from "node:crypto";
import path from "node:path";
import YAML from "yaml";
import { z } from "zod";
import { DEFAULT_PRESET, PRESETS, type Layout, type Preset } from "./presets.js";

const Selector = z.string().min(1);

export const ActionProof = z.object({
  /** A post-action state that a viewer can actually see. Dry and record both
      reject the action when this state was already true or never arrives. */
  selector: Selector,
  state: z.enum(["visible", "hidden", "active", "checked", "text", "attribute"]),
  value: z.string().optional(),
  attribute: z.string().optional(),
  change: z.boolean().default(true),
  timeout: z.number().int().min(100).max(15_000).default(2000),
}).superRefine((proof, ctx) => {
  if (proof.state === "text" && proof.value === undefined) {
    ctx.addIssue({ code: "custom", message: "text proof needs `value`" });
  }
  if (proof.state === "attribute" && (!proof.attribute || proof.value === undefined)) {
    ctx.addIssue({ code: "custom", message: "attribute proof needs `attribute` and `value`" });
  }
});

/** Where a pointer goes: a selector (its centre), a raw viewport point, or a
    selector plus an offset. Points are resolved by reading the rect in the
    page rather than through Playwright's locator engine, because canvas
    editors (Blockly, PixiJS) intercept pointer events and make ordinary
    locators time out. */
export const Point = z.union([
  Selector,
  z.object({ x: z.number(), y: z.number() }),
  z.object({ selector: Selector, dx: z.number().default(0), dy: z.number().default(0) }),
]);
export type Point = z.infer<typeof Point>;

const Base = z.object({
  /** ms to rest after the step. */
  pauseAfter: z.number().nonnegative().optional(),
  /** Selector to wait for before running the step. */
  waitFor: Selector.optional(),
  timeout: z.number().positive().optional(),
  /** This step handles a secret. Its text is never logged, never written to the
      proof log, and never echoed to the UI. Put the value in .env and reference
      it as ${VAR} — do not paste passwords into a manifest. */
  secret: z.boolean().optional(),
});

/**
 * Every step is strict: a key Retake does not know is a mistake, never a note.
 *
 * zod strips unknown keys by default, so `{ action: scroll, selector: "…" }` —
 * when the key is `to:` — validated, dry-ran green, and then scrolled to the
 * origin on every take. Green and wrong is the worst result a checker can
 * give, and it is also how two videos in one routine stop matching: one
 * manifest's typo silently turns a setting off for that video alone.
 */
export const Step = z.discriminatedUnion("action", [
  Base.extend({ action: z.literal("wait"), ms: z.number().nonnegative().default(1000) }).strict(),
  Base.extend({
    action: z.literal("click"),
    selector: Selector.optional(),
    at: Point.optional(),
    proof: ActionProof.optional(),
    /** Optional waypoints for a deliberate curved/stepped pointer route.
        The final destination remains `at`; waypoints only shape the travel. */
    via: z.array(Point).max(8).optional(),
    zoom: z.number().positive().optional(),
  }).strict(),
  Base.extend({
    action: z.literal("type"),
    selector: Selector,
    text: z.string(),
    delay: z.number().nonnegative().optional(),
    clear: z.boolean().optional(),
  }).strict(),
  Base.extend({ action: z.literal("fill"), selector: Selector, text: z.string() }).strict(),
  Base.extend({ action: z.literal("hover"), selector: Selector.optional(), at: Point.optional(), via: z.array(Point).max(8).optional() }).strict(),
  /** Scroll by a pixel delta, or `to` a selector — which computes the delta so
      the element lands where you want it and animates there, so the viewer sees
      the page move rather than jumping. */
  /** Press at one point, move, release: the gesture that block editors,
      canvases and sortable lists are built on. The cursor overlay gets two
      keyframes (start, end) while the page gets many small moves, so a drag
      costs the overlay no more than a click does. */
  Base.extend({
    action: z.literal("drag"),
    from: Point,
    to: Point,
    /** Intermediate mouse moves. The page needs several to believe a drag. */
    steps: z.number().int().min(4).max(60).default(16),
    /** Pause after pressing, before moving. Some editors need it. */
    holdMs: z.number().int().min(0).max(2000).default(120),
    /** How long the move takes, ms. */
    durationMs: z.number().int().min(120).max(6000).default(700),
  }).strict(),
  Base.extend({
    action: z.literal("scroll"),
    x: z.number().optional(),
    y: z.number().optional(),
    /** A selector to bring into view, or "top" / "bottom" of the page.
        (x/y are a relative nudge in pixels — y: 0 moves nothing.) */
    to: z.union([z.literal("top"), z.literal("bottom"), Selector]).optional(),
    /** Where the target should end up: top | center (default) | bottom. */
    align: z.enum(["top", "center", "bottom"]).default("center"),
    /** How fast to move. 1 is the default 600ms; below 1 is slower, so
        `speed: 0.4` takes 1.5s. A long scroll at full speed reads as a jump —
        slow it down and the viewer can follow what went past. */
    speed: z.number().positive().max(4).optional(),
  }).strict(),
  /** Choose an option in a <select>. A form-heavy app is mostly dropdowns, and
      without this a demo of one has to fake them with evaluate. */
  Base.extend({
    action: z.literal("select"),
    selector: Selector,
    /** The option's value, or its visible label — whichever the page uses. */
    value: z.string(),
  }).strict(),
  Base.extend({
    action: z.literal("zoom"),
    selector: Selector.optional(),
    scale: z.number().positive().default(2),
    x: z.number().optional(),
    y: z.number().optional(),
    duration: z.number().positive().optional(),
  }).strict(),
  /** A key: tapped, or held for `holdMs` — how a game is walked, not typed.
      Movement in a game is a key held down; a tap moves nothing. */
  Base.extend({ action: z.literal("keyboard"), key: z.string().min(1), holdMs: z.number().int().min(1).max(10_000).optional() }).strict(),
  Base.extend({ action: z.literal("navigate"), url: z.string().min(1) }).strict(),
  /** Reload the page, shown as one: the arrow presses a small "Refresh" pill at the top centre, the page dips
      and says "Refreshed" as it comes back. For a demo of what survives a refresh. */
  Base.extend({ action: z.literal("reload") }).strict(),
  Base.extend({ action: z.literal("screenshot"), name: z.string().optional() }).strict(),
  /** Attach local files to a file input (no OS dialog is involved). */
  Base.extend({ action: z.literal("upload"), selector: Selector, files: z.union([z.string(), z.array(z.string())]) }).strict(),
  /** Click something that downloads, and catch the file. Saved next to the
      video as downloads/<name>; `expect` fails the step if the name mismatches. */
  Base.extend({ action: z.literal("download"), selector: Selector.optional(), saveAs: z.string().optional(), expect: z.string().optional() }).strict(),
  /** Wait for a selector to appear (Retake extra; the thing testreel's JSON lacks
      for AI-driven apps whose next screen arrives whenever the model answers). */
  /** Wait for a real result. A bare selector resolves the instant the element
      exists, which is the wrong moment three ways, all of them seen in the
      field: the element is a shell that streams its text in afterwards; the
      element is the PREVIOUS run\'s banner still on screen; the element is
      there but the app is still busy. Hence: */
  Base.extend({
    action: z.literal("waitFor"),
    selector: Selector,
    /** Wait for it to go AWAY instead of appear — the fix for waiting on a
        stale success banner from the previous action. */
    gone: z.boolean().default(false),
    /** Resolve only once the subtree has stopped changing for this long.
        This is how you wait for a streamed reply to finish. */
    stableMs: z.number().min(50).max(30_000).optional(),
    /** Resolve only once it holds at least this much text. */
    minChars: z.number().int().positive().optional(),
  }).strict(),
  /** Run JS in the page (Retake extra). Used for seeding, hiding chrome, etc. */
  Base.extend({ action: z.literal("evaluate"), script: z.string().min(1) }).strict(),
  /** Change what a stubbed endpoint answers, mid-take. This is how a demo shows
      something *arriving*: the queue is empty, an action happens, the stub is
      swapped, the next poll shows the new row. */
  Base.extend({
    action: z.literal("stub"),
    url: z.string().min(1),
    method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).optional(),
    status: z.number().int().optional(),
    json: z.unknown().optional(),
    from: z.string().optional(),
  }).strict(),
  /** Point at something while the take holds: an animated ring and an optional
      label, drawn at render time from the box recorded here. Sparingly — one
      per scene at most; the captions carry the story. */
  Base.extend({
    action: z.literal("callout"),
    selector: Selector.optional(),
    at: Point.optional(),
    label: z.string().max(60).optional(),
    ms: z.number().positive().max(8000).default(2200),
  }).strict(),
  /** A named beat. Timestamps go into the proof log; `caption` gets burned into
      the video from this moment until the next scene (or `holdMs`). */
  Base.extend({
    action: z.literal("scene"),
    label: z.string().min(1),
    /** What a person should be able to SEE at this moment, in plain words —
        "the board shows two items", "the Continue button is readable against
        its background". `retake demo verify` puts this question to a vision model
        against the scene's own still and fails the run if the answer is no.
        
        Deliberately a question about the PICTURE, not a selector. Every
        regression worth catching this way was DOM-correct and visually wrong:
        an animation frozen half-drawn, an icon that 404'd, a card that fell
        out of its grid, dark text on a dark pill. A selector assertion passes
        all four.
        
        Keep it answerable yes/no from one frame. "Is this page OK" is not a
        question, it is a wish. */
    expect: z.union([z.string(), z.array(z.string())]).optional(),
    /** Move this scene's marker in the finished video, in milliseconds
        (negative = earlier). RENDER-TIME: it shifts where the caption, the
        still and the thumbnail land, and never costs a new recording. A
        caption that arrives a beat late is a re-render, not a re-take. */
    nudge: z.number().int().min(-60_000).max(60_000).optional(),
    caption: z.string().optional(),
    /** For the person you send the video to, not for the video: shown under
        it on a share page (`retake demo share`). Never drawn on a frame. */
    notes: z.string().optional(),
    holdMs: z.number().positive().optional(),
    /** Where the camera looks during this scene. Omitted → the manifest's
        `camera` policy (auto = focus on the last selector used, static = none). */
    camera: z
      .union([z.literal("static"), z.literal("auto"), z.object({
        focus: Selector.optional(),
        zoom: z.number().min(1).max(3).optional(),
        /** Hold the focused view, then ease back to the full frame. Render-time. */
        holdMs: z.number().int().min(0).max(30_000).optional(),
        /** Duration of both the zoom-in and zoom-out transition. Render-time. */
        easeMs: z.number().int().min(200).max(3000).optional(),
      })])
      .optional(),
  }).strict()
]).superRefine((st, ctx) => {
  if ((st.action === "click" || st.action === "hover" || st.action === "callout") && !st.selector && !st.at) {
    ctx.addIssue({ code: "custom", message: `${st.action} needs either a selector or an \`at\` point` });
  }
});
export type Step = z.infer<typeof Step>;

/** Answer a network call with canned data for the length of a take.
    Lets a demo show populated screens when the real backend is unavailable,
    rate-limited, or full of data you must not put on camera. Every stubbed
    pattern is named in the proof log — a take never hides that it was faked. */
export const Stub = z.object({
  /** Glob or regex-ish pattern, Playwright style: "**\/api/requests*". */
  url: z.string().min(1),
  /** Only intercept this method; other methods pass through to the app. */
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).optional(),
  status: z.number().int().default(200),
  /** Inline JSON, or a file next to the manifest. One of the two. */
  json: z.unknown().optional(),
  from: z.string().optional(),
  contentType: z.string().default("application/json; charset=utf-8"),
});
export type Stub = z.infer<typeof Stub>;

export const Seed = z.discriminatedUnion("kind", [
  /** Write a JSON document to a file before the app is touched. Good for apps
      with a file-backed sync hub (Capture: SYNC_DATA_DIR/sync.json). */
  z.object({
    kind: z.literal("file"), path: z.string(), from: z.string(),
    /** Resolve "-12d", "+6h", "now" strings in the JSON to epoch ms at seed
        time, so a fixture that says "three days ago" still says it next
        month. Every app with relative dates in its UI needs this. */
    relativeDates: z.boolean().default(false),
  }),
  /** Run JS in the page before recording starts, then reload. Good for
      IndexedDB / localStorage-backed apps. `from` is a JSON file exposed as
      `window.__seed` for the script. */
  z.object({ kind: z.literal("evaluate"), script: z.string(), from: z.string().optional() }),
  /** Shell command run before recording (e.g. `curl -X POST …/reset`). */
  z.object({ kind: z.literal("command"), run: z.string() }),
]);
export type Seed = z.infer<typeof Seed>;

export const ManifestShape = z.object({
  name: z.string().regex(/^[a-z0-9-]+$/, "kebab-case only"),
  title: z.string().optional(),
  /** What this take shows and why, for whoever it is sent to. A share page
      (`retake demo share`) puts it under the video; the video never carries it. */
  notes: z.string().optional(),
  /** Where the demo happens: a web page. Or, instead, `app:`. */
  url: z.string().url().optional(),
  /** A Mac app to record instead of a web page: its name as in /Applications
      ("TextEdit") or its bundle id ("com.apple.TextEdit"). Exactly one of
      `url` and `app`. Targets are then role=button[name="…"], not CSS. */
  app: z.string().min(1).optional(),
  /** App demos only. `fresh` quits the app and starts it again before the
      take, so it opens in a known state; `reuse` (the default) keeps it
      running as it is. */
  launch: z.enum(["fresh", "reuse"]).optional(),
  /** Quality preset — the publishing format. Fields below override it. */
  preset: z.enum(Object.keys(PRESETS) as [string, ...string[]]).default(DEFAULT_PRESET),
  /** Recording viewport (video pixels). Default = the preset's canvas. Give a
      narrow app a narrower viewport (e.g. 1240×1080 for a 620px column at 2×)
      and the card layout centres it in the canvas. */
  viewport: z.object({ width: z.number().int(), height: z.number().int() }).optional(),
  /** CSS zoom applied to the page (2 → app sees half the canvas in CSS px, renders crisp). */
  scale: z.number().min(0.5).max(4).optional(),
  fps: z.number().int().min(10).max(60).optional(),
  crf: z.number().int().min(10).max(35).optional(),
  /** band (default): the site fills the frame, caption strip below · card: the recording framed on a soft canvas · overlay-*: caption over the video · none */
  layout: z.enum(["band", "card", "overlay-bottom", "overlay-top", "none"]).optional(),
  /** auto: each scene zooms toward the last element the demo touched · static: no camera moves. */
  /** Compress at render what nobody watches. A waitFor/navigate that made
      the viewer sit through N seconds is shown as ~keepSeconds (real start,
      then a fast-forward); a long typing run keeps its start and its finish
      at real speed and accelerates the middle (every keystroke is a
      round-trip, so a real sentence costs ~5s of video). The author's own
      `wait` steps are pacing and are never touched. Off by default. */
  compressIdle: z.union([z.boolean(), z.object({ keepSeconds: z.number().min(0.8).max(5).default(1.5) })]).default(false),
  /** What this take is FOR, and it changes what is allowed to be in it.
      `demo` (the default) proves an interaction: direct, legible, minimally
      framed — a title card or music in a demo is noise. `launch` presents
      the product, so cards, music, emphasis and a branded ending are
      legitimate, and each one still has to earn the second it costs.
      Retake never upgrades a demo to a launch on its own. */
  mode: z.enum(["demo", "launch"]).default("demo"),
  /** Narrated videos default to a real walkthrough: each spoken beat must
      contain a visible state-changing action. `presentation` is an explicit
      opt-out for announcements/title reels whose subject is intentionally
      static. Never use it to make a tutorial validate. */
  interactionStyle: z.enum(["walkthrough", "presentation"]).default("walkthrough"),
  /** How typed text lands. `natural` is the per-step default (~80ms a key);
      `brisk` is the launch rhythm — fast keys (~22ms), the pauses carrying
      the meaning instead. A step's own `delay` always wins. */
  typing: z.enum(["natural", "brisk"]).default("natural"),
  /** The captions, read aloud (edge-tts). Each scene's caption is synthesized
      and placed at the scene's start; music ducks under it. The captions are
      the script — there is nothing separate to write. */
  voiceover: z
    .union([
      z.boolean(),
      z.object({
        voice: z.string().default("en-US-JennyNeural"),
        gainDb: z.number().min(-20).max(10).default(0),
        /** Edge TTS speaking-rate adjustment. Keep it bounded so narration
            remains understandable and does not outrun the matching action. */
        ratePercent: z.number().int().min(-50).max(50).default(0),
        /** One continuous script, synthesized as a single performance and
            laid under the whole video — the only shape that keeps prosody.
            Without it, narration is per-scene fragments: prosody resets at
            every line and the read/wait rhythm follows scene boundaries
            instead of speech. Fragments are refused unless `fragments: true`
            says you know. */
        script: z.string().optional(),
        /** Where the performance goes. "start": laid under the whole video
            from the first frame — natural, but nothing lands on its action.
            "scenes": the script is read ONCE (prosody intact), then each
            blank-line-separated paragraph is cut from that performance and
            placed at its narrated scene, in order. One paragraph per
            narrated scene. A paragraph that runs into the next scene is
            reported, never sped up: shorten the line. */
        align: z.enum(["start", "scenes"]).default("start"),
        /** The words the captions show, when they are not the words spoken —
            a translation. Same paragraphs, and ideally the same sentences, as
            `script`: each line is shown while its spoken sentence is said. */
        captionScript: z.string().optional(),
        fragments: z.boolean().default(false),
        /** A person has heard this voice and this script and approved them.
            Synthesis succeeding is not approval. */
        approved: z.boolean().default(false),
      }),
    ])
    .default(false),
  /** A music bed under the whole video, mixed at render time: looped or
      trimmed to fit, faded out over the last moments. The person supplies the
      file (CC0/licensed — it ships inside their video); Retake bundles none. */
  music: z.union([z.string(), z.object({ file: z.string(), gainDb: z.number().min(-40).max(6).default(-14), fadeOutMs: z.number().positive().max(8000).default(1800) })]).optional(),
  /** Title cards, rendered at render time (change them, re-render in seconds).
      The intro's settled frame is also written as cover.png — the poster. */
  intro: z.object({ title: z.string().max(60), subtitle: z.string().max(90).optional(), ms: z.number().positive().max(6000).default(2400) }).optional(),
  /** How the cards join the body. `cut` is what Retake has always done and stays
      the default: a change of default would silently restyle every existing demo.
      A transition costs real time — it eats into the card, not into the demo. */
  transition: z.object({
    style: z.enum(["cut", "fade", "dissolve", "wipeleft", "wiperight", "slideleft", "slideup", "circleopen"]).default("cut"),
    ms: z.number().int().min(120).max(1200).default(400),
  }).default({ style: "cut", ms: 400 }),
  outro: z.object({ title: z.string().max(60), subtitle: z.string().max(90).optional(), ms: z.number().positive().max(6000).default(2000) }).optional(),
  /** Still by default. A zoom is something a person asks for after seeing a
      take, never something that happens to them: a calm demo reads as real
      and can never crop the wrong thing. `auto` eases toward the last thing
      touched; a scene can override either way. */
  camera: z.union([z.literal("auto"), z.literal("static"), z.object({ zoom: z.number().min(1).max(3) })]).default("static"),
  /** Seconds cut from the head/tail of the finished video. Render-only: change
      it and re-render, no re-recording. */
  trim: z.object({ head: z.number().nonnegative().default(0), tail: z.number().nonnegative().default(0) }).prefault({}),
  /** Sign in once, reuse the session. `storageState` is a Playwright state file
      (cookies + localStorage) written after `setup` and loaded on later runs, so
      the login only happens when the file is missing or stale. */
  auth: z
    .object({
      storageState: z.string(),
      maxAgeHours: z.number().positive().default(72),
      /** The sign-in steps themselves. These are the ONLY steps skipped when a
          saved session is reused — `setup` always runs, because it usually
          contains things that have nothing to do with logging in. */
      setup: z.array(Step).default([]),
    })
    .optional(),
  /** Burned-in captions. OFF by default, and deliberately: a caption under
      the app makes a viewer look away from the thing they came to watch, and
      read instead of see. Scene captions are still worth writing — they name
      the beats in the proof log, the shot list and the stills — this only
      controls whether they are painted onto the video. Ask for `captions:
      true` when a viewer genuinely cannot follow without them. */
  captions: z.union([z.boolean(), z.object({ fontSize: z.number().int().optional(), color: z.string().optional() })]).default(false),
  theme: z.object({ background: z.string().optional(), ink: z.string().optional() }).prefault({}),
  /** How the title and end cards look, when they should look like a brand
      rather than like Retake. Ground and ink, the mark above the title, the
      typeface, and the soft circles in opposite corners. Paths are from the
      workspace root, like `music`. Embedded into the card at render, so the
      render never depends on the network. Absent: Retake's own card. */
  card: z.object({
    background: z.string(),
    ink: z.string(),
    logo: z.string().optional(),
    font: z.string().optional(),
    weight: z.number().int().min(100).max(900).default(560),
    ornament: z.enum(["circles", "none"]).default("none"),
    /** The circles' own colour. A tint of the ink cannot reach a pale mint. */
    orb: z.string().optional(),
  }).strict().optional(),
  colorScheme: z.enum(["light", "dark"]).default("light"),
  /** Ask the page for reduced motion. Apps that respect it lose their infinite
      spinners and entrance animations — steadier frames, smaller files. */
  reducedMotion: z.boolean().default(false),
  /** CSS injected before every document in the browser context. Unlike a
      setup/evaluate step, this survives full-page navigation and prevents a
      private balance or transient widget from appearing for even one frame
      before the destination cleanup step runs. */
  persistentCss: z.string().max(50_000).optional(),
  /** Make browser-visible time and randomness repeatable. Useful when a demo
      contains relative dates, generated examples, or randomized ordering. */
  determinism: z.object({
    freezeTime: z.string().datetime({ offset: true }).optional(),
    randomSeed: z.number().int().min(0).max(0xffffffff).optional(),
  }).optional(),
  waitForSelector: Selector.optional(),
  speed: z.number().positive().default(1),
  /** Cursor overlay (testreel). false → none; {style: touch} → tap dot. Size is
      preset-scaled unless set. transitionMs fixes the travel time independently
      of global video speed, for deliberately paced presentation demos. */
  /** cursor.idleHide: fade the cursor out when idle (testreel default). Long
      demos used to lose it (nested-if depth in ffmpeg); the flat cursor
      expressions lifted that, so it is simply on unless you say otherwise. */
  cursor: z.union([z.boolean(), z.object({ style: z.enum(["default", "pointer", "text", "touch"]).optional(), size: z.number().optional(), rippleColor: z.string().optional(), rippleSize: z.number().min(0).optional(), transitionMs: z.number().int().min(100).max(2000).optional(), idleHideMs: z.number().optional(), idleHide: z.boolean().optional() })]).default(true),
  seed: z.array(Seed).default([]),
  /** What a failed step does to the take. "stop" (default): the camera stops
      at the failure, so nobody gets one interaction and ten minutes of
      nothing. "continue": keep rolling — for demos that tolerate a miss. */
  /** A demo that opens a second tab loses its subject: Retake records one
      page. By default new tabs are folded back into this one (window.open and
      target=_blank navigate in place), so the flow stays on camera. Set false
      when a demo genuinely needs a separate window. */
  keepInTab: z.boolean().default(true),
  /** Demos that share live state (one Capture hub, one test account) must
      not run at once: the second take's seed wipes the first take's board
      mid-video. Name the shared thing; takes holding the same name queue. */
  lock: z.string().regex(/^[a-z0-9-]+$/).optional(),
  onFail: z.enum(["stop", "continue"]).default("stop"),
  /** Playback tempo applied at render time: 0.8 slows the whole take for a
      client who needs it gentler; 1.2 tightens it. Cursor and clicks stay in
      sync by construction (they are pixels in the recording); captions are
      retimed to match. Re-render only — never a re-record. */
  tempo: z.number().min(0.5).max(2).default(1),
  /** Hard ceiling on a take, seconds. Unset, it scales with the demo
      (≈10s per step plus the explicit waits, never under 240s): the cap is
      for a take that is stuck, not one that is long. Set it to override. */
  maxSeconds: z.number().int().min(10).max(3600).optional(),
  /** Canned network responses, armed before the first navigation. */
  stub: z.array(Stub).default([]),
  /** Steps run before the camera rolls. */
  setup: z.array(Step).default([]),
  steps: z.array(Step).min(1),
  outputs: z
    .object({
      mp4: z.boolean().default(true),
      /** GIF is opt-in (secondary): true → preset's GIF settings (or 720px/15fps), or give width/fps. */
      gif: z.union([z.boolean(), z.object({ width: z.number().int().optional(), fps: z.number().int().optional() })]).default(false),
      /** Which scene's frame becomes the thumbnail; default = last scene. */
      thumbnail: z.union([z.boolean(), z.object({ scene: z.string() })]).default(true),
      /** A designed poster instead of a bare frame: the thumbnail scene's
          frame in the brand's colour, with the title, a credit line and the
          product's mark. It becomes thumbnail.png; the bare frame is kept as
          frame.png. */
      cover: z.object({
        title: z.string().min(1).max(48),
        subtitle: z.string().max(70).optional(),
        /** A short line above the title — "Student project". */
        kicker: z.string().max(32).optional(),
        /** How long the video opens on the poster before fading into the
            recording, in ms. A poster beside the file is never seen once the
            video is posted; the first frame is. 0 keeps it beside only. */
        open: z.number().int().min(0).max(5000).default(1500),
      }).strict().optional(),
      /** One PNG per scene, into outputs/<name>/stills/. */
      stills: z.boolean().default(true),
    })
    .prefault({}),
});
export const Manifest = ManifestShape.superRefine((m, ctx) => {
  // A synthetic voice is a claim on the person's taste. Retake will not put
  // one in a deliverable until they have heard it and said yes — and will
  // not read the captions as fragments at all, because that is the defect,
  // not the voice: prosody resets every line and the rhythm follows scene
  // boundaries instead of speech.
  if (m.voiceover && m.voiceover !== true && m.voiceover.align === "scenes" && m.voiceover.script) {
    const paragraphs = m.voiceover.script.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean).length;
    const narrated = m.steps.filter((st) => st.action === "scene" && !!st.caption?.trim()).length;
    if (m.voiceover.captionScript) {
      const shown = m.voiceover.captionScript.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).length;
      if (shown !== paragraphs) ctx.addIssue({ code: "custom", path: ["voiceover", "captionScript"], message: `the caption script has ${shown} paragraph${shown === 1 ? "" : "s"}, the spoken script ${paragraphs} — they are shown paragraph for paragraph` });
    }
    if (paragraphs !== narrated) {
      ctx.addIssue({ code: "custom", path: ["voiceover", "script"], message: `aligned narration needs one paragraph per narrated scene, in order — the script has ${paragraphs}, the demo has ${narrated}. Separate paragraphs with a blank line.` });
    }
  }
  if (m.voiceover) {
    const vo = m.voiceover === true ? { approved: false, script: undefined, fragments: false } : m.voiceover;
    if (!vo.approved) {
      ctx.addIssue({ code: "custom", path: ["voiceover"], message: "voiceover is not approved. Synthesize it, LISTEN to it with the person, and only then set `approved: true`. Successful synthesis is not approval; a silent cut beats an unapproved synthetic voice." });
    }
    if (!vo.script && !vo.fragments) {
      ctx.addIssue({ code: "custom", path: ["voiceover"], message: "voiceover needs `script:` — one continuous script, synthesized as a single performance. Reading the captions line by line resets prosody at every scene and paces the speech off scene boundaries. Set `fragments: true` only if you have heard the fragmented read and want it." });
    }

    if (m.interactionStyle === "walkthrough") {
      const narrated = m.steps
        .map((step, index) => ({ step, index }))
        .filter(({ step }) => step.action === "scene" && !!step.caption?.trim());
      const visibleActions = new Set(["click", "type", "fill", "select", "drag", "scroll", "keyboard", "navigate", "reload", "upload", "download"]);

      const opening = narrated[0];
      if (opening?.step.action === "scene" && (opening.step.pauseAfter ?? 0) > 4000) {
        ctx.addIssue({
          code: "custom",
          path: ["steps", opening.index, "pauseAfter"],
          message: "walkthrough opening orientation must be 4000ms or shorter; show the first real action instead of narrating over a static screen",
        });
      }

      // A final narrated beat may close the story. Every earlier beat has to
      // contain an actual operation before the next narration marker. Hover,
      // wait, camera motion and page animation are not proof of a walkthrough.
      for (let i = 0; i < narrated.length - 1; i += 1) {
        const current = narrated[i];
        const next = narrated[i + 1];
        const interval = m.steps.slice(current.index + 1, next.index);
        if (!interval.some((step) => visibleActions.has(step.action))) {
          ctx.addIssue({
            code: "custom",
            path: ["steps", current.index],
            message: `narrated walkthrough scene "${current.step.action === "scene" ? current.step.label : current.index}" needs a visible state-changing action before the next narrated beat; hover, wait, camera motion and a static screen do not count`,
          });
        }
      }
    }
  }

  [...m.steps, ...m.setup].forEach((st, i) => {
    if ((st.action === "click" || st.action === "hover") && !st.selector && !st.at) {
      ctx.addIssue({ code: "custom", path: ["steps", i], message: `${st.action} needs either a selector or an \`at\` point` });
    }
  });
  // Scenes are addressed by label (thumbnail, captions, camera, stills,
  // until); two with the same label make every one of those ambiguous.
  const seen = new Map<string, number>();
  m.steps.forEach((st, i) => {
    if (st.action !== "scene") return;
    if (seen.has(st.label)) ctx.addIssue({ code: "custom", path: ["steps", i, "label"], message: `duplicate scene label "${st.label}" (also step ${seen.get(st.label)}) — labels must be unique` });
    else seen.set(st.label, i);
  });
  appRules(m, ctx);
}).transform((m) => ({ ...m, url: m.url ?? appAddress(m.app ?? "") }));
export type Manifest = z.infer<typeof Manifest>;

/** What an app demo cannot use, said in words that name the alternative.
    Everything here is a browser thing: an app has no URLs, no page to run
    script in, no network to stub, no CSS. */
const NOT_IN_AN_APP: Partial<Record<Step["action"], string>> = {
  navigate: "there are no URLs in an app; click the control that opens the screen you want",
  evaluate: "there is no page to run script in; put the app in its state with a `command` seed and `launch: fresh`",
  hover: "hovering is not supported in apps yet; click, or use a scene to hold on the control",
  select: "pick from a menu or pop-up by clicking it, then clicking the item",
  upload: "file dialogs are not supported in apps yet",
  download: "downloads are not supported in apps yet",
  stub: "an app's network cannot be stubbed; reset its state with a `command` seed instead",
  zoom: "use the scene's `camera` to zoom in an app",
};

function appRules(m: z.infer<typeof ManifestShape>, ctx: z.RefinementCtx): void {
  if (!m.url === !m.app) {
    ctx.addIssue({ code: "custom", path: [m.url ? "app" : "url"], message: m.url ? "give either `url:` (a web page) or `app:` (a Mac app), not both" : "give `url:` (a web page) or `app:` (a Mac app to record)" });
    return;
  }
  if (!m.app) {
    if (m.launch) ctx.addIssue({ code: "custom", path: ["launch"], message: "`launch:` is for app demos; a web demo opens its `url`" });
    return;
  }
  const field = (key: string, why: string) => ctx.addIssue({ code: "custom", path: [key], message: `\`${key}\` is a browser setting; ${why}` });
  if (m.viewport) field("viewport", "an app's window is sized from the preset");
  if (m.scale !== undefined) field("scale", "an app is recorded at the display's own scale");
  if (m.auth) field("auth", "sign in with steps, and keep the password in a secret: ${VAR} with `secret: true`");
  if (m.determinism) field("determinism", "an app's clock and randomness cannot be frozen from outside");
  if (m.persistentCss) field("persistentCss", "an app has no CSS");
  if (m.waitForSelector) field("waitForSelector", "use a `waitFor` step with an app target");
  if (m.reducedMotion) field("reducedMotion", "turn motion down in the app itself, or in System Settings");
  if (m.stub.length) field("stub", "an app's network cannot be stubbed; reset its state with a `command` seed");
  m.seed.forEach((sd, i) => {
    if (sd.kind === "evaluate") ctx.addIssue({ code: "custom", path: ["seed", i], message: "an `evaluate` seed runs script in a web page; use a `command` seed for an app" });
  });
  for (const [list, steps] of [["setup", m.setup], ["steps", m.steps]] as const) {
    steps.forEach((st, i) => {
      const why = NOT_IN_AN_APP[st.action];
      if (why) { ctx.addIssue({ code: "custom", path: [list, i, "action"], message: `\`${st.action}\` is not available in an app: ${why}` }); return; }
      const targets: [string, string][] = [];
      if ("selector" in st && typeof st.selector === "string") targets.push(["selector", st.selector]);
      if ("at" in st && st.at && typeof st.at === "object" && "selector" in st.at) targets.push(["at", st.at.selector]);
      if (st.action === "scroll" && typeof st.to === "string" && st.to !== "top" && st.to !== "bottom") targets.push(["to", st.to]);
      for (const [key, t] of targets) {
        const problem = nativeTargetProblem(t);
        if (problem) ctx.addIssue({ code: "custom", path: [list, i, key], message: problem });
      }
    });
  }
}

export type LoadedManifest = { manifest: Manifest; file: string; dir: string };

/* A key the schema does not know is dropped without a word, so a typo such as
   `captionz: false` validated as "ok" and the demo quietly kept its captions.
   Steps were already strict; everything else is listed here and said out loud
   by warnings(), with the nearest real key. A warning, not an error, so a
   manifest written by another version still runs. */
const UNKNOWN = new WeakMap<object, string[]>();
type Def = { type?: string; innerType?: z.ZodType; options?: z.ZodType[]; in?: z.ZodType; shape?: Record<string, z.ZodType> };
const defOf = (s: z.ZodType): Def => (s as unknown as { _zod: { def: Def } })._zod.def;
function shapesOf(s: z.ZodType): Record<string, z.ZodType>[] {
  const d = defOf(s);
  if (d.type === "object") return [(s as unknown as { shape: Record<string, z.ZodType> }).shape];
  if (d.innerType) return shapesOf(d.innerType);              // optional, nullable, default, prefault
  if (d.options) return d.options.flatMap(shapesOf);          // union
  if (d.in) return shapesOf(d.in);                            // pipe, transform
  return [];
}
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return row[b.length];
}
/** Every key in `data` that `schema` would drop, as a sentence with the nearest real key. */
export function unknownKeys(schema: z.ZodType, data: unknown, at = ""): string[] {
  if (!data || typeof data !== "object" || Array.isArray(data)) return [];
  const shapes = shapesOf(schema);
  if (!shapes.length) return [];
  const known = [...new Set(shapes.flatMap((sh) => Object.keys(sh)))];
  const out: string[] = [];
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    if (!known.includes(key)) {
      const near = known.map((k) => [k, distance(key.toLowerCase(), k.toLowerCase())] as const).sort((x, y) => x[1] - y[1])[0];
      out.push(`\`${at}${key}\` is not a manifest key, so it is ignored${near && near[1] <= Math.max(2, Math.floor(key.length / 3)) ? ` — did you mean \`${at}${near[0]}\`?` : ""}`);
      continue;
    }
    for (const sh of shapes) if (sh[key]) { out.push(...unknownKeys(sh[key], value, `${at}${key}.`)); break; }
  }
  return out;
}

export function loadManifest(file: string): LoadedManifest {
  const abs = path.resolve(file);
  const raw = fs.readFileSync(abs, "utf8");
  let data: unknown;
  try {
    data = abs.endsWith(".json") ? JSON.parse(raw) : YAML.parse(raw);
  } catch (e) {
    // The classic trap: a one-line JS object literal under `script:` is a
    // YAML mapping, and the parser fails before validation ever runs. Find
    // the line it choked on; if that line carries a script, say so.
    const err = e as Error & { linePos?: { line: number }[] };
    const line = err.linePos?.[0]?.line;
    const src = line ? raw.split("\n")[line - 1] ?? "" : "";
    const hint = /\bscript:/.test(src) || /compact mappings/.test(err.message) ? "\n  hint: a one-line script with braces parses as YAML, not JS — write it as a block:\n    script: |\n      window.scrollTo({ top: 0 })" : "";
    throw new Error(`Could not parse ${file}: ${err.message.split("\n")[0]}${hint}`);
  }
  const parsed = Manifest.safeParse(data);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => {
      const where = i.path.join(".") || "(root)";
      // The classic trap: a one-line JS object literal under `script:` parses
      // as a YAML mapping. Name it, or everyone hits it once.
      const hint = where.endsWith(".script") && /expected string/i.test(i.message) ? " — a one-line script with braces parses as YAML; write it as a block:  script: |" : "";
      return `  - ${where}: ${i.message}${hint}`;
    }).join("\n");
    throw new Error(`Invalid manifest ${file}:\n${issues}`);
  }
  const dir = path.dirname(abs);
  // A fixture page can live next to its manifest: `url: file://./page.html`
  // resolves against the manifest's folder, so a cloned repo's demos work.
  const m = parsed.data;
  UNKNOWN.set(m, unknownKeys(ManifestShape, data));
  const rel = /^file:\/\/(\.{1,2}\/.*)$/.exec(m.url);
  if (rel) m.url = "file://" + path.resolve(dir, rel[1]);
  return { manifest: m, file: abs, dir };
}

/** Things worth saying out loud before a run. Not errors — the run proceeds. */
/** Words that carry no subject, so sharing them proves nothing. */
const FILLER = new Set("a an and are as at be because been but by do does for from had has have how in into is it its not of on one or our out so still that the their them then there these they this to too up was what when where which who will with you your".split(" "));

/**
 * Does the narration belong to THIS demo?
 *
 * A script copied from another manifest records perfectly: right size, right
 * voice, right loudness, every check green — and says the wrong words over the
 * wrong screens. Nothing downstream can catch that, because every signal a
 * checker measures is about form. The captions are the demo's own spine, so a
 * script that shares almost no subject matter with them is the one sign worth
 * acting on.
 */
export function narrationMatchesCaptions(m: Manifest): { overlap: number; shared: string[] } | null {
  const vo = m.voiceover;
  const script = vo && typeof vo === "object" ? vo.script : undefined;
  if (!script) return null;
  const captions = m.steps
    .filter((st): st is Extract<Step, { action: "scene" }> => st.action === "scene")
    .map((st) => st.caption ?? "")
    .join(" ");
  if (!captions.trim()) return null;
  const words = (t: string) => new Set(t.toLowerCase().match(/[a-z']{3,}/g)?.filter((x) => !FILLER.has(x)) ?? []);
  const cap = words(captions);
  const scr = words(script);
  if (!cap.size || !scr.size) return null;
  const shared = [...cap].filter((x) => scr.has(x));
  return { overlap: shared.length / cap.size, shared };
}

export function warnings(m: Manifest): string[] {
  const w: string[] = [];
  // Narration leads the cursor. A scene marker AFTER the actions it describes
  // means the voice says "turn it on" once the switch is already on — and
  // everything before the first line plays in silence.
  if (m.voiceover && m.voiceover !== true && m.voiceover.script) {
    const visible = new Set(["click", "type", "fill", "select", "drag", "scroll", "keyboard", "navigate", "reload", "upload"]);
    const firstLine = m.steps.findIndex((st) => st.action === "scene" && !!st.caption?.trim());
    const before = firstLine < 0 ? 0 : m.steps.slice(0, firstLine).filter((st) => visible.has(st.action)).length;
    if (before > 0) w.push(`${before} action${before === 1 ? "" : "s"} happen on screen before the first line is spoken — they play in silence, and every line lands after what it describes. Put each scene marker BEFORE the actions it narrates, so the voice leads the cursor.`);
  }
  // Narration says why, never how. The viewer can see the cursor; a voice
  // that says "turn it on" or "click the tab" is reading the screen aloud.
  // None of the north-star scripts give the viewer an instruction — they say
  // what the person wanted and what it saves them.
  if (m.voiceover && m.voiceover !== true && m.voiceover.script) {
    const verbs = /^(?:(?:then|now|and|so|next|first|just)\s+)?(click|tap|press|open|close|turn|toggle|switch|pin|unpin|scroll|select|choose|pick|type|enter|drag|go|navigate|hit|expand|collapse|hover)\b/i;
    const told = m.voiceover.script.split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter((x) => verbs.test(x));
    if (told.length) w.push(`the narration tells the viewer to operate the screen — ${told.slice(0, 3).map((x) => `“${x.length > 48 ? x.slice(0, 48) + "…" : x}”`).join(", ")}. They can see the cursor do that. Say why it matters or what it saves instead.`);
  }
  const match = narrationMatchesCaptions(m);
  if (match && match.overlap < 0.25) {
    w.push(`the narration barely mentions what this demo shows — ${Math.round(match.overlap * 100)}% of the captions' words appear in the script${match.shared.length ? ` (only: ${match.shared.slice(0, 6).join(", ")})` : ""}. A script copied from another manifest records perfectly and says the wrong thing; read it against the captions before approving it.`);
  }
  // A demo proves an interaction; a launch presents the product. Launch
  // furniture in a demo is noise the viewer has to look past.
  // A held opening frame is the point of a launch cut, not a mistake.
  const launch = m.mode === "launch";
  if (m.viewport) {
    const q = resolve(m);
    const area = { w: q.width, h: q.height - (q.layout === "band" ? q.bandHeight : 0) };
    if (m.viewport.width !== area.w || m.viewport.height !== area.h) {
      // Render always delivers the preset's frame; a different page is fitted into it.
      const sameShape = Math.abs(m.viewport.width / m.viewport.height - area.w / area.h) < 0.01;
      w.push(`\`viewport\` overrides the preset: the page records at ${m.viewport.width}×${m.viewport.height} and is ${sameShape ? "scaled" : "fitted, with margins,"} into ${q.name}'s ${q.width}×${q.height} video${q.layout === "band" && q.bandHeight ? ` (${area.w}×${area.h} above the captions)` : ""}. Drop \`viewport\` unless the app genuinely needs it.`);
    }
  }
  for (const u of UNKNOWN.get(m) ?? []) w.push(u);
  // A navigation that only changes the #fragment does not reload the document.
  // An SPA keeps every bit of in-memory state, so a stub armed just before it
  // is never fetched — and the screen looks plausible, just stale, which is
  // the worst kind of wrong to debug. Knowable from the manifest alone.
  {
    const hops = [m.url, ...m.steps.flatMap((st) => (st.action === "navigate" ? [st.url] : []))];
    for (let i = 1; i < hops.length; i++) {
      const [a, b] = [hops[i - 1], hops[i]];
      const strip = (u: string) => u.split("#")[0];
      if (a !== b && strip(a) === strip(b) && b.includes("#")) {
        w.push(`step ${i} navigates to \`${b}\` which differs from the previous URL ONLY by its #fragment — the browser will not reload the document. A single-page app keeps all of its in-memory state, so anything you armed just before this (a \`stub\`, a seed) is never re-fetched and the screen looks right but stale. Add a throwaway query param (\`?r=${i}\`) before the fragment to force a real load, or drive the change by clicking the app's own link.`);
      }
    }
  }
  if (m.mode === "demo") {
    const launchy = [m.intro && "intro card", m.outro && "outro card", m.music && "music", m.steps.some((s) => s.action === "callout") && "callouts"].filter(Boolean) as string[];
    if (launchy.length) w.push(`this is \`mode: demo\` but carries ${launchy.join(", ")} — a demo proves the interaction and wants nothing else in the frame. Set \`mode: launch\` if it is a launch video, or drop them.`);
  }
  // Secrets typed during recorded steps end up in the video. In `setup` they do
  // not: setup runs before the camera and is trimmed off the front.
  const onCamera = m.steps.filter((s) => s.secret).length;
  if (onCamera) w.push(`${onCamera} step(s) marked secret are in \`steps\`, not \`setup\` — redaction hides them from the logs, but they will be VISIBLE IN THE VIDEO. Move the sign-in into \`setup\`.`);
  for (const s of [...m.steps, ...m.setup]) {
    if ((s.action === "type" || s.action === "fill") && !s.secret && /pass|secret|token|api[-_ ]?key/i.test(s.selector)) {
      w.push(`step "${s.action} ${s.selector}" looks like a credential field but is not marked \`secret: true\` — its text will be logged.`);
    }
  }
  if (m.auth && !m.auth.setup.length && !m.setup.length) w.push("`auth.storageState` is set but there are no sign-in steps under `auth.setup` — there is nothing to save a session from.");
  const moves = m.steps.filter((st) => ["click", "type", "fill", "hover", "scroll", "upload"].includes(st.action)).length;
  if (m.cursor !== false && moves > 180) w.push(`~${moves} cursor moves — past ~180 in one take the cursor filter no longer fits in one ffmpeg argument and the overlay will be MISSING. Split the demo into chapters, or set \`cursor: false\`.`);
  m.steps.forEach((st, i) => {
    if (st.action !== "scene") return;
    const rest = m.steps.slice(i + 1);
    const nextScene = rest.findIndex((x) => x.action === "scene");
    const between = nextScene === -1 ? rest : rest.slice(0, nextScene);
    // A closing hold on the payoff is normal; only a waits-only scene *followed by another* is empty.
    // In a launch cut the opening scene IS a held frame — that is the shot.
    const isFirstScene = m.steps.findIndex((x) => x.action === "scene") === i;
    if (nextScene !== -1 && between.length && between.every((x) => x.action === "wait") && !(launch && isFirstScene)) w.push(`scene "${st.label}" has only waits before the next scene — nothing happens on camera in it.`);
  });
  return w;
}

/** The site whose saved login ${LOGIN_*} reads: the demo being recorded.
    Set once at the start of a take or a dry run. */
let loginSite: string | null = null;
export function signInAt(url: string | null): void { loginSite = url ? siteOf(url) : null; }

/** `${VAR}` substitution against process.env, like testreel — and
    ${LOGIN_USER} / ${LOGIN_PASSWORD} / ${LOGIN_TOTP} from the login saved
    for the demo's site, when .env does not set them itself. */
export function expandEnv(s: string): string {
  return s.replace(/\$\{(TOTP:)?([A-Z0-9_]+)\}/g, (_, fn: string | undefined, k: string) => {
    let v = process.env[k];
    const field = LOGIN_FIELDS[k as keyof typeof LOGIN_FIELDS];
    if ((v === undefined || v.trim() === "") && field && loginSite) v = readLogin(loginSite, field);
    if ((v === undefined || v.trim() === "") && field) throw new Error(`manifest references \${${k}} but no login is saved${loginSite ? ` for ${loginSite}` : ""} — save one in the Retake window, or run \`retake login ${loginSite ?? "<url>"}\` (a demo account, never a real one)`);
    // `APP_USER=` with nothing after it is the template, not a value — a blank
    // login that "succeeds" is worse than a loud stop.
    if (v === undefined || v.trim() === "") throw new Error(`manifest references \${${k}} but it is not set — add it to .env (a demo account, never a real one)`);
    // ${TOTP:APP_TOTP_SECRET}: the six-digit code for right now, from an
    // authenticator enrolment secret. Computed at fill time, so it is valid.
    return fn ? totp(v) : v;
  });
}

/** RFC 6238 TOTP (SHA-1, 6 digits, 30s) from a base32 secret — what every
    authenticator app enrols with. */
export function totp(base32Secret: string, nowMs = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = base32Secret.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = "";
  for (const c of clean) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(nowMs / 30000)));
  const h = createHmac("sha1", key).update(counter).digest();
  const off = h[h.length - 1] & 0xf;
  const code = ((h[off] & 0x7f) << 24 | h[off + 1] << 16 | h[off + 2] << 8 | h[off + 3]) % 1_000_000;
  return String(code).padStart(6, "0");
}

/** The preset with the manifest's overrides applied. */
export type Resolved = Preset & {
  /** Recording viewport (video px); canvas is width/height. */
  viewport: { width: number; height: number };
  layout: Layout;
  gif: { width: number; fps: number } | false;
  cursor: false | { style: "default" | "pointer" | "text" | "touch"; size: number; rippleColor: string | undefined; rippleSize: number | undefined; transitionMs: number | undefined; idleHideMs: number; idleHide: boolean | undefined };
  captions: false | { fontSize: number; color?: string };
  theme: { background: string; ink: string };
};

/** Whether the demo moves the camera anywhere (auto, or a scene of its own). */
export function usesCamera(m: Pick<Manifest, "camera" | "steps">): boolean {
  return m.camera !== "static" || m.steps.some((s) => s.action === "scene" && !!s.camera && s.camera !== "static");
}

/** A demo that uses the camera records at this many times the pixels, with
    the same page layout, so that a zoom, when one is needed, stays as crisp as
    the wide shot. A static demo records exactly as before. */
export const CAMERA_SHARPNESS = 1.5;

export function resolve(m: Manifest): Resolved {
  const p = PRESETS[m.preset] ?? PRESETS[DEFAULT_PRESET];
  // The page is the canvas minus the caption strip, so the finished video is
  // exactly the preset's size. A manifest may override it, and `warnings()`
  // says out loud that doing so changes the output size.
  // No captions anywhere (switched off, or no scene carries one) → no band
  // to reserve: the page records at the full canvas and fills the frame.
  const anyCaption = m.captions !== false && m.steps.some((st) => st.action === "scene" && Boolean(st.caption?.trim()));
  const layout = m.layout ?? p.layout;
  const band = anyCaption && (layout === "band" || layout === "card") ? p.bandHeight : 0;
  // Supersampled for the camera: same CSS layout, more pixels (see CAMERA_SHARPNESS).
  const k = usesCamera(m) && !m.viewport ? CAMERA_SHARPNESS : 1;
  const viewport = { width: Math.round((m.viewport?.width ?? p.width) * k), height: Math.round((m.viewport?.height ?? p.height - band) * k) };
  const gifOverride = m.outputs.gif;
  /* `gif: true` means "yes, a GIF" on any preset. Only docs-gif carries GIF
     settings, so asking for one anywhere else used to resolve to the preset's
     `false` and produce nothing, silently. */
  const GIF_DEFAULT = { width: 900, fps: 15 };
  const gif = gifOverride === false ? false
    : gifOverride === true ? (p.gif === false ? GIF_DEFAULT : p.gif)
    : p.gif === false ? { width: gifOverride.width ?? GIF_DEFAULT.width, fps: gifOverride.fps ?? GIF_DEFAULT.fps }
    : { width: gifOverride.width ?? p.gif.width, fps: gifOverride.fps ?? p.gif.fps };
  const cursor = m.cursor === false ? (false as const) : { style: (m.cursor === true ? "default" : m.cursor.style ?? "default") as "default" | "pointer" | "text" | "touch", size: Math.round((m.cursor === true ? p.cursorSize : m.cursor.size ?? p.cursorSize) * k), rippleColor: m.cursor === true ? undefined : m.cursor.rippleColor, rippleSize: m.cursor === true ? undefined : m.cursor.rippleSize, transitionMs: m.cursor === true ? undefined : m.cursor.transitionMs, idleHideMs: m.cursor === true ? 2000 : m.cursor.idleHideMs ?? 2000, idleHide: m.cursor === true ? undefined : m.cursor.idleHide };
  const captions = m.captions === false ? (false as const) : { fontSize: m.captions === true ? p.captionFontSize : m.captions.fontSize ?? p.captionFontSize, color: m.captions === true ? undefined : m.captions.color };
  return {
    ...p,
    viewport,
    scale: (m.scale ?? p.scale) * k,
    fps: m.fps ?? p.fps,
    crf: m.crf ?? p.crf,
    layout,
    bandHeight: band,
    cameraZoom: typeof m.camera === "object" ? m.camera.zoom : p.cameraZoom,
    gif,
    cursor,
    captions,
    theme: { background: m.theme.background ?? "#e6e9e2", ink: m.theme.ink ?? "#191d19" },
  };
}
