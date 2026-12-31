# Review Claude's changes

Each session has a Review tab that shows what Claude changed, like a pull request page. It reads the folder with git,
so the folder must be a git repository.

![The Review tab: scopes along the top, the file list with "0 of 7 viewed", and a unified diff with Revert hunk on each hunk](images/review.png#gh-dark-mode-only)
![The Review tab: scopes along the top, the file list with "0 of 7 viewed", and a unified diff with Revert hunk on each hunk](images/review-latte.png#gh-light-mode-only)

## Open it

Press ⇧⌘R in a session, or **Review this turn** on an approval card in the chat, which opens it on This turn. Press
⇧⌘R again to go back to the chat, or ⌘L to go back and write a message. With the cursor in the code ⌘L
[asks about it](#ask-claude-about-the-code) instead.

## Pick what to compare

The scope picker at the top decides where the diff starts. Every scope ends at the files as they are now:

```mermaid
flowchart LR
  Main(["The branch left main"]) -->|"Branch vs main"| Now(["Now: the files on disk"])
  Parted(["The two sides of a<br/>Would conflict line parted"]) -->|"Since they parted"| Now
  Commit(["Your last commit"]) -->|"Not committed"| Now
  Start(["The session started"]) -->|"Whole session"| Now
  Last(["Your last Approve<br/>or Request changes"]) -->|"Since my review"| Now
  Looked(["The row's count began"]) -->|"Since I looked"| Now
  Turn(["The latest turn that<br/>changed something started"]) -->|"This turn"| Now
```

| Scope | Shows changes since |
| --- | --- |
| This turn | The latest turn that changed something started. One that only answered a question doesn't count |
| Since I looked | The count on the session's row in the sidebar began: when you had looked at the session and left it. It stays there until the row counts new changes, or until you send a review. **Diff since I looked** on the row opens this one |
| Since my review | You last pressed Approve or Request changes; this is where it opens |
| Whole session | The session started |
| Branch vs main | The branch left `main` (or `origin/HEAD`, or `master`) |
| Since they parted | This session's side parted from the one it [would conflict with](work-in-workspaces.md). It is there only while the session's row says **Would conflict**, and that line opens it at the file. When the row has two such lines, it is about the one you picked last, or the first. Once that line goes, Review goes to Branch vs main |
| Not committed | Your last commit; an empty session's **Review** opens this one |

The first four leave out what came in from `main` in the meantime, such as by a pull or a merge, and keep the
session's own work once its pull request is merged and pulled back
([decision 0076](../decisions/0076-review-leaves-out-main.md)). They show what changed in the folder, yours too.

When other sessions work in the same folder, the file list has a part for each: **This session**, **Not known whose**
and **Others in this folder**. MoonVane knows whose a file is by the edits Claude made in each session. A file that a
command changed, or you, is not known. A line over the diff of another session's file names that session. You can't
revert it from here, and **Approve** is off when only such files have changed.

Untracked files count, and your own staging is left alone ([decision 0009](../decisions/0009-diff-snapshots.md)).

## Read the files

1. Go through the file list. Its files stand in their folders, and the diffs come in the same order. Click a file to go
   to its diff, or a folder to fold it. When you scroll down, a line at the list's top names the folders you are in; press
   one to go back to it. The file you are reading is marked in the list, which scrolls along with you.
   The list counts how many you have viewed. Generated files, such as migrations
   and lock files, wait folded in the **Generated** row at its end and don't count
   ([decision 0037](../decisions/0037-generated-files.md)).
   To find a file, press / or ⌘P and type a part of its name, the first letters of its words (`uhp` finds
   `UpdateHarvestParameters`) or a part of its folder. The letters found are underlined, and the box says how many files
   match. ↵ goes to the first one, ↓ into the list, and Esc clears the box.
   Press **Hide viewed** under the list to see only what is left, and **Fold all** or **Unfold all** to fold or open every
   folder. Drag the list's edge to make it wider or narrower; a double-click puts it back.
   Press ⌘B to hide the list, and again to show it. In a narrow window or pane it is hidden: press **Files** above the
   diffs, or ⌘B, to open it over them.
2. Press V, tick **Viewed** in a file's header or press the ring before its name in the list to mark the file viewed. It
   folds to its header, and the ring is ticked. The ring is an orange dot when Claude changes the file after that. The
   marks are still there after a restart, for the 50 sessions you marked files in last. In the list, a speech bubble counts your drafts on the file, and **A**, **D** or **R** at the end says it is new, deleted
   or renamed. A folded folder shows what its files add up to. Point at a folder and press the ring at its end to mark
   everything in it viewed, and press it again to take that back. From the keyboard, Tab goes to the list and ↑ and ↓ move
   in it without moving the diffs: → opens a folder or goes into it, ← folds it or goes to the one it is in, ↵ goes to
   the file in the diffs, and V marks the file or everything in the folder. The header stays
   at the top of the diffs while you read the file, so its path is always in sight; press its name to go back to the
   file's top. Under it, a line names the class and method you are in; press one to go to where it starts.
3. Switch between **Unified** and **Split** at the top to read the diff one way or side by side. Long lines wrap at the pane's
   edge; press W in a file, or its **Wrap**, to unwrap it and scroll sideways instead.
   [Settings › Code and diffs](change-settings.md#change-how-code-shows-in-reviews) says how every review opens.
4. Look at the strip at the diffs' right edge to see what lies further down the file: its changes and your drafts, with
   a band over the lines you see. Hover a mark for its name, press the strip to go there, or drag to scroll.
5. Press **Show _n_ unchanged lines** between hunks for more context.
6. Press **Open in Antigravity** on a file's header to open it in Antigravity at its first change.
7. Right-click a file in the list, or focus it and press ⇧F10, for **Open in editor**, **Copy path** and **Mark
   viewed** (V). A folder has **Fold**, **Copy path** and **Mark all viewed**. Right-click a draft of yours for **Discard**.
   Right-click a diff line for **Comment on this line**, **Ask Claude about this line**,
   **Open in editor at this line**, **Copy line** and, where its hunk can be reverted, **Revert this change…**, which asks
   as **Revert hunk** does. With text selected
   in the diff, a right-click gives the system's menu, so its Copy copies the selection.
8. Drag over the code to select it, and copy it with ⌘C. You get the code alone, without line numbers, signs or the
   comments between lines, so it can be pasted straight into a file.
9. Click in the code to put a cursor there. It moves and selects as in an editor: the arrows, a word at a time with
   ⌥← and ⌥→ (Ctrl+← and Ctrl+→ on Linux), to the line's ends with ⌘← and ⌘→ (Home and End), and to the file's ends
   with ⌘↑ and ⌘↓ (Ctrl+Home and Ctrl+End). Hold ⇧ to select. The status bar says the line and the column. Nothing you
   type changes the code until you [open a field for it](#change-lines-yourself) with E; Tab goes on to the next button.
   In Split the cursor is in one side at a time, and a selection stays in the side it started on. Click in the other side to go there, or press Tab, and ⇧Tab to go back.
10. Put the cursor on a name, or double-click it, to see where else the file says it: the lines shown get a grey ground
    behind each use, a comment's too.

A new, changed or deleted image shows as a picture with its size in pixels, a changed one as it was before beside how it
is after. Click one to see it at full size; Esc closes it. Other binary files say only that they changed.

A file with more than 1,000 changed lines starts folded as _Large diff_, and a generated file as _Generated_. Press
**Show** to read it.

## When files change while you read

Review shows the files as they were when it read them, and nothing moves while you read. When some have changed since, a
line over the diffs says how many. Press R, or **Show the newest**, to read them again. A draft goes along to where its
lines are now. While you write a comment, add or cancel it first.

## Ask Claude about the code

![A box under three marked lines of a diff: two questions with their answers, the files Claude read, and Turn into comment, Ask more and Dismiss](images/ask-in-review.png#gh-dark-mode-only)
![A box under three marked lines of a diff: two questions with their answers, the files Claude read, and Turn into comment, Ask more and Dismiss](images/ask-in-review-latte.png#gh-light-mode-only)

1. Select the code you wonder about and press **Ask** (⌘L). For one line, put the cursor on it and press ⌘L, or
   right-click it for **Ask Claude about this line**. A box opens under the lines, which stay marked.
2. Write your question and press ↵. Claude gets the code along with it, and is told to change nothing unless you ask for
   it. While Claude works on something else the question waits, and **Send now** hands it over at once.
3. Read the answer in the box, with the files Claude read for it. The diff moves up as the answer grows, so its end stays
   in view, until you scroll yourself. **Ask more** (⌘L) asks another question about the same lines, and **Stop** ends an
   answer that is on its way.
4. Press **Dismiss** (Esc) to close the box. Your drafts, your viewed marks and your cursor are as they were.
   To keep the answer, press **Turn into comment** (C): it becomes a draft on those lines, which you can change before
   you send your review.

If the lines change while the box is open, it stays under them and says so, with what was said. A question you ask then is
about the lines as they read now.

Your questions are part of the session's chat, so Claude remembers them. There each one stands under its place, such as
`vat.ts:25–27`: press the place to go to those lines in Review, with the answers under them. Asking about the same lines
again brings the answers back too, also after a restart, for as long as the code is in the changes.

To write to the chat instead, press ⌘L with nothing in the question, or outside the code. A session that has stopped
can't be asked anything until it runs again.

## Comment and send

1. Press **+** beside a line, or its number, and write a comment. For a word or any other part of the code, select it
   and press **Comment** (C): the comment is on just that, which stays marked in the file. Point at the comment to see
   its code stand out. For several lines, drag down their numbers; hidden lines between them open. With the keyboard,
   put the cursor on a line, or select with ⇧ and the arrows, and press C or ↵. **Add to my review** (⌘↵) keeps it as a
   draft, which is still there after a restart; Esc cancels. The cursor is back on its line after either.
   The comment looks as it will be read, and you give it lists, bold words or a link [as in an item's
   text](see-your-work-in-azure-devops.md#edit-a-work-item).
   To suggest the code itself, press **Suggestion** (⌘G) on new lines: the box gets a block of code holding
   the lines, which you edit into what they should be. Under the text, the change shows as a small diff, and Claude gets it
   as the lines before and after.
2. Press **Request changes** (⇧⌘↵) to send every draft to Claude as one message, or **Approve** (⌘↵) when it looks
   right. Either one closes Review and shows the session's chat, and moves **Since my review** and **Since I looked**
   to what you just read. What you reviewed doesn't show there again; what Claude changed while you read does. The
   message quotes the code each comment is on, so Claude finds it when it has moved since.

**Approve** is off while the scope has no changes and you have no drafts. When everything in the session's folder is
committed and pushed, a line over the files says so.

## Read Claude's answers

Claude answers each comment of a review where you asked for changes. Open Review again when it is done:

![Claude's answers beside the changes: Disagrees, Not fixed, Answered and Fixed, each with your comments, and the open one under its line in a file that didn't change, with Claude's answer, Leave it and Reply](images/review-answers.png#gh-dark-mode-only)
![Claude's answers beside the changes: Disagrees, Not fixed, Answered and Fixed, each with your comments, and the open one under its line in a file that didn't change, with Claude's answer, Leave it and Reply](images/review-answers-latte.png#gh-light-mode-only)

1. **Answers** stands where the file list was, with what Claude disagrees with or didn't fix first. **Files** has the
   list back.
2. Press N, or a comment in the list, to see Claude's answer under the line. The links after it go to the change.
3. Press X when you are done with it: **Done** when Claude fixed it or answered your question, **Leave it** when you let it
   be. The next one opens.
4. Or press **Reply** and write what you still want. It goes to Claude with your next **Request changes**.

A file that Claude left as it was, as when it disagrees, stands first among the changes until you have settled the
answers on it. It says **unchanged since your review** and doesn't count as a change.

What you haven't settled stays for your next review. **Approve** settles everything.

## Have a review skill read them

A review skill of your team's or your own, such as `/team-review`, can read what Claude changed before you do. It needs a
folder in git, and the skill in the repository's `.claude/skills` or in `~/.claude/skills`.

1. When Claude is done, press the skill's name under its answer in the chat. It starts in a session of its own in the
   same folder. The line there says how long it has read, and **Open its chat** goes to it.
2. What it found shows in the chat, with a tick for each finding. What blocks and what should be fixed is ticked. Press a
   finding's file and line to read the code in Review.
3. Tick what Claude should fix and press **Have Claude fix**, or ↵ from a tick. Claude gets them as a review and
   [answers each](#read-claudes-answers). What you leave without a tick goes away.

![What a review skill found, in the chat: four findings, each with a tick, how serious it is, what is wrong and its file and line, and under them Have Claude fix 3, One at a time and Open in Review](images/review-findings.png#gh-dark-mode-only)
![What a review skill found, in the chat: four findings, each with a tick, how serious it is, what is wrong and its file and line, and under them Have Claude fix 3, One at a time and Open in Review](images/review-findings-latte.png#gh-light-mode-only)

**One at a time**, or ⇧Z from a tick, goes through them with only the change each is about. ↵ has Claude fix it, X leaves
it, E changes what Claude is told, and J and K go on and back. After the last one, or with Esc, you are back in the chat
with the ticks as you left them.

![One finding under the change it is about: a bar with a title for each finding on top, the code in a column in the middle, then what happens, the proof and the fix, and Fix it, Edit and Leave it](images/review-finding-one.png#gh-dark-mode-only)
![One finding under the change it is about: a bar with a title for each finding on top, the code in a column in the middle, then what happens, the proof and the fix, and Fix it, Edit and Leave it](images/review-finding-one-latte.png#gh-light-mode-only)

**Open in Review** shows the same findings beside the code: a list in the file list's place, and each under its line. Pick
one to read what happens, the proof and the fix.

- A has Claude fix it, X leaves it, and both go to the next. N goes there without an answer.
- E changes what Claude is told.
- **One at a time**, or ⇧Z, goes through them here too, and back to the list.
- **Request changes** sends the ticked ones together with your own comments.

**Reviews** in the header, or ⇧R, lists the review skills in Review too. Start one there, follow its chat beside the
code, and answer what it asks there.

With nothing ticked the button is **Leave them all**. Right-click the findings to tick all, tick none or discard them.

## Read one change at a time

Press ⇧Z (or Space then Z) for zen mode. It takes you through the changes in the scope you picked, one at a time, with
everything else hidden.

![Zen mode on one change: a bar for each change on top, grouped by file, the file and function, the code in a column in the middle, and Next change and Revert under it](images/review-zen.png#gh-dark-mode-only)
![Zen mode on one change: a bar for each change on top, grouped by file, the file and function, the code in a column in the middle, and Next change and Revert under it](images/review-zen-latte.png#gh-light-mode-only)

- J goes to the next change and K back. Generated files are left out.
- C comments on the cursor's line. Your comments stand under the change.
- ⌘L asks Claude about the change, in a box under it. Select some lines first to ask about only those.
- **Revert** takes the change back out of the file, after you confirm. The next one takes its place.
- A file counts as viewed when you go on from its last change, once you have seen all of them.

After the last change you get a list of them all, with what you did in each. Click one to go back to it, or send your
review from there with **Request changes** or **Approve**.

![The end of zen mode: You have read all 6 changes, each change with what you did there, and Request changes and Approve below them](images/review-zen-end.png#gh-dark-mode-only)
![The end of zen mode: You have read all 6 changes, each change with what you did there, and Request changes and Approve below them](images/review-zen-end-latte.png#gh-light-mode-only)

Press ⇧Z or Esc to go back to all the files, at the line you were on. In a window narrower than 960px the review is one
column already, so ⇧Z does nothing.

## Change lines yourself

For a small thing you don't have to ask Claude. In a session's review you can write in the diff:

![A field in the diff over four lines of code, with their numbers, and Cancel and Save under it](images/edit-lines.png#gh-dark-mode-only)
![A field in the diff over four lines of code, with their numbers, and Cancel and Save under it](images/edit-lines-latte.png#gh-light-mode-only)

1. Put the cursor on a line and press E. The field takes all the new lines around it. To change other lines, select them
   first. A right-click has **Change this line** too.
2. Write, and press **Save** (⌘↵). Your lines are in the file, and the diff shows them. With all the text gone, Save takes
   the lines away.
3. Esc leaves the file as it was.

It changes the file, not git's index, and Claude isn't told. When the file has changed since you read it, MoonVane says so
and keeps what you wrote. Lines that were removed, and files of another session, can't be changed here.

## Undo one change

**Revert hunk** takes one hunk back out of the file, after you confirm with **Revert**. It changes the file, not
git's index, and fails if the file no longer matches the hunk. A file Claude deleted has **Bring the file back** there
instead, and a new one has **Remove the file**.

## Review a cloud session

A [cloud session](run-work-in-the-cloud.md) that has pushed has **Review** in its view, and ⇧⌘R opens it
too. It shows what the session's branch changed since it left the branch it started from, as GitHub had it when
MoonVane last read it. The file list, the viewed marks, **Unified** and **Split**, and J, K, [, ], V, / and ⌘B work as
above.

This review only reads. It takes no comments and no questions, because you write to a cloud session on claude.ai, and it has no
**Revert hunk** and no **Open in editor**, because the files aren't in a folder on this computer. Press ⇧⌘R again, or
**Back to the session**, to go back.
