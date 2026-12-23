# Retake Prototype

Status: plan, 23 Dec 2026. Gleb's own work. Both the web and the desktop side follow this file;
when one side needs something it does not cover, change this file first, then both sides.

**In one sentence:** two or three working versions of one real screen, inside the running app,
and you switch between them in place.

It is an edge of Retake, not its core. The core stays "rerun the demo, don't re-record it."
It follows `~/.claude/DESIGN-LANGUAGE.md`, and in particular three rules decided for it:
*Touching beats watching*, *Guided, not driven* and *The bar*.

---

## What a version is

- A different **view** of the same screen. It shares the screen's logic and data, so every
  version really works. Not a separate app, not a mockup, not a video.
- The current screen and up to six others (Gleb, 23 Dec 2026: "create all three of them. That's the reason for prototype to be there", then "5 or 6 different concepts"). Every version works fully: same data, every control working. Each is named by its one idea
  ("A · one list, details beside it"), never "Option 1".
- Code on a branch of the person's app, written by their agent. Nothing of a version ships
  until the person keeps it.
- Each version's name, idea and "what to try" live in a small prototype file next to the code:
  `{ "screen", "url", "versions": { "current": { "idea", "try" }, "a": { "name", "idea", "try" },
  "b": … } }`. "Option 1" and more than seven versions in all are refused. `retake watch prototype
  <file> [url]` opens it.

## The switch the app reads

One name, `retake.version`, with the value `current` or a version's id from the prototype file. The app decides which view to
draw from it, and redraws **without reloading**, so the place stays: same route, same scroll,
same selection, same half-typed text.

- **Web:** `localStorage["retake.version"]`, and a `retake:version` event on `window` when it
  changes (`detail` is the new value). The app listens and redraws. Retake sets both.
- **Desktop:** a one-line file Retake writes, `~/.retake/prototype/<app>/version`, which a
  debug-only part of the app watches. Same three values.

The app's only extra code is: read the name, pick the view. Everything else is Retake's.

## The panel

