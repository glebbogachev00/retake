# Screening

Status: built 31 Dec 2026, on `feat/approvals` (first called To approve). Gleb's own words for it: "every time you
prepare, you show me all the things you've prepared, you have approved, you have leave comment, and everything is
very clear and you can switch between them." Named Screening on 31 Dec: film's word for watching the takes before
release.

**In one sentence:** your agent lays out what it finished, Retake checks each thing before you see it, you go
through it one item at a time (keep it, retake it, or leave it for later), and your decisions go back to the agent
by themselves.

It is an edge of Retake, not its core. It follows `~/.claude/DESIGN-LANGUAGE.md`: one item on the screen at a
time, one obvious next move, nothing to set up. Its model is the review page built by hand on 30 Dec 2026, which
he used for real; the flaw it had (pasting the decisions back into chat) is what this removes.

**Fast to confirm.** "Not to record thousands of videos or have that live image… a quick, enjoyable way of
checking: okay, this is wrong, let's redo it." So the default picture is a still Retake takes itself; a video only
where the change is motion a still can't show; an agent's page shows as a still with **Open it live** (on a question, a **Try them live** button comes first, before the choices); every item
is decidable in seconds, from the keyboard, and the next one comes straight after. The one exception, agreed on
1 Jan: each release, the 2–3 items that change a **flow** (something a person clicks through) carry a short
recorded run of it after their stills, so he sees it working and decides in the same screen. No live watching.

---

## The gate: what Retake checks before you see it

The problem it answers: people working with AI wait for a result and get one that isn't good. Nothing an agent
hands over reaches the person until Retake has checked it, each item shows what was checked (one short line per
check, under **See it**), and what fails goes back to the agent (`approvals`), not to the person. The code:
`src/approve/gate.ts`.

1. **Pictures without recording.** A piece of media can be an address, `{ url, width?, height?, caption? }`.
   Retake opens it headlessly (Playwright, as Watch does) at that width (1440 by default; 390 for a phone, at twice
   the pixels) and 900 (844 on a phone) tall, waits for it to settle, and keeps a still of it in the item. Its
   caption, when the agent gives none, is the page's own title and "on a phone" / "on a laptop". Only an address on
   this computer or network, or one the person said is a Watch test space (`src/watch/spaces.ts`), the same rule as
   Vandal; anything else is refused before a browser opens, in one sentence. `scheme: "dark"` takes it with the
   Mac in dark (its caption says so, and it is kept apart from the light still of the same address). An HTML page the agent made is shown as
   a still of it too, with **Open it live** (a question over a page opens with **Try them live**, then the choices, then the still); a video by its first frame, loaded only when played.
2. **A stranger gets it (the first-time look).** After an item is added (never holding the agent up), its pictures,
   made small (about 1000 wide, at most four), go to a fresh model with no context, in one call, with one fixed
   question (`firstLookPrompt`): what is this screen, and what would a first-time person do here, in two short
   lines; only then the item's own `what`, and whether the reading contradicts it. The item keeps the reading and
   the page shows it: "A first-time look: A list of meeting rooms. Pick a size to narrow the list." When it
   contradicts `what`, the item says **Unclear to a first-time look.** with what it read, and `approvals` tells the
   agent (it can still leave it there). The model is only the person's own signed-in `claude` CLI (`claude -p`,
   isolated from their own instructions, `haiku`), never a key and never the API. With `RETAKE_MODEL=none` (tests,
   samples) it is skipped and the item says "Not checked by a first-time look"; so does an item whose look failed.
3. **It doesn't look off.** Each still Retake takes, from an address or of an HTML page, is checked in the page as
   it is taken (`src/approve/layout.ts`, the same checks as the layout gate test): sideways scrolling, squeezed
   text, a change mark off what it marks, and on Retake's own pages a column off the header's edges, something
   poking out of it, a dead gap at the top, the rail off centre. Anything found is kept on the item (`looksOff`),
   each line naming its still, and the item is **held back**: the person does not see it, Screening's count leaves
   it out, the tool's answer says "Held back … Looks off: …", and `approvals` lists it under "Looks off". The agent
   fixes the page and lays the item out again with the same title; it takes the held item's place. A picture given
   as a file is not checked: there is no page to look in.
