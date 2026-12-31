/* What Watch spots in the interface after the journeys ran. Fixture pages
   reproduce the InDepth portal's real issues: two tables with the same
   licence ids on one page, count cards restating a table, computer / machine
   / device across pages, three paragraphs before a form, "Updates every 10 s"
   and a Refresh button on a live page. Each is run through a real journey (so
   the capture is the one a nightly run makes) and must come back with its
   proof. A dismissed finding stays dismissed; a run with nothing to find
   says exactly "Nothing spotted by these checks"; and the window shows one
   quiet line, then the list. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium, type Route } from "playwright";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { runJourney } from "../src/watch/journeys.js";
import { readLast, readSnapshots } from "../src/watch/journey-store.js";
import { readFlagsIn } from "../src/watch/session.js";
import { KIND_WORDS, LOOK_FILE, NOTHING, dismiss, groupForAll, latestSteps, lookAt, parseRules, quote, readSpotState, spot, spotReport, termPattern, type Finding, type Looker } from "../src/watch/spotted.js";
import { runBatch } from "../src/watch/auto.js";
import { watchRoutes } from "../src/ui/watch-routes.js";

const UI = path.join(import.meta.dirname, "..", "src", "ui");
const read = (f: string) => fs.readFileSync(path.join(UI, f), "utf8");

// ---------- the fixture app ----------

const page = (title: string, body: string) => `<!doctype html><html><head><title>${title}</title><style>
  body { font:15px system-ui; margin:0; display:flex; } nav { width:200px; padding:20px; background:#f3f3f3; min-height:100vh; } nav a { display:block; padding:4px 0; }
  main { padding:24px 32px; flex:1; } table { border-collapse:collapse; margin:8px 0 20px; } td, th { padding:4px 12px; text-align:left; }
  .cards { display:flex; gap:16px; } .card { padding:10px 16px; background:#f6f6f6; } .card b { display:block; font-size:22px; }
  button.main { background:#1a5fd0; color:#fff; border:0; padding:8px 14px; border-radius:6px; } button.quiet { background:none; border:0; padding:8px 4px; }
</style></head><body><nav><a href="/licences">Licences</a><a href="/devices">My devices</a><a href="/request">Request</a></nav><main>${body}</main></body></html>`;

const LICENCES = page("Licences", `
  <h1>Licences</h1>
  <div class="cards"><div class="card">In use<b>1</b><span>on a machine now</span></div><div class="card">Free<b>1</b><span>to assign</span></div><div class="card">Ending soon<b>0</b><span>within 30 days</span></div></div>
  <p><button class="quiet">Refresh</button> <span>Updates every 10 s</span></p>
  <h2>Licences</h2>
  <table><tr><th>Id</th><th>Product</th><th>Term</th><th>Machine</th><th>State</th></tr>
    <tr><td>SUB-2026-0030</td><td>DataSim</td><td>2026-11-25 to 2027-11-25</td><td>RIG-A-01</td><td>in use</td></tr>
    <tr><td>SUB-2026-0031</td><td>Survey Suite</td><td>2026-11-25 to 2027-11-25</td><td>—</td><td>free</td></tr></table>
  <h2>Licence files</h2>
  <table><tr><th>Licence</th><th>Machine</th><th>Products</th><th>Term</th><th>State</th></tr>
    <tr><td>SUB-2026-0030</td><td>RIG-A-01</td><td>DataSim</td><td>2026-11-25 to 2027-11-25</td><td>active</td></tr>
    <tr><td>SUB-2026-0031</td><td>—</td><td>Survey Suite</td><td>2026-11-25 to 2027-11-25</td><td>waiting</td></tr></table>`);

const DEVICES = page("My devices", `<h1>My devices</h1><p>Each licence runs on one computer at a time.</p><ul><li>RIG-A-01</li></ul>`);

const EXPLAINER = [
  "Ask InDepth for more licences here. Each request goes to the licensing office, which reads it within a working day and answers by e-mail to the address on your account.",
  "Say how many seats you need and for how long. A seat is one person working at a time, so a team that works in shifts may need fewer seats than people.",
  "Requests for a trial are free and last thirty days. When a trial ends nothing is charged; the seats simply stop working until a licence is bought.",
];
const REQUEST = (explainer = EXPLAINER) => page("Request", `<h1>Request licences</h1>${explainer.map((p) => `<p>${p}</p>`).join("")}<form><label>Seats <input name="seats"></label> <button class="main">Send request</button></form>`);

// One filled button with a glyph inside it (the landing page's "Connect your agent ↗"), and a page with two filled buttons.
const CTA = (label: string) => `<a href="#" style="display:inline-flex;gap:20px;background:#252720;color:#fff;padding:12px 18px;border-radius:6px;text-decoration:none">${label} <span aria-hidden="true">↗</span></a>`;
const ONE_CTA = `<!doctype html><html><head><meta charset="utf-8"></head><body style="font:15px system-ui;margin:40px"><h1>Record your app</h1>${CTA("Connect your agent")} <a href="#" style="padding:12px 18px;border:1px solid #ccc">Watch the demo</a></body></html>`;
const TWO_CTA = `<!doctype html><html><head><meta charset="utf-8"></head><body style="font:15px system-ui;margin:40px"><h1>Record your app</h1>${CTA("Connect your agent")} ${CTA("Start a trial")}</body></html>`;

const CLEAN = `<!doctype html><html><body style="font:15px system-ui;margin:40px"><h1>Projects</h1><p>Two projects.</p><ul><li>Alpha</li><li>Beta</li></ul><button style="background:#1a5fd0;color:#fff;border:0;padding:8px 14px">New project</button></body></html>`;

function site() {
  const state = { explainer: EXPLAINER };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url ?? "/", "http://x");
    res.writeHead(200, { "content-type": "text/html" });
    if (u.pathname === "/licences") return res.end(LICENCES);
    if (u.pathname === "/devices") return res.end(DEVICES);
    if (u.pathname === "/request") return res.end(REQUEST(state.explainer));
    if (u.pathname === "/clean") return res.end(CLEAN);
    if (u.pathname === "/one-cta") return res.end(ONE_CTA);
    if (u.pathname === "/two-cta") return res.end(TWO_CTA);
    res.end(page("?", "<h1>?</h1>"));
  });
  return new Promise<{ url: string; state: typeof state; close: () => void }>((ok) => server.listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, state, close: () => server.close() })));
}

const PORTAL = (url: string) => `
export const title = "Portal – licences";
export default async function (page, w) {
  for (const [p, name] of [["/licences", "Open Licences"], ["/devices", "Open My devices"], ["/request", "Open Request"]]) {
    await w.step(name, "It opens");
    await page.goto(${JSON.stringify(url)} + p);
    await w.result(await page.isVisible("h1"));
  }
}`;
const PLAIN = (url: string) => `
export const title = "Projects";
export default async function (page, w) {
  await w.step("Open Projects", "They are listed");
  await page.goto(${JSON.stringify(url)} + "/clean");
  await w.result(await page.isVisible("h1"));
}`;

const BUTTONS = (url: string) => `
export const title = "Buttons";
export default async function (page, w) {
  for (const [p, name] of [["/one-cta", "Open one"], ["/two-cta", "Open two"]]) {
    await w.step(name, "It opens");
    await page.goto(${JSON.stringify(url)} + p);
    await w.result(await page.isVisible("h1"));
  }
}`;
const s = await site();
const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-spotted-"));
const out = path.join(root, "outputs");
for (const [folder, name, src] of [["portal", "portal", PORTAL(s.url)], ["clean", "plain", PLAIN(s.url)], ["buttons", "buttons", BUTTONS(s.url)]] as const) {
  fs.mkdirSync(path.join(root, "watch", folder), { recursive: true });
  fs.writeFileSync(path.join(root, "watch", folder, `${name}.mjs`), src);
}
const run = (folder: string, name: string) => runJourney({ root, name, file: path.join(root, "watch", folder, `${name}.mjs`), out, ui: false });
await run("portal", "portal");
await run("clean", "plain");
await run("buttons", "buttons");
const browser = await chromium.launch({ headless: true });
test.after(() => { s.close(); return browser.close(); });

const portal = () => spot(root, ["portal"], { projectFolder: "portal" });
const one = (fs_: Finding[], pred: (f: Finding) => boolean, what: string) => { const f = fs_.find(pred); assert.ok(f, `${what} not spotted; got: ${fs_.map((x) => x.title).join(" | ")}`); return f!; };
const proof = (f: Finding) => {
  assert.ok(f.evidence.length > 0, "a finding carries its counted evidence");
  assert.ok(f.places.length > 0 && f.places.every((p) => p.session && p.shot), "and the run and screenshot it was seen in");
  assert.ok(f.places.some((p) => p.boxes.length > 0), "and the spot boxed on the screenshot");
  assert.equal(f.provenance, "read-from-the-run");
};

// ---------- the capture ----------

test("the capture keeps what each line is and the table it sits in, the heading over each table, and where the first field is", () => {
  const snaps = readSnapshots(readLast(root, "portal")!.dir);
  const lic = snaps[0];
  const at = (t: string, k = 0) => lic.text.map((x, i) => [x, i] as const).filter(([x]) => x === t)[k][1];
  assert.equal(lic.items![at("Licences", 1)].tag, "h1");
  assert.equal(lic.items![at("Machine")].tag, "th");
  assert.equal(lic.items![at("SUB-2026-0030")].tag, "td");
  const g1 = lic.items![at("SUB-2026-0030")].group!, g2 = lic.items![at("SUB-2026-0030", 1)].group!;
  assert.notEqual(g1, g2, "two tables, two groups");
  assert.deepEqual([lic.groups![g1].head, lic.groups![g2].head], ["Licences", "Licence files"]);
  assert.equal(lic.items![at("Refresh Updates every 10 s")].tag, "button", "a line is what its first words are");
  const req = snaps[2];
  assert.equal(typeof req.fieldAt, "number");
  assert.ok(req.text.slice(0, req.fieldAt).some((t) => t.startsWith("Say how many seats")), "the explainer comes before the first field");
  assert.equal(req.items![req.text.findIndex((t) => t.endsWith("Send request"))].filled, true, "a filled button is a main action");
});

// ---------- the checks ----------

test("two tables with the same licence ids on one page: high, with both tables named and the ids as evidence", () => {
  const f = one(portal().findings, (x) => x.kind === "shown-twice" && /Licence files/.test(x.title), "the duplicate tables");
  assert.equal(f.severity, "high");
  assert.match(f.title, /“Licences” and “Licence files” show the same items on one page/);
  assert.match(f.evidence[0], /SUB-2026-0030/);
  assert.match(f.evidence[0], /SUB-2026-0031/);
  assert.match(f.suggestion, /Keep one of “Licences” and “Licence files”/);
  proof(f);
});

test("count cards that only restate the table below them", () => {
  const f = one(portal().findings, (x) => x.kind === "shown-twice" && /count card/.test(x.title), "the count cards");
  assert.match(f.title, /3 count cards \(In use 1, Free 1, Ending soon 0\) only restate the list below/);
  assert.ok(f.evidence.some((e) => /“Free 1”, and the list below has 1 row that says “free”/.test(e)));
  proof(f);
});

test("computer, machine and device across pages: one thing, several names", () => {
  const f = one(portal().findings, (x) => x.kind === "names" && /computer/.test(x.title), "computer / machine / device");
  assert.equal(f.title, "“computer”, “machine” and “device” name the same thing");
  assert.equal(f.evidence.length, 3);
  assert.equal(f.rule, "One thing, one name.");
  proof(f);
  // Everyday forms count; a word inside an address does not.
  assert.ok(termPattern("device").test("My devices"));
  assert.ok(termPattern("deactivate").test("deactivated; by the company's admin"));
  assert.ok(termPattern("log in").test("it is not a login"));
  assert.ok(!termPattern("remove").test("removal"));
});

test("three paragraphs before a form: counted, with the words before the first field", () => {
  const f = one(portal().findings, (x) => x.kind === "words", "the explainer");
  assert.match(f.places[0].note!, /^3 paragraphs, \d+ words before the first field$/);
  assert.equal(f.rule, "Explain by design, not by paragraphs: at most 40 words of explanation on a page.");
  assert.equal(f.ruleFrom, "built in");
  proof(f);
});

test("“Updates every 10 s” and a Refresh button on a live page", () => {
  const f = one(portal().findings, (x) => x.kind === "live", "the refresh controls");
  assert.match(f.title, /A Refresh button and “Updates every 10 s”/);
  assert.equal(f.severity, "medium");
  assert.ok(f.evidence.includes("“Refresh” (a button)"));
  assert.ok(f.places[0].boxes.length >= 1, "boxed");
  proof(f);
});

test("more than one main action counts buttons, never a glyph inside one: the ↗ in “Connect your agent ↗” is that button", () => {
  const found = spot(root, ["buttons"], { projectFolder: "buttons" }).findings.filter((f) => f.kind === "actions");
  assert.equal(found.length, 1, `only the page with two filled buttons; got: ${found.map((f) => f.title).join(" | ")}`);
  const f = found[0];
  assert.equal(f.title, "2 main-looking actions on one screen: “Connect your agent” and “Start a trial”");
  assert.ok(!f.title.includes("↗") && !f.evidence.join(" ").includes("↗"), "the glyph is never an action of its own");
  assert.equal(f.places.length, 1);
  assert.equal(f.places[0].intent, "Open two");
  assert.equal(f.places[0].boxes.length, 2, "one box per lit button, as many as the title counts");
});

test("a quote in a finding is cut at a word, never mid-word", () => {
  const long = "Every licence renews on a 65-item schedule that the office keeps in the shared calendar";
  const cut = quote(long, 30);
  assert.equal(cut, "“Every licence renews on a…”");
  const words = new Set(long.split(" "));
  assert.ok(cut.slice(1, -2).split(" ").every((w) => words.has(w)), `only whole words: ${cut}`);
  assert.equal(quote("Short enough", 30), "“Short enough”", "a short one is kept whole, no ellipsis");
  assert.equal(quote("Ends on a comma, then more words that run on and on", 18), "“Ends on a comma…”", "no comma left hanging before the ellipsis");
});

test("a run with nothing to find says exactly “Nothing spotted by these checks”", () => {
  const sp = spot(root, ["plain"], { projectFolder: "clean" });
  assert.deepEqual(sp.findings.map((f) => f.title), []);
  const report = spotReport(sp, { name: "Clean" });
  assert.equal(NOTHING, "Nothing spotted by these checks");
  assert.ok(report[0].startsWith("Nothing spotted by these checks. "), report[0]);
  assert.ok(!/all good|passed|no issues/i.test(report.join("\n")), "never a pass");
});

test("the team's rules: their words are cited, their synonyms checked, what is not yet decided is never judged", () => {
  const r = parseRules(`# Our rules
- Same thing, one name: seat, licence
- Explanations stay under 20 words on a page.
- Live pages update themselves.
- Pages feel calm.

## Not yet decided
- No theme picker?
- One main action per screen
`);
  assert.deepEqual(r.rules.map((x) => x.check), ["names", "words", "live"]);
  assert.deepEqual(r.rules[0].terms, ["seat", "licence"]);
  assert.equal(r.rules[1].limit, 20);
  assert.deepEqual(r.unchecked, ["Pages feel calm."]);
  assert.deepEqual(r.undecided, ["No theme picker?", "One main action per screen"]);
  fs.writeFileSync(path.join(root, "watch", "portal", "design.md"), "- Live pages update themselves.\n\n## Not yet decided\n- Explain by design, not paragraphs\n");
  try {
    const sp = portal();
    assert.equal(sp.rules.from, "your rules");
    assert.equal(sp.findings.find((f) => f.kind === "live")!.rule, "Live pages update themselves.");
    assert.ok(!sp.findings.some((f) => f.kind === "words"), "an undecided rule is not judged");
  } finally { fs.rmSync(path.join(root, "watch", "portal", "design.md")); }
});

test("Not an issue stays dismissed; only a change to what it is about brings it back", () => {
  const f = portal().findings.find((x) => x.kind === "words")!;
  dismiss(root, f);
  assert.ok(readSpotState(root).dismissed[f.sig]);
  const again = portal();
  assert.ok(!again.findings.some((x) => x.sig === f.sig), "not shown again");
  assert.equal(again.dismissed, 1);
  assert.ok(!again.findings.some((x) => x.kind === "words"));
  // The screen changes: the explanation is rewritten. It is a different finding now, so it is shown.
  const dir = readLast(root, "portal")!.dir;
  const file = path.join(dir, "snapshots.json");
  const was = fs.readFileSync(file, "utf8");
  try {
    fs.writeFileSync(file, was.replace("Requests for a trial are free", "Trials are free"));
    const changed = portal().findings.find((x) => x.kind === "words");
    assert.ok(changed && changed.sig !== f.sig, "a changed screen is a new finding");
  } finally {
    fs.writeFileSync(file, was);
    const st = readSpotState(root); delete st.dismissed[f.sig]; fs.writeFileSync(path.join(root, "watch", ".spotted.json"), JSON.stringify(st));
  }
});

test("what a model saw counts only with proof: words it quotes found on that screen (then boxed), or a box; otherwise it is dropped", async () => {
  const looker: Looker = { name: "a test judge", look: async (_shot, ctx) => ctx.intent === "Open Licences" ? [
    { kind: "CLIPPED", what: "The Machine column header is cut off", quote: "Machine", rule: "CLIPPED — text cut off." },
    { kind: "OVERLAP", what: "Something that is not on this screen", quote: "Nowhere to be seen", rule: "OVERLAP — …" },
    { kind: "BROKEN MEDIA", what: "A broken icon", box: { x: 0.5, y: 0.1, width: 0.05, height: 0.05 }, rule: "BROKEN MEDIA — …" },
  ] : [] };
  const steps = latestSteps(root, ["portal"]);
  const r = await lookAt(steps, looker, {});
  assert.deepEqual(r, { looked: 3, failed: 0 });
  const dir = readLast(root, "portal")!.dir;
  try {
    const sp = portal();
    const seen = sp.findings.filter((f) => f.kind === "visual");
    assert.deepEqual(seen.map((f) => f.title).sort(), ["Broken media: A broken icon", "Clipped: The Machine column header is cut off"]);
    const clipped = seen.find((f) => /Clipped/.test(f.title))!;
    assert.equal(clipped.provenance, "seen-in-a-frame");
    assert.equal(clipped.ruleFrom, "the picture checklist");
    assert.ok(clipped.places[0].boxes.length === 1, "boxed where its quoted words are");
    assert.equal(sp.looked.judge, "a test judge");
  } finally { fs.rmSync(path.join(dir, LOOK_FILE)); }
});

test("after a batch of runs, what was spotted is one line per project; it never fails the run", async () => {
  const lines: string[] = [];
  const rec = readLast(root, "portal")!;
  const { runs } = await runBatch({ root, out, journeys: [{ name: "portal", file: path.join(root, "watch", "portal", "portal.mjs") }], trigger: "hand", log: (l) => lines.push(l), runner: async () => rec,
    look: { name: "a broken judge", look: async () => { throw new Error("judge is down"); } } });
  assert.equal(runs[0].status, rec.status, "the run is as it was");
  assert.ok(lines.some((l) => /^◇ Portal: \d+ things spotted in the interface — `retake watch spot portal` lists them$/.test(l)), lines.join("\n"));
});

// ---------- the window ----------

const ask = (routes: ReturnType<typeof watchRoutes>) => async (p: string, method = "GET", body?: unknown) => {
  let code = 0, text = "";
  const res = { headersSent: false, writeHead: (c: number) => { code = c; }, end: (t?: string) => { text = t ?? ""; } } as unknown as http.ServerResponse;
  const url = new URL(p, "http://x");
  await routes.handleApi({ method, headers: {}, on() {} } as unknown as http.IncomingMessage, res, url, url.pathname, async () => (body ? JSON.stringify(body) : ""));
  return { code, json: text ? JSON.parse(text) : null };
};

test("the project screen says how many were spotted; Send to agent writes the person's request with the evidence and a picture; Not an issue removes it", async () => {
  const routes = watchRoutes({ root, outRoot: () => out, token: "t", activity: () => {} });
  const J = (await ask(routes)("/api/watch/journeys?project=portal")).json;
  const n = portal().findings.length;
  assert.deepEqual({ count: J.spotted.count, line: J.spotted.line }, { count: n, line: `${n} things spotted` });
  assert.equal(typeof J.spotted.first, "string", "and the first finding by its own title, for the row to say it in words");
  const clean = (await ask(routes)("/api/watch/journeys?project=clean")).json;
  assert.deepEqual(clean.spotted, { count: 0, line: null, first: null }, "nothing spotted: no line at all");
  const L = (await ask(routes)("/api/watch/spotted?project=portal")).json;
  assert.equal(L.groups[0].words, "Shown twice");
  const dup = L.groups[0].items.find((x: { title: string }) => /Licence files/.test(x.title));
  assert.ok(dup.places[0].src.startsWith("/watch-files/"), "the screenshot");
  assert.ok(dup.places[0].crop && dup.places[0].boxes.length, "cropped around the spot, boxed");
  assert.match(dup.places[0].href, /^\/watch\/[a-z0-9-]+\?t=\d+(\.\d)?$/, "the moment in the run");
  const sent = await ask(routes)("/api/watch/spotted/send", "POST", { project: "portal", sig: dup.sig });
  assert.equal(sent.code, 200, JSON.stringify(sent.json));
  const dir = readLast(root, "portal")!.dir;
  const flag = readFlagsIn(dir).at(-1)!;
  assert.equal(flag.source, "spotted");
  assert.equal(flag.fix, sent.json.request);
  assert.match(flag.note, /^Watch spotted this in the app's interface, and I'd like you to look at it: “Licences” and “Licence files”/);
  assert.match(flag.note, /Seen: .*SUB-2026-0030/);
  assert.match(flag.note, /\[read-from-the-run\]/);
  assert.match(flag.screenshot!, /^shots\/spotted-\d\d\.png$/);
  assert.ok(fs.existsSync(path.join(dir, flag.screenshot!)));
  const brief = fs.readFileSync(path.join(dir, `${sent.json.request}.md`), "utf8");
  assert.match(brief, /The person read it and chose to send it to you/);
  assert.match(brief, /The suggestion is a starting point, not an order/);
  assert.ok(fs.readFileSync(path.join(out, "watch", "fix-queue.jsonl"), "utf8").includes(sent.json.request));
  const after = (await ask(routes)("/api/watch/spotted?project=portal")).json;
  assert.equal(after.groups[0].items.find((x: { sig: string }) => x.sig === dup.sig).sent, true, "it says it was sent");
  const gone = await ask(routes)("/api/watch/spotted/dismiss", "POST", { project: "portal", sig: dup.sig });
  assert.equal(gone.code, 200);
  assert.equal((await ask(routes)("/api/watch/journeys?project=portal")).json.spotted.count, n - 1);
  const st = readSpotState(root); delete st.dismissed[dup.sig]; fs.writeFileSync(path.join(root, "watch", ".spotted.json"), JSON.stringify(st));
});

// ---------- Fix all ----------

const stateFile = path.join(root, "watch", ".spotted.json");
const keepState = () => { const was = fs.existsSync(stateFile) ? fs.readFileSync(stateFile, "utf8") : null; return () => { if (was === null) fs.rmSync(stateFile, { force: true }); else fs.writeFileSync(stateFile, was); }; };
const queueLines = () => fs.readFileSync(path.join(out, "watch", "fix-queue.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { dir: string; request: string; notes: number });

test("the order Fix all sends them in: by kind, the kind with the most serious first, high first within each", () => {
  const f = (sig: string, kind: Finding["kind"], severity: Finding["severity"]) => ({ sig, kind, severity }) as Finding;
  const groups = groupForAll([f("a", "names", "medium"), f("b", "words", "low"), f("c", "live", "high"), f("d", "names", "high"), f("e", "shown-twice", "medium")]);
  assert.deepEqual(groups.map((g) => [g.kind, g.items.map((x) => x.sig)]), [["names", ["d", "a"]], ["live", ["c"]], ["shown-twice", ["e"]], ["words", ["b"]]], "two kinds with a high: the window's order between them");
});

test("Fix all: one request with every finding not dismissed, grouped by kind, most serious first; one sent on its own is in it once; then each says it was sent", async () => {
  const restore = keepState();
  try {
    fs.writeFileSync(stateFile, JSON.stringify({ dismissed: {}, sent: {} }));
    const routes = watchRoutes({ root, outRoot: () => out, token: "t", activity: () => {} });
    const all = portal().findings;
    assert.ok(all.length >= 4, `enough to send: ${all.map((x) => x.title).join(" | ")}`);
    const gone = all.find((x) => x.kind === "words")!;
    const alone = all.find((x) => x.kind === "live")!;
    assert.equal((await ask(routes)("/api/watch/spotted/dismiss", "POST", { project: "portal", sig: gone.sig })).code, 200);
    const one = await ask(routes)("/api/watch/spotted/send", "POST", { project: "portal", sig: alone.sig });
    assert.equal(one.code, 200);
    const left = all.filter((x) => x.sig !== gone.sig);
    const before = (await ask(routes)("/api/watch/spotted?project=portal")).json;
    assert.deepEqual(before.all, { count: left.length, unsent: left.length - 1, line: null }, "Fix all is there: something has not gone yet");
    const queued = queueLines().length;
    const r = await ask(routes)("/api/watch/spotted/all", "POST", { project: "portal" });
    assert.equal(r.code, 200, JSON.stringify(r.json));
    assert.equal(r.json.sent, left.length);
    assert.equal(r.json.line, `Saved ${left.length} for your agent`);
    // One request: one line on the queue, one brief, a note per finding.
    const q = queueLines();
    assert.equal(q.length, queued + 1, "exactly one request");
    assert.equal(q.at(-1)!.request, r.json.request);
    assert.equal(q.at(-1)!.notes, left.length);
    const dir = q.at(-1)!.dir;
    const md = fs.readFileSync(path.join(dir, `${r.json.request}.md`), "utf8");
    assert.match(md, /^# Fix request: what Watch spotted in /);
    assert.match(md, new RegExp(`I'd like you to fix these ${left.length} things Watch spotted in the app's interface\\.`));
    assert.match(md, /The suggestion is a starting point, not an order/);
    // Grouped by kind, in the order the most serious come first; numbered straight through.
    const groups = groupForAll(left);
    const heads = [...md.matchAll(/^## (.+) \((\d+)\)$/gm)].map((m) => [m[1], Number(m[2])]);
    assert.deepEqual(heads, groups.map((g) => [KIND_WORDS[g.kind], g.items.length]));
    const items = [...md.matchAll(/^### (\d+)\. (High|Medium|Low): (.+)$/gm)];
    assert.deepEqual(items.map((m) => m[3]), groups.flatMap((g) => g.items.map((x) => x.title)), "every finding once, in that order");
    assert.deepEqual(items.map((m) => Number(m[1])), left.map((_x, i) => i + 1));
    const sev = ["High", "Medium", "Low"];
    for (const g of groups) { const s = g.items.map((x) => sev.indexOf(x.severity[0].toUpperCase() + x.severity.slice(1))); assert.deepEqual(s, [...s].sort()); }
    assert.ok(!md.includes(gone.title), "what was called not an issue is left out");
    assert.equal(md.split(alone.title).length - 1, 1, "the one sent on its own is in it once");
    assert.equal((md.match(/Sent before, on its own: fix-request/g) ?? []).length, 1, "and says it went before");
    // Each with its rule, evidence, every place and its outlined picture, and the suggestion.
    for (const f of left) {
      const block = md.slice(md.indexOf(f.title), md.indexOf("How it was found", md.indexOf(f.title)));
      assert.ok(block.includes(`Rule: “${f.rule}”`), f.title);
      for (const e of f.evidence) assert.ok(block.includes(`Seen: ${e}`), e);
      assert.equal((block.match(/^- Where: /gm) ?? []).length, f.places.length, "every place");
      assert.ok(block.includes(`Suggestion: ${f.suggestion}`));
    }
    const pics = [...md.matchAll(/Picture, the spot outlined: (\S+\.png)/g)].map((m) => m[1]);
    assert.ok(pics.length >= left.filter((f) => f.places.some((x) => x.boxes.length)).length, "a picture for every boxed place");
    for (const pic of pics) assert.ok(fs.readFileSync(pic).subarray(1, 4).toString() === "PNG", pic);
    const flags = readFlagsIn(dir).filter((x) => x.fix === r.json.request);
    assert.equal(flags.length, left.length);
    assert.ok(flags.every((x) => x.source === "spotted"));
    const brief = JSON.parse(fs.readFileSync(path.join(dir, `${r.json.request}.json`), "utf8"));
    assert.deepEqual(brief.spotted, { project: "portal", all: true });
    assert.equal(brief.notes.length, left.length);
    // After: every finding says it was sent, still dismissible; Fix all gives way to what happened.
    const after = (await ask(routes)("/api/watch/spotted?project=portal")).json;
    assert.ok(after.groups.flatMap((g: { items: { sent: boolean }[] }) => g.items).every((x: { sent: boolean }) => x.sent));
    assert.deepEqual(after.all, { count: left.length, unsent: 0, line: `Saved ${left.length} for your agent` });
    assert.equal((await ask(routes)("/api/watch/spotted/dismiss", "POST", { project: "portal", sig: left[0].sig })).code, 200, "still dismissible");
    // Nothing left (all called not an issue): nothing to send, and the list has no Fix all.
    for (const f of left.slice(1)) dismiss(root, f);
    const empty = (await ask(routes)("/api/watch/spotted?project=portal")).json;
    assert.deepEqual(empty.groups, []);
    assert.equal(empty.all.count, 0);
    const none = await ask(routes)("/api/watch/spotted/all", "POST", { project: "portal" });
    assert.equal(none.code, 404);
    assert.equal(queueLines().length, queued + 1, "nothing sent");
  } finally { restore(); }
});

test("retake watch spot <project> --send-all: the list, then the same one request; without the flag nothing is sent", { timeout: 60_000 }, () => {
  const restore = keepState();
  try {
    fs.writeFileSync(stateFile, JSON.stringify({ dismissed: {}, sent: {} }));
    const n = portal().findings.length;
    const tsx = createRequire(import.meta.url).resolve("tsx/cli");
    const cli = (...a: string[]) => spawnSync(process.execPath, [tsx, path.resolve("src/cli.ts"), ...a], { cwd: root, encoding: "utf8", env: { ...process.env, RETAKE_ROOT: root, RETAKE_OUT: "" } });
    const queued = queueLines().length;
    const look = cli("watch", "spot", "portal");
    assert.equal(look.status, 0, look.stderr);
    assert.match(look.stdout, new RegExp(`${n} things spotted`));
    assert.equal(queueLines().length, queued, "listing sends nothing");
    const sent = cli("watch", "spot", "portal", "--send-all");
    assert.equal(sent.status, 0, sent.stderr);
    assert.match(sent.stdout, new RegExp(`Saved ${n} for your agent in one request: outputs/watch/[^\\s]+/fix-request[-\\d]*\\.md`));
    const q = queueLines();
    assert.equal(q.length, queued + 1, "one request");
    assert.equal(q.at(-1)!.notes, n);
    assert.ok(Object.keys(readSpotState(root).sent).length >= n, "each marked as sent");
    const clean = cli("watch", "spot", "clean", "--send-all");
    assert.equal(clean.status, 0, clean.stderr);
    assert.match(clean.stdout, /nothing left to send/);
    assert.equal(queueLines().length, queued + 1);
  } finally { restore(); }
});

async function windowWith(J: unknown, L: unknown | (() => unknown)) {
  const files: Record<string, [string, string]> = { "/brand.css": ["text/css", read("brand.css")], "/brand.js": ["text/javascript", read("brand.js")], "/motion.js": ["text/javascript", read("motion.js")] };
  const posts: { path: string; body: unknown }[] = [];
  const pg = await browser.newPage();
  await pg.route("http://h.test/**", (route: Route) => {
    const u = new URL(route.request().url());
    if (files[u.pathname]) return route.fulfill({ contentType: files[u.pathname][0], body: files[u.pathname][1] });
    if (u.pathname.startsWith("/watch-files/")) return route.fulfill({ contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64") });
    if (u.pathname.startsWith("/watch")) return route.fulfill({ contentType: "text/html", body: read("watch.html").replace("</head>", `<script>window.__retakeToken="t"</script></head>`) });
    if (route.request().method() === "POST") { posts.push({ path: u.pathname, body: route.request().postDataJSON() }); return route.fulfill({ contentType: "application/json", body: JSON.stringify(u.pathname.endsWith("/send") ? { sent: "x", request: "fix-request" } : u.pathname.endsWith("/all") ? { sent: 2, request: "fix-request-2", line: "Saved 2 for your agent" } : { dismissed: "x" }) }); }
    if (u.pathname === "/api/watch/journeys") return route.fulfill({ contentType: "application/json", body: JSON.stringify(J) });
    if (u.pathname === "/api/watch/spotted") return route.fulfill({ contentType: "application/json", body: JSON.stringify(typeof L === "function" ? (L as () => unknown)() : L) });
    if (u.pathname === "/api/logins/pending") return route.fulfill({ contentType: "application/json", body: "[]" });
    return route.fulfill({ contentType: "application/json", body: "{}" });
  });
  return { pg, posts };
}

test("the window: one line until opened, then one row per finding with its real picture; each opens on its own page with What, Why it matters, Fix and Proof, the places, and the two choices", { timeout: 60_000 }, async () => {
  const run = [{ name: "portal", title: "Portal", short: "Portal", status: "unchanged", session: "s0", seconds: 20, chapter: null, reason: null }];
  const base = { project: "portal", projects: [], journeys: [{ name: "portal" }], run, status: "Checked today at 03:00 · no regular check set up", checking: null,
    story: { sentence: "All 1 passed. Nothing changed.", what: "", broke: [], different: [], closeup: null, each: {} } };
  // A session from 03:00 today: the proof says it was read "last night".
  const d = new Date(), sid = `portal-licences-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-0300`;
  const place = { journey: "portal", title: "Portal – licences", n: 1, intent: "Open Licences", page: "x/licences", note: null, t: 12.3, href: `/watch/${sid}?t=12.3`, src: `/watch-files/${sid}/snapshots/step-01.png`, width: 1280, height: 800, boxes: [{ x: 0.2, y: 0.5, width: 0.1, height: 0.03 }], crop: { x: 0.1, y: 0.4, width: 0.4, height: 0.25 } };
  const item = (sig: string, title: string, kind: string, provenance = "read-from-the-run") => ({ sig, kind, title, rule: "Show each piece of information once.", ruleFrom: "built in", severity: "high", suggestion: "Keep one of the two tables.", evidence: ["SUB-2026-0030 is in “Licences” and in “Licence files”"], provenance, sent: false, more: 0, places: [place] });
  const L = { project: "portal", line: "2 things spotted", empty: "Nothing spotted by these checks", all: { count: 2, unsent: 2, line: null }, groups: [
    { kind: "shown-twice", words: "Shown twice", items: [item("a1", "“Licences” and “Licence files” show the same items on one page", "shown-twice")] },
    { kind: "live", words: "Refresh controls on a live page", items: [item("b2", "A Refresh button and “Updates every 10 s” on a page that could update itself", "live", "seen-in-a-frame")] },
  ] };
  const { pg, posts } = await windowWith({ ...base, spotted: { count: 2, line: "2 things spotted" } }, L);
  await pg.goto("http://h.test/watch");
  await pg.waitForSelector("#spotline");
  assert.equal((await pg.textContent("#spotline"))!.trim(), "2 things spotted");
  assert.equal(await pg.locator("a.spot").count(), 0, "closed: one line, nothing else");
  assert.deepEqual(await pg.$$eval(".go", (els) => els.map((e) => (e.textContent ?? "").trim())), ["Watch the run"], "the next move is the only accent");
  await pg.click("#spotline");
  await pg.waitForSelector("a.spot");
  const text = (sel: string) => pg.$$eval(sel, (els) => els.map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim()));
  assert.deepEqual(await text("a.spot"), ["“Licences” and “Licence files” show the same items on one page›", "A Refresh button and “Updates every 10 s” on a page that could update itself›"]);
  assert.equal(await pg.locator("a.spot .pv img").count(), 2, "a real frame each");
  assert.equal(await pg.locator("a.spot .pv .bx").count(), 2, "with Retake's box over the spot");
  assert.equal(await pg.getAttribute("a.spot >> nth=0", "href"), "/watch/finding?sig=a1&project=portal");
  assert.ok(!(await pg.textContent("main"))!.includes("[read-from-the-run]"), "no bracket tags in the window");
  await pg.close();
  // The finding's own page.
  const f = await windowWith({ ...base, spotted: { count: 2, line: "2 things spotted" } }, L);
  await f.pg.goto("http://h.test/watch/finding?sig=a1&project=portal");
  await f.pg.waitForSelector(".parts");
  const ftext = (sel: string) => f.pg.$$eval(sel, (els) => els.map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim()));
  assert.deepEqual(await ftext(".fhead .kind"), ["High · Shown twice"]);
  assert.equal(await f.pg.textContent("h1"), "“Licences” and “Licence files” show the same items on one page");
  assert.deepEqual(await ftext(".part dt"), ["What", "Why it matters", "Fix", "Proof · from the words on the page last night"], "one card, each label above its text");
  assert.deepEqual(await ftext(".part dd"), ["SUB-2026-0030 is in “Licences” and in “Licence files”", "“Show each piece of information once”", "Keep one of the two tables.", "Step 1, “Open Licences”, in “Portal – licences”, boxed in the picture."]);
  assert.equal(await f.pg.locator(".shot img").count(), 1, "the screen it was seen on");
  assert.equal(await f.pg.locator(".shot .bx").count(), 1, "the spot marked");
  assert.deepEqual(await ftext(".grp .gh"), ["Where it happensplay the moment"]);
  assert.equal(await f.pg.getAttribute(".grp a.row", "href"), `/watch/${sid}?t=12.3`, "a place plays its moment");
  assert.ok(!(await f.pg.textContent("main"))!.includes("[read-from-the-run]"));
  assert.deepEqual(await f.pg.$$eval(".actions button", (els) => els.map((e) => [e.id, (e.textContent ?? "").trim(), e.className])), [["send", "Send to agent", "rt-btn go"], ["dismiss", "Not an issue", "rt-quiet"]]);
  await f.pg.click("#send");
  await f.pg.waitForFunction(() => document.querySelector(".parts") !== null);
  await Promise.all([f.pg.waitForURL("**/watch?spotted=1"), f.pg.click("#dismiss")]);
  assert.deepEqual(f.posts.map((p) => [p.path, p.body]), [["/api/watch/spotted/send", { project: "portal", sig: "a1" }], ["/api/watch/spotted/dismiss", { project: "portal", sig: "a1" }]]);
  await f.pg.close();
  // Seen in a picture: the proof says so in plain words.
  const g = await windowWith({ ...base, spotted: { count: 2, line: "2 things spotted" } }, L);
  await g.pg.goto("http://h.test/watch/finding?sig=b2&project=portal");
  await g.pg.waitForSelector(".parts");
  assert.equal((await g.pg.textContent(".part:last-child dt"))!.trim(), "Proof · from a look at last night’s pictures");
  await g.pg.close();
  // Nothing spotted: no line at all.
  const none = await windowWith({ ...base, spotted: { count: 0, line: null } }, L);
  await none.pg.goto("http://h.test/watch");
  await none.pg.waitForSelector(".tcard");
  assert.equal(await none.pg.locator("#spotline").count(), 0);
  await none.pg.close();
});

