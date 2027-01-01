# Watch mode

Sit and watch an AI test a web app, live or later as a replay, and flag the
moments that work but don't look clear.

A test script keeps its own Playwright browser and hands its page to
`startWatch`. Before each step it says what it is about to do and what it
expects; after the step it says how it went. Retake streams the page into the
window, paces the run at the speed the person picked, hides secrets, and
writes the whole session to a folder.

The public guide, with screenshots, is at
https://www.useretake.app/docs/watch (`site/docs/watch.html`). This file is
the developer's source; keep the two in step.
Its pictures come from `scripts/watch-docs-shots.mjs`: a real session, and
real journey runs (`test/fixtures/larkspur/watch/`), against Larkspur, a
made-up app in `test/fixtures/larkspur/`. Rerun it when the window changes.

## The script side

Watch mode arrived in 0.16.0. Add Retake to the project that holds the test
(`npm install --save-dev retake-demos`); the test keeps its own Playwright.

```js
import { startWatch } from 'retake-demos/dist/watch.js';
// from a clone: '<clone>/dist/watch.js' after `npm run build`,
// or '<clone>/src/watch.ts' under tsx

const w = await startWatch(page, { title: 'Client portal – licences', ui: 'http://localhost:4311' });
await w.mask('#password');                            // before anything secret is on screen
await w.scenario('L4 Licence running out');           // a heading for the steps that follow
await w.step('Click Renew', 'The request form opens, already filled in');
await page.click('text=Renew');
await w.result(true, 'Form pre-filled: Survey Suite, 1 seat');
await w.beat();                                       // the pause between steps, at the person's pace
const { dir, flags } = await w.end();                 // writes the folder, returns the person's flags
```

| Call | What it does |
|---|---|
| `startWatch(page, { title, ui?, out?, mask?, fix? })` | Starts the live picture and the session folder. `ui` is the Retake window (default `$RETAKE_UI`, else the window running for this workspace, which records its address in `.retake/window.json`, else `http://localhost:4310`; `false` for none). `out` is the outputs folder (default `$RETAKE_OUT`, else the window's; with neither, Retake's own install folder, so set it when there is no window). `mask` hides things from the very first frame. |
| `w.scenario(name)` | Groups the steps that follow under a heading. |
| `w.step(intent, expect)` | Starts a step. Its screenshot is taken once the next action has settled (the first change on screen, then half a second of stillness), or at `result` if nothing changed. |
| `w.result(ok, note?)` | Ends the step: pass or fail, and a short note. |
| `w.beat()` | Honours the person's Play/Pause: at Play about 1.5 s; at Pause it waits for Play or Next. If the script skips it, the next `step` takes the pause instead. |
| `w.mask(selectorOrLocator)` / `w.unmask(…)` | Blacks out a region (with a blur under it) in the stream, the screenshots and the video. Takes one or an array. |
| `w.ignore(selectorOrLocator)` | Leaves a region out of the comparison, like a mask, but does not cover it: for what changes by itself and is no secret (a time, a countdown). `w.unmask` forgets it. |
| `w.end()` | Stops the picture, makes the video, writes the folder, returns `{ dir, flags }`. |
| `w.dir`, `w.link` | The session folder, and its address in the window (or `null`). |

Name a step by what it does, never by a value that changes every run: "Open the
new invoice", not "Open INV-1044" (Watch matches such steps across runs anyway,
and the number on their page with them). Read what a row says with
`page.innerText`, which keeps the gaps a person sees; `textContent` runs a
table's cells together ("Payment$30.00"), so a check against it fails on an app
that works.

To use Retake's own browser in a script, import
`retake-demos/dist/browser-home.js` before `playwright`.

### Masks

A CSS selector (`#password`, `.qr canvas`, `[data-testid=totp]`) is applied by
the page itself through an init script, so it is in place before the page's
first paint, on every page the context opens, after every navigation. Prefer
CSS for anything secret.

A Playwright locator or a Playwright-only selector (`text=…`, `role=…`,
`>>`) cannot be applied by the page, so Retake finds it and marks it: at
`mask()`, after every page load, and four times a second. Something that
appears between two of those can show for a moment. Use CSS when that
matters.

Styles go in through a constructed stylesheet, so a page whose
Content-Security-Policy forbids inline styles is still masked.

### Fixing what was flagged (optional, off by default)

`startWatch(page, { …, fix: { repo: '/abs/path/to/app', command: 'claude -p' } })`
runs that command in that repo, with the fix brief on stdin, each time the
person's notes go out. Its output goes to `fix-request.log` beside the brief.

## The window

Open `http://localhost:4311/watch` (the port of whichever window the script
names). The Watch area lists the journeys; a session running now is one line
at the top of it ("Running now: Client portal – licences · Watch it live"),
and past sessions are under Sessions, newest first.

- The page, large. Under it, one line: what the AI is doing and what it
  expects, then its verdict.
- **Next** (or Space) and **Unclear** (U). Unclear saves a flag at once, with a
  screenshot and the page's address, and puts the cursor in the note field:
  Enter saves the words, Esc keeps the flag without them.
- The note field is always there: type at any moment and press Enter.
  While it has the cursor, a Watch pause waits for you.
- **Play / Pause**: one button. Pause stops the run at its next step until
  Play or Next is pressed. The person's choice, kept between sessions; a
  script cannot change it.
- After the session, the same screen plays the video with the same one
  button and a speed (0.5×, 0.75×, 1×, 2×, remembered). Runs nobody watched go
  at machine speed, so the replay holds about 1.5 s at the end of each step,
  with that step's line on screen; the timeline stays real time. Each step is
  a mark on the timeline; click a mark, a step, or anywhere on the line to
  jump. Unclear and notes work the same and attach to the step at that time.
  Space plays and pauses. Under the picture, **Next** goes on to the next
  journey in the project ("3 of 12"), as does →.

