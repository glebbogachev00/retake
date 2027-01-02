/**
 * The one picture of Retake, for a person and for the agent they use.
 *
 * Everything that tells an agent what Retake is reads from this file, so no two of them can disagree:
 *
 *   mcpInstructions()   the MCP server's `instructions`, which the agent's client puts into its system prompt
 *   about(topic?)       the `about` tool and `retake about [topic]`: the map, or one area's short guide
 *   mapMarkdown()       the map at the top of README.md, AGENTS.md, skill/SKILL.md and llms.txt
 *   llmsTxt()           llms.txt, whole
 *
 * `npm run guide` writes the map into those files; test/guide.test.ts fails when one of them has drifted.
 * Names are the ones a person sees in the window (src/ui/*), sizes come from src/browser-home.ts.
 */
import { BROWSER_SIZES } from "./browser-home.js";

export const WHAT = "Retake records an app in a real browser, on your own computer: testing you can watch (Watch) and demo videos (Show), made through your coding agent and seen in the Retake window.";

export const WINDOW = "http://localhost:4310";

/** The install line: npm 11 skips install scripts unless they are allowed by name. Retake finishes those
    parts itself on first use when they were skipped, so plain `npm install -g retake-demos` works too. */
export const INSTALL = "npm install -g --allow-scripts=retake-demos,ffmpeg-static retake-demos";

/** What an agent does in its first session, before it has Retake's tools: the README's agent steps,
    SKILL.md's, llms.txt and `about start`. One prompt from the person should be enough: everything here is
    the agent's to do, and the only things asked of the person are the ones only they can give. */
export const FIRST_SESSION = [
  "In Codex, or any agent whose commands run in a sandbox: Retake needs the network (npm, its one browser download) and this computer's ports (its window, the person's app), which a sandbox blocks (`Could not resolve host`, `ENOTFOUND`, `EPERM` on listen). Don't work around it and never describe a run that did not happen: run the same command again with escalated permissions (Codex: `sandbox_permissions: require_escalated`, with the prefix `retake` so the person can allow it once for the session). If escalation is not available (as in `codex exec`), say in one line that Retake needs the network and local ports, and stop.",
  `Install with npm, never by cloning Retake's repository (everything is in the package: \`retake about [topic]\`, \`retake <area> --help\`): \`${INSTALL}\`. It needs Node 20 or newer; no need to check versions first, the install and \`retake doctor\` say if anything is missing.`,
  "In the project folder you are working in, run `retake install --allow-agent` as a command of its own, described as \"Let Retake run its commands here without asking each time\": the person approving that one prompt is their yes. If they decline, run `retake install` instead and carry on. It downloads the browser once, registers Retake's tools for your next session, and starts the Retake window; it prints the window's address. Use that address in every link: it is not always 4310.",
  "In this session, use the `retake` command, and Retake's own commands for what it can answer (`retake ports`: whether the app is already running, each local server with its program and folder, the one in this project marked; `retake doctor`: what is missing). Open only the person's app, the one `retake ports` marks or the address they gave: never the pages of the other servers it lists. The app's address comes from the person's words, else this project's README, package.json or start script: read those before looking around the computer, so one yes covers them; start each command with `retake` itself, nothing in front of it. Once Retake's MCP tools are loaded (a later session), use them instead: one approval covers them all. Never ask the person to restart you or to run anything, and don't start an app that is already running.",
  "A login: never read a password from a README, a .env or any file, never type one, and never pipe one into `retake login`. When anything needs a login, Retake opens the window's \"Sign in to <site>\" form itself and prints one line with its link: give the person that link, then run `retake login <url> --wait`, which returns as soon as they have saved a test account there. Run it first (`retake login <url>`) when you already know the app has a login.",
  "Watch (test a flow): `retake watch suggest <url>`, show the person the list in plain words and let them pick, then `retake watch add <url> --pick 1,3`. A flow in their own words: `retake watch new <name> <url>` writes a journey to fill in, then `retake watch run <name>`. Name each step by what it does, never by a value that changes every run (an invoice number, an id, a date): \"Open the new invoice\", not \"Open INV-1044\"; `w.mask` what shows it. Journeys that change data run only on a test space: when the person has already said the app is a test environment or test copy, that is their yes (`--test-space` on `watch add` or `watch run`); never decide it yourself.",
  "Show (a demo video): `retake demo new <name> <url>` writes `demos/<name>.yaml` to fill in (`retake demo scout <url>` lists the page's selectors; `retake demo describe <name> <url> \"<what to show>\"` drafts it when a model is signed in), `retake demo dry demos/<name>.yaml` until every step passes, then `retake demo run demos/<name>.yaml --preset preview-fast`. A flow that creates records leaves the dry runs' records on screen. When you can reset the app (a test copy whose start command you know), write `demos/environment.yaml` with `reset.restart: true` and run `retake demo env up` before the take; when you can't, record anyway and say in one line that the practice records show and how to clear them. Never stop to ask about it.",
  "End with the link and the file, both: the window's link, and `outputs/watch/<session>/session.mp4` with its `report.md` for a test, `outputs/<name>/demo.mp4` for a video. The window keeps running after your session ends; the file is there either way.",
];

