/**
 * The one picture of Retake (src/guide.ts) is what an agent learns first: the MCP server hands it over as its
 * `instructions`, `about` answers from it, and llms.txt and the map in README.md, AGENTS.md and skill/SKILL.md are
 * written from it. These keep all of them the same, and keep the instructions short enough to be read.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { entry } from "../src/paths.js";
import { AREAS, MAP_END, MAP_FILES, MAP_START, RULES, TOPICS, about, areaLine, findTopic, llmsTxt, mapMarkdown, mcpInstructions } from "../src/guide.js";
import { BROWSER_SIZES } from "../src/browser-home.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8");
const toolNames = () => [...read("src/operator/tools.ts").matchAll(/registerTool\("([a-z_]+)"/g)].map((m) => m[1]);

test("the MCP server's initialize reply carries the instructions, and `about` answers with and without a topic", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-guide-"));
  const env = Object.fromEntries(Object.entries(process.env).filter((p): p is [string, string] => p[1] !== undefined));
  const client = new Client({ name: "guide-test", version: "1.0" });
  await client.connect(new StdioClientTransport({
    ...entry("operator/tools"), cwd: root, stderr: "pipe",
    env: { ...env, RETAKE_ROOT: root, RETAKE_OUT: path.join(root, "outputs"), RETAKE_UI: "", RETAKE_SESSION: "", RETAKE_PROJECT: "", RETAKE_NO_UPDATE: "1" },
  }));
  try {
    assert.equal(client.getInstructions(), mcpInstructions());
    const tools = (await client.listTools()).tools;
    const a = tools.find((t) => t.name === "about");
    assert.ok(a, "an about tool");
    assert.equal(a.annotations?.readOnlyHint, true);
    assert.match(a.description ?? "", /^What Retake is and how to use it/);
    assert.match(a.description ?? "", /when the person asks anything about Retake/);
    const say = async (args: Record<string, unknown>) => ((await client.callTool({ name: "about", arguments: args })).content as { text: string }[])[0].text;
    assert.equal(await say({}), about());
    for (const x of AREAS) assert.ok((await say({})).includes(areaLine(x)), `the map has ${x.name}`);
    assert.equal(await say({ topic: "watch" }), about("watch"));
    assert.match(await say({ topic: "what data leaves my machine" }), /^Your data/);
  } finally {
    await client.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the instructions are short, name every area with the tool to call first, and carry every rule", () => {
  const i = mcpInstructions();
  assert.ok(i.length <= 2500, `the instructions are ${i.length} characters; keep them under 2,500`);
  for (const a of AREAS) assert.ok(i.includes(areaLine(a)), a.name);
  for (const r of RULES) assert.ok(i.includes(r.replace(/`/g, "")), r);
  assert.match(i, /call about/);
  // Every tool an area names exists (names with an underscore are tools; `run` and the like are arguments).
  const tools = new Set(toolNames());
  const named = AREAS.flatMap((a) => [a.first, a.next, ...a.guide.agent]).flatMap((s) => [...s.matchAll(/`([a-z]+_[a-z_]+)`/g)].map((m) => m[1]));
  assert.ok(named.length > 8);
  for (const t of named) assert.ok(tools.has(t), `the guide names ${t}, which is not a tool`);
  for (const a of AREAS) { const t = /^`([a-z_]+)`/.exec(a.first)?.[1]; if (t) assert.ok(tools.has(t), `${a.name} starts with ${t}`); }
});

test("about finds the part a person asks about, in their words", () => {
  const cases: [string, string][] = [
    ["watch", "watch"], ["How do I test my invoicing flow?", "watch"], ["record a demo of my app", "show"],
    ["screening", "screening"], ["prototype", "prototype"], ["vandal", "vandal"], ["make it like my Ovid Library one", "north-star"],
    ["release review", "release-review"], ["what data leaves my machine", "privacy"], ["What happens to my data?", "privacy"],
    ["price", "price"], ["is it free", "price"], ["update", "update"], ["uninstall", "uninstall"], ["sign in", "sign-in"],
    ["how big is the download", "download"], ["the gold cursor", "cursor"], ["the window", "window"], ["how do I start", "start"],
  ];
  for (const [q, id] of cases) {
    const f = findTopic(q);
    assert.equal(f?.area?.id ?? f?.topic?.id, id, q);
  }
  assert.match(about("nothing like this at all qqq"), /Here is the whole map/);
  // Each area's guide has every part a person needs.
  for (const a of AREAS) {
    const g = about(a.name);
    for (const h of ["What you'll see:", "What your agent does:", "Again:", "When it goes wrong:"]) assert.ok(g.includes(h), `${a.name}: ${h}`);
  }
  for (const t of TOPICS) assert.ok(about(t.name).startsWith(t.name), t.name);
});

test("llms.txt and the map in every document an agent reads come from the one source", () => {
  assert.equal(read("llms.txt"), llmsTxt(), "llms.txt has drifted: run npm run guide");
  for (const f of MAP_FILES) {
    const doc = read(f);
    const a = doc.indexOf(MAP_START), b = doc.indexOf(MAP_END);
    assert.ok(a >= 0 && b > a, `${f} carries the map`);
    assert.equal(doc.slice(a + MAP_START.length, b).trim(), mapMarkdown(), `${f}'s map has drifted: run npm run guide`);
  }
  // The map is near the top of each, before any area's own section.
  for (const f of MAP_FILES) assert.ok(read(f).indexOf(MAP_START) < 2500, `${f}: the map comes first`);
});

test("the guide uses the names and sizes a person sees", () => {
  const all = [mcpInstructions(), about(), ...AREAS.map((a) => about(a.name)), ...TOPICS.map((t) => about(t.name))].join("\n");
  assert.doesNotMatch(all, /\bDemos area\b|\bTo approve\b|550 MB|~150 MB/);
  assert.ok(about("download").includes(`about ${BROWSER_SIZES.shell.download} MB (${BROWSER_SIZES.shell.disk} MB on disk)`));
  assert.ok(about("download").includes(`about ${BROWSER_SIZES.full.download} MB (${BROWSER_SIZES.full.disk} MB on disk)`));
  const ui = ["watch.html", "vandal.js", "approve.html", "prototype.html"].map((f) => read(`src/ui/${f}`)).join("\n");
  for (const words of ["Try it yourself", "Watch the run", "Let Vandal loose", "Keep my pick", "Test live", "Add an app", "Retake it"]) {
    assert.ok(ui.includes(words), `the window says “${words}”`);
  }
  assert.ok(read("src/ui/watch.html").includes("That’s expected"));
});
