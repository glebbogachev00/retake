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

test("the Show sign-in dialog says what is happening and what to do next, and while the browser downloads, what comes after", () => {
  const chat = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "ui", "chat.html"), "utf8");
  assert.doesNotMatch(chat, /The demo starts behind a login\./, "never only that it is behind a login");
  const src = /function askLogin\(r\) \{[\s\S]*?\n\}/.exec(chat)![0];
  assert.match(src, /Give Retake a test account for it once, and it signs in by itself every time it records\./, "the next move, whatever the agent said");
  assert.match(src, /Next, a browser window opens at \$\{r\.site\} for you to sign in\./, "the wait says what comes after it");
  assert.match(src, /a file on this computer that only you can read/, "a file is never named by its path");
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

test("the sign-in form says where the login really goes: the keyring by its name, the private file once it has fallen back, there from then on", async () => {
  const { withFallback, storeWords } = await import("../src/logins.js");
  const os = await import("node:os");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "retake-where-"));
  const marker = path.join(dir, "keyring-refused");
  const kept = new Map<string, string>();
  const refusing = { where: "this computer's keyring", get: () => undefined, set: () => { throw new Error("no keyring"); }, remove: () => {} };
  const file = { where: path.join(dir, "logins.json") + " (readable by you only)", get: (s: string, f: string) => kept.get(s + f), set: (s: string, f: string, v: string) => { kept.set(s + f, v); }, remove: () => {} };
  try {
    assert.equal(storeWords(withFallback(refusing, file, marker).where), "this computer's keyring", "Linux: the keyring, never a Keychain");
    withFallback(refusing, file, marker).set("localhost:4391", "user", "demo@fernleaf.test");
    // A new window, after the keyring refused once: the form says the file before anything is typed.
    assert.equal(storeWords(withFallback(refusing, file, marker).where), "a file on this computer that only you can read");
    assert.equal(storeWords("your Mac's Keychain"), "your Mac's Keychain");
    assert.equal(storeWords(null), "this computer");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  // No request for a sign-in names the Keychain: where it goes is the form's to say, from the store itself.
  for (const f of ["src/window-link.ts", "src/operator/tools.ts", "src/ui/watch.html", "src/ui/chat.html"]) {
    const src = fs.readFileSync(path.join(import.meta.dirname, "..", f), "utf8");
    assert.doesNotMatch(src, /stays in your Keychain/, f);
    assert.doesNotMatch(src, /a file on this Mac/, f);
  }
});

test("a one-step test that fills a form plays its own presses for the client, never its sign-in", async () => {
  const { walkOf } = await import("../src/watch/fix-share.js");
  const os = await import("node:os");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "retake-walk-"));
  fs.mkdirSync(path.join(dir, "shots"));
  for (let i = 1; i <= 4; i++) fs.writeFileSync(path.join(dir, "shots", `press-00${i}.jpg`), "x");
  const acts = [
    { kind: "click", x: 0.3, y: 0.2, url: "http://a.test/login", still: "shots/press-001.jpg" },
    { kind: "click", x: 0.3, y: 0.3, url: "http://a.test/orders/new", still: "shots/press-002.jpg" },
    { kind: "choose", x: 0.3, y: 0.4, url: "http://a.test/orders/new", still: "shots/press-003.jpg" },
    { kind: "click", x: 0.3, y: 0.5, url: "http://a.test/orders/new", still: "shots/press-004.jpg" },
  ];
  const copied: string[] = [];
  const walk = walkOf({ n: 1, acts } as never, dir, (from, as) => { copied.push(path.basename(from)); return `v/${as}.jpg`; }, "after");
  assert.deepEqual(walk.map((w) => [w.y, w.click]), [[0.3, true], [0.4, false], [0.5, true]], "the form's presses, in order; the sign-in left out");
  assert.deepEqual(copied, ["press-002.jpg", "press-003.jpg", "press-004.jpg"]);
});

test("a recording's step reads in words in the Demos window, never as its selector", () => {
  const chat = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "ui", "chat.html"), "utf8");
  const src = /function plainStep\(l\) \{[\s\S]*?\n\}/.exec(chat)![0];
  const plainStep = new Function(`${src}; return plainStep;`)() as (l: string) => string;
  assert.equal(plainStep("click button:has-text('Add order')"), "Pressing “Add order”");
  assert.equal(plainStep('type "Juniper Cafe" → #customer'), "Typing “Juniper Cafe”");
  assert.equal(plainStep('select "Fiddle-leaf fig" in #item'), "Choosing “Fiddle-leaf fig”");
  assert.equal(plainStep("wait 2500ms"), "Holding the frame");
  assert.equal(plainStep("wait for .ok"), "Waiting for the page");
  assert.equal(plainStep("fill #qty"), "Filling in a field");
  assert.match(chat, /finishing: 'putting the video together'/, "after the last step it says the video is being put together");
});