/** The website's guides: one problem per page, each with a real run, the prompt to paste and what it can't do yet. */
export const GUIDES = [
  { title: "Keep your product demo up to date when your app changes", url: "https://www.useretake.app/guides/keep-your-demo-up-to-date", for: "the same step file, run again after the interface changed; also how the step file relates to Playwright" },
  { title: "Record a product demo with Claude Code", url: "https://www.useretake.app/guides/record-a-product-demo-with-claude-code", for: "the one prompt, what happens after it, and where the video appears" },
  { title: "Test a web app with an AI agent and watch the recording", url: "https://www.useretake.app/guides/test-a-web-app-with-an-ai-agent", for: "a Watch test step by step: the replay, a rerun that says unchanged, and a bug caught" },
];

export type Area = {
  id: string;
  name: string;
  /** Words a person might use for it, matched by `about`. */
  words: string[];
  /** What it is for and when to reach for it, in one line. */
  what: string;
  /** The one tool to call first, and what comes after it. */
  first: string;
  next: string;
  guide: { does: string; sees: string[]; agent: string[]; again: string; wrong: string[] };
};

export const AREAS: Area[] = [
  {
    id: "watch", name: "Watch",
    words: ["watch", "test", "testing", "tests", "check", "journey", "journeys", "flow", "flows", "qa", "regression", "broke", "broken", "spotted", "spot", "client page", "fix review", "replay", "nightly", "schedule", "invoicing", "invoice", "how to start it", "start command"],
    what: "tests the app's key flows in a real browser, recorded to replay, and says what broke or reads unclear. For \"test / check my app\".",
    first: "`watch_suggest` with its address",
    next: "then `watch_write` with the person's picks; `watch` reruns them",
    guide: {
      does: "Retake looks around your app, proposes the journeys worth testing (sign in, create an invoice, …), and runs the ones you pick in a real browser. Every run is recorded, so you can replay it, and each later run says only what changed or broke.",
      sees: [
        "In the window's Watch area, \"Add an app\" with your address, then a short list of suggested tests, each marked reads only or changes data.",
        "You tick the ones you want and press Add. Each runs once; only a passing run is added, and it becomes the normal.",
        "Your project's page: each test as a card with its picture. Watch the run replays them; Try it yourself lets you do one by hand with every value ready.",
        "Notes you leave on a step go to your agent as a fix request. That's expected accepts a change as the new normal.",
      ],
      agent: [
        "Calls `watch_suggest` with the address and shows you the list in plain words. You pick; it never picks for you.",
        "A flow in your own words (\"my invoicing flow\"): it writes that journey and adds it with `watch_write` (as `code`), or picks the suggestion that covers it.",
        "Calls `watch_write` with your picks. Tests that change data run only on a test copy you named; it asks you \"Is <app> a test space?\" and never answers for you.",
        "Calls `watch` to run them again and tells you what changed. `watch_spot` lists what Watch spotted in the interface; `watch_share` makes a page for a client, and with `fix` the run before a fix beside the run after.",
      ],
      again: "Ask your agent to run the tests again (the `watch` tool, or `retake watch run all`). Running them every night and when the app changes is your switch: `retake watch schedule on`, only when you ask. Step by step, with a real run: " + GUIDES[2].url + ".",
      wrong: [
        "It needs a sign-in: a form opens in the window. Type a test account there, never in chat, then say done.",
        "Nothing answers at the address: the app is not running. Your agent checks `ports`; starting your app needs your OK.",
        "Retake doesn't know how to start it (Find out how): your agent finds the command in the app's folder and starts it once with `start_app`; Watch keeps it and starts the app before every later check.",
        "A test fails: it names the step (\"failed at step 2: Open Licences, no table\") with its picture and replay.",
      ],
    },
  },
  {
    id: "show", name: "Show",
    words: ["show", "demo", "demos", "video", "videos", "record", "recording", "walkthrough", "screencast", "mac app", "launch", "share link", "voice", "voiceover", "narration", "captions", "music"],
    what: "a silent video (no captions or voice unless asked) of the app doing one thing, from a short step file you rerun when the app changes. For \"record a demo\".",
    first: "`routine`",
    next: "then `draft`, `dry`, `run` (preview), show it, `render` the final, `done`",
    guide: {
      does: "You say what to show in a sentence. Your agent writes the steps (what to click, type and wait for) as a small file, Retake performs them in a browser and records it. You get a silent video (voice and captions only if you ask), a still of every scene and a log of each step. When the app changes, ask your agent to record it again from the same file; it does not update by itself.",
      sees: [
        "In the window's Show area (" + WINDOW + "/demos), your agent's plan and progress as it works.",
        "A first preview, silent. Watch it and say what to change: slower, no zoom, square for a post.",
        "The final video, with its stills and step log; choose the poster frame, change the speed, download it.",
      ],
      agent: [
        "`routine` first: the workspace's settings and notes. Then `draft` from your sentence, and `dry` (every step, no camera) until it passes.",
        "`run` with preview=true, then `receipts` and `look` to check it, and shows you the preview.",
        "Most changes after that (size, words, speed, zoom, music) are `render`: seconds, no new recording. The final is `render` at post-landscape, then `done`.",
        "A Mac app instead of a page: `native_setup` first. A link for someone: `share` (it opens on this computer only).",
      ],
      again: "Ask your agent to record it again: the same file reruns (`run`), or only re-renders when the steps did not change. A real before and after: " + GUIDES[0].url + ".",
      wrong: [
        "A step fails: the log names the step and what was on screen, and your agent fixes that step and dry-runs again.",
        "It needs a sign-in: a form opens in the window; the sign-in happens before the camera and is cut off the video.",
        "Retake itself errors (a render or a crash): your agent stops and tells you; the window's Bug? button reports it.",
      ],
    },
  },
  {
    id: "screening", name: "Screening",
    words: ["screening", "approve", "approval", "approvals", "to approve", "review my work", "keep", "retake it", "decide", "sign off"],
    what: "finished work the person keeps, or asks the agent to retake, one item at a time.",
    first: "`to_approve` (a still, or a short run for a flow)",
    next: "then `approvals`",
    guide: {
      does: "When your agent finishes several things, it lays each out in Screening instead of a long chat message: a plain title, one sentence of what changed, and a picture Retake took itself (a short recorded run for a change you click through).",
      sees: [
        "\"Screening · 3 to look at\" in Watch; it opens at " + WINDOW + "/watch/screening.",
        "One item at a time: Keep, Retake it (with a note), or Later. Then Send.",
      ],
      agent: [
        "Calls `to_approve` once per decision, with an address for the still (390 wide for a phone, 1440 for a laptop), or a `run` for the 2–3 flows a change touches.",
        "Retake checks each item first: a first-time look says what a stranger would make of the screen, and a still that looks off is held back.",
        "Calls `approvals` (wait=true to wait for Send) and acts on your notes as feedback. A redone item comes back as a new one.",
      ],
      again: "Your agent lays out the redone work with `to_approve` again; it appears as a new item.",
      wrong: [
        "An item marked Unclear: a first-time look read the screen differently from what it says; your agent fixes the screen or the sentence.",
        "A run that fails is not added; the answer names the step.",
      ],
    },
  },
  {
    id: "prototype", name: "Prototype",
    words: ["prototype", "prototypes", "versions", "variants", "options", "layouts", "alternatives", "taste", "design", "which looks better", "redesign"],
    what: "up to six working versions of one screen in the real app; the person tries them in place and keeps one.",
    first: "read `taste.md`, then write the versions and `prototype/<screen>.json`",
    next: "they open Prototype in the window",
    guide: {
      does: "Instead of mockups, your agent writes a few real versions of one screen (same data, every control working), each named by its one idea. You switch between them inside your running app and keep the one you like.",
      sees: [
        "The window's Prototype area (" + WINDOW + "/prototype): each screen waiting as a card with Test live.",
        "The versions named in a row above your working screen; Add note, and Keep my pick.",
      ],
      agent: [
        "Reads `taste.md` (your past picks, in your words) and `watch/design.md`, and builds each version to them.",
        "Writes the versions in your app, switched by `localStorage[\"retake.version\"]`, and a file `prototype/<screen>.json` in the Retake workspace naming each by its idea (never \"Option 1\").",
        "Never picks for you. When you keep one, it deletes the others, the switch and the file. `taste_shape` reshapes a screen it made to your taste and says which line of yours each change came from.",
      ],
      again: "Ask your agent for another round of versions; your notes and picks from this one are kept in `taste.md`.",
      wrong: [
        "A screen that can't be shown inside the window opens in its own window, after a one-time download of the browser that opens for you.",
      ],
    },
  },
  {
    id: "vandal", name: "Vandal",
    words: ["vandal", "break", "break it", "stress", "abuse", "edge cases", "off the happy path", "double submit", "thorough"],
    what: "tries to break a Watch project: double presses, reloads mid-save, Back, long and odd text.",
    first: "`vandal`",
    next: "after a fix, `vandal` with retry=true",
    guide: {
      does: "Vandal walks each test's normal path once, then does what people do just off it: presses twice, reloads while it saves, goes Back, types 540 characters, quotes, emoji and right-to-left text, and never waits. It keeps only what broke, with a picture, and ends on a receipt.",
      sees: [
        "Let Vandal loose on the project's page in Watch, and the run live in the window.",
        "A receipt: Tried · Held · Broke, one line per broken thing, with its screenshot.",
      ],
      agent: [
        "Calls `vandal` for the project, and reports each broken line as reproduced.",
        "After a fix, `vandal` with retry=true: each line comes back fixed or still broken. Fix all sends every broken line as one request, only when you ask.",
      ],
      again: "Press Let Vandal loose again, or ask your agent to run `vandal` with retry after a fix.",
      wrong: [
        "It refuses an app that is not on this computer and not a test space you named, a test that e-mails real people, and a test space someone else is using. Those refusals are on purpose.",
      ],
    },
  },
  {
    id: "north-star", name: "North Star",
    words: ["north star", "northstar", "like my", "reference", "the one i love", "copy the pacing", "same style as", "library"],
    what: "a demo the person loves, copied for story and pacing only.",
    first: "`look_reference` with `like` (its name)",
    next: "then write the new demo that way",
    guide: {
      does: "When you say \"make it like my <name> one\", your agent reads that demo's story scene by scene (the line before each action, the holds) and writes the new one with the same rhythm.",
      sees: [
        "A new demo in Show with the same pacing as the one you named.",
      ],
      agent: [
        "Calls `look_reference` with `like` (the name); an unknown name lists your library, and it asks rather than guesses.",
        "Copies structure and pacing only: one subject, the reason before the action, time to see the result.",
      ],
      again: "Name the same north star again. Adding one to your library: `retake demo like add \"<name>\" <video>`, yours to run.",
      wrong: [
        "A north star whose video is missing is said plainly and is never counted as a match.",
      ],
    },
  },
  {
    id: "release-review", name: "Release review",
    words: ["release", "release review", "release gate", "release notes", "publish", "ship", "before release"],
    what: "before a version ships, each line of its release note becomes a Screening item.",
    first: "`retake release review` (run it yourself)",
    next: "then `to_approve` with `release`",
    guide: {
      does: "Before a version is published, each line of its release note (site/releases.json) is laid out in Screening, so the person has looked at every change, not just read about it. Publishing is refused until every line is kept.",
      sees: [
        "One Screening item per line of the note, each with a still (and a short run for the 2–3 lines that change a flow).",
      ],
      agent: [
        "Runs `retake release review [version]`, then attaches a still to each line with `to_approve`, giving `release` and the title exactly as printed.",
        "`retake release status` says what is kept and what is left.",
      ],
      again: "Lay out a redone line again with the same title; it attaches to that line.",
      wrong: [
        "npm publish refuses, in one sentence, while any line is not kept.",
      ],
    },
  },
];

