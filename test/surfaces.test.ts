/**
 * A feature agents cannot see does not exist.
 *
 * The whole `flag` / `fixed` / `unflag` loop was built, tested, demoed in the
 * window and released — with no MCP tool and no mention in a single document.
 * Agents drive Retake over MCP with no shell. They could never have found it.
 * It shipped as dead weight and nobody would have noticed for weeks.
 *
 * So this is a build failure rather than a habit. Every verb has to be
 * declared: agent-facing, and then it must have a tool and appear in the docs
 * an agent actually reads — or human-only, which is a decision somebody made
 * on purpose rather than a thing that was forgotten.
 *
 * If a new verb makes this fail, add the tool and the docs. Do not move it to
 * HUMAN_ONLY to get a green build.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEMO_AREA } from "../src/areas.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8");

/**
 * Verbs a person runs at a terminal, or that set the workspace up. An agent
 * driving Retake has no shell and no reason to reach for these — several of
 * them (install, ui, signin, secret) exist precisely BECAUSE an agent must
 * not do that part.
 */
const HUMAN_ONLY = new Set([
  "install", "init", "doctor", "ui", "mcp", "agent", "help",
  "build-native",                          // compiles a helper on the person's Mac; it then asks macOS for permission
  "signin", "secret", "login", "logins",  // the person types the password, never the agent
  "list", "presets", "validate",         // the agent has read_manifest / write_manifest / the tool list
  "takes", "restore", "tidy",            // housekeeping over the whole workspace
  "describe", "contact", "gif", "check", // covered by draft / receipts / the run tool's own report
  "new",                                   // a first-session skeleton; with tools, write_manifest / watch_write
  "golden",                                // explicit human approval; agents may not approve their own references
  "update",                                // replaces Retake's own files; it updates itself, and a person presses Update
  "release",                               // screens Retake's own release notes before Retake ships; whoever releases Retake runs it, and the owner decides in Screening
]);

/**
 * Every VERB the CLI exposes, straight from the source — the commands hung off
 * `program` (the video ones then move under `retake demo`, see src/areas.ts),
 * not the sub-commands hung off them. `retake demo routine set` is not a verb
 * an agent reaches for; `retake demo routine` is, and it is the one that has
 * to have a tool and a mention in the docs.
 */
function cliVerbs(): string[] {
  const src = read("src/cli.ts");
  return [...src.matchAll(/\bprogram\s*\.command\("([a-z-]+)"/g)].map((m) => m[1]).sort();
}

/** Everything the MCP server exposes. */
function mcpTools(): string[] {
  const src = read("src/operator/tools.ts");
  return [...src.matchAll(/registerTool\("([a-z_]+)"/g)].map((m) => m[1]).sort();
}

test("every CLI verb is either agent-facing or deliberately human-only", () => {
  // The point is that adding a verb forces the decision. A verb that is
  // neither is a verb somebody forgot to finish.
  const tools = new Set(mcpTools());
  // A verb with parts (`retake taste shape`) is reached by a tool named for its part (`taste_shape`).
  // A verb whose tools are named for what the agent does with it: `retake screening` is `to_approve` and `approvals`.
  const NAMED: Record<string, string[]> = { screening: ["to_approve", "approvals"], like: ["look_reference"] };
  const reached = (v: string) => tools.has(v) || [...tools].some((t) => t.startsWith(`${v.replace(/-/g, "_")}_`)) || (NAMED[v] ?? []).some((t) => tools.has(t));
  const invisible = cliVerbs().filter((v) => !HUMAN_ONLY.has(v) && !reached(v));
  assert.deepEqual(invisible, [], `these verbs exist but no agent can reach them: ${invisible.join(", ")}\n` +
    "Give each one an MCP tool, or add it to HUMAN_ONLY with a reason.");
});

test("every agent-facing verb appears in the documents an agent reads", () => {
  const agents = read("AGENTS.md");
  const skill = read("skill/SKILL.md");
  const missing: string[] = [];
  for (const v of cliVerbs()) {
    if (HUMAN_ONLY.has(v)) continue;
    const named = new RegExp(`(retake ${DEMO_AREA.has(v) ? "demo " : ""}${v}\\b|\`${v}\`)`);
    if (!named.test(agents)) missing.push(`${v} → AGENTS.md`);
    if (!named.test(skill)) missing.push(`${v} → skill/SKILL.md`);
  }
  assert.deepEqual(missing, [], `built but undocumented:\n  ${missing.join("\n  ")}`);
});

test("every MCP tool carries a description an agent can act on", () => {
  // A tool with a one-line label is a tool nobody picks. These descriptions
  // are the only thing an agent sees before deciding to call it.
  const src = read("src/operator/tools.ts");
  const thin: string[] = [];
  for (const m of src.matchAll(/registerTool\("([a-z_]+)",\s*\{\s*\n?\s*description:\s*(["'`])([\s\S]*?)\2/g)) {
    if (m[3].trim().length < 60) thin.push(m[1]);
  }
  assert.deepEqual(thin, [], `these tools describe themselves too thinly to be chosen well: ${thin.join(", ")}`);
});

test("the checks that judge a picture are all reachable, and all documented", () => {
  // Named explicitly rather than derived: these are the ones whose whole value
  // is that an agent runs them without being asked each time, and they are the
  // ones that went missing.
  for (const v of ["verify", "sweep", "sense", "destroy", "notes", "flag", "fixed"]) {
    assert.ok(mcpTools().includes(v), `${v} has no MCP tool`);
    assert.match(read("skill/SKILL.md"), new RegExp(`\`${v}\``), `${v} is not in the skill`);
  }
});

test("the README lists the verbs a person types", () => {
  const readme = read("README.md");
  for (const v of ["verify", "sweep", "sense", "destroy", "notes", "fixed"]) {
    assert.match(readme, new RegExp(`retake demo ${v}`), `${v} is missing from the README`);
  }
});

test("the docs name the video commands by their area", () => {
  // The old top-level names still run, but a reader copying from the docs
  // should learn the new ones. One line per file may say what the old name was.
  const old = new RegExp(`(?<!npm run )\\bretake (${[...DEMO_AREA].join("|")})\\b(?![-\\w])`, "g");
  for (const f of ["AGENTS.md", "CLAUDE.md", "README.md", "skill/SKILL.md", "llms.txt", "docs/watch.md", "docs/stitch.md"]) {
    const hits = [...read(f).matchAll(old)].map((m) => m[0]);
    assert.ok(hits.length <= 2, `${f} still uses old names: ${hits.join(", ")}`);
  }
});
