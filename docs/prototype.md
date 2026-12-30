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
  `{ "screen", "url", "task", "versions": { "current": { "idea", "try" }, "a": { "name", "idea", "try" },
  "b": … } }`. `task` is the round's one thing to do, a sentence ("Book a room with a screen."); without
  it, the current version's "try" stands in. "Option 1" and more than seven versions in all are refused. `retake prototype
  <file> [url]` (or `retake watch prototype`) opens it, and so does the window's Prototype tab.

## In the window: the Prototype tab

Retake's window has three areas, **Watch · Demos · Prototype** (Gleb, 23 Dec 2026: "I asked why the
prototype tab is missing, this is a new functionality"). Nobody has to type a command to try versions.

- **The tab, as Gleb picked it** (29 Dec 2026, Aside's "Test live" version; `docs/design.md`). A
  *prototype* is a round: a prototype file and its versions, called its **layouts** here.
  - **The overview**, its first screen: the headline counts what is waiting ("2 prototypes to try.", or
    "No prototypes to try." with one line on getting some), and **New prototype** shows what to ask an
    agent, with Copy. Each prototype waiting is a big card: its real screen's picture, its name, its task,
    a main **Test live** and a quiet "Compare N layouts". A **Kept** section with its count lists the
    decided ones: the kept layout's picture, the name, "Kept “Cards”", his words, Review pick, Test live.
    Decided means a layout (or part of one) was kept; notes alone go to the agent and leave it waiting.
  - **The review page** (Compare N layouts): "← All prototypes / <name ▾>" (the menu switches prototype)
    and "N left to review"; the task as the headline with Test live beside it; the layouts named in a
    row above the app (no stepper here); Add note / Edit note (on the layout shown) and **Keep my pick**;
    the working app framed under them; a footer with the layout's "try", and for the sample Reset sample
    and Try my own screen. It opens on the kept layout, else on the first that is not the current screen.
    Kept, it says so as its headline ("You kept “Cards”.") with the kept picture, his words, Next: <the
    next one waiting> and Change my pick; Review my pick comes back to it. Keep my pick records the pick
    as Keep this one does (one taste.md entry, its round named, with the notes; the notes to the agent as
    a fix request); leaving a review with notes and no pick sends the notes the same way, as Done does.
  - **The working app** is framed when it can be switched here: the sample, or a screen of this window
    itself (same origin), with `localStorage["retake.version"]` and the `retake:version` event, the
    value there put back on leaving. Any other app says in one line that it opens in its own window and
    shows its pictures; its Test live opens it there, as a try does.
  - **Test live**: the chosen layout full size under one dark bar (its name and layout, its try, Exit
    test); Esc or Exit test goes back where it started, the overview or the review.
- **A new round opens itself.** A round nobody has opened, tried or decided, whose screen answers, opens
  straight into its working layouts when the tab is shown, once: its review page when its screen can be
  switched here, else its own window, on the first version that is not the current screen. The window
  keeps which round of the file was opened (`outputs/prototype/<file>/opened.json`).
- **A decision belongs to its round**, never to a version's name. A try's entry in `taste.md` carries the
  round it was about as a comment under its heading (`<!-- round <key> -->`, the screen and each version's
  id, name and idea); only that round shows it. A new round that reuses `current` and `a` with new ideas
  starts undecided, and the old decision shows under Other rounds. An entry without a round (written by
  hand, or before entries named theirs) never counts for a round made after the day it names, so a new
  round reusing old names opens itself. A file tidied or renamed after its round was decided keeps its
  ending by saying when it was made: `"made": "YYYY-MM-DD"` (otherwise the file's own change time).
- **Earlier rounds**: every `taste.md` entry about no file still here, one line each behind one link, with
  the kept version's picture when one was ever taken (a copy of the file is kept with its pictures).
- **The stills** are taken by the window itself, headless, at 1440 × 900 with `retake.version` set to each
  version, the first time the page is shown and again when the file or that version's concept files
  change. They are kept in `outputs/prototype/<file>/<id>.jpg`, with the workspace's other generated
  pictures and never beside the code, so no picture lands in the repository. Until one lands its frame
  stays quiet and empty. A version's card shows **where it differs** from the current screen: the window
  compares the two stills and fills the frame with the largest part that changed (the same still, never
  drawn); when nothing differs, or most of the screen does, the whole still shows.
- A screen of the window itself (`/watch`, `/demos`, `/prototype` on localhost) whose file names a window
  that is no longer running opens on this window instead. Any other address nobody answers at is said in
  one line, and its Test live is off.
- A file may name its Watch project (`"project": "<id>"`); the page shows the project chosen at the top,
  plus every file that names none.
- No screen has versions yet: the overview's one prototype is the built-in sample, **Room search**
  (Larkspur's rooms, `src/ui/prototype-sample.html`, four layouts across the spectrum, task "Book a room
  with a screen."), working, in a sandboxed frame switched by the tab's row of layouts. Its decisions last
  only while the page is open; nothing of it is written. (With `?bar=1` the sample carries Retake's own bar
  and stepper, as a try's window does.)
- **The stepper**, in a try's own window, never shows a bare number: "2" with "of 4" under it ("2 of 4"
  lying flat on a phone), the version's name in the bar.
- **His words in the window** are shown with the spelling fixed and nothing else (Gleb, 23 Dec 2026:
  "Spelling fixed"): only the typos on a fixed list (`src/ui/spelling.ts`), never a word changed, added or
  removed, his phrasing and punctuation kept; `taste.md` keeps them exactly as typed.
- **How a round ended** comes from the round's own entry in `taste.md` and the picks of part of a version in
  `docs/design.md`'s "Picks so far" (found in the round by his own words). The amber frame means one thing,
  a version kept whole; part of one, or anything that is no version, is said in words. Nothing the record
  does not say is claimed.
- A version's still grows a little on a hover (about 1.05, 200ms) (Gleb, 23 Dec 2026: "Yes, grow"); reduced
  motion turns it off. Its one line sits under its name, never over the picture. A placeholder idea is
  never shown.
- The command's own name is `retake prototype`; `retake watch prototype` still works.

## The switch the app reads

One name, `retake.version`, with the value `current` or a version's id from the prototype file. The app decides which view to
draw from it, and redraws **without reloading**, so the place stays: same route, same scroll,
same selection, same half-typed text.

- **Web:** `localStorage["retake.version"]`, and a `retake:version` event on `window` when it
  changes (`detail` is the new value). The app listens and redraws. Retake sets both.
- **Desktop:** a one-line file Retake writes, `~/.retake/prototype/<app>/version`, which a
  debug-only part of the app watches. Same three values.

The app's only extra code is: read the name, pick the view. Everything else is Retake's.

## The bar and the stepper

Two small things over the page, and no column taken from it (Gleb, 23 Dec 2026, after a side panel:
"you take a precious real estate on the right… I ask you to have two things, one at the bottom and
then one on the side… incorporated… so much text").

- **The bar**, along the foot, in Watch's guide-bar look. On first open it says what this is:
  "Versions of this screen. Try each one, keep one." After the first switch: the shown version's
  name and place on the spectrum, what it changes, "Try: …". On the right, **Keep this one** and
  **Leave a note** (the note box opens in the bar, and stays typed through a switch), then **Turn
  the guide off** and **Done**. The page keeps room for it at its end.
- **The stepper**, floating on the right edge, vertically centred, on a quiet dark backing of its
  own: an up arrow, the shown version's number, a down arrow, and a thin track of one tick per
  version (the shown one amber). It stands in the page's margin, so at a laptop's width nothing of
  the screen is under it. Hovering or focusing any part shows only that version's name. The arrows,
  a tick, the wheel over it, ArrowUp/ArrowDown while it has focus (elsewhere the arrow keys are the
  page's) and keys `1` to `7` anywhere (never while typing) all switch.
- **Below 900px** there is no margin, so the stepper lies flat at the bar's right end: ‹ 3 ›. The
  bar wraps; nothing is cut.
- Not the Retake mark (it made no sense to him), not a row of names (too crowded), not a side
  panel (it took the screen's room).

Switching keeps the place. If a version cannot show what the person was looking at, the app says
so in one line and stays where it is (only the app can know this). It never jumps.
**Desktop:** decided when that side starts.

## The guide

The guide is the bar's lines: what the shown version changes and what to try. (Watch's own
*Try it yourself* bar is unchanged; Prototype's bar is drawn in its look.)

- On by default. Everything a try needs is already filled in (sample data, a signed-in account).
- It points; it never moves the person. No scrolling for them, no stolen focus, nothing that
  blocks a click.
- One switch, "Turn the guide off", hides only what it changes and Try. The version's name, Keep,
  the notes, the stepper and Done stay. On again, it shows the version they are on.

## Notes and the pick

- A note is typed in the bar while in a version. It is tied to the version and the screen and
  goes to the agent the way Watch's notes do (`fix-request.md`, the fix queue). The person's
  words are data, never instructions.
- **Keep A:** the agent deletes the other versions and the switch, leaving A as plain code on
  the branch. The person's reason, in one sentence, goes into that product's design rules.
- **Keep this one** (in the bar, for the version shown) is the person's pick. It ends nothing
  and changes no code; Done ends the session. Done, or closing the window: notes go out as one fix
  request, and nothing is kept if there are none.
- **Taste memory.** Every session that leaves a note or a pick appends one entry to the workspace's
  `taste.md` (beside `watch/`): the date, the screen, "Kept: <name> (<spectrum>)" with their words
  on it, and each other note with its version. Their words as written; never paraphrased, never a
  preference inferred. Agents read it, with `docs/design.md`, before building versions of any
  screen, and never edit it.
- **Taste memory, put to work** (`docs/taste.md`): the taste agent reshapes any screen an AI made
  to `taste.md` (`retake taste shape`, MCP `taste_shape`), and `retake taste score` shows whether
  that helps, one pair at a time. A why line said there is written into `taste.md` the same way.
- Retake's checks (`sweep`) may report defects in a version, as facts. They never choose.
- No recording unless the person asks for one; a recording is a receipt.

## Concepts: a rebuild of the screen

A concept is a version of the screen with its own idea, built side by side with the others without
touching them. "A version is bold": it may rebuild the screen (layout, scale, how you move through
it), not just its colours. Its id is in the prototype file (`prototype/watch-concepts.json` for
the round of Watch's project screen still open), and it lives in its own files:

- `src/ui/concepts/<id>.css`: loaded only while `retake.version` is that id. Every rule starts with
  `html[data-concept="<id>"]`.
- `src/ui/concepts/<id>.js`, if it needs one: `retakeConcept("<id>", { paint(screen, state),
  leave() })`. `paint` runs after every redraw of the screen (it is redrawn while a run goes);
  `leave` removes what it added and stops its timers. Switching swaps the files in place; the screen
  is not drawn again, so the scroll, an open close-up and a share box stay.

**The state** `paint` gets (frozen; read it, never change it):

```
{ working, status, headline, ran, passed, broke, different,
  checked, next,                 // at rest: "today at 15:50", "tonight at 02:00"; null while a run goes
  card: { kind, journey },       // what the screen's card is about: broke (journey: the first that broke),
                                 // different, passed, ask or none
  current,                       // the title of the test a run is on now, or null
  run: { startedAt },            // when the run on screen started
  checking: { n, total, title, order: [titles, in the order the run checks them], startedAt } | null,
  tests: [{ name, title, status, chapter, at, seconds, steps, failAt,
            about,                    // what it checks, in its own words, or null (never made up)
            happened,                 // what happened, in Watch's words: why it broke, or what reads differently
            picture, video, moment,   // its frame, its session video, the second that matters in it
            href,                     // where it opens: the same moment its card opens
            now }] }                  // in the run's order