test("the fix page says what each run ran in, from what its session recorded, and nothing it did not", async () => {
  const { browserOf } = await import("../src/watch/fix-share.js");
  const os = await import("node:os");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "retake-ranin-"));
  const run = (meta: object) => { fs.writeFileSync(path.join(dir, "session.json"), JSON.stringify({ id: "x", title: "x", startedAt: "", endedAt: null, video: null, ...meta })); return { session: "x", dir, at: "", failed: false, record: null }; };
  assert.equal(browserOf(run({ browser: { name: "chromium", version: "140" }, viewport: { width: 1280, height: 800 } })), "Chromium, 1280 px wide");
  assert.equal(browserOf(run({})), null, "an older session says nothing; nothing is guessed");
  const page = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "ui", "watch.html"), "utf8");
  assert.match(page, /id="shline" type="button">Copy the line<\/button>/);
  assert.match(page, /r\.headline \+ ' The before and after are attached\.'/);
  assert.match(page, /One page that shows the fix held: the run before beside the run after\./);
});

test("a second app: its tests land in its own project, the question names it, and the fix button says what it does", async () => {
  const page = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "ui", "watch.html"), "utf8");
  assert.match(page, /if \(J\.addedTo && J\.addedTo\.id\) project\.set\(J\.addedTo\.id\);/, "the window goes to the project the tests went into");
  assert.match(page, /\.add \.btnrow \.into \{ order:-2;/, "on a phone, which project comes above Add");
  assert.doesNotMatch(page, />Show your client</);
  assert.match(page, /data-showfix="">Show the fix<\/button>/);
  const { spaceQuestion } = await import("../src/watch/spaces.js");
  assert.match(spaceQuestion("http://larkspur.localhost:4442/", "Larkspur"), /^Is Larkspur a test space/);
  assert.match(spaceQuestion("https://app.example.com/x"), /^Is app\.example\.com a test space/, "the address only when there is no name");
});

test("`retake ports` says each listener's program and folder and marks the one in this project, so the agent opens only the person's app", async () => {
  const { describePorts, programOf } = await import("../src/appserver.js");
  const os = await import("node:os");
  const here = fs.mkdtempSync(path.join(os.tmpdir(), "retake-ports-"));
  fs.writeFileSync(path.join(here, "package.json"), "{}");
  try {
    assert.equal(programOf("/usr/local/bin/node", "/usr/local/bin/node --inspect server.js --port 4988"), "node server.js");
    assert.equal(programOf("/Library/Frameworks/Python.framework/Versions/3.12/Resources/Python.app/Contents/MacOS/Python", "/Library/Frameworks/Python.framework/Versions/3.12/Resources/Python.app/Contents/MacOS/Python -m http.server 4563"), "Python -m http.server");
    assert.equal(programOf("/Applications/Some App.app/Contents/MacOS/Some App", "/Applications/Some App.app/Contents/MacOS/Some App --token=abc"), "Some App", "never its arguments");
    const out = describePorts(here, [
      { port: 3000, pid: 11, program: "node server.js", folder: here },
      { port: 4747, pid: 12, program: "node server.mjs", folder: path.join(os.homedir(), "Documents", "Writing", "someone-else") },
      { port: 5000, pid: 13, program: "ControlCenter", folder: null },
    ]);
    assert.match(out, /:3000 {2}node server\.js {2}in .*← this project \(http:\/\/localhost:3000\)/);
    assert.match(out, /:4747 {2}node server\.mjs {2}in ~\/Documents\/Writing\/someone-else$/m, "another folder: named, never marked");
    assert.match(out, /Open only the person's app/);
    assert.match(out, /don't open their pages/);
    const none = describePorts(here, [{ port: 4747, pid: 12, program: "node server.mjs", folder: "/elsewhere" }]);
    assert.match(none, /None of these runs in this project/);
    assert.match(describePorts(os.homedir(), [{ port: 4747, pid: 12, program: "node server.mjs", folder: path.join(os.homedir(), "x") }]), /None of these runs in this project/, "a home folder holds everything: nothing is marked by it");
  } finally { fs.rmSync(here, { recursive: true, force: true }); }
});
