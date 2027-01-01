# Retake's design rules

Status: started 23 Dec 2026, from Gleb's own words about Retake's screens. Every rule here came
from something he said, with the date. An agent adds a rule only when Gleb decides one, in his
words, and never invents one. When a screen and a rule disagree, the screen changes.

These carry out `~/.claude/DESIGN-LANGUAGE.md` (the philosophy shared by all his products).
Retake's look is its own: warm paper, ink and amber, as on the landing page (`src/brand.ts`,
`site/landing.css`).

---

## Organization: where things go

- **One project at a time.** The window shows the project chosen in the switcher at the top,
  never every project on one page. *(26 Nov 2026)*
- **One plain sentence for what happened, one button for the next move,** everything else
  behind a quiet link. *(30 Nov 2026)*
- **Minimal is not empty.** What is being done and how far it got stay visible at a glance,
  without a click: the last and next check, live progress, what was checked, pass or fail.
  *(30 Nov 2026)*
- **Hidden counts as missing.** Simplifying never removes a way to do something people need. A
  list to jump stays visible, next to Next for going in order. *(26 Nov 2026)*
- **Never two controls that overlap.** Replay is one Play/Pause and a speed, not modes like
  "Fast" beside 2×. Add no control he didn't ask for. *(26 Nov 2026)*
- **Unchanged things fold to one line.** *(1 Dec 2026)*
- **A journey reads as a person's own path.** Never "open the page you're already on", never a
  step that only exists to reset the test. *(2 Dec 2026)*
- **Every screen has a way out.** Something that opens has a visible way to finish or close it.
  *(23 Dec 2026, Prototype had none)*

- **Adding never removes.** When something new is asked for, everything that was there stays
  unless he asked for it to go. *(23 Dec 2026)*
- **The screen's room is the screen's.** A tool's own controls never take a column away from the
  screen; they sit inside it, small. *(23 Dec 2026: "precious real estate")*

## What is good

- **His words, spelling fixed.** In the window, the person's own words show with typos corrected and
  no word changed; the taste file keeps them exactly as typed. *(23 Dec 2026)*