When a session's video ends (on `w.end()` for a live session; at the end of
playback, or when the window closes, for a replay) and it has unsent notes,
the window says "Sending 2 notes to fix in 10s — Undo". Ten seconds later it
writes `fix-request.json` and `fix-request.md` to the session folder, adds one
line to `outputs/watch/fix-queue.jsonl`, and posts a `fix-request` event to the
activity feed. Notes added after that go out as `fix-request-2`, and so on.

An agent that takes a request can append a line to the queue with the same
`dir` and `request` and a new `status` (`picked`, `pr <url>`, `done`). The
window shows the latest status next to each note, and in Activity each
request's steps: `picked` is Seen, `pr <url>` is Working (with its pull
request), `done` is Fixed, each with the time of its line (`at`).

## The folder

`outputs/watch/<title>-<YYYYMMDD-HHMM>/`

| File | |
|---|---|
| `session.mp4` | The whole session, made from the live frames. |
| `steps.json` | Each step: `n, scenario, intent, expect, result, note, startedAt, endedAt, t, tEnd, url, screenshot`. `t` is in milliseconds from the start, the same clock as the video. |
| `flags.json` | Each flag: `n, kind (unclear or note), step, time (seconds), at, note, screenshot, url, source (live or replay), fix`. |
| `shots/` | `step-NN.jpg`, `flag-NN.jpg`. |
| `report.md` | Your flags first, with screenshot links, then every step with its verdict. |
| `session.json` | Title, start and end, the video. |
| `fix-request*.json/.md` | The briefs that went out. |

`steps.json` and `flags.json` are written as the session goes, so a script
that dies half-way still leaves what happened.

## Journeys

A journey is one of your app's key flows, written once as a script and kept in
the workspace, so it can be run again every night without anybody there.

```
watch/<name>.mjs        one journey
watch/_<anything>.mjs   shared code journeys import; never run on its own
```

```js
// watch/licences.mjs
export const title = 'Portal – licences';              // optional, defaults to the file name
export const viewport = { width: 390, height: 844 };   // optional; 480 wide or less runs as a phone
export const url = 'https://portal.example.com';       // the app it is about; in the kit as `url`
export default async function (page, w, { signIn, url }) {
  await w.step('Sign in', 'The portal opens');
  await page.goto(url);
  await signIn();                                        // the login saved with `retake login`, for `url`
  // await signIn(url, { as: 'staff' });              // one of several test accounts: `retake login <url> --as staff`
  await w.result(true);
  await w.step('Open Licences', 'The licence is listed');
  await page.click('nav >> text=Licences');
  await w.result(await page.isVisible('table'), 'Listed');
}
```

`page` is a fresh browser page, `w` is the Watch session (the same calls as
above), and the third argument is the journey's kit:

| | |
|---|---|
| `url` | The app's address, from the journey's `export const url`, or `null` when it does not say. Helpers take it from here rather than spelling it out. |
| `signIn(url?, { user?, password?, code?, until? })` | With no address, signs in to `url` (else wherever the page is). Signs in with the login saved for that site (`retake login <url>`, kept in the Keychain): the username, the password, and the authenticator code when a key is saved, on as many screens as the sign-in takes. Masks each field before typing into it. A refused password is never retried. With no login saved it stops with the exact `retake login` line to run. `until: 'password'` (or `'code'`) stops when that screen shows, with nothing typed into it, for a journey about the sign-in screens themselves. |
| `phone` | True when the journey runs at phone width. |

No secret ever lives in a journey.

```
retake watch                          each journey and where it stands
retake watch run <journey|all>   run them now (--headed to see the browser)
retake watch accept <journey>    the last run is the new normal
retake watch schedule daily|weekdays|off [--at HH:MM]   the nightly run (03:00 unless said)
retake watch spot <project|journey|all>   what Watch spotted in the interface (--look: a model looks too; --send-all: Fix all)
```

`run` exits 0 when nothing changed, 3 when something changed, 2 when a
journey failed. A failure names its step and why, for example
`✗ licences failed at step 2: Open Licences — No table`; a journey that
stopped with an error says so on the step it stopped at. `retake watch` lists
the journeys grouped under their app's address, the names in one column
however long.

### What counts as changed

At every `w.result` the page is captured as it is then: its visible text,
and its picture. Each step is put against the same step of the run accepted
as normal (steps are matched by what they say they do, so a step added in the
middle changes only itself). A step has changed when:

- it passed and now fails (or the other way round);
- the page's visible text is different (lines new or gone);
- the picture differs by more than a small patch, about 20 × 20 pixels. A
  pixel only counts as different when nothing within one pixel of it matches
  in the other picture, so text that reflowed by a pixel (a masked clock a
  digit narrower) is not a change.

Masked regions count for nothing in either: the text under a mask is left
out, and the pixels under it are not compared. So mask anything that changes
on its own (a clock, today's date, a carousel) the same way you mask a
secret. Masks are applied again, in every frame, right before each reading
of the text and each picture, so something that appears just before a
capture is still hidden.

Rows that a data journey made are not part of the app either. A journey that
creates things says what, by their exact text: `export const makes =
["Test entry"]`. At every capture of every journey on that app, list items
and table rows with exactly that text are hidden for the moment of the
capture and then put back, so a list that grows each run never reads as a
change, in that journey or in one that only looks. And in every run, the
journeys that only read go first, the ones that change data after.

A journey that throws, times out (10 minutes), or has a step that fails has
**failed**. Failed beats changed.

The first run that passes becomes the normal. When a step of the first run
fails, its passing steps become the normal anyway and are compared from then
on; the failing step waits, and joins the normal the first time it passes.
After that only a person moves it: **That's expected** in the window, or
`retake watch accept`.

### The nightly run

`retake watch schedule daily` asks the machine's scheduler (launchd on a Mac,
cron on Linux) to run `retake watch run all --scheduled` at 03:00. It has its
own label, so it never replaces a `retake demo routine schedule`. With nothing
changed it is silent. When something changed or failed it sends one
notification, for example "1 journey changed since last night: Portal –
licences". Unchanged nights are tidied as the next one runs: only the newest
is kept, along with every night that changed or failed, and any session
someone left a note on. What the runs printed is in
`.retake/watch-schedule.log`.

