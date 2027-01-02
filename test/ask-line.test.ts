/* "Or ask your coding agent" (brand.js retakeAsk, brand.css .rt-ask): one quiet line beside each main action, the same
   on every page, never louder than the button it sits by, and filled with what the agent needs to land on the right
   first tool (src/guide.ts). And the one more download's line (retakeFetch): how far it has got, and Cancel. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page, type Route } from "playwright";
import { AREAS, about, findTopic } from "../src/guide.js";
import { FETCH_STOPPED, ONE_MORE_DOWNLOAD } from "../src/browser-home.js";

const UI = path.join(import.meta.dirname, "..", "src", "ui");
const read = (f: string) => fs.readFileSync(path.join(UI, f), "utf8");

let browser: Browser;
test.before(async () => { browser = await chromium.launch({ headless: true }); });
test.after(() => browser.close());

/** Watch's window on a made-up answer: `answers` by path (a function for ones that change), POSTs kept. */
async function watchOn(answers: Record<string, unknown | ((body: string) => unknown)>, width = 1440) {
  const files: Record<string, [string, string]> = { "/brand.css": ["text/css", read("brand.css")], "/brand.js": ["text/javascript", read("brand.js")], "/motion.js": ["text/javascript", read("motion.js")],
    "/vandal.css": ["text/css", read("vandal.css")], "/vandal.js": ["text/javascript", read("vandal.js")] };
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 } });
  const pg = await ctx.newPage();
  const posts: string[] = [];
  await pg.route("http://a.test/**", (route: Route) => {
    const u = new URL(route.request().url());
    if (files[u.pathname]) return route.fulfill({ contentType: files[u.pathname][0], body: files[u.pathname][1] });
    if (u.pathname.startsWith("/watch")) return route.fulfill({ contentType: "text/html", body: read("watch.html").replace("</head>", `<script>window.__retakeToken="t"</script></head>`) });
    if (route.request().method() === "POST") posts.push(u.pathname);
    const a = answers[u.pathname];
    const body = typeof a === "function" ? (a as (b: string) => unknown)(route.request().postData() ?? "") : a ?? (u.pathname === "/api/logins/pending" ? [] : u.pathname === "/api/watch/activity" ? { requests: [], sessions: [] } : {});
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
  });
  return { pg, posts, close: () => ctx.close() };
}
const J = { project: "larkspur", projects: [], journeys: [{ name: "book" }], run: [], story: { sentence: "", what: "", broke: [], different: [], closeup: null, each: {} }, status: "" };

