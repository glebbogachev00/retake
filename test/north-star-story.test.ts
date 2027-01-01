/** A north star is the demo a person already loves — and what makes it work is
    its story, not its format. Every promise here came from one session: an
    agent made three square clips with a caption strip, and the owner had to
    send it to his own X page to show it what he meant. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { entry } from "../src/paths.js";
import { ffmpegBin } from "../src/media-bin.js";
import { NORTH_STAR_RULE, addLiked, builtIns, defaultNorthStar, describeStory, findLiked, likeKey, manifestForVideo, readLibrary, readStory, removeLiked, resolveNorthStar, sceneTimes } from "../src/north-star.js";
import { RoutineSchema, describe as describeRoutine, judge, preflightAgainst, referenceMissing, writePlan, writeRoutines } from "../src/routine.js";
import { NEUTRAL_CARD, grabFrame, readLook, routineFor, type Look } from "../src/setup.js";

const tmp = (p: string) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p)));
const CLI = path.resolve("node_modules/.bin/tsx");
const CLI_SOURCE = path.resolve("src/cli.ts");

/** The shape of the Ovid Library cut, on a made-up app: one subject, the
    voice before the action, a hold on the result. */
const NARRATED = `name: shelf
title: The shelf, in Quill
url: http://localhost:3000
captions: false
intro: { title: "A shelf", ms: 2600 }
voiceover:
  voice: kokoro:af_heart
  align: scenes
  approved: true
  script: |
    This is my shelf. Every book I'm writing gets its own board.

    If a line stays with me, I type it in, and it's kept.
setup:
  - { action: click, selector: "#grid" }
steps:
  - { action: scene, label: drop, caption: Drag in a book. }
  - { action: wait, ms: 3200 }
  - { action: hover, selector: "#chip" }
  - { action: upload, selector: "#file", files: ["../fixtures/Carcosa.png"] }
  - { action: waitFor, selector: "main img" }
  - { action: wait, ms: 2600 }
  - { action: scene, label: keep, caption: Keep a line. }
  - { action: click, selector: "#passage" }
  - { action: type, selector: "#passage", text: "Strange is the night where black stars rise," }
  - { action: wait, ms: 2200 }
`;

const CAPTIONED = `name: book
title: Booking a room
url: http://localhost:3000
captions: true
steps:
  - { action: wait, ms: 900 }
  - { action: scene, label: six, caption: Six of us are coming., holdMs: 2200 }
  - { action: wait, ms: 1300 }
  - { action: click, selector: '.chip[data-min="6"]' }
  - { action: wait, ms: 2200 }
`;

function workspace(): { root: string; demos: string } {
  const root = tmp("retake-ns-");
  const demos = path.join(root, "demos");
  fs.mkdirSync(demos, { recursive: true });
  return { root, demos };
}

function video(file: string, seconds = 4, color = "white") {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  execFileSync(ffmpegBin(), ["-v", "error", "-y", "-f", "lavfi", "-i", `color=c=${color}:s=320x180:r=30:d=${seconds}`, "-c:v", "libx264", "-pix_fmt", "yuv420p", file]);
  return file;
}

test("the story is read off the demo file: each scene's line, the action it leads into, the waits either side", () => {
  const { demos } = workspace();
  fs.writeFileSync(path.join(demos, "shelf.yaml"), NARRATED);
  const s = readStory(path.join(demos, "shelf.yaml"));
  assert.equal(s.title, "The shelf, in Quill");
  assert.equal(s.telling, "narrated");
  assert.equal(s.cards, true);
  assert.equal(s.scenes.length, 2, "setup is not part of the story");
  assert.equal(s.scenes[0].voice, "This is my shelf. Every book I'm writing gets its own board.", "each narrated scene gets its own paragraph");
  assert.deepEqual(s.scenes[0].actions, ["point at #chip", "drop in Carcosa.png"]);
  assert.equal(s.scenes[0].leadMs, 3200, "the time the line gets before the cursor moves");
  assert.equal(s.scenes[0].holdMs, 2600, "the time to see what happened");
  assert.deepEqual(s.scenes[1].actions, ["click #passage", "type “Strange is the night where black stars…”"]);
  assert.equal(s.scenes[1].holdMs, 2200);

  const text = describeStory(s, { name: "Shelf", at: [2.7, 9.1] });
  assert.match(text, /1\. drop · from 2\.7s/);
  assert.match(text, /voice {4}“This is my shelf/);
  assert.match(text, /3\.2s for the line to land before the first action · 2\.6s held on the result/);
  assert.ok(text.endsWith(NORTH_STAR_RULE), "the instruction goes with every story");
  assert.equal(NORTH_STAR_RULE, "Copy the structure and pacing — one subject, the voice gives the reason before the action, time to see the result — never the product, its words or its colours.");
});