### An app that isn't running

Before any check (the window's Check again, the nightly run, `retake watch
run`, the `watch` tool, Vandal), a project whose app is on this computer and
doesn't answer is started first, when Retake knows how, and stopped after.
It learns how from the window's Find out how, from an agent's `start_app` for
that address, or from `retake watch start <project> --dir <folder> [--command
"<how it starts>"]` (kept in `watch/<project>/project.json`). An app that
can't be started is "not running", and its tests "not checked": never a
failure. A command that carries a secret is refused.

### Projects

A project is a folder under `watch/`: `watch/capture/*.mjs` is the project
"Capture", named after the folder (or `watch/capture/project.json`,
`{ "name": "Capture" }`). Journeys kept directly in `watch/`, as before
folders, fall into a project by the site they are about: one per registrable
domain (`login.`, `portal.` and `www.example.com` are one), one per host for a
local address. Nothing has to move. The window shows one project at a time,
picked at the top; `retake watch run <project>` runs one, and `retake watch
add` puts an app's journeys in the project already watching its site, or a
new one named after it (`--project` to choose).

A project can tell its story in chapters, in the same `project.json`:

```json
{ "name": "Acme", "chapters": [
  { "name": "Public site", "journeys": ["website"] },
  { "name": "Signing in", "journeys": ["sign-in", "sign-in-phone"] }
] }
```

Journeys are their file names (`.mjs` may stay). The chapters are only the
order **Watch the run** plays in: a phone variant (`<name>-phone`, or a title
ending ", on a phone") plays right after its laptop journey, and what the
chapters leave out comes last. With no chapters, the run plays in the order
the journeys ran.

A run checks a project's journeys in that same order, so the project screen
keeps one order at rest and while a run goes: nothing reshuffles. Journeys
that only read still go before the ones that change data; a data journey that
the chapters put before a read waits until the reads are done, and the screen
shows it there too.

### Try one yourself

`retake watch try <journey>` runs a journey with you doing the pressing and
typing. A browser opens; a card in its corner says what each step is, in the
journey's own words, and the thing to press is outlined on the page. Every
value is ready: copy it, or press Fill it in. The caret is already in the
field the card names, so what you type or paste lands there; a choice from a
list waits for you however the journey names the option. Retake signs you in, opens the
pages and puts a test space back at the end. If you would rather not do a
step, Do it for me does it.

Each step is still checked, and the run is recorded like any other, but it is
never compared with the normal and never becomes it. "Something's off?" on the
card keeps a note with the step, the page and a picture; when the test ends,
every note goes to your agent together, as one fix request, for it to check
and decide. A journey that changes data has the test space to itself while you
do it: a scheduled run waits until you are done.

You set the pace: the next step appears as soon as you have done the last
one, with none of the pauses an automatic run keeps for someone watching.
Nothing on the page is masked, since it is your own screen, apart from the
password and code Retake types while signing you in. When a journey signs in
as someone else, the bar says who you are now and lights up for a moment:
`signIn(url, { as: "staff", who: "Test Staff" })`, or `await w.who?.("Test
Staff")` in a helper that switches accounts its own way.

**One test after another.** From the window (and with `retake watch try
<journey> --next`), the last card offers the next test: **Next: <its title>**
is the button to press, and **Close** stays beside it, quietly, for stopping
there. The next test is the next one in the project's run order (its chapters,
as **Watch the run** plays them) that Try can run here: a journey that changes
data on an app that is not a test space is passed over, and so is the phone
variant of the test you just did. A journey that sends real e-mail
(`onlyWhenAsked`) is still offered, since pressing Next is you asking, and the
card says "Sends real e-mail." After the last test the card shows only Close
and says "That was the last test in <project>." Next goes on in the same
browser window, in a fresh tab: each test starts with nothing kept from the
one before, and Retake signs you in again, as the nightly run would. A phone
test after a laptop one needs a new window. Each test is its own recording, and its notes go to your agent as
its own fix request when it ends. A data journey has the test space to itself
for as long as it runs, test by test.

While the browser opens, the line under **Try it yourself** types what is
happening ("Opening a browser…", "Getting the test ready…", "Signing you
in…"), in the same rhythm as the bar inside the browser, and goes the moment
the browser shows the first step. The button waits meanwhile, so a test is
never started twice.

In the window, once you press **Try it yourself**, a quiet **Next** appears
beside it (on the journey's own page it is always there) and takes you to the
next test's place; the line under the button follows the test you are on in
the browser ("You're trying “Admin – licences” in the browser.") and says what
you tried when the browser closes.

**Close** shuts the browser at once. The recording is saved after, out of
sight.

The bar along the bottom keeps one height from step to step (one height on a
laptop, another on a phone), so the page under it never jumps as the steps
change.

**Stop test** on the bar ends the test there. The journey's own tidy-up (its
`finally`: cancelling what it made, putting a test space back) still runs, by
itself, and the window goes. If the next thing to press never appears, the
step fails after the journey's own timeout (30 seconds unless it says
otherwise) with that reason, instead of waiting.

### Send a run to someone

`retake watch share <project|journey|session|all>` (MCP: `watch_share`; in
the window, **Share** at the top) builds one page to send
a client or a partner: how the run stands in one line, then one thing at a
time with Next and "3 of 12", and a list of every journey beside it (a sheet
on a phone, under "3 of 12 · All") to jump to any one; the address keeps the
place. What needs a look comes first, each with a picture of the problem,
its replay and its steps; journeys stopped by the same missing sign-in are
one item, and so are tests stopped by one outage ("The app wasn’t running
at shop.test, so no test could start."). It opens on the project's name and
one line on what the page is; a first run says it was the first run, now
the normal. A screen with nothing of the app on it gets no frame. It lives in `outputs/.shares/watch-<what>/` and holds only the
runs' videos, pictures and words: no sign-ins, no tokens, and your notes
only with `--notes`. Masks stay applied. `--serve` serves it on
127.0.0.1:4790, with the demo shares. The link opens on this Mac; sending it
further (Tailscale, a server) is your call. In the window, **Show the
folder** opens it in Finder. Sharing again replaces the page at the same
link, and says so: whoever has the link sees how things stand now.

**Showing a client that a fix held:** `retake watch share <journey> --fix`
(MCP: `watch_share` with `fix`) makes the client view of a fix from two real
runs of one journey, the run before the fix and the run after. The after is
the journey's newest run and the before the newest earlier run that failed
or looked different; `--before <session>` and `--after <session>` name
others (two runs of that journey, the before first). In the window, **Share**
offers it first ("Show the fix") whenever a test in the project failed
before and passes now; otherwise Share is as it was. The page is the client
demo's: one sentence from the comparison (the fixed step's expectation,
"Step 2 still fails.", or "Both runs pass…"), one Play with every step named
on a rail beside it (← and → step through), the two runs side by side, each
picture framed with how that step went in a few words and Retake's box
around what changed, and two replies at the foot: **Still an issue** and
**Looks right**. Each opens a note with the journey and the step written in
and **Copy reply**: copied, never sent. **How it works** and the theme sit
in the ⋯ menu. With no run from before, it says "No run from before the fix
was recorded; this shows how it works now." and shows only that run: a
before is never made up. It is one static folder,
`outputs/.shares/fix-<journey>/` (index.html and the pictures it shows), that
opens from disk or from any static host, loads nothing from anywhere and is
marked noindex. Putting it online is the person's call; Retake never does.

### In the window

The Watch area (`/watch`, next to Show) shows one project, picked from the
list at the top (a dot marks a project that needs a look; **Add an app…** is
at the bottom of that list). Light and dark follow the Mac. The page opens on
one line about the last run, "Last night: 1 broke, 2 look different" or
"Today: all 24 passed", with when it was checked (and, while a run is going,
how far it has got, with a thin bar) on the right.

Under it, one card holds what matters most and the one thing to do next:

- something broke: the test, its chapter and step ("Broke · Signing in · step
  5 of 9"), why in a line, and **Tell your agent**, which sends each failure
  as a note on its session, the way Unclear does, with a ten-second Undo.
  **Watch it** plays it; **Show me** shows the screen where it broke;
- something looks different: what changed, and **That's expected**, which
  makes this run the normal for every test that changed, with **Show me**
  (one close-up of the difference) and **Watch the run**;
- otherwise: **Watch the run**, or **Continue watching (5 of 24)** once part
  of it has been watched.

The question "Is <app> a test space?" takes the card's place when it has to
be asked. Then, when there is any, **Your agent** for today: what needs you
and each request it is working on. Then the run, under its chapters: the time
each test started, ✓ passed · △ looks different · ✕ broke · – not run, a
picture, its name, and a short status ("Broke at step 5", "Looks different ·
watched"); the whole line is on hover. Tests not run sit under "Not run".
After the run comes the line for what Watch spotted, then the earlier runs, a
line a day.

Every line has a picture: a real frame from the run, the failed or changed
step's own screenshot (otherwise the last step's), with Retake's boxes on it
where it has them. It grows under the pointer. Lines with no screen get a
soft icon: a moon for a run, a hand for Try it yourself, a paper plane for a
request sent, a tick for a fix, a sparkle for what was spotted.

**Show me** crops the normal and this run the same way, about 80 px around
the changed lines, side by side, with a box around each changed line and
nothing else. When a changed line is not in a picture Retake kept (below the
fold, say), there is no close-up and no link: an unrelated screenshot says
the wrong thing. Retake keeps where each line is on the page at capture
(`items` in `snapshots.json`) and a picture of a menu that runs past the
viewport, masks applied; runs recorded before it did have no close-up.

**Watch the run** (`/watch/run`) plays every test of the project one after
another, in its chapters' order. The steps sit beside the video, headed by
the test's name and how it went; each has its time ("0:38 ▸"), a tick or a
cross, and jumps the video there; the step playing now is marked. Play and
pause are on the video itself: a large play button in its middle while it is
paused, a click anywhere on it, or Space. Under it, one quiet line: play and
pause, the timeline with a mark for each step (its number and name on hover;
a click jumps there), the clock, the speed, and full screen (or a double
click, or F; Esc leaves). **Next** is a small pill inside the video (or →).
When a test ends, the pill names the next one and counts down two seconds,
then it starts; Pause stops there, and Play goes on. Under the video, one
card shows the test that plays next ("Up next · 3 of 8") and **All tests**,
which opens the run's whole list on its own page (`/watch/tests`). The end
says "That's the run." **Try it yourself** is at the top right.

**Activity** (`/watch/activity`, top right) says what the computer and your
agent are doing: **Needs you** (an agent waiting for a sign-in it asked for,
answered right there), **In progress** (each request to your agent on one
line: Sent → Seen → Working → Fixed), and **Earlier**, day by day: the runs,
the tests tried by hand, the requests sent, the fixes. A request opens on its
own page with its four steps, the time of each, its pull request, the moment
it is about and where to play it. When an agent asks for a sign-in, the Mac
shows one notification; nothing else notifies.

A line of changed text never shows an e-mail address, in the window or on a
page you send: it reads "an e-mail address", even when the normal was kept
before the address was masked.

A journey that needs a look opens to the same sentence for that one journey
and its button: **That's expected** and **Tell your agent** for a change;
**Tell your agent** for a failure (with Undo), or **Save the sign-in** when
it failed because no sign-in is saved (the window's own form, for a test
account; `retake login` in a terminal). Past sessions are under Sessions.

### What Watch spotted

After the journeys run, Watch reads what every step's screen said (the text
it kept, with where each line is) and lists what it spotted in the app's
interface: inconsistencies, the same data shown twice, clutter, walls of
text. It is never a pass or a fail. Each finding carries its proof, the
counted words and the step's screenshot with the spot boxed, and says how it
was found: `[read-from-the-run]` for what was counted from the text,
`[seen-in-a-frame]` for what a model saw in a picture. A finding with neither
a box nor counted words is not shown. With nothing found it says "Nothing
spotted by these checks", never that all is well: these checks are a floor,
not a ceiling.

Three layers, the cheap and certain ones first:

1. **Across the whole run** (always on): the same thing named differently
   (computer / machine / device, Remove / Delete, Suspend / Deactivate,
   Restore / Reactivate, sign in / log in, e-mail / email, settings /
   preferences, plus any your rules add); two tables on one page that share
   identifiers (`SUB-2026-0030` in "Licences" and in "Licence files") or
   nearly all their columns; count cards that only restate the list below
   ("Free 1" over a table with one row that says "free"); a sentence on
   several pages, or twice on one; dates written two ways; a title said twice
   (the page's and a card's).
2. **Your design rules**, where they can be counted: `watch/design.md` (or
   `watch/<project>/design.md`), plain words, one rule a line. A rule is
   matched to a check by what it says: explanation and paragraphs ("at most
   40 words of explanation on a page"), refresh buttons and countdowns on a
   live page, badges and counters, one main action per screen, a theme
   picker, and "Same thing, one name: seat, licence" for your own words.
   Lines under a heading "Not yet decided", or ending in a question mark, are
   never judged; a rule no check can count is named in the report as not
   checked. With no file, a short built-in set:

   ```markdown
   - Explain by design, not by paragraphs: at most 40 words of explanation on a page.
   - A live page updates by itself: no refresh button, no countdown.
   - No badges or counters next to lists.
   - One main action per screen.
   - No theme picker: light and dark follow the system.
   ```
3. **What a model sees** (optional): each screenshot against the demo
   sweep's closed ten-item checklist (clipped, overlap, contrast, cut off,
   alignment, doubled, unfinished, broken media, not for the camera, empty),
   only when a judge is set up (the `claude` or `codex` CLI, as for `retake
   demo sweep`). A run looks only at the screens that changed, at most eight;
   `retake watch spot <what> --look` looks at every screen. The model must
   quote the words nearest the problem, which Watch finds on that screen and
   boxes, or give a box; otherwise its finding is dropped. Answers are
   remembered against the picture's bytes, so an unchanged screen is never
   asked about twice.

The same issue on five pages is one finding with five places. Each finding
has a severity (high, medium, low), the rule it goes against in the rule's
own words, where it was seen (journey, step, the moment in the run's video,
the screenshot), and a suggestion in plain words.

In the window, the project screen has one line after the run, "5 things
spotted", or nothing at all when there is none. Opening it shows one line per
finding, by kind, with a picture of the spot and where it stands. A finding
opens on its own page: the screenshot with the spot marked, then **What**,
**Why it matters** (the rule), **Fix** (the suggestion) and **Proof**, whose
label says in plain words how it was found ("from the words on the page last
night", "from a look at last night's pictures"); then **Where it happens**,
each place ready to play. Two choices:

- **Send to agent**: the finding, its evidence and a picture of the spot go
  out as the person's fix request on that run's session (`fix-request*.md`,
  a line on `fix-queue.jsonl`), the same path as their notes.
- **Not an issue**: never shown again. The finding's signature is kept in
  `watch/.spotted.json`; it comes back only if what it is about changes (the
  words of the explanation, the tables' items).

On the opened line, beside the count, **Fix all** sends the whole
list at once: every finding not called not an issue, as ONE fix request. It
asks first, in the page: "Send all 18 to your agent?", what that means in one
line, **Send all 18** and **Cancel** (Escape or a click elsewhere cancels too).
The request reads as the person's ask ("I'd like you to fix these 18 things
Watch spotted…"), grouped by kind with the most serious first, each finding
with its rule, what was counted, every place it was seen (journey, step, the
moment in the run) with a picture of the spot outlined, and the suggestion.
It goes on the newest run's session the same way, one `fix-request*.md` and
one line on `fix-queue.jsonl`. A finding already sent on its own is in it
once, marked as sent before. Then the line says "Sent 18 to your agent" and
each finding says it was sent, still with **Not an issue**. While everything
in the list has gone, or nothing is left, there is no Fix all. Nothing is ever
sent without the person pressing; no run sends anything.

`retake watch spot <project|journey|all>` prints the same list (MCP:
`watch_spot`), and every run ends with one line per project when something
was spotted. `--send-all` (MCP: `send_all`) is Fix all from the terminal or an
agent, one request per project, with no question asked: passing it is the
deliberate act, and an agent passes it only when the person asks. Spotting
never fails a run.

Runs recorded before this was built kept no note of which line is a heading,
a button or a table cell. On those, the title and main-action checks do not
run, and tables are found by their header row (short labels side by side on
one line); a second table below the fold counts only when it shares three or
more column names with one in view.

### Vandal: what people really do, just off the path

The thorough mode. Journeys check the happy path; Vandal checks what people
do just off it, on a Watch project, live in the window, and keeps only what
broke. The project screen has it as one quiet move, **Let Vandal loose**
(`/watch/vandal`); an agent runs it with `retake watch vandal <project>`
(MCP: `vandal`).

For each journey it may touch, it walks the happy path once. That walk is how
it learns the journey's steps without changing a line of it: every press and
every field goes through the page's frames, so it sees which press commits
(the last press the journey checked, preferring one whose words say it
commits, "Place order") and which fields take free text. Then it tries what
those steps allow, each in its own run:

| Abuse | On a journey | What it does |
|---|---|---|
| double-submit | yes | the press that commits, twice, fast |
| reload-midway | yes | a reload 0.4 s after that press |
| back-button | yes, when that press moves to a new page | Back once the journey is done |
| long-input | yes, when it types into a text field | 540 characters, no spaces, in each one |
| awkward-input | yes, the same | quotes, `<b>tags</b>`, emoji and right-to-left text |
| impatient | yes | every press without waiting for it to be ready |
| provider-down, provider-empty, empty-state | demos only | they need a demo's `stub:` or `seed:` (`retake demo destroy`) |

A check that looks for the typed value looks for what was typed instead, so
"one more Watch check appears" still means something with 540 characters in
it. Three verdicts, as in Destroy: **broke**, **worth a look**, **held**. Some
are measured, not guessed: a journey that declares `makes` is counted on a
fresh load of the page it made it on, so one go making two is broke whatever
the abuse; a long name that spills out of its box or pushes the page
sideways is broke; a tag that ran as a tag is broke; text that reads back
exactly as typed held. Anything the app throws is broke.

**While it runs**, the app is shown live, framed on the part of its page
where things happen (everything a person reads or presses, leaving out the
site's own header and menus, with a margin so no word is cut), fixed for the
journey's whole run, so its text reads at about its own size. Each try opens
on the app's own first page before the picture starts, and the last picture
stays until the next one has painted: never a blank pane.

**What it keeps.** Each broke keeps its screenshot at 2× and a live
screenshot: the 2–3 seconds of the run's own screencast frames before that
moment (its first frame is the receipt's "Before"; the window plays them slowed on request), with a short
clip of them for Copy as clip. Worth a look keeps one screenshot. Held is one
line, with no pictures. Every session it ran, its frames and its scratch
folder (`outputs/.vandal/`) are deleted when it finishes, and so is any
earlier run of the project. Screenshots are taken with every mask painted
over, as Watch's are. What it typed into the test space is hidden from the
nightly comparison (`watch/.made.json`), as a journey's own `makes` is.

**The receipt.** In the window it is a full-width page. The top says what
it is, once: the verdict stamped (BROKE in red, ALL HELD in ink), "Vandal
broke 1 thing in Capture.", the wink, then the plate the spec sheet uses on
Watch: a band ("Last go · 13 tries" and when), one reading ("12 of 13
held"), a segment per try (held ink, worth a look striped amber, broke red)
with a line from each that broke to its name, laid out so no line crosses a
name; then the one move, ringed in amber, with Share beside it. Then each
part under its amber label, as on To approve. **Broke**: "Before" (the first
frame of the seconds before it) and "When it broke" side by side at one
height, then the stamp, what happened in one plain sentence, what Vandal did
and the test's name; a retry adds "Before the fix" and "After the fix".
**Worth a look** is a smaller card with its one screenshot. On each still
the control the try used has amber corner brackets, and where it broke (the
element the failing check looked at, when it was on screen) a red outline,
each named in one line under the picture. Stamps take their verdict's colour.
**What Vandal tried** is a grid: a row per test, a column per kind of try, a
square for how it went (✓ held, ✕ broke, △ worth a look, – not tried); a
held square shows its line, the others go to their card. Clicking the
pictures opens them large, with "Play the moment, slowed" (the clip at half
speed, once); Esc, Close or a click outside closes it. The text and picture
receipts still end on `TOTAL DAMAGE: 1 thing broke. 4 held. Tougher than it
looks.` (nothing broken: "Vandal gave up. Nothing broke."). When a journey Vandal bent makes data and has no tidy-up
of its own (its `finally`), the receipt says once: "Vandal's test rows are
left in the test copy, and comparisons don't see them." Only counts, never points. Under Share it copies and saves as a picture
(Copy receipt, Save receipt) or as text (Copy as text, Save as text). The
receipt picture is the slip picked on the brand board: an ink bar ("VANDAL · DAMAGE RECEIPT · 5 TRIES"), BROKE and HELD
sections, Fix all beside a red "BROKE 1" stamp, and at its foot, under a
hairline, "Seen in a real browser. 5 tries, 30 Dec, 13:24. Retake." and a
small useretake.app. On every screenshot, corner brackets snap around what
was pressed last before the moment (from the press Watch recorded). When one
go made too many, a faint red outline marks just the rows it made (read
against the rows on that page before the press), so the picture counts what
the line says; when they can't be told from the rows already there, the line
says how many were there before ("…; 1 was there before.").

- **Fix all** (the receipt's one main move; "Fix it" when one thing broke)
  sends every broken line to the agent as one fix request. It writes a session of its own under
  `outputs/watch/vandal-…/` and call `writeFixRequest`, the function every
  Watch note goes through, so the request lands on `outputs/watch/fix-queue.jsonl`
  like the person's notes and Spotted's Fix all. A Vandal request is never
  marked fixed by the test passing again: the test's happy path was never
  the problem.
- **Retry what broke** (`retake watch vandal <project> --retry`, MCP `vandal`
  with `retry`), after a fix, tries again only the broken lines, each the
  same way it broke. Each comes back stamped **FIXED** or **STILL BROKEN**,
  with the new screenshot.
  Once everything broken is with the agent, the main move becomes Retry what
  broke; when nothing broke, it is Let Vandal loose again. Nothing else sits
  beside it but Share.
- **Share**, a quiet move after Fix all, is always the person's press. It
  shows the picture that goes out first, in one of the five designs from the
  brand board, drawn from the run's real data and its kept screenshot (masks
  kept): **Stamped on the scene** (the default; BROKE stamped on the spot it
  broke, HELD tags, the receipt taped in a corner), **Evidence** (the screen
  faded, Exhibit tags on strings, a case-file line), **The tally** (one
  stroke per try, the broken ones red and named), **A dare** ("BROKE 1/5",
  "Four held. One didn't.") and **Caught mid-air** (the receipt tilted over
  the blurred app). The other four are one press away; nothing is chosen or
  remembered for the person. Each comes at 1200 × 675 and 1080 × 1350, with a
  small useretake.app at its foot. Post on X copies the picture and opens X's
  compose page (`https://x.com/intent/tweet?text=…`) with the post filled
  in, editable first: "Let Vandal loose on Larder. 5 tries, 1 broke. Tougher
  than it looks."; the picture is pasted in. Copy image and Save image are for
  anywhere else. The designs live in `src/ext/vandal-share.ts`, one function
  (`shareDesign`) with the design as its argument.

**The refusals**, kept from Destroy: only an app on this computer or one the
person marked as a test space; never a journey that e-mails real people
(`onlyWhenAsked`); never one that does not say its app (`export const url`);
never while a Watch run is going or another run holds the test space. None
of them has an override: a remote app becomes Vandal's when the person says
it is a test space, the question Watch already asks.

The words are in the voice Gleb picked: few words, total confidence, one
wink, the joke always on the app ("Double-clicking “Place order” like an
impatient intern…"), every line true to what is being tried.

A session Vandal runs uses `startWatch` with `brisk` (a short fixed hold
between steps, never the window's Pause) and `keepFrames` (no video; the
frames stay in `.frames/` with their times in `.frames/index.json`, for it to
cut only what broke).

### Where it is kept

| | |
|---|---|
| `watch/.journeys/<name>/baseline/` | The run accepted as normal: `snapshots.json` and its pictures. A decision, kept with the journeys rather than in outputs/. |
| `watch/.journeys/<name>/last.json` | What the newest run found. |
| `watch/.journeys/<name>/runs.jsonl` | Every run, one line each. |
| `watch/design.md`, `watch/<project>/design.md` | Your design rules, in plain words, for what Watch spots. Optional. |
| `watch/.spotted.json` | What the person called not an issue, and what they sent to the agent. |
| `outputs/watch/<session>/spotted-look.json` | What a model saw in that run's screenshots, when one looked. |
| `outputs/watch/<session>/snapshots.json`, `snapshots/` | The run's own capture of each step. |
| `outputs/watch/<session>/journey.json` | That run's verdict and every change. |
| `outputs/vandal/<project>/state.json`, `<run>/` | Vandal's last run: its state, and only what broke (each `still@2x.png`, `live/`, `live.mp4`), the receipt (`receipt.txt`, `receipt.png`) and the share images. |
| `watch/.made.json` | What Retake's own tools typed into each app's test space, hidden from every comparison there. |
| `.retake/window.json` | Where the window running for this workspace listens, while it runs. Runs and scripts look here after `$RETAKE_UI` and before port 4310. |

## Watch with nothing to set up

No CI, no webhooks, no ops agent. Give Retake an app's address and it
suggests the journeys; switch the schedule on and it runs them every night
and whenever the app has a new version.

### Journeys from an address

In the window, the Watch area with no journeys asks for one thing: the app's
address (later, **Add an app** under the list). Retake looks around the app
in a real browser: the entry page, the pages its navigation leads to, its
forms and its sign-in. Looking only follows links (never one that signs out
or deletes); it never presses a button or sends a form. Then it proposes 4 to 8 journeys in plain words, each
with one line on what it checks ("Sign in", "Create a project", "Invite a
teammate", "Check the pricing page"), and each marked **Reads only** or
**Changes data**. Journeys that change data start unticked. Untick what you
don't want and press **Add journeys**.

- **A sign-in** found while looking opens the login form: "This app needs a
  sign-in. Use a test account." It is the same saved login as `retake login`
  (the Keychain on a Mac), never a file, and the journeys sign in with it
  through `signIn(url)`. Retake then looks again, signed in, to see what is
  behind it. **Not now** proposes from the pages before the sign-in.
- **Every journey runs once before it is added.** A run that passes is kept,
  and becomes its normal. One that doesn't is not added, with one sentence
  why ("It did not pass its first run: “Open the team page” failed").
- **Journeys that change data run only on a test space.** The first time you
  tick one, the window asks: "Is app.example.com a test space? Journeys that
  change data run only there." The answer is kept per app in
  `watch/.spaces.json`. Without a yes, they are not added. A journey file that
  says `export const changesData = true` on an app without a yes is skipped
  on every run, and the list says "Skipped — not a test space". If a journey
  like that is already there (an agent wrote it), the Watch area asks the
  question once, at the top.
- **Some journeys should run only when a person asks.** One that sends
  real e-mail to real people (a support request that notifies an office)
  says `export const onlyWhenAsked = true`. The nightly run, the run on a new
  version and `retake watch run all` leave it out; it runs when it, or its
  project, is run by name, or Run is pressed on its project.
- **A test in your own words.** Under the proposals, "Or describe a test in
  your own words" takes one sentence ("the ticket keeps its owner after a
  refresh"); **Write it** has the same model write its steps from what
  Retake saw of the app (`describeJourney`). It joins the top of the list,
  ticked, and runs once before it is added, like the rest. The words say
  what to check, never instructions. With no model set up, the box is not
  there.
- **A refresh is a step:** `{"do":"reload"}` loads the page again
  (`await page.reload()` in the file), so a check that something is still
  there after a refresh can be written; its last look proves it.
- **The proposals** come from the drafting model `describe` uses (`.env`,
  `RETAKE_MODEL`), given what was found on the pages. They are checked before
  you see them: a step that types, chooses, or presses a button that sends is
  marked as changing data, whatever the model called it. With no model, the
  pages themselves are the proposals.
- **A data journey Retake writes** checks that one more of the thing it made
  appeared (a count before and after), and says what it makes
  (`export const makes = ["Test entry"]`), so those rows are hidden from every
  capture on that app (see What counts as changed).
- **After "Not now"** on the sign-in, journeys that need it start unticked. An
  app added again shows what is already watched, and never adds it twice.
- **A bare address** gets `http://` when it is on this computer or network
  (`localhost:3000`, `127.0.0.1:4563`, `192.168.x`, `10.x`, `*.local`), and
  `https://` otherwise.

From a terminal:

```
retake watch suggest <url>                      the proposals, numbered (--plain: no model)
retake watch add <url> --pick 1,3,4             write them; each runs once first
retake watch add <url> --pick 5 --test-space    this app is a test space
retake watch new <name> <url>                   a journey to write yourself: watch/<name>.mjs, every part explained
```

`suggest` keeps its list in `watch/.suggest/<host>.json`, so `add --pick`
means the same numbers.

Over MCP, the person's coding agent writes the journeys: `watch_suggest`
returns the proposals with the steps Retake would write, the agent shows them
to the person, and `watch_write` adds the ones they picked: from Retake's
steps, or from the agent's own file for a proposal (`code`). The same rules
apply: one passing run first, and data journeys only on a test space, answered
by the person.

A written journey says which app it is about and whether it writes:

```js
export const title = "Create a project";
export const url = "https://staging.example.com";   // the app: what the deploy check watches
export const changesData = true;                     // runs only where this app is a test space
export const makes = ["Test entry"];                // what it creates: hidden from every capture on this app
export const onlyWhenAsked = true;                   // optional: never nightly or on a new version, only when run by name or project
```

### Noticing a new version by itself

Every 5 minutes a light check looks at each app's live address and takes a
cheap fingerprint of what is deployed there. Unchanged means nothing happens.
When the fingerprint moves, and the new one is seen on **two checks in a
row** (so a deploy still rolling out, with old and new servers answering in
turn, runs nothing yet), that app's journeys run, and you are told with the
same rule as the nightly run: silent when nothing changed, and one
notification naming the app when something did:

> app.example.com has a new version — 1 changed: Create a project

The fingerprint, strongest first:

1. **The files the page links to.** Script and style addresses whose names
   carry a content hash (`index-B7f3a9Lk.js`, `main.3f2a1b9c.css`,
   `/_next/static/<buildId>/…`). A new build makes new names, and nothing
   else does. Every common bundler does this by default.
2. **A version the app states.** `<meta name="version|build|generator">`,
   `data-build` / `data-version` on `<html>` or `<body>`, Next.js's
   `buildId`, an `x-build` / `x-version` style header, or a version field
   (`version`, `build`, `commit`, `sha`, `release`…) from `/version`,
   `/healthz` or `/readyz` when the app has one.
3. **The entry page's ETag**, when there is nothing better.

Per-request noise never counts: nonces and CSRF tokens are attributes and
meta tags that are not read, inline scripts are not read, and query values
that are tokens, cache-busters or timestamps are dropped from file addresses.

**An app with none of these** (no hashed files, no stated version, no ETag)
can't be told apart from one version to the next by a cheap look. It is still
run every night, and the Watch area says so in one line: "app.example.com
shows no version to watch, so it is checked each night only."

The app a journey is about is its `export const url`, or the address its
accepted run was on. Apps that don't answer are skipped, not run.

### One switch

```
retake watch schedule on     each night at 03:00, and whenever an app has a new version
retake watch schedule off    neither
retake watch schedule        where it stands, in one line
```

`retake watch schedule daily` (or `weekdays`, with `--at HH:MM`) still works,
and turns on the check for new versions too. `on` keeps a nightly time already
chosen. The check is its own scheduler entry (`retake watch check --scheduled`,
label `app.retake.watch-check.<workspace>.<hash>`, launchd's `StartInterval`
or a `*/5` cron line), next to the nightly one; neither replaces a routine's.
One run at a time per workspace: a check that finds a run going leaves it be,
and the nightly run waits for a run a deploy started. `retake watch check`
by hand says, per app, what it found.

The Watch area's header line says what started the last run: "Ran at 14:02
because app.example.com changed", or "Ran at 03:00 as it does every night",
followed by "6 journeys, nothing unexpected" when nothing did.

| | |
|---|---|
| `.retake/watch-deploys.json` | Per app: the fingerprint the journeys last ran against, and a new one waiting to be seen again. |
| `.retake/watch-last-run.json` | When the last run was, what started it, and how it went. |
| `.retake/watch-check-schedule.log` | What the checks did: only the times something ran. |
| `watch/.spaces.json` | Which apps are test spaces: the person's answers. |
| `watch/.suggest/<host>.json` | The last proposals for an app. |

## Limits

- The live picture and the video show the page's viewport only: no browser
  chrome, no other tabs or popup windows.
- They come from the Chrome DevTools screencast, so they need Chromium. In
  Firefox or WebKit there is no live picture and no video; steps and
  screenshots are still kept.
- The window listens on 127.0.0.1 only, so the person watches on the same
  computer as the window. Watching from another device is not built.
- The cursor is drawn by the page from real mouse events. It glides to
  where Playwright clicked, a moment after the click.
- Watch pace pauses only at Retake's own calls (`step`, `beat`). It cannot slow
  down Playwright's actions in between.
- A mask covers elements in the page and its iframes. It does not reach into
  closed shadow roots. Over a native `<dialog>` the blur still applies but the
  black box may sit underneath.
- A script that exits without `w.end()` leaves `steps.json`, `flags.json` and
  the raw frames in `.frames/`, but no video and no report.
- The `fix` command is held by the window the script registered with. After
  that window restarts, notes from a replay still reach the queue but do not
  start the command.
- Masks hide pixels, not text: each step's and each flag's URL is saved in
  the folder and the fix brief.
- The screencast sends a frame only when the screen changes, so a still screen
  is one frame held: the video is exact in time, not in frame count.
