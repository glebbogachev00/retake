/* A studio developer's first run, walked as a stranger (29 Dec 2026): the small decisions that made it
   confusing, each pinned so it stays fixed. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { countsOnly } from "../src/watch/compare.js";
import { siteName, titleName } from "../src/watch/names.js";

test("a total that moves with the data Retake's own test added is counts moving, not the app changing", () => {
  assert.equal(countsOnly({ removed: ["Total: $244"], added: ["Total: $282"] }), true);
  assert.equal(countsOnly({ removed: ["3 orders", "Total: $1,240.50"], added: ["Total: $1,278.50", "4 orders"] }), true);
  // Words changed, or a line gone with nothing in its place: a real change.
  assert.equal(countsOnly({ removed: ["Total: $244"], added: ["Total: unavailable"] }), false);
  assert.equal(countsOnly({ removed: ["Order added."], added: [] }), false);
  assert.equal(countsOnly({ removed: ["Orders"], added: ["Orders"] }), false, "no number in it: not a count");
  assert.equal(countsOnly(undefined), false);
});

test("an app is called by its own name, from its pages' titles, never by its address", () => {
  assert.equal(siteName({ pages: [{ title: "Sign in · Fernleaf" }, { title: "Orders · Fernleaf" }, { title: "New order · Fernleaf" }] }), "Fernleaf");
  assert.equal(siteName({ pages: [{ title: "Sign in · Fernleaf" }] }), "Fernleaf");
  assert.equal(siteName({ pages: [{ title: "Larkspur" }, { title: "Larkspur" }] }), "Larkspur");
  assert.equal(siteName({ pages: [{ title: "Sign in" }] }), null, "a page's job is not a name");
  assert.equal(siteName({ pages: [{ title: "localhost:4391" }] }), null);
  assert.equal(siteName({ pages: [] }), null);
});

test("a demo's opening card reads the site's name, past the page's job", () => {
  assert.equal(titleName("Sign in · Fernleaf"), "Fernleaf");
  assert.equal(titleName("Fernleaf — plants for offices"), "Fernleaf");
  assert.equal(titleName("Fernleaf"), "Fernleaf");
});

test("the window never names an AI that is not signed in, and offers its sign-in instead", () => {
  const routes = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "ui", "watch-routes.ts"), "utf8");
  const page = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "ui", "watch.html"), "utf8");
  assert.match(routes, /aiSignIn: aiSignIn\(\)/);
  assert.match(page, /isn’t signed in on this Mac, so the suggestions come from the pages themselves/);
  assert.match(page, /Sign in to \$\{agent\}/);
});

test("no terminal step is shown in the Demos window when Retake has stopped", () => {
  const chat = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "ui", "chat.html"), "utf8");
  assert.doesNotMatch(chat, /Start it again with `retake ui`/);
  assert.doesNotMatch(chat, /its sign-in has expired/, "someone who never signed in is not told it expired");
});

test("a Keychain that refuses a sign-in is not a dead end: it is kept in the private file, and found again", async () => {
  const { withFallback } = await import("../src/logins.js");
  const kept = new Map<string, string>();
  const refusing = { where: "your Mac's Keychain", get: () => undefined, set: () => { throw new Error("The authorization was canceled by the user."); }, remove: () => {} };
  const file = { where: "/home/x/.config/retake/logins.json (readable by you only)", get: (s: string, f: string) => kept.get(s + f), set: (s: string, f: string, v: string) => { kept.set(s + f, v); }, remove: () => {} };
  const s = withFallback(refusing, file);
  assert.equal(s.where, "your Mac's Keychain");
  s.set("localhost:4391", "user", "demo@fernleaf.test");
  s.set("localhost:4391", "password", "secret");
  assert.equal(s.get("localhost:4391", "password"), "secret");
  assert.match(s.where, /readable by you only/, "it says where it went");
});