test("each prompt leads the agent to the right area and its first tool (src/guide.ts)", async () => {
  const w = await watchOn({ "/api/watch/journeys": J });
  await w.pg.goto("http://a.test/watch/add");
  await w.pg.waitForSelector(".rt-ask");
  const say = await w.pg.evaluate(() => {
    const s = (window as unknown as { retakeAsk: { say: Record<string, (...a: string[]) => string> } }).retakeAsk.say;
    return { demo: s.demo("https://larkspur.test/"), test: s.test("larkspur.test"), start: s.start("Larkspur", "~/larkspur"), vandal: s.vandal("Larkspur"), prototype: s.prototype() };
  });
  await w.close();
  assert.deepEqual(say, {
    demo: "Record a short demo of larkspur.test with Retake.",
    test: "Test larkspur.test with Retake: suggest the flows to check and let me pick.",
    start: "Find how Larkspur starts in ~/larkspur and tell Retake how to start it for its tests.",
    vandal: "Run Retake's Vandal on Larkspur and show me the receipt.",
    prototype: "Make three working versions of a screen of my app with Retake Prototype: minimal, balanced and maximal. The screen: ",
  });
  const area = (id: string) => AREAS.find((a) => a.id === id)!;
  const lands = (prompt: string, id: string, tool: string) => {
    assert.equal(findTopic(prompt)?.area?.id, id, prompt);
    assert.ok(area(id).first.includes(tool), `${id} starts with ${tool}: ${area(id).first}`);
  };
  lands(say.demo, "show", "`routine`");
  lands(say.test, "watch", "`watch_suggest`");
  lands(say.vandal, "vandal", "`vandal`");
  lands(say.prototype, "prototype", "taste.md");
  // Finding how the app starts is Watch's, and its guide says the tool that keeps it.
  assert.equal(findTopic(say.start)?.area?.id, "watch");
  assert.match(about("watch"), /finds the command in the app's folder and starts it once with `?start_app`?/);
});

test("the line is quiet beside its button: smaller, muted, Copy a plain word; refused the clipboard, it says how to copy", async () => {
  const w = await watchOn({ "/api/watch/journeys": J });
  await w.pg.goto("http://a.test/watch/add");
  await w.pg.waitForSelector("#askapp");
  assert.equal(await w.pg.textContent("#askapp"), "Or ask your coding agent: Test my app with Retake: suggest the flows to check and let me pick. Copy");
  // The address, as it is typed, with no scheme.
  await w.pg.fill("#u", "https://larkspur.test/");
  assert.equal(await w.pg.textContent("#askapp .rt-ask-words"), "Test larkspur.test with Retake: suggest the flows to check and let me pick.");
  // As source: tsx would wrap a named inner function in a helper the page does not have.
  const look = await w.pg.evaluate(`(() => {
    const cs = (sel) => getComputedStyle(document.querySelector(sel));
    const b = cs(".add form .rt-btn.go"), c = cs("#askapp .rt-ask-copy"), l = cs("#askapp");
    return { btnSize: parseFloat(b.fontSize), lineSize: parseFloat(l.fontSize), copySize: parseFloat(c.fontSize), copyBg: c.backgroundColor, copyBorder: c.borderTopWidth, copyShadow: c.boxShadow };
  })()`) as { btnSize: number; lineSize: number; copySize: number; copyBg: string; copyBorder: string; copyShadow: string };
  assert.ok(look.lineSize <= look.btnSize && look.copySize <= look.btnSize, `never bigger than its button: ${JSON.stringify(look)}`);
  assert.equal(look.copyBg, "rgba(0, 0, 0, 0)", "Copy has no fill");
  assert.equal(look.copyBorder, "0px");
  assert.equal(look.copyShadow, "none", "and no ring: the button stays the one move");
  assert.equal(await w.pg.locator(".rt-btn.go").count(), 1);
  // No clipboard: the words are selected, and it says which keys copy them.
  await w.pg.evaluate(`Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("refused")) } })`);
  await w.pg.click("#askapp .rt-ask-copy");
  await w.pg.waitForFunction(() => /^Selected: press/.test(document.querySelector("#askapp .rt-ask-copy")!.textContent!));
  assert.equal(await w.pg.evaluate(() => getSelection()!.toString()), "Test larkspur.test with Retake: suggest the flows to check and let me pick.");
  // And they stay in sight: a moment later the agent's wait has the card's place, with the words to copy there, selected.
  await w.pg.waitForSelector('.rt-follow[data-state="waiting"]');
  assert.equal(await w.pg.evaluate(() => getSelection()!.toString()), "Test larkspur.test with Retake: suggest the flows to check and let me pick.");
  assert.equal(await w.pg.evaluate(`(() => { const n = getSelection().anchorNode; const el = n && (n.nodeType === 1 ? n : n.parentElement); return !!el && el.getClientRects().length > 0; })()`), true, "the selection is on screen");
  assert.match(await w.pg.textContent(".rt-follow-words .rt-ask-copy") ?? "", /^Selected: press/);
  await w.close();
});

test("Vandal's start has the same line, with the project's name", async () => {
  const w = await watchOn({ "/api/watch/journeys": { ...J, projects: [{ id: "larkspur", name: "Larkspur" }] }, "/api/vandal": { name: "Larkspur", project: "larkspur", state: null, busy: false } });
  await w.pg.goto("http://a.test/watch/vandal");
  await w.pg.waitForSelector(".vd-idle .rt-ask");
  assert.equal(await w.pg.textContent(".vd-idle .rt-ask .rt-ask-words"), "Run Retake's Vandal on Larkspur and show me the receipt.");
  assert.deepEqual(await w.pg.$$eval(".rt-btn.go", (els) => els.map((e) => e.textContent)), ["Let Vandal loose"], "the button stays the one move");
  await w.close();
});

test("one line, one look: every page draws it from brand.js, and none keeps a look of its own", () => {
  for (const f of ["chat.html", "watch.html", "prototype.html", "vandal.js"]) assert.match(read(f), /retakeAsk\.html\(/, `${f} uses the shared line`);
  const all = ["chat.html", "watch.html", "prototype.html"].map(read).join("\n");
  assert.doesNotMatch(all, /class="ob-copy"|class="agentway"|id="copyAsk"|Select and copy it/, "no second look for the same line");
});

test("the one more download: its line says how far it has got, and Cancel stops it and says it comes next time", { timeout: 60_000 }, async () => {
  let open = true, percent = 42;
  const w = await watchOn({
    "/api/watch/journeys": { project: "larkspur", projects: [], journeys: [], run: [{ name: "book", title: "Book a room", short: "Book a room", status: null, session: null, seconds: 0, tryNext: null }] },
    "/api/watch/journeys/book": { name: "book", title: "Book a room", line: "Not run yet", status: null, story: null, tryNext: null },
    "/api/watch/journeys/book/try": { started: "book" },
    "/api/watch/try": () => open ? { open: true, fetching: ONE_MORE_DOWNLOAD, progress: { percent, placing: false }, now: { name: "book", title: "Book a room", step: false }, tried: [] } : { open: false, tried: [] },
    "/api/browser/stop": () => { open = false; return { stopped: true, said: FETCH_STOPPED }; },
  });
  const errs: string[] = [];
  w.pg.on("pageerror", (e) => errs.push(String(e)));
  await w.pg.goto("http://a.test/watch/j/book");
  await w.pg.waitForTimeout(1000);
  assert.deepEqual(errs, []);
  await w.pg.waitForSelector("#tryit");
  await w.pg.click("#tryit");
  await w.pg.waitForSelector(".rt-fetch");
  assert.equal(await w.pg.textContent(".rt-fetch-words"), ONE_MORE_DOWNLOAD);
  assert.equal(await w.pg.textContent(".rt-fetch-n"), "42%");
  percent = 71;
  await w.pg.waitForFunction(() => document.querySelector(".rt-fetch-n")?.textContent === "71%", null, { timeout: 5000 });
  assert.equal(await w.pg.$eval(".rt-fetch-bar i", (e) => (e as HTMLElement).style.width), "71%", "the bar says the same number");
  await w.pg.click(".rt-fetch-stop");
  await w.pg.waitForFunction((said) => document.getElementById("sent")!.textContent === said, FETCH_STOPPED, { timeout: 5000 });
  assert.ok(w.posts.includes("/api/browser/stop"));
  await w.pg.waitForFunction(() => !(document.getElementById("tryit") as HTMLButtonElement).disabled, null, { timeout: 5000 });
  assert.equal(await w.pg.locator(".rt-fetch-stop").count(), 0, "nothing left to cancel");
  assert.equal(await w.pg.textContent("#sent"), FETCH_STOPPED, "said as stopped, never as a test that failed");
  await w.close();
});
