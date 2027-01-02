# Review a teammate's pull request

Review a pull request in MoonVane, with Claude's first read to start from. Claude reads the code and drafts; only you
post. You need an account on Azure DevOps or GitHub, and a pull request there that asks for your review.

## Sign in once

For GitHub, see [Work with GitHub](work-with-github.md#connect-it). For Azure DevOps:

1. Open Settings › Accounts (⌘,).
2. Sign in with your organization's name and a personal access token made for it, or with the Azure CLI if `az` is
   signed in on this computer. The Azure CLI reaches every organization you are in.

Settings lists the rights a token needs and, once you are signed in, which of them yours has. It needs Project and Team (Read) to sign in, Code (Read & write) to post your review, Identity (Read) to find pull requests that ask one of your
teams, Build (Read) for the [failed builds in Needs you](answer-from-needs-you.md#failed-builds-on-your-branches), and Work Items (Read) to show the titles of linked work items, or Work Items (Read & write) to also
[reply to your team](see-your-work-in-azure-devops.md#reply-to-your-team). MoonVane keeps the token encrypted with your system's keychain, and refuses to keep it
without one. A token made for *All accessible organizations* stops working on 27 January 2027, and Settings says so if you
use one. It syncs your pull requests then, and every 5 minutes after.

## Pick a pull request

Press ⇧⌘P, or **Pull requests** in the sidebar. The list is in the order to take it, and each row says why it stands
there:

![The pull requests: a sentence that says what to review next, then the groups Review now, Yours, needs you, and Yours, ready to merge, each row with why it stands there and how long it takes, then the folded groups under Later, and the first pull request in a panel beside the list](images/pr-inbox.png#gh-dark-mode-only)
![The pull requests: a sentence that says what to review next, then the groups Review now, Yours, needs you, and Yours, ready to merge, each row with why it stands there and how long it takes, then the folded groups under Later, and the first pull request in a panel beside the list](images/pr-inbox-latte.png#gh-light-mode-only)

- **Review now.** New pushes since your vote come first, wherever you voted and also when the push reset your vote,
  then those where only your vote is missing, then the ones that have waited longest, then those that ask your team. One that builds on another stands right under it, with
  **Review !n first**: its branch starts from the other one's.
- **Yours, needs you.** A conflict, a failed build, comments to answer, a vote against, no reviewers, or a
  [push after the approval](#when-someone-pushed-after-the-approval).
  [Have Claude start on it](#have-claude-start-on-your-own) from here.
- **Yours, ready to merge.** Approved, with every policy passed and no conflict. [Merge it](#merge-your-own) from here.
- **Waiting for others.** You have voted, or someone else has something to fix or a vote to cast.
- **Dependency updates.** What Renovate and Dependabot opened. Those that passed can be reviewed in one go: **Review n
  together** opens the first, and the next one each time you post your vote. Leave a review, and it stops there. An
  update that failed or conflicts says so and is reviewed by itself.
- **Your drafts.** Nobody is asked to review them yet. [Mark one ready](#mark-your-draft-ready) from here.

The sentence on top names the one to review next, how many of your own need you, and, while
Claude reads them, how far it is. Once it has read them it says about how long the reviews take.
When the list is long, the last three groups are folded under **Later** to a line each: picking one shows its pull
requests in the panel beside the list with **Unfold group** (↵). Click one or press L or ↵ to open it, and H on a
closed row to fold it again.

At the end of a teammate's row stands about how many minutes a review takes. Three bars before it mean that Claude found
something to look closer at: red for a likely bug, orange for something worth asking. Hover over it to see what, and how
much changed. Both come from Claude's first read, and neither changes the order. Claude reads one at a time, in
about the order of the list, and the one whose review you start or go back to comes next. One you have started says how
far you are, such as *6 of 21 read*.

The picked pull request stands beside the list: what it does and for which work item, what is new or in the way, how the
votes and the checks stand, what to read in which order, and its branch. Hover over the votes to see each one. When its author has
pushed since your review, **Review what's new** (↵) shows only those pushes and **Whole pull request** (A) all of it,
and your oldest comment without an answer is quoted. Click a row to look at another; a double click, or ↵, opens its
review. In a wide window (from 2000 pixels) the steps show their lines too, and you can drag the edge between the two to
give either more room; a double click on it puts it back.

Click the work item to open its page in Work. **Esc** there comes back to the pull request.

In a narrow window the first one is open under its row instead. Click another row, or press L on it, to open that one,
and H to close it.

To find one, press / and type a part of its title, its number, a person, a repository, a branch or a task. ↑ and ↓ move
among the matches, ↵ goes to one, and Esc brings the whole list back.

Every row says which repository it is in. To see only one repository, or one project, press ⇧F or the place button at
the right end of the title bar and pick it. The pick holds in Work, Needs you and History too, and **Everywhere** brings the rest back.

**View** (V) lists them another way: grouped by person or repository, the oldest or the shortest first, without
dependency updates or drafts, or only one repository or person. A chip over the list says what else is left out; click it
to have it back. MoonVane remembers your choices.

A sync runs every five minutes, and R runs one now. When one fails you keep the last list, with a line over it that says
why, how old the list is and what to do: you are offline, your sign-in has expired, or Azure DevOps answered with an
error. An organization that couldn't be read is named there too, so you know that its pull requests are missing.

Tab and ⇧Tab step through **Everything**, **To review · n** and **Yours · n**, and an empty tab offers **Show all**.
Move with J and K, or go to the next one to review with N. The key bar at the foot shows **S start with Claude** only
when Claude can start on the picked pull request's next step. Press **Start review** (↵). Right-click a row, or focus it and press ⇧F10,
for **Start review** on that row (**Work through comments** or **Open**, with **Start review** beside it, on your own pull request).
Esc in a review brings you back to its row, where J and K go on. Inside a review, **Files · n** leaves out generated
files, right-clicking a file row opens its menu (Open in editor, Copy path, Mark viewed), and a folder's or a chapter's
(Fold, Copy path on a folder, Mark all viewed), definition peeks follow Settings ›
*Wrap long lines*, and the Threads tab shows the **R** shortcut on **Reply**.

Claude reads each pull request that waits on you in the background, in a clone MoonVane keeps for itself. Until the
read is done, the panel says so, and you can start without it. If the read fails, the panel says why it stopped, and
**Read again** (R) has Claude try once more. Settings › Accounts can turn this off, for every repository or
for one.

If your repository has rules for Claude in `.claude/rules`, Claude goes by those that cover the changed files, and names
the rule when it comments on one that is broken. It takes them from the branch the pull request goes into, so a pull
request can't change the rules it is reviewed by.

## Pull requests on GitHub

Once you [track repositories on GitHub](change-settings.md#track-github-repositories), their pull requests stand in the
same list, in the same order and with the same keys. The number says where one is: `#214` on GitHub, `!1482` on Azure
DevOps. You review a teammate's as this page says. The Iterations tab lists the pushes GitHub
tells of, and the Threads tab puts what people said on the whole pull request under *Comments*. **Finish review**
has GitHub's three verdicts: *Approve*, *Request changes* and *Comment*. Your comments on the code and the verdict go as
one review, then your replies and the threads you resolved. *Request changes* needs at least one comment on the
code. GitHub takes comments only on lines it shows among the changes, so one on another line goes in the review's text,
with its file and line. It also marks whole lines only, so a comment on part of a line, or from the middle of one
to another, begins with a quote of where your selection starts and ends. The box shows the quote while you write. You [work through the comments on your own](work-through-comments-on-your-pr.md) and
[merge them](#merge-your-own) here too.

## Have Claude start on your own

When something is in the way of one of your own that Claude can work on, pick it. The panel has a button for it. Press it, or S:

- **Solve with Claude** merges the branch you target into yours and solves the conflicts. Claude asks you where the two
  want different things.
- **Find the cause** looks for why the build failed, and says so before it changes anything. Claude can't read the
  build's log in Azure DevOps, so it runs what the build runs.
- **Draft answers** writes an answer to each open comment, for you to read and send.

MoonVane shows the pull request's session and tells Claude what to do there. Nothing is pushed or sent: that stays with
you, as [work through comments on your pull request](work-through-comments-on-your-pr.md) says.

## Mark your draft ready

MoonVane opens your pull requests as drafts. When one is ready for review, press M on it under *Your drafts*, or **Mark
ready…** in the panel. MoonVane asks first: the dialog says whether the build passed, what is in the way, and who is asked
for a review. **Mark ready** (⌘↵) sends it, and Esc leaves it a draft.

When a session on this computer works on the branch, the dialog also says whether everything is pushed. Your reviewers
don't see what isn't.

Azure DevOps asks the reviewers once the pull request is ready. GitHub asks them while it is still a draft, and adds the code
owners once it is ready, where the repository has any.

The row says *Marked ready* until the next sync. While the list is an old one, as when you are offline, the panel says
*Mark ready when synced*.

## Merge your own

Press M on a pull request under *Yours, ready to merge*, or **Merge…** in the panel. MoonVane asks first: the dialog says who
approved, that the build passed and that it merges cleanly, and what will happen. *Delete the branch* is
ticked; closing its tasks is not. **Squash and merge** (⌘↵) merges it in Azure DevOps, and Esc leaves it as it is. To
keep each commit, pick **Merge with a merge commit** behind the arrow beside the button, then press the button. Picking
it merges nothing.

If someone pushed since the list was read, or a policy says no, nothing is merged and the dialog says why. While the list
is an old one, as when you are offline, the panel says *Merge when synced*.

On GitHub the arrow has the ways the repository allows. MoonVane starts with the way you used last. The dialog asks
about the branch only where GitHub doesn't delete it itself, and never touches one in a fork. When GitHub takes long over
a merge, the row says *Merge sent* until it is done. If it comes to nothing, MoonVane says why over the window and the row
has **Merge…** again.

Where the branch you target has a merge queue, the button is **Put in the queue**. GitHub then tests the pull request
with those ahead of it and merges it. Its row says *In the merge queue, 2nd in line* under *Waiting for others* until it
is merged. If GitHub throws it out, it moves to *Yours, needs you* with the reason, and **Merge…** puts it back.

In a repository on GitHub where you can't merge, one that is ready stands under *Waiting for others* and says *Approved,
waits for someone who can merge*. There is nothing left for you to do.

### When someone pushed after the approval

A pull request of yours that a teammate pushed to after it was approved stands under *Yours, needs you*. The panel says who
pushed what. **See the push** (↵) shows only the changes since the approval, and then the pull request is ready to merge
again. **Merge…** works before that too: the dialog then says first what was pushed, and **See the push** (S) there shows it
instead.

Reading the push another way counts as well: comparing from the approved push, or one before it, in *Iterations*, or marking
the files it changed as viewed in *Start review*.

GitHub often doesn't say who pushed, so there the row names who wrote the new commit. When MoonVane can't tell what came
after the approval, the row stays under *Yours, ready to merge* and says *Approved, pushes since not known*. Look at its
pushes under **Iterations** before you merge.

## Find your way in

The review has four tabs, five once a review skill [has reviewed it](#have-your-teams-review-skill-review-it), and opens on Overview; **Review what's new** opens on Files instead. Tab and ⇧Tab step through
them, unless you are typing in a box:

| Tab | Shows |
| --- | --- |
| Overview | What the pull request does in a sentence, the author's description, its work items, branches and tags, and Claude's walkthrough of the change step by step, beside your review so far, policies and reviewers. |
| Files | Every changed file as a tree, under Claude's chapters or by folder. |
| Findings | What a review skill found, one finding at a time. |
| Threads | Every comment thread: open, resolved and your drafts. |
| Iterations | The pushes, newest first, and what changed between two of them. |

The walkthrough explains the change in at most eight steps, one under the other. Each has a few sentences, the real lines from the diff with
Claude's notes under them, and sometimes a likely bug or a question worth asking. J and K go to the next and previous
step, ↵ opens its lines in Files, and C drafts a comment on them without leaving the step. **Start with the riskiest file** (S), at the
right, opens the file with the first likely bug; once you have viewed a file, it continues where you left off. A pull request Claude read
before it wrote walkthroughs shows where to look and what changed by chapter instead, and ↵ starts with the riskiest
file.

A note at the top says when something needs you to know it. While Claude is still reading, or if its read failed, you get
the files biggest first instead of the walkthrough, and **Read again** (R) has Claude try once more. After a new push,
the note says who pushed and which steps to look at again, because their lines changed, and **Show only what's new** (N) opens just those changes.
Once you have viewed every file, your comments stand before the steps to read through. Nothing is posted before you finish the review.

When Claude split the pull request into chapters, the file tree on Files lists them in the order to read them, and the
one you're in stands at the top of the rail on the right: what it does, what to check and how long it takes.
**Read this chapter** there shows only its files, and **All files** brings the others back. ⇧C goes to the open chapter
in the tree, and ]] and [[ open the next and previous one.

Claude reads a big pull request one chapter at a time. You can start before it is done: *reading* and *in line* on a
chapter say that Claude's comments on it are still to come. When there is something Claude couldn't read, a line under the chapter
says so, such as *Claude couldn't read these 10 files* or *Claude read 1 file only in part*, so you know where to look
closer yourself. Hover over it to see which files. When a whole chapter is missing, the rail says why, and **Read again** (R) there has Claude read just
what it missed.

For the whole picture, press *Claude read 37 of 48 files* at the bottom of Files. It opens which chapters Claude couldn't read
and why, which files it saw only in part, and how many it read whole or only the changes of. While Claude is still
reading, it shows how far it is with each chapter.

On Files, Vim's motions move through the diffs: ]c and [c go to the next or previous change, ]t and [t to a thread, ]s
and [s to one of Claude's suggestions, and ]f and [f to a file. gg and G go to the top and bottom of the file you are
in. The cursor goes along to the line, which lights up for a moment. zc folds the change you are in to its header (zo opens it again). The status bar says where you landed, such
as *change 3 of 9*. At the last one they stop, unless **Wrap at the ends** is on in Settings › Vim.

## Read and comment

![The Files tab: the file tree down the left, its first chapter open on its folder and file, two suggested comments on lines the diff doesn't show as dashed drafts with Add to my review, Edit and Discard, then the first two files' diffs, the second with a teammate's thread under a line marked with a purple dot, and the context rail on the right with Claude's read of the first file and Ask Claude](images/pr-review.png#gh-dark-mode-only)
![The Files tab: the file tree down the left, its first chapter open on its folder and file, two suggested comments on lines the diff doesn't show as dashed drafts with Add to my review, Edit and Discard, then the first two files' diffs, the second with a teammate's thread under a line marked with a purple dot, and the context rail on the right with Claude's read of the first file and Ask Claude](images/pr-review-latte.png#gh-light-mode-only)

1. Pick a file in the tree on the left to go to it. Claude's chapters come first, in the order to read them: click one to
   open it and see its files in their folders. The file you're reading is marked in the tree, and its chapter opens as you
   get to it. A chapter's ring is ticked once you've viewed all its files; press it
   to mark them all viewed, and again to take that back. A folder has such a ring at its end when you point at it. A
   Spark marks a file Claude suggests a comment on. A number after a speech bubble counts your drafts and the open
   threads on the file. Press the ring before a file to mark it viewed; it turns into an orange dot when the file changes
   after that. A folded folder or chapter shows the Spark and the count of what is in it. Under the list, **Hide viewed**
   leaves only what is left to view, and **Fold all** and **Unfold all** fold or open every folder.
   After a click in the tree, ↑ and ↓ move in it without moving the diffs, → and ← open and fold, ↵ goes to the file and
   V marks the file, folder or chapter you are on. To browse the files as in a file explorer instead, press **Folders** over the list:
   every file by folder, with the diffs in the same order. MoonVane remembers which one you use.
   Press / to filter the tree: type a part of a file's name, the first letters of its words or a part of its folder. ↵ goes
   to the first match, ↓ into the tree, and Esc clears the box. ⌘B hides the tree, so the diffs take the whole width, and shows it again.
2. The rail on the right starts with the chapter you're in and what to check in it (tick each item as you go; the ticks
   stay, even after a restart). Then it follows the file you're reading: why Claude put it where it is, which files in the pull request
   use each name it adds, and its threads. *No test* beside a name means that no added line in a test uses it. Click a file
   to go to its first use, or the name to see every line that uses it. Click a thread to go to it. ⌘\\ hides the rail and shows it again.
   The strip at the diffs' right edge is the whole file: its changes, threads, suggestions and your drafts, with a band
   over the lines you see. Hover a mark for its name, press the strip to go there, or drag to scroll.
3. Read each file and press V, or tick **Viewed** in its header, to mark it viewed. The marks
   are still there after a restart, and a file that changed since counts as not viewed. The header stays at the top of the
   diffs while you read the file; press its name to go back to the file's top. Under it, a line names the class and
   method you are in; press one to go to where it starts. Long lines wrap at the pane's edge; W in a file, or its
   **Wrap**, unwraps it. ⌘P
   [goes to a file, a symbol or a line](find-anything.md#go-to-a-file-symbol-or-line-of-a-pull-request). Generated
   files, such as migrations and lock files, wait folded in the **Generated** row at the end of the list, start
   folded in the diffs, and leave the viewed count
   ([decision 0037](../decisions/0037-generated-files.md)).
4. To see what a call does without leaving the review, rest the pointer on its name: a peek shows the code around its
   definition, with the file and line and whether the pull request adds it. From the keyboard, press g then d on a line;
   press them again for the next name on it. If several declarations fit, pick one from the list. Press ↵ to go
   to the definition; a file outside the pull request opens in the peek, with a cursor to move, select and copy with. Press
   ⇧↵ to list where the pull request uses the name, and pick a line to go there. Esc closes the peek.
   MoonVane searches its own copy of the pull request's code, which it fetches for Claude's first read, by name, so a
   peek can miss a definition or list one from an unrelated class.
5. Claude's suggested comments show under their lines, folded to one line each, and a dot in the gutter marks the
   line. Press N to open the next one (the last one folds), or click one to open it. Then press A to add it to your
   review, E to edit it first, or X to discard it. Suggestions on lines the diff doesn't show wait above the files.
6. To write your own comment, press **+** beside a line, or its number. For a word or any other part of the code, select
   it and press **Comment** (C): the comment is on just that, here and in Azure DevOps. For several lines, drag down
   their numbers, or select them with ⇧ and the arrows from the cursor and press ↵; the range stays on
   one side, old lines or new. The comment looks as it will be read, and you give it lists, bold words or a link [as in
   an item's text](see-your-work-in-azure-devops.md#edit-a-work-item). To suggest the code itself, press **Suggestion** (⌘G) on new lines and edit the lines
   it puts in the box; the change shows as a small diff, and posts as Azure DevOps' own suggestion, which the author
   applies with **Apply changes** and commits. Teammates' threads show under their lines too, with their suggested
   changes drawn the same way. One that the author has applied says **applied** and shows its lines plain.
   To change a draft of yours, press **Edit** on it, then ⌘↵ to save it.
7. Press ⌘L to ask Claude about the pull request. The conversation stands beside the diffs, or in a sheet under them
   while the rail is hidden, and is still there when you come back to the review. To ask about some lines,
   select them and press ⌘L: a box opens under the last one. Its answer can
   become your comment on those lines with **Turn into comment** (C); **Ask more** (⌘L) goes on, and Esc closes the box.
   Press ⌘L on the same lines to see it again. Click a `file:line` in an answer to go to that line. A comment Claude suggests shows as a draft at its line, with the
   same keys as in step 5. Where **Settings › Accounts** has Claude read no code, there is no one to ask, so ⌘L does
   nothing.

The header shows how far through you are: how many files you have viewed and, when Claude split the pull request into
chapters, about how many minutes are left in the chapters you haven't finished.

To read one change at a time instead, see [Read one change at a time](#read-one-change-at-a-time).

A teammate's review is a session of its own: it has a row in the sidebar with the files you have viewed and your drafts,
you can place it beside another session ([Work in workspaces](work-in-workspaces.md)), and it is there again after a
restart. Start review on the same pull request shows the same session. Claude knows its first read from the start and can
only read in it, so its menu has no Hand off, Run as phases or Back to CLI. Archive it (⌘⌫) when you are done; History
lists it by its pull request, and **Reopen** there brings it back while the pull request is open. If Settings › Accounts has Claude read no code
in the repository, the review opens in Pull requests instead and has no row.

When a push comes while the review is open, Claude reads it, and the session's row says **Needs you** with how many of
the open threads the push answers. Open the session: Ask Claude shows what changed, and what it says of each thread.

A draft stays with its line when a push moves it, and says where it was, such as *was line 10*. If the push changed the
line, the draft waits above the files with the code you wrote it on. **Show the line now** goes to what stands there. It
waits there too when MoonVane can't tell where its line is, and says why.

Your drafts stay in MoonVane until you post them, even after a restart. Nobody else sees them. If MoonVane closes while
it posts them, the ones that went out are gone from your drafts when you open it again, and **Finish review** says which
one may have gone out too.

The foot of the review lists the keys for what has the focus, at most six: a suggestion's A, E, X and N, a line's
↵ to comment, the tree's ↑ ↓, ↵ and V. Press `?` for every key the review answers to.

Drag the edge of the file tree or the context rail to give it more or less room, or focus the edge with Tab and use the
arrow keys. A double-click puts it back. The lists on Threads and Iterations and the rail on Overview work the same.

## Read one change at a time

Press ⇧Z (or Space then Z) for zen mode. It takes you through the pull request one change at a time, in the order of the
file list, with everything else hidden. From Overview it starts the read.

![Zen mode on one change: a bar for each change over it, grouped by chapter, the chapter's story, the file and why it matters, the code in a column in the middle, a teammate's thread and Claude's suggestion under it with their lines, and Next change](images/pr-zen.png#gh-dark-mode-only)
![Zen mode on one change: a bar for each change over it, grouped by chapter, the chapter's story, the file and why it matters, the code in a column in the middle, a teammate's thread and Claude's suggestion under it with their lines, and Next change](images/pr-zen-latte.png#gh-light-mode-only)

- J goes to the next change and K back. Where a chapter starts, you read its story first.
- Threads, Claude's suggestions and your drafts stand under the change, each with its line. R replies to a thread, and
  the keys for comments and suggestions work as they do in Files.
- ⌘L asks Claude about the change, in a box under it. Select some lines first to ask about only those.
- A file counts as viewed when you go on from its last change, once you have seen all of them.
- From **Threads**, ⇧Z goes through only the changes with open threads. From **Iterations**, it goes through only what
  was pushed since you looked.

After the last change you get a list of them all, with what you did in each and what still waits. Click one to go back
to it, or finish your review from there.

![The end of zen mode: You have read all 6 changes, each change with what you did there, one with a suggestion that waits, and Finish review and Go to the next suggestion below them](images/pr-zen-end.png#gh-dark-mode-only)
![The end of zen mode: You have read all 6 changes, each change with what you did there, one with a suggestion that waits, and Finish review and Go to the next suggestion below them](images/pr-zen-end-latte.png#gh-light-mode-only)

Press ⇧Z or Esc to go back to all the files, at the line you were on. The review's Files stay in zen mode while MoonVane
runs, until you leave it, and start without it after a restart. In a window narrower than 960px the review is one column
already, so ⇧Z does nothing.

## Have your team's review skill review it

If your team has a skill for code review, start it from the review, and what it finds shows there:

1. Open the review of the pull request, and press ⇧R or **Reviews** in the header.
2. Press **Start** beside the skill. The one you used last in the repository stands first, and ↵ starts it. It runs as a
   session of its own in your folder of the repository, and its chat shows in the panel. Write in the box to say more, or press **Stop**.
3. When Claude is done, it hands what it found to MoonVane, which posts none of it. Only you see it. Each finding stands under its line, folded: **Blocking**, **Should fix** or
   **Minor**, what is wrong, and whether the review verified it. Press N for the next one.
4. Read what happens, the proof and the fix. Then press A to add the comment to your review, E to read and change it
   first, or X to discard the finding. If you discard a comment you added, its finding waits for you again.

![The Reviews panel beside the code: the command /team-review 1482, what Claude wrote and which files it read, what it does now, and a box to write to it](images/pr-reviews.png#gh-dark-mode-only)
![The Reviews panel beside the code: the command /team-review 1482, what Claude wrote and which files it read, what it does now, and a box to write to it](images/pr-reviews-latte.png#gh-light-mode-only)

You can go on reading while it works: the button in the header shows for how long. When the skill asks you something, such
as whether it may run a command, the button says **Review waits**. Press it or ⇧R to go to the question in the panel, and
answer it there with **Allow**, **Always** or **Deny**, or write what you want instead. ⌘↵ allows it
while you are in the panel. The panel's list has what there is to do next: **Answer**, **See them**, or **Review again** after a newer push.
Right-click a skill for the rest, such as its session. To give a skill flags, write them in the box at the foot of the
list, such as `/team-review --strict`. That box is there once you have pressed **Start review**.

The list has the skills in `.claude/skills` in your folder, and yours in `~/.claude/skills`, whose name says that they
review, or whose description starts with it. A skill that the pull request itself adds or changes isn't used until you have it in your folder,
and none starts while your folder has that pull request checked out: switch it to another branch first.

A review can take many turns, and Claude asks before each command that it isn't allowed. To be asked less, say in the
skill which commands it may run, such as `allowed-tools: Bash(git:*), Bash(npm run check:*)` between the `---` lines of
its `SKILL.md`. That then holds for the whole review. A command that sends something, such as `git push`, asks as before.

When MoonVane knows no folder of the repository, open a session in it once, or pick it in **Settings › Accounts**. You
can also start the skill yourself in a session there: what it finds shows in the review too.

To see them all, press **Findings** over the file list: they take the files' place, the most serious first, with how
many you have handled. **Open the full report** opens the **Findings** tab, which shows one at a time with its lines and
the comment the author would get. There J and K move, ↵ opens the finding in Files, and A, E and X work as above.
Right-click a finding in either list for the same.

![Findings in the file list's place: six findings by how serious they are, each with its file and line, beside the code, where the first one is open under its line with what happens, the proof, the fix, and Add to my review, Edit and Discard](images/pr-findings.png#gh-dark-mode-only)
![Findings in the file list's place: six findings by how serious they are, each with its file and line, beside the code, where the first one is open under its line with what happens, the proof, the fix, and Add to my review, Edit and Discard](images/pr-findings-latte.png#gh-light-mode-only)

When Claude's first read found the same problem, there is one card for it, and its row says **By both**. **Show its words**
on the card opens what the first read wrote. Adding or discarding the finding handles both.

A finding on a line the pull request doesn't change, or from before the latest push, waits above the files. When the same
skill reviews the pull request again, its new report takes the place of the last one, and what you handled stays
handled. A review of your own pull request, from **Start review** on it, shows findings in the same way.

## Settle threads

On the Threads tab, [ and ] step through **Open**, **Resolved** and **All**, and J and K pick a thread. Here R replies and X resolves the thread. **Won't fix** closes it
without a change. These wait as drafts with your comments. **Show in Files** (↵) goes to the thread's file, which opens
even when you have viewed it. When the pull request no longer changes that file, you stay on Threads and it says so.

When the author pushed since your review, Claude reads the push and says, for each open thread, whether it answers
it. **Turn into a reply** makes Claude's reply your draft.

Right-click a thread in the list, or focus it and press ⇧F10, for its menu, titled with the file and line. It offers
**Turn into a reply** (where Claude has a reply), **Resolve** and **Won't fix** (on an open thread you haven't settled),
**Show in Files** and **Reply**, each as its button or key does. A right-click does not pick the thread. One of your
drafts, in the list or under its line in Files, has **Edit** and **Discard**.

Comments read as Azure DevOps shows them: Markdown with its links, tables, quotes and emoji, and a bot's **Details**
folded until you open it. Images in a comment show as their alt text, and other HTML as plain text.

A link to a work item in Azure DevOps, or to another pull request in your list, there or on GitHub, opens in MoonVane,
from a comment and from the description, and **Esc** brings you back to the link, with the reply you were writing. Hold ⌘ as you click to open it in the browser.
A number such as `#123`, or `!123` for a pull request in Azure DevOps, is a link in the same way.
A link to one comment of a pull request, or to one file of one in Azure DevOps, shows the pull request in your list, and
says there what the link is to. Press ↵, or **Go on to the comment** or **Go on to the file**, to open the review at it. If the comment or the file
isn't there any more, the review says so.
Finish or cancel a comment, a question on a line or a suggestion you are editing first: until then, a link takes you back
to it.

![The Threads tab: open and resolved threads on the left, the picked thread on the right with its code as it is now, the comments, Claude's verdict that the latest push hasn't answered it with Turn into a reply, and Resolve and Won't fix](images/pr-threads.png#gh-dark-mode-only)
![The Threads tab: open and resolved threads on the left, the picked thread on the right with its code as it is now, the comments, Claude's verdict that the latest push hasn't answered it with Turn into a reply, and Resolve and Won't fix](images/pr-threads-latte.png#gh-light-mode-only)

## Compare pushes

On the Iterations tab, the push you reviewed and the latest are compared by default. Press F and T to pick the two
pushes to compare, then ↵ to read only those changes in Files. On this tab, A shows every change again.
Right-click a push for **Compare from here** and **Compare to here**.

![The Iterations tab: the pushes newest first, iteration 2 marked To and new since your review, iteration 1 marked From, Open in Files and All changes below them; on the right, what Claude says the push changed, its commits and the files changed since iteration 1](images/pr-iterations.png#gh-dark-mode-only)
![The Iterations tab: the pushes newest first, iteration 2 marked To and new since your review, iteration 1 marked From, Open in Files and All changes below them; on the right, what Claude says the push changed, its commits and the files changed since iteration 1](images/pr-iterations-latte.png#gh-light-mode-only)

## Finish your review

1. Press **Finish review** in the header (⇧⌘↵, or ⌘↵). Its count says how many drafts it sends. Its ▾ opens it
   with a vote already picked.
2. Check your drafts at the top: each comment, reply and resolved thread, with its file and line. **Jump** closes the
   sheet and shows the draft in Files; **Remove** drops it from your review.
3. Pick a vote: **Approve**, **Approve with suggestions**, **Wait for author** or **Reject**. None is picked for you.
4. Press **Post** (⌘↵). It says what it sends, such as **Post 2 comments and vote**.

MoonVane posts your comments, then the threads you settled, then your vote. If something fails, it stops there and
keeps what didn't go out as drafts, so you can post again. **Open in Azure DevOps** opens the pull request in your
browser.

If someone pushed while you were reviewing, the first **Post** sends nothing. It says who pushed and which commits, and
where each comment goes now, such as `src/pay.ts:10 → 14`, or that its line changed. **See what changed** (S) shows the
push in Files and keeps your comments. **Post** again sends them: each follows its line, and one whose line changed goes
on the version you read. If there is yet another push by then, you are told of that one too.

Once your vote is out, the review's session is marked done, until the next push or **Mark not done** (⌘D). Its row says
how many drafts it still holds.

When the pull request is completed or abandoned, or no longer asks you for a review, the session is archived by itself;
History keeps its conversation. If you still have drafts that never went out, the session stays and lists them:
**Discard 2 drafts and archive** drops them.

When the pull request is still open and only stopped asking you, you can also send them: **Post 2 comments** (⌘↵) posts
them as comments, without a vote or a verdict, and then archives the session. Threads you settled go too. The button counts only what
will be sent. A reply whose thread is gone stays, and so does a comment that doesn't say which push it was written on,
or a draft you wrote signed in as someone else than when you began the review; a line says so. If someone pushed since you wrote them, the first press posts nothing and shows where each comment goes
now, as in Finish review. It does so too when GitHub takes some of them on no line, and says that they go in the review's
own text. MoonVane asks Azure DevOps or GitHub first whether the pull request is still open and whether you are
signed in as who began the review; if not, nothing is sent, and it says why. A review or a draft from before
MoonVane kept who wrote it can't be posted this way.
