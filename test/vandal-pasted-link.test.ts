/**
 * Paste a link works from the pasted address alone. A project whose tests take their address from the environment
 * (`process.env.LARKSPUR_URL || "http://…"`, in a file of their own they import) is the app at that address: the
 * link lets Vandal loose on it, with nothing added to the tests. Found on the 0.24 sample: Larkspur on
 * larkspur.localhost:4497 said "nothing to bend" until `export const url` was written into each test.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { decideLink } from "../src/ext/vandal-link.js";
import { canBend, refuseJourney } from "../src/ext/vandal.js";

const PASTED = "http://larkspur.localhost:4497";

function workspace(): { root: string; file: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-pasted-link-"));
  const dir = path.join(root, "watch", "larkspur");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "project.json"), JSON.stringify({ name: "Larkspur" }));
  fs.writeFileSync(path.join(dir, "_larkspur.mjs"), "export const APP = process.env.RETAKE_TEST_LINK_APP || 'http://larkspur.localhost:4471';\n");
  const file = path.join(dir, "book-a-room.mjs");
  fs.writeFileSync(file, [
    "import { APP } from './_larkspur.mjs';",
    "export const title = 'Book a room';",
    "export default async function (page, w) {",
    "  await w.step('Name the meeting', 'The name is in the field');",
    "  await page.goto(APP + '/rooms/juniper/book');",
    "  await page.fill('#purpose', 'Design review');",
    "  await page.click('text=Book it');",
    "  await w.result(true, 'Booked');",
    "}",
  ].join("\n"));
  return { root, file };
}

test("a pasted link reaches the project whose tests go to that address, with nothing added to them", () => {
  const { root, file } = workspace();
  const was = process.env.RETAKE_TEST_LINK_APP;
  try {
    process.env.RETAKE_TEST_LINK_APP = PASTED;
    assert.equal(refuseJourney(root, { name: "book-a-room", file }), null, "it says which app it tests: the one its code goes to");
    assert.ok(canBend(root, "larkspur"), "Vandal can bend it");
    const d = decideLink(root, PASTED);
    assert.equal(d.kind, "go", `the link goes straight to Vandal: ${JSON.stringify(d)}`);
    assert.equal((d as { project?: string }).project, "larkspur");
    assert.ok(!fs.readFileSync(file, "utf8").includes("export const url"), "the test was not edited");
  } finally {
    if (was === undefined) delete process.env.RETAKE_TEST_LINK_APP; else process.env.RETAKE_TEST_LINK_APP = was;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