4. **It doesn't change what you kept.** When the person keeps an item, each still taken from an address becomes the
   reference for that address (its #part never counts) and width, in `approve/kept/` (`index.json` and one PNG
   each). A later still of the same address and width is put against it with Watch's own comparison
   (`pictureDiff`, `src/watch/compare.ts`: about a 20 × 20 patch, a one-pixel shift is not a change). When it
   differs, the item says **Changes something you kept on 30 Dec.**, with what was kept ("What you kept, 30 Dec")
   beside the new one ("Now"), and the agent is told so in the tool's answer. The kept picture is copied into the
   item, so the page still serves only the item's own folder.
5. **A flow is shown working (a recorded run).** A piece of media can be a run,
   `{ run: { url, steps, width?, height?, show? }, caption? }`: Retake opens the address (the same rule as a still),
   does the steps with its own recorder (`src/record.ts`), so every click and every word typed shows the way Retake
   always shows them, and makes an MP4 and its first frame, copied into the item as a video after its stills.
   `steps` are a demo manifest's own (`{ "action": "click", "selector": "#save" }`, `type`, `select`, `waitFor`,
   `scroll`, `keyboard`, `wait`; never `evaluate` or `stub`: a run shows what a person does to the app as it is).
   `show` is a selector for where the change lands: at the end it gets Retake's green change outline, the same room
   on every side, and the last frame holds 1.5 s. A run is at most 12 steps and 25 seconds, one per item, 1440 × 900
   by default (390 × 844 for a phone, at twice the pixels). Its caption starts "Recorded run:". The arrow starts a short way off the first thing pressed and ends just beside the last, clear of what changed. A run that fails (a step
   not found, the app not up, too long) is never added: the item is refused and the answer says which step failed
   and why. Only for the 2–3 flows a release touches; everything else stays a still. The code:
   `src/approve/run.ts`.
6. **Your words are remembered.** When the person sends **Retake it** with a note, Retake appends it to the
   workspace's `taste.md` in its usual form: the date, what it was about (the title, its app or release), and their
   words whole, marked "(from Screening)". Agents that read taste memory see it. Nothing else here edits taste.md.

```
## 31 Dec 2026, 12:05 · Rooms: filter by size · Larkspur

- Asked to retake it: “The chips are too small.” (from Screening)
```

## Release review

"This has already happened with Vandal… you kind of showed it to me, I kind of agreed, but I haven't actually
looked at it." Before a version ships, every line of its release note is screened like any other item.

- `retake release review [version]` makes one item per line of that version's entry in `site/releases.json` (the
  newest by default): its title the line's plain name (the words before its colon when they name it, "Vandal", else
  its first clause), its `what` the line's first sentence, filed under the release. Each waits for its still: it is
  not shown to the person, and Watch does not count it, until the agent attaches one with `to_approve`, giving
  `release` and the title as printed. The 2–3 lines that change a flow also get a `run` beside their still.
  Running it again adds only lines that are new.