/** Shared parts, asked about by name. Each has the same short guide an area has. */
export const TOPICS: { id: string; name: string; words: string[]; text: string[] }[] = [
  {
    id: "start", name: "Getting started", words: ["start", "setup", "set up", "install", "installing", "first time", "begin", "how do i start", "get started", "new"],
    text: [
      "Talking to an agent that already has Retake's tools? There is nothing to install: tell it your app's address and what you want.",
      "Otherwise, quickest: your agent runs `npx retake-demos@latest https://your.app`. It makes a workspace at ~/Retake and opens the window at Watch's \"Add an app\" with your address filled in. No account.",
      "For the agent's own tools: `" + INSTALL + "`, then `retake install` in the project. That registers Retake's tools with Claude Code for its next session, installs its skill and starts the window; `retake agent` prints the setup for Codex, Cursor or another client.",
      "The window: `retake ui` starts it (it keeps running on its own) and prints its address, usually " + WINDOW + ". Watch is at /watch, Show at /demos.",
      "An agent in its first session, step by step:",
      ...FIRST_SESSION.map((x, i) => `${i + 1}. ${x}`),
      "Needs Node 20 or newer. Drafting and suggestions use Claude Code or Codex, signed in. `retake doctor` says what, if anything, is missing.",
    ],
  },
  {
    id: "health", name: "Health check", words: ["health", "healthy", "doctor", "retake doctor", "not working", "isn't working", "is not working", "doesn't work", "does not work", "stopped working", "is it working", "check retake", "retake is working", "something wrong", "troubleshoot", "troubleshooting", "can't record", "cannot record", "won't record", "won't start", "error", "errors", "sandbox", "hangs", "stuck"],
    text: [
      "Retake's health check says in its first line whether Retake can test and record here: \"Ready to test and record.\", or \"One thing missing: …\". It really tries: the browser opens a page, and a 1-second clip is recorded and encoded, in a few seconds.",
      "Your agent runs it: the `doctor` tool, or `retake doctor` (`--native` adds what recording a Mac app needs). Each problem says who fixes it. \"Fix: run … yourself\" is for the agent, and `retake doctor --fix` does those; \"For the person: …\" is the one thing only you can do, like a macOS permission.",
      "In the window: when something Retake needs is missing, a line under the header says so on every page, with Fix it or Ask your agent to fix it. Show's Bug? box shows the health check too. When all is well, nothing extra is shown.",
      "Inside an agent's sandbox the browser may not start, or start but never open a page: Retake gives up within 20 seconds and says so, and your agent asks you once to let Retake run outside the sandbox.",
    ],
  },
  {
    id: "guides", name: "Guides", words: ["guide", "guides", "tutorial", "tutorials", "step by step", "demo up to date", "keep my demo", "keep the demo", "update the video", "update my demo", "update the demo", "ui changed", "ui changes", "interface changed", "app changed", "app changes", "playwright", "walkthrough videos", "watch the recording"],
    text: [
      "Step-by-step guides on the website, each with a real run on a test app, the prompt to paste and what it can't do yet. Give the person the link that fits:",
      ...GUIDES.map((g) => `- ${g.title}: ${g.url} (${g.for}).`),
    ],
  },
  {
    id: "window", name: "The window", words: ["window", "ui", "retake ui", "local ui", "localhost", "4310", "where do i see", "where is", "activity", "sessions"],
    text: [
      "The Retake window is a page on your computer: `retake ui` starts it and prints its address (usually " + WINDOW + "; the next port when that one is taken). It keeps running after the agent's session ends. Nothing in it is online.",
      "Watch (/watch): your tests and their runs. Show (/demos): your videos. Screening (/watch/screening): work waiting for your decision. Prototype (/prototype): versions of a screen.",
      "Activity shows what your agent is doing right now; Sessions lists every run, newest first.",
      "If the page will not open, ask your agent to start it (`retake ui`) and give you the link it prints. `retake ui --stop` closes it.",
    ],
  },
  {
    id: "sign-in", name: "Sign-in", words: ["sign in", "sign-in", "signin", "login", "logins", "log in", "password", "credentials", "account", "two-factor", "2fa", "sso", "secrets", "token", "api key"],
    text: [
      "When a test or demo needs a login, a form opens in the window: \"Sign in to <site>\". Type a test account there. It is kept on this computer (in the Keychain on a Mac, the keyring on Linux, else a file only you can read), never shown to your agent, and never sent anywhere.",
      "An authenticator code: choose \"It asks for a code\" and paste the setup key. SMS codes, SSO, captchas: choose \"Sign in by hand\", sign in once in a real browser, and Retake keeps the session, not the password.",
      "Your agent calls `login` with the site's address (or runs `retake login <url>`; Retake opens the form itself) and never sees the values; other values (API tokens) go through `secrets` the same way. Never paste a password into chat, and an agent never reads one from a README or a file.",
      "`retake logins` lists the saved sites; `retake login <url> --forget` removes one.",
    ],
  },
  {
    id: "download", name: "The first download", words: ["download", "downloads", "size", "disk", "space", "browser", "chromium", "how big", "mb", "gb", "slow first"],
    text: [
      `The first run downloads one browser, once: about ${BROWSER_SIZES.shell.download} MB (${BROWSER_SIZES.shell.disk} MB on disk). Everything Retake does on its own runs on it.`,
      `A window that opens for you (Sign in by hand, Try it yourself, Prototype's own window) needs the browser that opens for you: one more download of about ${BROWSER_SIZES.full.download} MB (${BROWSER_SIZES.full.disk} MB on disk), the first time.`,
      "Local voices download their model the first time a video is narrated with one: about 0.9 GB for Kokoro, about 2.4 GB for Aiden. Voice samples come from the website the first time one is played.",
      "All of it lives in Retake's cache folder (~/Library/Caches/retake on a Mac); `retake doctor` lists each part.",
    ],
  },
  {
    id: "cursor", name: "The cursor", words: ["cursor", "pointer", "gold", "arrow", "mouse", "click ring", "ripple"],
    text: [
      "Retake draws one pointer everywhere: Gold, an amber arrow with a dark edge. On each press a bold amber ring opens from its tip. The same pointer is in every video, Watch replay and live view, Screening run and Mac app recording.",
      "It aims at the lower right of what it presses, so the label it presses stays readable.",
      "A demo without it: ask your agent to hide the cursor (`cursor: false` in the demo).",
    ],
  },
  {
    id: "sharing", name: "Sharing", words: ["share", "sharing", "send", "link", "client", "public link", "send to my client", "comments"],
    text: [
      "Videos: your agent's `share` makes one page that plays them in order with a Next button; viewers can comment at a moment (`share_comments` reads them).",
      "Tests: `watch_share` makes one page of how the runs stand; with `fix`, the run before a fix beside the run after, for a client.",
      "These pages open on this computer only. Hosted links are not available yet; putting a page online is your call, never your agent's.",
    ],
  },
  {
    id: "privacy", name: "Your data", words: ["privacy", "private", "data", "what data", "leaves my machine", "leave my machine", "upload", "cloud", "send anything", "telemetry", "tracking", "security", "safe", "my data", "what happens to my data"],
    text: [
      "Recording, videos, tests, replays and the window all run on your computer. Retake has no account and sends no usage data.",
      "Logins stay on this computer: in the Keychain on a Mac, the keyring on Linux, else in a file only you can read (the sign-in form says which); your agent never sees them, and masked parts of a test never appear in its pictures or video.",
      "What does leave, and only when used: drafts, test suggestions and the checks where Retake looks at a screenshot to judge it send screenshots and page text to the AI model Retake uses. By default that is your own signed-in Claude Code or Codex; another model (Groq, Mistral, or one on your own computer) only if you choose one.",
      "Microsoft's online voices, if you pick one for narration, send the narration text to Microsoft; the local voices send nothing. Retake also downloads its browser and voices once, and checks npm for a newer version once a day.",
      "Share pages open only on this computer. Use test accounts and made-up data: a video is something you may publish.",
    ],
  },
  {
    id: "price", name: "Price", words: ["price", "pricing", "cost", "costs", "free", "pay", "paid", "money", "license", "licence", "subscription"],
    text: [
      "Retake is free and open source (MIT). No Retake account or Retake API key.",
      "It uses your computer for recording, and your coding agent's own plan for drafting and checks (your Claude Code or Codex sign-in). A model or voice service you choose yourself may have its own cost.",
    ],
  },
  {
    id: "update", name: "Updates", words: ["update", "updates", "upgrade", "version", "new version", "latest", "out of date", "restart"],
    text: [
      "Retake keeps itself up to date: a global install updates itself when nothing is recording; a copy cloned from GitHub shows an Update button in the window. `npx retake-demos@latest` always runs the newest.",
      "After an update, a tool result says once that your agent needs a restart to use the new tools.",
      "`RETAKE_NO_UPDATE=1` turns updating off (it is already off when CI is set). `retake doctor` says when the shell, the tools or the skill reach a different Retake.",
    ],
  },
  {
    id: "uninstall", name: "Uninstalling", words: ["uninstall", "remove", "delete", "get rid of", "clean up", "stop using"],
    text: [
      "Your agent can do this for you, with your OK:",
      "1. Stop anything scheduled: `retake watch schedule off` and `retake demo routine schedule off`.",
      "2. Remove saved logins if you want: `retake logins`, then `retake login <url> --forget` for each.",
      "3. Remove Retake: `npm uninstall -g retake-demos`, `claude mcp remove retake --scope user`, and the skill folder ~/.claude/skills/recording-product-demos. For Codex or Cursor, remove the retake entry from its MCP config.",
      "4. Free the disk: delete ~/Library/Caches/retake (the browser and voices). Your videos and tests are in your workspace folder (~/Retake or the folder you chose); delete it only if you no longer want them.",
    ],
  },
];

