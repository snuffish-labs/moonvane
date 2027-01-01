# Keyboard shortcuts

Every key MoonVane's window answers to, from `TABS` in `src/shared/shortcut-list.ts`, the same list the window's `?`
sheet shows. How to use them is in [Use the keyboard](../guide/use-the-keyboard.md).

This page shows each shortcut's own key; one you [changed](#rebinding) shows its new key in the app, on its buttons and
in the `?` sheet. Keys are written for the Mac; on Linux, Ctrl stands in for ⌘, ⌥⌘J is Ctrl+Alt+J, and ⌃⌘← is Alt+←. `:` and `?` work
however your layout types them, Option included (Swerty on a Mac types its punctuation with ⌥).

`tests/docs/keys-reference.test.ts` fails when this page and that list disagree.

**Modes.** The status bar's left end names the mode the keys are in:

| Mode | When | What keys do |
| --- | --- | --- |
| INSERT | Focus is in a text field, or in a [drawing with code](dsl-surfaces.md#drawings-with-code) | Type. Single letters never act, and in a drawing no other key of the window's does either, until Esc. |
| NORMAL | Focus is anywhere else | Single keys act, as the tables below say. |
| VISUAL | Code is selected in a review | Single keys act, and C and ↵ comment on the selection. Esc lets it go. |
| SPACE | After the leader key | The next key does what the panel says; after W (and W M) the panel shows the pane keys and waits for one more. The panel shows after a pause (400 ms by default). Esc, any other key, a click outside or another app closes it. |
| HINTS | After F | A label typed clicks what it labels. Backspace takes a letter back; Esc or any other key closes them. |
| HELP | After ⇧F1, in a view that has it | ⇥ and ⇧⇥ go from part to part, and through the links of an open section first, ↵ opens the part's whole section and folds it again, G opens it on the docs site, and Esc ends it. The view's other keys still act. |
| COMMAND | After : | The command line lists the commands that match, best first, with the palette's matching ([decision 0018](../decisions/0018-fuzzy-search.md)). Tab completes, ↑ and ↓ pick, ↵ runs, Esc closes. |

**Where the window's keys stop.** While a sheet is open, Space is theirs. Space toggles a focused checkbox, ↵ presses
a focused button, and Page Down pages.

**When what had the focus goes away.** A row that closes or a button that is gone gives the focus to the row picked in
its view, so J, K and ↵ go on from there.

**While a surface shows,** `⌘K` and `:` have commands for it (`:stage`, `:maximize`, `:surface-next`, `:surface-pin`,
`:surface-unpin`, `:surface-comment`, `:surface-diff`, `:surface-accept`, `:surface-copy`).

## Rebinding

A shortcut with an id in the tables below can have another key. The keys you changed are in `keys.json` in the
[profile folder](profile.md), by id; a shortcut the file leaves out keeps the key shown here
([decision 1997](../decisions/1997-any-shortcut-can-change.md)). Settings › Keyboard writes the file for you, one
shortcut at a time.

```json
{ "leader": ",", "window.palette": "Mod+Shift+L", "window.tour": "F2" }
```

- **How a key is written.** Any of `Mod+`, `Ctrl+`, `Alt+` and `Shift+`, then one key: a letter, a digit, a sign, `Space`,
  `Backspace`, `Delete`, `Insert` or `F1` to `F24`. `Mod` is ⌘ on a Mac and Ctrl elsewhere, `Alt` is ⌥, and `Ctrl` is
  the Mac's own ⌃. A sign is written as itself, with no `Shift`: `?`, not `Shift+/`.

- **What is refused.** A key that another shortcut has where this one works, a key of the application menu, such as ⌘C,
  and Enter, Tab, Esc, the arrows, Home, End, Page Up and Page Down. The message names what has the key. On a Mac, also ⌥
  with anything but a letter from A to Z, a digit or an F key, since ⌥ makes another sign of it.

- **⌘H on a Mac.** It shows History, so Hide MoonVane is in the application menu without a key
  ([decision 2824](../decisions/2824-history-has-the-macs-hide-key.md)). Hide others keeps ⌥⌘H.

- **In a text field.** A key that types a letter or a sign, or that deletes, as ⌘⌫ does, changes the text there, so its
  shortcut works outside one. You press `handoff.save`, `plan.save`, `review.suggest` and
  `write.markdown` while you type, so they can't
  have such a key.

- **When a new shortcut's key was yours already.** If your file gave ⇧⌘J, ⇧⌘K or ⇧I to another shortcut, that one keeps it,
  and `window.sessionBelow`, `window.sessionAbove` or `window.pipelines` is on ⌥⇧⌘J, ⌥⇧⌘K or ⌥⇧⌘I (or a free F key, when you gave those away too) until you give it a key.
  The same holds for History, whose key was ⌘Y before: if your file gave Ctrl+H to another shortcut, that one keeps it
  and `window.history` is on ⌘Y.

- **From any app.** `window.nextCardAnywhere` is asked of the system, so it must be an F key, or one of A to Z or a
  digit with ⌘, Ctrl or ⌥. When another app already has the key, a message says so and the last keys that worked stay.

- **While Claude uses another app.** ⌃⌥⎋ on a Mac, and Ctrl+Alt+. on Linux, ends Claude's turn from any program. MoonVane holds the key from the first use of
  an app until the turn is over, and it can't change in MoonVane. See [let Claude use another app](../guide/let-claude-use-another-app.md).

- **When something in the file is wrong.** At launch, only the wrong entry is left out. When you save the file while
  MoonVane runs, the last keys that worked stay until it is right, and Settings changes no key until then. Either way a
  message says what to fix, and goes once you have.

A row without an id is fixed: the key means the same in every app, goes ahead or back, is one of a pair or a row, or is
more than one press.

## Everywhere

| Keys | Does | Id |
| --- | --- | --- |
| ⌘K | Jump with the palette | `window.palette` |
| ⌘F | Find in what you are looking at; ↵ goes to the next match, ⇧↵ to the previous one, Esc closes | `window.find` |
| ⌘N | Start a session | `window.newSession` |
| ⇧⌘N | Show home, where a session starts | `window.home` |
| ⌘O | Pick or choose a folder, on home | `home.folder` |
| ⇧⌘O | Resume a CLI session, on home | `home.resume` |
| ⌘T | Pick New worktree on home, or take it off | `home.worktree` |
| ⌥⌘N | Start a session in the shown session's folder | `window.sessionHere` |
| ⌘0 | Show Needs you | `window.needsYou` |
| ⇧⌘P | Show pull requests | `window.pulls` |
| ⇧⌘D | Show your work | `window.devops` |
| ⌘J | Go to the next card that waits | `window.nextCard` |
| ⌥⌘J | Go to the next card that waits, from any app | `window.nextCardAnywhere` |
| ⌘H | Show History | `window.history` |
| ⇧F | Show one repository or project in the lists, or all of them | `window.place` |
| ⇧I | Show how the pipelines do, under the title bar | `window.pipelines` |
| ⌘↵ | Continue a past session or handoff, in History | |
| ⇧⌘Y | Show the Library, where your surface templates are; from the session that makes a template, that draft's view there | `window.library` |
| V | Show the templates as a list or as pictures, in the Library | `library.view` |
| / | Go to the search field, in the Library | `library.find` |
| E | Change the picked template, in the Library | `library.edit` |
| F2 | Rename the picked template, in the Library | `library.rename` |
| ⌘⌫ | Move the picked template or draft to the trash, in the Library | `library.delete` |
| ⌘S | Name and save the picked draft, or the template you are making or changing, in the Library or in its session | `library.save` |
| ↵ | Use the picked template in a new session, or open the picked draft as a view, in the Library | |
| ⌘↵ | Use the picked template in the last session, or open the picked draft as a session, in the Library; ask Claude while you make one | |
| H / L | Go to the picture before or after, or from the list into the template's panel and back, in the Library; ← and → too | |
| ⌘1–9 | Show workspace 1 to 9 | |
| ⇧⌘J | Show the session below, in the sidebar | `window.sessionBelow` |
| ⇧⌘K | Show the session above, in the sidebar | `window.sessionAbove` |
| ⌃⌘← / ⌃⌘→ | Go back to where you were, or forward again; the mouse's side buttons too | |
| ⇧⌘B | Fold the sidebar to a rail of icons, or unfold it | `window.sidebar` |
| ⌘+ / ⌘− | Zoom the whole app in or out | |
| ⌘, | Open Settings | `window.settings` |
| F1 | Open the Tour | `window.tour` |
| ← / → | Go to a demonstration's step before or the next one, in the Tour | |
| ↵ | Play a demonstration again, in the Tour | |
| G | Open the place where the feature is, in the Tour | `tour.open` |
| H / L | Go to a time before or after, in Performance; ← and → too | |
| [ / ] | Go to the slow moment before or after, in Performance | |
| N | Go back to now, in Performance | `performance.now` |
| M | Show memory or CPU over time, in Performance | `performance.memory` |
| O | Open a row to its processes, in Performance | `performance.open` |
| I | Improve MoonVane with Claude, in Performance | `performance.improve` |
| ⇧⌘F | Send feedback | `window.feedback` |
| ? | Show keyboard shortcuts | `window.shortcuts` |
| ⇥ / ⇧⇥ | Step through the tabs or filters: the palette, the shortcuts sheet, Needs you, History, the Library, Performance, Work, the pull requests, a pull request's review and your server in Settings | |
| ⇧F10 / Menu | Open the right-click menu for the focused row | |
| Esc | Leave the text field | |
| ⌘/ | Show the text you write as markdown, or as it will look | `write.markdown` |
| ⌘B / ⌘I / ⌘E | Make the selected words bold, italic or code, while you write | |
| ⌘K | Link the selected words, while you write | |
| / | Add a table, a list, code or another block, while you write | |
| J / K | Move through the list: the sidebar, History, the Library, Performance, pull requests, Work, a turn's steps | |
| gg / G | Go to the list's first or last row | |
| L / H | Step into a workspace's sessions in the sidebar, History's preview or Needs you's open card, or back out | |
| ← / → | Fold the sessions under a row in the sidebar, or show them | |
| V / S / T | Place the sidebar's session beside, below or as a tab of the shown one | |
| ⌥↑ / ⌥↓ | Move the workspace up or down, on its row in the sidebar | |
| D | Show the diff since you looked, on a sidebar row that counts one | `sidebar.diff` |
| W | Wrap the code block the focus is in | `code.wrap` |
| ↵ | Open the code block the focus is in, large | |
| Space | Show the keys that can follow, at the view's foot | `leader` |
| F | Label what you can click; type a label to click it | `hints` |
| : | Open the command line at the status bar | `command` |

## Needs you

| Keys | Does | Id |
| --- | --- | --- |
| ⌘↵ | Answer the open card: allow, trust and load, send, start a coordinator's sessions, or fix a failed build in a session | |
| ↵ | Deny, from the note | |
| J / K | Open the next or previous card or earlier ask, or move through the quiet rows when none is open | |
| S | Skip to the next card | `queue.skip` |
| O | Open the log of the open failed build | `queue.log` |
| E | Edit the briefs a coordinator proposes, or show all of a long change | `briefs.edit` |
| P | Go to the next picture a coordinator's proposal passes on | `briefs.picture` |
| ↵ | Leave out the picture you are on, in a coordinator's proposal | |
| 1–9 | Pick a question's option | |
| ⇧R | Pick the recommended option | `question.recommended` |
| M | Mix two or more options on a question | `question.mix` |
| U | Undo the last answer while it waits to send | `queue.undo` |
| X | Not now, to a mention | `queue.notNow` |
| / | Go to the filters | `queue.filters` |
| ⇧F1 | Show help on each part of the view | `window.help` |

## PRs

| Keys | Does | Id |
| --- | --- | --- |
| ↵ | Start the review, or work through the comments on your own; after a link to one comment or file, go on to it | |
| A | Review the whole pull request, where ↵ shows only what was pushed since your review | `pulls.whole` |
| N | Go to the next one to review | `pulls.next` |
| V | Open View: group, sort, and what to leave out; ⌫ in it has everything back | `pulls.view` |
| / | Find a pull request; ↑ and ↓ move among them, ↵ goes to one, Esc clears | `pulls.find` |
| R | Sync with Azure DevOps now; have Claude read again, on an open pull request whose read failed | `pulls.sync` |
| S | Have Claude start on what is in the way of your own: a conflict, a failed build or comments | `pulls.start` |
| M | Merge your own that is ready, or mark your draft ready for review, once you confirm it | `pulls.merge` |
| S | See what was pushed after the approval, when Merge asks | `pulls.seePush` |
| L / H | Open the row or folded group, or close the row, then fold its group | |
| Esc | Go back to the work item or session whose link led here | |

## Session

| Keys | Does | Id |
| --- | --- | --- |
| ⇧⌘R | Show the Review tab, or the session | `session.review` |
| ⇧⌘S | Maximize the stage or the plan beside the chat, or restore it | `session.maximize` |
| ⌘R | Rename the session | `session.rename` |
| ⌘D | Mark the session done, or not done | `session.done` |
| ⇧⌘A | Show the subagents | `session.subagents` |
| ⇧⌘L | Show the running app beside the chat, or put it away | `session.app` |
| ⇧⌘G | Show the Templates tab on the stage, or put it away | `session.templates` |
| ⇧⌘T | Open the terminal under the conversation or go to it, or fold it from inside | `session.shell` |
| ⇧⌘M | Show the MCP servers | `session.mcp` |
| ⇧⌘H | Hand off to a new session | `session.handoff` |
| ⇧⌘E | Go on with the session in a terminal | `session.terminal` |
| ⌘S | Save the handoff, in the handoff sheet | `handoff.save` |
| ⌘↵ | Start the next session, in the handoff sheet | |
| ⌥↵ | Add a phase, in the New plan sheet | |
| ⌥↑ / ⌥↓ | Move the phase, in the New plan sheet | |
| ⌘S | Save the plan, in the New plan sheet | `plan.save` |
| ⌘↵ | Draft the plan or start phase 1, in the New plan sheet | |
| ⌘. | Stop every running subagent, in the subagents pane | `subagents.stop` |
| ⌫ | Go back to every subagent, in the subagents pane | |
| ↵ | Go to what a subagent waits for, in the subagents pane | |
| Esc | Close the subagents pane | |
| / | Find a tool, in an MCP server's menu | `mcp.find` |
| ⌫ | Go back to every MCP server, in an MCP server's menu | |
| N | Go to the next step that failed, in a turn's steps | `steps.nextFailure` |
| ⌘⌫ | Archive the session | `session.archive` |
| ↵ | Stop the turn and archive, when Archive asks | |
| E | Archive or go to a terminal once the turn ends, when asked | `session.archiveLater` |
| Esc | Keep the session, when Archive asks | |
| ↵ | Send the message | |
| ⌘↵ | Allow what the card over the message box asks, also while you write | |
| ⌥↵ | Ask on the side, outside the conversation | |
| Esc | Close what you asked on the side | |
| ↑ ↓ | Step through messages you sent | |
| ⌘L | Focus the message box | `session.message` |
| Q | Write a note on the text selected in the chat | `session.note` |
| ↵ | Attach the note to the message | |
| ⌘↵ | Send the note now, by itself | |
| ⌘. | Stop Claude | `session.stop` |
| R | Start a session that stopped again | `session.restart` |

## Coordinator

| Keys | Does | Id |
| --- | --- | --- |
| E | Edit the briefs a coordinator proposes | `briefs.edit` |
| P | Go to the next picture a coordinator's proposal passes on | `briefs.picture` |
| ↵ | Leave out the picture you are on, in a coordinator's proposal | |
| ⌘↵ | Start the sessions a coordinator proposes | |
| ↵ | Reply to the session that asks, or open the one shown, under a coordinator's turn | |
| ⇧R | Make a standing rule of a session's question, under a coordinator's turn | `coordinator.makeRule` |
| ⇧L | Raise the share of the 5-hour window for today, under a coordinator's turn | `coordinator.raiseShare` |
| U | Take back what a coordinator decided last without you | `coordinator.takeBack` |
| ↵ | Stop the session that works on it, when Take back asks | |
| E | Let that session end its turn first, when Take back asks | `coordinator.takeBackLater` |
| Esc | Don't take it back, when Take back asks | |
| ⇧A | Add a folder a coordinator works in | `coordinator.addFolder` |
| A | Add a standing rule, on a coordinator's Rules | `rules.add` |
| ⌘↵ | Open Landing, once all of a coordinator's sessions are done | |
| ⌘↵ | Push a coordinator's sessions in this order, on its Landing | |
| J / K | Move the picked session down or up the order, on a coordinator's Landing | |
| C | Commit what a session left uncommitted, on a coordinator's Landing | `landing.commit` |
| E | Edit the note you are on, on a coordinator's Notes | `notes.edit` |
| N | Write a note, on a coordinator's Notes | `notes.add` |

## Surface

A [DSL surface](dsl-surfaces.md) in a session.

| Keys | Does | Id |
| --- | --- | --- |
| 1–9 | Pick option 1–9 | |
| ⇧R | Accept recommended option | `question.recommended` |
| ⌘↵ | Send surface reply | |
| Esc | Leave comment or edit mode | |

## Review

Shared diff, file-tree and navigation shortcuts across the Review tab, Cloud review and pull request reviews.

| Keys | Does | Id |
| --- | --- | --- |
| J / K | Next or previous change, across the files, in Review and Cloud review; in zen mode the one that shows | |
| [ / ] | Previous or next file, in Review and Cloud review | |
| V | Mark the file viewed: the one the focus is in, else the next not viewed; in the file list, also all in a folder or chapter | `review.viewed` |
| ↑ ↓ ← → | Move in the file list: → opens a folder or goes into it, ← folds it or goes to the one it is in | |
| Home / End | Go to the file list's first or last row | |
| ↵ | Go to the file in the diffs, or open or fold the folder or chapter, in the file list | |
| / | Filter the files; ↓ goes into the list, ↵ to the first match, Esc clears | `review.filter` |
| ⌘P | Filter the files too, in a session's Review, Cloud review and your own pull request | `review.filterToo` |
| ⌘B | Hide or show the file tree | `review.tree` |
| C | Comment on the code selected in the diff, on the cursor's line, or on Overview's step | `review.comment` |
| E | Change the code selected in the diff yourself, or the lines the cursor is in, or what Claude is told of the finding that is open | `review.edit` |
| ↑ ↓ ← → | Move the cursor in the diff's code; with ⇧, select | |
| ⇥ / ⇧⇥ | Take the cursor to Split's new side, or back to its old one | |
| ⌘G | Suggest a change to the new lines, in a comment box | `review.suggest` |
| W | Wrap the file's diff lines, or unwrap them | `review.wrap` |
| N | Go to Claude's next answer to your comments, or a review skill's next finding, in a session's Review | `review.nextAnswer` |
| X | Settle the comment whose answer is open, or leave the finding that is open, and go to the next, in a session's Review | `review.settle` |
| A | Have Claude fix the finding that is open, and go to the next, in a session's Review | `review.fix` |
| R | Show the newest, once files have changed under a session's Review | `review.newest` |
| ⌘L | Ask Claude about the code selected in the diff, or the cursor's line, in a session's Review, or in zen mode about the change, and ask more in its box; outside the code, or in an empty question, go to the chat's message box | `session.message` |
| C | Turn Claude's answer to a question about lines into your comment on them | `pull.commentAnswer` |
| ↵ | Have Claude fix the finding that shows alone, and go to the next, in a session's Review | |
| Esc | Leave zen mode, in a session's Review | |
| ⌘↵ | Approve the changes, in a session's Review | |
| ⇧⌘↵ | Request changes, in a session's Review | |

### PR only

A teammate's pull request (its foot lists up to six keys for what has the focus, ending with `?`) and your own pull request.

| Keys | Does | Id |
| --- | --- | --- |
| ⌘P | Go to a file of the review, a symbol it adds or changes (@), or a line of the open file (:) | `pull.goTo` |
| N | Go to Claude's next suggestion | `pull.nextSuggestion` |
| A | Add the suggestion to your review | `pull.addSuggestion` |
| E | Edit the suggestion before you add it | `pull.editSuggestion` |
| X | Discard the suggestion; in Threads, resolve the thread | `pull.discard` |
| ↵ | Comment on the selection or the cursor's line | |
| ⌘L | Ask Claude about the lines selected in the diff, in a box under them, or with none about the pull request, or in zen mode about the change; in that box, ask more | `pull.ask` |
| ⌘\ | Hide or show the context rail | `pull.rail` |
| ⇧R | Open or close the Reviews panel: your review skills, and how each goes | `pull.reviews` |
| ⇧⌘↵ | Finish review: your drafts, your vote and Post (⌘↵ too) | |
| ⌘↵ | Post your drafts as comments, on a pull request that is open and no longer asks you | |
| Esc | Back to the pull requests; in zen mode, out of it first | |
| ⇧C | Go to the open chapter in the file tree, in Files | `pull.chapter` |
| ]] / [[ | Open the next or previous chapter in the file tree | |
| ]c / [c | Next or previous change, across the files | |
| ]t / [t | Next or previous thread | |
| ]s / [s | Next or previous suggestion of Claude's | |
| ]f / [f | Next or previous file | |
| gg / G | Top or bottom of the file the focus is in | |
| gd | Peek at the definition of a name in the diff; again, of the next name on the line | |
| ↵ / ⇧↵ | In a peek, go to the definition, or list the name's uses in the pull request | |
| zc / zo | Fold or open the change the focus is in | |
| ⇧Z | Zen mode: read one change at a time, or a review skill's findings, with nothing around it, or go back to all of them | `pull.zen` |
| [ / ] | Step through the filters, in Threads | |
| ↵ | Open the step or the file in Files, in Overview | |
| J / K | Move through the threads, the findings, the pushes in Iterations, the steps or files in Overview, or the changes in zen mode | |
| N | Show only what was pushed since you looked, in Overview | `pull.onlyNew` |
| S | Start with the riskiest file, or go on where you left off, in Overview | `pull.start` |
| R | Reply to the thread, in Threads and in zen mode; have Claude read again, in Overview after its read failed and in Files where it missed a chapter | `pull.reply` |
| ↵ | Show the thread in Files, in Threads, or the finding, in Findings; open the pushes in Files, in Iterations | |
| F / T | Pick the pushes to compare from and to, in Iterations | |
| A | Show every change again, in Iterations | `pull.everyChange` |
| ⌘↵ | Start with Claude, on your own pull request without a session | |
| ⇧⌘R | Set Waiting for Reviewer, or take it off, on your own pull request | `ownPull.askAgain` |
| N / J / K | Move to the next or previous open thread, on your own pull request | |
| J / K | Move to the next or previous check, on your own pull request | |
| R | Reply to the picked thread, on your own pull request | `ownPull.reply` |
| ↵ | Act on the picked thread, on your own pull request | |
| ↵ | Fix the picked check's build in a session, on your own pull request | |

## Work

| Keys | Does | Id |
| --- | --- | --- |
| ↵ | Open the work item | |
| S | Start a session from the work item, fix its failed build or run, or go to the session that is open | `devops.start` |
| R | Write in the discussion, on a work item's page and in Threads | `devops.reply` |
| @ | Name someone, in a comment on a work item | |
| # | Link a work item, in a comment on one | |
| ! | Link a pull request, in a comment on a work item | |
| M | Move the work item to another state or sprint, from its page or the board | `devops.move` |
| A | Change who has an issue on GitHub, on its page | `devops.people` |
| L | Change the milestone of an issue on GitHub, on its page | `devops.milestone` |
| D | Have Claude draft a reply, in Threads | `devops.draft` |
| P | Show or hide the earlier messages of a long discussion, in Threads | `devops.earlier` |
| E | Edit Claude's draft, on a work item's page and in Threads | `devops.editDraft` |
| I | Edit the text of the work item, on its page | `devops.edit` |
| → / ← | Open the next part of a long description on a work item's page, or fold the last one; with ⇧, all of them | |
| ⇥ / ⇧⇥ | Step between My work, Sprint, Threads, All items and Pipelines | |
| N | Go to the next discussion that waits for you, in Threads | `devops.nextDiscussion` |
| X | Say Not now to the discussion that waits for you, or take that back, in Threads and on a work item's page | `devops.notNow` |
| PgUp / PgDn | Scroll the picked discussion, in Threads | |
| Esc | Leave the work item for what it was opened from | |
| C | Have Claude check a work item's acceptance criteria against its pull request | `devops.criteria` |
| D | Show or hide a work item's details, in a narrow window | `devops.details` |
| H | Show or hide a work item's history, on its page | `devops.history` |
| U | Write your stand-up, in My work | `devops.standUp` |
| ↵ | Open the run, in Pipelines | |
| Esc | Leave the run for the list, in Pipelines | |
| A | Show all of them in Work, from the pipelines under the title bar | `pipelines.all` |
| W | Have Claude say why the picked run failed, in Pipelines | `devops.why` |
| R | Re-run the failed jobs or stages of the picked run, in Pipelines | `pipelines.rerun` |
| X | Cancel the running pipeline, in Pipelines | `pipelines.cancel` |
| N | Start a manual pipeline run, in Pipelines | `pipelines.run` |
| O | Open the log of the failed build, in My work and on a work item's page, or the run where it ran, in Pipelines | `devops.log` |
| L / H | Open a row in place, or close it, in My work | |
| Y | Keep the open item that nobody has touched for over a month, in My work | `devops.keep` |
| B / X | Move that item to the backlog, or take you off an issue, or close either, on a sheet you send | |
| W | Open the waiting changes sheet (Outbox), when changes wait to go out | `devops.outbox` |
| T | Have Claude suggest the tasks of an item that has none, in Sprint, or the sub-issues of an issue, on its page | `devops.tasks` |
| B | Show the sprint as a board, or as a list, in Sprint | `devops.board` |
| H / L | Go to the column on the left or right, on the board | |
| [ / ] | Go to the sprint before or after, in Sprint | |
| ⌘Z | Send the card you just dropped in another column back, on the board | |
| V | Group the sprint and pick what it shows, in Sprint | `devops.sprintView` |
| / | Go to the find field, in All items or from a sprint without items | `devops.find` |
| V | Pick the order and whether done items show, in All items | `devops.itemsView` |
| ⌘R | Read your work, the sprint, your discussions, all items, the pipelines or the open work item again | `devops.refresh` |

## Space

| Keys | Does | Id |
| --- | --- | --- |
| N | Needs you | `space.needsYou` |
| J | Next card that waits | `space.nextCard` |
| P | Pull requests | `space.pulls` |
| D | Work | `space.devops` |
| Y | History | `space.history` |
| O | Home | `space.home` |
| 1–9 | Workspace 1 to 9 | |
| S | Start a session | `space.newSession` |
| R | Review or the session | `space.review` |
| A | Subagents | `space.subagents` |
| V | The running app | `space.app` |
| C | The terminal | `space.shell` |
| M | Message box | `space.message` |
| H | Focus the pane on the left | `space.paneLeft` |
| L | Focus the pane on the right | `space.paneRight` |
| W | Pane keys | |
| Z | Zen mode | `space.zen` |
| B | Fold or unfold the sidebar | `space.sidebar` |
| T | Light or dark | `space.theme` |
| , | Settings | `space.settings` |
| : | Command line | `space.command` |
| E | Earlier messages | `space.earlier` |
| F | Send feedback | `space.feedback` |
| ? | Every key | `space.shortcuts` |
| W H / J / K / L | Focus the pane that way | |
| W ⇧H / ⇧J / ⇧K / ⇧L | Move the session to that side of the layout | |
| W M H / J / K / L | Move the session into the pane that way, as a tab | |
| W V / S | Split the pane's tab out to the right, or below | |
| W X | Move the session to a row of its own | |
| W = | Even out the pane sizes | |
| W Z | Maximize the pane, or restore it | |
| W F | Maximize the stage or the plan beside the chat, or restore it | |