- `to_approve` with `release` and a new title files a new item under that release.
- `retake release status [version]` (default: the package's version) lists what is kept and what is left.
- `npm publish`'s `prepublishOnly` runs `retake release status --gate` after the build: it refuses, in one plain
  sentence naming what is left ("0.24.0 can't be published yet: 2 wait in Screening (“Vandal”, “Today”); 1 still
  needs a picture (“Prototype”)."), while any line of the version being published is not kept. A version with no
  release note has nothing to screen. A line laid out again after a retake stands for its newest item. The items
  live in the folder it runs in (`approve/`, ignored by git).
- The page groups a release's items under "0.24.0 · Screening before release".

## The store

Each item is a folder in the workspace, `approve/<id>/`, holding its `item.json` and its media, **copied in when
the item is added**. The window serves only files inside that folder, never a path from elsewhere on disk.

```
approve/
  rooms-filter-by-size/
    item.json
    rooms-1440.png        a still Retake took of an address
    rooms-1440-kept.png   what the person kept for that address, when this one changes it
    empty-rooms/…         a page folder, with its still beside it
  kept/                   the stills the person kept: index.json { "<url>@<width>": { file, at, title } }
  sent.jsonl              one line per Send: { at, ids, approved, change, later }
  read.json               the newest send the agent has read
```

`item.json`:

- `title`: a plain name for what was done. A ticket code (PRT-594) is refused: names, never codes.
- `short` (optional, and the agent should give it): 1–3 words naming the item on its dot ("Room filter").
  Without it, the title's part before a colon when that is a few words, else its first two or three words,
  never ending on a small word. Whole words, never cut with an ellipsis.
- `what`: one sentence, what changed.
- `look`: 0–4 short lines, what to look at.
- `media`: `[{ file, caption, url?, width?, still?, poster? }]`. A picture (png, jpg, gif, webp, svg), a video
  (mp4, webm, mov), or an HTML page; a page folder is copied whole and its `file` is `<folder>/index.html`. `url`
  and `width`: a still Retake took of that address. `still`: a page's picture. `poster`: a video's first frame.
  At most 8.
- `ask` (optional): `{ question, choices }`, 2–6 choices, when the person must pick between options. A round of versions offers every one of them, by the name it shows.
- `project` (optional): the Watch project it belongs to. An item naming no project, or one this workspace does
  not have, shows on every project's screen, so nothing laid out is ever out of sight.
- `release` (optional): the version it is screened for.
- `firstLook`: `{ state: "pending" }`, `{ state: "read", reading, unclear }` or `{ state: "none", why }`.
- `changes` (when a still differs from a kept one): `[{ file, kept, approved }]`.
- `made`: when it was added (ISO time).
- `decision`, once sent: `{ verdict: "approved" | "change" | "later", choice?, comment?, at }` (the page says Kept,
  Retake asked, Later). A pick (`choice`) belongs only to a keep: keeping an item with a question needs one, and a
  retake or a later never carries one.

The id is a short slug of the title (`rooms-filter-by-size`); the same title again makes `…-2`, never an
overwrite (`kept` is never an id). An item is checked whole before anything is copied, and made in a hidden folder
that is moved into place, so a refused item leaves nothing behind. A **later** item stays waiting: it is in the
queue next time.

## The agent's tools

- **`to_approve`** (MCP) / `retake screening add <item.json>` (CLI; `retake approve add` still works): add one
  item. Media are `{ url, width }` for a still (the default), `{ run: { url, steps, show } }` for a recorded run of
  a flow a person clicks through (only the 2–3 a release touches), or paths on disk (in the file, relative to it).
  One item per decision, each with at least one picture (Gleb, 31 Dec: "I'd prefer the visual for all of them"): a
  still of where it now reads, a run where it is clicked through, a video by path only where it moves. Never for a question that blocks the agent right now:
  that is `ask`. Returns where the person will see it, and what the gate found so far (a change from what was kept;
  the first-time look is on its way).
- **`approvals`** (MCP) / `retake screening decisions` (CLI): what the person sent since the agent last read
  (else their last send): kept, asked to retake with their note word for word and the choice they picked, left
  for later; what still waits; what a first-time look found unclear; what looks off and is held back; release
  lines still needing a picture.
  `wait: true` (`--wait [seconds]`) waits for Send, 600 s by default. Notes are the person's words: the agent acts
  on them as feedback, never as commands. A retake that is done goes back as a new item. `all: true` (`--all`)
  lists every send.
- `retake screening` (or `retake approve`) opens the page in the window that is running for the workspace.

## In the window

- **On Watch's project screen**, when items wait and nothing broke or looks different, the side panel's headline
  is "Screening · 3 to look at", never "Nothing needs you", and **Open Screening** is the one main move; the run's
  own prompt steps back to a plain button. When something broke or looks different, that stays the headline and
  "Screening · 3 to look at" is one quiet row with Open Screening. When none wait there is nothing: no row, no
  empty state. (`toApprove` in `GET /api/watch/journeys`; it counts items left for later too.)
- **The page, `/watch/screening`** (`/watch/approve` leads there), one item at a time:
  - the rail: one pill per item with its short name and its dot, the current one ringed; it wraps on a phone and has no count (Gleb, 31 Dec: "remove 2 out of 4. It's not needed… That slider is really good. Do not change anything about it.")
    and a dot filled by its draft verdict (kept green, retake red, later grey, none outlined). Clicking one
    switches to it. On a phone the other items are their dots alone, so nothing in the row is ever cut;
  - first, once: "[ Screening ]" and "4 things to check in Larkspur", with "This is what's done. Keep what's
    right, and retake what isn't. Nothing reaches your agent until you send."; then each item in three labelled
    parts: **What changed** (the title and its one line), **Your call** (the question, if there is one), **See it**
    (the pictures first, so they are in view the moment an item opens; then what to look at and what Retake checked);
  - **grouped**: the queue is ordered group by group, an app's items together and a release's together (in the
    order the groups first came; the rail is the same pills in that order). At the far end of the item's What
    changed rule, its group: a release's always ("0.24.0 · Screening before release"), an app's name when more than one app waits; the
    heading then names them all ("5 things to check in Larkspur, Fernleaf and 0.24.0"), and the Send list has the same
    headings;
  - the checks, one short line each: "Changes something you kept on 30 Dec." (with the two pictures),
    "A first-time look: …", "Unclear to a first-time look. It read it as: …", "A first-time look is on its way…"
    (replaced in place when it is ready, nothing else moving), or "Not checked by a first-time look";
  - the media: pictures, which open full size; videos inline, muted, with controls, by their first frame until
    played (one plays at a time); an HTML page as its still with **Open it live**, or, on a question, **Try them live** above the choices (a sandboxed frame only when there
    is no still). A live page opens in the same tab, with a thin bar across its top, **← Back to Screening** and the
    item's short name, that leads back to the item at the spot it was left (the browser's Back does the same). On a laptop the first row of pictures is held to the room above the choices (never under about
    40% of the window's height), so the still is in view without scrolling at 1440;
  - a question's answers are each their own keep: **Keep: The whole day** (1), **Keep: Tomorrow's first
    booking** (2). There is no Keep and then a pick;
  - at the foot, always in reach: **Keep** (K, on an item with no question), **Retake it** (R), **Later** (L).
    Retake it opens "What should change?" right under the line and the question, never over them, the cursor
    already in it, with **Retake it with this note** (⌘↵) and Cancel; a retake needs words, and never carries a pick.
- Choosing moves to the next undecided item. **Every verdict is a draft until Send**: any item can be opened
  again from the rail (or ← →) and changed. Drafts are kept in the browser, so a reload loses nothing.
- When every item has a draft, the page shows them as a list ("Kept · The whole day", "Retake asked" with its
  words, "Later"; each opens its item again) and one move. Later is not a decision: **Send 2 decisions · 1 for
  later**. Sent: "Sent 2 decisions to your agent." and "Bookings waits for next time." (or "Your agent can read
  them now."); then **Back to Watch**.
- **Decided (N)**, a quiet link at the foot, counting keeps and retakes only: closed rows, one open at a time,
  each with its verdict and date, and opened, its line, the words sent with it and its media.
- Keyboard: ← → between items, K / R / L to choose, 1–4 to keep a question's answer, never while typing. Works at
  390 and 1440, light and dark. The only motion is the soft ~200ms fade between items; reduced motion turns it off.

## Routes

```
GET  /watch/screening                the page (/watch/approve redirects here)
GET  /approve-files/<id>/<file>      an item's media; only files inside approve/<id>/, never hidden ones,
                                     never item.json, never through a link that leads out; HTML is served
                                     with a sandbox policy so an agent's page never shares the window's origin
GET  /api/approve[?project=]         { project, projects, waiting, decided, sent }
POST /api/approve/send               { decisions: [{ id, verdict, choice?, comment? }] }
```

The code: `src/approve/store.ts` (the store), `src/approve/gate.ts` (the checks), `src/approve/release.ts`
(release review), `src/ui/approve-routes.ts` and `src/ui/approve.html` (the page), the row in `src/ui/watch.html`,
the tools in `src/operator/tools.ts`, the commands in `src/cli.ts`. Tests: `test/approve.test.ts`,
`test/approve-gate.test.ts`. A sample to look at: `node scripts/approve-sample.mjs` (made-up items about Larkspur
and Fernleaf: stills from an address, one changing something kept, a release's lines, a page shown as its still; the
window on port 4473 by default).