- **Never give the person homework.** Don't send them to find references, examples or answers the
  tool or the agent can find itself. Finding what "pleasant" means is the agent's job, from what is
  already known of the person. *(23 Dec 2026: "you create friction for me… this is friction for the
  user as well")*

- **Each thing stands once.** An overview shows only enough to choose (the picture, the name, how
  it went); the detail lives behind the click and is never repeated in front of it. No chart or
  big screen for what one click already shows. *(23 Dec 2026: "why do [you] add a chart and a big
  screen video when they will see [it] in that description when they click on it")*
- **Sense before cool.** A screen is first clear and usable; attitude may only sharpen what already
  makes sense, never replace it. Being bold means a clearer idea, not a louder look.
  *(23 Dec 2026: "trying to make them look cool and unusable")*

- **The bar:** fast, looks great, feels great, solves a real problem, and gives a reason to
  come back. Missing one, it isn't done. *(23 Dec 2026)*
- **The first second says what this is,** and what to do here. *(23 Dec 2026: "what is this?
  What do I do here? It's very confusing.")*
- **A control says what it does.** Words or an ordinary shape; a logo is never a control.
  *(23 Dec 2026)*
- **Nothing moves without a reason.** A clock, a pulse or an animation runs only when it says
  something true that is changing. *(23 Dec 2026: "a timer that is just running for no reason")*
- **Show the real thing.** A test, a take or a run is shown as its own picture and video, not as
  a line of its name. *(23 Dec 2026)*
- **A card is a proper card.** One contained frame with even padding; the picture inside it, with
  its own corners; the name, one line on what it checks, and the result with its real specs (how
  it went, how long, how many steps). On hover the whole card lifts as one and the video plays
  inside the picture's frame; nothing pokes out. *(23 Dec 2026)*
- **Less text.** Names on hover, not lists of labels. *(23 Dec 2026: "so much text and I don't
  know what's going on")*
- **Minimal but pleasant to look at.** Nothing crammed: no rows of buttons, no extra words, no
  decorative labels. *(11 Dec 2026)*
- **Names, not codes.** Titles, never keys or ids, on anything a person reads. *(8 Dec 2026)*
- **Every problem a person sees comes with a button** that fixes it, never a command to run.
  *(8 Dec 2026)*
- **Touching beats watching.** To judge something, the person uses it; a video is a receipt.
  *(23 Dec 2026)*
- **Guided, not driven.** The guide points and never moves the person; one switch turns it off.
  *(23 Dec 2026)*

## Showing a client what changed (Watch)

*Approved 28 Dec 2026, comparing the two inboxes in the ticket #1042 demo.*

- **The first frame has to work without Play.** Show the result of the same action in both
  versions. One plain sentence says what changed. Mark the difference where it happened.
  On refresh, the old ticket went back to **Unassigned**. The fixed one kept **Maya Chen**.
  Two identical starting screens made the client wait to find out what to look for.
- **Simplify around the app. Keep the whole app.** Keep Retake's own look. Show both complete
  windows, labelled **Before the fix** and **After the fix**. Keep the subject, customer message,
  owner and assignment controls in context. Stack the windows on a phone instead of cropping
  them to the field that changed. Put secondary controls in **More options**.
- **One Play above both windows.** One set of steps moves both versions together. The space
  below is for the client's answer: **Still an issue** or **Looks right**. Open the reply
  only when they choose one.
- **Play comes before Replay.** Seeing the result isn't the same as watching the run.
  No autoplay. Start on **Play**, show **Pause** while playing, and return to **Play** when
  paused. Only a full run earns **Replay**. Jumping to the last step doesn't count. A fresh
  visit starts on **Play** again. *(28 Dec 2026: “the name should be play”)*

- **Slow enough to follow.** Each step holds long enough for someone new to read it,
  and the step where the versions differ holds longest. *(28 Dec 2026: “too fast… it's going
  by too fast”)*
- **Show the action.** A cursor moves to what each step touched and clicks it, so the
  client sees what happened and doesn't have to work it out. *(28 Dec 2026: “the cursor, there is no…”)*
- **Every action is shown, never a silent jump.** A refresh is pressed on Retake's own small "Refresh" pill at
  the top centre, the page dips and the pill says "Refreshed"; a new page, Back or a new tab says where it went; typing appears as
  typed, with the arrow parked beside the field. Only what the run recorded. *(31 Dec 2026: “we don't
  have any visual way to show a refresh… There needs to be a proper way of showing that there was a
  refresh.”)*
- **Make the difference obvious.** A thin outline isn't enough. Where the versions differ, it
  has to stand out at a glance: bring that part forward and let the rest recede. *(28 Dec 2026:
  “You don't highlight what changed. So it's very hard to see what's going on”)*

**Check it without clicking:** can a new client tell which action triggered the bug, what
went wrong and what happens now? Then press Play. Both windows should show the same steps
up to the moment the results differ.

## Before showing Gleb a screen

1. **Walk the whole flow as him:** the first open, the click after the first, the next item, the
   way out, a phone width. *(11 Dec 2026: "Can you think things through, please?")*
2. **List every control the old screen had** and check each one still exists. *(1 Dec 2026)*
3. **Look at screenshots at double size:** everything starts on one left edge and ends on one
   right edge, controls in a row are one height, one chevron style, no empty-state sentence where
   an action could be. *(14 Dec 2026)*
4. **Answer the first-second test:** could someone who has never seen it say what it is and what
   to do?
5. **Run the bar,** one line per word: fast, looks great, feels great, real problem, reason to
   come back.

## Versions of a screen (Retake Prototype)

- A round of versions spans **minimal, balanced and maximal**, and each says where it sits.
  *(23 Dec 2026)*
- **A version is bold:** it rebuilds the screen (layout, scale, hierarchy, how you move through
  it), not just its colours and labels. "They change very little things." *(23 Dec 2026)*
- **Inspiration comes from outside software, from his world first.** Oakley and RED primary (the
  underdogs and rebels, names with nerve), then Porsche and Ducati (the one reading that matters
  in the centre; the structure shown, not hidden), Apple and Dieter Rams as the counterweight, and in film Steve McQueen's
  cool (The Great Escape, Le Mans, Bullitt; Cliff Booth): few words, done for real, starting
  from his own references in `~/Documents/fun-stuff/archive/references/`. Take behaviours (the
  spec label worn with pride, the named variant, the irreverent line), never a logo or a look.
  "We don't have to go full maximalistic." *(23 Dec 2026)*
- Each version tests **one idea**, named by that idea. The ideas come from Gleb's own notes and
  reactions first, and from the agent second. *(23 Dec 2026, "protect the beginning")*
- Every version passes the checklist above before he sees it. A version is a real candidate, not
  filler.
- When he picks one, his reason goes into this file in his words, and it becomes a rule only if
  he says so.

## Picks so far

- **Watch's project screen: B, status beside the run.** "About 80% there." *(23 Dec 2026)*
- **Prototype's switcher, round 2 (a strip along the bottom): too crowded.** "I think it's a little
  bit too crowded now, or maybe not visually clean… experiment with something on the side, but
  makes it way more apparent." *(23 Dec 2026)*
- **Prototype's switcher, round 3 (a sidebar replacing the bottom strip): "way worse."** "You take
  a precious real estate on the right, and you remove the stuff from the bottom, which I have
  never asked you to do. I ask you to have two things, one at the bottom and then one on the side.
  And the side… doesn't need to have like a sidebar. It needs to be kind of incorporated… maybe
  there should be like a proper scroller that is incorporated… so much text and I don't know
  what's going on." *(23 Dec 2026)*
- **Prototype's switcher, round 4: kept.** The stepper on the right edge and the bar at the
  bottom: "the menu on the right, is really good. At the bottom is great. We cleaned up stuff."
  *(23 Dec 2026)*
- **The six concepts, first round: "I don't find any of them interesting. They change very
  little things."** The camera's clock "is just running for no reason." And: "I want there to be
  the actual images, cards with videos, not a list… in the dailies… this is the proper way to do
  it." *(23 Dec 2026)*
- **Of the six: "Maybe the camera and test bench are okay… other ones, and then the first one
  that we have… are just meh."** *(23 Dec 2026)*
- **Kept from the camera (round 1): its left side.** "I actually quite prefer the menu on the left
  that shows the time, it shows what is being recorded, and that recording part… I think we can
  keep it." The clock counts the run's own time, so it moves for a reason. *(23 Dec 2026)*
- **The cards, round 5: "not good… it just looks very bare bones. And when it pops up, it looks
  awful."** "If you wanted to pop up the whole card, you need to make a proper card for it. Each
  video might have a card with some explanation." *(23 Dec 2026)*
- **Round 2 of the concepts: all rejected; the proper cards kept.** "all of them just either don't
  make sense or bad… are you trying to make them look cool and unusable… the first one is still
  the only good looking one." *(23 Dec 2026)*
- **The left side, three versions: none pleasant; the current kept.** Asked for references of what
  looks pleasant, he said: "just keep that design, you create friction for me, I have to now go and
  look, this is friction for the user as well." *(23 Dec 2026)*
- **The left side: the instrument, kept.** "we can use this one for the side menu", with the left
  side staying still and only the video section (the cards) scrolling. *(23 Dec 2026)*
- **Next: Retake's look.** "Right now, retake, it looks okay, but it looks quite generic and easily
  repeatable." Three concepts from film-making, each built on B: the set (slate, takes, Print),
  the camera (monitor, tally light, timecode), the dailies (contact sheet, grease-pencil marks).
  Then six ("5 or 6 different concepts"), adding the control room (preview, program, on air),
  the rehearsal (prompt book, cues, run-throughs) and the test bench (the dyno sheet as proof).
  Borrow the behaviour, never the costume. "The functionality needs to be working properly."
  *(23 Dec 2026)*
- **The whole spectrum, every time.** "Play around with both minimal and maximal and maybe a
  balanced approach… it's important to have all the things in the spectrum." A round of versions
  covers minimal, balanced and maximal, each version says where it sits, and maximal still works
  fully and keeps one obvious next move. *(23 Dec 2026)*
  This round: minimal, the camera and the dailies; balanced, the set and the rehearsal;
  maximal, the control room and the test bench.
- **The Prototype tab: Aside's "Test live" version, kept.** "I actually prefer this version of
  prototype." *(29 Dec 2026)* What it is:
  - An overview: "2 prototypes to try.", each prototype a big card with its real screen, its
    name, the task to do ("Book a room with a screen."), a main **Test live** button and a quiet
    "Compare 4 layouts". A **Kept** section below lists the decisions in his words.
  - A review page: the task as the headline; the layouts named in a row above the app (Cards ·
    List), not a stepper; **Keep my pick** and Edit note; the app itself, working.
  - **Test live:** the chosen layout full size, with no review controls; Esc or Exit test returns.
  This replaces the stepper on the right edge for the Prototype tab (round 4's pick); the bar
  and stepper inside a person's own app stay until he says otherwise.
- **Retake's look: "The spec sheet, on film", kept** (the round "Watch · the look of Retake"). Applied to Watch's
  project screen as its own code, and to be carried to every other section before it ships: "Yeah, let's apply
  that… but we do need to make sure that the other sections align with the look of the app before we implement
  it… you might need to create more images for this." Before that: "it needs to be like clear in terms of what it
  shows, so that people look at it, it's like, okay, I understand everything." *(31 Dec 2026)* What it is: a stamp
  on a real verdict, the bold name and a plain line under it; the run's numbers on a plate (a band saying what and
  when, one big reading, a segment per test, a line from what needs you to its name); the one move ringed in
  amber; the run as a contact sheet, each row a strip of film with its specs printed under each frame; monospace
  capitals for the window's areas, the current one underlined in amber.

## Asked for, next

- **See what every agent is doing, and when it will be done.** "For all the things that agents
  are recording, we show a card that the agent is working on this one… a space where we can see
  the overview of things, and also a space for demo too… showing the progress so that people
  don't feel like, I don't know when it's going to be finished recording." *(23 Dec 2026)*
- **Something to enjoy while waiting**, only if it fits the brand ("potentially we may not need").
  *(23 Dec 2026)*

- **AI that knows what is good, from a human point of view.** "Another really cool thing that I
  think I would want AI to actually be better at is… what is good and what is not good… if I'm
  the first time user, I'll be like, what I need to do this?" And the risk: "AI would
  potentially think that this is bad and the human would think that this is good." Proposal: a
  *newcomer*, a fresh reader told nothing, asked what this is, what it would do first and what
  each control does; its answers set against the intent. The person is the judge; the newcomer
  is an opinion, hidden until the person has picked, and its agreement with the person is
  recorded over time. *(23 Dec 2026)*

- **Retake's one invention: taste memory.** Every pick in Prototype, every note in Watch and
  every "that's confusing" becomes a growing record of what the person calls good, in their
  words. Agents build by it, the newcomer judges by it, demos are cut by it. This file is its
  first, hand-made form. *(Gleb chose it, 23 Dec 2026: "the clearest one is 1, which is the one
  that I recommended you already.")*

## Not yet decided

Spacing and density; type sizes; voice. Ask; never fill in.
