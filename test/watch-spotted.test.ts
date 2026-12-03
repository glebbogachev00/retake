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
import { runJourney } from "../src/watch/journeys.js";
import { readLast, readSnapshots } from "../src/watch/journey-store.js";
import { readFlagsIn } from "../src/watch/session.js";
import { LOOK_FILE, NOTHING, dismiss, latestSteps, lookAt, parseRules, readSpotState, spot, spotReport, termPattern, type Finding, type Looker } from "../src/watch/spotted.js";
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

const s = await site();
const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-spotted-"));
const out = path.join(root, "outputs");
for (const [folder, name, src] of [["portal", "portal", PORTAL(s.url)], ["clean", "plain", PLAIN(s.url)]] as const) {
  fs.mkdirSync(path.join(root, "watch", folder), { recursive: true });
  fs.writeFileSync(path.join(root, "watch", folder, `${name}.mjs`), src);
}
const run = (folder: string, name: string) => runJourney({ root, name, file: path.join(root, "watch", folder, `${name}.mjs`), out, ui: false });
await run("portal", "portal");
await run("clean", "plain");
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
  assert.deepEqual(J.spotted, { count: n, line: `${n} things spotted` });
  const clean = (await ask(routes)("/api/watch/journeys?project=clean")).json;
  assert.deepEqual(clean.spotted, { count: 0, line: null }, "nothing spotted: no line at all");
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

async function windowWith(J: unknown, L: unknown) {
  const files: Record<string, [string, string]> = { "/brand.css": ["text/css", read("brand.css")], "/brand.js": ["text/javascript", read("brand.js")] };
  const posts: { path: string; body: unknown }[] = [];
  const pg = await browser.newPage();
  await pg.route("http://h.test/**", (route: Route) => {
    const u = new URL(route.request().url());
    if (files[u.pathname]) return route.fulfill({ contentType: files[u.pathname][0], body: files[u.pathname][1] });
    if (u.pathname.startsWith("/watch-files/")) return route.fulfill({ contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64") });
    if (u.pathname.startsWith("/watch")) return route.fulfill({ contentType: "text/html", body: read("watch.html").replace("</head>", `<script>window.__retakeToken="t"</script></head>`) });
    if (route.request().method() === "POST") { posts.push({ path: u.pathname, body: route.request().postDataJSON() }); return route.fulfill({ contentType: "application/json", body: JSON.stringify(u.pathname.endsWith("/send") ? { sent: "x", request: "fix-request" } : { dismissed: "x" }) }); }
    if (u.pathname === "/api/watch/journeys") return route.fulfill({ contentType: "application/json", body: JSON.stringify(J) });
    if (u.pathname === "/api/watch/spotted") return route.fulfill({ contentType: "application/json", body: JSON.stringify(L) });
    return route.fulfill({ contentType: "application/json", body: "{}" });
  });
  return { pg, posts };
}

test("the window: one quiet line until opened, then the list by kind, each with its picture, moment, rule, suggestion and the two choices", { timeout: 60_000 }, async () => {
  const run = [{ name: "portal", title: "Portal", short: "Portal", status: "unchanged", session: "s0", seconds: 20, chapter: null, reason: null }];
  const base = { project: "portal", projects: [], journeys: [{ name: "portal" }], run, status: "Checked today at 03:00 · no regular check set up", checking: null,
    story: { sentence: "All 1 passed. Nothing changed.", what: "", broke: [], different: [], closeup: null, each: {} } };
  const place = { journey: "portal", title: "Portal – licences", n: 1, intent: "Open Licences", page: "x/licences", note: null, t: 12.3, href: "/watch/s0?t=12.3", src: "/watch-files/s0/snapshots/step-01.png", width: 1280, height: 800, boxes: [{ x: 0.2, y: 0.5, width: 0.1, height: 0.03 }], crop: { x: 0.1, y: 0.4, width: 0.4, height: 0.25 } };
  const item = (sig: string, title: string, kind: string) => ({ sig, kind, title, rule: "Show each piece of information once.", ruleFrom: "built in", severity: "high", suggestion: "Keep one of the two tables.", evidence: ["SUB-2026-0030 is in “Licences” and in “Licence files”"], provenance: "read-from-the-run", sent: false, more: 0, places: [place] });
  const L = { project: "portal", line: "2 things spotted", empty: "Nothing spotted by these checks", groups: [
    { kind: "shown-twice", words: "Shown twice", items: [item("a1", "“Licences” and “Licence files” show the same items on one page", "shown-twice")] },
    { kind: "live", words: "Refresh controls on a live page", items: [item("b2", "A Refresh button and “Updates every 10 s” on a page that could update itself", "live")] },
  ] };
  const { pg, posts } = await windowWith({ ...base, spotted: { count: 2, line: "2 things spotted" } }, L);
  await pg.goto("http://h.test/watch");
  await pg.waitForSelector("#spotline");
  assert.equal((await pg.textContent("#spotline"))!.trim(), "2 things spotted");
  assert.equal(await pg.locator(".spot").count(), 0, "closed: one quiet line, nothing else");
  assert.equal(await pg.getAttribute("#spotline", "class"), "rt-quiet spotline", "quiet: never the accent button");
  assert.deepEqual(await pg.$$eval(".moves .go", (els) => els.map((e) => e.textContent)), ["Watch the run"], "the next move is still the only accent");
  await pg.click("#spotline");
  await pg.waitForSelector(".spot");
  const text = (sel: string) => pg.$$eval(sel, (els) => els.map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim()));
  assert.deepEqual(await text(".spotted .chap"), ["Shown twice1", "Refresh controls on a live page1"]);
  assert.deepEqual(await text(".spot h3"), ["High“Licences” and “Licence files” show the same items on one page", "HighA Refresh button and “Updates every 10 s” on a page that could update itself"]);
  assert.equal(await pg.locator(".spot .crop img").count(), 2, "a crop of the screenshot each");
  assert.equal(await pg.locator(".spot .crop .mark").count(), 2, "the spot outlined");
  assert.equal(await pg.getAttribute(".spot .where a >> nth=0", "href"), "/watch/s0?t=12.3", "the moment in the run");
  assert.match((await text(".spot >> nth=0"))[0], /Goes against “Show each piece of information once” · built in/);
  assert.match((await text(".spot >> nth=0"))[0], /\[read-from-the-run\]/);
  await pg.click(".spot >> nth=0 >> [data-send]");
  await pg.waitForSelector(".spot >> nth=0 >> .done");
  assert.equal((await pg.textContent(".spot >> nth=0 >> .done"))!.trim(), "Sent to your agent");
  await pg.click(".spot >> nth=1 >> [data-dismiss]");
  await pg.waitForFunction(`document.querySelectorAll(".spot").length === 1`);
  assert.deepEqual(await text(".spotted .chap"), ["Shown twice1"], "its kind goes with it when it was the last");
  assert.equal((await pg.textContent("#spotline"))!.trim(), "1 thing spotted");
  assert.deepEqual(posts.map((p) => p.path), ["/api/watch/spotted/send", "/api/watch/spotted/dismiss"]);
  assert.deepEqual(posts[0].body, { project: "portal", sig: "a1" });
  await pg.close();
  // Nothing spotted: no line at all.
  const none = await windowWith({ ...base, spotted: { count: 0, line: null } }, L);
  await none.pg.goto("http://h.test/watch");
  await none.pg.waitForSelector(".jlist");
  assert.equal(await none.pg.locator("#spotline").count(), 0);
  await none.pg.close();
});