test("the window: Fix all beside the count once the list is open, the one accent; it asks first, in the page, and sends only on Send all; then it says what happened", { timeout: 60_000 }, async () => {
  const run = [{ name: "portal", title: "Portal", short: "Portal", status: "unchanged", session: "s0", seconds: 20, chapter: null, reason: null }];
  const J = { project: "portal", projects: [], journeys: [{ name: "portal" }], run, status: "Checked today at 03:00", checking: null,
    story: { sentence: "All 1 passed. Nothing changed.", what: "", broke: [], different: [], closeup: null, each: {} }, spotted: { count: 2, line: "2 things spotted" } };
  const place = { journey: "portal", title: "Portal", n: 1, intent: "Open Licences", page: "x/licences", note: null, t: 4, href: "/watch/s0?t=4", src: "/watch-files/s0/snapshots/step-01.png", width: 1280, height: 800, boxes: [{ x: 0.2, y: 0.5, width: 0.1, height: 0.03 }], crop: { x: 0.1, y: 0.4, width: 0.4, height: 0.25 } };
  const item = (sig: string, kind: string, sent = false) => ({ sig, kind, title: `Finding ${sig}`, rule: "A rule.", ruleFrom: "built in", severity: "high", suggestion: "Do less.", evidence: ["counted"], provenance: "read-from-the-run", sent, more: 0, places: [place] });
  const L = (sent = false, line: string | null = null) => ({ project: "portal", line: "2 things spotted", empty: "Nothing spotted by these checks", all: { count: 2, unsent: sent ? 0 : 2, line },
    groups: [{ kind: "shown-twice", words: "Shown twice", items: [item("a1", "shown-twice", sent)] }, { kind: "live", words: "Refresh controls on a live page", items: [item("b2", "live", sent)] }] });
  let sentAll = false;
  const { pg, posts } = await windowWith(J, () => { if (posts.some((p) => p.path === "/api/watch/spotted/all")) sentAll = true; return sentAll ? L(true) : L(); });
  await pg.goto("http://h.test/watch");
  await pg.waitForSelector("#spotline");
  assert.equal(await pg.locator("#fixall").count(), 0, "closed: no Fix all");
  await pg.click("#spotline");
  await pg.waitForSelector("#fixall");
  assert.equal((await pg.textContent("#fixall"))!.trim(), "Fix all 2");
  assert.deepEqual(await pg.$$eval(".go", (els) => els.map((e) => e.textContent)), ["Fix all 2"], "the list open: Fix all is the one accent, saying how many");
  assert.ok(await pg.$eval(".spothead", (h) => !!h.querySelector("#spotline") && !!h.querySelector("#fixall")), "beside the count");
  const focused = () => pg.evaluate(() => document.activeElement && document.activeElement.id);
  // Pressing Fix all alone sends nothing: it asks.
  await pg.click("#fixall");
  await pg.waitForSelector("#allconfirm");
  assert.equal((await pg.textContent("#allq"))!.trim(), "Send all 2 to your agent?");
  assert.equal((await pg.textContent("#allwhat"))!.trim(), "They go in one request, saved in this folder. Your agent picks it up the next time it works here and decides how to fix each.");
  assert.equal(await focused(), "allyes", "focus on Send all");
  assert.deepEqual(await pg.$$eval(".go", (els) => els.map((e) => (e.textContent ?? "").trim())), ["Send all 2"], "the accent moves to Send all");
  assert.equal(await pg.getAttribute("#allno", "class"), "rt-quiet");
  assert.ok(await pg.$eval("#allconfirm", (c) => { const r = c.getBoundingClientRect(); return [...c.querySelectorAll("p")].every((p) => p.getBoundingClientRect().right <= r.right + 1); }), "its words stay inside it");
  assert.equal(posts.length, 0, "nothing sent until confirmed");
  await pg.keyboard.press("Escape");
  await pg.waitForSelector("#allconfirm", { state: "detached" });
  assert.equal(await focused(), "fixall", "Escape: back to Fix all");
  await pg.click("#fixall");
  await pg.waitForSelector("#allconfirm");
  await pg.mouse.click(5, 300);
  await pg.waitForSelector("#allconfirm", { state: "detached" });
  await pg.click("#fixall");
  await pg.click("#allno");
  await pg.waitForSelector("#allconfirm", { state: "detached" });
  assert.equal(await focused(), "fixall", "Cancel: back to Fix all");
  assert.equal(posts.length, 0, "Escape, a click outside and Cancel send nothing");
  await pg.click("#fixall");
  await pg.click("#allyes");
  await pg.waitForSelector("#spotall .done");
  assert.equal((await pg.textContent("#spotall .done"))!.trim(), "Saved 2 for your agent", "what happened, in the server's words: saved, never \"sent\" to an agent nobody knows is there");
  assert.equal(await pg.locator("#fixall").count(), 0);
  assert.equal(await pg.locator("#allconfirm").count(), 0);
  assert.deepEqual(await pg.$$eval("a.spot .s", (els) => els.map((e) => (e.textContent ?? "").trim())), ["Saved for your agent", "Saved for your agent"], "each finding says it was saved for the agent");
  assert.deepEqual(posts.map((x) => x.path), ["/api/watch/spotted/all"]);
  assert.deepEqual(posts[0].body, { project: "portal" });
  await pg.close();
  // Everything already sent: no button, what happened instead.
  const sent = await windowWith(J, L(true, "Saved 2 for your agent"));
  await sent.pg.goto("http://h.test/watch");
  await sent.pg.click("#spotline");
  await sent.pg.waitForSelector("a.spot");
  assert.equal(await sent.pg.locator("#fixall").count(), 0);
  assert.equal((await sent.pg.textContent("#spotall"))!.trim(), "Saved 2 for your agent");
  await sent.pg.close();
  // Nothing left: no button.
  const none = await windowWith(J, { project: "portal", line: null, empty: "Nothing spotted by these checks", all: { count: 0, unsent: 0, line: null }, groups: [] });
  await none.pg.goto("http://h.test/watch");
  await none.pg.click("#spotline");
  await none.pg.waitForSelector(".spotted .none");
  assert.equal(await none.pg.locator("#fixall").count(), 0);
  assert.equal((await none.pg.textContent("#spotall"))!.trim(), "");
  await none.pg.close();
});

