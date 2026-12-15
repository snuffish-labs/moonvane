# Design base

This is the reference to build Klådler against. It lists every view, what each one must do, and the rules that cut across them. The look itself (tokens, type, components) is in [`DESIGN.md`](../../DESIGN.md). The order of the work is in [`plan.md`](plan.md).

The pictures live on the **[Klådler redesign canvas](https://claude.ai/artifact/BhWfXCvq4WshRJYSHwC6FC)**, page *C · Core flows*. Every view is drawn in Mocha and Latte at 1440×900. Where this file and the canvas disagree, this file wins; fix the canvas or change this file, never just the code.

Agreed with Snuffish on 2026-12-15: layout concept **Queue**, look **Mocka**, icon **Spark**, working spinner **Twinkle**. Ideas for later go on the canvas first, then here.

## The model

- **One window, many sessions.** A session is Claude Code working in one folder. Klådler runs every session itself (the Agent SDK, one process per session) and owns the chat, cards and chrome: title bar, sidebar, Needs you, palette, Settings. vc is a feature a session can use: screens, compare, Live and decisions in the stage beside the chat ([decision 0002](../decisions/0002-kladler-orchestrates.md)).
- **Needs you is the home of attention.** Every question, approval and screen review from every session lands there, least sure first, then oldest. The Dock badge, the bounce and the menu-bar ring all point at it.
- **Nothing leaves without you.** Answers have an Undo window, Claude's draft PR comments stay drafts until you post, teammates' PRs are read-only for Claude, and no option is ever picked for you.

## Sidebar

Top to bottom: Needs you (⌘0, count), New session (⌘N), Pull requests (⇧⌘P, count), `SESSIONS` (one row each, ⌘1–9), then History (⌘Y) and the usage meters in the footer, where an update notice also appears. Session rows have three lines: name, state and age, project path. Rows are sorted waiting, done, working, idle. Below 960px the sidebar folds to a rail of status rings.

## Views

Canvas board names are in *italics*.

| View | Board | Must do |
|---|---|---|
| First run and home | *First run* | A clean install opens on a composer: "What should Claude work on?", folder chip (⌘O), mode and model chips, Start (⌘↵, disabled until there is text). Below it, folders from the Claude Code history (left out when there is none) and Resume a CLI session (⇧⌘O). The sidebar shows an empty drop target and three setup checks. The same composer is the home view whenever no session is open. |
| Ways to start a session | *Ways to start a session* | Eight ways in, all ending in a new session row: home composer, ⌘N sheet, row right-click or ⌥⌘N (same folder), palette "new", dropping a folder on the window, sidebar or Dock icon, Dock menu "New session in ▸", `kladler .` from a terminal, resume from the CLI. |
| New session sheet | *Start a session* | Project list (1–4), first message, mode, model. Trust prompt follows if the folder has hooks. |
| Trust a folder | *Trust a new folder* | First session in a folder with project settings: list its hooks (with the commands), MCP servers and CLAUDE.md. "Trust and load" (⌘↵) or "My settings only". Optional "Remember for this folder". |
| Needs you | *Answer from the queue* | Filter chips (All, Questions, Approvals, Screens). One card open at a time; the rest collapse to a row. Answer is disabled until a pick. Answered cards collapse with Undo during an 8s outbox. Keys: J/K, 1–9, ⌘↵, S, ↵, U, ⇧R, /. |
| Session | *Review a screen* | Chat (⌘L message box) beside the stage. Screens Claude makes wear the app theme through vc's theme hook. Docked inspector: pick, note, Decide/Defer/Ask, Accept recommended (⇧R), Send to Claude (⇧⌘↵). |
| Palette | *Jump with the palette* | ⌘K. Groups: Needs you, Sessions, Screens and decisions, Commands, and every Settings row. ⌘↵ opens in a split. |
| Split | *Two sessions side by side* | ⌘\ opens and closes. The focused pane has an accent outline; ⌘[ and ⌘] move focus. Off below 960px. |
| Review a change | *Review a change*, *Review changes*, *How reviewing works* | A PR-like review of Claude's own work. File list with "n of m viewed"; V marks viewed and folds the file; a file Claude edits again returns marked "changed since you viewed it". Scopes: This turn, Since my review (default), Whole session, Branch vs main. Split or unified diff with syntax colours, show more lines, revert one hunk. Line comments are drafts until Approve (⌘↵) or Request changes (⇧⌘↵) sends them as one message. Link to the PR in Azure DevOps. The in-chat approval card opens this view scoped to This turn. |
| Teammates' PRs | *Pull requests inbox*, *Review a teammate PR*, *Team PRs: how it works* | Inbox of Azure DevOps PRs assigned to you: waiting on you, updated since your review, yours. Preview with Claude's first read, reviewers and policies. Review view adds a suggested file order, Claude's suggested comments as dashed drafts only you see (A add, E edit, X discard, N next), teammates' threads inline, "Ask Claude about this PR" (⌘L), and Post with a vote: Approve, Approve with suggestions, Wait for author, Reject. No vote preselected. Claude runs read-only here. |
| Subagents | *Subagents* | A bar in the chat ("3 agents running · 1 waiting", ⇧⌘A) opens a panel: each agent's task, current tool, time, tokens, Stop or Review. Stop all ⌘. . An agent's question shows in Needs you under its session. |
| Session menu | *Session menu* | From the session header: model, effort, mode (applies from the next reply; "Reset to my settings"), Compact context, Rename (⌘R), Back to CLI (⇧⌘E), Archive (⌘⌫). |
| Usage and limits | *Usage and limits* | Footer meters open a popover: 5-hour and weekly bars with reset times, use by session, warning threshold. At the limit a banner says sessions pause and when they resume; reading, reviewing and answering still work. |
| History | *History and reopening* | ⌘Y. Search titles, transcripts and screens; filter All, Sessions, Screens, Decisions, This project. Preview with summary, screens, transcript match. Reopen (↵), Continue in a new session (⌘↵), Back to CLI, Archive. |
| Settings | *Settings*, *Settings map* | ⌘, window, nine sections and search: General, Appearance, Sessions, Needs you & alerts, Permissions, Projects, Keyboard, Visual Companion, Advanced. Add **Accounts** (Azure DevOps sign-in, orgs and repos; GitHub optional) for the PR inbox. Saved as you change. Sessions and Permissions read and write Claude Code's own settings files, never copies. |
| Shortcuts | *Shortcuts sheet* | `?` opens the full keymap, grouped by scope, with search and a link to rebind. |
| States | *States* | Empty, loading and error for the queue, session and lists, in both themes. |
| Dock and menu bar | *Answer while minimised* | Dock right-click menu with answer submenus; menu-bar status ring with a panel to answer while minimised; ⌥⌘J jumps to the next waiting item from any app. |
| Small things | *Small things* | Narrow window (rail sidebar, single column), update ready (installs on quit), About card. |

## Cross-cutting rules

- **Motion:** see *Spark spinners* and *Motion spec*. Twinkle is the working spinner; Orbit at 12–16px; Breathe once at launch; Ripple once when a card arrives. Waiting never animates. The Dock icon never animates. Reduced motion shows the still Spark. Transform and opacity only. Enter ease-out, exit ease-in.
- **Keyboard:** every action has a key and every button shows its key as a `<Kbd>` chip. Single letters work only where they are shown and never while typing. The full map is on *Motion spec and keyboard map* and the shortcuts sheet; rebinding lives in Settings › Keyboard.
- **Answers:** no preselected options or votes. Answers wait in an 8s outbox so Undo can take them back. An `aria-live` region announces each answer.
- **Claude's drafts:** anything Claude writes for someone else (PR comments, replies) is a draft marked as such and is posted only by you.
- **Breakpoints:** 1200px and up is the full window; 960–1199 moves the inspector into a sheet; below 960 the sidebar is a rail and split is off.
- **Contrast:** never put `--fg-3` on `--surface-high`; use `--fg-2`. Recheck Latte pairs on every colour change.

## Decisions log

| Date | Decision |
|---|---|
| 2026-12-15 | Layout concept: Queue (sidebar plus a cross-session Needs you queue, ⌘K palette). |
| 2026-12-15 | Look: Mocka (Catppuccin Mocha and Latte, darkened for AA). |
| 2026-12-15 | Identity is not built on the "å"; it should still feel like Claude without copying Claude's mark. The state mark is called the status ring. |
| 2026-12-15 | App icon: Spark (four-point star with a small moon). Working spinner: Twinkle. |
| 2026-12-15 | The ⌘N sheet is not the only way to start a session; the home composer is the main one. |
| 2026-12-15 | Reviewing changes works like a PR page in-app, so Azure DevOps is optional. |
| 2026-12-15 | Teammates' Azure DevOps PRs can be reviewed in-app with Claude's help; Claude only drafts. |
| 2026-12-15 | Klådler orchestrates every session (Agent SDK); vc becomes a feature of it and no longer runs on its own ([0002](../decisions/0002-kladler-orchestrates.md)). |
| 2026-12-15 | The plan is built in milestones: M0 foundation, M1 a daily driver, M2 comfort, M3 teammates' PRs. Everything else, including the visual PR review on canvas page D, is an idea until Snuffish moves it into a milestone. |
