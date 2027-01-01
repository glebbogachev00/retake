/* What the 0.24 release check found when every agent tool was used for real, kept fixed:
   - edit names its verbs, and an unknown one says which exist instead of "render-only change";
   - routine_apply with no routine says there is nothing to stamp, not an error;
   - with RETAKE_MODEL=none, the checks that look at pictures say so, never "sign in to the claude CLI";
   - destroy treats an app.localhost address as this computer;
   - the share page's tab icon is Retake's mark of today;
   - an agent's own journey file is named by its own title, not the proposal's;
   - Watch from an agent starts an app that is down, and one that cannot start is "not checked", never failed;
   - vandal with no project takes the only one, and a wrong name lists the right ones. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { entry } from "../src/paths.js";
import { applyEdits } from "../src/edits.js";
import { EDIT_SHAPES, EDIT_VERBS } from "../src/describe.js";
import { pickJudge } from "../src/ext/judge.js";
import { refuseToRun } from "../src/ext/destroy.js";
import { sharePage } from "../src/share-page.js";
import { markFavicon } from "../src/brand.js";
import { addJourneys, type Suggestion } from "../src/watch/suggest.js";
import { journeyLine, summaryLine, type RunRecord } from "../src/watch/journey-store.js";
import type { Manifest } from "../src/manifest.js";

const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const MANIFEST = "name: x\nurl: http://localhost:3000\nsteps:\n  - { action: scene, label: start, caption: Hi }\n";

test("edit: every verb has its shape written down, and an unknown verb names the real ones", () => {
  for (const v of EDIT_VERBS) assert.ok(EDIT_SHAPES.some((l) => l.includes(`"op":"${v}"`)), `no shape for ${v}`);
  const dir = tmp("retake-check-edit-");
  const file = path.join(dir, "x.yaml");
  fs.writeFileSync(file, MANIFEST);
  const a = applyEdits(file, [{ op: "caption" as never, scene: "start", text: "x" }]);
  assert.deepEqual(a.done, []);
  assert.match(a.skipped[0], /unknown edit caption \(the edits are set_caption, /);
  assert.equal(fs.readFileSync(file, "utf8"), MANIFEST, "nothing written");
});

test("the picture checks say RETAKE_MODEL is the reason when it is", () => {
  const was = process.env.RETAKE_MODEL;
  try {
    process.env.RETAKE_MODEL = "none";
    assert.match(pickJudge().why ?? "", /off here \(RETAKE_MODEL=none\)/);
    process.env.RETAKE_MODEL = "claude";
    assert.match(pickJudge().why ?? "", /RETAKE_MODEL=claude is not a model Retake can use here/);
  } finally { if (was === undefined) delete process.env.RETAKE_MODEL; else process.env.RETAKE_MODEL = was; }
});

test("destroy: an app.localhost address is on this computer", () => {
  const m = { url: "http://larkspur.localhost:4471/", seed: [{ kind: "command", run: "true" }], stub: [] } as unknown as Manifest;
  assert.equal(refuseToRun(m, {}), null);
  assert.match(refuseToRun({ ...m, url: "https://larkspur.example.com/" } as Manifest, {})!, /is not local/);
});

test("the share page carries today's mark as its icon", () => {
  const html = sharePage({ title: "T", takes: [] });
  assert.ok(html.includes(markFavicon()));
});

test("an agent's own journey file is added under its own title", async () => {
  const root = tmp("retake-check-own-");
  fs.mkdirSync(path.join(root, "watch"));
  const s: Suggestion = { origin: "http://shop.localhost:4500", at: "", by: "the pages", signIn: null, signedIn: false, proposals: [{ title: "Check the rooms page", checks: "x", changes: "reads", steps: [{ do: "open", path: "/rooms" }] }] };
  const own = "export const title = 'Book a room';\nexport default async () => {};\n";
  const res = await addJourneys({ root, out: path.join(root, "outputs"), suggestion: s, pick: [1], code: { 1: own }, run: async () => ({ status: "unchanged" }) as RunRecord });
  assert.deepEqual(res, [{ title: "Book a room", added: true, name: "book-a-room" }]);
  assert.ok(fs.existsSync(path.join(root, "watch", "book-a-room.mjs")));
});

test("a test its app was not running for is never said as failed", () => {
  const now = new Date("2026-12-31T12:00:00");
  const off = { journey: "rooms", title: "Rooms", at: "2026-12-31T10:00:00", session: "s", dir: "", status: "failed", scheduled: false, error: "x", steps: 0, changes: [], notChecked: true } as RunRecord;
  assert.equal(journeyLine(off, null, now), "Not checked today at 10:00: the app wasn’t running");
  assert.equal(summaryLine([off], now), "1 journey not checked today: the app wasn’t running");
  assert.equal(summaryLine([off, { ...off, notChecked: false }], now), "1 journey failed today");
});

async function mcp(root: string) {
  const env = Object.fromEntries(Object.entries(process.env).filter((p): p is [string, string] => p[1] !== undefined));
  const client = new Client({ name: "release-check", version: "1.0" });
  await client.connect(new StdioClientTransport({
    ...entry("operator/tools"), cwd: root, stderr: "pipe",
    env: { ...env, RETAKE_ROOT: root, RETAKE_OUT: path.join(root, "outputs"), RETAKE_UI: "", RETAKE_SESSION: "", RETAKE_PROJECT: "", RETAKE_MODEL: "none", RETAKE_STATE_DIR: path.join(root, ".state"), RETAKE_NO_UPDATE: "1" },
  }));
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 60_000 }) as { content: { type: string; text?: string }[] };
    return r.content.map((c) => c.text ?? "").join("\n");
  };
  return { client, call };
}

test("through the MCP server: edit, routine_apply, watch with the app down, vandal's project", { timeout: 120_000 }, async () => {
  const root = tmp("retake-check-mcp-");
  fs.mkdirSync(path.join(root, "demos"));
  fs.writeFileSync(path.join(root, "demos", "x.yaml"), MANIFEST);
  fs.mkdirSync(path.join(root, "watch"));
  fs.writeFileSync(path.join(root, "watch", "rooms.mjs"), "export const title = 'Rooms';\nexport const url = 'http://127.0.0.1:9';\nexport default async (page) => { await page.goto(url); };\n");
  // How it starts: a command that cannot start it.
  fs.mkdirSync(path.join(root, ".retake"));
  fs.writeFileSync(path.join(root, ".retake", "watch-starts.json"), JSON.stringify({ "http://127.0.0.1:9": { dir: root, command: "node no-such-file.mjs", url: "http://127.0.0.1:9" } }));
  const { client, call } = await mcp(root);
  try {
    const tools = (await client.listTools()).tools;
    assert.match(tools.find((t) => t.name === "edit")!.description!, /"op":"set_caption"/);
    assert.doesNotMatch(tools.find((t) => t.name === "start_app")!.description!, /already authorized by the project workflow/);
    assert.equal(await call("edit", { name: "x", edits: [{ op: "caption" }] }), "applied: nothing — the demo is unchanged\nskipped: unknown edit caption (the edits are " + EDIT_VERBS.join(", ") + ")");
    assert.match(await call("routine_apply", { name: "x" }), /^No routine in this workspace, so there is nothing to stamp/);
    const ran = await call("watch", { run: "rooms" });
    assert.match(ran, /couldn’t start/);
    assert.match(ran, /rooms: not checked — The app wasn’t running at http:\/\/127\.0\.0\.1:9/);
    assert.match(await call("watch", {}), /rooms: Not checked .*: the app wasn’t running/);
    assert.match(await call("vandal", { project: "nope" }), /There is no project called nope — there are: /);
    assert.match(await call("to_approve", { title: "Gone", what: "x", media: [{ path: "/nope/missing.png" }] }), /No file at \/nope\/missing\.png/);
    const log = fs.readFileSync(path.join(root, "outputs", "activity", "agent.jsonl"), "utf8");
    assert.match(log, /"ok":false,"line":"Could not add to Screening: Gone"/);
    assert.ok(!fs.existsSync(path.join(root, "outputs", "vandal", "nope")), "a wrong project leaves no folder");
  } finally { await client.close(); fs.rmSync(root, { recursive: true, force: true }); }
});

test("Activity counts only what was really added to Screening", async () => {
  const { foldCalls } = await import("../src/activity-log.js");
  const at = (m: number) => new Date(Date.parse("2026-12-31T11:00:00Z") - m * 60_000).toISOString();
  const c = (id: string, m: number, ok: boolean, line: string) => ({ id, tool: "to_approve", startedAt: at(m), endedAt: at(m), what: line, line, ok, project: null, ref: {}, fold: "screening", progress: null, running: false, count: 1 });
  const line = (calls: ReturnType<typeof c>[]) => foldCalls(calls as never).map((x) => x.line);
  assert.deepEqual(line([c("c", 1, true, "Added to Screening: C"), c("b", 2, false, "Could not add to Screening: B"), c("a", 3, true, "Added to Screening: A")]), ["Added 2 things to Screening; 1 could not be added"]);
  assert.deepEqual(line([c("b", 1, false, "Could not add to Screening: B"), c("a", 2, true, "Added to Screening: A")]), ["Added to Screening: A; 1 could not be added"]);
  assert.deepEqual(line([c("b", 1, false, "x"), c("a", 2, false, "y")]), ["2 things could not be added to Screening"]);
});
