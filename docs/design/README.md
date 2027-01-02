# Design base

This is the reference to build MoonVane against. It lists every view, what each one must do, and the rules that cut across them. The look itself (tokens, type, components) is in [`DESIGN.md`](../../DESIGN.md). The order of the work is in [`plan.md`](plan.md) (finished steps live in [`plan-done.md`](plan-done.md)).

The pictures live on the **[MoonVane redesign canvas](https://claude.ai/artifact/BhWfXCvq4WshRJYSHwC6FC)**, page *C · Core flows*, with deeper pages for later work: *D · Review a teammate's PR*, *E · DevOps* and *F · Missing flows*. Every view is drawn in Mocha and Latte at 1440×900. The canvas wins on how a view looks (layout, spacing, type, colours, which elements are on it); this file wins on what it does. Where they disagree, fix the canvas or change this file, never just the code.

Agreed with Snuffish on 2026-12-15: layout concept **Queue**, look **Mocka**. The icon is the **Crescent Vane** and the working spinner **Moonlit orbit** ([decision 0039](../decisions/0039-crescent-vane-and-moonlit-orbit.md)). Ideas for later go on the canvas first, then here.

## The model

- **One window, many sessions.** A session is Claude Code working in one folder. MoonVane runs every session itself (the Agent SDK, multiplexed in a shared session host process; [decision 0030](../decisions/0030-shared-session-host.md)) and owns the chat, cards and chrome: title bar, sidebar, Needs you, palette, Settings. Claude shows surfaces in the stage beside the chat, which the window draws itself ([decision 0033](../decisions/0033-agui-dsl-surfaces.md)).

- **Needs you is the home of attention.** Every question, approval and screen review from every session lands there, least sure first, then oldest. The Dock badge, the bounce and the menu-bar ring all point at it.

- **Nothing leaves without you.** An answer from Needs you can be taken back until your next press, Claude's draft PR comments stay drafts until you post, teammates' PRs are read-only for Claude, and no option is ever picked for you. A coordinator writes to a session it started without asking you first, but only under words you typed to it yourself. The session shows them, its conversation lists each message, and you can take each one back. What its sessions made is pushed, and its draft pull requests are opened, only when you press Push in this order on its Landing, or when you ask for it: typed to a session or to the coordinator, which passes it on, and then after you allow the session's card.

## Views

Each view has its own page under `views/`, so edits to one view never conflict with another and a search hits only what it is looking for. Canvas board names are in *italics*.

- [**Sidebar**](views/sidebar.md). Workspaces, rail, sorting, grouping, schedules, clear sessions, provider pills (*MP-new-session*) and resizing.

- [**Guided start**](views/guided-start.md). First-launch setup over home's sky for Claude, GitHub and Azure DevOps.

- [**New session and starting**](views/new-session.md). New session (home), provider and model picker (*MP-new-session*), worktrees, ways to start a session and folder trust.

- [**Coordinator**](views/coordinator.md). Multi-session coordinator, proposals, standing rules, notes and Landing.

- [**Cloud session**](views/cloud-session.md). Remote claude.ai and Azure DevOps cloud sessions and their rows.

- [**On your own server**](views/your-server.md). MoonVane running on your own Linux server and its terminal view.

- [**On your iPhone**](views/iphone.md). Phone web page over Tailscale, alerts, pairing and the iPhone app.

- [**Plans and handoffs**](views/new-plan.md). New plan sheet and handoffs between phases.

- [**Needs you**](views/needs-you.md). Attention queue, cards, Earlier list and edits that ask.

- [**Session and stage**](views/session.md). Conversation, stage, surfaces, running app, terminal, on the side, another app, subagents and session lifecycle.

- [**Library and surface templates**](views/library.md). Library shelves, making and editing templates, saving and using templates and worktrees.

- [**Review a change**](views/review.md). Reviewing a session's diff, comments, line edits and review skills.

- [**Pull requests**](views/pull-requests.md). Teammates' PRs, pushes after approval, your own PR, panel sizing, visual PR review and linked items.

- [**Work and pipelines**](views/work.md). Work items, One place, GitHub beside Azure DevOps, Pipelines, Connect DevOps and Stand-up.

- [**History**](views/history.md). Archived sessions, decisions log and reopening.

- [**Performance**](views/performance.md). Live CPU/memory lanes, slow moments and footer readings.

- [**Settings and MCP servers**](views/settings.md). In-window Settings sections, keyboard map, accounts and AI providers (*MP-settings*) and MCP servers.

- [**Tour**](views/tour.md). Interactive feature guide and live demonstrations.

- [**Window, navigation and states**](views/window.md). Palette, split workspaces, right-click menus, Back/Forward, shortcuts, Find, feedback, states, Dock and keyboard flow.

## Cross-cutting rules

- **Motion:** see *The Crescent Vane and its spinners* and *Motion spec*. Moonlit orbit (`orbit`) is the working spinner by default, and Settings can pick Turn, Twinkle, Arc or still; at 16px and below the Crescent Vane uses its fuller 16-grid cut; Breathe once at launch; Ripple once when a card arrives. The chat's own moves are in [DESIGN.md](../../DESIGN.md#what-moves). Waiting never animates. The Dock icon never animates. Reduced motion shows the still Crescent Vane. Transform and opacity only. Enter ease-out, exit ease-in.

- **Keyboard:** every action has a key and every button shows its key as a `<Kbd>` chip. Single letters work only where they are shown and never while typing; Esc leaves a text field, and the status bar says which mode the keys are in (page J). The full map is on *Motion spec and keyboard map* and the shortcuts sheet; Settings › Keyboard changes them.

- **Help:** boards `HL-rest`, `HL-on` and `HL-more` (direction *Help when you ask* of [three mixes](https://claude.ai/artifact/YD8tL7BnsZH4iXFoUqGttb), picked by Snuffish on 2026-12-31, [#2833](https://github.com/snuffish-labs/moonvane/issues/2833)). At rest a view with help only says "⇧F1 help" at its foot, which is a button too. ⇧F1 puts a ? on every part and opens the first one's box: what the part does in at most two sentences, Read more (↵), which grows the box to the guide's whole section, and Guide ↗ (G), which opens that section on the docs site. ⇥ and ⇧⇥ go from part to part, and through the links of an open section first; the arrows scroll it. The foot shows help's keys, the mode chip says HELP, and Esc or ⇧F1 ends it and gives the focus back. The view's other keys still act, a row's once you are on it, and nothing is caught while you type or a sheet is open. Pictures and diagrams stay on the site. A session's chat has no keys at its foot, so there the status bar says "⇧F1 help", at its end, and help's keys stand in the place of its words while help is on; news still comes first (board `HL-chat`, direction *In the status bar* of [three places](https://claude.ai/artifact/6qWQoCryUPg3VnXaD3N4WU), picked by Snuffish on 2026-12-31). Of chats side by side, only the one with the keys has marks. Built in Needs you, History, Performance, Work, the pull requests, every Review and a session's chat; zen mode, which hides the parts, has none ([decision 2876](../decisions/2876-help-when-you-ask.md)).

- **Back and forward:** the arrows in the title bar, the mouse's side buttons, ⌃⌘← and ⌃⌘→ (Alt+← and Alt+→ on Linux), ⌘K and the command line go through the places you have been: a view, a session and what stands over its chat, a coordinator's tab, an open pull request, work item or pipeline run, a tab of Work, Settings and the Tour. Moving in a list, scrolling, searching and folding are no steps. A new place after Back drops what was forward, what is gone is passed over, and nothing happens at either end or under a sheet. It never undoes, sends or closes anything, what you wrote stays, and Esc goes where it always did. It lasts until MoonVane quits ([decision 2703](../decisions/2703-back-and-forward.md)).

- **Times:** in 24 hours everywhere, "14:10", whatever the computer is set to ([decision 2872](../decisions/2872-run-now-is-a-one-time-schedules-run-and-times-are-in-24-hours.md)).

- **Messages in the status bar:** news, such as *Archived kladler*, goes by itself after 10 seconds. What failed, what waits for you to do something and what is still going on stay until something replaces them. Every message stays in the list that a click on the bar opens ([pick 2A](https://claude.ai/artifact/LhMDiphXAqi5hXMekNfoq6), Snuffish, 2026-12-27).

- **Answers:** no preselected options or votes. An answer from Needs you waits until your next press, or 8s, so Undo can take it back. An `aria-live` region announces each answer.

- **Claude's drafts:** anything Claude writes for someone else (PR comments, replies) is a draft marked as such and is posted only by you.

- **Azure DevOps:** only mentions, failed builds on your branches and review requests reach Needs you. Card drags and edits save to DevOps with your own sign-in. Claude never changes a work item without asking; when a session's PR opens or is merged, MoonVane offers to link it to the work item and move its tasks (boards *follow-opened* and *follow-merged*): a card over the session's message box with a tick for each change, Send and Not now. It shows in that session only, not in Needs you.

- **Breakpoints:** 1200px and up is the full window; 960–1199 moves the inspector into a sheet; below 960 the sidebar is always a rail and split is off. The session's name stays whole in the title bar down to 640px, unless it is a long one: under 1200px the ⌘K search leaves the middle and shrinks, down to its icon and key, then the folder does. Under 960px "MoonVane" goes, for the arrows Back and Forward, and under 720px they do.

- **Scrollbars:** everything that scrolls has the app's own slim scrollbar, always there while there is more to see
  (boards *SL-rest*, *SL-pointer*; *Scrollbar* in `DESIGN.md`).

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
| 2026-12-15 | MoonVane orchestrates every session (Agent SDK); vc becomes a feature of it and no longer runs on its own ([0002](../decisions/0002-kladler-orchestrates.md)). |
| 2026-12-15 | The plan is built in milestones: M0 foundation, M1 a daily driver, M2 comfort, M3 teammates' PRs. Everything else, including the visual PR review on canvas page D, is an idea until Snuffish moves it into a milestone. |
| 2026-12-15 | Canvas pages D (visual PR review), E (DevOps: my work, sprint, activity, pipelines) and F (missing flows: your own PR, connect DevOps, states, stand-up, palette search, all settings, narrow window) are added to this base. Like page D, the DevOps area is an idea until Snuffish moves it into a milestone. |
| 2026-12-16 | Feedback from testing by hand is sent from inside the app: saved to a folder and filed as a GitHub issue ([0014](../decisions/0014-feedback-goes-to-a-folder-and-an-issue.md)). |
| 2026-12-15 | The Contracts lens key moves from C to ⌥3, because C is Comment in the review views. |
| 2026-12-15 | vc, teammates' PRs and the DevOps area are packages in this repository, not runtime plugins; PRs and DevOps share one Azure DevOps package ([0007](../decisions/0007-features-are-packages.md)). |
| 2026-12-16 | A session with nothing on its stage gives the chat the whole width; a strip keeps Open your app live (L) in reach, and the first screen brings the stage back (feedback [#271](https://github.com/snuffish-labs/moonvane/issues/271)). |
| 2026-12-16 | Working spinner: Turn by default, and Twinkle, Arc and Orbit to pick in Settings; the Spark has a fuller cut for 16px and below ([#345](https://github.com/snuffish-labs/moonvane/issues/345)). |
| 2026-12-22 | One new-session screen: the empty session's sky replaces the home composer and the ⌘N sheet ([0058](../decisions/0058-one-new-session-screen.md)). |
| 2026-12-21 | App icon: Crescent Vane (crescent moon cradling a NE vane dart), replacing the four-point star. Working spinner: Moonlit orbit (`orbit`) by default ([0039](../decisions/0039-crescent-vane-and-moonlit-orbit.md)). |
| 2026-12-29 | The menu bar icon turns into an orange tile while something waits, on macOS and Linux, in place of a dot ([#2406](https://github.com/snuffish-labs/moonvane/issues/2406)). |
| 2027-01-02 | Multiple providers UI: Default provider and Antigravity groups under Settings › Accounts (direction A, *MP-settings*), grouped Model menu with non-default provider pill in the Model button and on non-default sidebar rows only when two or more providers run at the same time (direction E, *MP-new-session*, [#3028](https://github.com/snuffish-labs/moonvane/issues/3028)). |
