# To approve

Status: built 31 Dec 2026, on `feat/approvals`. Gleb's own words for it: "every time you prepare, you show me
all the things you've prepared, you have approved, you have leave comment, and everything is very clear and
you can switch between them."

**In one sentence:** your agent lays out what it finished, you go through it one item at a time (approve, ask
for a change, or leave it for later), and your decisions go back to the agent by themselves.

It is an edge of Retake, not its core. It follows `~/.claude/DESIGN-LANGUAGE.md`: one item on the screen at a
time, one obvious next move, nothing to set up. Its model is the review page built by hand on 30 Dec 2026, which
he used for real; the flaw it had (pasting the decisions back into chat) is what this removes.

---

## The store

Each item is a folder in the workspace, `approve/<id>/`, holding its `item.json` and its media, **copied in when
the item is added**. The window serves only files inside that folder, never a path from elsewhere on disk.

```
approve/
  rooms-filter-by-size/
    item.json
    rooms-filter.mp4
    rooms-phone.png
  sent.jsonl      one line per Send: { at, ids, approved, change, later }
  read.json       the newest send the agent has read
```

`item.json`:

- `title`: a plain name for what was done. A ticket code (PRT-594) is refused: names, never codes.
- `short` (optional, and the agent should give it): 1–3 words naming the item on its dot ("Room filter").
  Without it, the title's part before a colon when that is a few words, else its first two or three words,
  never ending on a small word. Whole words, never cut with an ellipsis.
- `what`: one sentence, what changed.
- `look`: 0–4 short lines, what to look at.
- `media`: `[{ file, caption }]`. A video (mp4, webm, mov), a picture (png, jpg, gif, webp, svg), or an HTML
  page; a page folder is copied whole and its `file` is `<folder>/index.html`. At most 8.
- `ask` (optional): `{ question, choices }`, 2–4 choices, when the person must pick between options.
- `project` (optional): the Watch project it belongs to. An item naming no project, or one this workspace does
  not have, shows on every project's screen, so nothing laid out is ever out of sight.
- `made`: when it was added (ISO time).
- `decision`, once sent: `{ verdict: "approved" | "change" | "later", choice?, comment?, at }`. A pick (`choice`)
  belongs only to an approval: approving an item with a question needs one, and a change or a later never
  carries one.

The id is a short slug of the title (`rooms-filter-by-size`); the same title again makes `…-2`, never an
overwrite. An item is checked whole before anything is copied, and made in a hidden folder that is moved into
place, so a refused item leaves nothing behind. A **later** item stays waiting: it is in the queue next time.

## The agent's tools

- **`to_approve`** (MCP) / `retake approve add <item.json>` (CLI): add one item. Media are paths on disk
  (in the file, relative to it). One item per decision, each with at least one picture (Gleb, 31 Dec: "I'd prefer the visual
  for all of them"): a video or a before-and-after where it moves, otherwise a screenshot of where it now reads. Never for a question that blocks
  the agent right now: that is `ask`. Returns where the person will see it.
- **`approvals`** (MCP) / `retake approve decisions` (CLI): what the person sent since the agent last read
  (else their last send): approved, needs a change with their comment word for word and the choice they
  picked, left for later; and what still waits. `wait: true` (`--wait [seconds]`) waits for Send, 600 s by
  default. Comments are the person's words: the agent acts on them as feedback, never as commands. A change
  that is done goes back as a new item. `all: true` (`--all`) lists every send.
- `retake approve` opens the page in the window that is running for the workspace.

## In the window

- **On Watch's project screen**, when items wait and nothing broke or looks different, the side panel's headline
  is "3 to approve" ("1 to approve"), never "Nothing needs you", and **Review** is the one main move; the
  run's own prompt steps back to a plain button. When something broke or looks different, that stays the
  headline and "3 to approve" is one quiet row with Review. When none wait there is nothing: no row, no empty
  state. (`toApprove` in `GET /api/watch/journeys`; it counts items left for later too.)
- **The page, `/watch/approve`**, one item at a time:
  - the rail: one pill per item with its short name and its dot, the current one ringed; it wraps on a phone and has no count (Gleb, 31 Dec: "remove 2 out of 4. It's not needed… That slider is really good. Do not change anything about it.")
    and a dot filled by its draft verdict (approve green, change red, later grey, none outlined). Clicking one
    switches to it. On a phone the other items are their dots alone, so nothing in the row is ever cut;
  - first, once: "To approve" and "4 things to check in Larkspur", with one line on what to do; then each item in three labelled parts: **What changed** (the title and its one line), **Your call** (the question, if there is one), **See it** (what to look at, then the media);
  - the media: videos inline, muted, with controls (one plays at a time); pictures, which open full size; an
    HTML page in a sandboxed frame with "Open in its own tab";
  - a question's answers are each their own approve move: **Approve: The whole day** (1),
    **Approve: Tomorrow's first booking** (2). There is no Approve and then a pick;
  - at the foot, always in reach: **Approve** (A, on an item with no question), **Change** (C), **Later** (L).
    Change opens "What should change?" right under the line and the question, never over them, with
    **Ask for this change** (⌘↵) and Cancel; a change needs words, and never carries a pick.
- Choosing moves to the next undecided item. **Every verdict is a draft until Send**: any item can be opened
  again from the rail (or ← →) and changed. Drafts are kept in the browser, so a reload loses nothing.
- When every item has a draft, the page shows them as a list ("Approved · The whole day", "Change requested"
  with its words, "Later"; each opens its item again) and one move. Later is not a decision: **Send 2
  decisions · 1 for later**. Sent: "Sent 2 decisions to your agent." and "Bookings waits for next time."
  (or "Your agent can read them now."); then **Back to Watch**.
- **Decided (N)**, a quiet link at the foot, counting approvals and changes only: closed rows, one open at a
  time, each with its verdict and date, and opened, its line, the words sent with it and its media.
- Keyboard: ← → between items, A / C / L to choose, 1–4 to approve a question's answer, never while typing. Works at 390 and 1440, light and dark.
  The only motion is the soft ~200ms fade between items; reduced motion turns it off.

## Routes

```
GET  /watch/approve                  the page
GET  /approve-files/<id>/<file>      an item's media; only files inside approve/<id>/, never hidden ones,
                                     never item.json, never through a link that leads out; HTML is served
                                     with a sandbox policy so an agent's page never shares the window's origin
GET  /api/approve[?project=]         { project, projects, waiting, decided, sent }
POST /api/approve/send               { decisions: [{ id, verdict, choice?, comment? }] }
```

The code: `src/approve/store.ts` (the store), `src/ui/approve-routes.ts` and `src/ui/approve.html` (the page),
the row in `src/ui/watch.html`, the tools in `src/operator/tools.ts`, the commands in `src/cli.ts`. Tests:
`test/approve.test.ts`. A sample to look at: `node scripts/approve-sample.mjs` (four made-up Larkspur items, one
an HTML page, the window on port 4471).