test("a captioned story: the caption does the voice's job, up only until the action", () => {
  const { demos } = workspace();
  fs.writeFileSync(path.join(demos, "book.yaml"), CAPTIONED);
  const s = readStory(path.join(demos, "book.yaml"));
  assert.equal(s.telling, "captioned");
  assert.equal(s.scenes[0].caption, "Six of us are coming.");
  assert.equal(s.scenes[0].voice, undefined);
  assert.equal(s.scenes[0].captionMs, 2200);
  assert.match(describeStory(s), /caption  “Six of us are coming\.” — up for 2\.2s, then gone/);
});

test("the person's library: kept per user, found by the name they would say", () => {
  const state = tmp("retake-ns-state-");
  const env = { ...process.env, RETAKE_STATE_DIR: state };
  const { demos } = workspace();
  const mp4 = video(path.join(demos, "..", "elsewhere", "shelf.mp4"), 1);
  fs.writeFileSync(path.join(demos, "shelf.yaml"), NARRATED);
  assert.equal(likeKey("my Ovid Library one"), "ovid library");
  assert.equal(likeKey("Ovid Library"), "ovid library");
  assert.equal(likeKey("like the ovid-library demo"), "ovid library");

  addLiked({ name: "Ovid Library", video: mp4, manifest: path.join(demos, "shelf.yaml"), link: "https://x.example/post/1" }, env);
  assert.ok(fs.existsSync(path.join(state, "north-stars.json")), "beside Retake's other per-user state, never in a workspace");
  assert.equal(findLiked("my Ovid Library one", env)?.video, mp4);
  assert.equal(findLiked("ovid", env)?.name, "Ovid Library", "a unique part of the name is enough");
  assert.equal(findLiked("captioned", env)?.builtin, true, "Retake's defaults resolve by name too");
  assert.equal(findLiked("nothing like it", env), null);
  assert.throws(() => addLiked({ name: "captioned", video: mp4 }, env), /Retake's own defaults/);
  assert.throws(() => addLiked({ name: "Gone", video: path.join(demos, "gone.mp4") }, env), /no such video/);

  addLiked({ name: "ovid library", video: mp4 }, env);
  assert.equal(readLibrary(env).length, 1, "the same name replaces, never duplicates");
  assert.ok(removeLiked("Ovid Library", env));
  assert.equal(readLibrary(env).length, 0);
  assert.ok(fs.existsSync(mp4), "forgetting one never touches the video");
});

test("the demo file behind a video is found: its own output, a render of the same size, or the same name", () => {
  const { root, demos } = workspace();
  fs.writeFileSync(path.join(demos, "shelf.yaml"), NARRATED);
  const own = video(path.join(root, "outputs", "shelf", "demo.mp4"), 1);
  assert.equal(manifestForVideo(own, demos), path.join(demos, "shelf.yaml"));
  // A cut copied to where the person posts from, under another name: the render's size says which demo it is.
  const posted = path.join(root, "Posted", "the-shelf-final.mp4");
  fs.mkdirSync(path.dirname(posted), { recursive: true });
  fs.copyFileSync(own, posted);
  fs.writeFileSync(path.join(root, "outputs", "shelf", "facts.json"), JSON.stringify({ sizes: { "demo.mp4": fs.statSync(own).size }, scenes: [{ label: "drop", at: 2.6 }, { label: "keep", at: 9.4 }] }));
  assert.equal(manifestForVideo(posted, demos), path.join(demos, "shelf.yaml"));
  assert.deepEqual(sceneTimes(posted, path.join(demos, "shelf.yaml"), 12, 2), { at: [2.6, 9.4], exact: true }, "the render's own scene times travel with it");
  const named = video(path.join(root, "Posted", "book.mp4"), 1, "red");
  fs.writeFileSync(path.join(demos, "book.yaml"), CAPTIONED);
  assert.equal(manifestForVideo(named, demos), path.join(demos, "book.yaml"));
  assert.equal(manifestForVideo(video(path.join(root, "Posted", "x.mp4"), 1, "blue"), demos), undefined, "nothing behind it: say so, never guess");
});

test("a missing reference fails loudly: said in the routine, and the judge never passes it", async () => {
  const { root } = workspace();
  const r = RoutineSchema.parse({ reference: path.join(root, "demos", "reference", "gone.mp4") });
  const why = referenceMissing(r);
  assert.equal(why, `the reference isn't at ${path.join(root, "demos", "reference", "gone.mp4")}, so nothing was compared`);
  assert.match(describeRoutine("x", r), /north star ✗ the reference isn't at .*gone\.mp4, so nothing was compared/);
  const cut = video(path.join(root, "outputs", "x", "demo.mp4"), 1);
  const lines: string[] = [];
  const verdict = await judge(cut, r, path.join(root, "outputs", "x"), (l) => lines.push(l));
  assert.equal(verdict.ok, false, "a comparison nobody made is never a pass");
  assert.equal(verdict.notCompared, why);
  assert.match(lines.join("\n"), /not compared/);
});

test("with none of its own, a routine says which default it uses — by its voice", () => {
  assert.equal(defaultNorthStar("silent"), "captioned");
  assert.equal(defaultNorthStar(undefined), "captioned");
  assert.equal(defaultNorthStar("andrew"), "narrated");
  assert.match(describeRoutine("x", RoutineSchema.parse({})), /north star none of its own — Retake's captioned default/);
  assert.match(describeRoutine("x", RoutineSchema.parse({ voice: "heart" })), /Retake's narrated default/);
  const own = RoutineSchema.parse({ voice: "heart" });
  const ns = resolveNorthStar(own, os.tmpdir());
  assert.ok(!("unknown" in ns) && ns.from === "default" && ns.name === "narrated");
});

test("Retake ships both defaults, light, each with the story behind it", () => {
  for (const b of builtIns()) {
    assert.ok(fs.existsSync(b.video), `${b.name}: its video ships`);
    assert.ok(fs.statSync(b.video).size < 2_500_000, `${b.name}: kept light (${fs.statSync(b.video).size} bytes)`);
    const s = readStory(b.manifest!);
    assert.equal(s.telling, b.name, `${b.name} is told the way its name says`);
    assert.ok(s.scenes.length >= 5, "one subject followed through, beat by beat");
    assert.equal(b.scenes?.length, s.scenes.length, "its scene times are known exactly");
    for (const sc of s.scenes) {
      assert.ok(sc.actions.length >= 1, `${b.name}/${sc.label}: every line leads into an action`);
      assert.ok(sc.holdMs >= 1400, `${b.name}/${sc.label}: time to see the result`);
      assert.ok(sc.leadMs >= 900, `${b.name}/${sc.label}: the reason lands before the cursor moves`);
    }
    if (b.name === "captioned") for (const sc of s.scenes) {
      assert.ok(sc.caption && sc.caption.split(/\s+/).length <= 10, `${sc.label}: one short line, never a running strip`);
      assert.ok(sc.captionMs, `${sc.label}: the caption goes before the result is held`);
    }
  }
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8")) as { files: string[] };
  assert.ok(pkg.files.includes("assets/north-stars"), "they ship with the package");
});

test("--like borrows rhythm and story, never colours, unless --colours says so", () => {
  const look: Look = { style: "showcase", cards: true, card: { background: "#ffffff", ink: "#1b1a17" }, theme: { background: "#1b1a17", ink: "#ffffff" }, notes: [] };
  const plain = routineFor({ look, narrated: true, reference: "demos/reference/x.mp4", referenceManifest: "/m.yaml", brief: "demos/x.md" });
  assert.equal(plain.style, "showcase");
  assert.equal(plain.cards, true, "the shape is borrowed: it opens on a card");
  assert.deepEqual({ background: plain.card?.background, ink: plain.card?.ink }, NEUTRAL_CARD, "the app keeps its own look — Retake's neutral card, not the north star's");
  assert.equal(plain.theme, undefined);
  assert.equal(plain.referenceManifest, "/m.yaml");
  assert.equal(plain.referenceColours, undefined);
  const taken = routineFor({ look, narrated: true, reference: "demos/reference/x.mp4", colours: true, brief: "demos/x.md" });
  assert.equal(taken.card?.background, "#ffffff");
  assert.equal(taken.theme?.background, "#1b1a17");
  assert.equal(taken.referenceColours, true);
  const branded = routineFor({ look, narrated: true, reference: "demos/reference/x.mp4", brief: "demos/x.md", brand: { ground: "#f7f4ea", ink: "#2f5d3f", matte: "#2f5d3f", orb: "#eff6f2", why: [] } });
  assert.equal(branded.card?.background, "#f7f4ea", "an app whose colours were read wears its own");
  assert.match(preflightAgainst({ width: 1920, height: 1080, fps: 30, seconds: 30, hasAudio: true, lufs: -16 }, RoutineSchema.parse({ ...plain, card: undefined })).join("\n"), /Retake's own card, neutral, not the reference's colours/);
});

function cli(cwd: string, state: string, ...args: string[]) {
  return spawnSync(CLI, [CLI_SOURCE, ...args], { cwd, encoding: "utf8", env: { ...process.env, RETAKE_STATE_DIR: state, RETAKE_MODEL: "none", RETAKE_NO_UPDATE: "1" } });
}

test("the CLI: a missing reference exits non-zero in check and reference; like add, list and show", { timeout: 120_000 }, () => {
  const { root, demos } = workspace();
  const state = tmp("retake-ns-state-");
  writeRoutines(demos, { use: "x", routines: { x: RoutineSchema.parse({ reference: path.join(demos, "reference", "gone.mp4") }) } });
  writePlan(demos, [{ name: "x", story: "x", status: "recorded" }]);
  video(path.join(root, "outputs", "x", "demo.mp4"), 1);

  const check = cli(root, state, "demo", "routine", "check");
  assert.equal(check.status, 2, check.stdout + check.stderr);
  assert.match(check.stdout, /the reference isn't at .*gone\.mp4, so nothing was compared/);
  assert.doesNotMatch(check.stdout, /✓ one set/);
  const ref = cli(root, state, "demo", "routine", "reference");
  assert.equal(ref.status, 2);
  assert.match(ref.stdout, /✗ routine x: the reference isn't at .*gone\.mp4, so nothing was compared/);

  fs.writeFileSync(path.join(demos, "shelf.yaml"), NARRATED);
  const mp4 = video(path.join(root, "Posted", "shelf.mp4"), 3);
  const add = cli(root, state, "demo", "like", "add", "Quill Shelf", mp4, "--link", "https://x.example/p/1");
  assert.equal(add.status, 0, add.stderr);
  assert.match(add.stdout, /✓ “Quill Shelf” kept/);
  assert.match(add.stdout, /its demo .*shelf\.yaml — narrated, 2 scenes/, "found by its name in demos/");
  const list = cli(root, state, "demo", "like");
  assert.match(list.stdout, /Quill Shelf .*shelf\.mp4 {2}https:\/\/x\.example\/p\/1/);
  const show = cli(root, state, "demo", "like", "show", "my quill shelf one");
  assert.match(show.stdout, /voice {4}“This is my shelf/);
  assert.match(show.stdout, /Copy the structure and pacing/);

  // A project's own reference, by name: the video and the story behind it.
  const set = cli(root, state, "demo", "routine", "reference", "--like", "Quill Shelf");
  assert.equal(set.status, 0, set.stderr);
  assert.match(set.stdout, /its shape, not its colours/);
  const saved = JSON.parse(fs.readFileSync(path.join(demos, "routine.json"), "utf8")).routines.x;
  assert.equal(saved.reference, mp4);
  assert.equal(saved.referenceManifest, path.join(demos, "shelf.yaml"));
  assert.equal(saved.referenceName, "Quill Shelf");
  assert.equal(saved.card, undefined, "no colours borrowed");
});

async function mcp(root: string, state: string) {
  const env = Object.fromEntries(Object.entries(process.env).filter((p): p is [string, string] => p[1] !== undefined));
  const client = new Client({ name: "north-star", version: "1.0" });
  await client.connect(new StdioClientTransport({
    ...entry("operator/tools"), cwd: root, stderr: "pipe",
    env: { ...env, RETAKE_ROOT: root, RETAKE_OUT: path.join(root, "outputs"), RETAKE_UI: "", RETAKE_SESSION: "", RETAKE_PROJECT: "", RETAKE_MODEL: "none", RETAKE_STATE_DIR: state, RETAKE_NO_UPDATE: "1" },
  }));
  const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args }, undefined, { timeout: 60_000 })) as { content: { type: string; text?: string; data?: string }[] };
  return { client, call };
}

test("over MCP: 'like my <name> one' gives the story, the instruction and frames; none of its own gives the default", { timeout: 120_000 }, async () => {
  const { root, demos } = workspace();
  const state = tmp("retake-ns-state-");
  fs.writeFileSync(path.join(demos, "shelf.yaml"), NARRATED);
  const mp4 = video(path.join(root, "Posted", "shelf.mp4"), 6);
  addLiked({ name: "Quill Shelf", video: mp4, manifest: path.join(demos, "shelf.yaml") }, { ...process.env, RETAKE_STATE_DIR: state });
  // A second project, with a routine but no north star of its own.
  const other = workspace();
  writeRoutines(other.demos, { use: "app", routines: { app: RoutineSchema.parse({}) } });
  const { client, call } = await mcp(other.root, state);
  try {
    const tools = (await client.listTools()).tools;
    assert.match(tools.find((t) => t.name === "routine")!.description!, /like my <name> one/);
    const routine = (await call("routine", {})).content.map((c) => c.text ?? "").join("\n");
    assert.match(routine, /no north star of its own, so it uses Retake's captioned default/);
    assert.match(routine, /“captioned” — Booking a room/);
    assert.ok(routine.includes(NORTH_STAR_RULE));
    assert.match(routine, /The person's approved demos: “Quill Shelf”/);
    assert.match(routine, /resolve it with the library \(list it if unsure\), then read its story before writing a step/);

    const ref = await call("look_reference", { like: "my Quill Shelf one", width: 320 });
    const text = ref.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
    assert.match(text, /“Quill Shelf” — The shelf, in Quill · narrated, 2 scenes/);
    assert.match(text, /voice {4}“This is my shelf/);
    assert.ok(text.includes(NORTH_STAR_RULE));
    assert.equal(ref.content.filter((c) => c.type === "image").length, 2, "a frame at each scene's start");
    const unknown = (await call("look_reference", { like: "Nothing" })).content[0].text!;
    assert.match(unknown, /no approved demo called “Nothing”[\s\S]*Quill Shelf/);
  } finally { await client.close(); }
});

test("a white app inset on a light matte, its window's shadow and all, reads as an inset — not full bleed", () => {
  // Retake's own captioned default: card layout on #e5e8e0.
  const look = readLook({
    intro: grabFrame(ffmpegBin(), builtIns()[0].video, 1),
    body: grabFrame(ffmpegBin(), builtIns()[0].video, 18),
    outro: grabFrame(ffmpegBin(), builtIns()[0].video, 35),
  }, { width: 1280, height: 720 });
  assert.equal(look.style, "showcase");
});
