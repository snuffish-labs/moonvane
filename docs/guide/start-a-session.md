# Start a session

A session is Claude Code working in one folder. There are three ways to start one in the window; each ends with a new
row under `WORKSPACES` in the sidebar.

## From home

Home shows when no session is open, or press ⇧⌘N.

![Home: the message box, Choose folder, mode and model, Start, and the folders from your Claude Code history](images/home.png#gh-dark-mode-only)
![Home: the message box, Choose folder, mode and model, Start, and the folders from your Claude Code history](images/home-latte.png#gh-light-mode-only)

1. Type the task in **What should Claude work on?**
2. Press **Choose folder…** (⌘O) and pick the project, or press **Start here** on one of the folders listed below
   the box. They come from your Claude Code history. A long name or path is cut short; hover the row for the full
   path. Right-click a folder, or focus it and press ⇧F10, for **Start here** without choosing it first.
3. Pick a mode and a model under the box, or leave them on your Claude Code settings.
4. Press **Start** (⌘↵). It stays off until there is text.

You can also drop a folder on home to make it the session's folder.

## From the New session sheet

Press ⌘N, or **New session** in the sidebar.

![The New session sheet: recent projects on 1 to 4, Choose another folder, the first message, mode, model and Start](images/new-session.png#gh-dark-mode-only)
![The New session sheet: recent projects on 1 to 4, Choose another folder, the first message, mode, model and Start](images/new-session-latte.png#gh-light-mode-only)

1. Pick a recent project (1–4 pick the first four), or press **Choose another folder…**.
2. Optionally write the first message.
3. Pick a mode and a model, or leave them on your Claude Code settings.
4. Press **Start** (⌘↵).

## From a folder you drop

Drop a folder on the sidebar's empty list to start a session in it.

## Write to the session

Type in the message box under the chat (⌘L puts you in it) and press **Send** (↵). ⇧↵ adds a line.

- Start with `/` for a command or skill, or with `!` to run a shell command in the session's folder. The box then says
  so, and its button is **Run**. With an image attached, a `!` line goes to Claude as a message instead.
- Press ↑ in an empty box to bring back what you sent before.
- What you send while Claude works waits over the box and goes in when Claude finishes. **Send now** puts it in the
  running turn instead.

## Modes

The mode decides which tools ask you first. You can change it later from the session menu.

| Mode | What asks first |
| --- | --- |
| Default | Every tool that changes something asks with an approval card. |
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