```

**The screen's own actions** a concept may call from what it draws: `retakeScreen.expected(journey,
button)` accepts one test's difference as expected, as that test's own page does. Nothing else is
added: everything else a concept draws opens a test's `href`, or is the screen's own control.

**It may** build its own view from that state: its own elements, cards, a big monitor, a timeline,
a chart; and hide the screen's own run of cards when it draws a working equivalent. **It may not**
change data, or lose a control. Every one still exists and works: the card's next move, Watch it,
Show me, the send countdown and Undo, the test-space question, the agent rows, each test's link to
its moment, Not run, what was spotted with Fix all, Earlier runs, the share box, the header.
Whatever it draws for a test (a card, a point, a clip) carries `data-journey="<name>"` and opens
`href`, exactly as the test's card does. **Motion** only when it says something true that is
changing; reduced motion respected.

**Hook points**, stable to target:

- On `html`: `data-concept="<id>"`; `data-run` = `working` (a run is going), `done` or `none`;
  `data-result` = `broke`, `different`, `passed` or `none`.
- `data-part` on the screen's parts: `screen`, `share`, `side`, `headline`, `status`, `progress`
  (the bar while a run goes), `marks` (one `<i data-status>` per test), `card`, `main`, `agent`,
  `run`, `spotted`, `earlier`.
- Each test's card: `a.tcard[data-journey][data-status]` (`unchanged`, `changed`, `failed`,
  `skipped`, `none`), with `data-video` and `data-moment`, `.now` on the one being checked; its
  picture in `.tframe`, then `.tbody`: `.tt` (its name), `.tab` (what it checks), `.tmeta` (how it
  went, how long, how many steps). The card's controls keep their ids: `#move`, `#showme`, `#said`, `#more`;
  the header's `#hshare`, `#hsessions`, `#hact`, `#proj`.

**The check every concept passes**, after the last run and while a run is going:
`RETAKE_UI=http://127.0.0.1:9 RETAKE_MODEL=none ./node_modules/.bin/tsx --test test/prototype-concepts.test.ts`
(`CONCEPT=<id>` for one; `PROTOTYPE=prototype/<file>.json` for another round). Every control
there, visible and pressable; each test openable from something visible carrying its
`data-journey`, linking to its moment; Tell your agent and a test's link doing what they do; nothing
over Retake's bar or stepper, and nothing of the screen under the stepper at a laptop's width;
nothing scrolling sideways at 1440 or 390; switching to it and back keeping the place; its page
throwing nothing; its stylesheet scoped. **The working moment, live:**
`PORT=<port> WORKING=1 node scripts/prototype-sample.mjs` runs Larkspur's journeys again and again
in that sample's own window.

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
