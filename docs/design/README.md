# Design base

This is the reference to build Klådler against. It lists every view, what each one must do, and the rules that cut across them. The look itself (tokens, type, components) is in [`DESIGN.md`](../../DESIGN.md). The order of the work is in [`plan.md`](plan.md).

The pictures live on the **[Klådler redesign canvas](https://claude.ai/artifact/BhWfXCvq4WshRJYSHwC6FC)**, page *C · Core flows*, with deeper pages for later work: *D · Review a teammate's PR*, *E · DevOps* and *F · Missing flows*. Every view is drawn in Mocha and Latte at 1440×900. The canvas wins on how a view looks (layout, spacing, type, colours, which elements are on it); this file wins on what it does. Where they disagree, fix the canvas or change this file, never just the code.

Agreed with Snuffish on 2026-12-15: layout concept **Queue**, look **Mocka**, icon **Spark**, working spinner **Twinkle**. Ideas for later go on the canvas first, then here.

## The model

- **One window, many sessions.** A session is Claude Code working in one folder. Klådler runs every session itself (the Agent SDK, one process per session) and owns the chat, cards and chrome: title bar, sidebar, Needs you, palette, Settings. vc is a feature a session can use: screens, compare, Live and decisions in the stage beside the chat ([decision 0002](../decisions/0002-kladler-orchestrates.md)).
- **Needs you is the home of attention.** Every question, approval and screen review from every session lands there, least sure first, then oldest. The Dock badge, the bounce and the menu-bar ring all point at it.
- **Nothing leaves without you.** Answers have an Undo window, Claude's draft PR comments stay drafts until you post, teammates' PRs are read-only for Claude, and no option is ever picked for you.

## Sidebar

Top to bottom: Needs you (⌘0, count), New session (⌘N), Pull requests (⇧⌘P, count), DevOps (⇧⌘D, count; once an Azure DevOps account is connected), `SESSIONS` (one row each, ⌘1–9), then History (⌘Y) and the usage meters in the footer, where an update notice also appears. Session rows have three lines: name, state and age, project path. Rows are sorted waiting, done, working, idle. Below 960px the sidebar folds to a rail of status rings.

## Views

Canvas board names are in *italics*.

| View | Board | Must do |
| --- | --- | --- |
| First run and home | *First run* | A clean install opens on a composer: "What should Claude work on?", folder chip (⌘O), mode and model chips, Start (⌘↵, disabled until there is text). Below it, folders from the Claude Code history (left out when there is none) and Resume a CLI session (⇧⌘O). The sidebar shows an empty drop target and three setup checks. The same composer is the home view whenever no session is open. |
| Ways to start a session | *Ways to start a session* | Eight ways in, all ending in a new session row: home composer (⇧⌘N), ⌘N sheet, row right-click or ⌥⌘N (same folder), palette "new", dropping a folder on the window, sidebar or Dock icon, Dock menu "New session in ▸", `kladler .` from a terminal, resume from the CLI. |
| New session sheet | *Start a session* | Project list (1–4), first message, mode, model. Trust prompt follows if the folder has hooks. |
| Trust a folder | *Trust a new folder* | First session in a folder with project settings: list its hooks (with the commands), MCP servers and CLAUDE.md. "Trust and load" (⌘↵) or "My settings only". Optional "Remember for this folder". |
| Needs you | *Answer from the queue* | Filter chips (All, Questions, Approvals, Screens). One card open at a time; the rest collapse to a row. Answer is disabled until a pick. Answered cards collapse with Undo during an 8s outbox (Settings' Undo window: off, 5, 8 or 15s). Keys: J/K, 1–9, ⌘↵, S, ↵, U, ⇧R, /. |
| Session | *Review a screen* | Chat (⌘L message box) beside the stage. A message sent while Claude works shows as "You · queued" under the Working line until the turn ends and it goes. Screens Claude makes wear the app theme through vc's theme hook. Docked inspector: pick, note, Decide/Defer/Ask, Accept recommended (⇧R), Send to Claude (⇧⌘↵). |
| Palette | *Jump with the palette* | ⌘K. Groups: Needs you, Sessions, Screens and decisions, Commands, and every Settings row. Tabs above the results (All and one per group) switch with Tab and ⇧Tab; All lists only each group's five newest until something is typed, with a count of the rest. Sessions list the one shown before this one first, then the others by when they were last shown, and this one last; ⌘1–9 keep the sidebar's numbers. ⌘↵ opens in a split. Once DevOps is connected, `#` finds work items and `!` finds PRs (page F). |
| Split | *Two sessions side by side* | ⌘\ opens and closes. The focused pane has an accent outline; ⌘[ and ⌘] move focus. Off below 960px. |
| Review a change | *Review a change*, *Review changes*, *How reviewing works* | A PR-like review of Claude's own work. File list with "n of m viewed"; V marks viewed and folds the file; a file Claude edits again returns marked "changed since you viewed it". Scopes: This turn, Since my review (default), Whole session, Branch vs main. Split or unified diff with syntax colours, show more lines, revert one hunk. Line comments are drafts until Approve (⌘↵) or Request changes (⇧⌘↵) sends them as one message. Link to the PR in Azure DevOps. The in-chat approval card opens this view scoped to This turn. |
| Teammates' PRs | *Pull requests inbox*, *Review a teammate PR*, *Team PRs: how it works* | Inbox of Azure DevOps PRs assigned to you: waiting on you, updated since your review, yours. Preview with Claude's first read, reviewers and policies. Review view adds a suggested file order, Claude's suggested comments as dashed drafts only you see (A add, E edit, X discard, N next), teammates' threads inline, "Ask Claude about this PR" (⌘L), and Post with a vote: Approve, Approve with suggestions, Wait for author, Reject. No vote preselected. Claude runs read-only here. |
| Your own PR | Page F: *1 · Your own PR* | The author side of a PR: each reviewer thread gets a suggested next step (Fix in a session, Fix it for a one-line change, Reply, Push back). A fix runs in a session on the PR branch with the thread as context; Claude drafts the reply, you post it, then Ask for re-review. Nothing is pushed or posted without you. |
| Visual PR review | Page D: *Journey*, *1–4*, *5a–5f*, *6a–6h* | An idea, not planned. A Visual tab on the PR review with lenses: Map (M), Flow (F), Contracts (⌥3), Chapters (⇧C), Tests (T), and Draw it (⌘L on a selection). Every box and arrow links to lines; solid lines come from the language server, dashed ones are Claude's reading; green new, blue changed, red risk, peach only for "needs you". Extra aids 6a–6h: screens before and after, noise filter, prove it with a failing test (sandbox only), review coverage, work item check, who knows this code, suggest a split, summary that follows your scroll. |
| DevOps | Page E: *Overview*, *1 My work*, *2 Sprint board*, *3 Work item*, *4 Activity*, *5 Pipelines*, *6 Start with Claude* | An idea, not planned. Sidebar DevOps (⇧⌘D) with tabs My work, Sprint board, Activity, Pipelines. My work: doing and to do, the sprint card (burndown, capacity), builds on your branches, activity. Sprint board with your cards highlighted and "Claude is working" on cards with a session. Work item page with "Start with Claude": a sheet picks folder and branch, the context to pass (description, acceptance criteria, parent, discussion), the first message and permissions, and links the branch. Activity filters you vs team and previews Claude's draft reply. Pipelines shows runs that touch you; Claude reads a failed log and "Fix it in a session". |
| Connect DevOps | Page F: *2 · Connect DevOps the first time* | First sign-in from Settings › Accounts or an empty DevOps view: sign in with Entra ID, pick org, project and team, choose what syncs and what Claude can read, then land on My work. |
| Stand-up | Page F: *4 · Stand-up summary* | A sheet with Yesterday, Today and Blocked, written from your sessions, PRs and work items; edit it and Copy (⌘C) to paste into Teams or the stand-up board. Claude never posts it. |
| Subagents | *Subagents* | A bar in the chat ("3 agents running · 1 waiting", ⇧⌘A) opens a panel: each agent's task, current tool, time, tokens, Stop or Review. Stop all ⌘. . An agent's question shows in Needs you under its session. |
| Session menu | *Session menu* | From the session header: model, effort, mode (applies from the next reply; "Reset to my settings"), Compact context, Rename (⌘R), Back to CLI (⇧⌘E), Archive (⌘⌫). |
| Usage and limits | *Usage and limits* | Footer meters open a popover: 5-hour and weekly bars with reset times, use by session, warning threshold. At the limit a banner says sessions pause and when they resume; reading, reviewing and answering still work. |
| History | *History and reopening* | ⌘Y. Search titles, transcripts and screens; filter All, Sessions, Screens, Decisions, This project. Preview with summary, screens, transcript match. Reopen (↵), Continue in a new session (⌘↵), Back to CLI, Archive. |
| Settings | *Settings*, *Settings map* | ⌘, window, ten sections and search: General, Appearance, Sessions, Needs you & alerts, Permissions, Projects, Keyboard, Visual Companion, Accounts, Advanced. Every section is drawn on page F. **Accounts** (page E) holds the Azure DevOps sign-in (Entra ID), org, project and team, what syncs, what reaches Needs you, "ask before moving items", what Claude can read per org, and an optional GitHub connection. Saved as you change. Sessions and Permissions read and write Claude Code's own settings files, never copies. |
| Shortcuts | *Shortcuts sheet* | `?` opens the full keymap, grouped by scope, with search and a link to rebind. |
| Send feedback | Page H: *Send feedback* | ⇧⌘F or Help › Send feedback… from any view freezes the window. Pin (C), Box (B), Pen (P) and Arrow (A) mark it, each mark with a numbered note; ⌘Z undoes. "What happened?" must have text before Send (⌘↵). Klådler adds the view, version and commit, sessions and the end of the main log, with the home folder as `~` and tokens taken out; the unmarked screenshot is optional. Send saves a folder on this computer and files a GitHub issue labelled `feedback`. ⇧⌘F again, or Cancel, closes it; Esc doesn't, so a stray press keeps the marks. |
| States | *States* | Empty, loading and error for the queue, session and lists, in both themes. Page F adds them for the PR inbox and DevOps: sign-in expired, offline, no access to a repo, no active sprint. Errors are a banner, never a modal; a state says what still works; drafts are never lost; only a sign-in that blocks you reaches Needs you. |
| Dock and menu bar | *Answer while minimised* | Dock right-click menu with answer submenus; menu-bar status ring with a panel to answer while minimised; ⌥⌘J jumps to the next waiting item from any app. |
| Handoffs between phases | Page I: *Overview*, *1–4* | An idea, not planned. A plan run as phases: a plan strip with a context meter, a Phase done card, a handoff sheet Claude fills and you edit (⇧⌘H), the next phase as a fresh session that starts from it, the chain as one sidebar row and in History, and "Ask phase N" on an earlier session as a fork. Handoffs are saved in the repo, git-ignored; the next phase starts on its own by default. |
| Keyboard flow | Page J: *Space leader*, *Hints*, *Command line* | Normal mode wherever focus is not in a text field; the status bar's mode chip says NORMAL, INSERT, SPACE, HINTS or COMMAND. Esc leaves a text field. Picking a view puts focus in it. j/k, gg/G and ↵ in the sidebar, History and Pull requests. Space opens the which-key panel (go to a view, act on the session, h/l focus the pane on the left or right). f labels everything you can click; type a label to click it. : opens the command line with the palette's commands ([decision 0016](../decisions/0016-vim-style-keys.md)). |
| Small things | *Small things* | Narrow window (rail sidebar, single column), update ready (installs on quit), About card. Page F draws the PR review and DevOps below 960px (one column, file list and tabs as sheets). |

## Cross-cutting rules

- **Motion:** see *Spark spinners* and *Motion spec*. Twinkle is the working spinner; Orbit at 12–16px; Breathe once at launch; Ripple once when a card arrives. Waiting never animates. The Dock icon never animates. Reduced motion shows the still Spark. Transform and opacity only. Enter ease-out, exit ease-in.
- **Keyboard:** every action has a key and every button shows its key as a `<Kbd>` chip. Single letters work only where they are shown and never while typing; Esc leaves a text field, and the status bar says which mode the keys are in (page J). The full map is on *Motion spec and keyboard map* and the shortcuts sheet; rebinding lives in Settings › Keyboard.
- **Answers:** no preselected options or votes. Answers wait in an 8s outbox so Undo can take them back. An `aria-live` region announces each answer.
- **Claude's drafts:** anything Claude writes for someone else (PR comments, replies) is a draft marked as such and is posted only by you.
- **Azure DevOps:** only mentions, failed builds on your branches and review requests reach Needs you. Card drags and edits save to DevOps with your own sign-in. Claude never changes a work item without asking; when you open a PR, Klådler links it to the work item and asks before moving the item.
- **Breakpoints:** 1200px and up is the full window; 960–1199 moves the inspector into a sheet; below 960 the sidebar is a rail and split is off.
- **Contrast:** never put `--fg-3` on `--surface-high`; use `--fg-2`. Recheck Latte pairs on every colour change.

## Decisions log

| Date | Decision |
| --- | --- |
| 2026-12-15 | Layout concept: Queue (sidebar plus a cross-session Needs you queue, ⌘K palette). |
| 2026-12-15 | Look: Mocka (Catppuccin Mocha and Latte, darkened for AA). |
| 2026-12-15 | Identity is not built on the "å"; it should still feel like Claude without copying Claude's mark. The state mark is called the status ring. |
| 2026-12-15 | App icon: Spark (four-point star with a small moon). Working spinner: Twinkle. |
| 2026-12-15 | The ⌘N sheet is not the only way to start a session; the home composer is the main one. |
| 2026-12-15 | Reviewing changes works like a PR page in-app, so Azure DevOps is optional. |
| 2026-12-15 | Teammates' Azure DevOps PRs can be reviewed in-app with Claude's help; Claude only drafts. |
| 2026-12-15 | Klådler orchestrates every session (Agent SDK); vc becomes a feature of it and no longer runs on its own ([0002](../decisions/0002-kladler-orchestrates.md)). |
| 2026-12-15 | The plan is built in milestones: M0 foundation, M1 a daily driver, M2 comfort, M3 teammates' PRs. Everything else, including the visual PR review on canvas page D, is an idea until Snuffish moves it into a milestone. |
| 2026-12-15 | Canvas pages D (visual PR review), E (DevOps: my work, sprint, activity, pipelines) and F (missing flows: your own PR, connect DevOps, states, stand-up, palette search, all settings, narrow window) are added to this base. Like page D, the DevOps area is an idea until Snuffish moves it into a milestone. |
| 2026-12-16 | Feedback from testing by hand is sent from inside the app: saved to a folder and filed as a GitHub issue ([0014](../decisions/0014-feedback-goes-to-a-folder-and-an-issue.md)). |
| 2026-12-15 | The Contracts lens key moves from C to ⌥3, because C is Comment in the review views. |
| 2026-12-15 | vc, teammates' PRs and the DevOps area are packages in this repository, not runtime plugins; PRs and DevOps share one Azure DevOps package ([0007](../decisions/0007-features-are-packages.md)). |
