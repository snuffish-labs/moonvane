# Start a session

A session is Claude Code working in one folder. Every way to start one opens the same screen, and the session gets its
row under `WORKSPACES` in the sidebar once you send the first message.

## From home

Press ⌘N, or **New session** in the sidebar. Home also shows when no session is open.

![Home: "What's next in shop-web?" on a night sky, a message box with the folder, mode, model, where it runs and Send, three starters, and rows to continue the last session or review files not committed](images/home.png#gh-dark-mode-only)
![Home: "What's next in shop-web?" on a night sky, a message box with the folder, mode, model, where it runs and Send, three starters, and rows to continue the last session or review files not committed](images/home-latte.png#gh-light-mode-only)

1. Check the folder in the message box. It is the one of the session you looked at last. To change it, press it (⌘O)
   and pick one from your Claude Code history (1–4 pick the first four), or press **Choose another folder…** (⌘O
   again). A long name or path is cut short; hover the row for the full path.
2. Type the task, or press one of the three starters to fill the box.
3. Pick a mode and a model, or leave them on your Claude Code settings.
4. Press **Send** (↵). It stays off until there is a folder and a message.

What you write stays there while you look at another session, until you send it.

Below the starters, **Continue** goes on with the folder's last session, and **Review** opens the files you haven't
committed in a new session. Each shows only when there is something to go on with.

**Resume a CLI session…** (⇧⌘O) in the folder menu opens History, where you can reopen one you ran in a terminal.

## Work beside another session

Sessions in one folder share its files and its branch. To keep two apart, press ⌘T on home before you send: the session
gets a folder and a branch of its own. [Work in a new worktree](work-in-a-new-worktree.md) says what comes along and how to
get the work back.

## Hand the work to a coordinator

For work that splits into several sessions, press **This folder** in the message box and choose **Coordinate** (2) before
you press **Send**. Your message then goes to the repository's coordinator, a Claude that proposes the sessions, starts
them once you say so, and watches them. [Work with a coordinator](work-with-a-coordinator.md) says how.

## Run it in the cloud

A cloud session is one that claude.ai runs on a clone of the repository from GitHub, so it goes on with this computer
closed. MoonVane fills in the task and the repository, and you send it on claude.ai.

1. On home, pick a folder whose `origin` is on GitHub and type the task.
2. Press **This folder** in the message box and choose **Run in cloud** (4). The button now says **Run in cloud**, the
   line under the question says the repository and the branch the session starts from, and the mode and model are
   gone: claude.ai has its own.
3. Read the lines under the buttons. A cloud session starts from the repository's default branch on GitHub, so
   commits and files that aren't there yet are counted in a second line. Push them first if the task needs them.
4. Press **Open on claude.ai** (↵). Your browser opens claude.ai with the task and the repository filled in. After
   your words, the task asks Claude to work on a branch MoonVane named, to open a draft pull request with its first
   push, and to comment there when it waits for you or is done.
5. Press send there. The session runs on your claude.ai plan.

MoonVane keeps a row for the session at the top of `WORKSPACES`, named after the task's first line. It says **Opened on
claude.ai** and how long ago, and under it the repository and the branch Claude is asked to push to. Press the row to
see where it runs and the task you gave it. **Open on claude.ai** there opens the task again, in case you never sent
it. **Remove the row**, also in the row's right-click menu, takes the row away and leaves the session and its branch
alone.

Once Claude has pushed, the row says **Pushed**, how many commits and how long ago, and its view names the newest
commit, lists the files and commits on the branch, and has **Review** (⇧⌘R) to
[read what changed](review-changes.md#review-a-cloud-session). MoonVane reads this from GitHub every minute, with git in the folder you started from, so it can't see whether
the session is working now. After an hour without a push the row says when the last one was. A row that says **Can't
read GitHub** has git's reason in its view, with **Check again**.

The task asked Claude to comment on its pull request before it waits for you and when it is done. MoonVane reads those
comments with GitHub's CLI, `gh`, and your sign-in there. The row then says **Asks you**, with the waiting ring, or
**Done** with the pull request's number and what was pushed. One that asks you is also
[a card in Needs you](answer-from-needs-you.md#questions-from-cloud-sessions). From then on **Open on claude.ai** opens
claude.ai's list of sessions, not the task again. It goes back to **Pushed** when a push comes after the
comment. Only comments by whoever opened the pull request count. Without `gh` the row stops at Pushed:
[a cloud session's row says gh is missing](when-something-goes-wrong.md#a-cloud-sessions-row-says-gh-is-missing).

In a folder that isn't a git repository, or whose `origin` isn't on GitHub, **Run in cloud** can't be picked, and its
row in the menu says why.
A `!` command and pasted images don't go to a cloud session; MoonVane says so and keeps what you wrote.

### Bring it home

A cloud session that is **Done** has **Bring home** beside Review. It takes the work to this computer, to go on with it
in a session here:

1. Press **Bring home**. MoonVane makes a [worktree](work-in-a-new-worktree.md) on the session's branch, as GitHub has
   it, and starts a session in it with the cloud session's name.
2. Read what the session answers. Its first message tells it the task, the commits, the pull request and what Claude
   last said, and asks where the work stands. It changes nothing until you ask.

The cloud session's row stays, and says **Brought home** and when. Its view has **Show the local session** in place of
Bring home while that session is open. Once you archive that session, **Bring home** starts another in the same
worktree, with what GitHub has since and with what you did there. The branch in the worktree follows GitHub's, so `git pull` there gets what the
cloud session pushes later, and a push from here goes to the same pull request.

If you already have a branch of that name, MoonVane moves it forward to GitHub's. When yours has commits GitHub lacks
and GitHub's has commits yours lacks, Bring home says so and makes nothing: merge or rename yours first.

## With the folder already picked

- Right-click a session's row and press **New session in this folder** (⌥⌘N for the session shown).
- Drop a folder anywhere on the window.

## Write to the session

Type in the message box under the chat (⌘L puts you in it) and press **Send** (↵). ⇧↵ adds a line.

- Start with `/` for a command or skill, or with `!` to run a shell command in the session's folder. The box then says
  so, and its button is **Run**. With an image attached, a `!` line goes to Claude as a message instead.
  While Claude works a command can't run: MoonVane says so and keeps it in the box.
- Press ↑ in an empty box to bring back what you sent before.
- What you send while Claude works waits over the box and goes in when Claude finishes. **Send now** puts it in the
  running turn instead, and **Delete** drops it.

## Quote part of the conversation

1. Select the text in the chat, Claude's or your own, and press **Note** (Q) under it.
2. Write what you want to say about it and press **Add** (↵). ⇧↵ adds a line, and you can leave it empty to only quote.
   The note goes to the message box as an attachment, and the text keeps a mark with the note's number.
3. Add more notes if you like, write your message, and press **Send**. Claude gets your words, then each quote with what
   you wrote about it.

**Send now** (⌘↵) sends the note by itself instead, and leaves what is in the message box. To change a note before you
send it, point at its mark and press **Edit** or **Remove**. Rewinding to a message puts its notes back in the box.

Text on a surface isn't quoted this way: use its own **Comment**.

## Modes

The mode decides which tools ask you first. You can change it later from the session menu.

| Mode | What asks first |
| --- | --- |
| Ask first | Every tool that changes something asks with an approval card. |
| Accept edits | File edits run without a card. Other tools still ask. |
| Plan | Claude plans and does not change files. |
| Auto | A classifier approves most tools. Only risky ones still ask. |

`bypassPermissions` is never offered.

## Trusting a folder

The first session in a folder that has its own hooks, MCP servers or project settings shows what trusting it would
load, with each hook's command. Press **Trust and load** (⌘↵) to load them, or **User settings only** to start
without them. Tick **Remember for this folder** to skip the card next time; it asks again once the folder's
settings change ([decision 0011](../decisions/0011-remembered-trust.md)). Settings › Permissions lists the folders
you trust, with Forget. Reopening or continuing a session from History asks the same way.

The card also lists what Claude Code loads from the folders above, such as `../../CLAUDE.md` when you start in a
subfolder of a repository. If one of them has an `.mcp.json`, its servers are listed with their
commands, and so are the hooks in the repository's own `.claude/settings.local.json`.
