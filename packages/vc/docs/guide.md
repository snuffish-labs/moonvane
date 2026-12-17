# User guide

Visual Companion is a feature of Klådler: it runs the Claude Code session behind each session in Klådler's window. Klådler's chat sits in the column on the left. Everything Claude wants you to look at or decide on appears in the pane on the right, and your answer goes back to Claude as the tool's result.

Klådler draws the window around vc: the title bar, the sidebar and the status bar. The session's model, effort and mode are in Klådler's session menu, at the right end of the status bar. vc's own controls sit in the pane's header.

The images on this page come from `npm run docs:screenshots`, which runs vc's real view in Klådler's page on canned data.

## Starting

Klådler starts vc for the folder it opens. At Klådler's repository root, arguments after a second `--` go to vc:

```bash
npm start -- --dir ~/Projects/shop                                   # new session in that folder
npm start -- --dir ~/Projects/shop -- --brief "Show me 3 header styles" # start with a first message (text, or a path to a file)
npm start -- --dir ~/Projects/shop -- --fork "$CLAUDE_CODE_SESSION_ID" # continue a session as a copy; Back returns to it
npm start -- --dir ~/Projects/shop -- --continue                       # resume the last vc session of this folder, in place (--force after Back to CLI)
npm start -- --dir ~/Projects/shop -- --permission-mode acceptEdits    # default | acceptEdits | plan | auto
```

A new session in a folder with project settings first asks whether to load them (**Trust and load**, ⌘↵), or to run with your user settings only. The card lists what would load: each hook's event and command, the MCP servers and the project files (`.claude/settings.json`, `.mcp.json`, `CLAUDE.md`, skills and the rest). A folder with none of them starts on your user settings without asking.

A message you send before Claude Code starts goes to Claude as soon as it starts. That covers a message sent while the card is open, or while a remembered answer loads the settings. A `!` command is not kept: until Claude Code starts it is refused, with an error that names the card only while one is open.

## Screens

