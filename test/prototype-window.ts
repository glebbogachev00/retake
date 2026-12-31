/* The window's project screen in a browser, with a fixed answer: the screen Retake Prototype's versions and
   concepts are drawn over. Used by test/prototype.test.ts and by the check every concept must pass
   (test/prototype-concepts.test.ts). A project of four tests: one passed, one looks different, one broke,
   one not run. `working`: a run is going now (3 of 4, live). */
import fs from "node:fs";
import path from "node:path";
import type { Page, Route } from "playwright";

const UI = path.join(import.meta.dirname, "..", "src", "ui");
export const read = (f: string) => fs.readFileSync(path.join(UI, f), "utf8");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
export const BASE = "http://w.test";

export function answer(working = false) {
  const at = new Date().toISOString();
  const pic = (s: string) => ({ src: `/watch-files/${s}/snapshots/step-01.png`, width: 1280, height: 800, boxes: [], mark: null, alts: [] });
  const run = [
    { name: "sign-in", title: "Sign in", short: "Sign in", status: "unchanged", session: "s1", seconds: 4, at, chapter: "Signing in", steps: 2, pic: pic("s1"), video: "/watch-files/s1/session.mp4", moment: null, about: "Signs in with the test account and lands on Today." },
    { name: "book", title: "Book a room", short: "Book a room", status: "changed", session: "s2", seconds: 9, at, chapter: "Rooms", steps: 5, pic: pic("s2"), video: "/watch-files/s2/session.mp4", moment: 3, about: "Open Rooms, then open Juniper, then press Book Juniper." },
    { name: "pay", title: "Pay", short: "Pay", status: "failed", session: "s3", seconds: 6, at, chapter: "Rooms", steps: 3, failAt: 2, reason: "failed at step 2: Press Pay — No button", pic: pic("s3"), video: "/watch-files/s3/session.mp4", moment: 1.5, about: null },
    { name: "later", title: "Cancel a booking", short: "Cancel a booking", status: null, session: null, seconds: 0, at: null, chapter: null, steps: 0, pic: null, video: null, moment: null },
  ];
  return {
    project: "p", projects: [{ id: "p", name: "Larkspur", loud: 1 }], journeys: run.map((x) => ({ name: x.name })), run,
    status: working ? "Checking now: 3 of 4, Pay" : "Checked today at 09:12 · next check tonight at 02:00",
    checking: working ? { n: 3, total: 4, title: "Pay", current: "pay", order: ["Sign in", "Book a room", "Pay", "Cancel a booking"], names: ["sign-in", "book", "pay", "later"], startedAt: at } : null,
    live: working ? "pay-20261223-0912" : null, liveTitle: working ? "Pay" : null, liveProject: working ? "p" : null,
    story: { sentence: "", what: "the price now says £40 an hour", broke: ["pay"], different: ["book"], closeup: null, each: {} },
    spotted: { line: "Watch spotted 2 things after the run" },
  };
}

/** Routes the window's page and its answers onto a page; returns the POSTs it makes, in order. `answer`, when
    given, is what the screen is told instead (another state of the same project); `extra` adds to the answer it
    is told; `more` answers other GETs. */
export async function serveWindow(page: Page, o: { working?: boolean; answer?: unknown; extra?: Record<string, unknown>; more?: Record<string, unknown> } = {}) {
  const posts: string[] = [];
  const J = { ...((o.answer ?? answer(o.working)) as Record<string, unknown>), ...(o.extra ?? {}) };
  const files: Record<string, [string, string]> = { "/brand.css": ["text/css", read("brand.css")], "/brand.js": ["text/javascript", read("brand.js")], "/motion.js": ["text/javascript", read("motion.js")] };
  await page.route(`${BASE}/**`, (route: Route) => {
    const u = new URL(route.request().url());
    const json = (v: unknown) => route.fulfill({ contentType: "application/json", body: JSON.stringify(v) });
    if (files[u.pathname]) return route.fulfill({ contentType: files[u.pathname][0], body: files[u.pathname][1] });
    // A concept's files, as the window serves them: empty when it has none yet.
    const cm = /^\/concepts\/([a-z][a-z0-9-]*)\.(css|js)$/.exec(u.pathname);
    if (cm) { const f = path.join(UI, "concepts", `${cm[1]}.${cm[2]}`); return route.fulfill({ contentType: cm[2] === "css" ? "text/css" : "text/javascript", body: fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "" }); }
    if (u.pathname.startsWith("/watch-files/")) return route.fulfill({ contentType: "image/png", body: PNG });
    if (u.pathname.startsWith("/watch") && !u.pathname.startsWith("/watch-")) return route.fulfill({ contentType: "text/html", body: read("watch.html").replace("</head>", `<script>window.__retakeToken="t"</script></head>`) });
    if (route.request().method() === "POST") {
      posts.push(u.pathname);
      if (/\/flag$/.test(u.pathname)) return json({ flag: { n: 1 } });
      if (/\/fix$/.test(u.pathname)) return json({ pending: { sendAt: Date.now() + 5000 } });
      return json({ ok: true });
    }
    if (u.pathname === "/api/watch/journeys/pay") return json({ name: "pay", session: "s3", moment: { n: 2, intent: "Press Pay" }, expect: "The receipt", problem: { broke: "No button" }, stepAt: 2 });
    if (u.pathname === "/api/watch/journeys") return json(J);
    if (o.more && u.pathname in o.more) return json(o.more[u.pathname]);
    if (u.pathname === "/api/watch/activity") return json({ requests: [], sessions: [] });
    if (u.pathname === "/api/logins/pending") return json([]);
    return json({});
  });
  return posts;
}

/** Every control of the project screen, by what it does: the list every version and concept must keep.
    A string, not a function: the test runner's helpers around named functions do not exist in the page. */
export const CONTROLS = `(() => {
  const t = (s) => [...document.querySelectorAll(s)].map((e) => (e.textContent || "").replace(/\\s+/g, " ").trim());
  const href = (s) => [...document.querySelectorAll(s)].map((a) => a.getAttribute("href")).sort();
  return {
    headline: t("h1"), status: t(".check"), move: t("#move"), showme: t("#showme"), said: document.querySelectorAll("#said").length, more: document.querySelectorAll("#more").length,
    watchIt: href(".card a.rt-quiet"), tests: [...new Set(href("a[href^='/watch/run#'], a[href^='/watch/j/']"))], spotted: t("#spotline"), sharebox: document.querySelectorAll("#sharebox").length,
    header: t(".rt-top a, .rt-top button").filter(Boolean),
  };
})()`;

/** Each control, as a selector, for checking it is there, visible and pressable. */
export const CONTROL_SELECTORS: [what: string, selector: string][] = [
  ["the main button on the card", "#move"],
  ["Watch it on the card", ".card a.rt-quiet"],
  ["what was spotted", "#spotline"],
  ["Share", "#hshare"],
  ["Sessions", "#hsessions"],
  ["Activity", "#hact"],
  ["the project", "#proj .rt-proj"],
];

/** Each test opens its moment: some visible, pressable element carrying data-journey="<name>" links there.
    On the kept screen that is its card; a concept may draw its own (a point, a clip, a card) and hide the card. */
export const TEST_LINKS: [journey: string, href: string][] = [["sign-in", "/watch/run#1"], ["book", "/watch/run#2"], ["pay", "/watch/run#3"], ["later", "/watch/j/later"]];