/** The rules every agent follows, whatever area it is in. */
export const RULES = [
  "Watch and Vandal: the app on this computer, or a test copy the person named; tests that change data only where they said it is a test space.",
  "Made-up data only (names, e-mails, amounts, test accounts); never real e-mail or payments.",
  "Logins, secrets: Retake opens its window's form; give the person the link. Never read a password from a file or pipe one into `retake login`.",
  "The person decides: never accept changes, turn on schedules or pick versions for them.",
  "No terminal steps for the person: run commands yourself. Give each result as its link and its file.",
  "Retake not working: call doctor (`retake doctor`) and run the fixes it names. A sandbox stopping its browser: ask the person once to run it outside; never work around it.",
];

const plain = (s: string) => s.replace(/`/g, "");

/** One area as one line: what it is for, the tool to call first, what comes next. */
export function areaLine(a: Area, md = false): string {
  const line = `${md ? `**${a.name}**` : a.name}: ${a.what} First: ${a.first}; ${a.next}.`;
  return md ? line : plain(line);
}

/** The MCP server's instructions: what the agent's client puts in its system prompt. Kept under 2,500 characters. */
export function mcpInstructions(): string {
  return [
    // Its reader is the coding agent, so "made through your coding agent" is left out: it keeps them under 2,500.
    plain(WHAT).replace(", made through your coding agent and", ",").replace(/\.$/, "") + `: retake ui prints its address (usually ${WINDOW}).`,
    "",
    "Areas (about <area>: steps):",
    ...AREAS.map((a) => `- ${areaLine(a)}`),
    "",
    "Rules:",
    ...RULES.map((r) => `- ${plain(r)}`),
    "",
    "Asked about Retake or an area: call about; answer plainly, Watch and Show first. Use these tools, not the CLI; never ask the person to install anything.",
  ].join("\n");
}

/** The map, in Markdown, at the top of every document an agent reads. */
export function mapMarkdown(): string {
  return [
    WHAT,
    "",
    ...AREAS.map((a) => `- ${areaLine(a, true)}`),
    "",
    `Also asked about: ${TOPICS.map((t) => t.name.toLowerCase()).join(", ")}. Ask your agent, or call \`about\` with a topic (\`retake about <topic>\`).`,
    "",
    "Rules for every agent:",
    ...RULES.map((r) => `- ${r}`),
  ].join("\n");
}

