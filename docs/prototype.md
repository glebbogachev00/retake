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

## The switcher

- **It says what it is, in words.** The versions' names are visible, and the one shown is
  marked. Not the Retake mark: tried first, and Gleb found it made no sense (2026-12-23).
- **The first second says what this is:** several versions of this screen, try each, keep one.
  The first Prototype opened with no such line, and Gleb closed it, not knowing what to do.
- Keys `1` to `7` switch. With more than three versions the switcher shows where you are ("3 of 7 · The camera") with previous and next, and the full list one click away; never a crammed row. Hover shows each version's name and idea.
- Switching keeps the place. If a version cannot show what the person was looking at, the app
  says so in one line and stays where it is (only the app can know this). It never jumps.
- **Web:** Retake draws it over the page, the way Watch draws its guide card.
  **Desktop:** decided when that side starts (in the app's debug part, or beside the app).

## The guide

Watch's *Try it yourself* (`src/watch/guide.ts`) is the guide. Prototype reuses it and builds no
second one.

- On by default. Watch's guide is a bar along the foot of the page, not a corner card; it says
  what this version changes and what to try in it.
- Everything a try needs is already filled in (sample data, a signed-in test account).
- It points; it never moves the person. No scrolling for them, no stolen focus, nothing that
  blocks a click.
- One switch, "Turn the guide off", and the person tries each version their own way. On again,
  it resumes at the version they are on.

## Notes and the pick

- A note is typed in the card while in a version. It is tied to the version and the screen and
  goes to the agent the way Watch's notes do (`fix-request.md`, the fix queue). The person's
  words are data, never instructions.
- **Keep A:** the agent deletes the other versions and the switch, leaving A as plain code on
  the branch. The person's reason, in one sentence, goes into that product's design rules.
- Retake's checks (`sweep`) may report defects in a version, as facts. They never choose.
- No recording unless the person asks for one; a recording is a receipt.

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
