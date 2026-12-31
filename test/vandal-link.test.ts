// Paste a link: where an address goes is decided before anything opens it (src/ext/vandal-link.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { appName, decideLink, linkQuestion } from "../src/ext/vandal-link.js";
import { samePlace } from "../src/ext/vandal.js";
import { spaceAnswer } from "../src/watch/spaces.js";

const ws = () => fs.mkdtempSync(path.join(os.tmpdir(), "vandal-link-"));

test("an address on this computer just goes; one elsewhere asks first and is never opened without a yes", () => {
  const root = ws();
  assert.equal(decideLink(root, "127.0.0.1:4481").kind, "write");
  const ask = decideLink(root, "staging.example.com");
  assert.equal(ask.kind, "ask");
  assert.equal(ask.kind === "ask" && ask.question, linkQuestion("staging.example.com"));
  assert.equal(spaceAnswer(root, "https://staging.example.com"), null, "asking writes nothing");
  assert.equal(decideLink(root, "staging.example.com", false).kind, "no");
  assert.equal(decideLink(root, "staging.example.com").kind, "no", "a no is remembered, like Watch's");
  const other = decideLink(root, "copy.example.org", true);
  assert.equal(other.kind, "write");
  assert.equal(spaceAnswer(root, "https://copy.example.org"), true, "a yes is kept where Watch keeps it");
  assert.equal(decideLink(root, "not an address at all").kind, "bad");
});

test("an address made from the typed title is the same place, with other words in it", () => {
  assert.equal(samePlace("http://x/books/nicode-quotes", "http://x/books/night-ferry-3", ["Night Ferry"]), true);
  assert.equal(samePlace("http://x/library", "http://x/books/night-ferry", ["Night Ferry"]), false);
  assert.equal(samePlace("http://x/rooms/juniper", "http://x/bookings", ["Design review"]), false);
});

test("a project on this computer is named after the app, never its address", () => {
  assert.equal(appName("Capture | One place for all your thoughts"), "Capture");
  assert.equal(appName("capture."), "Capture");
  assert.equal(appName(""), null);
});
