# Board renders

The canvas boards (docs/design/README.md's view list names them) rendered to PNG at 1440×900, one per theme where
the canvas draws both. `npm run compare` puts the build beside them (decision 0013).

To render a board again after the canvas changes: serve the board's `.dc.html` with the canvas type's runtime over
HTTP, open it in Playwright at 1440×900, screenshot it as `<Board>-<mocha|latte>.png` here, and say in the PR which
boards changed.

History's key became ⌘H on 2026-12-31 ([#2818](https://github.com/snuffish-labs/moonvane/issues/2818)). In the
boards that showed ⌘Y on the History entry at the foot of the sidebar the app had before More's menu (more than 200,
among them the Tour's with that sidebar in its example frame), only the letter in the key chip was changed that day, in
the picture itself and in the chip's own colours. Nothing else in those pictures was drawn again: each is as old as it
was.

The `AP-*` boards are the running app beside a session (LD3), taken from the build in Mocha and Latte on 2026-12-29, after
Snuffish picked direction A, *Beside the chat*, that day ([#2370](https://github.com/snuffish-labs/moonvane/issues/2370)):
its page, the page while Claude uses it (LD4, [#2371](https://github.com/snuffish-labs/moonvane/issues/2371)), the page in a phone's size, a server that starts, one that ended, a page nothing answers for, and a project that
hasn't said how its app starts. `AP-button` is the button that opens it
([#2386](https://github.com/snuffish-labs/moonvane/issues/2386)), which Snuffish picked the same day.

The `TE-*` boards are a session's terminals under its conversation (LD6), taken from the build in Mocha and Latte on
2026-12-29, after Snuffish picked *A · Under the conversation*.

The `CU-*` boards are another app on the computer beside a session (CU2), while Claude uses it and after, taken from the
build in Mocha and Latte on 2026-12-29, after Snuffish picked direction A, *Beside the chat*, that day
([#2398](https://github.com/snuffish-labs/moonvane/issues/2398)). The calculator is a drawing. `CU-read` is the same on Linux,
where there is no picture (CU5): direction A, *What Claude reads, live*, drawn on the build and picked by Snuffish on
2026-12-30 ([#2401](https://github.com/snuffish-labs/moonvane/issues/2401)). `CU-shared` is that with direction C, *A live picture you
share*, which they picked with it; the bar over the words in `CU-read` is C's too.

`MB-waiting` is the menu bar's icon with nothing waiting and with something, on a tinted, a dark and a light Mac bar and a Linux
panel, and enlarged. It is drawn from the icon's own paths on 2026-12-29, after direction *C · An orange tile* that Snuffish
picked for [#2406](https://github.com/snuffish-labs/moonvane/issues/2406). The icons beside it are drawn in. The bar has no
Mocha or Latte, so there is one file.

The `LB-make-*` and `LB-drafts*` boards are making a template and the Library's Drafts shelf (LB11), drawn on the build in
Mocha and Latte on 2026-12-31, after Snuffish picked *D · A session or a view* that day
([#2789](https://github.com/snuffish-labs/moonvane/issues/2789)). `LB-make-view` has a form for a bar chart under Steps. The
later pick, a line for each step, stands over it: *Making a template* in the [view list](../README.md#views). `LB-make-session`
has ↵ on Name and save, where the build has ⌘S: ↵ sends the message.

The `LB-edit*` boards are changing a template (LB7), after direction *A · The view for making one* that the user picked from three
on 2027-01-01 ([#2780](https://github.com/snuffish-labs/moonvane/issues/2780)), drawn on the build in Mocha and Latte that day:
a change that is fine, one with a mistake, and the Library once you left it. `LB-edit` and `LB-edit-mistake` were updated on
2027-01-01 with KDL syntax highlighting in the source field, after direction *D · Split band + calm strings* (a mix of A, B and C).

The `NB-*` boards are a newer build at the sidebar's foot with what is new in it, in the full sidebar and on the rail. They are
the left 400px of the window, taken from the build in Mocha and Latte on 2026-12-29, after Snuffish picked direction A, *At the foot
of the sidebar*, that day ([#2377](https://github.com/snuffish-labs/moonvane/issues/2377)). The changes are made up.

The `GS-*` boards are the guided start on a new computer, one step or failure each, taken from the build in Mocha and Latte on
2026-12-29. The build follows direction *A · A guided start* which Snuffish picked from three for
[#2329](https://github.com/snuffish-labs/moonvane/issues/2329). The accounts and repositories are made up.

The `CT-*` boards come from the [chat canvas](https://claude.ai/artifact/2DCvcgvXvZVLH5dwLZvrEW). `CT-open`, `CT-wide`,
`CT-narrow` and `CT-phase` are whole windows, one file per theme; `CT-narrow` is 900 wide. The `CT-state-*` files show
one state each, Mocha beside Latte in one file. `CT-yours`
is the close-up *Everything on your side*, drawn in Mocha only.

`CT-slash` is the `/` menu in the message box, scrolled to its fourteenth command, and `CT-slash-narrow` the same in a window 900 wide,
where the menu is under 560px. Both are drawn over the build in Mocha and Latte on 2026-12-28, after direction *2 · Names left,
the picked one in full right* that Snuffish picked for [#2142](https://github.com/snuffish-labs/moonvane/issues/2142). The commands
are made up.

`CT-aside` is the answer to a question on the side in a card over the message box, and `CT-aside-beside` the same in a tab beside the
chat. Both are taken from the build in Mocha and Latte on 2026-12-29, after directions *A · Over the message box* and *B · Beside the
chat*, which Snuffish picked together for [#2380](https://github.com/snuffish-labs/moonvane/issues/2380).

`CT-files` is the `@` menu in the message box, taken from the build in Mocha and Latte on 2026-12-29, after direction *A · One line for
each file* that Snuffish picked for [#2374](https://github.com/snuffish-labs/moonvane/issues/2374). The files are made up.

`V-Trust-worktree` is the trust card in a worktree MoonVane made, taken from the build in Mocha and Latte on 2026-12-29, after
direction *A · The box means the repository* that Snuffish picked for [#2419](https://github.com/snuffish-labs/moonvane/issues/2419).
The folder and its settings are made up.

`NY-held` is Needs you with an approval you just answered, held until your next press. It is drawn over the build in Mocha and Latte on
2026-12-30, after direction *B · At your next press* that Snuffish picked for
[#2565](https://github.com/snuffish-labs/moonvane/issues/2565). The sessions are made up.

`CT-question` is the second of four questions in one, with what you want instead in the message box. It is drawn over the build
in Mocha and Latte on 2026-12-28, after direction *B · Write instead, in the message box* that Snuffish picked for
[#2300](https://github.com/snuffish-labs/moonvane/issues/2300).

`CT-approval` is an approval and `CT-surface` a surface Claude waits for, both with what you want instead in the message box. They
are drawn over the build in Mocha and Latte on 2026-12-29, after direction *A · The same as for a question* that Snuffish picked for
[#2313](https://github.com/snuffish-labs/moonvane/issues/2313).
`CT-approval` and `CT-app` got ⌘↵ on Allow on 2026-12-30, drawn over the build after direction *A · The same key as in Needs you*
that Snuffish picked for [#2568](https://github.com/snuffish-labs/moonvane/issues/2568).

`CT-starting` is a new session while Claude Code starts, with a message half written, and `CT-starting-sent` the same once
it is sent. They are drawn over the build in Mocha and Latte on 2026-12-30, after direction A, which
[Snuffish picked](https://github.com/snuffish-labs/moonvane/issues/2582).

`CT-app` is the card that lets Claude use another app on the computer (CU2), drawn over the build on 2026-12-29: an approval
that names the app, with its id, what you allow, the key that stops Claude, and that this app can run commands.

`CT-held` is the same four questions once you answered them in Needs you, which still holds the answer. It is drawn over the build in
Mocha and Latte on 2026-12-29, after direction *C · Folded to one line, with Undo* that Snuffish picked for
[#2332](https://github.com/snuffish-labs/moonvane/issues/2332). The pointer is on Undo.

`CT-compact` is a session opened again after Claude Code compacted its conversation, and `CT-compact-open` the same with
the summary open. Both are drawn over the build in Mocha and Latte on 2026-12-28, after direction *A · A row where it was
compacted* that Snuffish picked for [#2166](https://github.com/snuffish-labs/moonvane/issues/2166). The summary is made up.

`CT-compacting` is an open chat while a `/compact` you sent runs, and `CT-compacting-itself` one where Claude Code compacts by
itself in a turn. Both are drawn over the build in Mocha and Latte on 2026-12-28, after direction *A · The same row, right
away* that Snuffish picked for [#2214](https://github.com/snuffish-labs/moonvane/issues/2214).

`TD-steps` is every step of a turn in its dialog, and `TD-row` one step in the small popup at its row in the receipt. Both
are drawn over the build in Mocha and Latte on 2026-12-29, after directions *D · List and step* and *F · Small popup at the row*,
both of which Snuffish picked for [#2338](https://github.com/snuffish-labs/moonvane/issues/2338). `TD-steps` was drawn again on
2026-12-30, after direction *A · The same window, only smaller* that Snuffish picked for
[#2606](https://github.com/snuffish-labs/moonvane/issues/2606). The turn is made up.

The `TL-*` boards come from [Three looks for MoonVane surfaces](https://claude.ai/artifact/E6qBbMJW8jAt91kUWUKG9u),
direction *Tiles* ([decision 0057](../../decisions/0057-surfaces-in-tiles.md)). Each shows one group of surface
elements, Mocha beside Latte in one file. `TL-top` and `TL-end` are the top and the end of a whole surface, and
`TL-new-dsl` shows the ideas that need new syntax.

The `PL-*` boards draw direction 1, *List and panel*, of
[the canvas with three directions](https://claude.ai/artifact/WLbqvRn8KNdRwp6iE7uHNg)
([decision 1710](../../decisions/1710-the-picked-pull-request-stands-beside-the-list.md)). `PL-list` is the view itself
and the others show one state each, at 1440×900 in both themes. Some also come as `-narrow` (900 wide, drawn with the
whole sidebar where the app folds it) and `-ultrawide`. `PL-find-none`, `PL-first`, `PL-empty`, `PL-failed` and `PL-out`
show no list, so they are still those of
[the canvas before it](https://claude.ai/artifact/3oL65aw6AgYM32nBZzwXVw).
`PL-list`, `PL-own` and `PL-folds` were taken from the build on 2026-12-25, after the picks of
[#1730](https://github.com/snuffish-labs/moonvane/issues/1730): the counts on the tabs with their key, the keys at the foot
that act on the picked line, and in `PL-folds` the panel of the updates that go together. They win over the other `PL-*`
boards on those three. They were taken again on 2026-12-26 with underlined tabs
([decision 1852](../../decisions/1852-top-level-lists-have-underlined-tabs.md)), and win on those too.

`PL-reading-second` is the list while Claude reads the second review, drawn over the build on 2026-12-28 after direction A,
*How far Claude is*, that Snuffish picked from three for [#2038](https://github.com/snuffish-labs/moonvane/issues/2038).

`PL-pushed` is the list with one of yours that a teammate pushed to after the approval, drawn over the build on 2026-12-28
after direction B, *Goes to Needs you until you have seen it*, that Snuffish picked from three for
[#1859](https://github.com/snuffish-labs/moonvane/issues/1859). It stands last in its group in the build, after comments to
answer.

`PL-merge-pushed` is the merge dialog over it, drawn over the build on 2026-12-29 after direction B, *A note of its own on
top*, that Snuffish picked from [three](https://claude.ai/artifact/2FGcwbmHTj4ibEbHU33D2V) for
[#2261](https://github.com/snuffish-labs/moonvane/issues/2261).

`PL-draft` is the list with a draft of yours picked, drawn over the build, and `PL-mark-ready` the dialog that asks before it is
marked ready, taken from the build that matched its drawing, both on 2027-01-01 after direction 1A, *In Pull requests, asks first*, that Snuffish picked from
[three](https://claude.ai/artifact/GvZXajpEFyxh5uD1DvjjJ5) for
[#2657](https://github.com/snuffish-labs/moonvane/issues/2657).

`V-Review` and `CL-review` were taken from the build on 2026-12-26, after D3 of
[#1730](https://github.com/snuffish-labs/moonvane/issues/1730): Unified or Split in the header, `/` on the filter, and the keys at
the foot. In a narrow window both open their file list as `F-Narrow-pr` does.

`V-edit` is that review with lines being changed by hand, taken from the build on 2026-12-29 after direction *A · In the
diff*, that Snuffish picked from [three](https://claude.ai/artifact/BW9bnmrNYquatcoWpBkHuC) for
[#2381](https://github.com/snuffish-labs/moonvane/issues/2381).

`PRD-Overview` was drawn over the build on 2026-12-26, after direction C that Snuffish picked for
[#1809](https://github.com/snuffish-labs/moonvane/issues/1809). Its head, with the tabs beside the number, wins over the head on
the other `PRD-*` boards and `V-PR`, which are older; the rest of those boards holds.

`F-Author` is the page on `--surface` with the cards and the reviewers raised on it, the tabs with their key, and the keys at
the foot, after the picks of [#1730](https://github.com/snuffish-labs/moonvane/issues/1730). It was taken from the build again on
2026-12-27, with the *Checks* and *Iterations* tabs of the pick below. The tabs' counts and the foot follow the same picks in
the build of the `PRD-*` and `V-PR` boards, which are older. On 2026-12-30 it was taken from the build once more, with *Your own
open comments* under the reviewers', after direction *A · Under the others* that Snuffish picked from three for
[#2616](https://github.com/snuffish-labs/moonvane/issues/2616). The other `F-Author-*` boards have none of your own.

`F-Author-checks` is its Checks tab, drawn over the build on 2026-12-27 after direction *A · Two new tabs* that Snuffish picked
from three for [#2077](https://github.com/snuffish-labs/moonvane/issues/2077). Its Needs you count leaves out the failed build,
which the app counts.

`F-Author-iterations` is its Iterations tab, drawn over the build on 2026-12-27 after the same pick: a review's Iterations tab
without Claude's note, beside the reviewers.

`F-Author-files` is its Files tab: the shell every review has, after D3 of the picks of #1730. It was taken from the build again on
2026-12-27, with all four tabs.

On 2026-12-28 these four were taken from the build again: your own pull request opens without a session, with *Start with
Claude* in its head, after direction *C · You choose in the palette* that Snuffish picked from three for
[#2138](https://github.com/snuffish-labs/moonvane/issues/2138). `F-Author-session` is the same page over its session once one
started, and `F-Author-palette` the palette's keys on it. `F-Author-trust` is that page while its session asks whether to load the
repository's settings, as the same drawing has it.

`F-Author-reply` is its reply box with the ways to reply open, taken from the build on 2026-12-27 after direction B of
[#2048](https://github.com/snuffish-labs/moonvane/issues/2048), which Snuffish picked here too
([#2117](https://github.com/snuffish-labs/moonvane/issues/2117)). `PL-merge` was taken again the same day for the same
reason, with the ways to merge open.

`F-Author-waiting` is that page once the tag *Waiting for Reviewer* is set. It and *When you are done* on `F-Author` were drawn over
the build on 2026-12-28, after direction *A · Its own button* that Snuffish picked from three for
[#2246](https://github.com/snuffish-labs/moonvane/issues/2246); `GH-yours` and the other `F-Author-*` boards with the reviewers were
taken from the build again with it.

The `PN-*` boards come from [the *Phase plans from scratch* canvas](https://claude.ai/artifact/JWfcxBbRYkuLPWAYjpKpmt), at
1440×900 in both themes: `PN-menu` is home's, `PN-run-here` the *Run a phase* dialog over a session, and
`PN-running-here` that session once it runs the phase.

`I-Plan` is the plan strip and the Plan pane as they are now, drawn by hand on 2026-12-23 over the window around them, at
1440×900 in both themes ([#1406](https://github.com/snuffish-labs/moonvane/issues/1406)); Hand off
was taken off its strip on 2026-12-26, as Snuffish asked. It wins over the strip and the pane on `I-Phase`, `I-Handoff`, `I-Next`, `CT-phase` and `PN-running-here`, which are older; the rest of those boards holds.

`OP-strip` is the strip over the chat with a pushed branch that has no pull request yet, and `OP-strip-plan` the same in a
session that runs a plan. Both are drawn over the build on 2026-12-27, in Mocha only, after direction *A · On the strip over
the chat* that Snuffish picked for [#2104](https://github.com/snuffish-labs/moonvane/issues/2104).

`OP-status` is the same strip once the branch has a pull request with comments to answer, and `OP-status-draft` while it is a
draft whose build failed. Both are drawn over the build on 2026-12-27, in Mocha only, after direction *B · How it is doing* that
Snuffish picked for [#2106](https://github.com/snuffish-labs/moonvane/issues/2106). The count beside Pull requests in
the sidebar is 1 in the app, as the example's inbox has that pull request.

`OP-merged` is the same session once that pull request was merged, marked done by itself. It is drawn over the build on
2027-01-01, in both themes, after direction *2A · Row and strip, done by itself* that Snuffish picked for
[#2656](https://github.com/snuffish-labs/moonvane/issues/2656).

`CT-state-plan-done` is `CT-state-phase` with the card of a finished plan drawn over it by hand
([#1416](https://github.com/snuffish-labs/moonvane/issues/1416)).

`AW-asked` is board *5A* of the [While you're away canvas](https://claude.ai/artifact/84C14fQi3mNEcu5DAeC3vp), at 440×396 and
twice the pixels: a sketch of the group alone, so the build beside it is the whole window.

`New-session-folders` is New session with the folder's menu open and a second folder ticked, taken from the build on 2026-12-29
after two picks of Snuffish's for [#2375](https://github.com/snuffish-labs/moonvane/issues/2375): *A · Tick them in the folder's
menu*, then *A · The row starts there, its box adds it* from [three](https://claude.ai/artifact/WHwqL5QSBtTaQYrVkB7xMA).

`New-session-when` is New session with the clock's menu open on Weekdays and a session on a schedule in the sidebar, taken
from the build on 2026-12-29 after Snuffish picked *A · Pick when, on New session* from
[three](https://claude.ai/artifact/LRKAAaQkqsTCWVN6G2ihwD) for [#2376](https://github.com/snuffish-labs/moonvane/issues/2376).
Its clock before Send wins over the row without one on every older board of home. Taken again on 2026-12-31 with a time field in
24 hours ([#2523](https://github.com/snuffish-labs/moonvane/issues/2523)). Every time the app writes is in 24 hours, also where
an older board says AM or PM.

`Scheduled-not-over` is a schedule's menu while its last run waits for you, taken from the build on 2026-12-31 after Snuffish
picked *A · In the menu, before you press* for [#2523](https://github.com/snuffish-labs/moonvane/issues/2523).

`Schedule-trust` is New session after Schedule in a folder with settings nobody trusted, taken from the build on 2026-12-31
after Snuffish picked *A · Ask when you press Schedule* for [#2519](https://github.com/snuffish-labs/moonvane/issues/2519).

`New-session-starting` is New session while Claude Code starts for what you write, and `New-session-ready` the same once it is
ready. Both are drawn over the build in Mocha and Latte on 2026-12-31, after direction *A · When you begin to write* that
Snuffish picked for [#2672](https://github.com/snuffish-labs/moonvane/issues/2672).

`New-session-mode` is New session with the mode's menu open, drawn from the build on 2026-12-27 after Snuffish asked for it
in the layout of the model's.
`New-session-model` is New session with the model's menu open, drawn from the build on 2026-12-26 after Snuffish asked for it
in the layout of the menu of where a session runs (`CO-where`).

The `CO-*` boards come from [the coordinator's clickable prototype](https://claude.ai/artifact/EjoJhRfiUJykw6NiobjYqj)
([#1333](https://github.com/snuffish-labs/moonvane/issues/1333)), at 1440×900 in both themes: one made-up day, a screen per
state. `CO-new` is home with Coordinate picked, and `CO-where` has the menu open. Both were drawn again from the build on
2026-12-24, after direction *A · One picker for where it runs* that Snuffish picked; its row of buttons wins over the one
on the older `New-session`, `New-session-folders`, `First-run`, `F-Empty-Start` and `PN-menu` boards. `CO-pick` is home
with another mode and model picked than the repository's coordinator has, drawn over the build on 2026-12-25 after the
direction the user picked ([decision 1747](../../decisions/1747-a-new-pick-counts-for-a-coordinator-that-exists.md)).
`CO-session`, `CO-session-asks`, `CO-session-asked`, `CO-session-ended`, `CO-folder-gone`, `CO-session-taken-back`, `CO-session-done` and
`CO-session-report` are a session the coordinator started, and `CO-needs-card`, `CO-needs-asked`, `CO-needs-stuck` and `CO-needs-quiet` are Needs you. The others are the
coordinator's own view; `CO-two` is `CO-working` with a second folder in *Works in*.

`CO-proposes-plan` is `CO-proposes` with #4215 in five phases, and `CO-phases-edit` the same after Edit a brief. They are taken
from the build in Mocha and Latte on 2026-12-30, after direction *A · One row per plan* that Snuffish picked from three for
[#2579](https://github.com/snuffish-labs/moonvane/issues/2579).

`CO-plan` is `CO-working` with #4215 on the third phase of its plan. It is taken from the build in Mocha and Latte on
2026-12-30, after direction *A · One row per plan* that Snuffish picked from three for
[#2578](https://github.com/snuffish-labs/moonvane/issues/2578).

`CO-folders-back` is the coordinator after a launch that made three sessions' folders again. It is taken from the build in
Mocha and Latte on 2026-12-31, after direction *A · They come back by themselves* that Snuffish picked from three for
[#2676](https://github.com/snuffish-labs/moonvane/issues/2676).

`CO-folded` and `CO-unfolded` are the sidebar's left 400px with a coordinator's sessions folded and not. They were drawn over
the build on 2026-12-29, after direction *A · Arrow on the coordinator* that Snuffish picked from three for
[#2459](https://github.com/snuffish-labs/moonvane/issues/2459). Its arrow is on every coordinator's row, which the older
boards draw without one.

`SU-tree` is the sidebar's left 400px with sessions under the one that started them: several levels deep, folded with one that
needs you, and in a split. It was drawn over the build on 2026-12-31, after direction *B1 · Thin tree* that Snuffish picked
from three for [#2799](https://github.com/snuffish-labs/moonvane/issues/2799).

`SU-clear-menu`, 560px wide, is the View menu with Clear sessions at its end, which `WV-menu` is drawn without, and
`SU-clear` the dialog it opens. They were drawn over the build on 2026-12-31, after direction *1 · Pick from a list* that
Snuffish picked from [three](https://claude.ai/artifact/QmBCdaNFERrxREFM6bYP83) for
[#2805](https://github.com/snuffish-labs/moonvane/issues/2805).

`K-leader`, the Space panel, and `K-command`, the command line's list, were taken from the build in Mocha and Latte on
2026-12-31, when History's key became ⌘H ([#2818](https://github.com/snuffish-labs/moonvane/issues/2818)): both show that
key. Until then they were renders of the canvas, with the sidebar and the name the app had when it was drawn. `SU-clear`
was taken again that day for the same key in its sentence.

`CO-still-runs` was drawn over the build on 2026-12-28, after direction *A · It works, and says on what* that Snuffish picked
from three for [#2248](https://github.com/snuffish-labs/moonvane/issues/2248).

`CO-pictures` was drawn over the build on 2026-12-28, after direction *A · On the session's row* that Snuffish picked from
three for [#2158](https://github.com/snuffish-labs/moonvane/issues/2158).

`CO-landing`, `CO-pushed`, `CO-landing-failed`, `CO-landed` and `CO-uncommitted` were drawn over the build on 2026-12-28, after
direction *A · Landing opens them* that Snuffish picked from three for
[#2254](https://github.com/snuffish-labs/moonvane/issues/2254). `CO-pushed` and `CO-landing-failed` are on GitHub, and the
others in Azure DevOps.

On 2026-12-29 `CO-left-out` was drawn over the build, and the tick was drawn on the rows of those five, after direction
*A · Tick what goes* that Snuffish picked from three for
[#2424](https://github.com/snuffish-labs/moonvane/issues/2424).

`CO-done`, `CO-done-pushed`, `CO-done-opened` and `CO-done-failed`, and `CO-out`, `CO-out-pushed`, `CO-out-opened` and
`CO-out-failed`, were drawn the same day after the same direction: what the coordinator's turn and the strip over one of its
sessions say, from "all are done" to its open pull request.

`CO-session-done` and `CO-session-report` were drawn over the build on 2026-12-27, after direction *A · A message of its own*
that Snuffish picked from three for [#2130](https://github.com/snuffish-labs/moonvane/issues/2130): the report to the
coordinator is a block under the answer. They were then taken from that build, which matched the drawing.
`CO-session-report` is a longer report, with something left.

`CO-session-asks` is a session's question with its answers, taken from the build in Mocha and Latte on 2026-12-30, which
matched direction *B · MoonVane asks, over the message box* that Snuffish picked from three for
[#2558](https://github.com/snuffish-labs/moonvane/issues/2558). `CO-session-asked` was taken again then: its question is only
in Claude's words, so it has no buttons. `CO-needs-stuck` is Needs you with such a question the work can't go on without,
taken from the build in both on 2026-12-30: it is the row and the open entry of `CO-needs-asked`, with the ring and the
group of a question card.

`CT-rewind-asks` is `CT-wide` after Rewind to here on its newest message. It is drawn over the build in Mocha and Latte on
2026-12-29 after *A · Asks first, with the files*, which Snuffish picked from
[three](https://claude.ai/artifact/SjVnywuxDuXgxV6rGUhkx1) for [#2378](https://github.com/snuffish-labs/moonvane/issues/2378).
The drawing said "You changed it too"; the build says "You or a command changed it", since MoonVane can't tell the two
apart, nor whether Claude changed the file as well.

`CT-remove-asks` and `CT-removed` are `CT-wide` with its second turn asked about, and removed. They are drawn over the build in
Mocha and Latte on 2026-12-29 after *1B · Right-click, and it asks first* and *2A · A line with Put back*, which Snuffish
picked from [three and three](https://claude.ai/artifact/6ASN9qDGJ43xa2UEWg84UH) for
[#2387](https://github.com/snuffish-labs/moonvane/issues/2387). The words about files are the build's, which hold for any turn.

`CO-archive-asks` and `CO-archive-later` are `CO-session` after ⌘⌫, drawn over the build on 2026-12-26, after direction *A · Asks first*
that Snuffish picked for [#1798](https://github.com/snuffish-labs/moonvane/issues/1798).
`CO-cli-asks` and `CO-cli-later` are the same after ⇧⌘E, taken on 2026-12-29 from the build of direction *A · Asks first, as Archive does*
that Snuffish picked for [#1823](https://github.com/snuffish-labs/moonvane/issues/1823).

The `AC-*` boards are drawn over the build on 2026-12-26 at 1440×900 in both themes, after direction *1 · The change is in the card* that
Snuffish picked for [#1939](https://github.com/snuffish-labs/moonvane/issues/1939).

The `RN-*` boards are drawn over the build on 2026-12-26 at 1440×900 in both themes, after the recommended directions of round two
that Snuffish picked for [#1934](https://github.com/snuffish-labs/moonvane/issues/1934): `RN-newer`, `RN-shared` and `RN-deleted` are
Review while files change, in a shared folder and of a deleted file; `RN-branch` has a switched branch, a subagent at work and a
rebase on the rows and the line over the message box; `RN-commands` is Needs you and `RN-kept` History. The build's words win in
`RN-newer`, which can't know that it was Claude.

The `QA-*` boards are drawn over the build on 2026-12-26 at 1440×900 in both themes, after direction *2 · ⌘Q asks first, and can wait*
that Snuffish picked for [#1940](https://github.com/snuffish-labs/moonvane/issues/1940): the question, MoonVane waiting for the
sessions, and the window after Quit now. `QA-crash` is the running app with direction *A · Under Working, with other
words*, which Snuffish picked on 2026-12-31 ([#2771](https://github.com/snuffish-labs/moonvane/issues/2771)).

The `SR-*` boards are the sidebar's rail with 3, 10 and 25 made-up sessions, the left 400px of a window 800px tall, at
twice the pixels ([#1431](https://github.com/snuffish-labs/moonvane/issues/1431)). They were drawn over the build on
2026-12-24, so they are for the rail and the cards beside it; the title bar and the chat are filler. In the
app workspaces that need you come first, so Cart stands above Date there.

The `FT-*` boards come from [*File tree: three directions*](https://claude.ai/artifact/JAfG4GFL3ravYkJbFHBQ5z), direction 2
([#1400](https://github.com/snuffish-labs/moonvane/issues/1400)), at 1440×900 in both themes, with made-up files. They are
for the file list and, in `FT-suggested` and `FT-folders`, the header and the chapter's block in
the context rail; the diffs beside them are filler. `FT-states` holds a file in every state, and `FT-folded` has the keys
on a row. On the canvas a name that is cut leaves a gap before its ending that the build doesn't keep.
`FT-session`, `FT-filter`, `FT-no-match`, `FT-scrolled`, `FT-folded` and `FT-suggested` were taken again from the build on
2026-12-27, after the picks of [#1730](https://github.com/snuffish-labs/moonvane/issues/1730) and
[#1809](https://github.com/snuffish-labs/moonvane/issues/1809). Their head and foot win over those of `FT-states`, `FT-narrow`
and `FT-folders`, which are older; the rest of those boards holds.
`FT-missed` and `FT-reading` were drawn over the build on 2026-12-28, from Snuffish's picks of that day in
[*What Claude read in a pull request*](https://claude.ai/artifact/SC2pTFAb49pWG4sYAg4Anz): direction B, in the file list, with
its third wording, a sentence under the chapter ([#2282](https://github.com/snuffish-labs/moonvane/issues/2282)). They
are for the chapters' rows and the chapter's block in the rail; the diffs are filler.
`FT-read` and `FT-read-so-far` were drawn the same way that day, from the panel in direction C of the same drawings, which
Snuffish asked for too ([#2293](https://github.com/snuffish-labs/moonvane/issues/2293)). They are for the foot and what it opens.

The `QT-*` boards come from [*Quote text in a session*](https://claude.ai/artifact/WYf52v3f4bzGxpB4kLvyj9), section *A note
over the text* ([#1534](https://github.com/snuffish-labs/moonvane/issues/1534)), in both themes at twice the pixels. They
draw the chat alone, 627px wide, and `QT-sent` 1278px. They are for the notes; the turn around them is filler.

The `CL-*` boards are drawn by hand over the built window on 2026-12-24, at 1440×900 in both themes
([#1551](https://github.com/snuffish-labs/moonvane/issues/1551)): a cloud session from New session to Bring home, with
the states [decision 1546](../../decisions/1546-cloud-sessions-show-their-state-from-github.md) gives its row. The
first drawings, on [*Cloud sessions from MoonVane*](https://claude.ai/artifact/QgUT3FX53bF2sggfaeguii), show states
the record dropped; these win. `CL-new` and `CL-cant` were drawn again from the build on 2026-12-24, on the menu of where a
session runs that Snuffish picked (`CO-where`): Run in cloud is row 4 of it, and its lines stand under the buttons as a
new worktree's do. `CL-cant` has the menu open on a folder claude.ai can't clone, with the reason in the row, which
Snuffish picked from three drawings the same day ([#1552](https://github.com/snuffish-labs/moonvane/issues/1552)).
`CL-asks` was drawn again from the build on 2026-12-24: the first drawing had Skip on the only card and counted what
waits in the status bar, which no card in Needs you does.
`CL-review` is Review of a cloud session as Snuffish picked it from three drawings on 2026-12-24
([#1557](https://github.com/snuffish-labs/moonvane/issues/1557)): the branch read here, with no comments. It is taken
from the build.
`CL-home` is a cloud session that was brought home, as Snuffish picked it from three drawings on 2026-12-24
([#1558](https://github.com/snuffish-labs/moonvane/issues/1558)): a line in the cloud row, and the local session a row
of its own. That row stands right under it as "On this computer", and `CL-told` has your task on top of what that session
was told, both picked from three drawings on 2026-12-26 ([#1839](https://github.com/snuffish-labs/moonvane/issues/1839)).
`CL-home`, `CL-since` and `CL-since-open` were taken again from the build with them.
`CL-ended` is a session whose pull request was merged, with one that was closed under it, as Snuffish picked it from three
drawings on 2026-12-26 ([#1829](https://github.com/snuffish-labs/moonvane/issues/1829),
[#1831](https://github.com/snuffish-labs/moonvane/issues/1831)): the state says it, with no line for what you did since.
`CL-home-working`, `CL-home-asks` and `CL-home-apart` are what Bring home asks first, as Snuffish picked it the same day
([#1828](https://github.com/snuffish-labs/moonvane/issues/1828),
[#1830](https://github.com/snuffish-labs/moonvane/issues/1830)). `CL-home-asks` was taken again from the build, since the
drawing left the question out of Needs you's count, and so was `CL-open`, which has Bring home now. `CL-remove` is what
removing a row asks, picked the same day ([#1832](https://github.com/snuffish-labs/moonvane/issues/1832)). `CL-words` is
a longer question of Claude's: a headline, then the rest formatted
([#1836](https://github.com/snuffish-labs/moonvane/issues/1836), picked the same day), and `CL-moved` a folder that is gone
([#1837](https://github.com/snuffish-labs/moonvane/issues/1837), picked the same day). `CL-asks` and `CL-home-asks` were
taken again from the build with it. `CL-since` is what the cloud session pushed after it was brought home, in the session
here, and `CL-since-open` the same in the cloud session's view
([#1835](https://github.com/snuffish-labs/moonvane/issues/1835), picked the same day).
`CL-azure`, `CL-azure-done` and `CL-azure-pull` are the same session on Azure DevOps
([#1631](https://github.com/snuffish-labs/moonvane/issues/1631)), taken from the build on 2026-12-24. Snuffish had three
directions for what Claude may send and wanted no choice between them, so New session looks as it does for GitHub, and
the open session is the one drawn without a pull request; `CL-azure-pull` is the one drawn with it. `CL-azure-open`
([#1634](https://github.com/snuffish-labs/moonvane/issues/1634)) is the sheet Snuffish picked from three the same day,
with Claude drafting it as it opens, picked from three more. `CL-cant` was taken again the same day, with an origin that is
on neither.

The `WT-*` boards are drawn by hand over the built window on 2026-12-24, in both themes
([#1592](https://github.com/snuffish-labs/moonvane/issues/1592)): `WT-session` is a session in a worktree, at 1440×900,
and `WT-setting` is Settings › Projects, at 1120×800. The first is for the row and the title bar; the chat is filler.
Five are New session at 1440×900, over the picker of where a session runs that `CO-where` has: `WT-off` has its menu
open, `WT-on` New worktree picked, `WT-suggests` a session at work in the folder, `WT-cant` a folder without a commit, and
`WT-phases` Run as phases while New worktree is picked. Run in cloud is in their menus for its place only.

The `PH-*` boards are MoonVane on an iPhone, as Snuffish picked it from three drawings each of the screens and the pairing
on 2026-12-24 ([#1644](https://github.com/snuffish-labs/moonvane/issues/1644)): *B · The sidebar, on a phone* and *2 · A
section of its own, in steps*. `PH-list`, `PH-empty`, `PH-lost`, `PH-card`, `PH-question`, `PH-session` and `PH-code` are the
phone's page at 393×852 and twice the pixels, with the space iOS keeps for its own bars left empty. `PH-off`, `PH-setup`,
`PH-pair` and `PH-paired` are Settings › Phone at 1120×800, drawn by hand over the built window. The pick showed `PH-list`,
`PH-card`, `PH-session` and `PH-pair`; the others are the same drawing in the states it left out.
The row *Keep this computer awake* was put into those four on 2026-12-25, from direction *A* that Snuffish picked from
three ([#1650](https://github.com/snuffish-labs/moonvane/issues/1650)).

The `IA-*` boards are the iPhone app's own screens, drawn on the phone's page as the `PH-*` ones are, but with the sizes it
has under a finger, after direction *A · In steps* that Snuffish picked from
[three](https://claude.ai/artifact/RuBPnkaVvFNg8DvpbuiMt9) on 2026-12-31
([#2854](https://github.com/snuffish-labs/moonvane/issues/2854)). `IA-connect` is the first screen, and `IA-lost` the one for
a computer that doesn't answer. `IA-computers` is the phone's list under the row of computers, after direction *B · A row of
computers* that Snuffish picked from [three](https://claude.ai/artifact/QTrwJWCwL7u2vjPuyDiWW3) on the same day
([#2870](https://github.com/snuffish-labs/moonvane/issues/2870)); `IA-computers-lost` and `IA-computers-connect` are the first
two screens under that row. `IA-computers-mid-lost` is a computer that stopped answering after its page loaded, after
direction *D · Top status strip + thumb-reach footer* picked on 2027-01-01 ([#2982](https://github.com/snuffish-labs/moonvane/issues/2982)).

The `F-Failed` boards are drawn by hand over the built window on 2026-12-24, at 1440×900 in both themes
([#1563](https://github.com/snuffish-labs/moonvane/issues/1563)), after direction *B · Centred, like an empty view* that
Snuffish picked: History in the state every view that couldn't be shown has. `F-Failed-open` has *What went wrong* open.

`V-Keys` was taken from the build on 2026-12-25, after the tabs Snuffish picked that day
([#1739](https://github.com/snuffish-labs/moonvane/issues/1739)): Coordinator, Surface and Review are tabs of their own. The
window behind the sheet is filler.

The `NY-*` boards are the whole of Needs you (NY3), drawn over the built window on 2026-12-29 at 1440×900 in both themes, after
direction *A · List with the open one beside it* of [three layouts](https://claude.ai/artifact/V3cGtL3je6CdoYkFvCdNCQ), which
Snuffish picked that day ([#2440](https://github.com/snuffish-labs/moonvane/issues/2440)): a question, an edit that asks, a mention
and the new comments on a pull request open. `NY-wide-question`, `NY-wide-mention` and `NY-wide-comments` are the same drawing in
a window of 3440×1360, with what the open entry is about at the right. They win over the older boards that draw this view (`C-queue`, `F-Empty-Needs`,
`G-Needs`, `AC-*`, `CL-asks`, `CO-needs-*`, `GH-needs-you`, `PL8-needs-you-plans`, `PW-needs-you`, *needs-you* and
*needs-you-build*) on where the list, the open entry and its buttons stand; what the cards on those say holds.

The `SE-*` boards are drawn by hand over the built window on 2026-12-24, at 1440×900 in both themes
([#1661](https://github.com/snuffish-labs/moonvane/issues/1661)), after direction *2 · Settings takes the sidebar's place*
that Snuffish picked. `SE-settings` is Settings › Appearance. `SE-entry` is for the Settings entry at the sidebar's foot;
the session beside it is filler. They win over the older Settings boards on where the sections and rows stand.
`SE-code` is the section Code and diffs, direction 2 of [*Settings for the code and diff
view*](https://claude.ai/artifact/Gwzg3V9PCibWUxvCxNVUQp), picked on 2026-12-25. Its preview has no line with tabs yet; the
build's has one. `SE-login` is Accounts with Claude Code's login picked, direction *In Settings, Accounts* of
[the picks of 2026-12-29](https://claude.ai/artifact/LRKAAaQkqsTCWVN6G2ihwD), drawn over the build that day.
`SE-servers` is Servers and plugins with a line pasted, direction *In Settings, a section of its own* of
[three](https://claude.ai/artifact/MjfsVAqYxAVwyP1YS8QUmA), which Snuffish picked that day together with the session's menu.

The `SF-*` boards are Settings as one page you scroll ([#2476](https://github.com/snuffish-labs/moonvane/issues/2476)), drawn
over the build on 2026-12-29 at 1440×900 in both themes after direction *A · The list unfolds* of
[three](https://claude.ai/artifact/JQSSK3KL9mQvpXthyTvsEd), which Snuffish picked that day. `SF-sessions` is a group of
Sessions partly passed, with a row under the pointer, `SF-keyboard` the keys of every place on one page, and `SF-search` a search for "size". They win over
the `SE-*` and `KB-*` boards on where the names stand, on the groups in the list and on what is over the keys.

The `SM-*` boards are the sidebar with its rare entries in a menu, More, at the foot
([#1787](https://github.com/snuffish-labs/moonvane/issues/1787)): the left 400px of a window 800px tall, at twice the pixels,
drawn over the build on 2026-12-26 after direction *2 · A menu at the foot* that Snuffish picked from three. `SM-menu` has
the menu open and `SM-rail` is the rail. They win over every older board on the entries above and below the workspaces,
`SE-entry`, `TR-entry` and `SR-rail-*` too. The counts beside Pull requests and DevOps are made up.

The `ST-*` boards are the session menu ([#2323](https://github.com/snuffish-labs/moonvane/issues/2323)), at 1440×900 in both
themes, taken from the build on 2026-12-29 after direction *A · Everything in one menu* that Snuffish picked from
[three](https://claude.ai/artifact/E9Yyfmz3kVefUpvquX3hUv). `ST-runs-model` and `ST-runs-mode` have another model or
mode running than the one picked, the second with the menu open. They are drawn over the build in Mocha and Latte on
2026-12-29, after directions *A · Both, side by side* and *C · A line over the message box*, both of which Snuffish picked from
[three](https://claude.ai/artifact/V8HKACa63VBpgSWHUn9dNh) for
[#2330](https://github.com/snuffish-labs/moonvane/issues/2330). `ST-older` has the older models open, `ST-folders` the folders the
session works in, with the same boxes as `New-session-folders`, and `CO-menu` is a
coordinator's. They replace the canvas's `V-Menu`.

The `WO-*` boards are the sidebar while a workspace is dragged ([#2111](https://github.com/snuffish-labs/moonvane/issues/2111)),
800px tall at twice the pixels, drawn over the build on 2026-12-27 after direction *B · The rows make room* that Snuffish
picked from three. `WO-move` is a row on its way down the list, and `WO-join` the same row over the open session. The
picture under the pointer is the system's own, so a screenshot of the build has none. `WO-menu` is a row's menu with Move up
and Move down ([#2114](https://github.com/snuffish-labs/moonvane/issues/2114)), taken from the build on 2026-12-29 after
direction *A · Keys, and the same in the menu* that Snuffish picked from
[three](https://claude.ai/artifact/V8HKACa63VBpgSWHUn9dNh).

The `WV-*` boards are the sidebar's list grouped by repository ([#2462](https://github.com/snuffish-labs/moonvane/issues/2462)),
400×900 at twice the pixels, drawn over the build on 2026-12-29 after direction *A · Projects, with branches inside* that
Snuffish picked from [three](https://claude.ai/artifact/KZKCndgqbnD4rhKSr39Dp4). `WV-list` has two sessions on one branch
under it, and `WV-no-branch` sessions with no branch to name, right under their project. `WV-menu` is the View menu open,
560px wide, `WV-place` the list with one place picked in the title bar, `WV-filter` only the sessions that work, also
under a coordinator since 2026-12-30, and `WV-rail` the narrow sidebar.

The `FN-*` boards come from [the *Find* canvas](https://claude.ai/artifact/3DG8jKNrNDaWzVAMRnEutA), direction *1 · Box in the
pane* ([#1711](https://github.com/snuffish-labs/moonvane/issues/1711)), at 1440×900 in both themes: `FN-diff` over a review,
`FN-chat` over a session, `FN-none` with nothing found, and `FN-two` with two panes open. They draw the box and the marks;
the window around them is filler.

The `TR-*` boards are the Tour ([#1748](https://github.com/snuffish-labs/moonvane/issues/1748)), drawn over the build on
2026-12-25 at 1440×900 in both themes. They show direction *1 · The real window, playing on example data*, which Snuffish
picked from three, with the Tour in the sidebar's place as Settings is. `TR-play` is a demonstration playing,
`TR-coordinator` one of something you may not have, `TR-listed` a feature with no demonstration, `TR-find` the find box
with matches, `TR-pointer` and `TR-paused` the pointer that plays a demonstration and what a press on it asks, drawn over
the build on 2026-12-26 from the direction Snuffish picked ([decision 1813](../../decisions/1813-a-pointer-plays-each-demonstration.md)), `TR-marks` is `TR-play` with what you haven't tried and what is new marked, and `TR-entry` the sidebar's
entry. The window inside the dashed frame is the app itself on example sessions, so it is filler: the boards are for the
list, the head, the frame's bar and the line of steps under it. The counts are made up, and each open group shows the
names its features had when the boards were drawn.

`V-History` and `I-History` were drawn again from the build on 2026-12-26, at 1440×900 in both themes, after direction 1
of *D2* that Snuffish picked: *List and panel*, as the pull requests ([#1743](https://github.com/snuffish-labs/moonvane/issues/1743)), and once more that day with
underlined tabs ([decision 1852](../../decisions/1852-top-level-lists-have-underlined-tabs.md)).

`FR-pushed` is the Finish review sheet alone, 560px wide at twice the pixels, after someone pushed while you reviewed. It was
drawn on 2026-12-26, after direction 3, *Show and choose*, that Snuffish picked from three
([#1854](https://github.com/snuffish-labs/moonvane/issues/1854)).

`PD-pushed` is Files after a push, 1440×1080, with three drafts: two followed their lines, one of them being edited, and one
waits above the files since its line changed. It was drawn over the build on 2026-12-28, after direction *A · Drafts follow;
changed ones wait on top* that Snuffish picked for [#1861](https://github.com/snuffish-labs/moonvane/issues/1861).

The `LK-*` boards are direction *A · Go there, Esc comes back* of
[the three ways to follow a link](https://claude.ai/artifact/5GcdDAqUbWUwA7n6sYnkqq), picked on 2026-12-26
([#1805](https://github.com/snuffish-labs/moonvane/issues/1805)). They were drawn over the build and show the view without
the sidebar: `LK-item` is a work item opened from a pull request, and `LK-pull` a pull request picked from a work item.

`Not-back` is the banner when many sessions don't come back at launch, as Snuffish picked it from three drawings on
2026-12-26 ([#1839](https://github.com/snuffish-labs/moonvane/issues/1839)), and `Not-back-all` the same with the whole list
open. Both are taken from the build.

The `KB-*` boards are Settings › Keyboard ([#1986](https://github.com/snuffish-labs/moonvane/issues/1986)), 1120×800 without
the sidebar, drawn on 2026-12-26 after direction *A · The key is the button* of
[the three directions](https://claude.ai/artifact/SdocaUmMDK9NxoFrdfnxRq), which Snuffish picked. `KB-everywhere` is the page
as it opens, `KB-keys` another tab with a changed key, `KB-listening` a box that waits, `KB-taken` a key that another
shortcut has, `KB-find` a search in every tab and `KB-vim` the three keys in Settings › Vim. They replace the key rows
and *Your key map* of page J's *4 · Settings › Vim*. Since `SF-keyboard` the tabs are groups on one page and the find field is
gone, so `KB-everywhere` and `KB-find` no longer hold, and of the others only the rows do.

`PL7-plan-trust` shows the folder trust approval card inside a plan session, with the note explaining that trusting
carries across all phases of the plan, drawn in Mocha and Latte after direction A that Snuffish picked for
[#1911](https://github.com/snuffish-labs/moonvane/issues/1911).

`PL8-needs-you-plans` shows plan stops, Ask handoffs and finished plans with failed final tests in Needs you under the
Plans chip, drawn in Mocha and Latte after direction A that Snuffish picked for
[#1912](https://github.com/snuffish-labs/moonvane/issues/1912).

`PL9-phase-commits` shows the **After each phase** choice (Commit each phase's work vs Leave uncommitted) when starting
a plan, drawn in Mocha and Latte after direction A that Snuffish picked for
[#1913](https://github.com/snuffish-labs/moonvane/issues/1913).

`PL12-compact-pause` shows the **Paused before compact** strip pill and **Hand off or compact?** band while Claude is
paused inside `PreCompact`, drawn in Mocha and Latte after direction A that Snuffish picked for
[#1916](https://github.com/snuffish-labs/moonvane/issues/1916).

`PL13-standalone-handoff` shows a handoff from a session without a plan ("Started from the earlier session's handoff",
**Ask earlier session**, **Goal**/**Done** headings, and **Earlier session used**), drawn in Mocha and Latte after
direction A that Snuffish picked for [#1917](https://github.com/snuffish-labs/moonvane/issues/1917).

`PL14-no-focus-steal` shows another session staying focused with its composer text intact while a plan auto-advances in
the background, drawn in Mocha and Latte after direction A that Snuffish picked for
[#1918](https://github.com/snuffish-labs/moonvane/issues/1918).

`PL15-stop-edit-files` shows the banner after Stop or Edit stops an auto-started phase that modified files in the
folder, offering **Revert Phase N edits** or **Keep files & edit handoff** (⌘↵), drawn in Mocha and Latte after
direction B that Snuffish picked for [#1919](https://github.com/snuffish-labs/moonvane/issues/1919).

`ZM-first`, `ZM-change` and `ZM-end` show zen mode in a teammate's review: a chapter's first change with its story, a
change with what is said about it under the code, and the page after the last one. They are drawn in Mocha and Latte
after direction A that Snuffish picked for [#2024](https://github.com/snuffish-labs/moonvane/issues/2024).

`PW-switch`, `PW-one-place`, `PW-needs-you` and `PW-history` show one place for the whole window: the switch in the title bar with its menu open over
*Threads*, and *All items*, Needs you and History narrowed to one repository. They are drawn over the build in Mocha and Latte after direction B
that Snuffish picked for [#2206](https://github.com/snuffish-labs/moonvane/issues/2206). They win over the DevOps mockups
and `GH-work` on the head of Work, where only *Sprint* names the team, and on the rows of *Threads*.

The `WH-*` boards show which repository or project you write to: `WH-issue` an issue's page, `WH-comment`, `WH-status` and
`WH-title` its sheets, `WH-item` a work item's, and `WH-narrow` a long name in a window 900 wide. They are drawn over the
build in Mocha and Latte after direction A that Snuffish picked for
[#2216](https://github.com/snuffish-labs/moonvane/issues/2216). They win over the DevOps mockups on the head of an item's
page and the titles of its sheets, and `GH-sub-issues` was drawn again with the same title.

`WH-people` and `WH-milestone` show who has an issue and its milestone, changed on the fact itself, and `WH-people-sheet`
the sheet that shows it before it is sent. `WH-untouched` and `WH-untouched-sheet` show an issue nobody has touched for
over a month and how you let go of it, after direction A picked the same day. They are drawn over the build in Mocha and Latte on 2026-12-29, after direction
A that Snuffish picked for [#2133](https://github.com/snuffish-labs/moonvane/issues/2133). The other `WH-*` boards of an
issue were taken from the build again then, with the two buttons and **Draft with Claude**.

The `GH-*` boards show GitHub beside Azure DevOps ([#2041](https://github.com/snuffish-labs/moonvane/issues/2041)), drawn
over the build in Mocha and Latte on 2026-12-27 after what Snuffish picked: *One list*, *Name on every row* and *Find and
tick*. `GH-pulls` is Pull requests with two-line rows, `GH-one-repository` the same
with one repository picked in the title bar, whose rows then leave its name out (Snuffish, 2026-12-28), `GH-work` My work, `GH-needs-you` Needs you, `GH-track` the repositories you track in
Settings › Accounts, and `GH-sub-issues` adding sub-issues to an issue, after directions B and C together that Snuffish
picked for [#2052](https://github.com/snuffish-labs/moonvane/issues/2052). `GH-pulls` and `GH-one-repository` win over `PL-*` and `F-Author` on the rows of the
list and the panel's head. These two and `GH-work` were taken from the build again on 2026-12-28, without the pills for each
repository that stood over the list ([decision 2243](../../decisions/2243-only-the-title-bar-picks-the-place.md)); `GH-merge` and `GH-queue` still have them behind the dialog. `GH-work` wins over the DevOps mockups on the rows of *My work* and *All items*.
`GH-yours` is your own pull request on GitHub with the comments on the whole of it, drawn the same way after direction A
that Snuffish picked for [#2047](https://github.com/snuffish-labs/moonvane/issues/2047). `GH-merge` is the merge dialog for
one on GitHub with its ways to merge open, after direction B that Snuffish picked for
[#2048](https://github.com/snuffish-labs/moonvane/issues/2048), and `GH-queue` the same dialog where the target has a merge
queue. `GH-no-write` is one of yours that is ready where you can't merge, and `GH-part-of-a-line` a comment being written
on a part of lines, drawn over the build on 2026-12-29 after what Snuffish picked for
[#2203](https://github.com/snuffish-labs/moonvane/issues/2203) from the [three drawn](https://claude.ai/artifact/6bhcfykNDewW5U88rkWZQa). In the first, the open
group stands as `PL-folds` has it, with its other rows, and in the second the quote's last line is all that is selected of
line 28.

The `SG-*` boards show the subagents beside the chat, drawn over the build in Mocha and Latte on 2026-12-27 after
direction A that Snuffish picked for [#2060](https://github.com/snuffish-labs/moonvane/issues/2060). `SG-agents` is six of
them, `SG-many` fourteen, `SG-open` one at work with a step quoted, `SG-done` one that ended, `SG-empty` a session without
any and `SG-narrow` a window 800 wide. They win over *Subagents* on the canvas. The chat in them is the standing example, so
it names only one agent.

The `CK-*` boards show Claude's checklist and the choices it made, over the receipt of a turn. They are drawn over the
build in Mocha and Latte on 2026-12-28 after direction A, *In the turn*, that Snuffish picked from
[three](https://claude.ai/artifact/H1fMcEQaEiWS8Hf5eDoRM9) for [#2153](https://github.com/snuffish-labs/moonvane/issues/2153).
`CK-working` is four of eight done, `CK-long` a list of nineteen, `CK-done` the turn once it is over, `CK-stopped` one you
stopped halfway and `CK-plan` a session that runs a plan's phase.

`MC-list` and `MC-tools` show the MCP servers of a session in the status bar and the menu over it: five servers of which
two need you, and the tools of one. They are drawn over the build in Mocha and Latte on 2026-12-27 after direction 1, *An
item of its own*, that Snuffish picked for [#2096](https://github.com/snuffish-labs/moonvane/issues/2096). `MC-add` adds
a server there, direction *In the session's MCP menu* of [three](https://claude.ai/artifact/MjfsVAqYxAVwyP1YS8QUmA) that
Snuffish picked on 2026-12-29 together with `SE-servers`. Its Plugins row counts the plugins; the build's leads to
Settings, which has them. `MC-list` was taken from the build again that day, with the ways to both under its list.

`ZS-change`, `ZS-comment` and `ZS-end` show zen mode in a session's Review: a change with Revert, one with your comment
under the code, and the page after the last one, which answers Claude. They are drawn in Mocha and Latte after direction
A that Snuffish picked for [#2062](https://github.com/snuffish-labs/moonvane/issues/2062).

The `ME-*` boards show the description of an item being edited as it looks: `ME-select` with words selected and their menu,
`ME-add` the menu / opens, `ME-table` a table with its controls and `ME-markdown` the same text as markdown. They are drawn
over the build in Mocha and Latte on 2026-12-28 after direction A, *The text and nothing else*, that Snuffish picked for
[#2234](https://github.com/snuffish-labs/moonvane/issues/2234), with the switch between Preview and Markdown Snuffish asked
for. They win over *item-edit* for the field and what is under it. `ME-comment` is a comment being written on the same item,
after the same direction, drawn the same day. `ME-review` is a comment being written on a line of a pull request, drawn that
way too. It wins over the other boards that show such a box, for the field and the switch.
The same field and switch stand in the description on `CL-azure-open` and in the sections of `I-Handoff`, whose boards are older;
the rest of those two holds.

`LO-menu` shows *Lands on* open in a session row's right-click menu, 562×502, cut from the drawing in Mocha and Latte of
direction A that Snuffish picked on 2026-12-27 for [#1320](https://github.com/snuffish-labs/moonvane/issues/1320).

`UP-names`, `UP-open` and `UP-one` show *Used in this PR* in the context rail: a file with 20 uses in 6 files, its first
name open, and a file with one use. They are drawn over the build in Mocha and Latte on 2026-12-27 after direction A that
Snuffish picked for [#2119](https://github.com/snuffish-labs/moonvane/issues/2119). They are for that section; the rest of
the window is filler.

`PI-runs` is Work's Pipelines tab with a run that failed on `main` picked. It is drawn over the build in Mocha and Latte on
2026-12-29 after direction A that Snuffish picked for [#2411](https://github.com/snuffish-labs/moonvane/issues/2411). In
the build a run that waits says *waits to start*, since neither host says what it waits for, and your own runs have your
name rather than *You*. On 2027-01-01 it got the line that what passed over 30 days ago is folded to, direction A that
Snuffish picked for [#2756](https://github.com/snuffish-labs/moonvane/issues/2756): Mocha is that drawing, and Latte is
taken from the build, which matches the drawing in Mocha.

`PI-log` is a run that failed on a page of its own in a wide window, 1920×1080, with its log to the right of its jobs. It is
taken from the build in Mocha and Latte on 2026-12-31, after the log was asked for there that day
([#2742](https://github.com/snuffish-labs/moonvane/issues/2742)).

`PI-short` is the short list of the pipelines under the title bar, over My work, with a run that failed picked. It is panel 1
that Snuffish picked for the same issue on 2026-12-29, drawn over the build in Mocha and Latte. In the build a failed run
names the step alone, since the hosts give no more without its log, and a run that waits says *waits to start*.

`PM-lanes` and `PM-foot` show Performance at a slow moment, and the card of the line at the sidebar's foot. They are taken
from the build in Mocha and Latte on 2026-12-29, after the direction *A lane for each* that Snuffish picked that day for
[#2446](https://github.com/snuffish-labs/moonvane/issues/2446).

`SL-rest` and `SL-pointer` show the app's scrollbar beside a long Needs you, at rest and under the pointer. They are taken
from the build in Mocha and Latte on 2026-12-30, after direction A, *Slim line, always there*, that Snuffish picked that day
for [#2505](https://github.com/snuffish-labs/moonvane/issues/2505). They are for the scrollbar; the other boards draw none.

`AQ-changed` is `AQ-answer` once Claude has changed the lines asked about. It is taken from the build in Mocha and Latte on
2026-12-30, after direction A, *The box stays*, that Snuffish picked that day for
[#2630](https://github.com/snuffish-labs/moonvane/issues/2630). The drawing's note named Claude; the build says only that the
lines have changed, since you can change them too.

`RV-list` and `RV-report` show what a review skill found in a teammate's pull request, beside the code and as a report. They
are drawn over the build in Mocha and Latte on 2026-12-30, after directions *A list beside the code* and *A tab of its own*,
which Snuffish picked together that day for [#2554](https://github.com/snuffish-labs/moonvane/issues/2554). The skill and what
it found are made up.

`RV-both` is `RV-list` when Claude's first read found two of the problems too. It is drawn over the build in Mocha and Latte
on 2026-12-31, after direction *One card, which says so*, which Snuffish picked that day for
[#2684](https://github.com/snuffish-labs/moonvane/issues/2684).

`RV-reviews` and `RV-running` show the Reviews panel of a pull request's review: the review skills you can start, and one that
runs. They are drawn over the build in Mocha and Latte on 2026-12-30, after direction *One Reviews panel, on every tab*, which
Snuffish picked that day for [#2555](https://github.com/snuffish-labs/moonvane/issues/2555). The diffs beside it are filler, and
the skills are made up. The panel's key is ⇧R, as R is Reply's in Threads. `RV-reviews` was drawn again on 2026-12-31 after
*The one you used last*, which Snuffish picked that day for [#2675](https://github.com/snuffish-labs/moonvane/issues/2675): that
skill stands first, says when, and has the filled Start.

`RV-asks` is `RV-running` once the skill asks before it runs a command. It is drawn over the build in Mocha and Latte on
2026-12-31, after direction *In the Reviews panel, in its chat*, which Snuffish picked that day for
[#2683](https://github.com/snuffish-labs/moonvane/issues/2683). The drawing gave a reason that MoonVane doesn't know, so the
board has the words of a chat's own approval instead. The sessions at the left are filler.

`RV-answers` shows Claude's answer to each comment of your last review of a session, in the files' place, with the open one
under its line. It is drawn over the build in Mocha and Latte on 2026-12-30, after direction *A list beside the code*, which
Snuffish picked that day for [#2556](https://github.com/snuffish-labs/moonvane/issues/2556). It was drawn again the same day after *Its file among
the changes* and *Answered, a tag of its own*, both picked for [#2662](https://github.com/snuffish-labs/moonvane/issues/2662): the
open answer is on a file that Claude left as it was, and an answered question has a group of its own. The comments and
answers are made up.

`BF-arrows` shows Back and Forward in the title bar, after one place: Back has somewhere to go and Forward nowhere. It is
drawn over the build in Mocha and Latte on 2026-12-31, after direction *Two arrows in the title bar*, which Snuffish picked
that day for [#2700](https://github.com/snuffish-labs/moonvane/issues/2700). Every board from before lacks the arrows, and
it wins over them there.

`NY-earlier` shows an earlier ask open in Needs you: the answer first, with the conversation under it. It is drawn over the
build in Mocha and Latte on 2026-12-31, after direction *Answer first, conversation under it*, which Snuffish picked that
day for [#2804](https://github.com/snuffish-labs/moonvane/issues/2804).

The `DS-*` boards are the docs site: its front page and a guide page, at 1440×900 and on a phone (390×844). They are taken
from the build in Mocha and Latte on 2026-12-31, after direction *F · Like the app*, which Snuffish picked that day for
[#2831](https://github.com/snuffish-labs/moonvane/issues/2831).

The `HL-*` boards are help on Needs you: at rest, with a ? on every part, and with a box grown to its whole section. They
are drawn over the build in Mocha and Latte on 2026-12-31, after direction *E · Help when you ask*, which Snuffish picked
that day for [#2833](https://github.com/snuffish-labs/moonvane/issues/2833). Every board of Needs you from before lacks
"⇧F1 help" at the foot, and `HL-rest` wins over them there. `HL-more` leaves out the section's last paragraph.
`HL-chat` is help on a session's chat, drawn the same way on 2027-01-01 after direction *A · In the status bar*, which
Snuffish picked on 2026-12-31. Every board with a session's chat from before lacks "⇧F1 help" in the status bar, and
`HL-chat` wins over them there.

The `SV-*` boards are `moonvane --remote-control` in a server's terminal, drawn on 2026-12-31
([#2857](https://github.com/snuffish-labs/moonvane/issues/2857)) as real terminal output in the app's own terminal colours. Only
Mocha: a server's terminal has the colours of the program you open it in. Snuffish picked a mix of two directions, *E · A live
menu* and *F · One screen and a command line*. `SV-setup` and `SV-connect` are the first time. `SV-home`, `SV-settings` and
`SV-command` are 100 columns wide. `SV-narrow` and `SV-narrow-session` are 48, as over SSH from a phone: the menu is then the
whole screen, and what you choose opens over it. `SV-setup`, `SV-home` and `SV-settings` were updated on 2027-01-02 for
multi-provider servers after direction *D · Providers on desktop, quiet inline in TUI*
([#3050](https://github.com/snuffish-labs/moonvane/issues/3050)): a branching *Providers* setup step, `Claude 41% · agy ★`
in the top meter, `Claude + agy` under *Accounts*, quiet `[Claude]` tags on non-default sessions, and *Provider / Default
provider* above *Limits* in *Settings*.

`SV-window` and `SV-away` are the window with two sessions on a server named north, which can't be reached on the second. They
are drawn over the build in Mocha and Latte on 2026-12-31, after direction *A · Beside your own*, which Snuffish picked that
day for [#2862](https://github.com/snuffish-labs/moonvane/issues/2862). `SV-run` is home with *Run on north* picked in their menu. It is
the build as it was on 2026-12-31, and follows `CL-new`, which draws the same for the cloud.

`SV-bring` and `SV-came` are a session on north with the menu of where it runs open, and the same session once it came home. They
are drawn over the build in Mocha and Latte on 2027-01-01, after direction *A · Pick where it runs*, which Snuffish picked that day
for [#2865](https://github.com/snuffish-labs/moonvane/issues/2865).

`SV-add` and `SV-server` are Settings › Your server before and after you connect one, and `SV-view` is the page's other half, the
server's own terminal view. They are drawn over the build in Mocha and Latte on 2026-12-31 and 2027-01-01 for
[#2864](https://github.com/snuffish-labs/moonvane/issues/2864). `SV-server` and `SV-view` follow *F · Settings' menu says how it is*, a mix
of three directions that Snuffish picked on 2026-12-31, and were updated on 2027-01-02 after direction *D · Providers on
desktop, quiet inline in TUI* ([#3050](https://github.com/snuffish-labs/moonvane/issues/3050)) with a dedicated *Providers*
group between *Sessions* and *Limits* (holding *Default provider*, *Claude* and *Antigravity*) and *Accounts* narrowed to
*GitHub* and *Azure DevOps*. `SV-server` is 1525px tall, so all its groups show. Its *Limits* come with SV11, and so do
those in `SV-view`.

Forget trust in `SV-server`, and `SV-repositories`, which is the server's own view in the terminal, follow *A · On the
repository's row*, which Snuffish picked on 2027-01-01 ([#2921](https://github.com/snuffish-labs/moonvane/issues/2921)).

`SV-phone-list` and `SV-phone-card` are the server's phone page (393×852) when the server itself needs you: a row for
the server on top of *Needs you*, and its read-only page with the numbers, where to put it right and *Put it away*. They
are drawn over the phone page in Mocha and Latte on 2027-01-01 after direction *A · It asks like a session*, which
Snuffish picked that day for [#2866](https://github.com/snuffish-labs/moonvane/issues/2866).

`MP-settings` and `MP-new-session` show multiple AI providers in Settings and New session, drawn over the build in Mocha and
Latte on 2027-01-02 ([#3028](https://github.com/snuffish-labs/moonvane/issues/3028)). `MP-settings` follows direction
*A · Groups under Settings › Accounts (with Default provider)*, which Snuffish picked on 2027-01-02: a *Default provider*
group above Claude and an *Antigravity* group below it under *Settings › Accounts*. `MP-new-session` follows direction
*E · Pill only on non-default rows + tinted pill inside Model button* (Round 2 mix of A and conditional B sidebar pills),
which Snuffish picked on 2027-01-02: the grouped *Model* menu (`CLAUDE · DEFAULT` and `ANTIGRAVITY`), a compact
`--info-surface` provider pill inside the *Model* button when a non-default provider's model is picked, and the same pill on
non-default sidebar rows only when two or more providers are running at the same time.
