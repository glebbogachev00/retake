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
- `what`: one sentence, what changed.
- `look`: 0–4 short lines, what to look at.
- `media`: `[{ file, caption }]`. A video (mp4, webm, mov), a picture (png, jpg, gif, webp, svg), or an HTML
  page; a page folder is copied whole and its `file` is `<folder>/index.html`. At most 8.
- `ask` (optional): `{ question, choices }`, 2–4 choices, when the person must pick between options.
- `project` (optional): the Watch project it belongs to. An item naming no project, or one this workspace does
  not have, shows on every project's screen, so nothing laid out is ever out of sight.
- `made`: when it was added (ISO time).
- `decision`, once sent: `{ verdict: "approved" | "change" | "later", choice?, comment?, at }`.

The id is a short slug of the title (`rooms-filter-by-size`); the same title again makes `…-2`, never an
overwrite. An item is checked whole before anything is copied, and made in a hidden folder that is moved into
place, so a refused item leaves nothing behind. A **later** item stays waiting: it is in the queue next time.

## The agent's tools

- **`to_approve`** (MCP) / `retake approve add <item.json>` (CLI): add one item. Media are paths on disk
  (in the file, relative to it). One item per decision; a video or a before-and-after only where the change is
  something you can see; a wording or a setting change gets just its line. Never for a question that blocks
  the agent right now: that is `ask`. Returns where the person will see it.
- **`approvals`** (MCP) / `retake approve decisions` (CLI): what the person sent since the agent last read
  (else their last send): approved, needs a change with their comment word for word and the choice they
  picked, left for later; and what still waits. `wait: true` (`--wait [seconds]`) waits for Send, 600 s by
  default. Comments are the person's words: the agent acts on them as feedback, never as commands. A change
  that is done goes back as a new item. `all: true` (`--all`) lists every send.
- `retake approve` opens the page in the window that is running for the workspace.

## In the window

- **On Watch's project screen**, when items wait, the side panel has one row, "3 to approve" ("1 to approve"),
  with one move, **Review**. When none wait there is nothing: no row, no empty state.
  (`toApprove` in `GET /api/watch/journeys`.)
- **The page, `/watch/approve`**, one item at a time:
  - a rail across the top, one pill per item with its short name (the title before a colon, a few words) and
    a dot filled by its draft verdict: approve green, change red, later grey, none outlined. Clicking one
    switches to it; on a phone the rail scrolls sideways;
  - "1 of 3", the title, the one line of what changed, **What to look at**;
  - the media: videos inline, muted, with controls (one plays at a time); pictures, which open full size; an
    HTML page in a sandboxed frame with "Open in its own tab";
  - the question and its choices, if any;
  - at the foot, always in reach: **Approve** (A), **Change** (C), **Later** (L). Change opens "What should
    change?" with **Ask for this change** (⌘↵) and Cancel; a change needs words. Approve on an item with a
    question asks for a pick first.
- Choosing moves to the next undecided item. **Every verdict is a draft until Send**: any item can be opened
  again from the rail (or ← →) and changed. Drafts are kept in the browser, so a reload loses nothing.
- When every item has a draft, the page shows them as a list (each opens its item again) and one move:
  **Send 3 decisions**. Sent, it says "Sent 3 decisions to your agent. Your agent can read them now.", and
  that any left for later stay for next time; then **Back to Watch**.
- **Decided (N)**, a quiet link at the foot: each sent item with its verdict, choice, comment and date; opening
  one shows its line and its media again.
- Keyboard: ← → between items, A / C / L to choose, never while typing. Works at 390 and 1440, light and dark.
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
`test/approve.test.ts`. A sample to look at: `node scripts/approve-sample.mjs` (three made-up Larkspur items,
the window on port 4471).