const norm = (s: string) => ` ${s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim()} `;

/** The area or topic a question is about: the one whose words it contains most, longest first. */
export function findTopic(question: string): { area?: Area; topic?: (typeof TOPICS)[number] } | null {
  const q = norm(question);
  let best: { score: number; area?: Area; topic?: (typeof TOPICS)[number] } | null = null;
  const consider = (names: string[], hit: { area?: Area; topic?: (typeof TOPICS)[number] }) => {
    let score = 0;
    for (const w of names) if (q.includes(norm(w))) score += norm(w).length;
    if (score && (!best || score > best.score)) best = { score, ...hit };
  };
  for (const a of AREAS) consider([a.id.replace(/-/g, " "), a.name, ...a.words], { area: a });
  for (const t of TOPICS) consider([t.id.replace(/-/g, " "), t.name, ...t.words], { topic: t });
  if (!best) return null;
  const { area, topic } = best as { area?: Area; topic?: (typeof TOPICS)[number] };
  return { area, topic };
}

/** One area's short guide: what it does, what the person sees, what the agent does, again, when it goes wrong. */
export function areaGuide(a: Area): string {
  const g = a.guide;
  return [
    `${a.name}: ${a.what}`,
    "",
    g.does,
    "",
    "What you'll see:",
    ...g.sees.map((s, i) => `${i + 1}. ${s}`),
    "",
    "What your agent does:",
    ...g.agent.map((s) => `- ${s}`),
    "",
    `Again: ${g.again}`,
    "",
    "When it goes wrong:",
    ...g.wrong.map((s) => `- ${s}`),
  ].join("\n");
}

