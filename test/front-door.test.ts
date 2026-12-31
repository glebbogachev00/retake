/* The window's `/` opens the area the person started with. Found in the 0.24 check: a workspace of demos
   opened on Watch, so somebody who came to record a video, told to open localhost:4310, landed in testing. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { areaOf, frontDoor, lastArea, rememberArea } from "../src/ui/front-door.js";

const ws = (o: { demos?: boolean; tests?: boolean } = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-door-"));
  if (o.demos) { fs.mkdirSync(path.join(root, "demos")); fs.writeFileSync(path.join(root, "demos", "tour.yaml"), "name: tour\n"); }
  if (o.tests) { fs.mkdirSync(path.join(root, "watch")); fs.writeFileSync(path.join(root, "watch", "sign-in.mjs"), "export default async () => {};\n"); }
  return root;
};

test("demos only opens Show; tests only opens Watch; nothing yet opens Watch's Add an app", () => {
  assert.equal(frontDoor(ws({ demos: true })), "/demos");
  assert.equal(frontDoor(ws({ tests: true })), "/watch");
  assert.equal(frontDoor(ws()), "/watch");
  // A demos folder holding only the environment or style notes is not a demo yet.
  const empty = ws();
  fs.mkdirSync(path.join(empty, "demos"));
  fs.writeFileSync(path.join(empty, "demos", "environment.yaml"), "x: 1\n");
  fs.writeFileSync(path.join(empty, "demos", "style.md"), "No zooms.\n");
  assert.equal(frontDoor(empty), "/watch");
});

test("with both, the area used last", () => {
  const root = ws({ demos: true, tests: true });
  assert.equal(frontDoor(root), "/watch", "Watch until one has been used");
  rememberArea(root, "show");
  assert.equal(lastArea(root), "show");
  assert.equal(frontDoor(root), "/demos");
  rememberArea(root, "watch");
  assert.equal(frontDoor(root), "/watch");
});

test("only the areas' pages count as using them", () => {
  assert.equal(areaOf("/demos"), "show");
  assert.equal(areaOf("/watch"), "watch");
  assert.equal(areaOf("/watch/screening"), "watch");
  assert.equal(areaOf("/watch.css"), null);
  assert.equal(areaOf("/watch/brand.js"), null);
  assert.equal(areaOf("/api/demos"), null);
});

test("the words that send someone to record a video give Show's own address", () => {
  for (const f of ["README.md", "skill/SKILL.md", "site/docs/index.html", "site/landing.js"]) {
    const s = fs.readFileSync(f, "utf8");
    assert.ok(s.includes("localhost:4310/demos"), `${f} names Show's address`);
  }
  const readme = fs.readFileSync("README.md", "utf8");
  assert.doesNotMatch(readme, /give them the link: http:\/\/localhost:4310\./);
});
