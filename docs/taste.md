# Retake Taste: taste memory, put to work

Status: first version, 29 Dec 2026. An edge of Retake (`src/ext/taste-*.ts`), not its core.

**In one sentence:** a screen an AI made, reshaped to the person's taste, and one number that
says whether that helps.

Taste memory is `taste.md`: what the person called good and bad, in their words, written by
Retake from their Prototype picks and notes (`docs/prototype.md`), never by hand. AI already
makes screens that are fine. The taste agent makes them the person's.

## Shape: `retake taste shape <file.html|url>`, MCP `taste_shape`

- Reads the workspace's `taste.md` and its design rules (`watch/<project>/design.md`, else
  `watch/design.md`: the file `watch spot` reads). Rules under "Not yet decided" are never applied.
- Pictures the screen at 1440 wide, gives the picture and its HTML to the person's own
  signed-in `claude` (`claude -p --output-format json --model opus`, isolated from their own agent
  instructions, so only the taste and the rules shape it). Never the API, never a key.
- Writes the shaped screen next to the input (`x.html` → `x.shaped.html`; a live address →
  `outputs/taste/<name>.shaped.html`), the two pictures in `outputs/taste/<name>/`, and lists what
  changed, each change with the line it came from, quoted. A quote that is not in either file,
  word for word, is shown as "from no line of yours": nothing is credited to the person that
  they did not write.
- A shaped screen that comes out blank, loses every control or most of its content, throws in its
  script, or cuts off or newly wraps a text that showed whole on one line before (measured against
  the same words on the screen before) is asked for again with what was wrong, up to three tries,
  then refused.
- Agents run it before showing the person a screen. The result is a candidate, never applied to
  their code by itself.

## Score: `retake taste score`

The one way to see whether shaping helps.

- **The bench**: eight everyday screens people ask AI for, one line each (`src/ext/taste-bench.ts`):
  sign-in, settings, booking a table, a shop dashboard, an empty notes app, pricing, an address
  form with errors, a support inbox. Generic, no real names.
- **The plain screens** are made once by the same model with no taste, kept in
  `outputs/taste-score/plain/<id>.html`, and never made again, so from round to round only the
  shaping changes. Changing a brief means a new id.
- **Each round** shapes all eight with `taste.md` as it is now and pictures both at 1440 wide,
  whole (up to 6000 tall, the same for both) and at 2×, so small text stays sharp. The model reads
  a 1× picture.
- **The pick page** (the command serves it, on port 4371 by default, and opens it): one pair at a
  time, two pictures side by side, unlabelled, sides random, each whole across its half and
  scrolling together; a press on a picture brings both to real size at that spot (and back),
  so small text can be read; it is never a pick. The two **Keep this one** buttons sit pinned at the
  foot, each under its own picture. The only question is "Which would you keep?" Only a Keep
  button picks; a click on a picture never does. When the plain one wins, the heading becomes one
  optional line: "Why? (optional)". On a phone the page says it is best on a laptop: these are
  laptop screens, and judging them needs both side by side. At the end, one sentence: "Shaped with your taste: kept 6 of 8. Last
  round: 4 of 8." (the first round has no last), then **See which was which**: each pair labelled,
  what was kept, the why line, and what shaping changed with its quotes. **Shape round N** starts
  the next round from the page; no terminal step.
- **Saved per round** in `outputs/taste-score/<n>/`: `round.json` (when, the `taste.md` hash it was
  shaped with, each pair's sides as they fell, what changed and from which line, any screen that
  could not be shaped) and `picks.json` (each pick, the side it was on, the why lines). A pick is
  final.
- **The loop**: a why line goes into `taste.md` in the person's words, whole
  (`scoreWhyEntry`, the same quoting as a note), so the next round is shaped with it. A loss
  teaches the next round. An empty why writes nothing.

## Not in it

No settings, no charts, no history page. One sentence per round is the result.
