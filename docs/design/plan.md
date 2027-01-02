# Build plan

How the [design base](README.md) gets built, as a series of pull requests. Each one is mergeable on its own, leaves the app working, and meets the definition of done in [`../development.md`](../development.md): tests, screenshots in Mocha and Latte at 1440×900 compared with the canvas, and a `/design-review` pass. From phase 0a on, vc lives in this repository and every PR goes to `snuffish-labs/moonvane`.

Every step that changes a view names its board (the README's view list), and is ticked only when the build matches
that board or the PR lists what is left. Steps ticked before 2026-12-16 were checked for behaviour, not look; the
gaps found then are in the *Match the mockups* items under M1.

**Status:** approved by Snuffish on 2026-12-15; split into milestones the same day so that a thin version is usable
every day before the rest is built. Finished items are marked ✓.

The design base describes the whole app. This plan builds it in milestones: each one ends in something Snuffish
uses, and nothing from a later milestone or from [Ideas](#ideas) is built early. An idea moves into a milestone only
when Snuffish asks for it; until then it stays here, on the canvas and in the README.

Finished milestones and tracks live in [`plan-done.md`](plan-done.md). This page keeps only the tracks with open steps, plus Ideas and Open questions.

## CL · Cloud sessions

Work that goes on with the laptop closed: a cloud session is one that claude.ai runs on a clone from GitHub, on the
Claude subscription. MoonVane shows it as a row that takes its state from GitHub alone, and opens claude.ai for the chat
([decision 1546](../decisions/1546-cloud-sessions-show-their-state-from-github.md)). Found out in
[*Cloud sessions from MoonVane*](https://claude.ai/artifact/QgUT3FX53bF2sggfaeguii), picked by Snuffish on 2026-12-24;
tracking issue [#1549](https://github.com/snuffish-labs/moonvane/issues/1549). CL1 runs beside CL2 and CL3; from CL3
on it is one lane, in order.

- **CL1.** Measure how often a cloud session reports on its pull request, and fix the brief's words
  ([#1550](https://github.com/snuffish-labs/moonvane/issues/1550)).

- ✓ **CL2.** Boards and words for cloud sessions, boards `CL-*`
  ([#1551](https://github.com/snuffish-labs/moonvane/issues/1551)).

- ✓ **CL3.** Run in cloud on New session opens claude.ai, boards `CL-new` and `CL-cant`
  ([#1552](https://github.com/snuffish-labs/moonvane/issues/1552)).

- ✓ **CL4.** The cloud row, saved before claude.ai opens, board `CL-rows`
  ([#1553](https://github.com/snuffish-labs/moonvane/issues/1553)).

- ✓ **CL5.** The row follows its branch: Pushed, and since when
  ([#1554](https://github.com/snuffish-labs/moonvane/issues/1554)).

- ✓ **CL6.** Asks you and Done from the pull request, through `gh`, board `CL-no-gh`
  ([#1555](https://github.com/snuffish-labs/moonvane/issues/1555)).

- ✓ **CL7.** A cloud session that asks you is a card in Needs you, board `CL-asks`
  ([#1556](https://github.com/snuffish-labs/moonvane/issues/1556)).

- ✓ **CL8.** The open cloud session, and Review of its branch, boards `CL-open` and `CL-done`
  ([#1557](https://github.com/snuffish-labs/moonvane/issues/1557)).

- ✓ **CL9.** Bring home: a worktree on the branch and a local session in it, boards `CL-done` and `CL-home`
  ([#1558](https://github.com/snuffish-labs/moonvane/issues/1558)).

- ✓ **CL10.** Picture cloud sessions in the guide ([#1559](https://github.com/snuffish-labs/moonvane/issues/1559)).

## LB · A library for surface templates

Save as template writes a file that the app never shows again. LB gives the templates a name and a use, a shelf of your
own beside the project's, and a place in the app to find, see, use and change them. That place is a Library view that
shows them as a list or as pictures, picked on 2026-12-31. The tracking issue is
[#2773](https://github.com/snuffish-labs/moonvane/issues/2773), which has the groups the steps land in.

- ✓ **LB1.** A template has a name and says when to use it ([#2774](https://github.com/snuffish-labs/moonvane/issues/2774)).

- ✓ **LB2.** Your own templates, in every project ([#2775](https://github.com/snuffish-labs/moonvane/issues/2775)).

- ✓ **LB3.** List, rename, move and delete templates from the window
  ([#2776](https://github.com/snuffish-labs/moonvane/issues/2776)).

- ✓ **LB4.** Saving asks for a name and a shelf ([#2777](https://github.com/snuffish-labs/moonvane/issues/2777)).

- ✓ **LB5.** A place to find, see and manage templates ([#2778](https://github.com/snuffish-labs/moonvane/issues/2778)).

- ✓ **LB6.** Use a template in a new session or the one you are in
  ([#2779](https://github.com/snuffish-labs/moonvane/issues/2779)).

- ✓ **LB7.** Change a template in the app ([#2780](https://github.com/snuffish-labs/moonvane/issues/2780)).

- ✓ **LB8.** See the project's macros and tokens ([#2781](https://github.com/snuffish-labs/moonvane/issues/2781)).

- ✓ **LB9.** The guide page and the Tour ([#2782](https://github.com/snuffish-labs/moonvane/issues/2782)).

- **LB10.** Try whether Claude picks a fitting template, on a real account
  ([#2783](https://github.com/snuffish-labs/moonvane/issues/2783)).

- ✓ **LB11.** Make a template with help, from start to end
  ([#2789](https://github.com/snuffish-labs/moonvane/issues/2789)).

- ✓ **LB12.** What a session in a worktree shows: the branch's own templates apart from the repository's
  ([#2939](https://github.com/snuffish-labs/moonvane/issues/2939)).

- ✓ **LB13.** Start a template from a surface you have ([#2951](https://github.com/snuffish-labs/moonvane/issues/2951)).

- ✓ **LB14.** Open Templates on the stage before any surface exists ([#3012](https://github.com/snuffish-labs/moonvane/issues/3012)).

## IA · MoonVane as an iPhone app

A real app on the iPhone, with React Native and Expo, that shows the page MoonVane serves to phones you paired
([PH](plan-done.md#ph--moonvane-on-your-iphone)). Snuffish asked for it on 2026-12-31: free, only for Snuffish, and with today's code.
The tracking issue is [#2852](https://github.com/snuffish-labs/moonvane/issues/2852).

- **IA1.** The decision, this plan, and the smallest app tried on a real iPhone
  ([#2853](https://github.com/snuffish-labs/moonvane/issues/2853)).

- ✓ **IA2.** Connect, pair and open MoonVane in the app
  ([#2854](https://github.com/snuffish-labs/moonvane/issues/2854)).

- ✓ **IA3.** The guide page: installing it from the Mac, and again every week
  ([#2855](https://github.com/snuffish-labs/moonvane/issues/2855)).

- ✓ **IA4.** Switch to another computer in the app, with a row of computers over every page
  ([#2870](https://github.com/snuffish-labs/moonvane/issues/2870)).

- ✓ **IA5.** Show a mid-session disconnect with a status strip, offline tab dot and thumb-reach footer
  ([#2982](https://github.com/snuffish-labs/moonvane/issues/2982)).

## SV · MoonVane on your own server

Sessions run on a server of your own and go on with the Mac closed. You see them in MoonVane, on your iPhone, or in the
server's terminal with `moonvane --remote-control`, which also sets the server up and looks after it. Snuffish asked for it
on 2026-12-31, and picked how the command looks that day. Why it is built this way is in
[decision 2869](../decisions/2869-sessions-on-your-own-server.md), and the tracking issue is
[#2868](https://github.com/snuffish-labs/moonvane/issues/2868). SV1 lands alone, then SV2 and SV3,
SV4 and SV5, SV6 to SV9, and SV10 and SV11, each group as one pull request.

- ✓ **SV1.** The decision, this plan and the boards `SV-*`
  ([#2857](https://github.com/snuffish-labs/moonvane/issues/2857)).

- ✓ **SV2.** A session host that stays on a server, also with nobody connected and after a reboot
  ([#2858](https://github.com/snuffish-labs/moonvane/issues/2858)).

- ✓ **SV3.** `moonvane --remote-control` and its words, such as `status` and `start`, and a Linux package without a window
  ([#2859](https://github.com/snuffish-labs/moonvane/issues/2859)).

- ✓ **SV4.** The questions that set the server up, and the words that look after what
  they set up: `check`, `logs`, `update` and `remove`
  ([#2860](https://github.com/snuffish-labs/moonvane/issues/2860)).

- ✓ **SV5.** The full-screen view: a live menu, details beside it and a command line
  ([#2861](https://github.com/snuffish-labs/moonvane/issues/2861)).

- ✓ **SV6.** Your server in the window, beside your local sessions. Three drawn directions first
  ([#2862](https://github.com/snuffish-labs/moonvane/issues/2862)).

- ✓ **SV7.** Repositories on the server, a worktree for each session, and which work isn't pushed
  ([#2863](https://github.com/snuffish-labs/moonvane/issues/2863)).

- ✓ **SV8.** Settings › Server
  ([#2864](https://github.com/snuffish-labs/moonvane/issues/2864)).

- ✓ **SV9.** Review (2922, [decision 2922](../decisions/2922-the-server-reads-its-own-changes.md)) and Bring home from the server
  (2930, [decision 2930](../decisions/2930-a-servers-session-comes-home-whole.md))
  ([#2865](https://github.com/snuffish-labs/moonvane/issues/2865)).

- ✓ **SV10.** Your iPhone reaches the server with the Mac closed (2923,
  [decision 2923](../decisions/2923-a-server-serves-its-own-phone-page.md)), and hears when the server needs you (2960,
  [decision 2960](../decisions/2960-when-a-server-itself-needs-you.md))
  ([#2866](https://github.com/snuffish-labs/moonvane/issues/2866)).

- **SV11.** Limits, updates and the guide page, after a night on a real server
  ([#2867](https://github.com/snuffish-labs/moonvane/issues/2867)).

## MX · Mix the answers to a question

Where Claude asks you to choose on a question card, tick the answers you like and ask for new options that combine them
instead of picking one (matching [decision 2907](../decisions/2907-a-pick-can-be-a-mix.md)). Promoted from Ideas by
Snuffish on 2027-01-01; tracking issue [#2992](https://github.com/snuffish-labs/moonvane/issues/2992).

- ✓ **MX1.** Draw three directions on Needs you's question card (`C-queue`), pick, and record the board.

- ✓ **MX2.** Multi-pick mix UI and prompt formatting in `QuestionCard`, Needs you, session chat and phone.

- ✓ **MX3.** Tour row, guide update and visual board comparison.

## CD · Show what a command does on approval cards

Surface Claude's plain-language description of a Bash command directly on approval cards in Needs you, session chat and
phone, instead of showing it only among the session's steps. Promoted from Ideas by Snuffish on 2027-01-01; tracking
issue [#2993](https://github.com/snuffish-labs/moonvane/issues/2993).

- ✓ **CD1.** Draw three directions on Needs you's Bash approval card (`RN-commands`), pick, and record the board.

- ✓ **CD2.** Thread Bash `description` through `@moonvane/core` `ApprovalCard` and show it in Needs you, chat and phone.

- ✓ **CD3.** Guide update and visual board comparison.

## IM · Draw your message at Enter

When sending the first message from New session, draw your sent message in the chat column on Enter (one frame) instead
of waiting 100 to 260 ms for `session:start` to answer, and put it back in the box with the error if starting fails.
Promoted from Ideas by Snuffish on 2027-01-01; tracking issue [#2994](https://github.com/snuffish-labs/moonvane/issues/2994).

- ✓ **IM1.** Optimistically draw the first user message in New session while `session:start` runs, restoring the draft on
  failure ([#2994](https://github.com/snuffish-labs/moonvane/issues/2994)).

## PA · Act on a pipeline

Re-run a failed pipeline run, cancel an active run, and start a pipeline by hand with its inputs from Work › Pipelines,
behind confirmation sheets so nothing leaves without you. Promoted from Ideas by Snuffish on 2027-01-01; tracking issue
[#2995](https://github.com/snuffish-labs/moonvane/issues/2995).

- ✓ **PA1.** Draw three directions on Work › Pipelines (`PI-runs`), pick, and record the board.

- ✓ **PA2.** Re-run, cancel and manual-run operations in `@moonvane/azure-devops`, `@moonvane/github`, main IPC and preload.

- ✓ **PA3.** Confirmation sheets, manual-run inputs sheet, right-click menu entries and shortcuts in Work › Pipelines.

- ✓ **PA4.** Guide page, Tour row and visual board comparison.

## WM · More for sessions in a worktree

Follow-ups to [decision 1601](../decisions/1601-a-session-can-start-in-a-worktree-of-its-own.md): start from the latest
`main` in place of the folder's HEAD, run a plan's phases in a worktree, and switch your folder to an archived session's
branch in one press. Promoted from Ideas by Snuffish on 2027-01-01; tracking issue
[#2996](https://github.com/snuffish-labs/moonvane/issues/2996).

- ✓ **WM1.** Draw three directions on New session (`WT-on`) and History (`RN-kept`), pick, and record the boards.

- ✓ **WM2.** Git and main plumbing for worktrees from the default branch, plan worktrees and safe branch checkout.

- ✓ **WM3.** UI in New session, New plan sheet and History, with right-click option and shortcut.

- ✓ **WM4.** Guide, Tour row and visual board comparison.

## PG · End what a session left running and warn on high usage

Kill runaway child processes from Performance and warn when a session's build hangs or memory keeps growing. Promoted
from Ideas by Snuffish on 2027-01-01; tracking issue [#2997](https://github.com/snuffish-labs/moonvane/issues/2997).

- ✓ **PG1.** Draw three directions on Performance (`PM-lanes`), pick, and record the board.

- ✓ **PG2.** Main-side child-process termination (scoped strictly to session PIDs) and sustained CPU / growing memory detector.

- ✓ **PG3.** Stop-process control and high-usage warning in Performance and the sidebar footer.

- ✓ **PG4.** Guide, Tour row and visual board comparison.

## MP · Multiple providers

Run sessions in MoonVane with providers beyond Claude Code, starting with Google Antigravity (`agy acp`) over the Agent
Client Protocol (ACP) while keeping `SessionHub`, `CardBroker`, DSL surfaces, git Review and the renderer
provider-agnostic. Snuffish asked for it on 2027-01-01 and picked Settings A and New session & sidebar E on 2027-01-02;
tracking issue [#3021](https://github.com/snuffish-labs/moonvane/issues/3021). MP1–MP3, MP4–MP6, MP7–MP9 and MP10–MP11
each land as one pull request ([decision 1572](../decisions/1572-big-features-land-in-a-few-prs.md)).

- ✓ **MP1.** Decouple `CardBroker` and Always kinds from Claude SDK types
  ([#3022](https://github.com/snuffish-labs/moonvane/issues/3022)).

- ✓ **MP2.** Provider-neutral `ToolGroup` contract and `LocalMcpBridge`
  ([#3023](https://github.com/snuffish-labs/moonvane/issues/3023)).

- ✓ **MP3.** `SessionProvider` seam, `ProviderCapabilities` and `ClaudeProvider`
  ([#3024](https://github.com/snuffish-labs/moonvane/issues/3024)).

- ✓ **MP4.** JSON-RPC 2.0 stdio ACP client and AG-UI stream translator
  ([#3025](https://github.com/snuffish-labs/moonvane/issues/3025)).

- ✓ **MP5.** Antigravity (`agy acp`) provider, permission bridging and folder trust
  ([#3026](https://github.com/snuffish-labs/moonvane/issues/3026)).

- ✓ **MP6.** Provider-aware read-only queries and History
  ([#3027](https://github.com/snuffish-labs/moonvane/issues/3027)).

- ✓ **MP7.** Draw three directions for provider UI (Settings A and New session & sidebar E picked) and record boards `MP-*`
  ([#3028](https://github.com/snuffish-labs/moonvane/issues/3028)).

- ✓ **MP8.** Settings & Guided start for providers, provider-scoped models and defaults
  ([#3029](https://github.com/snuffish-labs/moonvane/issues/3029)).

- ✓ **MP9.** New session provider picker, sidebar/History indicators and capability gating
  ([#3030](https://github.com/snuffish-labs/moonvane/issues/3030)).

- **MP10.** Live verification against a real `agy acp` install
  ([#3031](https://github.com/snuffish-labs/moonvane/issues/3031)).

- ✓ **MP11.** Decision record, Tour feature row and guide page with screenshots
  ([#3032](https://github.com/snuffish-labs/moonvane/issues/3032)).

## Ideas

Designed or discussed, not planned. Each stays out of the code until Snuffish moves it into a milestone.

- **Your server updates by itself**, after SV11: at an hour you pick, once its sessions are done. Root would have to run it,
  with nobody to see what came of it.

- **A shorter prompt for surfaces**, after FM8 and FM11: MoonVane adds 6 to 11 % to a request, read from the cache
  after a session's first, and the surfaces eval is at its floor, so not yet.

- **Start the session host as the launch begins**, after FM21: it starts with the first session, after the window, so
  Claude Code for the launch folder is asked for about 0.2 s later than when the host was a utility process.

- **`npm start` skips the build when nothing changed**, after FM: the build before the window takes far longer than the
  launch. Not timed.

- **One Claude Code kept ready for each folder**, FM18's third direction, not picked: the last 0.6 s for a message
  written in under two seconds, for an idle process per folder.

- **Time the tasks in a large repository**, after FM: every number is from a folder of five files, and git's reads grow
  with the repository.

- **Claude looks at the readings by itself**, after PM: once a week, and files what it finds as an issue.

- **How a pipeline has done over time**, after PI: its last runs on `main` as bars, and how long it usually takes.

- **Change the checklist yourself**, after CK: add, reword or drop an item, and Claude goes by it.

- **A checklist over several sessions**, after CK: what is left of the work when it goes on in a new session.

- **Claude's choices in History's Decisions**, after CK: beside what you decided on surfaces, and for a coordinator to
  read.

- **Show me where**, after the Tour (TR): when a feature's button has taken you from the Tour to the real view, a ring
  points at the real control once. It was part of a direction Snuffish didn't pick, *Pointers on your own window*.

- **Klådler lays out vc's panes** (was M1 3b2 and 3b3): vc's session view tells Klådler its panes (id, title, key:
  screens, compare, Live, surfaces, decisions), and Klådler lays them out beside the chat in place of vc's own top bar
  and body layout. vc keeps its shell layout (rail, drawer, stage) until then.

- **Visual PR review**, drawn on page *D · Review a teammate's PR* of the [canvas](https://claude.ai/artifact/BhWfXCvq4WshRJYSHwC6FC):

  - 1–4: the journey in depth (first read, walking a file with Ask Claude, posting, after the author pushes).

  - 5 · the lenses: change map (5a), flow step by step (5b), contracts and who relies on them (5c), test overlay (5e),
    draw a picture of a selection (5f). (Chapters, 5d, moved into M3 slice 4.)

  - 6a see it running: screens before and after; 6b noise filter; 6c prove it with a failing test; 6d review
    coverage before you post; 6e checked against the work item; 6f who knows this code; 6g suggest a split into
    stacked PRs; 6h a summary that follows your scroll.

- **More ways in:** dropping a folder on the Dock icon, "New session in ▸", ⌥⌘N ✓ (CM2), the `kladler` command.
  (Setup checks, the sidebar and home drop targets, ⇧⌘O and Back to CLI moved into MM2, MM4 and H2.)

- **Dock and menu bar, the rest:** Dock icon states ✓ (waiting, done unseen, working, idle), the Dock menu with answer
  submenus. (⌥⌘J system-wide moved into M2 N3a.)

- **Layout:** breakpoints (inspector sheet below 1200, rail below 960). (The docked inspector moved into MM3; split
  view moved into M8 as workspaces.)

- **Audit of what an agent was allowed to do:** every approval, permission rule and mode change per session, kept
  with History.

- **Two machines:** whether settings and history sync between the Mac and Snuffish-PC, or stay per machine on purpose.

- **Approve also pushes:** whether approving a review in Klådler pushes and updates the PR (a Settings choice, off by
  default).

- **How a coordinator's sessions stand, only when it changed.** Each message to it carries that, up to 9,000 characters
  that stay in its conversation, also when nothing is new since the last one.

- **Tokens per folded turn of a coordinator**, such as "woken once, 2k tokens" ([#1333](https://github.com/snuffish-labs/moonvane/issues/1333)).

- **Files read in a coordinator's overview**, on each session's row. Main doesn't know how many there were ([#1333](https://github.com/snuffish-labs/moonvane/issues/1333)).

- **Removing a folder from a coordinator.** Today one that was added stays until the coordinator is archived.

- **Reopening a coordinator from History as one.** Today it comes back as an ordinary session.

- **Start a cloud session without the browser:** a scheduled task's start address, set up once for a repository, so
  Send starts the session itself. Decision 1546 allows it only where the link still works without it.

- **The cloud chat inside MoonVane,** once Anthropic documents a way to read a cloud session (decision 1546 turned
  the alpha stream down).

- **A coordinator's sessions in the cloud:** it proposes where each session runs and lands their branches, after
  [#1333](https://github.com/snuffish-labs/moonvane/issues/1333).

- **The Library's pictures over the whole width**, LB's direction H, not picked ([#2773](https://github.com/snuffish-labs/moonvane/issues/2773)): Pictures takes
  the view's whole width, where the switch that was picked keeps the panel at the right in both.

- **One list in three sizes for the Library**, LB's direction I, not picked ([#2773](https://github.com/snuffish-labs/moonvane/issues/2773)): a single list shown
  in three sizes, in place of the switch between List and Pictures.

- **Templates managed in Settings**, LB's directions B and F, not picked ([#2773](https://github.com/snuffish-labs/moonvane/issues/2773)): a section in Settings
  manages the templates and there is no Library view; the stage's tab and New session are where one is picked.

- **Another key for the Library**, set aside when ⇧⌘Y was picked ([#2778](https://github.com/snuffish-labs/moonvane/issues/2778)): the Library takes ⇧⌘T and the
  terminal moves to ⌃\`, or the Library has no key of its own.

- **A template made in fixed steps**, LB11's directions W2 and Y, not picked ([#2789](https://github.com/snuffish-labs/moonvane/issues/2789)): five steps in the
  Library, each filled in by Claude for you to correct, with the picture beside them and the source behind a switch.

- **A workbench and a session as two ways to work on a template draft**, LB11's direction Q, not picked as the whole
  way ([#2789](https://github.com/snuffish-labs/moonvane/issues/2789)): the draft on the Drafts shelf is what they share, and you leave one for the other, where
  the picked direction shows one talk in two layouts.

- **Every template finished in a workbench**, LB11's direction R, not picked ([#2789](https://github.com/snuffish-labs/moonvane/issues/2789)): a session gets to a
  draft by talking, and each template is tried, named and saved in the workbench.

- **More ready messages over Ask** in the view for making a template ([#2789](https://github.com/snuffish-labs/moonvane/issues/2789)): what you often ask of a
  draft, such as another kind of chart, stands over the box beside *Fix line 7*, and a press sends it.

## Open questions

- Packaging (picked 2026-12-15): an ad-hoc signed macOS `.app` and a Linux AppImage, no auto-update yet. A Developer ID and notarization can follow without redoing it. Until it lands, notifications stay off on the Mac and the Dock carries the state.