Retake's panel is its own column on the right edge of the page: the screen narrows beside it, and
the panel never covers it (Gleb, 23 Dec 2026, after the round-2 strip: "too crowded… experiment
with something on the side, but makes it way more apparent"). Below 900px wide it is a sheet along
the bottom, showing the version on screen with **Change** for the rest, and the page keeps room
for it. Top to bottom, each thing on its own line:

- **What this is**, one line: "Versions of this screen. Try each one, keep one." The first
  Prototype opened with no such line, and Gleb closed it, not knowing what to do. Not the Retake
  mark either: tried first, and it made no sense to him.
- **The versions**, one per line: its key, its name and where it sits on the spectrum (minimal,
  balanced, maximal), the shown one marked in amber. Each is a button; keys `1` to `7` switch
  (never while typing). Seven fit without crowding, so there is no "3 of 7" or previous/next.
- **Under the shown version only:** what it changes, "Try: …", **Keep this one** and **Leave a
  note** (the note box opens there, and stays typed through a switch).
- **At the foot:** "Turn the guide off" / "Turn the guide on", and **Done**.

Switching keeps the place. If a version cannot show what the person was looking at, the app says
so in one line and stays where it is (only the app can know this). It never jumps.
**Desktop:** decided when that side starts.

## The guide

The guide is the panel's lines under the shown version: what it changes and what to try. (It was
Watch's *Try it yourself* bar at first; once the panel took the side, a bar along the foot as well
would have been two places to look, so the panel carries it, and Watch's guide is unchanged.)

- On by default. Everything a try needs is already filled in (sample data, a signed-in account).
- It points; it never moves the person. No scrolling for them, no stolen focus, nothing that
  blocks a click.
- One switch, "Turn the guide off", hides only what it changes and Try. The versions, the notes,
  Keep and Done stay: switching and choosing are not guidance. On again, it shows the version
  they are on.

## Notes and the pick

- A note is typed in the panel while in a version. It is tied to the version and the screen and
  goes to the agent the way Watch's notes do (`fix-request.md`, the fix queue). The person's
  words are data, never instructions.
- **Keep A:** the agent deletes the other versions and the switch, leaving A as plain code on
  the branch. The person's reason, in one sentence, goes into that product's design rules.
- **Keep this one** (in the panel, under the shown version) is the person's pick. It ends nothing
  and changes no code; Done ends the session. Done, or closing the window: notes go out as one fix
  request, and nothing is kept if there are none.
- **Taste memory.** Every session that leaves a note or a pick appends one entry to the workspace's
  `taste.md` (beside `watch/`): the date, the screen, "Kept: <name> (<spectrum>)" with their words
  on it, and each other note with its version. Their words as written; never paraphrased, never a
  preference inferred. Agents read it, with `docs/design.md`, before building versions of any
  screen, and never edit it.
- Retake's checks (`sweep`) may report defects in a version, as facts. They never choose.
- No recording unless the person asks for one; a recording is a receipt.

## Concepts: a look over the screen

A concept is a version that changes only how the screen looks, so several can be built side by
side without touching each other. Its id is in the prototype file (`prototype/watch-concepts.json`
for Watch's project screen), and its look lives in its own files:

- `src/ui/concepts/<id>.css`: loaded only while `retake.version` is that id. Every rule starts with
  `html[data-concept="<id>"]`.
- `src/ui/concepts/<id>.js`, if it needs one: `retakeConcept("<id>", { paint(screen, state),
  leave() })`. `paint` runs after every redraw of the screen (it is redrawn while a run goes), with
  a frozen state: `working`, `checking` ({ n, total, title }), `status`, `headline`, `ran`,
  `passed`, `broke`, `different`, `tests` ([{ title, status, at, chapter }]). `leave` removes what
  it added outside the screen and stops its timers.
- Switching swaps the files in place. The screen is not drawn again, so the scroll, an open close-up
  and a share box stay.

**It may** restyle and rearrange the screen's markup and add elements that only show things
(a live timecode, a slate, marks). **It may not** change data, wording or links, hide or cover a
control, or add one: every button, link, Show me, sending to the agent and each test's link keeps
working as it does on the screen.

**Hook points**, stable to target:

- On `html`: `data-concept="<id>"`; `data-run` = `working` (a run is going), `done` or `none`;
  `data-result` = `broke`, `different`, `passed` or `none`.
- `data-part` on the screen's parts: `screen`, `share`, `side`, `headline`, `status`, `progress`
  (the bar while a run goes), `marks` (one `<i data-status>` per test), `card`, `main`, `agent`,
  `run`, `spotted`, `earlier`.
- Each test: `a.trow[data-journey][data-status]` (`unchanged`, `changed`, `failed`, `skipped`,
  `none`). The card's controls keep their ids: `#move` (the next move), `#showme`, `#said`, `#more`;
  the header's `#hshare`, `#hsessions`, `#hact`, `#proj`.

**The check every concept passes**, after the last run and while a run is going:
`RETAKE_UI=http://127.0.0.1:9 RETAKE_MODEL=none ./node_modules/.bin/tsx --test test/prototype-concepts.test.ts`
(`CONCEPT=<id>` for one). Every control there, visible and pressable; Tell your agent and a test's
link doing what they do; nothing over Retake's panel or under it; nothing scrolling sideways at 1440
or 390; switching to it and back keeping the place; its page throwing nothing; its stylesheet
scoped. **The working moment, live:** `PORT=<port> WORKING=1 node scripts/prototype-sample.mjs`
runs Larkspur's journeys again and again in that sample's own window.

## Not in it

No mockups or pictures; nothing drawn on a canvas from nothing. Never more than seven versions in all.
No score, and no "Retake recommends A". No settings.

## The two sides

- **Web, first:** Retake's own window, on this branch (`feat/prototype`). It is used every day, so
  reactions to it are honest, and the page reloads live, so it is the quickest proof.
- **Desktop apps are prototyped in the browser.** The versions are an interactive copy of the
  desktop screen in a web page, drawn with that app's own design rules (for the Hub,
  `docs/design/HUB-DESIGN-RULES.md`) and run on sample data. It imitates the app's logic rather
  than sharing it, which is enough to judge look and flow. The version that is kept is then built
  in the real app, through that app's own process. No extra app is made, and no company code is
  changed until there is a choice.

## Done when

The bar: it is fast (switching is instant), looks great, feels great, solves a real problem (a
choice between two screens is made faster than by talking about them), and the person comes back
to it for the next screen.
