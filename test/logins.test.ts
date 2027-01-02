/** Saved logins: one per site, filled in by name, never handed back.
    Every test here uses the plain-file store (RETAKE_LOGIN_FILE) so nothing
    touches the real Keychain; the Keychain itself is the same four calls. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn, spawnSync } from "node:child_process";

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "retake-logins-"));
process.env.RETAKE_LOGIN_FILE = path.join(DIR, "logins.json");

const { forgetLogin, hasLogin, listLogins, loginNames, readLogin, saveLogin, siteOf } = await import("../src/logins.js");
const { expandEnv, signInAt } = await import("../src/manifest.js");

test.after(() => fs.rmSync(DIR, { recursive: true, force: true }));

test("a site is its host and port — two local apps are two logins", () => {
  assert.equal(siteOf("https://App.Example.com/dashboard?x=1"), "app.example.com");
  assert.equal(siteOf("http://localhost:3000/app"), "localhost:3000");
  assert.notEqual(siteOf("http://localhost:3000"), siteOf("http://localhost:3179"));
});

test("a saved login is read back by field, and the list never carries a value", () => {
  saveLogin("app.example.com", { user: "demo@example.com", password: 'p@ss "q" \\ $x', totp: "JBSW Y3DP EHPK 3PXP" });
  assert.equal(readLogin("app.example.com", "password"), 'p@ss "q" \\ $x');
  assert.equal(readLogin("app.example.com", "totp"), "JBSWY3DPEHPK3PXP", "a pasted key loses its spaces");
  assert.ok(hasLogin("app.example.com"));
  assert.deepEqual(loginNames("app.example.com"), ["${LOGIN_USER}", "${LOGIN_PASSWORD}", "${TOTP:LOGIN_TOTP}"]);
  const listed = JSON.stringify(listLogins());
  assert.match(listed, /app\.example\.com/);
  assert.ok(!listed.includes("demo@example.com") && !listed.includes("p@ss"), "the site list is names only");
  assert.throws(() => saveLogin("app.example.com", { password: "two\nlines" }), /line break/);
});

test("${LOGIN_*} fills from the demo's own site; .env still wins; another site stops loudly", () => {
  saveLogin("localhost:4999", { user: "demo", password: "from-keychain" });
  signInAt("http://localhost:4999/app");
  assert.equal(expandEnv("${LOGIN_USER}:${LOGIN_PASSWORD}"), "demo:from-keychain");
  process.env.LOGIN_PASSWORD = "from-env";
  try { assert.equal(expandEnv("${LOGIN_PASSWORD}"), "from-env", "an existing .env value is not overridden"); }
  finally { delete process.env.LOGIN_PASSWORD; }
  signInAt("http://localhost:5000/");
  assert.throws(() => expandEnv("${LOGIN_PASSWORD}"), /^Error: No login saved for localhost:5000: save one in the Retake window/);
  signInAt(null);
});

test("forgetting a site removes every field and its line in the list", () => {
  saveLogin("gone.example", { user: "u", password: "p" });
  assert.equal(forgetLogin("gone.example"), true);
  assert.equal(readLogin("gone.example", "password"), undefined);
  assert.ok(!listLogins().some((l) => l.site === "gone.example"));
  assert.equal(forgetLogin("gone.example"), false);
});

test("`retake login` saves from the terminal; `retake logins` shows sites, never values", () => {
  const env = { ...process.env, RETAKE_LOGIN_FILE: path.join(DIR, "cli.json") };
  const cli = path.resolve("dist/cli.js");
  const out = execFileSync(process.execPath, [cli, "login", "localhost:4321", "--stdin"], { input: "cli-user\ncli-secret-pw\n\n", env, encoding: "utf8" });
  assert.match(out, /saved\. Every demo of localhost:4321 signs in with \$\{LOGIN_USER\}, \$\{LOGIN_PASSWORD\}/);
  assert.ok(!out.includes("cli-secret-pw"));
  const list = execFileSync(process.execPath, [cli, "logins"], { env, encoding: "utf8" });
  assert.match(list, /localhost:4321 {2}· {2}user, password/);
  assert.ok(!list.includes("cli-user") && !list.includes("cli-secret-pw"));
  assert.match(execFileSync(process.execPath, [cli, "login", "localhost:4321", "--forget"], { env, encoding: "utf8" }), /forgot the login for localhost:4321/);
});

test("a password piped into `retake login` is refused: it names the window's form, and nothing is saved", () => {
  const env = { ...process.env, RETAKE_LOGIN_FILE: path.join(DIR, "piped.json"), RETAKE_ROOT: fs.mkdtempSync(path.join(DIR, "ws-piped-")) };
  const cli = path.resolve("dist/cli.js");
  const r = spawnSync(process.execPath, [cli, "login", "localhost:4322"], { input: "agent-user\nagent-read-this-from-a-readme\n\n", env, encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /^No login saved for localhost:4322: save one in the Retake window \(http:\/\/localhost:\d+\/demos\), then run this again\.$/m);
  assert.match(r.stdout, /retake login http:\/\/localhost:4322 --wait/);
  assert.match(r.stdout, /A person at a terminal can run `retake login http:\/\/localhost:4322` there/);
  assert.ok(!r.stdout.includes("agent-read-this-from-a-readme"));
  assert.ok(!fs.existsSync(env.RETAKE_LOGIN_FILE), "nothing was saved");
  // Once it is saved (by the window, here straight into the store), the same command says so and --wait returns at once.
  fs.writeFileSync(env.RETAKE_LOGIN_FILE, JSON.stringify({ "localhost:4322": { user: "u", password: "p" } }));
  const w = spawnSync(process.execPath, [cli, "login", "localhost:4322", "--wait", "5"], { env, encoding: "utf8" });
  assert.equal(w.status, 0, w.stdout + w.stderr);
  assert.match(w.stdout, /a login is saved for localhost:4322/);
});

test("a dry run or a take with no saved login stops before the browser, in one line", async () => {
  const { dryRun } = await import("../src/dryrun.js");
  const { Manifest } = await import("../src/manifest.js");
  const m = Manifest.parse({ name: "behind", url: "http://localhost:4977/", setup: [
    { action: "fill", selector: "#email", text: "${LOGIN_USER}", secret: true },
    { action: "fill", selector: "#password", text: "${LOGIN_PASSWORD}", secret: true },
    { action: "click", selector: "button" },
  ], steps: [{ action: "scene", label: "list" }, { action: "waitFor", selector: "#new" }] });
  const started = Date.now();
  await assert.rejects(dryRun(m, path.join(DIR, "demos"), () => {}), /^Error: No login saved for localhost:4977: save one in the Retake window \(http:\/\/localhost:\d+\/demos\), then run this again\.$/);
  assert.ok(Date.now() - started < 3000, "no step ran, no timeout was waited out");
  saveLogin("localhost:4977", { user: "demo", password: "pw" });
  const { missingLogins } = await import("../src/login-preflight.js");
  assert.deepEqual(missingLogins(m, false), [], "saved: nothing missing");
  forgetLogin("localhost:4977");
});

test("a journey's sign-in with no saved login is found before it runs", async () => {
  const { missingJourneyLogin } = await import("../src/watch/journeys.js");
  const src = (call: string) => `export const url = "http://localhost:4978";\nexport default async function (page, w, { signIn }) {\n  // await signIn("http://commented.example")\n  await ${call};\n}`;
  assert.deepEqual(missingJourneyLogin(src("signIn()"), "http://localhost:4978"), { site: "localhost:4978", url: "http://localhost:4978" });
  assert.deepEqual(missingJourneyLogin(src(`signIn("https://portal.example.org/app", { as: "staff" })`), null), { site: "portal.example.org", url: "https://portal.example.org", as: "staff" });
  assert.equal(missingJourneyLogin(src("signIn(someVariable)"), "http://localhost:4978"), null, "an address built at run time is left to the run");
  saveLogin("localhost:4978", { user: "demo", password: "pw" });
  assert.equal(missingJourneyLogin(src("signIn()"), "http://localhost:4978"), null);
  forgetLogin("localhost:4978");
});

test("the window asks per site, saves to the store, and never sends a value back", async () => {
  const root = fs.mkdtempSync(path.join(DIR, "ws-"));
  fs.mkdirSync(path.join(root, "demos"));
  // A port the system says is free, never a guess in the range other windows and apps on this Mac use.
  const port = await new Promise<number>((ok, no) => { const s = net.createServer().once("error", no).listen(0, "127.0.0.1", () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(p)); }); });
  const env = { ...process.env, RETAKE_OPEN: "0", RETAKE_ROOT: root, RETAKE_OUT: path.join(root, "outputs"), RETAKE_LOGIN_FILE: path.join(DIR, "window.json") };
  const ui = spawn(process.execPath, [path.resolve("dist/cli.js"), "ui", "--port", String(port)], { stdio: "ignore", env });
  try {
    const base = `http://127.0.0.1:${port}`;
    const until = Date.now() + 30_000;
    for (;;) {
      try { if ((await fetch(base + "/")).ok) break; } catch { /* not yet */ }
      if (Date.now() > until) throw new Error("the window never came up");
      await new Promise((r) => setTimeout(r, 300));
    }
    const token = fs.readFileSync(path.join(root, ".drafts", "ui-token"), "utf8").trim();
    const post = (p: string, body: unknown, headers: Record<string, string> = { "x-retake-token": token }) =>
      fetch(base + p, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

    assert.equal((await post("/api/logins/request", { url: "http://localhost:4888/app", why: "x" }, {})).status, 401, "no token, no form");
    const { id } = await (await post("/api/logins/request", { url: "http://localhost:4888/app", why: "The dashboard is behind a login." })).json() as { id: string };
    const again = await (await post("/api/logins/request", { url: "http://localhost:4888/other", why: "y" })).json() as { id: string };
    assert.equal(again.id, id, "one form per site, however often it is asked");
    const pending = await (await fetch(base + "/api/logins/pending", { headers: { "x-retake-token": token } })).json() as { site: string; store: string }[];
    assert.deepEqual(pending.map((p) => p.site), ["localhost:4888"]);
    // What waits on a sign-in (a test, a demo) goes with it, so the page that answers it can go where its progress shows.
    await post("/api/logins/request", { url: "http://localhost:4889/", why: "A test signs in first.", area: "watch" });
    await post("/api/logins/request", { url: "http://localhost:4890/", why: "z", area: "elsewhere" });
    const withArea = await (await fetch(base + "/api/logins/pending", { headers: { "x-retake-token": token } })).json() as { site: string; area?: string }[];
    assert.deepEqual(withArea.map((p) => [p.site, p.area ?? null]), [["localhost:4888", null], ["localhost:4889", "watch"], ["localhost:4890", null]]);

    assert.equal((await post(`/api/logins/${id}/save`, { user: "demo", password: "" })).status, 400, "both fields, or nothing");
    const saved = await post(`/api/logins/${id}/save`, { user: "demo", password: "window-secret-pw" });
    assert.equal(saved.status, 200);
    assert.ok(!(await saved.text()).includes("window-secret-pw"));
    const state = await (await fetch(`${base}/api/logins/${id}`, { headers: { "x-retake-token": token } })).text();
    assert.match(state, /"filled":"login"/);
    assert.match(state, /"saved":true/);
    assert.ok(!state.includes("window-secret-pw") && !state.includes("\"demo\""));
    const stored = JSON.parse(fs.readFileSync(env.RETAKE_LOGIN_FILE, "utf8"));
    assert.equal(stored["localhost:4888"].password, "window-secret-pw");
  } finally {
    ui.kill();
  }
});

test("several test accounts on one site: each under its own name, and a journey picks one with `as`", async () => {
  const { loginKey } = await import("../src/logins.js");
  const { signInOn, MissingLogin } = await import("../src/watch/journeys.js");
  assert.equal(loginKey("portal.example.com"), "portal.example.com");
  assert.equal(loginKey("portal.example.com", "Staff"), "staff@portal.example.com");
  assert.throws(() => loginKey("portal.example.com", "a b"), /can't name a login/);
  saveLogin(loginKey("portal.example.com", "staff"), { user: "test-staff@example.com", password: "pw" });
  assert.equal(readLogin("staff@portal.example.com", "user"), "test-staff@example.com");
  assert.equal(readLogin("portal.example.com", "user"), undefined, "the site's own login is a different one");
  // A missing named login says which account, and that it is saved in the window: never a terminal line.
  const page = { url: () => "about:blank" } as unknown as import("playwright").Page;
  await assert.rejects(signInOn(page, "https://portal.example.com", { as: "admin" }), (e: unknown) => e instanceof MissingLogin && /^No login saved for portal\.example\.com \(the “admin” account\): save one in the Retake window \(http:\/\/localhost:\d+\/watch\/activity\), then run this again\.$/.test((e as Error).message));
});