/** The map, for `about` with no topic. */
export function aboutMap(): string {
  return [
    WHAT,
    "",
    "Areas:",
    ...AREAS.map((a) => `- ${areaLine(a)}`),
    "",
    `Start: tell your agent what to test or what to show, with your app's address. The window is ${WINDOW} (retake ui).`,
    "",
    `Ask about any area by name, or: ${TOPICS.map((t) => t.name.toLowerCase()).join(", ")}.`,
  ].join("\n");
}

/** `about` and `retake about`: the map without a topic, one area's or topic's guide with one. */
export function about(topic?: string): string {
  const t = topic?.trim();
  if (!t) return aboutMap();
  const found = findTopic(t);
  if (!found) return `Nothing in Retake's guide matches "${t}". Here is the whole map.\n\n${aboutMap()}`;
  if (found.area) return areaGuide(found.area);
  const tp = found.topic!;
  return [`${tp.name}`, "", ...tp.text].join("\n");
}

/** llms.txt, whole. */
export function llmsTxt(): string {
  return [
    "# Retake",
    "",
    "> " + WHAT,
    "",
    MAP_START,
    mapMarkdown(),
    MAP_END,
    "",
    "An agent connected to Retake's MCP server gets this map as its instructions and can call `about` for any area. An agent handed this repository reads README.md (its \"If you are a coding agent\" section is the setup), then AGENTS.md (the CLI, manifests, logins) and skill/SKILL.md (the method, area by area).",
    "",
    "## If you are a coding agent, first session",
    "",
    ...FIRST_SESSION.map((x, i) => `${i + 1}. ${x}`),
    "",
    "## Guides",
    "",
    ...GUIDES.map((g) => `- ${g.title}: ${g.url}`),
    "",
    "- README.md: https://raw.githubusercontent.com/glebbogachev00/retake/main/README.md",
    "- AGENTS.md: https://raw.githubusercontent.com/glebbogachev00/retake/main/AGENTS.md",
    "- skill/SKILL.md: https://raw.githubusercontent.com/glebbogachev00/retake/main/skill/SKILL.md",
    "- npm: https://www.npmjs.com/package/retake-demos",
    "",
  ].join("\n");
}