Claude shows a screen with the `show_screen` tool: an HTML fragment with options, form fields, ranked lists and sliders. The tool usually blocks until you press **Send to Claude**; see [Screens that do not wait](#screens-that-do-not-wait) for the other kind.

![A screen in Klådler's pane beside the chat: three header options with B recommended and picked, a header-height slider and a note field; the This screen panel on the right says Picked: B · Split header](images/screen.png)

The screen's header holds its tools: **Comment**, **Draw**, **Edit** when Claude marked text, **◆ Tokens** when the screen has tokens, and **View**. **View** opens the layout, width, zoom and **☾ Dark** controls, and **⇆ Compare**, **● Live**, **⤢ Maximize** and **⇩ Export**. The **This screen** panel beside the screen sums up your answer and holds **Send to Claude**.

### Options

Click one option, or several when the list allows it. Claude puts its recommendation at the top and tags that option.

### Sliders

The value shows as you drag, and the mockup follows it live through CSS variables.

### Fields

Text inputs, selects, toggles and text areas come back by name.

### Mix and match

Claude can mark the parts of each option: header, sidebar, footer and so on. Hovering a part then shows **Use this header**. Click it to keep your pick but take that part from another option, for example B with C's header.

The part gets a dashed outline, the **This screen** panel says "header from Tabbed", and Claude gets `mix: {header: "c"}`. Click again to undo. A part taken from the option you picked anyway is dropped.

![Three page layouts: B is picked and its header is taken from C, outlined and marked header from here; the This screen panel reads Picked: B · Two columns, with header from C · Tabbed under it](images/mix.png)

### Show combined

Once you have picked one option and taken a part from another, the picked option gets a **Show combined** button. It swaps the parts you took into your pick, in place, each outlined and tagged with the option it came from.

Send while it is on and Claude knows you have seen the combination (`mixSeen`). Claude can then build it without showing you a combined version first. **Show as written** puts the option back. Picking another option turns it off.

![The same layouts with Show combined on: option B now shows C's tabbed header in place, outlined and tagged from Tabbed, with Show as written and Combined: header from Tabbed under it; the This screen panel adds shown combined](images/mix-combined.png)

### Edit

Key: <kbd>E</kbd>. When Claude marks text as editable (headings, button labels, help text), the screen's header offers **Edit**. Click into the text and change it. <kbd>Enter</kbd> ends a one-line edit. One <kbd>Esc</kbd> leaves Edit mode, also from inside the text you are changing.

Changed text is highlighted, and the **This screen** panel counts the edits. Claude gets each one as exact before → after, to use word for word. Only text Claude marked can change, and clicks in Edit mode pick nothing.

![Edit mode: the header titles and the Save label are outlined as editable; B's title reads Account & security and its button Save changes, both highlighted; the This screen panel counts 2 edits](images/edit.png)

### Comment

Key: <kbd>C</kbd>. Turn on comment mode with **Comment** in the screen's header, and click any element to attach a note to it. Claude is told which option and part the note sits in.

### Scores

When Claude adds criteria to a set of options, each option gets a row of rating buttons per criterion (1–5 by default), with a total. Rating never picks the option, so you can score all of them and still pick one, or none. Click a score again to clear it.

Claude gets every score, and `decisions.md` shows them as a table, best total first.

![Three header options scored on Effort, Clarity and Fit with their totals; in the This screen panel the answer is set to Ask, with a note naming who decides](images/score.png)

### Accept recommended

Key: <kbd>Shift</kbd>+<kbd>R</kbd>. The button shows in the **This screen** panel on a screen where Claude marked a recommendation and asks for nothing you must set yourself (no required field, ranked list or slider). It picks the recommendation and sends it in one click.

Your comments, drawings and message go with it. `decisions.md` notes that you accepted the recommendation as it was.

### How sure Claude is

Claude marks its recommendation high, medium or low confidence. It should only ask you at medium and low. At high it goes ahead and lists the choice in chat as a default you can override. `decisions.md` shows the level next to the recommendation.

### Decide, Defer or Ask

The **Decide**, **Defer** and **Ask** switch above **Send to Claude** says whether this is your decision.

- **Defer** tells Claude to leave the question open for now. Say why and until when in the message.
- **Ask** tells Claude that someone else decides. Name them in the message.

Both are noted in `decisions.md`.

### Draw

Key: <kbd>D</kbd>. Turn on draw mode with **Draw** in the screen's header, and drag a box over any area. Then say what's wrong with it. This is for feedback about a whole region rather than a single element ("this corner feels empty").

Claude gets the note, the elements the box covers, and a cropped image of the area with the box outlined. The crop is taken from the screen as Claude wrote it, so your picks and slider positions don't show in it. Crops are saved in `drawings/` next to `results.jsonl`.

Crops need Chrome, as Compare does. Without Chrome, Claude still gets the note and the elements. Up to 10 drawings per screen; × removes one, and <kbd>Esc</kbd> leaves draw mode.

![Draw mode with the Box, Pen and Arrow tools: a purple box over option C's tabbed header with the note "Tabs feel cramped next to the title", and a pen loop around option A's header with an arrow to option B, noted "Use this header's spacing on B"; the This screen panel counts 2 drawings](images/draw.png)

### Pen and Arrow

Keys: <kbd>B</kbd>, <kbd>W</kbd> and <kbd>A</kbd>, in draw mode. The row under the screen's header shows three tools: ▭ Box <kbd>B</kbd>, 〰 Pen <kbd>W</kbd> and ↗ Arrow <kbd>A</kbd>. <kbd>D</kbd> keeps the tool you used last.

- **Pen** draws freehand, so you can circle or underline something.
- **Arrow** drags from one thing to another. Claude reads it as "from X to Y", with the element under each end.

Strokes and arrows join one *mark* with one note. The mark ends when you type in the note, press <kbd>Enter</kbd>, switch to Box or leave draw mode. <kbd>Z</kbd> takes back the last stroke or arrow of that mark.

Claude gets the note, the elements, each arrow's from and to, and a crop with the strokes painted on.

### Width and Dark

Under **View** in the screen's header, the width buttons show the screen to fit the pane, or 360, 768 or 1280 px wide: a phone, a tablet, a desktop. **☾ Dark** switches it to its dark theme, if Claude drew one. A zoom sits beside them.

Width and Dark stay as you set them from screen to screen. Claude is told the width and theme you were looking at when you sent, so a comment or drawing about the phone layout reads as one.

### Rows, Columns and Scaled

Also under **View**, these lay out a screen's options one per row (**Rows**, as Claude wrote it) or side by side, to compare them on one view.

- **Columns** reflows each option to its column, so a wide mockup can wrap or stack.
- **Scaled** keeps each mockup's row-view layout and shrinks it to fit its column.

It only changes what you see: Claude gets the same picks either way. vc remembers the layout you pick for the next screens. A screen of several wide mockups may open in Scaled or Columns because Claude asked for it (`data-layout`), and you can still switch.

![Three panel directions side by side in the Scaled layout: each option's mockup keeps its full-width layout, shrunk to its column, with titles and rating rows at full size](images/options-scaled.png)

### Tokens

Claude may write a screen's colours, sizes and fonts as design tokens. **◆ Tokens** in the screen's header then opens a panel with one control per token: a colour picker, a number with its unit, a list of fonts.

The screen restyles as you change them. **↺** puts one back and **Reset all** puts all of them back. Claude gets the values you changed and builds with them; they carry over to the next version of the screen.

![The Tokens panel over a 768 px wide screen: accent, surface, radius, pad and font tokens, three of them changed and shown in the screen; the button in the screen's header reads Tokens · 3](images/tokens.png)

### What you send

The **This screen** panel beside the screen sums up what you picked, and holds the message box and **Send to Claude** (<kbd>⇧</kbd><kbd>⌘</kbd><kbd>↵</kbd>). In a window narrower than 1200 px it folds into a chip at the bottom right of the screen (`This screen · … · Send ›`); click it to open the panel. Your typed message counts as much as a chat message.

### Ranked lists

Ranked lists get drag handles and numbers. A mockup can follow the order live:

![A ranked list of dashboard widgets next to a mockup that follows the order](images/rank.png)

### Where screens are saved

Each screen is saved under `~/.cache/agent-artifacts/<repo>/.visual-companion/<app-session>/content/`, never overwritten. Every send is written to `result.json` next to it (the latest; `results.jsonl` keeps all). The click path goes to `events`; past 5 MB it moves to `events.1` and a new file starts.

### The decision log

`decisions.md` in the same folder is the session's decision log, rewritten after every send. Per screen it lists:

- the options you picked, by title;
- any parts mixed in from other options;
- the one Claude recommended, and whether you followed or overrode it;
- the commit the code was at;
- your message.

Each `results.jsonl` line carries the same: `labels` (value → title), `recommended`, `followedRecommendation` and `head`. Each line also names the Claude Code `session` it was made in.

When you go on with a session in a later vc run, `decisions.md` starts with that session's earlier picks, and those of every session it continued in turn. That covers **Resume session**, `vc --continue`, a session Klådler brings back, and a fork from History. When a `/vc:` skill saved a record, `decisions.md` ends with a **Records** list naming each one (skill, slug, file, when).

### Screens after a restart

vc may stop while a screen is waiting: it crashed, you quit Klådler, or you switched sessions. Klådler brings back the sessions that were open when it quit. You can also reopen a session from Klådler's History (⌘Y), start one with `--fork <session-id>` or `--continue`, or press **Resume session** when Claude Code stopped.

Its screens come back in the pane, and the one that was waiting waits again. Claude's original call ended with the old run, so **Send** delivers your answer to Claude as a chat message.

A screen you left on purpose, with **Stop** or **Back to CLI**, is not reopened. Screens are not brought back for **New session** or a rewind. A restored screen's `files/` images are read from the folder that screen was saved in, so they show as before.

### Reloading the window

Reloading the window keeps what you did on a waiting screen: picks, form fields, rank order, sliders, comments and the message beside **Send**. They are kept in the window until the screen is sent or closed.

A restored comment's pin sits in the middle of its element. Anything the screen no longer has (a removed option, a comment on a deleted element) is dropped.

### New versions of a screen

A new version of a screen starts from what you sent on the earlier one. A new version is `layout-v2.html` after `layout.html`, or one Claude says replaces it.

Your picks, field values, rank order and sliders come back where the new screen still has them. Comments come back on the elements they pointed at, tagged with the earlier file name. The **This screen** panel shows **↳ from layout.html**. Remove a carried comment with × once it is dealt with; the ones you keep reach Claude marked as carried.

![Version 2 of a header screen: the earlier pick, slider value and comment carried over, tagged from headers.html](images/carry.png)

### Finding a screen

Screens group into topics: a screen and its later versions (`layout.html`, `layout-v2.html`, …) are one topic. The frame number in the screen's header (`01 / 05 ▾`) counts topics and names the version you see. **‹ ›** (<kbd>Alt</kbd>+<kbd>←</kbd> / <kbd>→</kbd>) step from topic to topic and land on a topic's waiting version, else its latest.

- **Strip.** Click the frame number to open a strip of topic frames under the header. Each shows the topic number, its version count, ✎ and the number of comments, and its state (● waiting, ✓ and your pick once sent). A topic with more versions shows as a stack; click it to fan its versions out and open one.
- **Sheet.** <kbd>S</kbd> grows the strip into every topic, one row each with all its versions. Picking a frame opens it and shrinks the sheet back to the strip; <kbd>S</kbd> or <kbd>Esc</kbd> also shrinks it.
- **⌕ Go to.** <kbd>G</kbd> <kbd>S</kbd> finds a screen by name or topic number. The **Waiting**, **Sent** and **Commented** chips narrow the list. Arrow keys and <kbd>Enter</kbd> open one; <kbd>Esc</kbd> closes it. On a phone it opens as a panel over the pane.

Keys work while the pane has focus. <kbd>G</kbd> <kbd>S</kbd> does not fire while the screen itself has focus; <kbd>S</kbd> does.

![The screen strip open under the pane header: five topic frames, header-styles at v3 and waiting, the others with their picks](images/screen-strip.png)

![The header-styles stack fanned out: v1 and v2 sent with their picks, v3 waiting](images/screen-fan.png)

![The sheet: five topics, one row each, with every version and its pick](images/screen-sheet.png)

![The Go to finder with "nav" typed: both nav-layout versions with their picks](images/screen-finder.png)

![On a phone: the strip scrolls sideways under the screen header](images/phone-strip.png) ![On a phone: Go to as a panel over the pane, with nav typed](images/phone-finder.png)

## Comparing versions

**⇆ Compare**, under **View** in the screen's header, puts the screen next to an earlier one. It shows them side by side, as an onion skin (a slider sets how much of the newer screen shows through), or with a swipe line.

It starts with the screen's earlier version:

1. the one Claude said it replaces;
2. else the closest earlier `-vN` of the same name (`layout-v3.html` → `layout-v2.html` → `layout.html`);
3. else the screen shown just before.

Both pickers can change the pair.

**Diff** screenshots both screens in headless Chrome at the pane's width. It shows the overall match, the match per third of the screen and the differences in red. It uses the same browser as `compare_screen`, so it needs Chrome or Chromium (or `VC_CHROME`). The waiting screen stays loaded behind it, so its picks are kept.

![The compare view in swipe mode: the first header screen on the left of the line, version 2 on the right](images/compare.png)

**Comment** (C) and **Draw** (D) work on the newer screen of the pair, as on a screen in the pane. **Send to Claude** in the compare footer sends them, with the note beside it, as one chat message that names both screens. Drawn boxes go along as cropped images.

It answers no screen: the waiting screen still waits, and Claude can show a new version of the newer one. After Send the newer screen loads again, clean.

![The compare view: version 2 on the right with a comment pinned to option B2's title, Keep Save on the right, as in round 1; the footer reads 1 comment on headers-v2.html with the note Closer to the first round and Send to Claude](images/compare-notes.png)

## Live pane

The Live pane shows your running app. Open it with **● Live** (<kbd>L</kbd>), under **View** in the screen's header. While the session has no screen, **● Open your app live** shows in the empty pane, or in a strip across the top of the session while there is no pane yet.

Type a local URL such as `http://localhost:5173/` and press **Open**, or let Claude open one with `open_live`. Only addresses on this machine work (`localhost`, `127.0.0.1`, `[::1]`). The first time Claude opens a new address you get an approval card.

vc serves the app through a port of its own. So an app that refuses to be framed still shows, and its dev server's reload on save still reaches it.

When the app calls another local server, such as its API on another port, vc routes those calls through its port too. The server's CORS rules and the app's sign-in cookies then work as they do when you open the app directly. The first call to each such address asks you on an approval card, and a no holds until you open the app again.

Use the app as usual. The row above the app holds the width presets and **☾ Dark**, which work as for screens. Dark sets `color-scheme`, the `dark` class and `data-theme="dark"`.

### Notes on your app

To tell Claude about the app, use the tools in the row above it:

- **Comment** (<kbd>C</kbd>) on any element.
- **Draw** (<kbd>D</kbd>) a box, pen strokes or arrows.
- **Pick** (<kbd>P</kbd>) elements: click one, Shift-click to add more.

While commenting or picking, the app gets no clicks. Each note joins the list under the app, also across pages and reloads, until you press **Send to Claude** (with an optional message). **✕ Close app** in the pane's header stops vc from serving it.

Claude gets one chat message, even while it is working. Per note it holds the page, the element's selector, text, a few styles and an HTML excerpt. When the page carries one, it adds a hint at the element's source file: `data-inspector-*` attributes, `data-source`, or React's development build. Drawn areas come as cropped images of a fresh load of the page.

### Why an element is there

Each element you **Pick** also gets a card under it with the decision records that put it there. vc finds them from the element's source hint: the records that own that file, or that line. Without a hint, it finds the records whose build contract has a row whose selector the element sits in.

The card says what was picked and whether it followed the recommendation. Click the record to open it in vc's History panel, on its Decisions tab, with its mockup. When no record is found, or the source is outside the repository, the card says so; it never holds up the pick.

![The Live pane: the account page of a local app with a comment pinned to its subtitle and the Save changes button picked; the list under it holds both notes, the second with SaveButton.tsx as its source hint, and the bar under them a message and Send to Claude](images/live.png)

## Build contract

When you agree on a mockup that will become code, Claude sends its element inventory with `submit_contract`. It shows as a screen with one row per element: region, exact label, look, content, lines and what it replaces. Leave a row switched on if it is right. Switch it off and write what to change if not, then **Send**. Claude fixes the rows you flagged and sends the contract again until every row is agreed.

When the build is done, Claude calls `compare_screen` with the page's local URL. The first time it screenshots a new address (such as `http://localhost:5173`) you get an approval card. vc then shows a compare screen with:

- mockup and page side by side;
- an onion-skin slider and a swipe slider over the two;
- the differences in red;
- a match score overall and per ninth of the page;
- the contract rows it could check on the page (✓ or ✗).

When the mockup's pick was sent in a git checkout, the compare screen ends with a **Code** section: the files changed since that commit (committed or not, new files too), each linked to its diff.

Pick **Approve** only when the build matches, or **Needs work** with a note. Approve moves the contract to Approved and records the commit in `decisions.md`. Compare needs Chrome or Chromium; see the [README](../README.md#run-it).

### The contract chip

The chip at the right end of the screen's header follows the contract: **Agreed → Built → Compared → Approved**. It moves to Built when Claude edits files after the agreement.

If Claude ends a turn while the contract is agreed or built but not compared, vc sends it back once with a reminder to compare. The contract is saved as `contract-<mockup>.json` next to `results.jsonl`.

Contracts outlast the vc run. After Resume, `vc --continue`, a fork or a session Klådler brings back, the chip shows the latest contract of that session again, and the reminder to compare still applies.

### Save to repo

Once a build is approved, the chip offers **Save to repo**. It writes a decision record into the project (see [Decision records](#decision-records)):

- `docs/decisions/0007-layout.md` for people;
- `0007-layout.json` beside it for tools;
- the mockup copied to `0007-layout/mockup.html`.

Records are numbered after the highest one in `docs/decisions/`, at the top of the git repository, and never overwrite one. Nothing is written until you click it. The first save in a repository shows an approval card naming the folder; vc remembers your answer in `.visual-companion/decision-records.json`.

vc never commits the record: commit it with the build. After saving, the chip shows **Saved** and its tooltip names the file. The chip with **Save to repo** is in the screen's header in the version 2 image above.

## Decision records

A decision record keeps an approved build's decision true after the session: what you picked and why, the mockup it was built against, and the files it produced. vc reads records back when Claude works on those files, when you ask why code is the way it is, and in CI.

![History, Decisions tab: the records of the repository and the session's skill record, the active one open with its mockup copy and Markdown, and a Replaces 0002 chip](images/decisions.png)

### What Save to repo writes

Three things with one number and one name, in `docs/decisions/`:

- `NNNN-<mockup>.md`: the record for people.
- `NNNN-<mockup>.json`: the same record for tools. Both are written from one object, so they never disagree.
- `NNNN-<mockup>/mockup.html` and the `files/` it uses: the mockup exactly as Claude wrote it. Above 2 MB it is left out and the record says so.

The JSON's fields:

- `id`.
- `topic`: the mockup name without `-vN`, unless Claude names one.
- `status`: `active`, `superseded` or `revoked`.
- `supersedes` and `supersededBy`.
- `pick`: choices, labels, the recommendation and whether you followed it, your message, comments, scores and the other result fields.
- `rows`: the contract rows, with their selectors.
- `compare`: the page path without its origin, widths, themes, and the match per width and theme when you approved.
- `code`: the commit the contract was agreed at, the commit the build was approved at, and the files the build changed. Those are git's diff since the agreed commit plus the files Claude's edit tools wrote.

A `.md` with no `.json` beside it is a record from before vc wrote JSON. vc lists it as **legacy** and never checks it.

### Supersede and revoke

A new build of the same topic replaces the earlier decision. When you press **Save to repo** and an active record has the same topic, the chip already says **supersedes NNNN**. It says so too when Claude passed `supersedes: "NNNN"` to `submit_contract`. A card asks before anything changes.

- **Allow.** The new record says `supersedes: NNNN`, and the older one becomes `superseded` by it. Only its status changes (its JSON status fields and its `.md` status line), nothing else in either file.
- **Deny.** The new record is saved without touching the older one.

To withdraw a decision without a replacement, set its `status` to `revoked`, with a `revoked.reason` in its JSON and its `.md` status line. Commit `docs/decisions/` with the change.

### Seeing them

Klådler's History (⌘Y) lists the records under its **Decisions** filter, each with the session that saved it.

vc's own History panel has a **Decisions** tab: the repository's records newest first, with their status, filtered by file, topic or number. A record opens read-only with its mockup copy and its Markdown. **Replaced by** and **Replaces** step through a supersede chain. The panel opens from a record on a Live Pick card, and from ☰ History in the ⋯ menu of a narrow window.

Under the records, **Skill records in this session** lists the notes the `/vc:` skills saved (see [Skills](skills.md#files-the-skills-write)). These live in the session folder, not in the repository.

### Claude knows them

A new session starts with an index of the repository's active records in its prompt: number, topic, files and the pick, up to 40, newest first.

The first time in a session that Claude edits a file an active record owns, vc adds a note to that edit: the file implements decision NNNN, keep to it or say the change supersedes it. The note never blocks the edit. `/vc:redesign` and `/vc:suggest` read the records too.

## Skills

vc loads its own plugin, `vc`, into every session it starts, so these commands exist only in vc. Type `/vc:` in the message box to see them. Each one is explained step by step, with screenshots, in [Skills](skills.md).

- **[`/vc:redesign <page>`](skills.md#vcredesign)** takes one page, route or component from what hurts today to an approved build, one screen per step.
- **[`/vc:explain <area>`](skills.md#vcexplain)** maps a folder, file or symbol as lanes and boxes you comment and draw arrows on, and ends with a refactor plan. It edits no project file.
- **[`/vc:triage [<PR>]`](skills.md#vctriage)** goes through a GitHub pull request's review threads as cards with the code, a recommendation and a draft reply, and posts only the replies you approve.
- **[`/vc:suggest <question>`](skills.md#vcsuggest)** answers an open "how should I do X?" with two to four option cards to pick, score and mix.
- **[`/vc:debug <symptom>`](skills.md#vcdebug)** finds a bug's cause from an evidence board, hypotheses and probes you approve, then offers fixes with a regression test.
- **[`/vc:onboard [<role or goal>]`](skills.md#vconboard)** gives someone new to the repo a route through it in reading order, one card per stop to mark "got it" or "confused", and explains the confused ones again.
- **[`/vc:testgap [<folder>]`](skills.md#vctestgap)** shows where tests are missing as a heat map of churn times uncovered lines, then one card per gap with a test sketch to mark Write, Later or Skip. It writes no test.
- **[`/vc:postmortem <incident>`](skills.md#vcpostmortem)** writes up an incident without blame: a timeline from git, deploys and the logs you paste, corrected in place; causes you draw arrows between and weigh; and actions with owners.
- **[`/vc:upgrade [<package>]`](skills.md#vcupgrade)** plans dependency upgrades as one card per package with the breaking changes that touch the repo, then runs only the install commands on the plan you send, batch by batch, and stops at the first red check.
- **[`/vc:schema [<area or table>]`](skills.md#vcschema)** maps the data model as tables in lanes with their keys and relations, then gives a card per change with its draft migration SQL and risk to mark Do, Change or Drop. It runs no migration and edits no project file.
- **[`/vc:circuit [new [<folder>] | <sheet, .kicad_pro or .net file>]`](skills.md#vccircuit)** designs a new board with you (a brief, a block diagram, part picks with datasheet values, then the connection map) and writes it as a KiCad 10 project in a new folder, checked with `kicad-cli`. On an existing project it maps the schematic as parts in lanes with their pins and nets, then gives a card per finding to mark Do, Change or Drop. It never edits an existing design and runs `kicad-cli` only on a copy in a temp folder.
- **[`/vc:perf <command>`](skills.md#vcperf)** profiles a slow command, test or local URL with a command you approve, draws the profile as a flame graph, and tries the fixes you mark Try, with before and after times. It commits nothing.
- **[`/vc:api <route or resource>`](skills.md#vcapi)** changes an HTTP API: its endpoints as boxes, designs to pick or mix per endpoint, a contract of paths, shapes and status codes, then the build checked with requests to localhost on a ✓/✗ board.

If the plugin does not load, vc writes a warning to the session's log (Help › Reveal logs), and the `/vc:` commands are missing.

## Mixed picks are shown before they are built

When you take a part from another option (**Use this header**), you have not seen that combination yet. The quickest way to see it is **Show combined** on your pick before you send: then there is nothing to wait for.

Without it, vc refuses Claude's edits to files in the project folder, in every session and every permission mode. It tells Claude to show the combined screen first. Send that new version of the screen as a plain pick (no new mix, not **Defer** or **Ask**) and edits go through again. A screen with a new mix moves the check to that screen.

To build without the combined screen, tell Claude so. It then asks on a **Build without the combined mockup** card. **Allow** lets edits through for that screen; **Deny** keeps the check.

The check covers Edit, Write, MultiEdit and NotebookEdit. It also covers Bash commands that plainly write a project file: a redirection or heredoc into it, `tee`, `cp` or `mv` onto it, `sed -i`, `git apply`. A write vc cannot recognise in a command (`npm run build`, a script, a path built from a variable) is not checked; there the rule lives in Claude's instructions only. Files in vc's own artifact folder are never checked.

## Several questions at once

Claude and its subagents can each have a screen waiting at the same time, up to 8. They wait side by side, and you answer them in any order.

With two or more waiting, the screen's header shows **Inbox** with a count (<kbd>I</kbd>). Its list names each screen, who asked (Main, the subagent's description, or Terminal) and how long it has waited. The least sure questions come first (low, then medium confidence), then the oldest. Click one to open it; what you picked on the others stays put. After **Send**, the next one in that order opens.

A new screen opens by itself, unless you are in the middle of one: picked, typed or commented and not sent yet. Then it waits in the inbox, and a toast names it with **Open**. Each asker has one screen open: a new one from the same asker replaces its last. A subagent's screens close when it ends.

## Screens that do not wait

Some screens are for watching rather than answering: a progress board during a long build, a contract checklist that ticks itself off, findings you go through at your own pace. Claude shows those with `wait: false` and goes on working.

The screen stays in the pane like any other. Claude can update it in place (`update_screen`), and what you picked, typed or commented stays put when it does. When you press **Send**, your answer reaches Claude as a chat message, after the turn it is in.

**Stop** ends the turn but leaves such a screen open. A newer screen from the same asker, **Back to CLI** or a switch of session closes it.

## Questions

When Claude asks a question with `AskUserQuestion`, the options and their HTML previews appear in a card in the chat. Pick one, or type your own answer under **Other**.

![A question card in the chat: which side the navigation rail should sit on, with a preview of each layout and a field for your own answer](images/question.png)

## Approvals

Tools your permission rules don't already allow show up as a card in the chat:

![An approval card in the chat for a Bash command, saying what Always saves, with Review this turn, Deny, Always and Allow](images/approval.png)

- **Allow:** run it once.
- **Always:** run it and add the suggested rule for this session only.
- **Deny…:** refuse, with an optional note that Claude reads.

The same card also waits in Klådler's Needs you. The first answer wins.

## Subagents

While Claude's subagents (the Agent tool) run, Klådler shows a bar above the message box. It says how many run and how many wait on you, names the newest with its latest tool call, and shows how long it has run. **Stop** beside it stops that newest subagent; Claude's turn goes on.

![Klådler's chat with an Agent line for each subagent, one done and one running, and the bar above the message box: 1 agent running, Explore · Map the account settings page, Read · web/src/components/Toolbar.tsx, 49s and Stop](images/subagent-bar.png)

Click the bar, or press <kbd>⇧</kbd><kbd>⌘</kbd><kbd>A</kbd>, to open the **Subagents** panel. It lists every subagent of the session, newest first, with its status, time, tool calls and tokens. For the one you pick it shows the prompt, what the subagent wrote and each tool call as it runs. When the subagent ends you get its result (a foreground subagent) or its summary (a background one).

- **Stop** in the panel stops the subagent you picked. **Stop all** (<kbd>⌘</kbd><kbd>.</kbd>) stops every one that runs.
- **Close** (<kbd>Esc</kbd>) closes the panel.
- Under a subagent's steps the panel has a box for a note to Claude about it. **Pin** steps to quote them with it.

The note reaches Claude as a chat message naming the subagent, even mid-turn. You cannot write to a subagent directly, so Claude decides whether to pass it on (with SendMessage) or act on it.

The session keeps the last 300 steps of each subagent, and the list starts empty when you switch sessions.

![The Subagents panel over Klådler's window: a running Explore agent selected, with its notes and tool calls, a finished general-purpose agent in the list, and a box for a note to Claude](images/subagents.png)

## Model, effort and mode

Klådler's session menu, at the right end of the status bar, shows the model, the effort level and the mode in effect, and how full the context is (`Opus 5.5 · high · ctx 41%`). Click it to switch any of them mid-session; the change applies from Claude's next reply.

- **Default** in the Model and Effort rows goes back to what your settings say. **Reset to my settings** puts the model, the effort and the mode back to your Claude Code settings.
- **Effort** lists only the levels the selected model takes.
- **Mode** offers Ask (`default`), Accept edits (`acceptEdits`), Plan (`plan`) and Auto (`auto`), never `bypassPermissions`. A note under it says what the mode changes: Accept edits runs file edits without a card, and Auto lets a classifier approve most tools.

The menu always shows what Claude Code reports in effect, so a change it refuses snaps back with an error. The values carry over to a rewind, a fork from History, a new session and a resume.

## Alerts

Klådler's own alerts tell you when a session needs you: notifications, the Dock badge and a chime, set in Settings › Needs you & alerts.

vc adds a count to the window's title while it is hidden: `(2) Klådler` means two things happened, such as an approval card, a question, a new screen, a finished turn or an error. The count clears when you come back to the window. What was already there when the window connected or reconnected does not count.

vc has two more alerts of its own, both off until you turn them on:

- **Desktop notification:** shown by the system. Clicking a notification brings the window forward.
- **Sound:** a short chime.

Klådler's window doesn't show vc's Alerts control at full width. In a window narrower than 768 px, vc draws a phone bar, and its ⋯ menu has an **Alerts** switch that turns both on or off.

The choice is kept in the window's local storage (`vc.alerts`).

## Exporting a session

**⇩ Export**, under **View** in the screen's header, downloads the whole session as one HTML file (`<folder>-vc-<date>.html`) to share with someone who was not there. In a narrow window it is in the phone bar's ⋯ menu, and after Back it is in the top bar of the hand-over page.

The file holds every screen shown, in order, each as a static copy with your picks marked. Under each one is what you sent: the picks, the recommendation and whether you followed it, mixed-in parts, the answer (deferred or asked someone else), your message, the score table, and comments and drawings with their cropped images. Build contracts and approved builds come last. Screens you did not send are marked as such.

The file needs nothing else: images are inlined, and it opens offline in any browser. Nothing in it runs. Each screen sits in a sandboxed frame without scripts, and the page loads nothing from the network, so a screen's live parts (sliders, fields filled in, score buttons) show as Claude wrote them.

A copy is also saved as `export.html` in the session's artifact folder; the button's tooltip gives the path.

![An exported session: the header screen with option B marked as picked, and the pick, the recommendation, the note and the scores under it](images/export.png)

## Resuming

If Claude Code stops under vc (it crashed or was killed), the pane says the session stopped and offers **Resume session** and **New session**. Resume starts Claude Code again on the same session, in place: the chat and the screens stay, and the conversation goes on under the same session id.

Klådler brings back the sessions that were open when it quit, resumed in place. When vc itself stops (Klådler quit, or Claude Code stopped), it also writes how to continue to the session's log (Help › Reveal logs):

```text
To continue this session, at Klådler's repository root: npm start -- --dir ~/projects/shop-web -- --continue
  (or in a terminal: claude --resume <session-id>)
```

`--continue` reads the last session vc ran in that folder from `.visual-companion/last-session.json` in the artifact folder. It resumes that session in place, with the same trust answer. It refuses another folder, since Claude Code keeps sessions per folder.

After **Back to CLI** the terminal may be appending to the same session, so `--continue` continues it as a copy instead. `--continue --force` resumes it in place once you have closed the terminal session.

## Leaving

**Back to CLI** (<kbd>⇧</kbd><kbd>⌘</kbd><kbd>E</kbd>) hands the session to a terminal. It is in Klådler's session menu, at the status bar's right end; the key or the menu item opens a dialog that lists what is still waiting. In a narrow window it is also ⟲ Back to CLI in the phone bar's ⋯ menu.

**Stop and hand over** (<kbd>⌘</kbd><kbd>↵</kbd>) denies anything still waiting, stops the turn and replaces the session's view with a hand-over page. The page shows the `claude --resume` command that continues the session in a terminal, with **Copy**. **Stay** (<kbd>Esc</kbd>) closes the dialog.

For a past session, Klådler's History (⌘Y) has its own **Back to CLI**: it copies `cd <folder> && claude --resume <id>` and stops nothing.

### Back from a copy

Started with `--fork`, vc runs a copy of your session and never writes to the original. Back returns to the original, not to the copy.

vc writes `handback.md` in the session folder with the copy's session id, the last pick, each build contract's state and file, the decision log and Claude's last reply. The hand-over page shows one line that names it: copy it into the session. `--back-to copy` hands over the copy instead; the original is then the older one.

When vc was started from a Claude desktop app session, Back shows the original session where it is (`claude://code/continue`), so no second copy appears in the app's sidebar. The README's [Run it](../README.md#run-it) has the details.

### Closing the window

On macOS, closing Klådler's window only hides it: sessions, their cards and their waiting screens keep running. Quitting Klådler denies open approvals and cancels a waiting screen. The next launch brings the session back, and the screen waits again.
