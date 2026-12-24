# Start a session

A session is Claude Code working in one folder. Every way to start one opens the same screen, and the session gets its
row under `WORKSPACES` in the sidebar once you send the first message.

## From home

Press ⌘N, or **New session** in the sidebar. Home also shows when no session is open.

![Home: "What's next in shop-web?" on a night sky, a message box with the folder, mode, model, Run as phases, Coordinate, Run in cloud and Send, three starters, and rows to continue the last session or review files not committed](images/home.png#gh-dark-mode-only)
![Home: "What's next in shop-web?" on a night sky, a message box with the folder, mode, model, Run as phases, Coordinate, Run in cloud and Send, three starters, and rows to continue the last session or review files not committed](images/home-latte.png#gh-light-mode-only)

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

## Hand the work to a coordinator

A coordinator is a Claude that watches the sessions of one repository and can't change a file itself. Ask it to split up a
piece of work, or how the sessions are doing.

1. On home, pick a folder of the repository and type what you want.
2. Press **Coordinate** in the message box. It stays marked while it is on.
3. Press **Send** (↵). The repository's coordinator opens with your message. If there is none yet, MoonVane starts one.

It runs on Sonnet at low effort, which you can change from the session menu.

When the work splits up, it proposes sessions, each with a brief, a branch and the paths it may change.
Nothing has started yet:

1. Read the briefs above the card. Press **Edit a brief** (E) to change them, and Esc when you are done.
2. Press **Start 3 sessions** (⌘↵), in the chat or in Needs you. Each session gets a worktree of its own and starts on its
   brief, in the mode and on the model you picked on home.

Three of its sessions run at a time. The others wait in a queue, and MoonVane starts the next one when you mark one done
(⌘D) or archive it. Click a queued session to read its brief. Change the number in Settings › Sessions, under Coordinator.

Once your plan's 5-hour window is 80% used, new sessions wait until it resets, and the running ones go on. To let them
start before that, press **Raise for today** (⇧L) under the coordinator's turn. They then start until the window is at
90%, for the rest of the day.

A coordinator and its sessions may cost $30 a day, at API prices. After that no new session starts and MoonVane doesn't
wake the coordinator until midnight. The running ones go on, and the coordinator still answers what you write. It also
can't write to a session that ran 40 turns, but you can. To go on at once, raise either number in Settings › Sessions.

Beside the conversation, the **Overview** lists its sessions by what they need, with a line on each. Click one to open it.
MoonVane builds the overview itself, so it costs no tokens.

You can leave it alone from here. When something happens in its sessions, MoonVane wakes it a minute later, and it says how
they all stand. Press what woke it, at the left, to read all it was told, and a session's name in its answer to open that
session. When one of them has a card for you, press **Answer in Needs you** (⌘0) under its answer.

When something you typed to it covers what a session needs, it writes to that session without asking you. For cases you want
settled for good, press **Rules** at the top right, then **Add a rule** (A), type one line such as "Go on after a restart" and
press **Save rule** (↵). It holds for all its work in the repository until you press **Remove**. The same page shows the
words of yours it may act under now, and what is always yours to decide.

No word and no rule lets its sessions push, merge, or send anything to GitHub or Azure DevOps. A session it started shows you a card
with the command first, in every mode, also when you asked for it in that session. MoonVane can't see inside a script, so one
that pushes runs as the session's mode says.

**Notes**, beside it, has what its sessions learned about the repository, such as how long the tests take. The sessions it
starts later can read them. Press **New note** (N) to write one yourself, or a note's words to change it.

When you archive one of its sessions (⌘⌫), MoonVane removes its worktree and keeps the branch. The worktree stays when
something in it isn't committed or pushed, or would be lost, and the status bar says what. Reopen in History brings a removed one back.

Its sessions commit their work and don't push it. Once all are done, press **Open Landing** (⌘↵) under its answer, or
**Landing** at the top right at any time. It lists them in the order to push them in, with why each stands there and what
would conflict. To change the order, move to a session with Tab and press **Move down** (J) or **Move up** (K).

**Push in this order** (⌘↵) then pushes each branch to `origin`. When that is in Azure DevOps and you are signed in, it also opens
a draft pull request from each, with the session's name and what the coordinator told it to do. Nothing else in MoonVane does
either, and the coordinator can't. The line above it says what it will send. When one fails, its row says why, and the next
press goes on from there.

To turn a proposal down, press **Esc** to stop the coordinator, or write what you want instead, which stops it too. When something is in the
way, such as a branch that already exists, nothing starts and the card says why.

## Run it in the cloud

A cloud session is one that claude.ai runs on a clone of the repository from GitHub, so it goes on with this computer
closed. MoonVane fills in the task and the repository, and you send it on claude.ai.

1. On home, pick a folder whose `origin` is on GitHub and type the task.
2. Press **Run in cloud** in the message box. It stays marked while it is on. The line under the question now says the
   repository and the branch the session starts from, and the mode and model are gone: claude.ai has its own.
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

In a folder that isn't a git repository, or whose `origin` isn't on GitHub, **Run in cloud** is off and a line says why.
A `!` command and pasted images don't go to a cloud session; MoonVane says so and keeps what you wrote.

## With the folder already picked

- Right-click a session's row and press **New session in this folder** (⌥⌘N for the session shown).
- Drop a folder anywhere on the window.

## Write to the session

Type in the message box under the chat (⌘L puts you in it) and press **Send** (↵). ⇧↵ adds a line.

- Start with `/` for a command or skill, or with `!` to run a shell command in the session's folder. The box then says
  so, and its button is **Run**. With an image attached, a `!` line goes to Claude as a message instead.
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