export const MAP_START = "<!-- retake-map: written by `npm run guide` from src/guide.ts; edit it there -->";
export const MAP_END = "<!-- /retake-map -->";

export const STEPS_START = "<!-- retake-first-session: written by `npm run guide` from src/guide.ts; edit it there -->";
export const STEPS_END = "<!-- /retake-first-session -->";
/** The first session's steps, in Markdown. */
export const stepsMarkdown = () => FIRST_SESSION.map((x, i) => `${i + 1}. ${x}`).join("\n");
/** The files that carry the first session's steps between their markers. */
export const STEPS_FILES = ["README.md", "skill/SKILL.md"];
/** A document with its first-session steps replaced by today's; unchanged when it has no markers. */
export function withSteps(doc: string): string {
  const a = doc.indexOf(STEPS_START), b = doc.indexOf(STEPS_END);
  if (a < 0 || b < a) return doc;
  return doc.slice(0, a) + STEPS_START + "\n" + stepsMarkdown() + "\n" + doc.slice(b);
}

/** The files that carry the map between the two markers. llms.txt is written whole. */
export const MAP_FILES = ["README.md", "AGENTS.md", "skill/SKILL.md"];

/** A document with its map replaced by today's. Throws when the markers are missing. */
export function withMap(doc: string, file = "the document"): string {
  const a = doc.indexOf(MAP_START), b = doc.indexOf(MAP_END);
  if (a < 0 || b < a) throw new Error(`${file} has no map markers`);
  return doc.slice(0, a) + MAP_START + "\n" + mapMarkdown() + "\n" + doc.slice(b);
}
