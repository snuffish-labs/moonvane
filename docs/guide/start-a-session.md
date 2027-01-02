# Start a session

A session is Claude Code working in a folder, or in [several](#work-in-more-folders). Every way to start one opens the
same screen, and the session gets its row under `WORKSPACES` in the sidebar once you send the first message.

## From home

Press ⌘N, or the **+** beside `WORKSPACES` in the sidebar. Home also shows when no session is open.

![Home: "What's next in shop-web?" on a night sky, a message box with the folder, mode, model, where it runs and Open, three starters, and rows to continue the last session or review files not committed](images/home.png#gh-dark-mode-only)
![Home: "What's next in shop-web?" on a night sky, a message box with the folder, mode, model, where it runs and Open, three starters, and rows to continue the last session or review files not committed](images/home-latte.png#gh-light-mode-only)

1. Check the folder in the message box. It is the one of the session you looked at last. To change it, press it (⌘O)
   and pick one from your Claude Code history (1–4 pick the first four), or press **Choose another folder…** (⌘O
   again). A long name or path is cut short; hover the row for the full path.
2. Type the task, or press one of the three starters to fill the box.
3. Pick a mode and a model, or leave them on your Claude Code settings.
4. Press **Send** (↵) to start with your message, or press **Open** (↵) with nothing typed to enter the session first
   and write your prompt there. The button turns from quiet **Open** to primary **Send** once you type or attach
   something, and stays off until there is a folder (or a message for a schedule, cloud session or server session). The
   session then shows, and you can write on in its message box at once.

Claude Code starts at your first key, so it is ready, or nearly, when you send. The line under the buttons says how far it is.
It runs the folder's start hooks and MCP servers then, and uses no tokens. Go to another view and it ends. Empty the box and it stays for a minute, for what you write instead.
It waits for Send in a folder whose settings you haven't trusted yet, and when the session goes to a new worktree, a
coordinator, the cloud or a set time.

Type `/` to list Claude Code's commands and your skills. The list comes once Claude Code has started, so the first time in a
folder it can take a few seconds. A `/` starts Claude Code for a new worktree or a set time too, only to list them. For a
coordinator, the cloud and a folder you haven't trusted, there is no list.

To give Claude files on your computer before the session starts, press the paperclip icon (**Attach files**) at the left
of the message box, drop files onto the box, or paste them. Dropping a folder onto the box still opens that folder.

What you write stays there while you look at another session, until you send it.

Below the starters, **Continue** goes on with the folder's last session, and **Review** opens the files you haven't
committed in a new session. Each shows only when there is something to go on with.

**Resume a CLI session…** (⇧⌘O) in the folder menu opens History, where you can reopen one you ran in a terminal.

## Work in more folders

When the work reaches into another project, such as the API that a web app calls, let the session work there too:

![New session with the folder's menu open: shop-web, where the session starts, and under Also works in checkout-api with a tick, dotfiles and docs-site; the button says shop-web + 1](images/more-folders.png#gh-dark-mode-only)
![New session with the folder's menu open: shop-web, where the session starts, and under Also works in checkout-api with a tick, dotfiles and docs-site; the button says shop-web + 1](images/more-folders-latte.png#gh-light-mode-only)

- **On New session,** press the folder (⌘O) and tick the others: click the box at a row's left, or press Space on it. A
  click on the row itself starts the session there instead.
- **In a running session,** open the session menu and press **Works in**. A tick counts at once, and stays when the
  session starts again.

Claude reads and changes files in every ticked folder, under the session's mode, and `@` finds their files. It takes only
their files: their settings, hooks, servers, skills and `CLAUDE.md` aren't loaded. Review and Rewind cover the folder the
session started in alone.

## Work beside another session

Sessions in one folder share its files and its branch. To keep two apart, press ⌘T on home before you send: the session
gets a folder and a branch of its own. [Work in a new worktree](work-in-a-new-worktree.md) says what comes along and how to
get the work back.

## Hand the work to a coordinator

For work that splits into several sessions, press **This folder** in the message box and choose **Coordinate** (2) before
you press **Send**. Your message then goes to the repository's coordinator, a Claude that proposes the sessions, starts
them once you say so, and watches them. [Work with a coordinator](work-with-a-coordinator.md) says how.

## Run it in the cloud

To have the work go on with this computer closed, press **This folder** in the message box and choose **Run in cloud** (4,
or 5 once you have a server of your own) before you send. claude.ai then runs the session on a clone of the repository from GitHub or Azure DevOps, and
MoonVane keeps a row for it. [Run work in the cloud](run-work-in-the-cloud.md) says how to send it, read its row and bring the work home.

## Run it on your own server

If you have [a server of your own](run-sessions-on-your-own-server.md), such as one named north, the same menu has **Run on
north** (4). The session then works in the server's clone of the repository, and goes on with this computer closed.

## With the folder already picked

- Right-click a session's row and press **New session in this folder** (⌥⌘N for the session shown).
- Drop a folder anywhere on the window.

## Write to the session

Type in the message box under the chat (⌘L puts you in it) and press **Send** (↵). ⇧↵ adds a line.

- Type `/` for a command or skill, at the start or in the middle of your message, and pick it with ⇥ or ↵. Claude Code's
  own commands, such as `/compact`, run only at the start.
- Start with `!` to run a shell command in the session's folder. The box then says so, and its button is **Run**. With
  an image attached, a `!` line goes to Claude as a message instead.
  While Claude works a command can't run: MoonVane says so and keeps it in the box. A command that asks you for
  something needs [a terminal](run-commands-in-a-terminal.md).
- Press ↑ in an empty box to bring back what you sent before.
- You can write while Claude Code still starts. What you send waits over the box and goes in when it is ready. If the start
  fails, MoonVane shows why with **Start again**, and keeps what you wrote.
- What you send while MoonVane asks about the folder's settings waits over the box, and goes in once you answer.
- What you send while Claude works waits over the box and goes in when Claude finishes. **Send now** puts it in the
  running turn instead, and **Delete** drops it. A right-click on it has both.

## Answer what it asks

When Claude asks you something, its card stands over the message box, and Claude waits until you answer. Press one of its
buttons, or ⌘↵ to allow a command, also while you write. [Needs you](answer-from-needs-you.md) has the cards of all
your sessions in one place.

- When Claude asks you a question, you don't have to answer it. Write what you want instead and press **Send instead**:
  that closes the question, with all its parts, and Claude goes by what you wrote. A `/` command leaves the question
  open and goes in when Claude finishes.
- The same goes for an approval and for a surface that waits for you. **Send instead** denies the command or closes the
  surface without an answer, whatever you write: to let a command run, press **Allow** (⌘↵, also while you write).

## Read what a turn did

What is yours stands at the left: your message, and under it whether Claude is working, waits for you or is done. What
Claude did stands at the right: the result, the files it changed and the commands it ran, then its answer. When you send
the next message, the turn before it folds to one row; click the row to open it again.

- Press a file or a command to see what changed in it or what it printed, in a small popup at its row. The file's name in
  the popup opens it in Antigravity. A right-click on the row has the same, and **Open file**.
- To see all that a turn did, press **All steps, in order** under it. Every step stands at the left, under what Claude
  wrote on the way, and the picked one at the right with all of it: an edit's lines, what a command printed, what a subagent
  came back with. J and K go to the next and the previous step and N to the next one that failed. The tabs on top show only
  what the turn changed, ran, asked or read, and Esc closes it.
- When Claude's answer names a screenshot or another image on your computer, the image shows in the answer. Click it to see it at
  full size. A right-click has **Open**, **Copy image** and **Copy path**. MoonVane keeps no copy, so an image that Claude saved
  in a temporary folder is gone from the chat once your computer cleans that folder.
- Right-click the reply for **Copy**, and **Preview** on the last one. Right-click a code block in it for **Copy**, **Wrap**
  and **Open**, the same as the buttons on its header.

The status bar at the bottom says what the session is doing. Click it, or press Space then E, to see what it said before.

## Follow its checklist

When the work takes several steps, Claude keeps a **Checklist** on top of the turn: what is done, what it is doing now and
what is left. You don't have to ask for it. Beside it, **Choices Claude made** says what Claude settled for you and what
it chose that over; write to it if you want the other. Both are still there when you resume the session. While Claude
works, the session's row in the sidebar says how far the list is, such as "4 of 8".

![A session where Claude works: the checklist on top of the turn with four of eight items done and one under way, the choices Claude made beside it, and the same count on the session's row in the sidebar](images/checklist.png#gh-dark-mode-only)
![A session where Claude works: the checklist on top of the turn with four of eight items done and one under way, the choices Claude made beside it, and the same count on the session's row in the sidebar](images/checklist-latte.png#gh-light-mode-only)

## Use what Claude shows

Claude shows what can be shown, such as a list, a comparison or a diagram, as a surface: the stage opens beside the
chat, which keeps the takeaway. **Maximize** (⇧⌘S) gives it the whole session until **Restore** (⇧⌘S) or Esc, and also opens a hidden stage straight into fullscreen. **Hide stage** closes it, and **Show stage** over the chat opens it again. These buttons stay in view while
you scroll the surface.

When a surface lists open questions, press **Answer** on each, write, and press ↵, or press **Do that** where Claude
recommends an answer you agree with. **Send** gives Claude all the answers at once.

When you ask how something works or looks, Claude can also draw it: a picture in the app's own colours, which can move
and have buttons to try. **Pause** stops a moving drawing, and **Play** starts it, also when your system is set to
reduce motion. Ask for a drawing in your own words, such as "draw how binary search finds 37". To have it changed,
press **Comment** and say what.

For something to try by hand, such as a simulation with sliders, turn on
[drawings with code](change-settings.md#let-claude-draw-with-code).

## Go back in the conversation

Point at one of your own messages, or right-click it, for **Rewind to here** and **Copy**; the copy says "Copied"
under the message, or why it failed. A rewind takes that message and all after it out of the chat, and puts its text
back in the message box. The surfaces on the stage go back to how they were before that message, and the whole
conversation stays in History.

When files have changed since that message, MoonVane asks which of them go back too. A file you or a command changed as
well, or another session, has no tick, so your own work stays unless you tick it. Press ↵ to rewind and put the ticked
files back, **E** to rewind only the conversation, or Esc to leave both. A line in the chat then names the files that
went back. Changes in a file that goes back are gone unless you have committed them. MoonVane knows how the files were
only in a folder with git and while the session stays open; otherwise it rewinds without asking, and the files stay as
they are.

To take out one turn and keep those after it, right-click the turn's row, or your message in it, and choose **Remove this
turn**. MoonVane asks first; press ↵ to remove it. Claude then no longer knows what was in the turn, and what the session
runs in the background stops. The files the turn changed stay as they are. **Put back** in the line where the turn was
brings it back, until you send the next message or quit MoonVane. After that the whole conversation is in History. A
turn from before Claude Code compacted the conversation can't be removed, since the summary Claude goes on from has it.

## Quote part of the conversation

1. Select the text in the chat, Claude's or your own, and press **Note** (Q) under it.
2. Write what you want to say about it and press **Add** (↵). ⇧↵ adds a line, and you can leave it empty to only quote.
   The note goes to the message box as an attachment, and the text keeps a mark with the note's number.
3. Add more notes if you like, write your message, and press **Send**. Claude gets your words, then each quote with what
   you wrote about it.

**Send now** (⌘↵) sends the note by itself instead, and leaves what is in the message box. To change a note before you
send it, point at its mark and press **Edit** or **Remove**. Rewinding to a message puts its notes back in the box.

Text on a surface isn't quoted this way: use its own **Comment**.

## Ask something on the side

A question on the side stays out of the conversation. Claude answers it from what the session knows while its work goes
on, and reads neither the question nor the answer later.

![A card over the message box with a question on the side and its answer: Put in the message, Beside the chat and Close at its top, and Ask more about it under it](images/aside.png#gh-dark-mode-only)
![A card over the message box with a question on the side and its answer: Put in the message, Beside the chat and Close at its top, and Ask more about it under it](images/aside-latte.png#gh-light-mode-only)

1. Write the question in the message box and press **Ask on the side** (⌥↵) in place of **Send**. `/btw` with the question
   after it does the same.
2. Read the answer in the card over the box. **Ask more about it** takes what you asked before along.
3. Press **Put in the message** to use the answer in your next message, or **Beside the chat** to keep all you asked in a
   tab there.
4. Press **Close** (Esc). Claude forgets what you asked, and MoonVane keeps none of it.

Images, files and notes stay in the box for your message. A pull request's review, a coordinator and a cloud session
have no questions on the side.

## Go on in a terminal

**Back to CLI** (⇧⌘E) in the session menu copies the command that goes on with the session in a terminal, and archives it
here. While Claude works it asks first: **Stop and copy the command** (↵) ends the turn, **Copy it when its turn ends**
(E) waits for it, and **Stay here** (Esc) changes nothing.

For a command of your own beside the conversation, [open a terminal](run-commands-in-a-terminal.md) in the session.

## Follow its subagents

Claude can hand a part of the work to a subagent, which goes on by itself. Each has a row under **Asked** in the turn
that started it. Press ⇧⌘A to see all of them beside the chat:

![A session with the Subagents pane beside the chat: one subagent waits for you with Review, two work with Stop, three have ended, one of them in red with why it failed](images/subagents.png#gh-dark-mode-only)
![A session with the Subagents pane beside the chat: one subagent waits for you with Review, two work with Stop, three have ended, one of them in red with why it failed](images/subagents-latte.png#gh-light-mode-only)

- Right-click one, there or under **Asked** in the chat, for **Open** and, while it runs, **Stop**.
- One that waits for you comes first. **Review** (↵) goes to its card in the chat.
- **Stop** ends one, and **Stop all** (⌘.) ends every one that runs. Claude goes on.
- A subagent that another one started stands under it.
- The pane takes the stage's place until you close it with Esc. A surface that starts to wait for your answer brings the
  stage back.

Click a row to open that subagent:

![One subagent open in the pane: its time, tools and tokens, its steps with one quoted, and the quote over the note to Claude](images/subagent.png#gh-dark-mode-only)
![One subagent open in the pane: its time, tools and tokens, its steps with one quoted, and the quote over the note to Claude](images/subagent-latte.png#gh-light-mode-only)

1. Read what Claude asked it, its steps, and what it found. ⌫ goes back to all of them.
2. Click a step to quote it, or press its **quote** button. The quote stands over the note, and a second click takes it
   away.
3. Write what Claude should know about this subagent, and press **Send to Claude** (⌘↵). The note goes to Claude, not to
   the subagent. A note you haven't sent stays while the pane is closed.

When a session has no subagents, **Ask Claude to use some** (↵) puts the request in the message box. Finish the sentence
there and send it.

## See its MCP servers

MCP servers give Claude tools, such as a browser or your issue tracker. **MCP** at the status bar says how those of the
session do. When one failed or needs you to sign in, it has a mark and says how many need you. Press ⇧⌘M to see them:

![The menu over the status bar: one MCP server failed, with why and Try again, one needs a sign-in, two work and one is off](images/mcp-servers.png#gh-dark-mode-only)
![The menu over the status bar: one MCP server failed, with why and Try again, one needs a sign-in, two work and one is off](images/mcp-servers-latte.png#gh-light-mode-only)

- **Try again** starts a server that failed once more. Its row says why when it fails again.
- **Sign in** opens the server's own page in your browser. The server starts to work once you have signed in there.
- The switch turns a server off or on. That holds for the folder, also when you use Claude Code in a terminal.

Click a server to see its tools, and which of them only read or can change things. Press / to find one, and ⌫ to go back.

To add a server, press **Add a server** under the list. Paste its address, its command, or the `claude mcp add` line from
its page, pick where it holds and press **Add**. It starts in this session at once, and new sessions have it too. To
remove one, or to add plugins, open **Settings › Servers and plugins**: [add MCP servers and
plugins](add-servers-and-plugins.md).

## Modes

The mode decides which tools ask you first. You can change it later from the session menu, and the session keeps
it after a restart.

Claude Code sometimes runs another mode or model than the one you picked. Haiku in Plan is answered by Sonnet, for example. The
status bar then shows both, such as `Haiku 5.5 → Sonnet 5.6`, and a line over the message box says so until you press **OK**.

| Mode | What asks first |
| --- | --- |
| Ask first | Every tool that changes something asks with an approval card. |
| Accept edits | File edits run without a card. Other tools still ask. |
| Plan | Claude plans and does not change files. |
| Auto | A classifier approves most tools. Only risky ones still ask. |

**Always** on an approval card lets later calls of the same kind go without one, in every session in that repository and
after a restart. The card says what it covers. For a command you can pick how much: only this one, or every command that
starts the same way, such as `gh api graphql *` or `gh api *`.
[Settings › Permissions changes it or takes it back](change-settings.md#change-what-you-always-allow).
In a session that works in a folder of a repository, it counts in that folder only.
On a computer without a keychain it counts until you quit MoonVane, and the card says so.

`bypassPermissions` is never offered.

## When it doesn't start

When Claude Code can't start, its checks stand over the session: the session itself, the folder's settings, and Claude
Code on your subscription. The one that failed has a ✕, and the reason stands below the list. Fix what it names, such as
your sign-in under Settings › Accounts (⌘,), then press **Start again** to start the same session once more.

## Trusting a folder

The first session in a folder that has its own hooks, MCP servers or project settings shows what trusting it would
load, with each hook's command. Press **Trust and load** (⌘↵) to load them, or **User settings only** to start
without them. Tick **Remember for this folder** to skip the card next time; it asks again once the folder's
settings change ([decision 0011](../decisions/0011-remembered-trust.md)). In a worktree MoonVane made, the box says
**Remember for shop-web and its worktrees**: it holds for the repository's own folder and every worktree of it with the
same settings, and a card that is up in one of those closes. Settings › Permissions lists the folders
you trust, with Forget. Reopening or continuing a session from History asks the same way. The first template you save to
a folder you had MoonVane remember doesn't make it ask again; any other change to its settings does
([decision 2933](../decisions/2933-trust-holds-over-the-first-template-moonvane-saves.md)).

A session you trusted a folder in keeps that answer without the box too: when MoonVane or the session restarts, it asks
again only if the folder's settings changed ([decision 2420](../decisions/2420-a-session-keeps-its-trust.md)).

A skill, an agent or a command can have settings of its own at the top of its file: hooks, tools that need no approval, or
an agent's permission mode and MCP servers. The card lists such a file with its hooks and servers, and asks again when those
settings change. New words in a skill don't ask again
([decision 2501](../decisions/2501-trust-covers-what-a-skill-can-run.md)).
In a git repository that goes for skills in subfolders too, such as `packages/web/.claude/skills`, which Claude Code
loads once Claude works there ([decision 2538](../decisions/2538-trust-covers-skills-in-subfolders.md)), and for skills
behind a link to a folder outside the repository
([decision 2747](../decisions/2747-trust-looks-behind-links-out-of-a-repository.md)).
It goes for a folder that isn't in one as well, such as one that holds several repositories. The card says so when it
couldn't look everywhere: in your whole home folder, or below the nearest 10,000 folders, also behind links
([decision 2599](../decisions/2599-trust-looks-through-a-folder-outside-git.md)).

The card also lists what Claude Code loads from the folders above, such as `../../CLAUDE.md` when you start in a
subfolder of a repository. If one of them has an `.mcp.json`, its servers are listed with their
commands, and so are the hooks in the repository's own `.claude/settings.local.json`.
