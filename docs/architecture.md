# Architecture

MoonVane is an Electron app. Its main process runs every Claude Code session inside a shared host process
([decision 0002](decisions/0002-kladler-orchestrates.md), [decision 0030](decisions/0030-shared-session-host.md),
[decision 0033](decisions/0033-agui-dsl-surfaces.md)), and owns the window, the chat, the native DSL surface stage, the
Needs you queue and everything that talks to the operating system.

This page explains how the parts fit and why. The exact channels, settings and files are reference pages, each
tested against the code: [IPC channels](reference/ipc.md), [settings](reference/settings.md) and the
[profile folder](reference/profile.md).

## The processes

```mermaid
flowchart LR
  subgraph App["MoonVane (Electron)"]
    Main["Main process<br/>src/main/main.ts"]
    Win["Main window<br/>app://kladler"]
    Panel["Answer panel<br/>panel.html"]
    Example["Tour's example<br/>example://"]
  end
  Host["Shared session host (pool)<br/>@moonvane/core + @moonvane/dsl"]
  Sync["Azure DevOps sync<br/>packages/azure-devops"]
  Hub["GitHub sync<br/>packages/github"]
  Ask["Read-only host<br/>first read, PR questions, handoffs, plans"]
  Terms["Terminal host<br/>your shells"]
  Main --> Win
  Main --> Panel
  Win <-->|"one typed message each way"| Example
  Main -->|"starts itself without a window"| Host
  Main -->|"utilityProcess.fork"| Sync
  Main -->|"utilityProcess.fork"| Hub
  Main -->|"utilityProcess.fork, one query each"| Ask
  Main -->|"utilityProcess.fork"| Terms
  Win <-->|"MessageChannelMain port"| Main
  Main <-->|"private socket: the window's messages, cards, surfaces, answers, status"| Host
  Main -->|"notifications, Dock, menu bar"| OS["Operating system"]
```

| Process | Lives | Job |
| --- | --- | --- |
| Main | As long as the app | Windows, child processes, files, git, Azure DevOps writes and the OS. The only code that imports Electron's main APIs. |
| Main window | Until quit; closing it on macOS only hides it | Draws MoonVane's views and a native session view (chat + `SurfaceStage`) per session. Sends intents to main; never touches Node. |
| Tour's example | While the Tour shows one | A frame in the main window that draws the same app on made-up data. It gets no preload, so it has no way to main ([decision 1750](decisions/1750-the-tour-plays-the-app-in-a-sealed-frame.md)). |
| Answer panel | While open | The menu-bar panel that answers cards and surfaces while the main window is hidden. |
| Session host | From the first session start until quit | Runs all open Claude Code sessions over isolated per-session ports through the Agent SDK, with AG-UI DSL surfaces, `phase_done` and `work_done`. Each Claude Code CLI runs as a child process. |
| Azure DevOps sync | While signed in | Lists the pull requests that concern you, your open work items, your discussions and the failed builds on your branches, each every 5 minutes. Reads only. |
| GitHub sync | While MoonVane uses the GitHub CLI's sign-in | Lists the pull requests that concern you and the open issues assigned to you in the repositories you track, the discussions that name you and the failed runs on your branches, every 5 minutes. Reads only. |
| Read-only host | One query, with a time limit | Claude reads a pull request, answers a question about one, writes a handoff or drafts a plan, with Read, Grep and Glob only. |
| Terminal host | From the first terminal until quit | Holds the shells of the sessions' terminals, each in a terminal of the system's own. |

**A launch.** Main makes the window as soon as its settings are read, and sets the rest up while the page loads.
Meanwhile it ends what a crash left running, lists the sessions that come back and starts the launch folder's
(`bringSessionsBack` in `src/main/main.ts`). What the page asks waits until they are listed (`sessionsListed`), and it
draws nothing before it has that list, so home never shows in a session's place. The first session's Claude Code starts
at once. Starting processes keeps main from answering the page, so the rest waits until the page says `window:drawn`,
or 5 seconds: the other sessions' Claude Code (`othersWait` in `SessionPool`), and git's reads for the rows and
Review. The answer panel is made as soon as the window has loaded its page.

Every child runs on the app's own Node, so a launch from the Dock needs no Node on `PATH`. All but the session host are
an Electron `utilityProcess`, which Electron ends when the app quits. The session host is MoonVane itself, started without
a window, and ends by itself when MoonVane goes ([decision 2706](decisions/2706-the-session-host-is-a-process-of-its-own.md)).

## Pieces

Each item is one concern, the files that own it, and the section below that explains it.
`src/` is split by process: `main/` (a folder per domain), `server/`, `preload/`, `renderer/` with its components in `ui/`,
and `shared/` for what more than one of them runs ([decision 0056](decisions/0056-src-by-process.md)). In `packages/`, all but
`dsl` have a folder per domain in `src/` too, and the same folders in `tests/`
([decision 2250](decisions/2250-the-packages-have-a-folder-per-domain.md)). A package's entry points, its main class and
what several domains share stay at the top.

`shared/` holds the typed IPC contract (`ipc.ts`), the settings, cards, key map and marks both sides read, and other modules
without Node or Electron. At run time the page imports only `renderer/`, `ui/`, `shared/` and packages; a type may come
from `main/`. `tests/build/import-boundary.test.ts` fails on anything else.

- **Sessions.** `src/main/sessions/sessions.ts`, `src/main/sessions/early-start.ts`, `src/main/sessions/session-pool.ts`, `src/main/windows/workspace-store.ts`, `src/main/app/shell.ts`. Start, stop, restart and bring back session hosts in one process that hosts them all: `src/main/start.ts` is MoonVane or that host (`src/main/sessions/session-host.ts`), and `src/main/sessions/host-process.ts` starts it and speaks to it. [Sessions](#sessions)

- **Coordinator.** `src/main/coordinator/coordinator.ts` (`Coordinators`), `src/main/coordinator/worktrees.ts`, `src/main/coordinator/wakes.ts` (`Wakes`), `src/main/coordinator/words.ts` (`Words`), `src/main/coordinator/pictures.ts` (`Pictures`), `src/main/coordinator/take-back.ts`, `src/main/coordinator/notes.ts` (`Notes`), `src/main/coordinator/landing.ts` (`Landings`), `src/main/coordinator/landing-order.ts`, `src/main/coordinator/landing-push.ts`, `src/main/coordinator/landing-pulls.ts`, `src/main/coordinator/landed.ts`; core's `coordinator.ts`. One session per repository that watches the others: start it, answer what its tools ask from what main holds, start its sessions in worktrees, wake it when something happens in them, send them a message of its own only under a word of yours, take one back when you say so, work out the order they land in, and push them in it and open their pull requests when you press its button. Keep the notes of a repository. [Sessions](#sessions)

- **Workspaces.** `src/shared/workspaces.ts`, `src/main/windows/workspace-store.ts`. The sidebar's rows: each a layout of panes and tabs, kept across launches. [Sessions](#sessions)

- **Session port.** `src/main/sessions/main-sessions.ts` (`serveSessions`), `src/preload/preload.cts`; `packages/core/src/session/host-port.ts`. Connect the window to a session's host and serve session, workspace, folder, history, review, plan and handoff IPC. [The session port](#the-session-port)

- **Page.** `src/renderer`, `src/main/windows/main-windows.ts` (`servePage`). Draw the window: chrome, chat, native DSL surfaces (`src/renderer/surface`, `src/renderer/session`), views and sheets. [The window](#the-window)

- **More folders in a session.** `src/renderer/home/FolderMenu.tsx`, `src/renderer/session-menu/FoldersMenu.tsx`; `workIn` in `packages/core/src/session/session-host.ts`. The page sends the folders with `session:start` or `session:folders`, and main checks that it handed each one out. The session keeps them in `open-sessions.json` and tells its host once that is ready, before the first message, and at each change (`FoldersMsg`). The host gives them to Claude Code as the flag settings' `additionalDirectories`, which it can take back and which loads nothing of theirs ([decision 2412](decisions/2412-another-folder-gives-its-files-not-its-settings.md)).

- **Sessions on a schedule.** `src/main/schedule/schedules.ts` (`Scheduler`), `serve-schedules.ts`, `src/shared/schedule.ts` (`nextOf`); `WhenMenu.tsx` and `Scheduled.tsx` in `src/renderer/schedule`. Keep what you scheduled in the encrypted `schedules.json`, look every 20 s whether one is due, and start it. [Sessions on a schedule](#sessions-on-a-schedule)

- **Images Claude names.** `src/main/sessions/named-image.ts` (`namedImage`), `src/renderer/chat/named-images.ts`,
  `image-reading.ts`, `NamedImages.tsx`. The chat finds the images that Claude's text names. As one comes near the view, main
  reads it from the disk, checks that it is an image and hands it over as a data URL (`session:image`)
  ([decision 2846](decisions/2846-main-reads-an-image-claude-names.md)).

- **Files for `@`.** `src/main/sessions/folder-files.ts` (`folderFiles`), `src/renderer/chat/file-names.ts`, `use-file-names.ts`. The message box asks main for the files of every folder the session works in each time you type an `@` (`session:files`, or `folders:files` on New session), and matches what you type on the page. Main runs `git ls-files` in a repository and walks a folder outside one. Claude Code reads a file that a message names with `@`; MoonVane only writes the path.

- **Example data.** `src/renderer/example`: `installBridge` in `bridge.ts` gives a page with no bridge one that only answers from made-up data, and the files beside it are that data. The Tour's example, the visual tests and `npm run demo` use this one copy. The window itself never loads it.

- **The Tour's example.** `src/renderer/example.html` and `src/renderer/example/main.ts`, `src/shared/example.ts`, `src/main/windows/main-windows.ts` (`serveExampleRequest`), `src/main/app/shell.ts` (`EXAMPLE_CSP`). The app on that data, in a frame that is sealed off from the window, and the one message each way between the two. [The window](#the-window)

- **The guided start.** `src/main/setup/`, `src/renderer/setup/`. Welcome a new user and connect Claude or Antigravity (choosing `defaultProvider`), plus GitHub and Azure DevOps, one step at a time. [The window](#the-window)

- **What you have tried.** `src/renderer/tour/notice.ts` and `uses.ts`, `src/main/settings/tour-marks.ts`. Notice the first time you use each feature and keep the day in `tour.json`, for the Tour's marks. [The window](#the-window)

- **A newer build.** `src/main/updates/newer-build.ts`, `src/renderer/updates/NewerBuildEntry.tsx`. Ask GitHub at launch and every hour whether the Package workflow has built a newer `main`, and say so at the sidebar's foot. [Packaging](#packaging)

- **Panel sizes.** `src/renderer/panel-size.ts`, `src/ui/components/Divider.tsx`. The width of each panel you can resize, kept in the page's `localStorage` as `moonvane.size.<panel>` ([decision 0065](decisions/0065-panels-you-can-resize.md)). `src/renderer/list/beside.ts` has the sizes of a picked item's panel, for Work and the pull requests. `src/renderer/window/sidebar.ts` adds whether you folded the sidebar to its rail, as `moonvane.sidebar.rail` ([decision 0081](decisions/0081-the-rail-at-any-width.md)).

- **The one place that shows.** `src/shared/place.ts`, `src/renderer/places/`, `placeOfFolder` in `src/main/sessions/repository.ts`, `src/renderer/needs-you/belongs.ts`. The repository or project that narrows Work, Pull requests, Needs you and History, picked in the title bar and kept in the page's `localStorage` as `moonvane.place` ([decision 2218](decisions/2218-one-place-for-the-whole-window.md)). A place's id comes from where it is hosted, so a folder, a work item and a pull request of one project meet without comparing names. A pull request's clone has no remote, so its session is in its pull request's place, by the list.

- **Focus.** `src/renderer/window/focus.ts`. Where the keys go: into the view you pick, out of a text field, through its lists. `keepFocus`, which the window starts once, brings the focus back when what had it leaves the page (a row that closed or moved to another group, a button that took itself away), since the browser drops it on the page, where no key acts. It goes to the element itself if that only moved, else outwards to the nearest `data-view-focus`, an element marked `data-focus-back`, `main` or the open sheet, and in the sidebar to the shown view's row; to a message box only from that box drawn anew, and never when you let go of it yourself. A row that takes it stays in sight, unless you had scrolled away from the one that went. A view puts `data-view-focus` on its picked row, not its first, since rows pick as they get the focus, and repairs nothing itself.

- **Window.** `src/main/windows/main-windows.ts` (`createWindow`), `src/preload/preload.cts`, `src/preload/preload-panel.cts`, `src/main/app/shell.ts`, `src/main/windows/context-menu.ts`. Isolation, per-window minimal preloads, navigation and permission rules for every window, tray and Answer panel, app menu and the native right-click menu. [The window](#the-window)

- **Cards and Needs you.** `src/main/needs-you/needs-you.ts`, `src/shared/entries.ts`, `src/shared/cards.ts`. One queue of every session's cards and blocking DSL surfaces, with answers, undo and the Earlier list; and the one list of what waits on you: the cards, then what comes from Azure DevOps. [Needs you](#needs-you)

- **Notifications.** `src/main/needs-you/alerts.ts`, `src/shared/settings.ts`, `src/preload/preload-panel.cts`. Notifications, quiet hours, the Dock badge and icon, and the menu-bar ring and answer panel. [Alerts](#alerts)

- **Review.** `src/main/sessions/review.ts`, `src/main/sessions/editors.ts`; core's `diff.ts`. What Claude changed, from git snapshots. [Review](#review)

- **Diffs.** `src/renderer/review/Diffs.tsx` (`useDiffs`, `Diffs`). The files of a session's or a pull request's review one under another, with their lines, notes and drafts and the ruler at their edge. It knows the file in view, goes to a file or one of its lines, moves by file and hunk, says which file V marks and takes the focus back; the review around it keeps its header and panels. `shell.tsx` beside it (`useShell`, `ShellBody`, `LayoutPick`) is what the reviews share around the diffs: the file list that ⌘B hides and a narrow review opens over them, Unified or Split, and the keys. [Review](#review)

- **Asking about lines.** `src/renderer/ask/` (`AskUnder`, `AskedTurn`), `src/renderer/review/ask-lines.ts` (`useAskLines`), `src/renderer/review/question.ts`. The box under lines of a diff that asks Claude about them. The review keeps which lines and what is being written, and hands them to the box; the box shows the turns of the session's conversation about them, which it knows by the message `questionText` writes and `questionOf` reads back.

- **Help.** `src/renderer/help/` (`HelpKeys`, `HelpMark`, `PARTS`). A view draws its keys footer with `HelpKeys` and puts a `HelpMark` in each part's heading; both load help's texts only once ⇧F1 is pressed. `PARTS` is the one list of which part says what and links to which section. The whole section comes from the guide's own Markdown, built into the app, and `npm run docs:site` fails when a section in the list is gone.

- **Find.** `src/renderer/find/` (`FindBox`, `useFindKey`, `useFindField`, `markFound`). The box ⌘F opens over a pane, the key, and the marks, which are highlights over the text. What is searched is the pane's own: a review's lines come from the diff itself (`src/renderer/review/matches.ts`), since the page draws only the files near the view, and `FindInDiffs` opens the file of a match. Every other pane's text is read from the page (`FindInPage`, `page-text.ts`; `Findable` puts it around a view), where a fold (`Folded`) draws what it holds, hidden, while the box is open.

- **Text editor.** `src/renderer/markdown/` (`MarkdownField` in `Field.tsx`, `useMarkdownSwitch`). The field for a text that is shown as markdown, edited as it looks or as its marks. Its value is always the markdown. `read.ts` parses it (remark's parser) and remembers which part of the source each node of the document came from; `write.ts` copies the parts that are still the same nodes, and writes only the changed ones (`inline.ts` does the same within a paragraph) ([decision 2240](decisions/2240-markdown-is-edited-as-it-looks.md)). `format.ts` has the two kinds of text: markdown, and the lines of a text that Azure DevOps keeps as HTML. The view (`Preview.tsx`) is ProseMirror's and loads when it is first needed; until then a plain field takes what you type. `Resting.tsx` (`useRestingField`) has the field of a comment, a move and a sub-issue, one line until you write in it. `Box.tsx` (`useWritingBox`) has the field of a comment on code, a reply and a suggested comment, with the keys of the box around it. `PullDescription.tsx` is the description in the two sheets that open a pull request, and `src/renderer/handoff/Outline.tsx` the sections of a handoff, which turn together. `signs.ts` lets the lists of `@`, `#` and `!` (`devops/item/Mention.tsx`) read and write the view. The lines themselves are `packages/azure-devops/src/work/lines.ts`, which main also uses to send a comment as HTML.

- **Terminals.** `src/main/terminal/` (`Terminals`, `serve-terminal.ts`; `terminal-host.ts` and `shells.ts` run in the terminal host), `src/shared/terminal.ts`. Your own shells beside a session. [The window](#the-window)

- **Plan runs and handoffs.** `src/main/plans/plans.ts` (`Plans`), `src/main/plans/handoffs.ts`, `src/main/plans/phase-checks.ts`, `src/main/plans/drafts.ts` (`PlanDrafts`), `src/main/plans/saved-plans.ts` (`SavedPlans`), `src/main/app/watch-file.ts` (`watchFile`); core's `plan.ts`, `plan-draft.ts`, `handoff.ts`, `read-only.ts`. Draft a plan from a goal, run a plan one phase per session, watch plan files, check each ended phase, write and start handoffs, and list past runs. [Plans and handoffs](#plans-and-handoffs)

- **History.** `src/main/sessions/sessions.ts` (`reopen`, `continueFrom`), `src/renderer/history`; core's `history.ts`. List, search, reopen and archive past sessions. [History](#history)

- **Settings.** `src/main/settings/main-settings.ts`, `src/shared/settings.ts`, `src/main/settings/claude-settings.ts`, `src/main/settings/claude-token.ts`, `src/main/settings/provider-status.ts`, `src/main/settings/kept-models.ts`, `src/main/settings/always.ts`, `src/main/settings/key-map.ts`, `src/shared/key-map.ts`, `src/shared/default-keys.ts`, `src/shared/shortcut-list.ts`, `src/renderer/bound-keys.ts`, `src/renderer/settings`. MoonVane's settings (including `defaultProvider`), Claude Code's settings, the encrypted Claude subscription token, provider CLI status checks (`providers:status`, via `@moonvane/core/antigravity-env`), provider-scoped cached model lists, what the user always allows, the key map, the list of every shortcut, the window's look-up of a key and per-window look. [Settings](#settings)

- **Phone.** `src/main/phone` (`PhoneLink` in `phone-link.ts`, `PhoneDoor` in `phone-door.ts`, `phone-list.ts`, `phone-sends.ts`, `keep-awake.ts`, `phone-follows.ts`, `phone-messages.ts`, `phone-pushes.ts`, `web-push.ts`, `phones.ts`, `tailscale.ts`), `src/shared/phone.ts`, `src/renderer/phone`, `src/renderer/settings/Phone.tsx`. The way in for phones you paired, over Tailscale. [Phone](#phone)

- **Spend.** `src/main/sessions/spend.ts`, `src/main/sessions/ask-spend.ts`. Dollars the sessions spent per day, for the usage popover, and what MoonVane's own asks cost, by kind. [Settings](#settings)

- **Azure DevOps.** `packages/azure-devops` (`AzureDevOps` in `azure-devops.ts`), `src/main/main.ts` (`devOps`), `src/main/pulls/main-pulls.ts` (`servePulls`). Sign-in, sync, the PR inbox, each pull request's diffs, threads, posting and fix branch, and Claude's reads of it, by pull key; new reviewer comments on your own pull requests (`packages/pulls/src/inbox/comments.ts`). [Azure DevOps](#azure-devops)

- **GitHub.** `packages/github` (`GitHub` in `github.ts`, `sync-child.ts`, `account/`, `pulls/`, `issues/`, `waits/`, `runs/`), `src/main/main.ts` (`gitHub`), `src/main/github/serve-github.ts`, `src/main/github/issues.ts`, `src/renderer/settings/GitHubAccount.tsx`. The GitHub CLI's sign-in, the repositories you track and the sync of your pull requests and issues in them, with the mentions and the failed runs that wait for you. [GitHub](#github)

- **Pipelines.** `src/main/pulls/pipelines.ts` (`servePipelines`), `src/renderer/devops/pipelines/`, `runs/` in `packages/azure-devops`, `packages/github` and `packages/pulls`. The last runs of the pipelines on both hosts for the title bar (`RunsButton.tsx`) and Work's Pipelines tab, a run's jobs, steps and logs, and why one failed. It only reads. [Azure DevOps](#azure-devops)

- **Any pull request.** `packages/pulls` (`inbox/`, `review/`, `reads/`, `clones/`, `waits/`, `runs/`). What is true of a pull request wherever it lives: its shapes, the inbox's groups and the list kept for the next launch, Claude's reads, the files you viewed and a review on its way out, and beside it who a discussion waits for, why a build failed and what a pipeline ran ([decision 2054](decisions/2054-github-is-a-second-source.md)). [Azure DevOps](#azure-devops)

- **PR clones.** `packages/pulls/src/clones/pull-clones.ts`, `definitions.ts`. A local clone per teammate's repository; worktrees and fix branches; where a name is declared. [PR clones](#pr-clones)

- **Claude on pull requests.** `packages/azure-devops` (`AzureDevOps`); `packages/pulls` (`reads/`); core's `read-only/`. First reads, push reads and next steps. [Claude on pull requests](#claude-on-pull-requests)

- **Logs.** `src/main/app/log.ts`, `src/main/app/diagnostics.ts`, `src/main/app/error-banner.ts`, `src/renderer/ErrorBoundary.tsx`. One log per process, error ids, non-modal runtime error banners, views that couldn't be drawn and Copy diagnostics. [Logs and feedback](#logs-and-feedback)

- **Performance.** `src/main/performance/` (`Performance`, `Usage`, `ProcessTable`, `Recorder`, `PerformanceRecord`, `MainWatch`, `UsageGuard`, `servePerformance`), `src/shared/performance.ts`, `src/renderer/performance/`, `src/native/mac-processes.c`; core's `runtime/claude-process.ts`. What the app's parts and each session use of CPU and memory, kept for a week, runaway child-process warnings and stop control, and the moments MoonVane stood still. [Performance](#performance)

- **Feedback.** `src/main/feedback/feedback.ts`, `src/main/feedback/feedback-issue.ts`, `src/renderer/feedback`. Marked-up screenshots saved and filed as issues. [Logs and feedback](#logs-and-feedback)

- **Cloud sessions.** `src/main/cloud/cloud-start.ts`, `src/main/cloud/cloud-sessions.ts`, `src/main/cloud/cloud-watch.ts`, `src/main/cloud/cloud-pull.ts`, `src/main/cloud/cloud-home.ts`, `src/main/cloud/cloud-pull-draft.ts`, `src/main/cloud/cloud-pull-open.ts`. What Run in cloud needs of a folder, the link that opens claude.ai with a task, the rows of the sessions opened there, and what GitHub has of their branches and pull requests. [The window](#the-window)

- **App IPC.** `src/main/pulls/main-pulls.ts` (`servePulls`, `serveDevOps`, `serveClaudeAccount`, `serveUsage`, `serveErrors`, `serveFeedback`, `serveNeedsYou`, `serveSettings`). Main-process IPC handlers and edge payload checks for pull requests, Azure DevOps and Claude accounts, usage, error banners, feedback, Needs you and Settings. [Azure DevOps](#azure-devops)

- **Surface DSL.** `packages/dsl` (`@moonvane/dsl`). Indentation-based DSL lexer, parser, typed AST, schema validator, patch engine and reply serializer. [Core and features](#core-and-features)

- **Server.** `src/server/`, `bin/moonvane.mjs`. `moonvane --remote-control`: the session host on a server of your own, without Electron, and the [words](reference/server-command.md) that manage it. [Sessions](#sessions)

- **Your server's sessions.** `src/main/server/server-sessions.ts` (`ServerSessions`), `src/main/server/bring-home.ts`. The line to
  a server of your own over SSH, its sessions as the window lists them beside those here, and bringing one home.
  [Sessions](#sessions)

- **Core.** `packages/core` (`@moonvane/core`). The Claude Code session host, `SessionHub`, AG-UI surface broker/feature, Agent SDK bridge, read-only host (one query) and read-only sessions (`readOnlyOptionsFor` in `agent/agent.ts`, `session/read-only-mark.ts`). [Core and features](#core-and-features)

- **MCP servers.** `packages/core/src/agent/mcp.ts`, `session/mcp-controller.ts`. Reads the user's MCP servers from the running query, and tries one again, turns it on or off, or starts its sign-in. It also starts one that was added since the session began. The window gets names, status, errors and tools, never a server's `config`, which can hold keys. [Core and features](#core-and-features)

- **Templates.** `packages/core/src/surfaces/kit.ts`, `packages/core/src/surfaces/feature.ts` (`surface_template`), `src/main/templates/templates.ts`, `src/main/templates/serve-templates.ts` (`serveTemplates`), `src/main/templates/worktree-shelf.ts` (`besideRepository`), `src/main/templates/template-uses.ts` (`TemplateUses`), `src/shared/templates.ts`, `src/renderer/library/`. The surface templates of a project's kit and your own, in the profile's `library`: what a session's prompt lists of them, which of them you keep from Claude (`untoldTemplates`), how many it lists and which first (`templatesTold`, `templatesToldMost`, and when you last used each, in the profile's `template-uses.json`), how Claude gets the source of one of your own, the list of both shelves for the window, and the Library, the view that shows and changes them. [The window](#the-window) Settings › Surfaces (`src/renderer/settings/SurfacesLibrary.tsx`) counts the shelves from `templates:list`, names your own folder from the settings' `libraryFolder`, and shows it in the system's file manager with `settings:open-library` (`MainSettings.openLibraryFolder`), which makes the folder first when there is none.

- **Template drafts.** `src/main/templates/template-drafts.ts`, `src/main/templates/serve-template-drafts.ts` (`serveTemplateDrafts`), `TemplateDraft` in `src/shared/templates.ts`. Templates you are still making, one JSON file each in the profile's `template-drafts`: started from a sentence, written as the surface is drawn, listed for the window, deleted to the trash, and named and saved as a template by the path `surface:save-template` has. One that changes a template you have is saved in that one's place (`writeTemplate` in `packages/core/src/surfaces/kit.ts`). A draft's session (`makes` on a session, `--makes-template`, `TEMPLATE_MAKING_PROMPT` and `template_examples` in `packages/core/src/surfaces`) is where you and Claude make it: main keeps what Claude draws there in the draft.

- **Feature contract.** `packages/core/src/feature.ts`, `packages/core/src/surfaces/feature.ts`, `packages/core/src/claude-code/feature.ts`, `packages/core/src/mcp/local-bridge.ts`. Provider-neutral `ToolGroup`, `SessionFeature` and `beforeTurn` hooks that a feature adds to a session, adapted to Claude Agent SDK in-process MCP servers or served over loopback Streamable HTTP (`LocalMcpBridge`) for non-Claude providers. [Core and features](#core-and-features)

- **Session providers.** `packages/core/src/providers/provider.ts`, `packages/core/src/providers/claude.ts`, `packages/core/src/providers/acp/` (`protocol.ts`, `client.ts`, `translate.ts`), `packages/core/src/providers/antigravity/` (`env.ts`, `folder-settings.ts`, `permissions.ts`, `provider.ts`, `read-only.ts`, `history.ts`), and `ProviderId` / `ProviderCapabilities` in `packages/core/src/protocol.ts`. The seam that lets `SessionHost`, `SessionHub`, the read-only host and History run Claude Code or Antigravity (`agy acp`) behind `SessionAgent` and `CardBroker.decide`, advertising each provider's capabilities on `hello` and keeping Antigravity session records in `~/.moonvane/antigravity-sessions/`. [Core and features](#core-and-features)

## Sessions

`Sessions` (`src/main/sessions/sessions.ts`) keeps the list of sessions: each one's id, folder, state (starting, running or
stopped), exit code and error. It gets `fork` from main, so it has no Electron import and tests can drive it. It owns
the single-parse `HostMsg` seam (`hostMsgOf` in `@moonvane/core/protocol`), drops messages from replaced processes after
a restart, and exposes `send` and `connectTab` so `src/main/main.ts` never attaches raw host message listeners or handles a
session process directly ([decision 0031](decisions/0031-session-host-seam-and-pool-termination.md)).

**Starting.** With the first session main starts the session host: MoonVane once more, without a window
(`startSessionHost` in `src/main/sessions/host-process.ts`), which runs `@moonvane/core`'s pool (`serveSessionHost`).
`SessionPool` (`src/main/sessions/session-pool.ts`) starts each session in it under a run id of its own
([decision 0030](decisions/0030-shared-session-host.md)).

**The socket.** The host listens on a Unix socket in a new folder in the system's temporary one that only
you can open. It takes one MoonVane at a time and stops listening once that is there. It listens again only when that one
said that it leaves for a new build (*Restarting into a new build*, below). Both send lines of JSON
(`packages/core/src/runtime/host-line.ts`), each for the pool, for a session or for a tab of one. The window can't reach
the socket, so main passes on what a tab and its session say. The sign-in goes this way too, never in an argument or a
file. What the host writes to its stdout and stderr goes to MoonVane's log
([decision 2706](decisions/2706-the-session-host-is-a-process-of-its-own.md)).

**On a server.** `moonvane --remote-control serve` (`src/server/remote-control.ts`) is the same host in plain Node, as a
systemd service (`serveOnServer` in `packages/core/src/session/session-host.ts`). It stays with nobody connected, and the
next MoonVane takes over from one that hangs. systemd opens its socket for a user other than the service's, so a
session's commands can't reach it, and the host refuses to run on a socket they can. It keeps its sessions in
`sessions.json` in the service's state folder (`packages/core/src/runtime/kept-sessions.ts`), and starts them again with
the server ([decision 2871](decisions/2871-a-servers-sessions-go-on-with-nobody-there.md)). The `line` word
(`src/server/line.ts`) joins that socket to SSH for MoonVane. The host also says there how it and
its sessions are, once MoonVane hears and at each change. A second socket, guarded the same way,
takes one ask on each line and gives one answer (`packages/core/src/runtime/server-control.ts`,
[decision 2883](decisions/2883-a-servers-command-has-a-socket-of-its-own.md)). The command's
[words](reference/server-command.md) use it (`src/server/words.ts`). A look at one session also gives its last turn and
what it waits for, and an answer to that names the card it is for, so it never lands on a newer one
(`packages/core/src/runtime/server-look.ts`). With no word the command is a full-screen view in plain Node
(`src/server/view/`, [decision 2893](decisions/2893-the-servers-view-is-plain-node.md)): `view.ts` looks every 2 seconds, `terminal.ts`
owns the terminal, `keys.ts` says what a key changes, and `screen.ts` turns that into lines. Until the
server can work it goes through the setup instead (`set-up.ts` and `steps.ts`). A pause, and a session's task until Claude has it,
are in `sessions.json` too, so both hold through a restart. So is `trusted`, what you asked to remember on a trust card there: the host keeps it,
hands it to each session it starts and tells it to those that run
([decision 2934](decisions/2934-a-server-keeps-its-own-trust.md)). A session that the command starts gets its folder from
`src/server/repositories.ts`, and `src/server/clones.ts` puts a repository there and takes one off. `src/server/install.ts` makes the service's user, the program, the service and the sockets,
and `src/server/look-after.ts` has the words for that. The host's Node may be run but not read by the service's user, so
that Linux keeps a session's command out of the host's memory, and the host refuses to run where nothing does
([decision 2889](decisions/2889-the-setup-makes-a-user-and-a-node-nobody-can-look-into.md)).

**A server's limits.** `ServerControl` holds back what a session was started for (`first` in `sessions.json`) until the limits
let it begin (`packages/core/src/runtime/server-limits.ts`, [decision 2926](decisions/2926-a-servers-limits-hold-back-new-sessions.md)).
It looks when a session's state changes, when Claude says how much of the plan is used, and each minute. In the same minute it
pauses the sessions once nobody has looked for too long. `away` in `sessions.json` says that the pause is its own, so the next
look ends it: a MoonVane that connects, an ask on the command's socket, or a phone that opens the page.

**An update of the server.** `update` (`src/server/look-after.ts`) gets the package first, and then waits until no session works.
Meanwhile it asks the host every 3 seconds to `hold` what hasn't begun. Each ask holds for 10 seconds, so a wait that is
stopped leaves nothing held. Root then puts the package in place and starts the service again
([decision 2927](decisions/2927-an-update-waits-for-the-sessions.md)).

**The server's sessions here.** `ServerSessions` (`src/main/server/server-sessions.ts`) runs the system's `ssh` to the
`serverAddress` setting and talks to the host there as to the one here (`HostProcess`). It keeps a list of its own beside
`Sessions`, which never has them: what main does with a session's folder, record or process would act on this computer
([decision 2905](decisions/2905-a-servers-sessions-are-a-list-of-their-own.md)). `serveSessions` joins the two lists for the
window, whose ids for the server's begin with `server-`, and hands a tab or a stop to whichever has the session. What such a
session asks MoonVane for and only one here can have, such as the app pane, gets a no that says so. A line that is cut comes
back by itself, after half a second at first and every 30 seconds in the end. When it is away for 10 seconds the rows say
since when, and what the sessions ask leaves Needs you until it is back. An answer that was still on its way then didn't go,
and a notice says so.

**Run on your server.** The host tells MoonVane which repositories it has, with how its sessions are, and takes the same asks
from it as from the command (`ask` in `host-line.ts`, `asked` in `server-control.ts`). It answers once the new session is in what
it told, so the window has the row when it opens it. `folders:read` names the folder's repository by its place
(`src/shared/place.ts`), and `src/renderer/home/server-start.ts` says from the two whether the folder can go there. When the
server isn't known to have it, `looksFor` asks once more, since you may have cloned it since. An ask that the line is cut under
fails with that it may have been done, and is never sent again. `SPEAKS` stays as it is: an older host sends no
repositories, so the row says that its MoonVane is older.

**Review of a server's session.** The server reads its own folders ([decision 2922](decisions/2922-the-server-reads-its-own-changes.md)).
`reviewsIn` (`src/server/reviews.ts`) runs the `Reviews` and `ReviewPoints` of [Review](#review) in the host, with its
`review-points.json` in the service's state folder. `ServerSessions.reviews` (`src/main/server/server-reviews.ts`) asks them over
the line, as one word of the command (`review` in `server-control.ts`) that names the call, and checks what comes back.
`serveSessions` sends each `review:` channel to the one or the other by the session's id. Your comments are kept here, by the
server, id and folder, until MoonVane quits, and Claude's answers to them are taken in here too (`src/shared/sent-comments.ts`).

**Bring home a server's session.** `own-server:home` has a session there go on here ([decision
2930](decisions/2930-a-servers-session-comes-home-whole.md)). `bringHome` (`src/main/server/bring-home.ts`) finds your
clone among the folders you worked in, and asks for the session over the line with the words `home` and `left`. On the
server `Leaves` (`packages/core/src/runtime/server-home.ts`) has Claude stop, packs it once and hands it over in parts
of a megabyte. `packed` (`src/server/home.ts`) makes the git bundle, and `carry`
(`packages/core/src/conversation/carried.ts`) takes what Claude Code and MoonVane keep of the conversation. Here
`Worktrees.makeFrom` makes the worktree, and before it counts as made `settle` puts the conversation where Claude Code
looks for that folder's, and the session ends there. When one of these fails, all that was made here goes again and the
session stays on the server, which the word `stays` has go on when it was stopped for this. Only a line that is cut at
the very end counts as done. `Sessions.comeHome` then resumes the conversation, with one message of MoonVane's that says
where it is now. It has the `link` the server's row had, by which its unsent messages and its review's drafts are kept.
The chat shows that message as a line (`CameHome.tsx`). The host says with its news that it can do this (`homes`), and an
older one is asked nothing.

**The server's page for your phones.** `phonesHere` (`src/server/phone.ts`) runs the parts of [Phone](#phone) in the
host: the same `PhoneDoor`, `NeedsYou` and lists, fed by what its sessions say (`PhoneSide` in `server-control.ts`).
systemd has the port open from the start and hands it on as a third socket, so a session can't take the port and get
what a phone sends. Only root has Tailscale carry the address there, for `pair`, and the host reads whether it does
([decision 2923](decisions/2923-a-server-serves-its-own-phone-page.md)). `phones.json`, `phone-push.json`,
`phone-messages.json` and `phone-alerts.json` are in the service's state folder. `PhoneDoor` adds `X-MoonVane-Server: 1`
to `401` replies when started with `from: "server"`, so the shared phone page shows server pairing instructions. With a
MoonVane on the line, a phone is told of a session's card once it has waited for a minute. `ServerAlertWatcher`
(`src/server/server-alerts.ts`) checks disk space (`statfsSync`, plus `du -sk` on ended worktrees when free space is
below 5 GB), provider sign-ins (`claudeAccount` and `antigravityAccount` in `src/server/accounts.ts`, combining signed-out
providers into one `server-auth` notice and ignoring unused or uninstalled providers) and systemd restarts (`restarts` in
`src/server/look-after.ts`) every 5 minutes via `PhoneSide.tick` from `ServerControl.eachMinute` while phones are
paired, prepends active `PhoneNotice` rows in `phoneShownOf` (`src/main/phone/phone-list.ts`), notifies at once, and
puts them away on `/api/dismiss` (`src/main/phone/phone-sends.ts`)
([decision 2960](decisions/2960-when-a-server-itself-needs-you.md)). `alerts` (`ServerAlerts` in
`packages/core/src/runtime/server-limits.ts`) and `defaultProvider` (`ProviderId`) in `sessions.json` turn session and
server notifications on or off separately and keep the server's default coding provider. A session
tells its last turn while a phone or the server's view has it open, and `ServerControl.follow` keeps the one from ending
it for the other.

**Settings › Your server.** The page has what the host tells anyway: its sessions (including each session's `provider`),
its default provider (`defaultProvider`), its repositories and since when it runs. For
the rest it asks (`own-server:ask`, `PageAsk` in `server-sessions.ts`, including `provider` to switch the default), and
main lets only those asks through. Who the server
is signed in as (Claude, Antigravity, GitHub and Azure DevOps), its newest version and how often systemd started it again take it seconds (`src/server/about.ts`), so they are
asked when the page opens. A host that doesn't say since when it runs is too old for that, and is asked nothing: it would take
an ask that it can't read for a broken line.

**The server's own view.** The same page shows what `moonvane --remote-control` shows in a terminal on the server
([decision 2920](decisions/2920-settings-shows-the-servers-own-view.md)). It is one more of `Terminals`, under `SERVER_VIEW`
in a session's place, and runs `ssh -t` to the server's address (`viewOf` in `server-sessions.ts`). The page names a word
that Settings has a button for (`own-server:view`, `VIEW_WORDS`), and main makes the command. There is one at a time: a button
ends the one before, but never one that updates the server. The view draws in ten of the 256 colours over SSH, and
`serverTheme` in `src/renderer/terminal/screen.ts` gives those numbers the theme's own, so it follows light and dark.

A server has one MoonVane at a time, so the host tells the one it lets go that another came (`taken` in `host-line.ts`). That
one doesn't come back by itself, or the two would take the server from each other for ever; it does when you go to its window
or the computer wakes.

A session is ready once its host posts `ready` on its session port. A session that exits first
fails the start with the end of its stderr; one that isn't ready within 60 s is stopped, and the start fails saying
so. A session that dies later (including after a pool crash, which ends every co-hosted session and recycles on next start) stays listed as stopped and is shown in an inline error banner. A missing build is an error
that says to run `npm run core:build`. Arguments after a second `--` on the command line go to every spawned session.

**Starting before you send.** At your first key in New session's message box the window asks main to start Claude Code
for the session you are about to start (`session:early`), and `EarlyStarts` (`src/main/sessions/early-start.ts`) spawns one in
the pool as `Sessions` would. It keeps what the process says. The session that Send starts takes the process over in place of
a spawn of its own, and hears all of it. It is only taken for the same folder, arguments, trust and sign-in, and while all
that its start read is the same (`startFingerprint`): else it isn't used. Another mode or model is set on it (`starts-with`), and one you take back
starts a new one, since only a start knows your own default. It ends a minute after you empty the box, so that what you write instead finds it ready, and at once when you leave New session, pick another
folder or a place that has no folder yet, when the page goes, and when MoonVane quits, also when it leaves its sessions to a new build. It also ends when its folder asks for
trust, before any Claude Code runs there, so the card is always the session's
(decisions [2711](decisions/2711-claude-code-starts-as-you-write.md) and
[2788](decisions/2788-an-empty-box-keeps-claude-code-a-minute.md)). Its session host posts `commands` once Claude Code has listed its
slash commands, and main passes them on in `session:early-changed`, where New session's `/` menu gets them. For a session in a new
worktree or at a set time one starts only once a `/` starts a word, to list them, and ends when it has.

**Stopping.** Stop, Archive and the ready timeout ask `SessionPool` to send `{ type: "stop", id }` over the typed pool
control protocol (`PoolMainMsg` and `PoolHostMsg` in `@moonvane/core/protocol`). Inside the host, `attachPoolPort`
(`packages/core/src/runtime/pool.ts`) arms a 3.5 s force-finish timer so a stalled shutdown still closes the session
port and reports `exit`. If a session still ignores `stop` past 5 s (`KILL_MS`), `SessionPool` sends `SIGKILL` to the
pool process and its descendants only when no sibling session is active in that pool; when siblings remain active, it
detaches the hung handle and warns in the log so sibling sessions stay alive
([decision 0031](decisions/0031-session-host-seam-and-pool-termination.md)). On `stop` a session interrupts Claude
Code's turn, but only while one runs, then ends the CLI: a CLI still starting never answers an interrupt.
Quitting stops every session, waits up to 3 s for them to exit, then tells the host to `end`. When
the socket closes without that word, MoonVane crashed, and the host keeps its sessions for the next one (*After a crash*,
below).
The logs note each step. Quitting denies the cards still open and cancels blocking surfaces. On macOS,
closing the window hides it and takes MoonVane out of the Dock; the sessions keep running and the Spark in the menu bar
opens it again ([decision 0070](decisions/0070-closing-leaves-the-menu-bar.md)). Elsewhere, closing quits. Every way to
quit asks first while a session is busy (*Quitting while sessions are busy*, below).

**Resuming.** Each host tells main which Claude Code session it runs. A restart forks the host with
`--resume <id>`, so the conversation goes on, after a crash too, and the window reconnects by itself.

**Read-only sessions.** Started with `--read-only`, a session has Read, Grep and Glob, for a teammate's branch
([decision 0050](decisions/0050-review-is-a-read-only-session.md)). `buildOptions` in core's `agent.ts` then leaves out
the folder's and the user's settings, every other MCP server, MoonVane's own feature and `canUseTool`, so a call it may not
make is refused, never asked. The one tool of MoonVane's it keeps is `suggest_comment` (core's `suggest-comment.ts`,
[decision 0052](decisions/0052-a-review-can-suggest-a-comment.md)): it checks the line and answers, and the window shows
the calls in the conversation as drafts (`useAskedComments`). `SessionHub` refuses `set-mode` and `bash` with the reason, and the host skips the trust
card. The host marks the Claude Code session in `~/.moonvane/read-only/` before it tells main the id, and a `--resume` or
`--fork` of a marked session is read-only without the flag. A session that ended before it had an id has no mark, so
`Sessions` keeps "read-only" itself, saves it in `open-sessions.json` and passes the flag on every start.

**Coordinators.** Started with `--coordinator`, a session plans and watches a repository's other sessions and has none of
Claude Code's tools ([decision 0071](decisions/0071-a-coordinator-is-a-session-without-file-tools.md)). `buildOptions`
gives it no built-in tool, no settings, no memory, no `canUseTool` and only its own MCP server, `moonvane-coordinator`, with a system
prompt of its own (core's `coordinator.ts`) in place of Claude Code's. It has no surfaces, `phase_done` or `work_done`,
asks no folder trust, refuses `set-mode`, and starts on Sonnet at low effort unless `--model` or `--effort` names another. A
resumed one keeps its model. Each of its tools (`list_sessions`, `read_session`, `start_sessions`, `note_word`, `list_words`, `message_session`, `pass_on`, `read_notes`, `write_note`, `ask_user`) posts `coordinate` to main with an `ask` number and waits for the
`coordinated` message with the same number, for at most 10 s; `start_sessions` waits for a person, so it has no limit, and `ask_user` asks main only once the person has answered its card. An error in it reaches Claude as a tool error, so main decides what each
call may do.

With each message Claude gets, yours or a wake, a `UserPromptSubmit` hook asks main for `catch_up`, which is no tool, and
adds the answer to what Claude reads ([decision 1791](decisions/1791-a-coordinator-gets-how-its-sessions-stand.md)): what
`list_sessions` returns then, and the facts no wake has told yet (`Wakes.catchUp`). The chat doesn't show it. When main
can't answer, Claude is told so. Claude Code cuts what a hook adds at 10,000 characters, so main gives at most 9,000: a
list over half of that is left for Claude to ask for, and the facts that don't fit wait for the wake. A message sent into a running turn (Send now) has no such hook, so its facts wait for the
next wake, and the numbers of its pictures for the next message.

`Coordinators` (`src/main/coordinator/coordinator.ts`) keeps one per repository, by `repositoryOf` of the session's folder,
with links followed. Its `start` gives the one there is once it runs (`Sessions.ensureRunning`), or a new one through
`Sessions.start`, in the repository's own folder also when you picked a worktree of it. `answer` tells
a coordinator of its own repository's sessions and refuses every other session that asks. A waiting card goes to it only as
"card", never what the card would run. `Sessions` saves with a coordinator the mode and model its sessions start with,
which a later `start` changes (`setStartsWith`). Where
main asks git about a session, `hasWork` in `sessions.ts` leaves a coordinator out as it does a read-only one: it has no
Review, work-left count or merge forecast, and `DoneChecks` skips it too.

**A coordinator's proposal.** `start_sessions` starts nothing. `Coordinators` checks the call (one proposal at a
time, each session whole and in one of the coordinator's folders), makes a proposal card and sends it to the session's host as
`proposed`, which shows it in the chat and reports it to Needs you as any card. Only the user's own Start goes on, from the
chat or from Needs you: the window sends it to `needsYou.answer`, and main hands an answer with `start` to
`Coordinators.startProposal`, never to a session. A host has no message that starts one. The answer holds a brief per
session and the numbers of the pictures you left out (`leftOut`), and nothing else, so folders, branches and paths are the ones main kept. When a check fails, main sends the card
again with the problem. When it worked, `started` closes the card and the tool returns. Stop closes the card in the host,
`card-closed` drops the proposal in main, and the worktrees already made are taken back.

**A coordinator's pictures.** A coordinator names the pictures of your messages by number in `start_sessions`, and main
puts the picture itself in the session's first message ([decision 2213](decisions/2213-main-keeps-a-coordinators-pictures.md)).
The host of a coordinator sends the images with `sent`. `Pictures` (`src/main/coordinator/pictures.ts`) gives each the
next number, which is never used again, and writes it to `coordinator-pictures` in the profile. `catch_up` tells Claude the
numbers and which message they came with. `Coordinators` refuses a proposal that names a number there isn't, more than
`IMAGE_CAPS.images` for one session or more than fits in one message, and says which there are. The card carries each
picture 96 pixels tall (`images`), since it goes to every window. On Start main reads the files again, and `Sessions`
keeps their paths with the brief until Claude Code has the conversation, so a session that waits in the queue or starts
after a restart gets them too. A file that has gone by then is logged and shown, and the session starts without it. A
phone is told of the proposal, never of its pictures.

**A coordinator's sessions.** `Coordinators.startProposal` starts sessions for a coordinator, each in a new worktree of
the folder its proposal names ([decision 0072](decisions/0072-worktrees-for-a-coordinators-sessions.md)). `Worktrees.make` (`src/main/coordinator/worktrees.ts`) checks every session's folder and branch first, then
makes the branches and worktrees in the profile's `worktrees` folder, one git command at a time. `Worktrees.check` does
the same checks when the coordinator proposes, before there is a card, so it hears that a branch is taken and picks
another name. A branch that is made while the card waits is still found on Start, and the card says so. When one fails,
the coordinator is archived or MoonVane quits meanwhile, it takes back those it made, and no session starts.
While it makes one, a `.<branch>.starting.json` beside it says so. After a crash the next launch finds that and takes
back the branch and worktree before any session starts (`clearUnfinished`). A branch that moved since stays. `Sessions.startFor` then starts each in the mode and on the model kept with the
coordinator. One whose process fails keeps its row, and the others go on. Each session keeps its brief, also in
`open-sessions.json`, and `Sessions` says it each time the session is ready until Claude Code has a conversation for it. So
one whose host failed gets its brief when it is restarted, or on the next launch.

**A coordinator's limits.** `coordinatorSessions` in `settings.json` says how many of a coordinator's sessions run at a time
([decision 0087](decisions/0087-a-coordinators-limits-are-held-in-code.md)). `src/shared/limits.ts` has the shape main gives the
window over `coordinator:limits`. When there are more to start than free places, `Coordinators` puts the rest in the list with `Sessions.queue`: state
`queued`, with the brief and the branch's name, no process, and the coordinator's folder it is for until it has a worktree. `startWaiting`
runs on every change of the sessions and of the setting. It starts the oldest queued ones there is a place for, each in a worktree
made then (`Sessions.startQueued`). A place counts as taken from before its worktree is made. A session that can't have
its worktree keeps its row with the error, and `Sessions.restart` puts it back in the queue. `Wakes.leftQueue` tells the
coordinator either way. `queued` in `open-sessions.json` is the branch, so the queue is there again after a relaunch.

**The 5-hour window.** Each session's host forwards the plan windows it reads as `rate-limits`, beside `spent`.
`CoordinatorLimits` in `src/main/coordinator/limits.ts` keeps the latest reading of the 5-hour one in
`coordinator-limits.json`, by the rule the usage meters go by (`src/shared/plan-window.ts`). While it is at or past
`coordinatorShare`, `Coordinators` finds no free place, so a session you start is queued. `coordinator:raise` is the
only way to lift that before the window resets: it keeps when you pressed Raise for today, which counts until midnight.
While either matters the clock is looked at once a minute. Signing in to Claude with another token, or turning
`claudeLogin` on or off, forgets the reading, and those of the sessions that started before that no longer count.
A window that refused a session is kept too, as `full`, until it resets or a session may work again, also with extra
usage: schedules wait for it.
Each change goes to the window and moves the queue up, and `Wakes.limitsChanged` tells the coordinators with work that
isn't done when no new session may start any more.

**Turns and dollars.** `Coordinators` refuses a `message_session` to a session whose `turns` are at `coordinatorTurns`, and
`Wakes` tells its coordinator once. `main.ts` hands each `spent` to `CoordinatorLimits.spent` for the coordinator it
belongs to (`costs` in `src/shared/limits.ts`), which adds it up by the coordinator's link and local day in
`coordinator-limits.json`. While that is at `coordinatorDollars`, `Coordinators` finds no free place for that coordinator
and `Wakes` holds what it has to say. At midnight, or when you raise the number, both go on. `waitsFor` has what a
queued session waits for, in the one order that main and the window say it in.

`Sessions` keeps which coordinator started a session (`startedBy`) until that coordinator is archived. A session started
from a handoff in the worktree of one, such as the next phase of its plan, gets the same `startedBy` and `startedIn`, and `workLink`,
the `link` of the first one there, which Landing's files go by.
`src/shared/landing.ts` has them as one piece of work: `worksOf` gives the last of each, which takes the place and is in the
overview, and `firstsOf` the first, which has the place in Landing's order.
`open-sessions.json` names it by its place in the list, since ids start again at 1 each launch. `list_sessions` and
`read_session` say `startedByYou` from it and `phase` from the plan it runs (`Plans.view`) and `goesOnIn` when another went on with its work, and each start passes `--started-by-coordinator`, with which the host adds a
paragraph to the system prompt: a coordinator may write to the session, and isn't the person it works for.

**A plan of phases.** A session a coordinator proposes can have `phases`. It then starts with a `plan` (`PlanToRun`), kept in
`open-sessions.json` as long as its brief is. Before its process starts, `Sessions` asks main (`startPlan`), which saves the
plan in the worktree (`SavedPlans.saveIn`) and links the session to the first phase (`Plans.begin`). So a queued one makes its
plan at its turn, and one whose process failed goes on with the same file. The next phases start as in any plan.

**A coordinator in several repositories.** Beside its own folder a coordinator's session has `folders`, one per repository,
and each session it starts for one of those has it as `startedIn`
([decision 0093](decisions/0093-a-coordinator-works-in-several-repositories.md)). `src/shared/folders.ts` reads both for main and the window.

- `Coordinators.addFolder` runs only for the window's `coordinator:add-folder`, for which main opens the folder picker itself.
  It takes the repository's own folder, as `start` does, and refuses one outside git, one the coordinator works in and one
  that has a coordinator. `Coordinators.of` then finds this coordinator from any of its folders, and `KnownFolders` knows them all.

- `list_sessions` gives the folders, and `start_sessions` takes any of them for each session.

- Standing rules, notes and landing orders go to the window with the `folder` they are for, and what the window asks to
  change names it. `Coordinators` and `Landings` refuse a folder the coordinator doesn't work in.

- `Landings` keeps an order per folder and pushes the sessions of the one that `shown.folder` names.

- Words, limits and the day's dollars stay the coordinator's.

- `PerFolder` (`src/renderer/coordinator/PerFolder.tsx`) draws the Rules, Notes and Landing pages' parts once per folder, and
  gives the pages' single keys to the one that had the focus last.

**A session you start in a worktree.** `session:start` with `worktree`, the first message, has `Worktrees.makeFor` make
one worktree the same way ([decision 1601](decisions/1601-a-session-can-start-in-a-worktree-of-its-own.md)). It names the
branch from that message's first line, with a number after it when the name is taken here or on a remote, and gives the picked subfolder's
place in the worktree. `Sessions` then starts an ordinary session there. When the worktree can't be made, nothing starts.
At each start `worktreeOf` says from git's files which of your checkouts a session's worktree is of, and which folder in it. `SessionInfo.worktreeOf` has it
for the row, the title bar and New session's folder, and nothing keeps it. `SessionInfo.place` is the
repository on GitHub or the project in Azure DevOps that this checkout, or any other session's folder, is pushed to
(`placeOfFolder`), or the folder's repository itself when it is on neither. `SessionInfo.repository` is the repository
alone, which is less than the place in Azure DevOps. `Worktrees.startedIn` puts that folder in
place of the worktree in the recent folders, the Dock menu and Settings › Projects, also once the worktree is removed.

Before that, `folders:read` answers New session with what it says of a worktree. `Worktrees.offer` makes the same checks
as `makeFor` without making anything, and lists what `git status --ignored` finds that the worktree wouldn't have, less
what a build makes again. It reads names, never a file's contents. `src/main/coordinator/includes.ts` finds the ignored files that the repository's
`.worktreeinclude` names, and `makeFor` copies them, links left out. Archive notes which of them it dropped, for
`bringBack` to copy again. The window counts which of the sessions beside it are in
a turn or wait for you, as their states change after the read.

**Archiving a session at work.** `SessionViews.asksToArchive` says whether the chat asks first: in a turn, and while a
subagent or a background command that isn't a server works on after one. The window keeps the
answer (`Archiving`, which also says whether it goes to the archive or, by Back to CLI, to a terminal), not main, so a reload of the page forgets one that was to go later. `ArchiveAsk`
(`src/renderer/session/ArchiveAsk.tsx`) calls `session:archive` once the turn is over; the command for a terminal is copied
before that, and only once the window has the focus, which the clipboard asks for. It waits a second first, since main
hears what Claude asks at a turn's end after the chat hears that it ended, and up to 15 seconds after one of those, since
Claude then takes a turn that shows only with its first word.

**An archived session's worktree.** `session:archive` ends the session, then `Worktrees.remove` removes the folder with
`git worktree remove` if MoonVane made it and nothing keeps it
([decision 0091](decisions/0091-an-archived-sessions-worktree-goes.md)). `src/main/coordinator/keeps.ts` looks for what does:
work that isn't committed or pushed, ignored files that are only there, files git was told not to look at, and programs that run in it, from `/proc` or
`lsof`. The window says the answer in the status bar. A removed worktree leaves `.<branch>.json` beside it, which `Worktrees.bringBack` checks it out
from again before anything in History goes on in it. Both wait their turn behind the worktrees that are being made.

**A session whose folder is gone.** `Sessions` asks `Worktrees.isGone` before each start, and `WorkLeft` has
`Sessions.stopGone` stop the running ones before it reads their folders, once one has been gone for two seconds. `SessionInfo.folderGone` then says so, and
`Worktrees.lostFrom` finds what can be put back: the repository of the checkout in `open-sessions.json`, or else the one among the folders you
work or worked in that `worktrees/<repository>-<hash>` names, and the branch from git's own list of worktrees, or by the folder's name once git has
forgotten it. `session:make-folder` calls `Worktrees.makeAgain`, which leaves what `bringBack` reads, and starts
the session again. Claude then hears that what it hadn't committed is most likely lost.
At a launch `Sessions.bringBack` does the same by itself through `makeAgain`, for a session with `clean` in `open-sessions.json`: its folder had nothing
uncommitted when `WorkLeft` last read it, and nothing worked there since; `clean` names the branch to make it on
([decision 2679](decisions/2679-a-launch-makes-a-clean-folder-again.md)). `SessionInfo.folderMaking` keeps the folder from being read until it is there. `SessionInfo.folderBack` says so until Claude has work again, and the
coordinator hears it in the wake of the launch. A session that never ran since the launch has no process to tell its conversation, so the window reads
it with `session:conversation`, and the checklist that was kept with it.

With `--started-by-coordinator` the host also gives the session a tool, `report({ done, left, learned, asks })`, beside `work_done`
(`reportTool` in core's `coordinator.ts`); no other session has it. It runs without a card, as it only tells. A `done`
that says nothing is refused, and so is a subagent's call. The host posts `report`, which main parses with `reportOf` and hands to `Wakes`. A report
marks nothing: `work_done` stays the one way a session says it is done. Main keeps no copy. `read_session` finds the last
report (`lastReport`) in the stored conversation, as it does the last answer: a rewind to before it drops it, and so can
a compact. The chat draws it from the call (`turnParts` in `src/renderer/chat/turn-steps.ts`), at the end of the
turn's answer. `asks` is a question to the user with up to three answers
([decision 2563](decisions/2563-a-session-gives-its-question-with-its-report.md)). It reaches main as `asked`, as a question the reply ends on does, and
`AskedBand` in `src/renderer/chat` puts it over the message box.

The same flag gives the session the hooks of core's `sends.ts`
([decision 0090](decisions/0090-a-coordinators-session-asks-before-it-sends.md)). Before each tool call `PreToolUse` reads whether it
pushes, merges, or sends something to Azure DevOps or GitHub; `shell-commands.ts` takes a command line apart for it. If so,
`CardBroker.askFirst` opens an approval card, and the call waits, whatever the permission mode. After an Allow the
hook answers "ask", and `canUseTool` lets that one call through. `PreSkillShellCommand` refuses such a command while a skill loads.

**Always.** `kindsOf` in core's `cards/kinds.ts` says which kinds of call a tool call is
([decision 2301](decisions/2301-always-covers-one-kind-of-call.md)), and `push-kinds.ts` asks git what a push sends where. `CardBroker` keeps the
kinds the user pressed Always for, and lets a call through when it has every one of the call's.
A pattern such as `gh api *` (`cards/patterns.ts`, [decision 2639](decisions/2639-always-can-cover-a-pattern.md)) is a kind
too: it covers a command line when each command in it starts with a pattern's words or changes nothing. The card offers up to
two (`wider`), the answer names the one picked by its key, and Settings adds and edits them (`putAlways`). `git -C` to
another worktree of the same repository is read as `git` there. The host of a session started with a review skill
(`--review-skill`) reads the skill's `allowed-tools` (`skillRules`) and hands them to `CardBroker` as patterns too
([decision 2719](decisions/2719-a-review-skills-own-rules-hold.md)).
A card that waits already stays, since what it is about can have changed. Claude Code isn't told. `canUseTool` doesn't hear where a call runs or in which mode, so a `PreToolUse` hook (`seeCalls`)
notes both for each call.

Main keeps them in `always.json` by repository, a worktree counted as the repository it was made from, and a folder in it
apart (`allowed-in.ts` in `src/main/settings`, and `always.ts` there, [decision 2325](decisions/2325-always-is-kept-by-repository.md)). A host tells main what the user
pressed Always for, and main sends every running session all that counts in its repository (`AlwaysMsg`), also when one
gets ready and when the user removes one. That list replaces what the session had. The file is encrypted, since a session could
otherwise write itself a permission.

**A coordinator's view.** `src/renderer/coordinator/` draws the strip (`WorksIn.tsx`) and the overview (`Overview.tsx`,
its words in `overview-words.ts`), and wraps the chat (`CoordinatorChat.tsx`). The strip asks main for the branch and the kind of `origin` of each folder (`worksIn` in
`session-folder.ts`, over `session:works-in`). The overview reads only what `SessionViews` holds of every session, so it
starts no turn: `WindowSession` hands it to `SessionView` as the stage's content, in place of `SurfaceStage`. For its counts
`Sessions` adds up each session's `turn` messages (`turns`) and the tokens of its `spent` ones (`tokens`), and keeps when
the coordinator started it (`begunAt`), all in `open-sessions.json`.

`useCoordinatorTab` (`coordinator-tab.ts`) holds which tab of the strip is open, and `LandingPage` (`Landing.tsx`),
`NotesPage` (`Notes.tsx`) and
`RulesPage` (`Rules.tsx`) are the other tabs' pages. The conversation stays mounted under them, hidden and without its keys, and `look` tells main that nobody looks
at it.

`parentsOf` (`src/shared/parents.ts`) says which session another stands under: its coordinator (`startedBy`), or the one it
was started from (`childOf`), which `Sessions` finds by the `link` that a review skill's session and one from a handoff
keep ([decision 2806](decisions/2806-a-session-stands-under-the-one-it-was-started-from.md)). The session of a plan's
newest phase stands for those before it, and keeps the link of what the first was started from. A launch gathers no
session until `Plans` has found which ones run a plan (`plansFound`). `WorkspaceStore` keeps each session in the workspace of the one over it (`gather`
in `src/shared/workspaces.ts`): after each change and at launch, one that stands elsewhere joins it as a tab that isn't
shown, and sessions that don't stand under a coordinator leave its row. Once the one over them is archived, those of an
ordinary session get rows of their own (`release`). The window lists them by the same `parentsOf` (`underParents` in
`src/renderer/window/sessions.ts`). `WorkLeft` reads the branch in such a session's folder, and whether a
remote has it, each time it reads what isn't pushed there (`Sessions.noteBranch`). The window makes the coordinator's
words from its sessions' rows in one function, `coordinatorStatus` (`src/renderer/window/coordinator-rows.ts`).

**A coordinator's words.** `message_session` makes another session work without a card, so main checks each call
([decision 0078](decisions/0078-a-coordinator-acts-only-under-your-word.md)). `Words` (`src/main/coordinator/words.ts`)
keeps in `coordinators.json`, by the coordinator's link, what you typed to it, the words it noted and what it sent.

- What you typed comes from `sent` alone, which the hub posts for nothing but your own messages. `ownPart`
  (`src/shared/copied.ts`) cuts off what home copied from Azure DevOps or GitHub, the line that names the folder you picked, what the
  message quotes in lines that start with `>`, as the user's notes do (`src/renderer/chat/notes.ts`), and the code a
  question about lines carries (core's `asked-lines.ts`).
  `Coordinators.start` tells `Words` which item home names in the message to come, so no quote reaches into its title.

- The files you attached are kept there too, by their full paths. `Words.withPaths` puts such a path right in a proposal's
  briefs, in a message to a session and in why a question is passed on, when only the kind of a space differs: macOS puts
  a narrow no-break space before AM and PM in the name of a screenshot, and the model writes an ordinary one. A path that
  could be two of the files stays as the coordinator wrote it.

- `note_word` finds the quote in one of those messages and keeps it as you typed it. It refuses one that is shorter than
  8 characters, has no letter, begins or ends inside a word or number (`10` of `10%` too), or stands in no message. One
  that names a push, a PR or a merge, such as "open PR", may be shorter, and is widened to its whole sentence, as is one that leaves out a "not", an "if" or the like
  ([decisions 2260](decisions/2260-a-coordinator-passes-on-a-push-you-ask-for.md) and
  [2309](decisions/2309-a-coordinator-has-a-session-do-what-it-cant.md)).

- `message_session` goes on only for a session with this coordinator as its `startedBy`. One that is over (marked done by
  you, or by Claude's word with nothing left to push) takes it only under a word you said after the mark (`doneAt`, or
  `doneByClaude`), never under a standing rule; `Sessions.openAgain` then takes the mark off, and puts it back
  when Claude never gets the message ([decision 1814](decisions/1814-a-session-is-done-again-and-your-word-opens-one.md)). Until Claude has it, what follows needs a word as
  new. When the process took the message with it, the session lists it as `unheard`: the decision loses `opened`, and the
  coordinator's words don't end, so it can be sent again. It needs a good word of this coordinator, a text of at most `MESSAGE_CHARS` and a summary. It then writes the decision, and only then
  calls `Sessions.say`. Nothing in between waits. When the session isn't running the decision is taken out again and the
  tool gets an error.

- `follow` hears each list of sessions. When all of a coordinator's are over, its words end and what you typed goes.
  What you typed after the last of them was seen with something left to push (`Sessions.hadWorkAt`) stays: the push is seen later than it is made.
  A coordinator that was archived is forgotten.

- After a rewind the coordinator's host posts `rewound` with your messages that are still in the conversation, read from
  the stored one, since the chat holds only its newest part. The others go, with the words from them. When you removed a
  turn, `removed` has what you said in it and when it was. An answer you gave the coordinator then is no word either, and
  neither is another message that says the same. Putting the turn back doesn't bring those words back: the coordinator has
  to ask again.

**A question of a coordinator's own.** `ask_user` opens a question card in the coordinator's own host (`CardBroker.ask`),
marked `coordinator`, and returns once you answered it
([decision 0086](decisions/0086-a-coordinator-asks-and-your-answer-is-a-word.md)).

- `Coordinators.heard` keeps each question card a coordinator's host posts. When that card closes with an answer,
  `Words.answered` keeps the answer as a word, with the question it answers (`question`) and when you gave it.

- The tool then asks main with the card's id alone. Main answers with the word's id, what you answered and when, once, and
  only for a card of this coordinator's process that it saw you answer.

- The message's `SaidBy` has `answered`, when you answered, in place of `word`. `list_words`, `rules()` and `decided()` say
  of such a word that it is an answer.

- An answer is in none of your messages, so `rewound` keeps only those you gave before the last message that is left.

**Standing rules.** `Words` also keeps, by the repository's path (`repositoryIn`), the rules you type on a coordinator's Rules
page ([decision 0092](decisions/0092-standing-rules-are-yours-alone.md)). `Coordinators.addRule` and `removeRule` run only for the
window's `coordinator:add-rule` and `coordinator:remove-rule`: `CoordinateCall` has no such call.

- `list_words` returns them as `standingRules`. `message_session` takes a rule's id as its `word`, and every other check
  stays. `Words.good` looks the id up among the rules of the repository the session works in, and says so when it is a
  rule of another one the coordinator works in.

- The decision keeps the rule's text (`rule`), and the message's `SaidBy` has it as `word` with `rule: true`, so both
  read the same once the rule is removed.

- After you took back a message under a rule, `Words.good` refuses that rule for that session.

- `Words.rules` makes what the page shows: the words of this work, and each rule with the times of its uses by any
  coordinator of the repository. Main pushes it with each change of `Words`.

**Passing a question on.** `pass_on` leaves what a session asks in its chat to you, with why and, if it likes, a standing
rule to suggest. `Coordinators` refuses it for a session this coordinator didn't start, one marked done, one that asks
nothing now and one that asks something else than the `question` the call quotes, and holds both texts to one line of at most `RULE_CHARS`. `Sessions.passOn` keeps them on the session (`asked.passedOn`,
and `passedOn` in `open-sessions.json`) for as long as that same question waits. It says nothing to the session and has no way
to `Words`: the rule is a text until you save it. In the window a draft is a copy of that text in `RuleDrafts`
(`src/renderer/coordinator/rule-drafts.ts`, on `SessionViews`), which the page and the conversation both read. `Wakes`
tells the question with the end of the session's turn.

**Notes.** `Notes` (`src/main/coordinator/notes.ts`) keeps what the sessions of a repository learned, a markdown file per
subject in the profile's `coordinator-notes` ([decision 0083](decisions/0083-what-a-session-learned-is-a-note.md)). It
holds nothing in memory: every call reads the files, since you may edit them, and all of it is synchronous, so two writes
don't cross.

- `write_note` is a coordinator's alone. `Coordinators` writes the name of the session with it, which has to be an open one
  of the repository.

- `read_notes` is the one `CoordinateCall` that a session a coordinator started makes too: core's `startedTools` puts it
  beside `report`. `Coordinators` answers it for `startedBy` sessions and coordinators, from the repository of the session's
  own folder.

- The Notes page (`NotesPage` in `src/renderer/coordinator/Notes.tsx`) adds, rewords and removes through
  `coordinator:add-note`, `coordinator:edit-note` and `coordinator:remove-note`; `CoordinateCall` has only the first of
  the three. A note's id is a hash of its line, so a page that is behind never changes another line. Main pushes the notes
  after each write, and the page asks again when the window gets focus, as nothing watches the files.

- `Sessions` asks `beforeBrief` for the list of subjects each time it is about to say a brief, and posts it before that as
  a `context` message with a `SaidBy`. Claude Code answers such a message with an `init` and a `result` of its own. `Agent`
  ends no turn on that result, and holds the session's id back until the brief's turn, since main drops the brief once
  it hears the id. That text starts with `NOTES_LEAD`, by which `history.ts` never names a session after it.

- A file that can't be read is in `unread`, which `read_notes` and that list of subjects name.

**Taking back a message** ([decision 1804](decisions/1804-take-back-asks-about-a-running-turn.md))**.** `Coordinators.takeBack` runs only for the window's `coordinator:take-back`. `CoordinateCall` has
no such call, so no coordinator reaches it. It ends the decision's word and writes that you took it back (`back`)
before anything is said, so a quit at any point leaves something to go on from.

- The message went to the session's host with the decision's id. The host answers `said` with that id when Claude gets it,
  which main keeps with the session's turns so far (`got`).

- Main posts `unsay` with that id and what to say `instead`. The host alone knows whether the message still waits, so it
  decides in one go: it drops a waiting one and answers `withdrawn`, or it queues the other text as any `say`. `told` goes
  from `waits` to `never` or `told` by its answer.

- While the session is in a turn and has the message, `takeBack` without a `turn` changes nothing and answers with `AtWork`,
  so the window asks. With `stop`, `unsay` has `stop` too and `back` has `stopped`: the host interrupts the turn before it
  queues the other text. `AtWork.since` is the session's `activeAt`, which changes when the turn ends, so the window drops
  the question then, and an answer for a turn that is over is asked again.

- On a session's `ready` main sends each `unsay` that still `waits` again, in place of `Wakes`' message to a session you
  started again, which would have it go on. A message Claude hadn't got by then went with the earlier process, so it is
  `never`. Of a decision from before main kept `got`, that isn't known, so its session is told.

- A host that is being stopped hands Claude nothing more (`SessionHub.sayNoMore`), so `said` never names a message that
  only a closing Claude Code got.

- When the coordinator is archived, what a session is still to be told stays until it is, or until the session closes.

- `doneSince` (`src/main/coordinator/take-back.ts`) counts the commits on the session's branch from after `got`, by their
  commit time and along the first parent, and the files not committed. It runs when you press and again when the session
  is told. When git can't be read, `since` is null, and the notice says so.

- `Wakes.tookBack` holds a fact for the coordinator. `heard` is set once the coordinator had a turn on it, and until then each
  `ready` of the coordinator holds it again, so this fact alone outlives a quit.

The window reads every coordinator's decisions through `coordinator:decided`. `Decided.tsx` draws those whose id a turn's
`message_session` results name, so a turn you rewound takes its list with it.

**Landing.** `Landings` (`src/main/coordinator/landing.ts`) keeps the order each coordinator's sessions land in
([decision 0084](decisions/0084-the-order-to-land-in-comes-from-git.md)), and pushes them in it on your press.

- `WorkLeft` calls `look` each time it has read the folders. A few quick commands say where every branch, the branch they
  land on and what isn't committed stand. Only when one of those moved, or a turn ended, does git work out the order again: one
  order at a time in all of MoonVane, stopped after 60 seconds.

- `landing-order.ts` does that with core's `mergeTree` and `onBase` (`packages/core/src/review/diff.ts`), in the object store alone.
  What git answered about two commits is kept for the next order, so one that moved a single branch asks little. Which
  branch is built on which goes by the commits each session made, from the reflogs of its worktree and its branch (`madeIn`),
  so an amended or rebased commit still counts. For one you left out a copy counts too, by its author, time and subject.

- `landing.json` holds the order you set, as the sessions' links by the coordinator's link. The window reads the order over
  `coordinator:landing` and moves a session over `coordinator:move`. `landing-words.ts` in the renderer writes what a row says.

- `left-out.json` holds the sessions you unticked there, by the same links, which the window changes over
  `coordinator:leave-out` ([decision 2428](decisions/2428-you-untick-what-stays-out-of-landing.md)). Such a row has `leftOut`,
  keeps its place and is compared with those that go, but none of those with it, nor with what is built on it. `leftOf` and `wayOutOf` in
  `src/shared/landing.ts` say that nothing of it is to be sent, so no other place counts it as waiting.

- `Landings.push` is the only way to a push ([decision 0088](decisions/0088-moonvane-pushes-on-your-press.md)), and only the
  window's `coordinator:push` calls it, with what stood on the page. It checks each session and works the order out again,
  refuses when anything differs, then has `pushBranch` (`landing-push.ts`) push one commit after the other. `landed.json`
  (`LandedFile`) keeps what went, where to and when. What `origin` has is read from its branches as last fetched.
  `shown.leaves` names the sessions a press leaves out: you unticked them, their work isn't committed, or it is built on
  such work.

- `Landings.commit` commits what one session left, when the window asks over `coordinator:commit`. `commitAll`
  (`landing-commit.ts`) first checks that the branch and the number of files are what the row had and that no merge
  conflict is open, and runs no hooks. `SessionInfo.finished` tells the page that Claude's work is over and only files that
  aren't committed keep the session from being done. Such a session holds no place in the queue (`openOf`).

- `landing-pulls.ts` is its way to GitHub and Azure DevOps ([decision 2266](decisions/2266-landing-opens-pull-requests-on-github-too.md)).
  It tells by the address on which host `origin` is, whether your sign-in may open pull requests there and which of yours are
  open, as the last read has them, and opens a draft after the push. `briefIn` (`coordinator.ts`) takes its description from the
  session's stored conversation. After each read of a host main calls `Landings.pullsChanged` for it, which asks how those it
  opened there ended. With each new order `Landings` notes on each session where its work is on its way out
  (`SessionInfo.wayOut`, from `wayOutOf` in `src/shared/landing.ts`), also on one that goes on in its worktree. The sidebar, the
  coordinator's turn and the strip over the session all say what it has, so no two places can differ.

**Wakes.** `Wakes` (`src/main/coordinator/wakes.ts`) tells a coordinator what happened in the sessions it started
([decision 0077](decisions/0077-moonvane-wakes-a-coordinator-with-facts.md)). It hears each `HostMsg` after `Sessions` and
Needs you, and each process that ended, and holds a fact for:

- a turn that ended: the first 500 characters of Claude's last answer in that turn, read
  from the stored conversation;

- a turn in which Claude called `work_done`: also how the work was checked (`checkedIn`) and what isn't pushed or
  committed (`workLeftIn`);

- a report: what is done, left and learned, each cut at 500 characters;

- a card or a blocking screen that opened: its line from `summaryOf`, and for a question card the questions and options;

- your answer to one, and for a question what you picked. A card you answer before the wake that would tell of it wakes
  nobody, and neither does your answer to an approval: both go with the next wake (`aside`);

- a message you sent the session, but not the one a session starts with from a handoff you didn't edit, which MoonVane writes;

- its process that ended, or Claude Code in it: the error, how many turns it had run, its branch and how many files aren't
  committed;

- you starting such a session again. That wakes nobody: it goes with the next wake (`aside`), which the
  turn the session then has brings. The window reads from it when you did;

- what the merge forecast found (`Wakes.compared`, after each one): a pair of its sessions once, one of them with a session
  of yours, or with the branch it lands on, and the files. It is held when it is new or in other files, and dropped when it
  is gone as the wake goes. No other fact pushes it out. The wake's `SaidBy` then has this fact in place of the first;

- all its sessions being done, with everything committed and nothing running or waiting: how many branches aren't pushed. It is
  held once, after a session had work, and dropped when it no longer holds as the wake goes;

- a queued session that started, or that couldn't, with why;

- a session that reached Turns per session, and the 5-hour window reaching the share past which none starts;

- in a plan of phases, what the end of a turn ended (`Plans.afterPhase`): which phase, and whether the next one starts by
  itself, waits for you, or there is none. When it starts by itself that turn wakes nobody (`aside`), and neither does the
  next phase's session as it starts (`Wakes.phaseStarted`). A plan that stopped wakes it, once, with why, from what the plan
  has in Needs you (`Wakes.plansWait`; at a launch that wakes nobody), and is dropped once you went on with it. All sessions aren't done while a phase is left;

- a branch you pushed from Landing (`Wakes.pushed`), which wakes nobody either. The session itself gets a `context`
  message (`Sessions.tellPushed`), which starts no turn. It is sent again at each start until the host answers `told`;

- what you took back (`Wakes.tookBack`);

- MoonVane having opened again, and each session that was cut off (below).

An approval's fact carries the tool's name and nothing of what it would run, and your answer to one only "allowed" or
"denied". The facts go 60 s after the first, in one `say` by `moonvane`, one line per fact with the time first and the
session as a `session:<link>` link. They wait longer while the coordinator isn't running or has stopped, its turn runs,
its last wake hasn't had its turn or a card of its own waits, so at most one wake is on its way. The host posts `said` when Claude gets
it; when the process ends before that, the facts are held again. A wake lists at most 50 facts. Beyond that its last line
counts the turn ends a later one of the same session replaced, then the oldest other facts. Facts live in memory, so a
quit drops those not told, except what you took back. A new kind of fact is one more
call of `Wakes`' `#note`.

A fact that went with a message of yours counts as heard once that turn ends, and wakes nobody any more. The next wake
lists it again, since the window reads there what came of an earlier turn. When the turn fails, or you rewind, it is news
as before. Right after MoonVane opened nothing goes with your message, as the wake that says so is about to come.

The wake's `SaidBy` has `wake`: its first fact as the window says it, when that happened, how many more there are and when
the wake was sent.
`said.jsonl` keeps it, so the window reads when a coordinator was last woken, and by what, from the conversation, also
after a restart. How often is `Sessions`' count of its `said` messages (`wakes`, in `open-sessions.json`), since the window
has only the newest part of a long conversation. What came of a turn for a session that waited for you, the window reads
from the later wakes' text (`thenYou` in `src/renderer/chat/then.ts`): both sides take the words of those facts from
`src/shared/facts.ts`. The end of a turn on a wake doesn't turn the Dock icon to done, unless you wrote into that turn.

`Sessions` starts no other kind of session in a teammate's worktree. Each start, restart, launch, reopen and handoff goes
through its `spawn`, which refuses one that isn't read-only in a folder `AzureDevOps.isTeammates` knows, and says why.

**Restarting into a new build.** When you quit so that the sessions go on (`leave`, the fourth answer to `QuitAsk`), main
stops none of them. `SessionPool.leave` tells each host, and main writes where the hosts listen to `left-hosts.json`
(`LeftHosts`, `left-hosts.ts`).

- The host closes the window's tabs, listens again and keeps what its sessions say. It waits 10 minutes for the next
  MoonVane, then stops them and ends. One that doesn't let go within 1.5 seconds is left out of the file, so its sessions
  come back as cut off. `SoFar` (`packages/core/src/runtime/so-far.ts`) knows what of all they said still
  holds: the open cards and surfaces, the turn, what runs beside it.

- The next launch reads the file before it brings sessions back (`LeftHosts.come`). Each host answers with a `hello`: its
  sessions, and `SPEAKS`, the version of what the two say to each other. `Sessions` starts from what still holds, as if it
  had heard it all along (`repeating`, so nothing counts or alerts twice). Then the host sends what it kept. When `SPEAKS`
  differs, the new build tells the host to `end`, which stops its sessions: they come back as cut off. So raise `SPEAKS`
  when an older host couldn't read a message, or the window what an older session says.

- New sessions start in the new build's own host. `Moves` (`moves.ts`) moves the others one at a time, each once it has
  had no turn, no command that ends by itself and nothing that waits for you for 2 seconds: `Sessions.move` stops it in the
  old host and starts it in the new one with `--resume`, and with the effort picked in its menu (`--effort`), which Claude
  Code doesn't keep. What the window wrote to it meanwhile goes in after that, also when that start fails and you start it
  again. A server that Claude left running ends with the move, and Claude is told which. A coordinator hears of no stop. An
  answer in the outbox and a message that waits hold a move up too. The old host ends with its last session.

- `SessionInfo.wentOn` is on a session until it has moved, with how MoonVane closed (`quit` or `crash`), and its chat says so under Working. A message that waited for
  the end of its turn waits on, and doesn't become a draft (`goes` in `waiting-messages.json`). A quit for a new build
  waits up to 8 seconds for a session that is on its way.

- What Claude asks MoonVane meanwhile waits, such as `phase_done`, and the time main has to answer starts when the new
  one is there (`MainClock`). What the old one was asked and hadn't answered is asked again when nothing can have come of it
  yet: `phase_done`, and a coordinator's proposal that you haven't started, which keeps its card. Any other call fails, and says that some of
  it may be done.

- A host that doesn't answer within 3 seconds is stuck: the launch ends it and all under it, and its sessions come back as
  cut off.

- A coordinator with such sessions is told in its wake at the launch that they went on, not that MoonVane was closed.

**After a crash.** A force quit is one too. The host then does as after a quit for a new build: it keeps its sessions for 10
minutes, and the next launch goes on with them ([decision 2786](decisions/2786-sessions-go-on-after-a-crash.md)).

- Main can't write where the hosts are as it crashes, so `LeftHosts.keep` has `left-hosts.json` right each time a session
  starts or ends. An ordinary quit deletes the file (`forget`), but
  not before it was read: the sessions of the last run are then the next launch's.

- Once a launch has gone on with sessions, it writes the file again only after a minute. When it crashes before that, the
  next launch finds no host and stops them, so a session that makes MoonVane crash does so twice at most.

- Every exit of MoonVane's own says `end`, also `app.exit` and a quit whose stop took too long (Electron's `quit` event).

- If the host dies too, or is stuck, Claude Code finishes the command it is in before it sees that nobody listens. So main
  keeps the host and every process a session says it `started` in `session-processes.json` (`LeftRunning`). The next launch
  ends those that still run and that it doesn't go on with, with what runs under them, before a session comes back
  ([decision 2658](decisions/2658-a-launch-ends-what-a-crash-left.md)).

**After a quit.** At a launch each coordinator with a session that isn't done gets one wake, once every session has started or
failed (`Wakes.opened`, [decision 0089](decisions/0089-a-cut-session-goes-on-only-under-your-rule.md)).

- `open-sessions.json` has `cut` on each session that Claude is in a turn in, or that no coordinator has a part in and
  still runs something beside its turns (`cutBeside` when only that was cut off). `Sessions` has it saved as either starts
  and ends, so it is right after a crash too. `WorkspaceStore.freezeForQuit` writes the file one last
  time with `quitAt`. Every other write has that null, so a launch that reads null follows a crash.

- `cut` stays until Claude has work in the session again or you rewind it. `SessionInfo` has it as `quit` or `crash`, by
  whether the file had a `quitAt`. The window says so in the row, and `withCut` (`src/renderer/session/cut-turn.ts`) in the
  turn, since Claude Code stores that one as stopped by you, or as done after a crash. `Wakes` asks
  `Sessions.wasCut`, and core's `lastCalls` for the tool called last in the stored conversation.

- A coordinator has `cut` too. Its own `ask_user` or `start_sessions` that the last turn left `open` was a card that
  closed with MoonVane (`#lostCards`): after a crash it has no result, and after a quit an error. Its wake says what the card asked, and the coordinator puts it up again. It gets this wake without a session too.

- A session that couldn't start again is in the wake too, with its error.

- The wake's `SaidBy` has when MoonVane was quit as `closedAt`, and the window makes the words from that, so
  "yesterday" is right on the day it is read.

- Main sends no session on. The coordinator does so with `message_session`, which `Words.good` checks as it does any other.

**Quitting while sessions are busy.** `QuitAsk` (`src/main/app/quit-ask.ts`) decides on each `before-quit` whether
`QuitSequence` may go on. While `Alerts.atWork` has sessions it asks in the window (`quit:changed`, `QuitView.tsx`), and a
second quit while it asks goes ahead, so a window that doesn't answer can't keep the app open. When you let them finish, it
quits once none is busy, and none still starts that a message of yours waits for, and that has held for a moment. Where
closing the window quits, its `close` asks `mayQuit` first, since a closed window can't ask. `NeedsYou.takeBackAllowed` then takes back the held answers that
would start work, and the others are sent as before. With *Quit, they go on* (`leave`) all of them are sent, and the
sessions are left to the next MoonVane.

**Messages that wait.** Only the window has the messages that wait for a turn to end, so `src/renderer/session/unsent.ts` has
main keep them in `waiting-messages.json` (`WaitingMessages`), by the session's link. The next launch gives them to the
message box as a draft, which is kept the same way until you send or delete it. In a session that ran on through a
restart into a new build, what you had sent still goes in at the end of the turn. A review has no box, so its questions
wait among its lines again, `held` so that no turn's end sends them. The first message of a session that is still
starting is kept too, and joins those in its chat once the session has read its folder's settings
(`SessionClient.settled`). All of them wait there until Claude Code is ready (`started`), so they also outlive a start
that fails or a trust card you haven't answered: the session host would only hold them, and lose them.
Meanwhile the row, the Dock icon and a phone show the session at work (`Alerts.beginning`). The file is frozen as MoonVane quits: stopping a
session ends its turn, and the window would then send what waited to a session that is about to go.

**When a coordinator or its session stops.** A host that lives on says so with `failed`, before the `idle` that ends the
turn: the error, after how many requests, and with `gone` that Claude Code itself ended. `Sessions` then sets `stoppedAt`
and `error` on the session, as it does when the process exits. For an error without `gone` it does so for a coordinator
only, since any other session just goes on with your next message; a coordinator's next turn, or a rewind, clears it again.

- While a coordinator has a `stoppedAt`, `Wakes` holds its facts, up to the 50 a wake carries, and those of a wake it
  didn't get to answer. The first wake after you started it again begins with when and why it stopped and when you started
  it. The host drops a wake that was still waiting there, since main has it.

- A coordinator's session that you start again gets one `say` from `Wakes`, with label `restart`, on its first `ready`: when
  it was stopped and started, and to check what was left uncommitted. One without a conversation yet gets its brief instead.

- The `SaidBy` of either has `again`, so the chat's older turns say what stopped them, also after a restart.

- Only you start a session again. No tool of a coordinator's starts, restarts or stops one, and main refuses any other
  call a coordinator's host makes.

In the window, `useStopped` (`src/renderer/session/SessionChat.tsx`) puts what main says of the end into any session's chat,
a coordinator's too: a turn that still ran is cut there, no card waits, and Start it again and the message box both call
`SessionViews.startAgain`, which restarts the process and sends what you wrote.

**A session's link.** Session ids start again at 1 each launch, so a coordinator never gets one. `Sessions` gives each
session eight random hex digits as it is first listed, its link, and `open-sessions.json` keeps them. The tools,
the wakes and the links in the coordinator's answers name a session by them, and the window finds it by
`SessionInfo.link`. In a coordinator's chat `session-links.ts` (`src/renderer/chat/`) turns such a link into a button, and a
list with lines that begin with one into rows with the sessions' rings. In the newest turn, once all are done, each such row
ends in where that session's work is on its way out (`WayOutLine.tsx`). Any other chat drops the address.

**A coordinator's chat between turns.** `CoordinatorChat.tsx` follows Needs you's queue for the cards of the coordinator's
sessions and gives the chat three things: how its newest turn stands while none runs (`rest`), what each turn decided without you
(`did`, drawn by `Decided.tsx`, an opened older turn's too), and what MoonVane draws under the newest one (`under`). The
last is `UnderTurn.tsx`: the actions for what waits, for a question in a session's chat and for a session that stopped,
what you do next and Open Landing or Go to Pull requests once all are done (`allDone` in `overview-words.ts`), or else the caption, which a turn that decided something
doesn't have. It says instead what became of a rule you made of a question.

**What MoonVane says.** `Sessions.say` posts a `say` with the text and who it is by, and `SessionHub.say` starts a turn on
it as the user's own message would, but tells main of no `sent`
([decision 0073](decisions/0073-moonvane-can-say-something-to-a-session.md)). It waits until no turn or `! <cmd>` runs.
Claude gets it under a line that names who wrote it and quotes your `word` when it went under one, with `client_composed`, so nothing in it runs as a command or
attaches a file. Core's `said.ts` keeps who wrote it by message id in `~/.moonvane/said.jsonl`, and `history.ts` reads
that back when the session is opened again. Main sends five kinds: the briefs of a coordinator's sessions, a
coordinator's wakes, what a coordinator writes to a session, whose `SaidBy` has your `word` or when you `answered`, that such a message no longer
stands, whose `SaidBy` has when you took it back (`takenBack`), and one message to a coordinator's session that you started
again.

**Review sessions.** `pulls.review` asks for the read-only session of a teammate's pull request. `Sessions.review` gives
the one it has, or lists a new one at once and starts it when `AzureDevOps.review`'s checkout has put the branch in the
pull request's worktree. The session keeps the pull request it is for. With Settings › Accounts' code reading off for the
repository there is none, and turning it off stops the ones that run. Their worktrees stay when the pull request leaves
the inbox, until the session is archived.

**Your own pull request's session.** Opening your own pull request starts nothing. Start with Claude, ⌘↵ in the palette and
a fix ask `pulls.own` for the one session that works on it
([decision 0054](decisions/0054-your-own-pull-request-is-one-session.md)). `Sessions.own` gives it or starts it as
`Sessions.review` does, but as an ordinary session, in the fix worktree `AzureDevOps.own` checks out. A session already in
that folder becomes the pull request's. The window draws the pull request over the session's chat (`OwnPull`), and a fix is
a message to the session, of a reviewer's thread or of a failed build. A reviewer's new comment, which the sync finds
for Needs you, makes the session's row need you too, and picking that row opens the pull request on it.

**A review's life.** After each sync `Sessions.noteEnds` asks `AzureDevOps.endOf` about every review whose pull request the inbox no longer
has: completed, abandoned, or open and no longer asking you. A sync that couldn't read the organization, or only your
teams, doesn't count, and neither does an answer that failed; the next sync asks again. The window archives an ended
review once Claude is idle, since only it knows of drafts: one with drafts that never went out stays until you discard them
(`src/renderer/pulls/ended.ts`). The session of your own pull request never goes by itself. Its row and view say
how it ended and what it never pushed (`AzureDevOps.unpushed` reads that from the clone, since the branch may be gone). How it ended is kept in `pull-ends.json`, where History reads it. The next sync removes
the worktree.

A review knows Claude's first read from the start, without reading again. Once its host is ready, and again as the inbox
changes, `Sessions.tellFirstReads` sends the read as a `context` message to each review that has no conversation yet. The
host appends it to the conversation without asking for an answer, so it costs no turn, and its first line, the pull
request's id and title, names the session in History. `history:reopen` of a conversation from a pull request's worktree
goes through the same `Sessions.review`, so it is read-only and still one per pull request; `history:continue` refuses it.

A push reaches the review too. The session keeps the commit its conversation knows, and as the inbox changes
`Sessions.tellPushes` asks `AzureDevOps.branchNews`, once per sync, for each running review whose pull request's branch
has moved. That checks the push out in the worktree first, then has Claude read it (*Read a push* below), and the session
gets the read as a `context` message, which the chat shows. The host answers `told` once a Claude Code that runs has it;
only then does the session know the commit, so a restart before that tells of the push again. Until you open the session
(`session:look`), it keeps the push for its row, across launches. A push that can't be fetched is told of at the next
sync; one Claude couldn't read says so. A conversation History brings back is only told that the code may have changed.

**Bringing sessions back.** `WorkspaceStore` (`src/main/windows/workspace-store.ts`) keeps the open sessions in `open-sessions.json`:
folder, Claude Code session, mode, model, a name the user gave, whether it is marked done, whether it is read-only and
the pull request it reviews or works on, with the commit it knows and a push you haven't opened. The file is replaced in
one rename on every change, one write at a time, until `freezeForQuit` notes the quit and freezes persistence before
the sessions stop. At launch `WorkspaceStore.restore` starts every saved session in one batch (`Sessions.bringBack`),
applies the saved workspace layout and writes the file at most once so intermediate single-row layouts never overwrite
disk. It resolves once they are listed, not once they run. Sessions that fail are one inline error banner once all have started or failed: `launchBanner`
(`src/main/windows/launch-failures.ts`) counts them and hands the window each by its name, why and error id. The launch folder (`--dir` or
`MOONVANE_DIR`) gets a session too, unless one is coming back there.

**Workspaces.** Each sidebar row is a workspace: a tree of splits whose leaves are panes, each pane a stack of
session tabs (`src/shared/workspaces.ts`, [decision 0026](decisions/0026-workspaces.md)). `WorkspaceStore`
(`src/main/windows/workspace-store.ts`) owns the live list in main: the window asks to move a session, show a tab or set a divider,
and the store applies it, notifies the window and writes `open-sessions.json`. A new session gets a row of
its own; one that leaves takes its pane with it when it was the pane's last, and the split gives way to the other
side. Session ids start again at 1 each launch, so `open-sessions.json` names a workspace's sessions by their place
in the same file's list, written in the same rename; a launch maps each place to the id the session came back under.

**Order.** Main keeps the workspaces in the order you made. The window sorts what it shows
(`src/renderer/window/row-order.ts`), and groups them by repository and branch (`blocks.ts` beside it), by choices kept in its own storage, and holds the rows still while you reach for
one. Pinned rows come first and those that need you next; a pin is a number on the workspace, its place among the pinned
(`workspace:pin`), saved with the layout. `workspace:order` puts the rows in
another order, and the pinned ones' pins with them. A plan's next phase shares the pin of the phases
before it, whose rows are hidden.

**Groups.** `WorkspaceStore` also has your groups, an id and a name each, in your order
([decision 2811](decisions/2811-your-groups-stand-over-the-projects.md)). A workspace has the id of the one it is in, which it
shares with a plan's phases as it does a pin. Main sends the groups before the workspaces (`groups:changed`), so a row never names
one the window doesn't know. `src/renderer/window/groups.ts` asks for what you do with them, and `blocks.ts` puts them over the rest.

**Activity.** `Sessions` notes on each session when a turn in it last started or ended (`activeAt`), and `open-sessions.json`
keeps that across launches.

**Names.** A session's row is named after its task: main reads its Claude Code title, summary or first prompt
(core's `sessionTitle`) once the host names the session, and again after each turn. A session that goes on with a
conversation is named when it is ready, since its host names it only at the next turn (`SessionNames`,
`src/main/sessions/session-names.ts`). A name the user gave wins.

**Work left.** `WorkLeft` (`src/main/sessions/work-left.ts`) reads the files not committed and the commits not pushed in
each session's folder, once for sessions that share one, and `Sessions.noteWorkLeft` puts them on the list for the row.
It reads when a session is ready, when a turn ends, when a window comes to the front, and every 10 s while the main
window is in front. It never fetches: a commit counts as pushed when a remote-tracking branch has it, or, in MoonVane's
clones, a pull request's branch or target as it was fetched. A folder with no remote has no commits to push, which `noRemote` says to a coordinator. Read-only sessions are left out,
and a folder git can't read is logged once and shown as `?`.

The commits left are counted again only once a branch, `HEAD` or the repository's settings changed since the last read
(`folderReads`). So a folder where nothing moved costs two git starts, three with files not committed. A session's start
is 20 to 28 in all and a turn's 6 to 12, which `tests/smoke/git-reads.smoke.test.ts` holds.

`gitStatus` goes by a copy of the folder's index (`withKeptIndex`, `packages/core/src/review/kept-index.ts`), which git
refreshes once each time the index has changed: one more start then. Without it, git would read every file that is as new
as the index again at each look, as all are in a new worktree, since MoonVane's status takes no lock to note what it found
([decision 2792](decisions/2792-status-reads-by-a-copy-of-the-index.md)).

**One git for one question.** Starting a process blocks the main process for a few milliseconds, and your messages and
Claude's words pass through it. So what is asked of a folder at the same moment is one git process, shared by all who
ask (`sharedRead`, `packages/core/src/review/shared-read.ts`): `gitStatus`, `snapshot`, and `refsOf`
(`packages/core/src/review/refs.ts`), which reads where every branch is and what is checked out. The branch the work lands on,
whether a branch is pushed and the commit of `HEAD` are worked out from those refs, and not asked for one by one. An
answer is never older than the question: a read under way isn't joined, since the folder can have changed after it began.
Those who ask meanwhile start one of their own
([decision 2677](decisions/2677-a-shared-git-read-begins-after-you-ask.md)).

**Which git.** Core's `git` (`packages/core/src/review/git.ts`) starts the `git` first on the `PATH`. On a Mac where
that is Apple's `/usr/bin/git`, a launcher that looks up the real one at every start, `gitProgram`
(`packages/core/src/review/git-program.ts`) asks `xcrun --find git` once and starts that one: it takes a third of the
CPU. It asks again when that git is gone, as after an update of Xcode, and starts `git` when xcrun finds none.

The same poll reads the folder's branch, and `Sessions.noteBranch` keeps it as `workBranch`, unless it is the
repository's default one. Where only read-only sessions and coordinators are, it reads nothing but the branch, and
`Sessions.noteWorkBranch` keeps it for the grouped list.

**One folder, several sessions.** `WorkLeft` reads the branch of a folder that sessions share behind other windows too
while they work side by side. When it changed, `Sessions.noteBranch` puts `switched` on each
session but the one that did it, tells their Claude at once with a `context` message, and takes it off at the next turn's
start, or once the branch is back, also when no session shares the folder any more. `FolderEditors` (`src/main/sessions/editors.ts`) reads the sessions' transcripts, subagents' too, for who did it
(a `git` or `gh` command that switches) and for who edited which file, which `Reviews` puts on each file as `editors`.
Nothing of it is saved. The number after a name that two sessions have is `sameName`, which `Sessions.list` gives.

**Marking itself done.** Claude calls core's `work_done` tool, which it has without a tool search, when everything you asked for is finished, and the host posts
`work-done`. `Sessions` keeps that word until the host posts `work`: Claude itself got something to do, which a `! <cmd>`
isn't. Each time `WorkLeft` has read the folders,
`Sessions.markFinished` marks a session done when its turn is over, no card of it waits, and its folder has nothing left
to commit or push, so a push you make later still marks it. For a session a coordinator started, commits that aren't pushed
don't count, nor for one that goes on in its worktree ([decision 0084](decisions/0084-the-order-to-land-in-comes-from-git.md)). The mark carries its time as `doneByClaude`, and the next
`work` takes it off ([decision 0063](decisions/0063-a-session-marks-itself-done.md)).
A merged pull request counts as that word too ([decision 2928](decisions/2928-a-merged-pull-request-marks-its-session-done.md)). After each read of a host
`SessionMerges` (`src/main/pulls/session-merges.ts`) looks which of your open pull requests come from the sessions' branches,
keeps them in `session-merges.json`, and asks the host how one ended once the list no longer has it. `Sessions.list` has the
merge as `merged`, for the row and the strip.
A session a coordinator started keeps through that work, and across launches, that it was done (`wasDone`,
`src/main/sessions/done-again.ts`), and `markFinished` marks it done again, with `doneAgain`, when a turn has ended by
itself, nothing runs beside it and it asks nothing in its chat. A turn that failed or that you stopped (the host posts
`interrupted`) and a newest `report` of something left don't count. Once it was told that you took a message back, it waits for
you.

**Since you looked.** The page tells main which session it shows while it has the focus (`session:look`), and `Looked`
(`src/main/sessions/looked.ts`) takes that session and the active tab of each other pane of its workspace as looked at.
When one has been looked at for 3 s and no longer is, `Reviews.lookedAway` keeps its folder as a tree, as it does at a
turn's start. Each time a session ends a turn, `Reviews.sinceLooked` counts the lines added and removed since then for
every session in that folder you aren't looking at, and `Sessions.noteSinceLooked` puts them on the list for the row with the turns ended and when the count began, which the sidebar's head reads
([decision 0066](decisions/0066-looked-at-a-session.md)). Nothing of it is saved.

**What a coordinator decided since you looked.** `Looked` also tells `Sessions.noteLookedAt` when you looked at a
session, or at MoonVane's quit at the one still shown. For a coordinator `open-sessions.json` keeps that time, and
`Sessions.countDecided` counts the decisions `Words` has after it that you didn't take back (`Words.decidedSince`), when a tool call of a
coordinator's is answered and on each change of the list or of the words. The count and the time of the last one are `decided` on the
list, for Needs you's quiet row (`src/renderer/needs-you/Quiet.tsx`) and the coordinator's own chat: `Alerts` never reads it. Look shows the
session, whose chat opens the newest turn that holds a decision it counts, once those are read, and scrolls to the turn's
list.

**Would conflict.** Each time a session ends a turn, when one joins or leaves a repository, and when a branch has moved since
the last time (`Forecasts.look`, each time `WorkLeft` reads the folders), `Forecasts` (`src/main/sessions/forecast.ts`) keeps every checkout
of its repository that has a writable session as a tree and asks git, pair by pair, whether they would merge
(`mergeConflicts` in `packages/core/src/review/diff.ts`: `git merge-tree --write-tree` on two commits made of the trees, on
the merge base of the checkouts' `HEAD`s). `Sessions.noteWouldConflict` puts the other session, the files and that merge
base on the list for both rows, without the files Review calls generated
([decision 0068](decisions/0068-forecast-merges-between-sessions.md)). Each checkout is also asked against the branch
its work lands on as last fetched (`landsOn`: the one you chose for its branch, else the one `origin/HEAD` names, else origin's `main` or `master`, else a local one), unless
its `HEAD` already holds that commit; the row then gets the branch and, when the commit there from which the first file
conflicts names one, the pull request (`conflictsSince`, [decision 2059](decisions/2059-the-pull-request-a-conflict-came-with.md)). MoonVane doesn't fetch for this, and turns that end before a repository's forecast
has started share that one. `LandsOnFile` (`src/main/sessions/lands-on.ts`) keeps what you chose by repository and branch
([decision 2101](decisions/2101-you-say-where-a-branch-lands.md)), and `Sessions.noteLandsOn` puts it on the list with
the branches to choose from. After each forecast `Forecasts` calls `Wakes.compared`, which tells the coordinators. No ref, index or working file changes, and
nothing it finds is saved.

**How a done session was checked.** `DoneChecks` (`src/main/sessions/done-checks.ts`) reads a done session's transcript,
when it is marked and again after each turn it ends while done, and `Sessions.noteChecked` puts the answer on the list
for the row. `checkedOf` (`src/main/plans/phase-checks.ts`) says whether a test run started after the last edit that went
through, and how it ended; only the session's own edit tools and Bash calls count, not a subagent's. The file of the plan it
runs doesn't count, since a phase ticks its boxes there after its tests, and what a command wrote doesn't show. The answer isn't
saved: a launch reads each done session again. A transcript that can't be read is logged, and the row says only Done.
The Phase done card and a handoff tell how the last test run ended by the same rule (`lastTestRun`): it failed when its
own count has failures, whatever its exit code, and passed only when that count says so.

**Folders main accepts.** Main starts a session, runs a plan or reads a folder's settings only in a folder it handed
the page itself (`KnownFolders` in `src/main/app/shell.ts`): one from the folder picker, a dropped folder, a recent folder,
one from History or a session's own. A session's folder stays accepted after the session is archived if main accepted it
while the session was open, so a plan you're writing can still be saved; a teammate's pull request's doesn't. Any other
path is refused, even one that exists, so a compromised page can't point Claude at an arbitrary folder.

**Turns.** `SessionHub` writes when a turn started and how it ended (done, stopped or an error) on the user's message
that asked for it (`TURN_FLAG` in `@moonvane/core/protocol`), so every tab, a rewind and a window opened later read the
same. A turn you stopped says so, also when Claude Code quits on the stop.
When Claude Code goes on by itself, the last turn runs again and the time it lay still isn't counted. A resumed
session's turns get theirs from the times in Claude Code's transcript (`toUIMessages` in core's `history.ts`); one
without times gets none.

**What came before a compact.** Claude Code goes on from a summary once it has compacted a conversation, and the SDK's
reader starts there too. `wholeConversation` in core's `whole-conversation.ts` reads the rest from the transcript, one
compact at a time, and has the SDK link it ([decision 2205](decisions/2205-what-came-before-a-compact-is-read-from-the-transcript.md)).
The summary reaches the chat as a message of the session's own (`COMPACT_FLAG`), so nothing that looks for your messages
finds it. When the transcript can't be read, the chat shows what came since the compact and says why the rest is missing.

**A compact in an open chat.** `Agent` passes on what Claude Code says of a compact (`onCompact` in core's `agent.ts`), in
order with the turn's chunks, and `SessionHub` puts it in the chat as a session opened again has it (`addCompact` in
`transcript.ts`): the summary has the id it has in the transcript, so it never stands there twice. While it runs, the
turn's `TurnInfo` says so (`compacting`). Claude Code ends a `/compact` that failed or that you stopped as a turn that is
done; `Agent` ends it as those turns do, so everything that follows a turn hears of it
([decision 2232](decisions/2232-an-open-chat-shows-a-compact-as-a-reopened-one-does.md)).

**Subagents after a resume.** A session that goes on with a stored conversation gets back the subagents it ran, from the
transcripts Claude Code keeps of them (`storedSubagents` in core's `stored-subagents.ts`). It replays them through the
same `SubagentTracker` a live agent goes through, so steps, names and who started whom read the same. All of them have
ended: with an answer, with an error, or stopped when the session closed while they worked. It reads
the files itself, since the SDK's reader leaves out what came before a compact. The new Claude Code's tracker starts with them, so an agent Claude resumes keeps its earlier steps.

**Rewind.** Rewind to here cuts the chat to just before that message. The host finds the cut in Claude Code's transcript
(`rewindPoint` in core's `history.ts`), ends the running Claude Code and starts another in its place, on a copy of the
session up to the cut, or on a fresh one before the first message, and tells main which, so a restart goes on there. Model, effort, mode and the folder's trust answer
carry over; running subagents end. The surfaces that were open just before the message open again as they were then:
`SurfaceBroker` keeps a checkpoint of them for each message you send. One that waited for an answer no longer blocks
Claude; your answer goes as a message. The checkpoints live in memory, so a rewind to a message from before the
session was resumed opens none. What the surfaces before the cut last showed and your answers on
them go in the new session's surface log, so a revision still has them after a restart; History doesn't list them again.
The whole conversation stays in History under the old
session's id. A rewind that can't happen says why in the chat.

Before that, the window asks main what changed in the folder since the message (`review:since-message`), and asks you
which of those files go back too ([decision 2457](decisions/2457-a-rewind-asks-which-files-go-back.md)). The host says
`begins` with the message's id each time Claude begins on one or goes on with it, and `idle` when it is done; main keeps
the folder at both, as a git tree, in `src/main/sessions/turn-files.ts`. A file that changed while Claude did nothing
there, or that another session edited, starts without a tick. `copied` gives the messages' ids in the copy that the
session goes on in. The files go back first (`review:put-back`), as the window read them or not at all, and then the
conversation is rewound, and the line it leaves in the chat names them. When nothing changed, or main has no tree from then, it is rewound at once and the files stay.

**Remove a turn.** The window's `remove-turn` takes one turn out of the conversation, and the turns after it stay
([decision 2392](decisions/2392-a-turn-is-cut-from-a-copy.md)). `withoutTurn` in core's `without-turn.ts` copies the
session with the Agent SDK, takes the turn's entries out of the copy's transcript and links the rest over the gap. A turn
is what the chat shows as one: from its message to the next one that began a turn. With it go a later report on something
it started in the background, and Claude's answer to that. It then reads the copy as Claude Code does, and when anything
else changed, or the turn is in the summary of a compact, it deletes the copy and the chat says why; the session runs on
as it was. Otherwise the session goes on with the copy the way it does after a rewind. The subagents the turn started go,
and so does what Claude noted in it on the checklist. A surface it opened is again as it was before the turn, unless a
later turn opened it again; one that wasn't there goes.

Where the turn was stands a message with `REMOVED_FLAG`, until something is said after it. As long as it is there,
`put-back` has the session go on with the conversation it had, from the host's memory: a restart takes that away, and the
whole conversation is then in History only. A session that was a copy without a turn of its own gets another copy, since
main would start it afresh otherwise.

### Sessions on a schedule

What you schedule is in `schedules.json`, encrypted, and `Scheduler` (`src/main/schedule/schedules.ts`) starts it
([decision 2434](decisions/2434-a-scheduled-run-asks-before-it-sends.md)). The page sends the message, the folders, the mode, the model and the time
with `schedules:add`. `checkSchedule` in `main-sessions.ts` checks the folders as for any start, and names the mode that
counts now. `trustAskOf` (`src/main/schedule/trust.ts`) then reads the folder's settings by core's rules (`trustedAlready`): with
something to ask it answers what they would load and keeps nothing, and the page asks (`TrustFirst.tsx`) and sends it
again with `trusted`, the fingerprint you said yes to or `false`. A run passes a yes as `--trusted-before`. In a new
worktree it does while there is nothing left to ask about the folder, remembered ones included, and the worktree loads
nothing more than the folder (`trustedIn`, `loadsNothingMore`). It passes a `false` as `--user-settings`, with which the host loads your user settings and
doesn't ask. Forget ends a yes (`Scheduler.forgetTrust`)
([decision 2808](decisions/2808-schedule-asks-for-trust-first.md)). Once the sessions are back after a launch, main looks every 20 s which ones are due. A time that passed while
MoonVane was closed or the computer slept is due as well, and `nextOf` then counts from now, so it runs once.

`startScheduled` makes a new worktree when you asked for one and calls `Sessions.startScheduled`. That is a session like any
other, with the message as its `firstMessage`, the message's first line as its name, which its host also gives Claude Code (`--title`) for its history, and the schedule's id as `schedule`.
Once it is listed, `putAwayRuns` archives the schedule's runs before it, and the schedule counts them as `earlier`
([decision 2790](decisions/2790-a-schedules-runs-are-named-after-it.md)). Each start of it passes `--scheduled`, with which
the host asks before the session sends something, as for a coordinator's. `Sessions.scheduleGoes` says whether a run
isn't over: Claude works in it or waits on a card, something it started still runs (but for a server), a quit or a crash
cut either off, or Claude hasn't got its message. A time that comes until then is skipped, and the schedule keeps which as
`skipped`, for its row ([decision 2772](decisions/2772-a-scheduled-time-waits-for-the-limit-or-is-skipped.md)). While the plan's 5-hour or 7-day limit is
full (`CoordinatorLimits.fullUntil`), nothing starts and what is due stays due, so it runs once when the limit opens;
`limitOpens` tells the page when. `goes` tells it which schedules have a run that isn't over (`followRuns`, called when the
sessions or their cards change), so that Run now is off in their menus. None starts while *Quit when it is done*
waits: it is due at the next launch.

A run whose folder is gone, or whose worktree can't be made, has no session. A banner says why, the schedule keeps it as `error`, and one
for a single time stays, so you can run it again. So does one for a single time that MoonVane closed on as it started. Once the session is listed it is the run, also when its process fails:
its row says why, and it gets its message with a Restart or at the next launch.

### The session port

The page talks to a session over a `MessageChannelMain` port, not a socket. The page asks with `moonvane.connect(id)`;
main checks that the request comes from the window's top frame on the page's origin, posts one end of a new channel
to the host as a `tab` and the other to the page, and keeps neither. Both ends carry `SessionHub`'s JSON messages
(chat turns, cards and AG-UI surface events), so the session needs no loopback HTTP port. A reloaded page asks for a
new port; the tab leaves when the page's end closes.

### Why main is a tab

`SessionHub` (`packages/core/src/session/hub.ts`) calls each connected port a tab and counts open tabs. When the last
tab has been gone for 30 s, the host settles `tab-lost`: open approvals and questions are denied and waiting surfaces
are cancelled. Main holds a port to every host for as long as the host lives, so a hidden window, a minimised one or a
page reload never ends the user's open cards or blocking surfaces.

## The window

**The page.** The window loads `app://kladler/`, a standard, secure scheme that main serves from the renderer build
(`dist/renderer`): `index.html` and `/assets/<name>` only, under `PAGE_CSP` (`frame-src 'self' drawing: example:`, with no
loopback iframe exemptions). MoonVane's renderer draws the chrome (title bar, sidebar, status bar), the chat, native DSL
surfaces (`SurfaceRenderer`, `SurfaceStage` and `ChatLog`-anchored inline surfaces), Needs you, Review, the PR views,
History, the palette and the sheets. Inside each session `SessionView` (`src/renderer/session/SessionView.tsx`) draws
the session view, with `ChatColumn` and `SurfaceStage`.

A surface doesn't call the bridge itself. What it asks of the app, saving a template and hearing that a drawing ended,
comes through `SurfaceHostContext` (`src/renderer/surface/host.ts`), which `main.tsx` fills in. Without it, a surface
that needs the app fails instead of missing the answer.

What several views use has a home of its own in `src/renderer`: `parts/` holds components (`Avatar`, `TypeIcon`,
`ImageView`, `SendFrame`, a failed build's log), `code/` the code colouring and the field a cursor moves in, `list/` the
grouped lists, `places/` the one place that shows, `find/` the find box and its marks, `help/` the ? on a view's parts, and `review/` the diffs. Small helpers without a folder, such as
`clock.ts` and `keys.ts`, stand beside `main.tsx`. The views `surface`,
`devops` and `pulls` never import each other, and what is shared imports no view
([decision 1873](decisions/1873-views-stay-behind-boundaries.md)); `tests/build/import-boundary.test.ts` checks both.

The window keeps one session view per session, all in one React tree. `SessionBoxes` (`src/renderer/session/SessionBoxes.tsx`)
gives each a box in the page, in the order they were first shown, and never moves one. A view is drawn the first time its
session is shown and then stays, hidden, so switching preserves surface UI state and drafts; a hidden view's hotkeys and
alerts are off. One that can't be drawn leaves the others standing, and says so in its box (`ErrorBoundary`). A review session's box
holds the review of its pull request instead.

`WindowSession` fills a view with its chat, or a coordinator's. It is drawn again only for news of its own session:
`SessionViews`, which holds each session's client and what its connection says, keeps a session's entry the same object
while main lists it unchanged. What a view asks of the window (go somewhere, go on with a past session, write a handoff) is
one object, `SessionActs`, which `App` hands to every view in one ref.

Where the window is, its *route*, is one module's to know, `src/renderer/window/route.ts`: the view that shows, and
where you are in each, which stays while another view shows. A row, a key, ⌘K, a notification and the launch all go
somewhere with its `go`; what `go` isn't told is as you left it. `App` keeps nothing else about which view shows, and
`Window`, with the sidebar, the title bar and the keys, takes the route and `go` rather than a prop for each way in. A
view gets its own place and what changes it (`at` and `onAt`), and nothing else about where the window is. What a sync or a sign-out takes away closes from `closes.ts`, also behind
another view.

Back and Forward are `src/renderer/window/trail.ts`. It watches what the window shows rather than who asked for it, and
keeps a short list of *stops*: a view and what is open in it, never what you wrote there, so going back takes nothing
away. A place that is gone is passed over, and what the app opens by itself is no step. Main hears the mouse's side
buttons (`before-mouse-event`), stops Chromium from going back in the page by itself, and sends `window:side-button`
([decision 2703](decisions/2703-back-and-forward.md)).

A link between a pull request and a work item (`src/renderer/linked.tsx`) goes there with `go` too, and leaves the way
back in the place it goes to (`from`, made by `came-from.ts`). It holds the place it was followed from with that one's own
way back, so Esc retraces each link. Going to Pull requests or DevOps any other way clears it. Esc back to a pull
request names it in the route (`returned`): only then its review starts where you left it (`pulls/left.tsx`). An item
opened over another keeps the address of the link that opened it (`link`), which gets the focus on the way back.

A link written in a description or a discussion is untrusted text. `src/renderer/written.tsx` parses its address once
(`targetOf`), and takes only `https://dev.azure.com` or the older `https://<organization>.visualstudio.com`, an
organization the sign-in reaches, in upper or lower case, and a work item's or a pull request's own path, or
`https://github.com` with a pull request's path, which opens when the inbox has it by its owner, repository and number. An issue's path there opens when Work has the issue,
or as the pull request with that number. Any other
address goes to the browser, as every link did. `App` asks main for the organizations after each sync that worked
(`SignedIn`). A view says what its texts are written on with `WrittenOn`; a
text outside one, such as a cloud session's, and one you are about to send have links to the browser only.

A bare number in such a text (`#12`, `!12`) becomes an address first, and then goes the same way (`WrittenNumber`,
`addressOf` in `src/renderer/window/came-from.ts`). `referencesIn` finds it, in Markdown through
`src/renderer/chat/number-refs.ts`. In a text on GitHub it is of that repository; in Azure DevOps `#` is an item of the
organization, and `!` a pull request of it only when the inbox has that one, since its address names a repository. A
number whose place can't be told stays text, as every number in Claude's own chat does.

An address of one comment or file in a pull request (`discussionId`, or `_a=files` with `path`; on GitHub only a
comment's, which can be a reply's) carries that as a
`LinkPlace`: a thread's number, digits only, or a path, which is only ever compared with the paths the pull request
changes. It stays in the route (`place` in `PullsAt`) until you pick another row or go elsewhere.
`src/renderer/pulls/linked-place.tsx` says in the panel what it is, with the threads read over `moonvane.pulls.threads`,
which starts no session. Going on hands it to the review as what it is asked to show (`Asked`), also to one already open.

Settings and the Tour take the sidebar's place too, and the route keeps where each goes back to (`back`). What is behind
them stays mounted in a hidden `Activity`, so it is as you left it and hears no keys. Either can stand over the other;
`behindOf` is the view under both. The Tour (`src/renderer/tour/`) loads when it opens: `features/` is the list, as plain
data that [`reference/features.md`](reference/features.md) is compared with, and `open-place.ts` takes you from a feature
to its view.

Once the window stands, `noticing.ts` loads beside it and listens to its keys and clicks, before the app hears them. `uses.ts` has each
feature's keys and controls, and a command or a row of Settings counts for the feature that claims it in `features/`. A key counts only when the
app acted on it. The page hands main the feature's id the first time and nothing else; `TourMarksFile` takes only what an id
can be, adds the day and keeps it in `tour.json`. With the setting `tourMarks` off nobody listens and there is no file. The
Tour's own keys don't count, and the example is a page of its own whose bridge has the marks off.

Of a session the route says what stands over its chat (its Review tab, or your own pull request), a coordinator's page,
and what to do on the way in, `land`: put the caret in the message box, go to what was decided, or have the review show
what was asked. The view does that itself, once it has drawn what it needs (`src/renderer/chat/arrival.ts` in a chat),
and says so with `landed`; what you press before then drops it. All of it closes when another session or view shows, but
that you were in Review: the next session that has a Review tab opens there too (`shownOf` leaves it out for one that
has none). Main hears which session you look at from one place, `look`.

Views the window doesn't show at first paint load on first use through React's `lazy`, and `scripts/bundle-budget.ts`
holds the largest chunk to its budget ([decision 0021](decisions/0021-performance-budgets.md)).
History, Pull requests, Work, Settings and Review are read ahead, while the window is idle after launch (`read` in
`src/renderer/lazy-view.tsx`), since React holds back a view it first had to wait for.
A started session's first message (`SessionViews.sendFirst`) waits until the window's list shows the session running:
main sends that list before it answers the start, but a busy machine can deliver the answer first.

**Native DSL surfaces.** Claude opens, patches and closes interactive views over AG-UI using `@moonvane/dsl`
([DSL surfaces](reference/dsl-surfaces.md), [decision 0033](decisions/0033-agui-dsl-surfaces.md)). Stage and pane
surfaces open beside the chat in `SurfaceStage`, and are Claude's default for any answer that can be shown
([decision 0051](decisions/0051-show-answers-by-default.md)); inline surfaces anchor inside `ChatLog` and collapse into expandable
answered pills once resolved. `SessionHub` appends surface snapshots and outcomes to
`~/.moonvane/surfaces/<sessionId>.jsonl` so inspecting History replays past surfaces natively, and a resumed session
opens those that were open when it ended, as they last were. One that waited no longer blocks Claude; your answer goes
as a message. A
surface can name feeds, such as `git.status`, that the session host reads on a timer and pushes into its data without a
turn for Claude ([decision 0045](decisions/0045-surface-feeds.md)). For `azdo.prChecks` it asks main, which answers from
the PR inbox. `process.task` shows the background tasks Claude Code reports to the session host.

**Templates.** A template is one whole surface in a `.kdl` file. A project's are in its kit, `.moonvane/surfaces/` in the
session's folder, and are read only when you trust that folder. Your own are in `library` in the profile, and every
session is told of them, after the project's ([decision 2793](decisions/2793-your-own-templates-are-in-the-profile.md)).
Main starts each session host with the folder (`--own-templates`) and with the templates you keep from Claude
(`--untold-template`, from `untoldTemplates`). Claude reads a project's template as a file of its folder. It gets one of
your own from `surface_template`, a tool of MoonVane's own that returns one `.kdl` file of that folder by its name, so
the profile stays outside what a session may read or change without asking.

Settings says which templates a prompt lists, and main turns that into the host's flags (`templateArgs`).
`templatesTold` is `chosen` (all but `untoldTemplates`), `all` (no `--untold-template`) or `none`
(`--templates-most 0`, which lists no template and gives Claude no `surface_template`; a kit's tokens and macros are
still listed). `templatesToldMost` is the most a prompt lists for both shelves (`--templates-most`). Where there are
more, the ones you used last get the room: `templates:used` records a use in `template-uses.json`, by the file's path
and outside the template's file, and main names the used ones to the host, the last used first (`--used-template`).
`offerToSaveTemplate` adds one sentence to the prompt (`--offer-save-template`)
([decision 2816](decisions/2816-a-templates-last-use-is-kept-in-the-profile.md)).

The window gets the shelves from main (`templates:list`, `listShelves`): your own, and the kit of each folder Claude
Code worked in, as Settings › Projects has them (`MainSettings.projectFolders`). Main reads a kit only where
`trustedFolders` has the fingerprint the folder's settings have now, for the folder or for it and its worktrees
(`remembersTrust`); any other kit lists as not trusted, with none of its files read
([decision 2795](decisions/2795-the-window-lists-a-kit-only-where-trust-is-remembered.md)). A template that MoonVane
saves or moves to a project can make that kit, which changes the fingerprint. `keepingTrust` then has the trust that held
right before hold on: it works out the new fingerprint before the write, so anything else that changed still asks
([decision 2933](decisions/2933-trust-holds-over-the-first-template-moonvane-saves.md)). A template with an error is
listed with what is wrong and where. `serveTemplates` watches the folders of the shelves it last listed and sends
`templates:changed` when their files change, also outside MoonVane, 100 ms after the first of a run of changes.

A session in a worktree MoonVane made asks with its folder, and gets the worktree's own shelf beside the projects'
(`Shelves.worktree`, `worktree-shelf.ts`). Each of the two folders is read by its own trust: the worktree's settings, as
they are now, have to be the ones remembered for its repository, and every call that reads or changes a template there
checks the same. The shelf says which templates the repository's folder has the same, by their content, which are only behind it, by what
git says the branch changed ([decision 2943](decisions/2943-a-template-the-branch-left-alone-isnt-its-own.md)), and which branch is checked out; `serveTemplates` watches the worktree's `HEAD` for that. Your use of a template there and your choice of
what Claude is told are kept by the repository's real path (`kept-by.ts`), as a session in the worktree is started with them
([decision 2941](decisions/2941-a-worktrees-templates-are-read-by-its-own-trust.md)).

The window changes a template through main too (`templates:rename`, `describe`, `duplicate`, `move`, `delete`, `tell`,
`used`),
and core's `kit.ts` does the work on the files. No change writes over a file: a new one is made with `wx` and a taken
name gets a number, a rename or a move writes the new file before the old one goes, and a delete moves the file to the
system's trash, which only main can do ([decision 2801](decisions/2801-no-change-to-a-template-writes-over-a-file.md)).
`surface:save-template` takes a name, what the template is for and a shelf, and without them still saves as before.
The Library (`src/renderer/library/`) is the view over these calls. It draws a template with the window's own surface
renderer, from the example data the file starts with (`# $data:`, which `printedData` of `@moonvane/dsl` reads). A
project's shelf comes with the text of its `macros.kdl` (`macrosSource`, core's `listKit`) while that file has no error,
and the window turns the macros a template uses into primitives with it before it draws, as a session's host does. A
macro is drawn the same way: alone in a surface, each param with its own name as its value. A
`sandbox` in a template or a macro is code, and never runs there: the Library's surface host says that it is only looked through
(`browsing`), and `SandboxNode` then shows the drawing as one that isn't allowed to run, with the setting on or off.

**Template drafts.** A template that is still being made is a template draft: a JSON file in the profile's
`template-drafts`, named by an id main gives it, with what you first asked for and the source of the surface drawn so
far ([decision 2880](decisions/2880-a-template-draft-is-a-file-in-the-profile.md)). The folder is no shelf.
`listShelves` and the session host read `library` and a project's kit and nothing else, so no session is told of a
draft and nothing starts from one. The window starts, lists, reads, writes and deletes drafts through main
(`template-drafts:*`, `serveTemplateDrafts`), which takes only a draft's id, never a path, and reads nothing through a
link. A draft's source is text to main: listing parses it for its title and its first error, and nothing in it runs, a
`sandbox` included. `template-drafts:save` hands the source to the same function that answers `surface:save-template`,
with a name and a shelf, and removes the draft's file only after the template is written. Main sends
`template-drafts:changed` after each of these, and after a shelf's files changed; it doesn't watch the drafts' folder. The Library's Drafts shelf lists them
(`src/renderer/library/Drafts.tsx`), and the view for making a template shows one (`src/renderer/library/make/`).
The session that makes a draft shows it on its stage: `WindowSession` gives the `SessionView` a `MakeStage` for it
(`src/renderer/library/make/MakeStage.tsx`), which has the same bench as the view. A drawing of Claude's that can't be
written to the draft's file goes to the log, and its why is listed with the draft (`unkept`), which both say.

A draft can also be a change to a template you have
([decision 2932](decisions/2932-a-change-to-a-template-is-a-draft-that-knows-it.md)). `template-drafts:edit` gives the
one draft of a template, which holds the template's whole file, and keeps the file's path and what it held (`of`).
`serveTemplates` has that draft go on with its template when it renames, describes or moves that (`followTemplate`). `template-drafts:save-over` checks the source with the macros the template may use, puts what the
file held in the trash through a copy in the profile, writes the file and removes the draft; a file that no longer holds
what the draft was made from stays, and the window gets what it holds. Trust is `serveTemplates`' to check, each time
(`dirOf`). The first message of such a draft's talk has the template's source in it (`beginTalk`), and what Claude draws
keeps the draft's `# template:` and `# when:` lines (`keepDrawn`), which the host doesn't print. *Edit* in
the Library and on the stage's Templates tab opens the view for making a template on that draft
(`src/renderer/library/make/change.tsx`), which draws it with its kit's macros (`macros` of `template-drafts:list`). A
draft in which nothing was changed yet (`untouched`) is on no shelf. A session reads a surface with the macros of its own
folder, so one in another folder than the template's project gets the source with its macros turned into primitives
(`sourceIn`). Once Claude draws, in whatever folder, the draft has its macros written out.

A draft is made in a session ([decision 2890](decisions/2890-a-session-that-makes-a-template-draws-its-draft.md)).
`template-drafts:talk` answers with the session that makes a draft: the open one, else one that goes on with the
draft's talk, else a new one in a folder main handed out, whose first message is what you asked for. Start over makes a
draft with nothing asked in it, whose session starts without a message: main keeps the first one you send there as what
you asked for, and drops a draft still blank when its session is archived or none could begin
([decision 2948](decisions/2948-a-draft-can-begin-blank-in-its-session.md)). Main keeps the
draft's id with that session (`makes`, in `open-sessions.json` too) and starts its host with `--makes-template` each
time. The host then adds `TEMPLATE_MAKING_PROMPT` to Claude's prompt and gives it one more tool, `template_examples`.
The draft is one surface: the first that Claude itself opens without waiting for a reply, or at a later start the
one main names (`--draft-surface`, `draftArgs`; a session server keeps the flag as the host last said it, `argsAfter`),
for as long as the conversation has that surface. Each time it opens or is patched, the host sends main its source,
which holds the data it shows (`template-draft`), and when Claude names the data to try the draft with, its name for
that data and the other sets (`template-examples`);
for any other surface the tool's answer tells Claude that it isn't kept. Main checks both messages where they enter,
and writes them into the draft's file in turn with the window's changes (`heardMaking` in
`src/main/sessions/main-sessions.ts`), with the folder and the Claude Code session of the talk, so the draft's session
can be had again after it was archived: by `template-drafts:talk`, and by History's Reopen of that Claude Code session
(`draftOfTalk`). A host that runs since an earlier MoonVane says its last draft and example data again (`SoFar`), and
after a rewind the host hands the draft on as its surface is then. What is said again with nothing new leaves the
draft's file as it is. The first set to try a draft with is the data in its source, so the file keeps only the name
Claude gave that, beside the other sets. When
the draft is saved or deleted, main takes it from the session and tells the host (`template-draft-gone`), and the
tools' answers then tell Claude that nothing more is kept.

You can change a draft's source in the window too
([decision 2944](decisions/2944-your-change-to-a-drafts-source-reaches-its-session.md)). `template-drafts:write` writes the file, and main hands the same
text to the draft's session (`template-draft-edited`, `Sessions.draftEdited`), which puts it on the draft's surface
(`takeEdit`, `SurfaceBroker.rewrite`), so Claude goes on from it and not from what it drew last. A session gets it
at each start as well, once its stage is back, when you wrote it after the session last drew (`mine` in the file). Claude hears of the change with your next message, from a
`UserPromptSubmit` hook; what it draws on the draft before it knows is refused, with the source as it is now. Each
change has an id, which the host's next `template-draft` carries: main keeps no draft the host drew without your last
change (`isOldDraft` in `src/main/sessions/sessions.ts`).

**Context meter.** Claude Code says how full a session's context is, and after its first answer how large the model's
window is. Before that answer it can name a larger one, so `AgentStatus` keeps to the window from before a rewind, and
after a restart to the one in `~/.moonvane/model-windows.json` (`packages/core/src/session/model-windows.ts`), which
holds each model's as last said after an answer.

**Checklist.** Claude keeps the session's checklist and says which choices it made for the user with two tools of
MoonVane's own, `checklist` and `note_choice` (`packages/core/src/session/checklist.ts`,
[decision 2160](decisions/2160-claude-keeps-the-checklist-with-moonvanes-tools.md)). The server is always loaded,
since behind tool search Claude never looks them up, and a call from a subagent is refused. `SessionHub` holds each
under the message Claude had read last when it said it, sends all of it as `checklist`, and writes it at each change to
`~/.moonvane/checklists/<sessionId>.json` (`packages/core/src/session/checklist-store.ts`), which only the user can read. A
resumed or copied session goes on with what was kept, a rewind takes away what was said after the message, and
`/clear` starts an empty one. A coordinator and a read-only session have neither tool. When a turn ends, however it does, nothing is under
way any more. `src/renderer/chat/noted.ts` decides in which turn each part stands. Claude Code's own task list isn't
shown: it starts over in a copy and after a rewind.

**Isolation.** Every window has `contextIsolation`, `sandbox` and no Node; the preload (`src/preload/preload.cts`) exposes a
typed bridge, and main answers each channel only for the frame and page it belongs to. Top-level navigation stays on
the page's scheme and host. `http(s)` links and `window.open` go to the system browser, and the Claude app's `claude:`
links to that app, only within 5 s of a click, Enter or Space, one link per press, so a surface can't open tabs by
itself. A link of any other scheme isn't opened, and main logs it. Every window shows the OS's own menu for text,
links and images (`src/main/windows/context-menu.ts` decides its items; main shows it): Cut, Copy, Paste and Select all, spelling
suggestions, Open link, Copy link and Copy image. Open link takes the same path as a link the page opens, but a menu
click is the ask, so it needs no earlier press. Send feedback cancels `contextmenu` on its screenshot, so a right-click
doesn't interrupt marking. A right-click in a drawing with code offers only what changes the drawing. Every web permission is denied except copying text from MoonVane's own pages.
A drawing with code runs in a frame on the `drawing:` scheme, which main answers (`serveDrawingRequest`) with the page its
address holds, under a policy of its own. Each drawing has its own host, and so its own origin and process.
Nothing in a drawing reaches the clipboard: the frame's first script takes the old ways to copy away, main ends a drawing
that makes a frame, where a page could find them again, and Trusted Types refuse a `javascript:` address, which would run
before that.
A drawing makes no sound: its policy lets no sound or video in, and the frame's first script takes the ways that need no
address. When it starts to go to another address, main tells the page which (`did-start-navigation`, since
`will-frame-navigate` isn't told of an address that the window's own policy refuses first), and the page takes the frame away.
Chromium lets no drawing take the keyboard by itself (`focus-without-user-activation`, a rule it has but hasn't switched
on, so the window's `enableBlinkFeatures` does), nor scroll the stage around it (`vertical-scroll`, one of Chromium's
`ExperimentalPolicies`, switched on the same way). That stops Chromium from following Tab in a drawing too, so the frame says
where the focus went and the page scrolls there, only while a press or a key there still counts. `DrawingGuard` in `src/main/app/drawing-guard.ts` looks at what each
drawing's process uses once a second while there is one, ends a process that runs away and tells the page (`drawing:ended`).
Work on the graphics process, which the whole window shares, shows in no drawing's numbers. So the frame's first script keeps
canvases in the drawing's own process and leaves WebGL out, and while a drawing works main asks the preload how fast the
window's frames come (`drawing:ask-frames`): after 10 slow seconds the drawing that worked the most is ended.

The Tour's example is the app's own build in a frame, on made-up data, and gets the same wall
([decision 1750](decisions/1750-the-tour-plays-the-app-in-a-sealed-frame.md)). Main serves `example.html` and the built
assets on the `example:` scheme (`serveExampleRequest`) under `EXAMPLE_CSP`, which names only that scheme, lets only the
window's page frame it, and as a `sandbox` refuses it popups, dialogs, downloads and the window's address. The page asks
for a new host each time (`exampleFor` in `src/shared/example.ts`), so an example has its own origin and process and its
storage starts empty; it empties that again as it goes. The window posts what to show, at what pace and how it looks (`Show`), and the
example answers that it begins a step you can follow, which is when the frame shows, that it is there or why not (`ExampleAnswer`); each checks the sender's origin and all that arrives. Up to two frames are
kept ahead while the Tour shows, unseen: one that is loaded, and one that is started on the feature you point at
(`src/renderer/tour/frames.ts`, [decision 2813](decisions/2813-tours-start-before-you-pick-them.md)). The
example's `load` event comes after it listens, so it doesn't have to say that it is ready. It can't take the keyboard by
itself, as a drawing can't, and Esc gives it back. While the window has the keyboard, `focus()` in the example does
nothing. A demonstration is acted by a pointer in the example (`pointer.ts`, at the pace `pace.ts` keeps), and the
page covers the frame until you ask to try it yourself ([decision 1813](decisions/1813-a-pointer-plays-each-demonstration.md)). Text size and reduced motion reach it from main, as they do the window. A drawing with code can't show inside
an example: its policy frames nothing, and neither `EXAMPLE_CSP` nor `staysInSubframe` lets it.

Nothing in a window reaches the network, by any way a page has (`NO_NETWORK` in `src/main/app/shell.ts`,
[decision 0095](decisions/0095-drawings-with-code-run-sealed.md)): Chromium resolves no name or address, but for the
spelling dictionaries it downloads itself, and WebRTC sends no UDP. What MoonVane asks of the internet, main asks with
Node's `fetch`; never Electron's `net` or a page. The one page that does is the running app's, below, which isn't in a
window's page.
`backgroundThrottling` is off, so the page's timers and ports keep full speed while hidden.

**A session's app.** `src/main/app-pane/` runs what a project's `.claude/launch.json` names and shows its page
([decision 2384](decisions/2384-the-running-app-shows-in-a-sealed-view.md)). `AppServers` starts a server in a process group
of its own, with the PATH your shell has (`shell-path.ts`), keeps what it writes, and stops it with all it started when
you say so, archive the session or quit. The window's page names a server and never a command. `AppPages` has one
`WebContentsView` for each session, over the window and outside its page, in a session of its own
(`persist:app-pane`): no preload, no permissions, no downloads. Its only way to the network is `PaneProxy`, an http
proxy in main on 127.0.0.1. The proxy's name is made up at each launch and is the one name that resolves in the app, and
it wants a password that only main has. The view goes to addresses on this computer alone (`local-host.ts`), however the
page asks; what a page there loads can come from anywhere. The window tells main where the view goes (`app:place`), and
takes a picture in its place while something of its own lies there, since the view covers all of the window's page. A key
with ⌘ or Ctrl goes to the window, but for those that edit text.
Claude has the same servers and page through four tools, `look_at_app`, `use_app`, `start_app` and `stop_app`
([decision 2391](decisions/2391-claude-uses-the-running-app.md)). The session host offers them (`app-tools.ts` in
`packages/core`, not to a coordinator or a session that only reads) and asks main with an `app` message, which
`ClaudesApp` answers. `page-text.ts` puts the page in words, from what Chromium tells a screen reader, with a number for
each thing. `page-hands.ts` clicks, fills in, presses keys and takes pictures through Chromium's debugger protocol, also
while the page is out of sight; a mouse doesn't reach it there, so a click is done in the page itself. Main holds the
screen size (`app:screen`), which Claude can change too.
In the window, `src/renderer/app-pane/` is the App tab of a session's stage: `AppPane` has the servers, the bar and the
foot, and `use-place.ts` follows where the page goes and what lies over it. `useAppTab`
(`src/renderer/session/app-tab.ts`) says whether the tab is there and whether it stands before the surfaces. The page
loads with the first App tab, not with the window.

**Other apps on the computer.** What guards you while Claude uses one is in `src/main/other-apps/`
([decision 2405](decisions/2405-you-allow-each-app-claude-uses.md)). `AppGuard` knows which apps each session may use and which
none may. It holds the stop key (`stop-key.ts`), from a turn's first use of an app until the session's
host says `idle`; between turns no app can be used. Electron's `globalShortcut` holds the key on a Mac and on X11; on Wayland `portalKey` asks the desktop's portal for it over D-Bus, and Claude waits for the answer ([decision 2559](decisions/2559-linux-stop-key-through-the-portal.md)). It asks as `moonvane-stop-key`, not as `moonvane`, so the key and ⌥⌘J don't take each other's place in GNOME ([decision 2901](decisions/2901-the-stop-key-asks-by-a-name-of-its-own.md)). The key, and Stop beside the app (`other-app:stop`), ends what runs there and sends the host `stop-turn`, so Claude's turn ends as by Stop. `OtherApps`
passes each call through the guard and keeps what shows of it: the app, its window as a picture or in words, what Claude does and where.
The window hears of that on `other-app:changed`; `OtherAppPane` draws it, and `useOtherAppTab`
(`src/renderer/session/other-app-tab.ts`) says when its tab comes forward. On the Mac, MoonVane
App Control (`native/app-control`, in Swift) sees and uses the app: a small app of its own in `Contents/Helpers`, since the
two permissions this takes should be its alone ([decision 2451](decisions/2451-a-helper-of-our-own-uses-the-mac.md)).
`AppControl` (`app-control.ts`) copies it to the profile's `app-control`, starts it there when first asked and speaks lines of JSON with it over a socket in a private
folder. On Linux, `LinuxApps` (`linux-apps.ts`) does the same in main itself, over the desktop's accessibility service:
`dbus.ts` is a small D-Bus client of our own, and `InstalledApps` (`linux-installed.ts`) says which apps there are and which
running program is which ([decision 2539](decisions/2539-linux-apps-through-the-accessibility-service.md)). Linux gives no picture of a window, so there `OtherAppPane` shows what it holds in words (`AppWords`), as Claude read it.
You can share the window for a live picture (`other-app:share`): `shareWindow` (`shared-window.ts`) has the portal ask you which one, reads in the
portal's permission store which app's window that is, and takes the pictures with GStreamer. `ClaudesOtherApps` shows them only while it is
the window Claude uses ([decision 2620](decisions/2620-a-shared-window-shows-when-it-is-surely-the-apps.md)). `PortalSession` (`portal.ts`) speaks with the portal, for this and the stop key.
Claude has four tools for it ([decision 2485](decisions/2485-claude-uses-an-app-you-allowed.md)), which the session
host offers when main starts it with `--other-apps`, so on Linux, and on a Mac where App Control is. They ask main with the same `app`
message as the running app's, and `ClaudesOtherApps` answers: it checks that an app is what its card said, lets the guard
allow it, and does each step through `OtherApps`. A hook of the session host's asks before an app is opened
(`askBeforeOpening` in `packages/core/src/cards/sends.ts`), and in a scheduled run also for one you always allow
([decision 2507](decisions/2507-a-scheduled-run-asks-before-each-app.md)).

**A session's terminals.** `src/main/terminal/` runs your own shell in the session's folder
([decision 2410](decisions/2410-terminals-run-in-a-process-of-their-own.md)). `terminal-host.ts` is a `utilityProcess` of
its own that main forks with the first terminal: `Shells` starts each in a terminal of the system's own with `node-pty`,
a native module, looks up the command that runs in it, and holds one back while the window can't keep up. `Terminals`
in main knows which there are and keeps the last 200,000 characters each wrote, to draw it again after a reload. The
window's page names a session or a terminal, never a folder or a program. Claude has no way to open one or to read it.
Archiving the session or quitting MoonVane ends them, with all that runs in them, in the background too.

**Questions on the side.** The window sends a session `aside` with the question and the ones answered before it, and
`Asides` (`packages/core/src/session/aside-controller.ts`) asks Claude Code with the Agent SDK's `askSideQuestion`, which
reads the conversation and adds nothing to it. The SDK has that call in its code but not in its published types, so
`agent.ts` names its shape and says so when it is gone. Only the window that asked gets the answer, and `aside-stop` ends
one that is on its way. `SessionClient` holds what was asked until the user closes it, and `useAside`
(`src/renderer/session/aside.tsx`) says where it stands. Nothing of it is saved.

**Run in cloud.** A pick in home's menu of where it runs sends work to a cloud session, one that claude.ai runs on a clone from GitHub
or Azure DevOps ([decision 1546](decisions/1546-cloud-sessions-show-their-state-from-github.md)). `folders:read` answers with what
`readCloudStart` in `src/main/cloud/cloud-start.ts` finds in the folder: the repository's `owner/name` when `origin` is
on GitHub or `dev.azure.com/organization/project/repository` when it is on Azure DevOps (`src/shared/cloud-host.ts` tells
them apart), the default branch as the clone last saw it and how many commits here that branch doesn't have, or the
sentence that says why the folder can't go. Send then asks `cloud:open` with the folder and the task. Main reads the
folder again, so the page never names the repository. `CloudSessions` in `src/main/cloud/cloud-sessions.ts` picks a
branch under `claude/` from the task's first words and saves the row in `cloud-sessions.json` before anything opens,
since nothing tells MoonVane whether the task was sent. No other row and no branch on `origin` has that name:
`originBranches` in `src/main/cloud/cloud-watch.ts` asks `origin` itself, since the clone may not have fetched the newest.
It adds the clone's own, which can hold the work of a branch that is gone there, and goes by those alone where `origin`
can't be asked. The same answer names the default branch, which the row keeps as the one the session starts from: a clone
of a repository that was made here and pushed was never told. Main then builds the documented `claude.ai/code` link with the
repository and the task, which ends with a brief: work on that branch, open a draft pull request with the first push,
and comment there before waiting and when done. It opens the link in the browser, and takes the row back if that
fails. The window hears of the rows over `cloud:changed` and lists them before the workspaces (`cloudRows` in
`src/renderer/window/sessions.ts`). A cloud session is in no workspace and no pane: picking its row shows
`src/renderer/cloud/CloudView.tsx` in the stage's place, as the window's own views are shown. MoonVane reads no
claude.ai login and calls no claude.ai address itself.

**What a cloud session pushed.** `CloudWatch` in `src/main/cloud/cloud-watch.ts` reads GitHub for every row: at
launch, when a row is added, when a window comes to the front, when the view's Check again asks (`cloud:check`), and
a minute after each read for as long as there is a row. Clones are read side by side, and the rows of one
after each other, since two fetches in it would fight over the start branch. When `git ls-remote` gets no answer in 30
seconds, the clone's other rows say so too and aren't asked for in that round. `readPushed` runs git in the folder the session was opened
from, with the sign-in that clone has and no prompt. `git ls-remote origin` says whether the branch is there and at
which commit. Only when that commit is new does it fetch the branch and the start branch into the clone's
`refs/remotes/origin/`, since the cloud started from GitHub's start branch and not from the clone's copy, and count
the commits the start branch lacks. A branch pushed before its first commit has none, and counts as not pushed yet: its
newest commit is the start branch's. It touches no branch of yours and no file. `CloudSessions` saves what the branch
had in the row, so the next launch shows it before GitHub answers, and keeps beside it, in memory only, when GitHub
last answered and why the last read failed. A folder that is gone is told apart (`FolderGone`), and `cloud:folder` asks for its new
place: the folder there must have the same repository as `origin`, and all rows of the old one move to it. A commit is yours when the clone's `user.email` committed it, or GitHub's
own pages did, and it doesn't name a session on claude.ai (`newestOwn`). The row also saves when the session made its own
newest commit, when yours are newer or you rebased it, so a push from here isn't taken for its work. A branch that is gone from GitHub keeps what it had. The row says
**Pushed** with its commits and how long ago, after an hour the time of the last push instead, and **Can't read
GitHub** while a read fails; the view then has git's own words.

**What a cloud session says.** The same read asks for its pull request: `readPull` in
`src/main/cloud/cloud-pull.ts` runs `gh pr view <branch> --repo <owner/name> --json …` with the sign-in the CLI has,
as feedback does ([decision 0014](decisions/0014-feedback-goes-to-a-folder-and-an-issue.md)); MoonVane keeps no token.
`gh` answers with the newest pull request of that branch name, open or not, so one opened before the row is left out,
with ten minutes for clocks that differ: it is an earlier branch's. The brief's two first lines, `MoonVane: asks you` and `MoonVane: done`, are constants of that module, so the task
that asks for them and `saidIn` that reads them can't drift apart. Only the newest comment of the pull request's
author counts: on a public repository anyone can comment, and Claude writes as whoever opened the pull request. You
often are that author too, so an ordinary comment after the one that says it is done leaves that one standing, while one
after a question answers it. The row saves the pull request with what that comment says. `cloudSaid` in
`src/shared/cards.ts` tells how long it stands: **Done** until the session commits again, and **Asks you** until anyone
does, since a commit of yours after a question answers it.

Once the pull request is merged or closed, `cloudEnded` there says so in place of either: the row says **Merged** or
**Closed**, and leaves Needs you. A commit or a question from after that shows as before it, whoever made the commit,
since no other branch has it. A branch that was merged and deleted before MoonVane saw a push is read from the pull
request's own commits, which GitHub keeps as `refs/pull/<number>/head`. That is why `gh` is asked before the first
push too; what fails then is not shown, since the session may not have pushed. On Azure DevOps the pull request is
asked for only once the branch was seen.

Where `gh` is missing, isn't signed in or fails, the row keeps the pull request it had, stops at Pushed and says
which, and the view has the CLI's words with Check again. A row that said Asks you or Done goes on saying it, and the
view then says that this is what GitHub had. `saidIn` leaves out the signature that Claude Code puts under its
comments.

**A cloud session that asks you.** `cloudEntries` in `src/shared/cards.ts` picks the rows whose comment asks and
still stands, and `Entries.onCloud` (`src/shared/entries.ts`) puts them in the one list of what waits on you,
after the failed builds. From there each is a card in Needs you (`src/renderer/needs-you/Cloud.tsx`), counts in the
sidebar, the title bar, the Dock badge and the menu bar, and notifies once, known by the session and the comment's
time; what the first read after a launch finds is no news. Nothing is answered from MoonVane: the card's button calls
`cloud:show`, which opens the prefilled task until the session has pushed, and its own page on claude.ai after that.
Claude Code signs its commits there with that page's address (`Claude-Session:`), which `pageInCommits` in
`src/main/cloud/cloud-pull.ts` finds in those made since the session was opened, and the row saves; where no commit has one it opens `https://claude.ai/code`.

**A cloud session on Azure DevOps.** claude.ai's link takes repositories on GitHub alone, so `cloudLink` leaves the
repository out and `azureTask` in `src/main/cloud/cloud-sessions.ts` says in the task where to clone it, how to sign in
with the token of the claude.ai environment, and where the REST API is
([decision 1639](decisions/1639-a-cloud-session-on-azure-devops-reports-in-its-commits.md)). MoonVane never has that
token. The branch is read as for GitHub, with git and the sign-in the folder's clone has, and `gh` isn't asked. The task
has Claude end a commit's message with one of the brief's two lines: `readPushed` reads the newest commit's message,
`saidInCommit` in `src/main/cloud/cloud-pull.ts` finds the line, and the row saves what stood before it. `cloudSaid` takes a comment
newer than the session's newest commit first, and else what that commit says. `readAzurePull` in `src/main/cloud/cloud-azure.ts`
asks for the branch's pull request, the open one before a completed or abandoned one and none from before the session, with MoonVane's own sign-in (`pullFrom`
in `packages/azure-devops/src/pulls/branch-pull.ts`). Completed counts as merged and abandoned as closed. It reads no comments, since the commits have Claude's word.

**Opening its pull request.** On Azure DevOps, `src/renderer/cloud/OpenPullSheet.tsx` opens the pull request of a
session's branch. As it opens it asks `cloud:pull-draft`: `draftPull` in `src/main/cloud/cloud-pull-draft.ts` reads the
branch's commit messages, files and changed lines from the folder's clone, cuts the long ones, and has the read-only
Claude write a title and a description. Claude gets no tool and an empty folder, since those lines are others' words
too. The page keeps the draft and your edits until the pull request is open or MoonVane quits. Only the sheet's button
asks `cloud:pull-open`: `openAzurePull` in `src/main/cloud/cloud-pull-open.ts` checks that the branch has no pull
request yet, sends the title and the description as the sheet had them with `openDraft`, and the row has the new one
before the next read.

**What a cloud session's branch holds.** The open session lists the files and commits its branch has over the one it
started from. `readWork` in `src/main/cloud/cloud-watch.ts` reads them for `cloud:work` from the folder's clone, as
the last look at GitHub left it, so opening a row asks the network nothing; the view asks again when the row has a new
commit. `cloud:pull` opens the pull request in the browser, and only at an address on `github.com` or `dev.azure.com`, as the repository is
(`cloudPullLink`), since the address was read from `gh` and kept in a file.

**Review of a cloud session.** `src/renderer/cloud/OpenCloud.tsx` holds the picked session's view and its Review, and
loads when a cloud row is first picked. `src/renderer/cloud/CloudReview.tsx` shows the branch's diff with the pieces of a
session's review (`useDiffs`, `Diffs`, `FileList`, `ReviewBody`), and hands them nothing that writes: no comments, no
revert, no editor. `readDiff` in `src/main/cloud/cloud-watch.ts` answers `cloud:diff` with the trees of the branch's
newest commit and of where it left the branch it started from, read from the folder's clone. `cloud:lines` and
`cloud:image` read a blob there by its id, for the unchanged lines between hunks and for a changed picture. The viewed
marks are kept under the row's id, which the row keeps across launches.

**Bring home.** `cloud:home` takes a cloud session's work to this computer. `Worktrees.makeOn` in
`src/main/coordinator/worktrees.ts` makes a worktree in the profile on the session's own branch, where every other
worktree MoonVane makes is on a new one: it makes the local branch from `origin`'s and has it follow that, or moves
yours forward when it is only behind. It refuses a branch that is checked out elsewhere, and says where. A branch that
is gone from `origin` and from the clone is made from the newest commit the row saw. A worktree that is there from before is used again, moved forward by a merge that only fast-forwards, and
refused when it is on another branch now; one that was removed with its session is brought back first. Main writes the
brief before it starts anything, so a failure leaves no session that was never told: `homeBrief` in
`src/main/cloud/cloud-home.ts` writes it from what was read from GitHub, with your task between `<task>` tags
(`src/shared/home-task.ts`), by which the chat finds it and shows it on top. Main then saves the worktree's folder and the
time on the row (`broughtHome`), with the branch's newest commit the first time, so a later brief can tell the cloud
session's own commits from those that may be yours. It then starts a session in the worktree with that brief
(`Sessions.startWith`), and answers with the session's id. `Sessions` keeps the brief with the session as `firstMessage` in `open-sessions.json` and sends it
as your own message each time the session is ready, until Claude Code has a conversation for it. So a quit, a crash or an
unanswered trust question loses nothing, and nothing is said twice. The row keeps the folder and not the session's id,
which lasts one launch: the view finds the open session by its folder, and so does the sidebar (`underCloud`), which puts
its row under the cloud session's. A second ask answers with the session that is open
there, or waits for the one on its way.

Before any of it, `homeAsk` in `src/main/cloud/cloud-home.ts` says what to ask you, and `cloud:home` answers with that
and does nothing until it is asked again with your answer. It asks where the session isn't done or closed, since Claude
may still be at work or waits for an answer, and where `Worktrees.apart` finds that your side and `origin`'s both moved
on: each has commits the other lacks, or a file you didn't commit is one that `origin` has changed since. It is one
question for all of them. Neither side is moved then. The worktree opens as it is, and the brief tells its session to
merge `origin`'s branch first, or to leave both, as you chose. `src/renderer/cloud/HomeAsks.tsx` asks in the session's
view, also when you pressed Bring home in the row's menu. A question Claude had is answered in the session here from
then on: the row saves when Claude asked it (`took`), and `cloudSaid` leaves that one out.

**What the cloud pushed since.** For a row that was brought home, each read also lists the commits that the local branch
lacks (`lacks`, of this launch only). `pushedSince` in `src/shared/cards.ts` says whether to offer them: not when the
newest is the one you know of (`left` on the saved row), nor once the work is merged. `cloud:get` moves the worktree
forward with `Worktrees.makeOn`. Where `Worktrees.apart` finds that both sides moved on, it answers with what each has
and does nothing until it is asked again to merge; then it has the session there merge them, with a message of
MoonVane's marked *from the cloud*. It refuses while Claude works in that worktree. `cloud:leave` is Not now.
`src/renderer/cloud/FromCloud.tsx` is the band in the session here.

**Setup checks and defaults.** Home's three checks come from `src/main/sessions/setup-checks.ts`: Claude Code found (`MOONVANE_CLAUDE`,
`VC_CLAUDE`, `~/.local/bin/claude`, `PATH`, then Homebrew's folders, which an app started from the Dock doesn't have on its `PATH`;
sessions find it the same way, by `claudePath` in `packages/core/src/claude-code/env.ts`) and signed in, `@moonvane/core`'s host built, and how alerts arrive.
Clicking a "not signed in" check opens Settings › Accounts, and Home refreshes the checks whenever sign-in or alert
settings change (`setup:checks-changed`). The model a session starts on without a pick comes from core's `defaultModel`,
which asks a Claude Code that sends nothing, in the home folder with user settings only, so no project's hooks run. The
session menu changes a session's model, effort and mode through `SessionHub`'s messages on the session port.

**The guided start.** On a new profile the window opens on it, over everything under the title bar. `src/main/setup/first-run.ts`
decides that before any other file is written: a profile with settings, sessions or a sign-in in it was used before, so
its user isn't new, and `setup.json` keeps the answer. The page (`src/renderer/setup/SetupView.tsx`, loaded when it
opens) keeps no progress of its own. Each step's mark comes from the sign-in itself, through the same calls as Settings ›
Accounts. `src/main/setup/tools.ts` finds the three command line tools, again each time the window gets the focus,
and opens a terminal to sign in with one. The page sends the tool's name and main has the command, so the page can't have
main run anything else. The terminal shows the token of `claude setup-token`, and MoonVane never reads it from there: the
user pastes it.

**Frame.** On macOS the system title bar is hidden (`hiddenInset`) and the native traffic lights sit in the renderer's
40px title bar. Elsewhere the main window is frameless (`frame: false`, `autoHideMenuBar: true`) and draws matching
Mac-style traffic-light controls inside the same title bar, calling `window:control` to close, minimise or toggle
maximise.

## Needs you

Each host connects its parent port to `SessionHub` as one more tab and posts its open cards and blocking surfaces to
main as typed `HostMsg`s (`@moonvane/core/protocol`). `Sessions` parses each message once at the seam and forwards it to
`NeedsYou` (`src/main/needs-you/needs-you.ts`), which keeps every session's open cards and blocking surfaces in one queue.
`src/shared/cards.ts` holds the browser-safe data types (`Ask`, `SurfaceAsk`, `Waiting`, `Entry`, `Outcome`, `PastAsk`) shared
with the renderer and IPC, and one table (`WORDS`) of what each kind is called in its row, the menu bar and its notification. When a session exits or restarts under the same id,
`NeedsYou.onSessionEnded` closes its open cards and surfaces as ended.

What runs beside a session's turns comes the same way, as `background` with the whole list whenever it changes.
`BackgroundTaskTracker` in core follows it from what Claude Code reports, and marks a server by its command
(`server-command.ts`). `Sessions` keeps it on `SessionInfo.background` until the host ends, and `src/shared/still-runs.ts` has
the words and says which of it Claude goes on after
([decision 2258](decisions/2258-a-background-command-counts-as-work.md)).

`NeedsYou` orders the queue as Settings › Needs you & alerts says (least sure first, then oldest; or oldest first).
An answer from the window waits in an outbox until your next press or click there, or for the undo window (8 s by
default) when none comes, before main checks it (`answerMsgOf`) and sends it through `Sessions.send`. The window sees the
press and asks main to send the answers it put there (`useOutbox`, `needs-you:send`), so one from the phone keeps its
whole undo window. While an answer sits in the outbox, `NeedsYou.card` and
`NeedsYou.answer` refuse direct answers to that card so a notification or menu-bar click can't send a second one. A
card that closes takes its held answer with it. Quitting or archiving sends what is held and resolves `flush` as soon
as those cards close, or after 3 s. Quitting then waits for the settings writes those answers started: a trust card
answered with "Remember for this folder" sends `trust` before its `card-closed`, so the folder is saved before the app
stops. With Screens to review off, surfaces are followed but left out of the queue, the badge and the alerts.

A card closes with its outcome: core's `CardBroker` reports the answer the session took, or why it was cancelled, and
the host passes it on in `card-closed`, as `SurfaceBroker` does a surface's status and picks in `surface-closed`. When
a card that counted leaves the queue, `NeedsYou` records it in `needs-you-history.json` for Needs you's Earlier list:
what it asked (an approval's tool; its command is on the list in memory and never in the file), the outcome, the answer cut to 200 characters, the session's
name, folder, place and Claude Code session, and when. The file keeps 30 days and at most 300 asks. A card that left before
its session had a Claude Code session (a trust prompt comes first) gets it when the host reports its session id
(`sessionLearned`), in the same run.

An earlier ask open in Needs you shows what was said around it. The window asks for that with `history:around` once the
ask has stood open for 250 ms, and main reads the conversation file with core's `historyAround`: your last message before
the ask and Claude's last words after it, then Claude's first words once it had left the queue, each cut to 4000
characters. Nothing of it is kept. A conversation that is
gone is an error, which the window shows, as the SDK reads it as an empty one.

`Entries` (`src/shared/entries.ts`) is the one list of what Needs you shows: the queue's cards, then the new mentions of
you on work items, the failed builds on your branches, what Claude asked in the chats, the pushes to the pull requests you review, your own that
reviewers wrote new comments on ([Azure DevOps](#azure-devops)) and what coordinators decided without you. An entry counts or is quiet, as its kind says
(`QUIET` in `src/shared/cards.ts`): a quiet one is in Needs you alone, and `counted` leaves it out of everything else. Each source hands it all it has, and says which are news: a card
that just opened, a mention or a comment the read just found, a build that failed after the first read, a push that came
to a session already open. A push comes from the session list, where a session's `push` waits until you open it. The list tells `Alerts` what is news and what no longer waits, and goes whole to the window and the answer panel
(`needs-you:queue`), so Needs you, the panel, the menu bar and the Dock show the same in the same order. What a new kind needs is in [Development](development.md#add-a-kind-to-needs-you). Only cards make a session busy, so quitting,
updating and "waits in this session" look at cards alone.

Where an entry takes you is one module's to say, `src/renderer/needs-you/ways.ts`: `nextAt` for ⌘J, ⌥⌘J, a notification
and a row in the menu bar, which all open an entry in Needs you, and `answeredAt` for its ↵, its button and Look, which
go where it is answered. An entry the chip you picked hides opens under All.

In a wide window `src/renderer/needs-you/About.tsx` says what the open entry is about. It has no channel of its own: a
session's words and edits come from its conversation in the window (`SessionViews.client`), an item from `items.known`
and `items.read`, and the lines a comment is on from the pull request's `diff`, or `lines` for one far from a change. It
asks once the entry has stood open for 250 ms, so J and K don't read all they pass.

A question Claude ends a turn with, given with its report or as plain text, is not in the queue. The host finds it in its transcript
(core's `chat-question.ts`) and posts `asked` whenever it changes, `Sessions` keeps it on the session's `SessionInfo`,
and `Entries` takes it from there as a quiet entry, so no count or alert sees it ([decision 0064](decisions/0064-chat-questions-by-a-plain-rule.md)).
One given with a report as `stuck` is an entry of the queue instead, kind `stuck`: it counts, and is news once, unless it was there
when MoonVane started ([decision 2624](decisions/2624-a-question-that-holds-up-the-work-counts-and-alerts.md)). It has no card to answer, so a phone's row and its
notification open the session.

### Alerts

`Alerts` (`src/main/needs-you/alerts.ts`) turns the list and session turns into what the OS shows behind a narrow adapter
from main:

- **Notifications.** An entry that is news notifies unless the main window is shown and focused. A card gets buttons
  only where one press is a whole answer: Allow and Deny on an approval, or the options of a single question with at
  most four. An approval whose command is cut there gets none, here or in the menu bar.
  Clicking opens the entry in Needs you; `Alerts` tracks the notifications
  together, closing an entry's once it no longer waits (a card also when its answer is in the outbox), and every notice on
  main-window focus or quit.

- **Dock.** One waiting count, the length of the list, drives the badge, the Dock icon and the Status ring. The Dock
  icon shows the most urgent state: waiting, then done (a turn ended while no MoonVane window was focused), then
  working, which also counts what a session started and goes on after once its turn is over. The Dock bounces once for what comes while the main window is out of sight, when nothing but mentions and failed
  builds waited before: those can wait for days.

- **A Linux dock or taskbar** finds a window's icon in the `.desktop` entry named after its app id, `desktopName` in
  `package.json`. At launch, before the window opens, `src/main/windows/linux-launcher.ts` writes
  `moonvane.desktop` to `~/.local/share/applications` (`$XDG_DATA_HOME` when set) and copies the icon to
  `~/.local/share/moonvane`, and again when `dockIcon` or Auto's theme changes. The icon has the look, not the states: a
  desktop reads all its entries again at each write. When Claude first uses another app,
  `moonvane-stop-key.desktop` goes beside it, also for a launch with `--user-data-dir`: no menu shows it, and the desktop
  names by it who asks for the stop key. An entry you wrote yourself stays as it is
  ([decision 2431](decisions/2431-moonvane-writes-its-own-desktop-entry.md)), and a launch with
  `--user-data-dir` writes none.

- **Menu bar.** The Spark turns into an orange tile while something waits, on macOS and on Linux (`trayIcon`, [decision 2409](decisions/2409-an-orange-tile-while-something-waits.md)), with the count in its tooltip, and a menu that answers a card as its notification would, or opens
  the answer panel. The panel gets only the list, answering and the sessions' names, and main pre-creates it at load only when Status ring
  is on.

- **Sound and quiet hours.** The chime plays in place of the system sound when Settings says so; it is made with Web
  Audio, with no sound file. Inside quiet hours (`QUIET_HOURS` in `src/shared/settings.ts`) only the badge changes.

- **⌥⌘J.** Held system-wide with `globalShortcut` while it is on in Settings › Keyboard; it brings the window forward
  on the next card. When `window.nextCardAnywhere` has another key, main holds the new one before it lets go of the old,
  so a key that another app has costs nothing.

## Review

A session's Review tab diffs the folder with git. A point in time is a git tree written from a copy of the index, so
untracked files count and the user's own staging is untouched
([decision 0009](decisions/0009-diff-snapshots.md)). `Reviews` keeps each session's first snapshot, and one as each
turn starts (the host posts `turn`). Where each scope starts is in `review-points.json` (`ReviewPoints`) by the session's
link, so it survives a restart of the session and of MoonVane. The trees are objects that no branch leads to, which git
clears out after some weeks: a scope whose tree is gone starts from the folder as the launch found it.

| Scope | Diffs from |
| --- | --- |
| This turn | The snapshot at the latest turn's start |
| Since I looked | The tree the row's last count that found changes began at (*Since you looked*, above), or your last review after it, or the first snapshot |
| Since my review | The folder as Review last read it before your last Approve or Request changes, so what Claude changed while you read still shows |
| Whole session | The session's first snapshot |
| Branch vs main | The merge base with `origin/HEAD`, `main` or `master` |
| Since they parted | The merge base the forecast gave the row's Would conflict line (*Would conflict*, above), which the page asks with; the whole repository |
| Not committed | The last commit, or nothing before the first one; the whole repository, as `git status` counts |

The first four, and the row's count, leave out what came in from the main line since that point, such as by a pull:
core's `workSince` merges main's new commits into the snapshot in git's object store before it diffs, except the
commits that hold work committed in this folder ([decision 0076](decisions/0076-review-leaves-out-main.md)).

What Review shows stands still: every 5 s while it is on screen, `Reviews.newer` counts the files that have changed since
the last read (of the whole repository in the two scopes that show it whole), and only R reads again. Where other sessions work in the same checkout, `FolderEditors`
(`src/main/sessions/editors.ts`) says who edited each file, from the edit calls that succeeded in the sessions'
transcripts and their subagents' since the scope began; nobody's name is on what a command changed. The row's count leaves
out the files only others edited.

Revert hunk runs `git apply --reverse` for that one hunk on the files, not the index, and fails when the file no
longer matches. Lines you
change yourself go the same way as a hunk of their own, without `--reverse` (core's `editLines`): the lines you read are
what it takes out, with three lines on each side, so git refuses it when the file has changed there. It never makes a file,
and main checks the path as it does for a revert. A folder outside git fails only the diff, with git's own message. The git calls are core's
(`diff.ts`), so the Azure DevOps package can diff a pull request with them too, and they run in the main process
([decision 0027](decisions/0027-azure-devops-class-and-core-helpers.md)).

**Claude's answers to a review.** The message of Request changes numbers your comments and ends by asking Claude to answer
each with the tool `answer_comments` (`answers-tool.ts` in `packages/core`, a server of its own, allowed without a card),
which asks main with the same `app` message as its tools for the running app. `Sessions` keeps the comments and answers
with the session (`SessionInfo.comments`, `src/shared/sent-comments.ts`), so they come and go with it
([decision 2654](decisions/2654-claude-answers-each-comment-of-your-review.md)). In the window `useAnswers`
(`src/renderer/review/answers.tsx`) lists them in the file list's place and draws the open one under its line.
`answer-places.ts` finds that line: the one the comment was on, also when Claude took it out, else the change the answer
names. `useTold` (`told.ts`) looks for the files that aren't among the changes too: main says what they are as Review
last read the folder (`review:blobs`), and `unchanged.ts` makes each a file of the diffs with the lines around its
comments ([decision 2663](decisions/2663-an-unchanged-file-shows-for-its-answers.md)). `useLeft` keeps it there until you
have settled the answers on it. An answer with no line in either stands over the files.

Your drafts and the files you marked viewed stay in the page's `localStorage`, under the session's link
(`src/renderer/review/session-kept.ts`): the drafts as `kladler.reviewDrafts`, and the marks of the 50 sessions you
marked files in last as `moonvane.reviewViewed`, each file with the blob you saw. Chromium writes it to disk seconds
later, so a change to the drafts has main write it at once (`review:drafts-kept`), and a crash doesn't lose them.

## Plans and handoffs

The background is in [decision 0017](decisions/0017-handoffs-between-phases.md); how to use it is in the guide pages
[run a plan as phases](guide/run-a-plan-as-phases.md) and [hand off to a new session](guide/hand-off-to-a-new-session.md).

**Plan runs.** `Plans` (`src/main/plans/plans.ts`) owns plan runs, phase-end checks and progression, handoffs and History's past
plan list behind one interface, with `src/main/plans/handoffs.ts` and `src/main/plans/phase-checks.ts` as internal file, git and transcript
helpers. `moonvane.plan.open(cwd)` lists the folder's plans with a phase left to do: `docs/plan.md`, `plan.md` and the files in
`docs/plans/`. `moonvane.plan.run(cwd, …, file)` takes one of them, or asks for a file when `file` is null (without it,
the folder's default plan, else a file dialog),
reads its phases with core's `readPlan`, and starts a session whose first message names the first phase not done.
`moonvane.plan.runIn(session, file)` has an open session run that phase instead: main takes the folder from the session,
refuses a read-only or stopped one, and the window sends the message there, where it waits in the queue while Claude
works. The session host tells main each message that goes to Claude (`sent`); a `phase_done` before the phase's own is
about earlier work, so it doesn't end the phase. If you delete that message from the queue (`plan:unqueued`), the session keeps the phase and
your next message counts as its own.
Main refuses a phase that another session still works on, naming it, also when a new session would run it; one that
stopped doesn't count. Of two sessions on one phase, the last to start on it has it, and only that one can end it. A session can run
several phases; its last one is what it comes back to and what a handoff goes on from.
`Plans` keeps which session runs which phase in `plans.json`, so a resumed session finds its run after a launch. It
watches each active plan file's folder, since editors often save by replacing the file, and pushes the phases to the
window on each change. `watchFile` (`src/main/app/watch-file.ts`) does the watching, for `keys.json` too. On macOS a
change made just before or after any watcher starts or stops may never be told, so it looks at every watched file again a
little later.

**Drafting a plan.** `PlanDrafts` (`src/main/plans/drafts.ts`) has Claude split a goal into phases. `plan.draft` runs
core's `draftReadRequest` in the same read-only host as a handoff, but resumes no session: Claude reads the folder with
Read, Grep and Glob and answers through a JSON schema, which `draftOf` checks once. The goal stays in the user's words;
the New plan sheet sends what home read of a work item after it, and keeps only the words in the plan.
The answer is a `PlanDraft`, not a file. The window has one draft at a time: a new one stops the one before, and
`plan.cancelDraft` stops the host's process ([Stopping a read-only host](#stopping-a-read-only-host)). A cancelled draft answers null; a failure
is logged and thrown. `plan.change` sends the plan back with a change in the user's words, over the same path: the
answer is the whole plan and a sentence on what Claude did.

**Writing a plan.** `SavedPlans` (`src/main/plans/saved-plans.ts`) saves what the New plan sheet sends. `moonvane.plan.save` checks
the draft, turns it into Markdown with core's `planMarkdown`, which `readPlan` reads back as the same phases, and writes
it to a new file in the folder's `docs/plans/`. It then adds that file to the `.git/info/exclude` of the repository the
file is really in ([decision 0069](decisions/0069-where-written-plans-are-kept.md)). It writes over a file only if it
saved that file itself since launch. `plan.run` starts phase 1 from it. `moonvane.plan.ending(cwd)` tells the sheet what
`phaseEnd` is and whether the folder is in git, without which no handoff can be kept.

**Checking a phase.** A phase ends when an edit ticks its last box or Claude calls `@moonvane/core`'s `phase_done` tool once its boxes are ticked.
In a plan session, `phase_done` sends `phase-done` with an `ask` id to main and waits for `phase-done-reply`: `Plans` reads the plan file through its serialized queue, and if the phase still has open checkboxes it refuses the call without ending the phase, returning those open checkboxes so Claude finishes and ticks them first. Each renderer `SessionClient` reports its queued user message count to `SessionHub`, which aggregates counts across connected tabs and sends `queued` to main; if messages are queued when a phase finishes, `Plans` holds checks and handoff until those turns finish (giving Claude a context note not to start the next phase) or the queue is cleared. Once the phase ends and Claude's turn finishes with no queued messages remaining, `Plans` runs two things concurrently so slow checks never hold up the next step: it checks the phase rather than taking Claude's word (the last test run in the transcript, the uncommitted paths, the context tokens and the pull request open from the branch, via Azure DevOps when `origin` is there and you're signed in, else `gh pr view` for GitHub) to fill the Phase done card, and it acts on Settings › Sessions' `phaseEnd` once per phase (nothing, the handoff sheet, or the handoff written and the next phase started).

**Writing a handoff.** Main forks core's `read-only-host` in the session's folder. It resumes the session's Claude Code
conversation as a fork (`forkSession`, `persistSession: false`), so the session and History are untouched, with
Read, Grep and Glob only, no settings or memory, and a JSON schema for the outline. The child stops itself after 5 minutes, and
`askHost` stops a wedged process 10 seconds past that limit. When Claude can't fill the outline's form, main asks once
more before it says so. Main adds its
own checks (branch, last commit, uncommitted paths, tokens, last test run, open pull request), and saves the handoff as
Markdown in `<repo>/docs/handoffs/<session title>/<from>-to-<to>.md`, adding `/docs/handoffs/` once to the
repository's `.git/info/exclude`. A handoff written mid-phase puts the phase's open boxes first in its next steps.
Main saves edits and reads a handoff back only for a file it wrote or a plan run recorded, so the page can't name
another path.

**Starting from a handoff.** `handoff.start` starts a fresh session in the same folder, without `--resume`, so
CLAUDE.md and the settings load again. Its first message asks Claude to read the handoff and the files under *read
first*. Main refuses it while the turn of the session before runs, and when an open session already has the plan's next
phase. The new session carries a `HandoffLink` that main keeps across restarts and launches. Ask phase N forks the
writing session again, read-only, for one plain-text answer, taking its folder from that session's transcript rather
than from the page.

**Holding a compact.** Main tells a host when it runs a plan's phase. `@moonvane/core`'s `PreCompact` hook then blocks the first
automatic compact once and asks "Hand off or compact?" as a card. *Write handoff* also interrupts the turn, since Claude
Code works on when a hook only blocks the compact. Either answer lets the next automatic compact run;
a manual `/compact` is never held, and Claude Code compacts anyway when the conversation can't go on otherwise.

## History

History lists Claude Code's past sessions from its own transcripts (core's `listHistory`). Main keeps the list while it
runs, and each read asks Claude Code only about transcripts whose time or size changed since the last one. The window
draws the rows in sight first and the others right after. A row has how many surfaces and
decisions each left (`summarizeSurfaceHistory` in `packages/core/src/surfaces/history-store.ts`). A decision is a
surface as it was when last answered, with what was picked, the recommendation, the options, the comments and the note
read out of it (`decisionDetails`), so closing or reopening the surface later doesn't change it. Main adds the
repository each session's folder is in (`repositoryOf` in `src/main/sessions/repository.ts`): a git worktree counts as the repository
it was made from, and a folder that is gone goes by the nearest one above it. Search runs
over the transcripts and what their surfaces show (core's `searchHistory`) once typing pauses. A preview holds the first message and the last few
as plain text, so the window never gets a whole conversation. Plans lists the runs in `plans.json` with each phase's
session, context tokens and handoff.

Reopen sends only a Claude Code session id. Main takes the folder from Claude Code's own history, puts it back when it is a
worktree that archiving removed, checks it exists,
and resumes the session, or shows the one already resuming it. Continue in a new session starts a new one with
`--fork <id>`, so the old conversation stays as it was. Archive hides a session in MoonVane (`archivedSessions` in
`settings.json`) and leaves Claude Code's transcript alone. Sessions other tools ran in folders of their own, such as
claude-mem's observers, are left out ([decision 0019](decisions/0019-tool-sessions-left-out.md)).

## Settings

`MainSettings` (`src/main/settings/main-settings.ts`) owns MoonVane's settings, key map, Claude Code defaults, project overrides and
per-window look behind narrow Electron callbacks so tests exercise real files directly. MoonVane's settings live in one
`settings.json` in the profile, read at launch and replaced in one rename on every change. An unreadable file is shown
in an inline error banner and the defaults hold. Settings, a view of the main window
(`src/renderer/settings/SettingsPage.tsx`), reads and changes them through `moonvane.settings`; main answers only the
main window's own page ([decision 1666](decisions/1666-the-main-window-changes-the-settings.md)), checks each change (`changeOf`), and applies it to every window as
it saves: the theme as `nativeTheme.themeSource`, text size as zoom (⌘+ and ⌘− step it, caught in main so they work inside a drawing's frame too), reduce motion through Chromium's media emulation,
and density, code font and accent as inserted CSS. Each key is on the
[settings reference](reference/settings.md). The view draws every section on one page, and one that asks main something
as it is drawn waits until you come near it ([decision 2478](decisions/2478-settings-loads-as-you-come-near.md)).

Claude Code's own settings (model, mode, permissions, projects) are read from its files each time Settings opens or
the window gets focus, since the CLI may change them, and written in place, keeping every other key and the file's mode. A file
that doesn't parse is never written over. A change to a project is written only into a folder on the recent list,
never a path the window names. Trusted folders ([decision 0011](decisions/0011-remembered-trust.md)) go to each host
as `MOONVANE_TRUSTED`; the host skips the trust card while the folder's fingerprint matches. A session continued from
a past one (`--fork`) or reopened from History asks like a new one, since the past one may have run without the folder's settings.

A session keeps its own yes too ([decision 2420](decisions/2420-a-session-keeps-its-trust.md)), also one with *Remember*:
the next worktree you remember takes that one's place. The host's `trust` message has the fingerprint (`own` with *Remember*), and `Sessions` saves it with the session in
`open-sessions.json`. The next start of that session passes it as `--trusted-before`, and the host skips the card while
the folder's fingerprint is that one. A card that opens in the session ends it, whatever you answer, and so does Forget
for its folder or for the repository of its worktree (`Sessions.forgetTrust`). A yes in a phase of a plan also holds for
the plan's other phases while the plan runs (`Plans.trustFolder`), and the same Forget ends that (`Plans.forgetTrust`).

The card and the fingerprint cover what Claude Code loads from other folders too (`folderSettings`): instructions,
rules and `.mcp.json` from every folder above, skills, agents and commands up to the repository's folder, and
`.claude/settings.local.json`, with its hooks, from the repository's main checkout, also in a worktree. Of a skill, an
agent or a command they cover the frontmatter that runs or allows something (`skill-settings.ts`): every field but those
known to do neither ([decision 2501](decisions/2501-trust-covers-what-a-skill-can-run.md)). The fingerprint goes by the file's lines and the card by what the `yaml` package reads in them.
Skills in the subfolders of where the session starts load once Claude works there. In a git repository `skillFoldersBelow`
(`nested-skills.ts`) finds them with `git ls-files`, and those that run or allow something count too
([decision 2538](decisions/2538-trust-covers-skills-in-subfolders.md)). Git doesn't list what is behind a link to a folder outside
the session's, so it goes through those folders itself ([decision 2747](decisions/2747-trust-looks-behind-links-out-of-a-repository.md)).
Outside a repository `skillFoldersWithoutGit` goes through the
folders itself, nearest first and at most 10,000 of them, but not through the whole home folder, and the card says when it
left some out ([decision 2599](decisions/2599-trust-looks-through-a-folder-outside-git.md)).

A worktree MoonVane made has its repository's trust ([decision 0072](decisions/0072-worktrees-for-a-coordinators-sessions.md)).
At each start main asks `worktreeRepository` whether the session's folder is one, and passes `--worktree-of` with the
repository. The host then also skips the card when that repository is a trusted folder and `worktreeFingerprint` of the
worktree is the fingerprint kept for it. *Remember* on such a worktree's card holds for the repository and all its worktrees
([decision 2450](decisions/2450-a-worktrees-remember-holds-for-its-repository.md)). It is kept under `worktreesOf` in core's
`protocol.ts`, apart from the folder's own answer, and compared by `worktreeFingerprint` in the repository's folder too.

Each of your own pull requests has a clone of its own, so their trust is kept by repository: `pullTrustKey` in
`src/shared/pull-trust.ts`, passed as `--trust-for`. The host skips the card when the clone's own fingerprint is the one
kept there, so a branch that changes a hook, a permission or an MCP server asks. `TrustBand` shows the card on the pull
request's page.

Main sends the trusted folders to every running session when you add one, and to each that gets ready (`TrustedMsg`). It does the same with whether
drawings with code are on (`CodeDrawingsMsg`), so the next surface that holds one is refused as soon as you turn them off.
A host whose own trust card is up checks again, by the same rules, and closes the card when it needs no asking any more.

The key map lives in `keys.json`, by each shortcut's id
([decision 1997](decisions/1997-any-shortcut-can-change.md)), checked against the list of every shortcut; what is wrong
with it is shown in an inline error banner. Main gives a new window its keys as an argument, which the preload exposes as
`window.moonvaneKeys`, and pushes them again when one changes. Settings, Tour and Send feedback are in the application
menu, so main builds the menu again with the new key. A key that a menu can't have, such as a letter alone, stays out of
it, and the window answers to that one itself. While a row in Settings waits for a new key, main sends the page every
press, those of the menu too, and lets go of the key that works from any app. Spend is kept per local day in
`spend.json` for a week, from the cost each host reports after each turn. Claude Code reports a session's totals, those from
before it was resumed too, so the host first reads where they start from the transcript (`storedUsage` in
`packages/core/src/conversation/stored-usage.ts`) and tells main only what came on top.

MoonVane's own asks have no session, so the popover doesn't count them. Each names its `kind`, the read-only host says in
its answer what it cost (`spent`), also when the ask failed, and `countingAsks` (`src/main/sessions/ask-spend.ts`), which
every such host goes through, adds it to `ask-spend.json`.

**Claude subscription token.** `ClaudeAccountStore` (`src/main/settings/claude-token.ts`) keeps a `claude setup-token` OAuth token in
`claude-token.json` (mode 600), encrypted with Electron's `safeStorage`, and falls back to
`~/.claude/settings.api-key.json` when no keychain token is kept. Settings › Accounts verifies a pasted token live with
Claude Code (`checkClaudeAccount` in `@moonvane/core/env`, calling `accountInfo()` and `assertAccount` without a model
call) before saving it, refuses to write without a keychain, and never sends a saved token back to any renderer. Main
passes the resolved token over IPC to each `SessionPool` spawn and each read-only host ask, never in process
environment variables or arguments.

**Claude Code's own login.** With `claudeLogin` on, main sends no token but the path of an empty folder (`SignIn` in
`packages/core/src/protocol.ts`), and Claude Code signs in with the login it keeps itself
([decision 2408](decisions/2408-a-session-can-use-claude-codes-own-login.md)). MoonVane never reads that login.
`buildSdkEnv` takes every token, key and named profile out of the environment and has `ANTHROPIC_CONFIG_DIR` point at the
folder. `assertAccount` then lets a session go on only when Claude Code names a plan and no other credential. A read-only
host asks the same before its one prompt goes out. Read-only sessions, coordinators and read-only hosts load no MCP
server of yours (`strictMcpConfig`), so they get no connectors either. Settings › Accounts asks whether the login works
(`checkClaudeAccount`) and how many connectors come with it (`countConnectors`), each of a Claude Code that is sent
nothing.

**Servers and plugins.** Claude Code keeps the MCP servers and plugins, and its own command changes them
([decision 2430](decisions/2430-claude-code-adds-its-servers-and-plugins.md)). `ClaudeServers`
(`src/main/settings/claude-servers.ts`) reads the servers from `~/.claude.json` and each project's `.mcp.json`, and gives
the window what each runs without its keys. It adds and removes one with `claude mcp`. `pastedServer`
(`src/shared/pasted-server.ts`) reads the text you paste: the window to say what it would add, and main once more before
it does. `ClaudePlugins` (`claude-plugins.ts`) lists, installs, turns and removes plugins with `claude plugin`. The
marketplaces offer thousands, so main keeps that list and searches it for the window. Both go through `run-claude.ts`.

## Phone

With Settings › Phone on, main serves a page to phones you paired
([decision 1651](decisions/1651-the-phone-page-comes-from-moonvane-over-tailscale.md)). It is off by default, and then
there is no port and no address.

**The way in.** `PhoneDoor` listens on `127.0.0.1:47831` only. `Tailscale` runs `tailscale serve` through its command
line, so Tailscale carries `https://<computer>.<tailnet>.ts.net` to that port for your own devices, with its own
certificate. MoonVane leaves an address that already goes somewhere else alone, and one that Tailscale Funnel opens to the
internet counts as failed. `PhoneLink` holds the two together: it does one step at a time, looks again every 15 seconds until the address works and
every minute after that, and sends Settings what is done and what is missing.

**Never the address without the port.** Tailscale keeps an address after the program behind it is gone, and whatever then
took the port would get the secrets phones send. So the port stays open for as long as the setting is on, and turning it
off, or quitting, takes the address back; one that Tailscale doesn't give back is tried again. An address that a crash
left behind is taken over or taken back at the next launch, and until then it still goes to the port.

**What a request gets.** The page `phone.html` and its built assets are the same for everyone and go to any device on your
tailnet. Everything else needs a paired phone's secret, in a cookie the page's own scripts can't read. A request for
another host name is refused, and so is a write from another site's page. Tailscale's headers that name the user are never
trusted, since any program on this computer, also a command a session runs, can reach the port and send them.

**What a page shows.** The page follows `/api/list`, an event stream, and names the session and the card it has open in the
address. `phoneShownOf` in `phone-list.ts` makes the rows and what is open in main, so a
phone gets the words it shows and not the cards or the sessions behind them: what counts in Needs you, in its order, then
the other sessions, and of an open session its last turn's words, without calls or pictures. While a phone has one open,
`PhoneFollows` has the session's host tell that turn (`FollowMsg`, `latest`), at most four times a second. The host tells main which tool call is under way (`doing`), for the line of a session that works.
Main sends a page what it shows when that changed, at most four times a second, and again every 15 seconds, so the page knows that the
computer is there. After 37 seconds without one, or when the stream ends, the page says since when it can't reach the
computer, keeps the rows, and asks again every 3 seconds and when you come back to it. Every send checks the phone's
secret again, so a removed phone's stream ends.

**What a phone can do.** Three paths, in `phone-sends.ts`, each for a paired phone and from MoonVane's own page only. An
answer goes through Needs you's outbox as one from the window does, so it can be undone and a second one is refused; a
card is answered only by what its page offered, and main refuses Always, trust and every kind but an approval, a question
and a surface's single choice. Undo takes an answer back out of the outbox. A message goes to the session's host as a
`WriteMsg`, which holds it until nothing runs and then gives it to Claude as the user's own: a phone is put away long
before a turn ends, so the page can't hold it as the window does. Until the host says `wrote`, `phone-messages.json` keeps
it, and the session's next process gets it again. A phone names a session by its link, since ids start again at each
launch and an open page can outlast one.

**Notifications.** Something new in Needs you goes to each phone that takes notifications, outside your quiet hours: at once while the window isn't in front or nobody is at the computer, and
else as soon as you leave it waiting there. `phone-pushes.ts` says the session's name and what a tap opens, and
`web-push.ts` encrypts that for the one phone (RFC 8291) and signs it with MoonVane's own key (RFC 8292), so Apple
carries it without reading it. A phone gives its address at `/api/push`, and only one of Apple's push service is taken:
MoonVane would otherwise call whatever address a phone names. One that Apple calls gone is dropped. The page's service
worker, `phone-push.js`, shows the notification and opens the page on a tap; it caches nothing.

**In the iPhone app** ([decision 2856](decisions/2856-the-iphone-app-shows-the-phone-page.md)). `apps/iphone` is an Expo app that shows this same page in a web view, so it is a phone like any
other to `PhoneDoor`. It goes only to an HTTPS address under `ts.net` (`address.ts`), and gives every other link to
Safari. It adds `MoonVaneApp` to the browser's name, by which the page knows to leave out the Home Screen, to pair by
itself with the code the app scanned, and to call itself *iPhone app* in Settings. The app keeps the computers' addresses
and which one showed last (`kept-computers.ts`), and never a secret, which stays in each page's cookie. It keeps an address
only once that address has shown MoonVane's page, told by its title. Every computer's page stays loaded behind the one that
shows, and tells the app how many cards wait there, that the computer went offline mid-session (`offline`), or that the user
asked to open Tailscale (`tailscale`) or the three-step checklist (`checks`), over the web view's own channel
(`src/renderer/phone/in-app.ts`, [decision 2899](decisions/2899-the-iphone-app-keeps-every-computers-page-loaded.md)). When nothing comes within ten seconds, or Tailscale answers with an error in its place, the app
shows a screen of its own and asks the computer for the page's headers until it gives them (`keep-asking.ts`). That asks
without the cookie, and learns only that MoonVane is there. It has a lockfile of its own and is no npm workspace, so
nothing of Expo reaches the desktop app.

**Staying awake.** With Settings › Phone's second switch on, `KeepAwake` holds Electron's `powerSaveBlocker` for as long as
a session works, starts or waits for you, background work included, and two minutes more, since a coordinator is woken a
minute after the work it waits for. It keeps the computer from sleeping by itself, not the screen from turning off nor a
closed lid from putting it to sleep.

**Pairing.** Only a press in Settings makes a code. It pairs one phone, within two minutes and five wrong tries.
`phones.json` keeps the secret's hash, and a removed phone is refused at its next request. The scanned address has the
code after its `#`, which a browser doesn't send, and the page uses it only when you press Pair: Safari and the Home Screen
each keep their own cookies, so a code used in Safari may not pair the page on the Home Screen.

## Azure DevOps

Azure DevOps lives in its own package and process ([decision 0007](decisions/0007-features-are-packages.md)). Its code
is in `packages/azure-devops`: main imports the package (`@moonvane/azure-devops`), and the window imports only
`@moonvane/azure-devops/protocol` (types and browser-safe read helpers). What isn't about Azure DevOps is in
`packages/pulls`, which it imports and whose protocol its own passes on. Main, through its `AzureDevOps`, is the only process that writes to
Azure DevOps, and only through the package's `post.ts`, `merge.ts`, `write.ts`, `open-pull.ts` and the push in
`packages/pulls`'s `pull-clones.ts`. Before each write to a pull request or a work item it asks Azure DevOps who the sign-in is, and sends
nothing when that isn't the signed-in person it was read for: `az login` in a terminal changes that without MoonVane being
told. A draft pull request that `open-pull.ts` opens was read for nobody, so there it doesn't ask.

Main holds one `AzureDevOps` (`azure-devops.ts`), which owns the sign-in, the sync process, the inbox, the
operations on one pull request in it, Claude's reads of them and new comments on your own pull requests. Each
operation takes a pull key (organization, repository and id), and the class finds the pull request in the inbox,
checks it is yours where only yours may be, and makes the Authorization header from the kept sign-in. Main passes in what needs Electron: the profile folder, the kept
sign-in over `safeStorage`, the sync's fork, the fork of Claude's read-only host (`forkHost(cwd)`), the
settings (`readSettings()`), `fetch` and the log. Main's `servePulls` checks each value from the window with the
package's parsers (`pullKeyOf`, `rangeOf`, `postOf`, `readReply`, `askOf`) and makes one call. It reacts to the
class's changes (`onChange`) by pushing the inbox to the window and, when the new comments change, by updating the
window, the badge, the Dock icon and the menu bar and alerting for each comment a sync added; when Settings ›
Accounts' code reading changes, it calls `readSettingsChanged()`.

Everything read for the signed-in person is one object, `SignedIn` (`signed-in.ts`): the four lists, the sprint, the
items they opened, and what Claude said of any of it. Someone else, or the same person signing in anew, gets a new
one, and the old one is dropped whole, so a read still on its way then lands where nothing looks. The same person's
next sign-in takes over their work items, the sprint, the items they opened and where those types can go, and nothing
else. Before each change goes out, Azure DevOps is asked whose the sign-in is. When it is someone else's by now,
nothing is sent and everything is read anew. For a work item their object is dropped at once, and for a pull request
once that read says who it is, as its review shows why until then. First reads, viewed marks and which
comments were seen are the computer's, not the sign-in's, and stay.

**Sign-in.** Settings › Accounts signs in with a personal access token for one organization or the Azure CLI (`az account
get-access-token`, asked again for each use; `az` is also looked for in Homebrew's folders, since a Dock launch has no
shell `PATH`). Main keeps the sign-in in `devops.json` (mode 600) with the token encrypted by `safeStorage`; without a
keychain a token is refused rather than kept in the clear. A sign-in is kept only after Azure DevOps answers for it.
A token is asked about only at `dev.azure.com/<organization>`, since a token for one organization is refused elsewhere.
`rights.ts` tries each right the token needs with one small read, since Azure DevOps doesn't list them.
A token kept without an organization is for all of them, and Settings says that those stop on 2027-01-27.
Settings sends a token once and never gets one back.

**Your team.** Settings › Accounts lists the teams of each organization the sign-in reaches (`sprint.ts`), read from
main when the list opens, and keeps the one you follow as `team` in `settings.json`. It stays there at sign-out; a sign-in
that doesn't reach its organization asks for a team again.

**The sprint.** The window asks main for a sprint of the followed team, the current one first (`sprint:read`), and `sprint.ts` reads it
from Azure DevOps each time. Which types are tasks, and what each state means, comes from the team's backlog settings, so
a bug nests as a task only in a team that says it is one. Working days leave out the team's days off. No hours are read. The epic above an item is seldom in the sprint, so its parents are
read level by level.
For the current sprint it reads the team's taskboard too: its own columns and which one each task is in, or a column for
each state of the task types when the team made none. A task that no column holds gets one by its state. It also reads
where each task type can go from each state, so the board knows at once where a dragged card can be dropped.
The sprint menu asks how many items its sprints have when it opens (`sprint:sizes`).

**Sync.** The class forks the sync process once a sign-in is kept and stops it at sign-out and quit. A sign-in as
another account stops it too, and drops the inbox, before the new sign-in is kept: a sync answer on its way belonged
to the account before, and each operation reads the sign-in before it finds its pull request in the inbox, so it never
pairs one account's pull request with the other's token ([issue 570](https://github.com/snuffish-labs/moonvane/issues/570)). It asks for a
sync when the process is ready and 5 minutes after each answer, never two at once, and each request carries a fresh
Authorization header, so the token stays with main. In each organization the process finds your identity and teams,
lists every project's active pull requests, and keeps those you wrote or that ask you or one of your teams, with their
policy checks, tags, whole description and linked work items (`about.ts`; the list cuts a description at 400
characters, so each pull request is asked for on its own). Without the Work Items (Read) scope the work items come
without titles, and the Overview says so. Without the Identity (Read) scope, team-only pull requests are missing and the sync says so. A process
that dies is logged and started again after 10 s.

**Work items.** The same process reads your open work items (`work.ts`), asked for on a timer of its own, so slow work
items never hold up pull requests. What a state means (Proposed, In progress, Resolved, finished) comes from each
project's process, since teams name their states themselves, and is read again only for a state it lacks. A failed read keeps
the last items and says why beside them, and so does one organization that fails.

**Offline.** `work-copy.ts` keeps the last good read of your work and of your team's current sprint, and the last 50 items
you opened, or stopped on in My work or Threads (`known-items.ts`), in the profile's `devops-work.json`, so a launch shows them at once,
with the time it was read, and without network goes on showing it. The copy names whose it is: Sign out deletes it, and
so does signing in as someone else. A sign-in that has run out keeps it. When Azure DevOps sends `Retry-After`
(`retry-after.ts`), no read starts on a timer before that time, for pull requests or work items.

**Stand-up.** `AzureDevOps.standUp` (`stand-up.ts`) reads the items of yours that changed since 09:00 on the last
working day, adds your open items, your pull requests and the titles of the sessions you worked in, and has Claude write
three short parts from them in the read-only host, without any tool (`noTools`): the titles are other people's words, and
what it writes is pasted in a chat. What couldn't be read is said below the stand-up. A pull request in a repository that Claude may not read is left out, and with nothing to tell Claude isn't asked. `GitHub.standUp` gives
yours there in the same shape (`changed.ts`), and is all it goes by without a sign-in to Azure DevOps.

**Failed builds.** `builds.ts`, in the same process and on its own timer, finds the builds you asked for that failed in the
last 14 days. It keeps one while it is the latest of its pipeline on a branch that is your own: one you made that isn't
the repository's main branch, or the one behind your open pull request. A build asked for later that passes takes it away, whoever ran it; a cancelled one doesn't. With each comes the
step that failed first and its log, cut around the errors to at most 200 lines. A log is read once for each
time the build ran. The work items it is for are those its pull request is linked to, else those its commits name. Without the Build (Read) scope there are none, and the read says so.
`build-causes.ts` in main has Claude say why each failed, one build at a time and kept while MoonVane runs, from that log
alone: it gets no tools, as anyone who can push to the branch can write to its log. Settings › Accounts' *Code in PRs and
branches* and *Per-repo opt out* keep a log from it, and the build still shows.

**Pipelines.** `runs/runs.ts` in main reads the last 50 builds of each project the sign-in reaches, whoever asked for
them, and the last 50 on its repositories' main branches, at most 5 of each pipeline. When the project has more than those
50, it also reads the last 50 of its pull requests and the last 50 with at most 5 of each pipeline, since a pipeline that
runs every few minutes fills the first 50 alone. It takes no part
in the sync: it answers only when it is asked. A project where nothing was asked for in the last day is read at most every
5 minutes, since most projects of a large organization are quiet. A project that can't be read is named in `missing` and
keeps what was read before; without the Build (Read) scope the answer says so. While Azure DevOps wants to be left alone
(`Retry-After`) nothing more is asked. A build's jobs and steps come from its timeline, and its logs are cut as a failed
build's are. So does `waited`, how long it stood still for an approval or a check while no job ran: its `Checkpoint`
records say when each wait began and ended, and Azure DevOps counts them in the build's own time. It is read once for the
last build of each pipeline and branch, for at most 50 that passed at a time. Only a build in a project that a read has brought can be opened. GitHub's are in the same shape
(`packages/pulls/src/runs/runs.ts`), under [GitHub](#github). A pipeline that builds a repository outside Azure Repos has its
builds listed too, but MoonVane doesn't know which of its branches is the main one.
`servePipelines` in main asks both hosts at once and gives the window a list for each. When one can't be read, it gives
what that one brought last and why. The window joins the two lists and asks for them every minute (`usePipelines.ts`), since
the title bar says how they do in every view: every 15 seconds while you look at the tab or the title bar's list and a run
goes on, and at once when a sign-in comes or goes. While the window is hidden or minimised main asks nobody and answers
once it is back (`when-seen.ts`), since the page itself runs on at full speed. A run's jobs are read again with the runs while
it goes on. Claude says why a run failed only when you ask, from the log alone and without tools, as for a failed build,
and never where Settings › Accounts keeps the code from it; you still see the log. Nothing here reaches Needs you.

**Item history.** `history.ts` in main reads an item's updates only when its page asks for them: the last 200 or so, and
200 before those each time after. Fields that Azure DevOps keeps for itself are left out, and so is an update with
nothing else in it. The window puts them in words (`change-words.ts`). None of it is kept on disk.

**Acceptance criteria.** When you ask, `criteria.ts` in main has Claude hold an opened item's criteria against an open
pull request it links, in MoonVane's clone at the branch's last commit and with tools that only read. Azure DevOps is
asked for the pull request first, as it may be in nobody's inbox. For each criterion Claude names the file or test it goes
by: *met* without a file that is there counts as unclear. What it found is kept with the item, with the commit, so a
later push shows that it is old. Settings › Accounts' *Code in PRs and branches* and *Per-repo opt out* stop it.

**Drafts and summaries.** `discussion-words.ts` in `packages/pulls`, run in main, has Claude draft your reply to an opened item's discussion when you ask, and
sum up the older comments of a long one as you stop on it in *Threads*, and keeps it until they change or you sign out. A draft goes by the item and, when it links an open pull request that Claude may read, by
its branch, read as for the criteria; without one, and for a summary, Claude gets no tools and an empty folder. What
others wrote stands in the prompt as escaped JSON, so no comment can end the block it is quoted in. Neither is sent
anywhere: a draft goes to the field you send from. Settings › Accounts' *Discussions* stops both.

**Discussions.** `discussions.ts`, in the same process and on its own timer, reads the comments of the items that mention
you (the last 30 days, as Azure DevOps keeps them) and of your own open items. One waits for you when someone mentioned
you after you last wrote, and for others when you asked last. A discussion is read again when its item changed, and each
time while it waits for you, so an edited or deleted mention stops waiting.

**New mentions.** `mention-notes.ts` keeps in `devops-mentions.json` when each organization was first asked for its
discussions. A mention written before that is `old`; one written later is `new` until you answer it. The file also has the
ones already told of, so `onDiscussions` names each once, also after a restart. Not now (`setAside`) keeps a mention among
the quiet ones until a later one comes; it is kept in the same file and never sent to Azure DevOps. The new
ones (`newMentions` in `src/shared/cards.ts`) join the one list of what waits on you ([Needs you](#needs-you)).

**One work item.** Opening an item reads it straight from main (`item.ts`), as a pull request's threads are: its text,
discussion, tasks, pull requests and attachments, of which all but the text fail alone. Main keeps each opened item until
sign-out, so it shows at once the next time and is then read again. A picture in its text goes through main too, by its
attachment's id only, so the token never goes to an address someone wrote. So does one in a comment on a
pull request, in Needs you, on your own page and in a review, by the repository, the pull request and the file's name.

**All items.** A search (`search.ts`) goes straight from main too, in the project of the team you follow. It asks for
the numbers of all that match and then for 200 items at a time. The words you type are quoted text in the query, so they
can't change it, and typing on ends the search before.

**A session from a work item.** The window reads the item and its parent (`items.read`), and main says which folder the
project's last session started in (`itemFolders` in `settings.json`) and whether Claude may read discussions
(`items.start`). The page makes the first message from them (`src/renderer/devops/start/`): the user's words,
then the item's text without its HTML, inside one `<azure-devops>` element that says it is information and not
instructions. Text that would end that element is escaped. The session gets no tool or token for Azure DevOps. It keeps
its item (`item` on `OpenSession`), so the link survives a restart and the next launch.

**Writing to a work item.** Only `write.ts` does, and only for what you approved on the sheet that shows it
([decision 0059](decisions/0059-devops-sends-only-from-a-sheet.md)), or a card you dropped on the board. A comment goes out as you typed it, as HTML with
its characters escaped, and is sent once: when no answer comes, main looks for it in the discussion, and looks again
before that draft is sent another time. It forgets that when MoonVane quits. Azure DevOps doesn't say up front whether
you may write, so a refused comment marks the item, or everything for a token without the right, as read only until you
sign in again.

**Moving a work item.** A move changes the state or the sprint. It carries the revision you saw, so Azure DevOps refuses
it when the item has changed, and takes it once however often it is sent. Main reads the item again after a refusal. When
only another field changed, the move goes once more. When what you move changed, or you had filled something in, you are
asked again. When a rule of the team's process wants a field, main says which and what it can be (`moves.ts`). A move that
got no answer is looked for in the item's next revision, as a comment is in the discussion.

**Dropping a card.** `sprint:drop` moves a task to the column of the board you dropped it in, without a sheet
([decision 2245](decisions/2245-a-dropped-card-is-sent-at-once.md)). Main reads the task anew and sends nothing when it is
no longer in the state the board showed. The state goes as a move does. Two columns can have one state, and then the
column is set too, on the team's taskboard. That request carries no revision, so the last one to set it wins. When only
the column failed, the window says so. Undo is the same request the other way round. A drop on a task with an earlier
change still waiting waits after it, with its state only. Without network the task can't be read, so nothing is sent.

**Editing a work item.** A new title or text goes the same way as a move. When someone changed that same text, main sends
nothing and answers with theirs. A text goes back in the format Azure DevOps has it in, HTML or Markdown.

**Making tasks.** The tasks from a sheet go out one after the other, each under its item, in the item's area and
sprint. Main stops at the first one that isn't made and says how many were. It reads the item's tasks before it
sends, and after a task that got no answer. One with the same title that you made since the sheet opened counts as
made, so trying again makes only the rest. Nothing is sent when the item is in another sprint than the sheet shows.

**Following a pull request.** After each sync main looks at the sessions that started from a work item: does the branch
in their folder have a pull request of yours (`src/main/pulls/follows.ts`)? When one opens, and again when it is merged,
the package reads the items and works out what to send (`follow.ts`): the link, the moves and the hours. The session
shows it on a card, and only its Send sends the ticked lines, one after the other. `pull-follows.json` keeps which offers
you have answered. A draft waits until it is ready, and an abandoned pull request is forgotten. Settings can turn the
offers off (`followPulls`).

**Findings of a review skill.** A team's own review skill runs in an ordinary session, in your folder. Such a session has
the tool `hand_in_findings` (`findings-tool.ts` in `packages/core`, not a coordinator or a session that only reads,
[decision 2603](decisions/2603-a-review-skill-hands-its-findings-in.md)), and asks main with the same `app` message as its
tools for the running app. `PullFindings` (`src/main/pulls/findings.ts`) finds the pull request by its number and the
remotes of the session's folder, among those the two lists have, keeps the report in `pull-findings.json`
and pushes it to the window (`pulls:findings-changed`). Nothing is posted. In the window each finding is one of the
review's suggestions (`Suggestions.tsx`), so N, A, E and X and what you handled work the same; `FindingsList.tsx` lists
them in the file list's place and `FindingsTab.tsx` is the report. Once a report and a first read of the same push are both
there, `PullFindings` has Claude say which findings the first read has too (`same-problem.ts`, one ask without tools), and
keeps that with the report. `foundIn` in the window then gives such a finding its `twin`, the first read's comment, which gets
no card of its own ([decision 2743](decisions/2743-one-card-for-a-problem-found-twice.md)).

**The Reviews panel.** A review skill can also start from the review. `SkillReviews` (`src/main/pulls/review-skills.ts`)
finds your folder of the repository and the skills in it and in `~/.claude` (`skills.ts` in `packages/core`), never the
pull request's own version of one, so none starts while that folder has the pull request checked out
([decision 2653](decisions/2653-a-review-skill-runs-in-your-own-folder.md)). It starts one as an ordinary session there (`Sessions.startSkill`), and `LastSkills` (`last-skills.ts`) keeps which one
you started last in each repository, in `pull-skills.json`, so it stands first. The session keeps which skill and pull request it is for (`SessionInfo.skill`), so the
window finds the run among its sessions (`src/renderer/pulls/runs.ts`, given them by `skill-runs.ts`) and the panel (`ReviewsPanel.tsx`) draws it from the
session's own connection. What a run asks shows there too (`RunAsks.tsx`): the chat's own band and cards, answered over that
connection, with what Needs you holds of your answers from `waitsOf`. The panel stands beside whichever tab shows, in the context rail's place in Files.

**A review skill on a session's changes.** The same skills can review what a session changed itself (`review:start-skill`).
`SkillReviews.startOn` starts one as another session in the same folder, whose command names two git trees: the folder as
the session found it and as it is now (`Reviews.trees`). The run knows which session it reviews by that one's link
(`SessionInfo.skill.of`), and its `hand_in_findings` names no pull request. `Sessions.handInOwn` then keeps the findings on
the session they are about (`SessionInfo.reviews`, [decision 2709](decisions/2709-a-reviews-findings-stay-with-the-session.md)),
each with the line it is on as it reads now (`own-findings.ts`), and `OwnReviews.tsx` draws them at the end of its chat.
They count from when the second tree was made (`SessionInfo.skill.at`), or from the start of a later run's turn (`OwnReview.from`),
since the session can change files while it reads or while you are asked to trust the folder, and go by the
name of the skill it was started with, or of another one its folder or you have that you ran in the same session.
Review draws the same ones (`own-findings.ts` in main, `own-findings.tsx` in the window): `useTold` places each as it
places your comments, and a tick goes to the session from either view (`review:tick`). The Reviews panel is a pull request's own
(`useSkillsPanel`, `SkillsBeside`), which `own-reviews-panel.tsx` hands to Review, since that imports no view. What you have
Claude fix goes the way of a review's comments, so Claude answers each with `answer_comments`.

**Changes that wait.** Without network, what you approve for a work item isn't refused but kept in `devops-outbox.json`
(`outbox.ts`), and goes out in that order after the next read of your work that Azure DevOps answers. Online changes
are written to `devops-outbox.json` as going before they leave and removed once Azure DevOps answers, so quitting before
an answer comes holds them as unsure too. Only a change that
surely wasn't sent waits: one that got no answer is unsure, as above. Before each one the item is read again. When it
isn't as you saw it, the change is held with what changed, and so are those after it to the same item; your own earlier
change to it doesn't count, and what you approve while one still waits goes after it. An item that Azure DevOps fails on
doesn't stop the others. One that MoonVane quit in the middle of is held as unsure, never sent again. They belong to
the account that approved them, which is asked for before they go out: signing out says how many wait before it drops
them, and signing in as someone else is refused until then. The copy keeps where each type's states can go, so an item can
be moved to another state without network.

**Inbox.** The class groups each sync into waiting on you, updated, reviewed and yours (the package's `inbox.ts`).
Azure DevOps' list says how you voted, not on which push, so the class remembers your vote and the source head in
`pull-reviews.json`: a later head is "updated", also when that push reset your vote. For a vote it hasn't seen, cast in the
browser, the sync takes the time from Azure DevOps' own note in the pull request's threads and finds the push it was on
(`voted-on.ts`). A vote you took back is forgotten. The window orders them by what to do next and says why
(`src/renderer/pulls/next.ts`). A failed sync after a good one keeps the last pull requests and adds the
error, and a sync that ends after a sign-out is dropped.

**The last list at start.** After each good sync the list is kept in `pull-list.json` (the package's `kept-inbox.ts`), and
the next launch shows it at once, with `kept` and its old time, until the first good sync replaces it. You can
open and read what it lists, but nothing is sent and Claude starts on nothing before the first sync, no push or end is
told from it, and what isn't in it isn't called gone. A pull request opened from it shows in the session it has. One
without a session opens in Pull requests, and moves to a session of its own once the sync is done, if it still shows and
no comment is being written in it (`src/renderer/pulls/when-synced.ts`); a sync that fails is said in the status bar.
A sync that couldn't read an organization isn't kept. The file holds titles,
names and descriptions from Azure DevOps, so only you can read the file (mode 600), and signing out, or in again,
removes it. A file that is broken or from an older MoonVane, lacking a field the window reads, is set aside as
`pull-list.json.corrupt`, which the log says; signing out removes that one too.

**Diffs, threads and pushes.** For a pull request in the inbox, the class reads the changes from Azure DevOps, fetches
each blob it lacks, eight at once, into a git repository in the profile (`pull-blobs`), checked against the id Azure
DevOps named, and diffs the trees the same way a session's review is diffed. Teammates' threads and each push (iteration) come the same
way; the push your vote was on comes from `pull-reviews.json`. The class refuses a pull request the inbox doesn't hold,
and every operation without a sign-in. Draft comments stay in the page's `localStorage` until Post. While a review is
posted, `pull-posting.json` says after each answer what is in Azure DevOps, and the window drops those drafts at the next
launch when it closed before it had the outcome. `postLeft` is the one exception to the inbox: it posts your drafts on a
review that a sync found open and no longer asking you (`Sessions.leftPull`), with no vote. It asks Azure DevOps first
whether the pull request is open and whether the sign-in is who the review began as (`me` on the session's pull request),
and `leftThreads` reads the threads your replies there need
([decision 2099](decisions/2099-drafts-can-go-to-a-pull-request-that-left.md)). Where a draft from an earlier push shows is
worked out in the window (`src/renderer/pulls/follow.ts`) and never kept
([decision 2230](decisions/2230-drafts-follow-their-lines-only-on-screen.md)). How Files
lists the files stays there too, as `moonvane.pullFiles` (`src/renderer/pulls/file-order.ts`).

**Comment counts.** Each sync counts a pull request's open threads and how many of yours were answered: resolved, or
with someone else's word last (`comments` on `Pull`, the package's `comment-counts.ts`). That is one request for each
pull request at every sync, six at a time: a new comment changes nothing in Azure DevOps' list of pull requests and the
threads carry no ETag, so there is no telling which ones to skip. One that can't be read has no count and says why.

**A push after the approval.** On your own pull request a sync also finds what someone else pushed since the newest
approval that stands (`late` on `Pull`). Azure DevOps tells it from the vote notes in the threads and the pushes
(`late-push.ts` in `@moonvane/azure-devops`), GitHub from the approved commits, the commits and the force pushes
(`late-push.ts` in `@moonvane/github`), asked only when an approved one has moved. When it can't be told, `late` says why.
The window keeps the last of those commits you have seen, as `moonvane.pushesSeen` in the page's `localStorage`, and leaves a
seen one out of its inbox (`useUnseen` in `src/renderer/pulls/late-push.ts`), so the list, the counts and the palette agree
([decision 2242](decisions/2242-a-push-after-the-approval-is-yours-to-see.md)).

**Files viewed.** A file you mark viewed is kept in `pull-viewed.json` with its blob id (the package's `viewed.ts`), so a
file that changed since counts as not viewed. The window reads the marks when it opens a review and sends each change
(`viewed`, `markViewed`). The inbox carries how many of a pull request's files to read you have viewed (`viewed` on
`InboxPull`), counted against its last whole diff; generated files count in neither. For a pull request you have started
on, the class reads that diff after a sync once per head, so the count is right after a restart or a push. A pull request
that left the inbox is forgotten, unless its organization couldn't be fully read; so are those another account's sign-in doesn't list. A broken file is set aside as
`pull-viewed.json.corrupt` and the log says so.

**Avatars.** The inbox and the threads name each person's picture by organization and descriptor, taken from the link
Azure DevOps sends; the address itself is dropped, so the sign-in only goes to `dev.azure.com`. The window asks for a
picture by that name (`avatar.ts`) and gets a data URL. Main keeps the pictures in memory until the sign-in changes,
reads them with the last sync's Authorization header, since the Azure CLI takes a second to make one, and logs one
that fails and asks again after the next sync. The window shows the person's initials meanwhile.

**Posting.** Post sends the comments as new threads or replies, then the thread states you set, then your vote, in
that order, and stops at the first failure, answering how much went out so the window keeps only the rest as drafts.
Replies on your own pull requests and their tag *Waiting for Reviewer* (a label on GitHub) go through the same module.
After a Post, a Push or a change of the tag the class asks for a sync, so the inbox shows the new vote, head or tag. A personal access token needs Code (Read & write) for this.

**Merging.** `merge.ts` completes your own pull request ([decision 0061](decisions/0061-merge-from-the-list.md)). It
reads the pull request first and sends nothing when the branch has a commit the window didn't show. It sends the merge
once, then looks for up to ten seconds until Azure DevOps says how it went. The class asks for a sync afterwards.

**Marking a draft ready.** `post.ts` marks your own draft ready for review on either host
([decision 2915](decisions/2915-a-draft-is-marked-ready-from-the-list.md)), only as you press Mark ready in its dialog. Without
an answer it reads the pull request again and says what it finds, and the class asks for a sync afterwards.

**Opening a pull request.** `open-pull.ts` opens a draft for a coordinator's session, only as you press Push in this order
([decision 0088](decisions/0088-moonvane-pushes-on-your-press.md)), and for a cloud session, only as you press Open pull request. It first looks whether one is open from that branch into
that target, and looks again when Azure DevOps gave no answer, so a second press never opens a second one. The class asks for a
sync afterwards.

**New comments on your pull requests.** After each good sync, the class reads the threads of your own pull requests
and keeps the reviewers' comments you have seen in `pull-comments.json`; a pull request seen for the first time counts
all its comments as seen. The rest are its `comments()`, and `onChange` names those a sync just added. A pull request
whose threads can't be read keeps the comments it had, and those of pull requests no longer open are forgotten. The new
comments show in Needs you below the cards, count in its badges and alert as a card does: main's count of what waits
is the cards, the pushes to reviews, the new mentions, the failed builds and the pull requests in `comments()`, as
`commentEntries` in `src/shared/cards.ts` makes one entry of those on the same pull request. Opening the pull request marks them seen (`seen(key)`).

### PR clones

MoonVane keeps one git clone per teammate's repository in the profile ([decision 0012](decisions/0012-pr-clones.md))
and fetches a pull request's source branch into it by URL. The sign-in goes to git in the environment
(`GIT_CONFIG_*`), never on the command line or in the clone's config, with prompts off. A fix session can write that
config, where git finds programs to run, so a fetch or push with the sign-in runs from an empty repository (`apart`) that
shares only the clone's objects. That stops what a session wrote, not a program it left running as the same user. Each pull request gets a
detached worktree at the commit the inbox saw; worktrees of pull requests that left the inbox are removed. Git links a
clone and its worktrees by absolute path, so at launch, before the first sync, `repairCheckouts` links them again in
case the profile folder moved, as the rename to MoonVane did ([decision 0038](decisions/0038-rename-to-moonvane.md)).

Your own pull request also gets a worktree on a local branch named for its source branch, where its session
works ([decision 0023](decisions/0023-fixes-on-your-own-pr.md)). The clone has no remote, so nothing there
can push by itself. Push is the only way out: main fetches the branch again, refuses when Azure DevOps has commits the
fix branch lacks (Bring them in merges them first, undoing a conflict), and pushes without force. The merge's
message names the pull request's branch, not the clone's ref, since everyone in the repository reads it; Claude gets the
message for Solve with Claude's merge the same way.

Where a name is declared is searched in the clone too (`definitions.ts`,
[decision 0049](decisions/0049-search-the-clone-for-definitions.md)): `git grep` over the pull request's commit, from
git's objects rather than a worktree, so no symlink is followed and no path leaves the clone. The code is a teammate's,
so nothing of it runs: git gets an argument list and no shell, with hooks off and no fetching, and the name as fixed
text. Main keeps the lines that look like declarations and sends at most 12 files; the window, which has the grammars,
picks among them. A search ends after 10 seconds, or when the next one starts.

### Stopping a read-only host

Cancelling an ask, running out of time and quitting MoonVane all end a read-only host with `stopHost` in core's
`host-ask.ts`. It posts a stop message, which waits until the process is up, since Electron's `kill` does nothing before
that and gives a Windows process no signal to act on. The host ends its query, which closes Claude Code's input; Claude
Code gets a second to leave, and where there are signals the Agent SDK then sends it SIGTERM as the host exits. Main
kills a host that is still there after 2 seconds, or as soon as it is up when it starts later than that. Quitting waits
for the hosts beside the sessions, for at most 3 seconds.

### Claude on pull requests

Every Claude query on a pull request runs in core's read-only host (`read-only-host`, `runReadOnly` in core) forked in
that pull request's worktree: Read, Grep and Glob, no persisted session, no settings or memory, with a 10-minute child limit and
`askHost`'s watchdog behind it. The `AzureDevOps` class runs them all: it checks the pull request out, lists its
changed files, builds the `ReadOnlyRequest` (`first-read.ts`, `pull-ask.ts`), asks the host through core's `askHost`,
and checks the structured output once. Main forks the read-only host in Electron's `utilityProcess`. Settings › Accounts
can turn code reading off, or opt out a repository (`neverRead`), and then none of these run; the class reads those
settings through `readSettings()` before the checkout, after it and once Claude has answered, and drops the queued
first reads when they change. An answer about a worktree that moved to another commit meanwhile isn't kept.

- **First read.** After each sync, the class reads the pull requests waiting on you whose head has no read yet, one
  at a time, and removes the worktrees of pull requests no longer open. A read is a summary, chapters that hold every
  changed file once, the order to read the files in, suggested comments, and a walkthrough: a lead and at most 8 steps, each a few
  sentences about at most 20 lines of a changed file, with notes on lines and a likely bug or a question. Claude names
  the lines and never quotes them, so the window can show the real code. The prompt holds the changed lines (`changes.ts`),
  since Claude's tools can't show what was removed: up to 60,000 characters, the smallest files first, without
  generated files. It also holds the repository's own rules for those files (`.claude/rules`), as the target branch has
  them (`rules.ts` in core and in `reads/`, [decision 2561](decisions/2561-the-first-read-goes-by-the-target-branchs-rules.md)). When the diff is of a newer push than the worktree is at, the read waits for the next sync. The read also keeps what Claude saw of each file, from its Read calls and not from what it says, and how many of its changed lines the prompt left out. A
  big pull request, with more than 20 files to read or too many changes for one prompt, is read in parts (`big-read.ts`,
  [decision 2284](decisions/2284-big-pull-requests-are-read-in-chapters.md)): one ask splits it into chapters, each
  chapter gets an ask of its own, three at a time, and a last one looks across them. A chapter that fails
  leaves the others and is kept as missed, with why, and `pulls:read-again` asks only for what is missing. While it reads, the inbox
  carries what it has so far: the split, the comments, and where it is with each chapter. That stays when the last ask
  fails. A pull request that changes other files than its chapters hold, as with another target branch, is split anew. Reads are kept per pull request and head
  in `first-reads.json`; a failed one isn't tried again for that head until you press Read again (`pulls:read-again`) or restart. No sync reads your own pull
  requests: opening the review of one asks for its read (`pulls:read`), next in line, and it is read again at each
  push until sign-out or a restart. The reads go in about the order of the list (`placeOf` in `first-reads.ts`): a push
  since your review, the others that ask you, those that ask your team, drafts, then dependency updates, each the
  oldest first. Start review (`pulls:review`) moves a teammate's that is in line to the front, and so does showing its
  review again (`pulls:read-next`), such as after a push or a restart.

- **Read a push.** What a push changed against an earlier one, and whether it answers each open thread, with a reply
  you could post. Kept in memory per pull request and range.

- **Next steps on your pull request.** A step per reviewer thread (fix, one-line, answer or push back), with a draft
  reply for the last two. Asked again when the head or a thread's comment count changes.

## GitHub

GitHub is a second source beside Azure DevOps ([decision 2054](decisions/2054-github-is-a-second-source.md)), in
`packages/github`. The two never import each other; what is true of any pull request is in `packages/pulls`. The window
imports only `@moonvane/github/protocol`.

Main holds one `GitHub` (`github.ts`). It reads nothing until you press Use the GitHub CLI in Settings › Accounts. From
then on it runs a sync process (`sync.ts`, driven by `sync-child.ts`), asked every 5 minutes and after each change of the
repositories you track. The token comes from `gh auth token` for each read and goes to the sync process, never to a file,
the log or the window. A repository is known by GitHub's number for it, so one that is renamed stays tracked.

One read asks who the sign-in is and which of the tracked repositories it still reaches, then searches for the open
pull requests you wrote, that ask you or a team of yours, or that you reviewed (`pulls.ts`). GitHub answers for every
repository you reach, so the ones you don't track are dropped before the details are read. The search finds a new pull
request only after some minutes, so main names those MoonVane opened in the last half hour. GitHub says itself who is
waited for: a request goes away once you review, and a review names its commit. So the group each pull request is in
comes from GitHub, with no file of MoonVane's own.

After them the read lists the open issues assigned to you (`issues.ts`). An issue stands in a group by its status on
GitHub. Statuses are a public preview that not every repository has. Without one it goes by the open pull requests that
close it, as GitHub moves a status by itself: none means next, a draft means in progress, and one that is ready means it
waits for others.

An issue has a work item's shape, with `owner/repository` for its organization
([decision 2110](decisions/2110-an-issue-goes-through-works-own-code.md)), so it goes through the channels and views of
Work. `bothItems` in `src/main/github/issues.ts` asks GitHub about an issue (`issue.ts`) and Azure DevOps about any other
item. The window joins both lists (`bothWork` in `src/renderer/devops/host.ts`). *All items* asks each place for itself:
`search:issues` pages through the repositories you track, or one of them (`search.ts`), and `src/renderer/devops/search/both.ts` puts
the two in one order, no further than both have been read. The last list and the issues you opened are kept in the
profile's `github/issues.json` (`kept-issues.ts`) and shown until GitHub answers.

A session from an issue starts as one from a work item does. Its folder is the one you started in last for the
repository, else the first of the folders you have worked in with that repository among its remotes (`folderOnGitHub` in
`src/main/sessions/repository.ts`). The issue's text stands inside one `<github>` element, and nothing in it can end it.

The read ends with what else waits for you, and each part fails alone. `discussions.ts` lists the discussions on issues
and pull requests that name you, and those on your own issues. GitHub's search finds more than that, so MoonVane reads the
comments itself: a name in code, in a quote or in a team's handle isn't a mention. In a pull request each review thread
is answered for itself. `builds.ts` lists the GitHub Actions runs you started in the last 14 days, and keeps the latest of
each workflow and branch when it failed. GitHub's log has no step of its own, so the failed step's part is cut out by its
times. A check that another service ran on your open pull request has only its link.

Pipelines are read apart from the sync, in main and only when asked: `runs/runs.ts` lists the last 50 runs in each
repository you track and the last 50 on its default branch, whoever started them, and how many jobs a running one has
done. Each question carries the tag of its last answer (`readAgain` in `rest.ts`), and an answer that is still the same
doesn't count against GitHub's 5,000 an hour. GitHub has a job's log only once that job ends, also while its run goes on,
so a job says whether it has one. Only runs of a repository you track can be opened.

`waits.ts` holds both as `packages/pulls` does for Azure DevOps: `MentionNotes` tells new mentions from old, in the
profile's `github/mentions.json`, and `BuildCauses` asks Claude why each build failed, unless Claude may not read the
repository. `waitsOnGitHub` in `src/shared/github-waits.ts` gives them the shape that Azure DevOps' have, so Needs you, its
alerts, Work and *Threads* show both with one code.

A pull request's files, pushes and threads are read when the window asks (`pulls:diff`, `pulls:iterations`,
`pulls:threads`). `servePulls` asks the class of the place that the key says (`hostOfKey`): GitHub numbers its repositories, and Azure
DevOps gives each a GUID. `bothHosts` in `src/main/pulls/both-hosts.ts` does the same for the sessions and History. The files come from
git, not from GitHub's API, which leaves out large ones: MoonVane fetches the commits into a clone in the profile's
`github` folder and compares them there (`pushes.ts`). A fork needs nothing more, since GitHub keeps every pull request's
commits in the repository it goes to. GitHub keeps no list of pushes, so they are told from its timeline: the commits
before and after each force push, those people reviewed, and the last. Each gets a ref of its own in the clone, so
what is new since your review still shows after a force push, without what a rebase brought from the target. When
neither GitHub nor the clone has the commit you reviewed, no push says *you reviewed* and the review shows every change.
What people said on the whole pull request is a thread with the state `comment` (`threads.ts`), since nobody can resolve
it. On Azure DevOps, one there without a state gets the same: a program can post it so.

When GitHub asks MoonVane to wait, nothing is read until then. A read that fails keeps the last one that worked, and
Settings says why and what to do. A pull request that can't be read is left out alone. What GitHub left out, such as
an organization that asks for its own sign-in, is said beside what came. The window puts both places' pull requests in
one inbox (`bothInboxes` in `src/renderer/pulls/host.ts`), and says which of the two failed or is still being read.
Try again in the list (`pulls:sync`) reads GitHub again too. What the window calls things goes by the same key
(`host.ts`).

Claude's first read, its read of a push and the review session are Azure DevOps' own: `CodeReads` in `packages/pulls` asks
Claude, and each class gives it the checkout and the changed files. Claude reads in a worktree of the clone in the
`github` folder, under the same rules in Settings › Accounts. A review session's worktree moves with each push, and once
its pull request leaves the list, GitHub is asked how it ended, but not while a read failed or left a repository out.

**Opening a draft.** `GitHub.openDraft` (`open-pull.ts`) opens a draft pull request from a branch that is on GitHub, or gives
the one that is open from it into the same target already, so a branch never gets two. The repository needn't be one you
track. When GitHub refuses, it says that the repository doesn't allow drafts, which branch isn't there, or GitHub's own
reason. When no answer comes, it looks whether the pull request is there. A coordinator's Landing calls it, and Open PR.

**Open PR.** `session-pull.ts` (`src/main/pulls/`) finds the pull request of a branch for the strip over a session you
started yourself, and opens one from its sheet, on either host through `landing-pulls.ts`. The lists have only open ones of what
you track, so without one there it asks the host (`pullFrom`), and for a fork also the repository it was forked from: a branch whose last one ended has Open PR again only once it has
newer commits. The window asks again after each read of a host, each turn and each push (`use-session-pull.ts`).

Only what you press sends anything to GitHub (`post.ts` and `merge.ts` for pull requests). With Post, your comments on lines and your verdict go as one review, so GitHub takes all
of them or none; then your replies go, then the threads you resolved. The review is on the commit you read, also when
someone pushed since. After a force push GitHub no longer takes that commit: the review goes on the latest one, each
comment on the line it moved to. GitHub refuses a review for one comment on a line outside the changes it shows, so
such a comment, and one whose line is gone, goes in the review's own text (`place.ts`), and the sheet says so. A verdict
that went out before a reply stopped is remembered with the drafts, so that it isn't sent twice. When no answer comes,
MoonVane looks for the review on GitHub and offers to send again only when it isn't there. Before each Post it asks
GitHub who the sign-in is, so that a review isn't sent as someone else. How far a post came is kept in
`pull-posting.json` as for Azure DevOps (`PostingReviews` in `packages/pulls`). Drafts left on a pull request that no
longer asks you go the same way without a verdict, once GitHub says that it is open and that you are who began the review
([decision 2099](decisions/2099-drafts-can-go-to-a-pull-request-that-left.md)).

Your own pull request is worked on as one on Azure DevOps: its session is in a worktree with no remote, and only Push
sends its commits, never forced. They go to the branch itself, which can be in a fork, where the read says so (`fork`);
the target is fetched from the repository the pull request goes to. After each read MoonVane reads the threads of your own for
comments you haven't seen (`pull-comments.json`), and main joins them with those from Azure DevOps (`both-hosts.ts`).
Reply answers in the thread and can resolve it. Set Waiting for Reviewer adds the label of that
name, which GitHub makes the first time a repository gets it, and Take off removes it. Each of these too asks GitHub first who the sign-in is.

Merging your own goes by the rules of [decision 0061](decisions/0061-merge-from-the-list.md) and
[2118](decisions/2118-the-merge-button-says-how-it-merges-on-github.md), in `merge.ts`. Main compares
the commit you saw with GitHub's before it sends, and GitHub compares it again when it merges. GitHub answers with an id
and merges after that (`merge-async`), so main looks for up to ten seconds how it went, and passes on the rule GitHub
names when it says no. One GitHub is still at after that answers `merging`. Main then follows it for up to ten minutes, and
its row says *Merge sent* (`sent` in `HowToMerge`) until it is merged or in the queue. When it comes to nothing the row
gets its button back, and a banner over the window says why. A branch you chose to delete goes only once it is merged, and only without a newer push. Where the
target has a merge queue the same request puts it there. Each read brings its place in the queue, or why it was thrown
out while that is the last thing that happened to it.

**Writing to an issue.** Only `issue-write.ts` in `packages/github` does, for what you approved on the sheet that shows
it ([decision 0059](decisions/0059-devops-sends-only-from-a-sheet.md)). `IssueWrites` in `src/main/github/issue-writes.ts`
sends one change to an issue at a time. GitHub refuses no change to an issue that is newer than the one you saw, so the
issue is read right before: when what you change was changed, nothing is sent and you are asked. A comment or a change
that got no answer is looked for before it is sent again. Who has the issue goes out as everyone who is to have it, by
their logins (`loginsOf`), and its milestone as the `sprint` it is to be in; GitHub's ids for them are looked up right
before. A change goes out before the comment that comes with it, so
when only the comment fails you are told that the change is made. Without network it waits in `github/outbox.json`, under
the rules of [changes that wait](#azure-devops) and with the same `Outbox`, but it is never dropped for you: while the
CLI is signed in as someone else, or you don't use GitHub, it stays and nothing goes out.

**Sub-issues.** Claude suggests them from the issue's text, and from its discussion where Settings lets it read those, in
an empty folder and without tools (`sub-issues.ts`). What you approve is made one after the other, as
[tasks](#azure-devops) are: main stops at the first that isn't made, says which are, and looks for one of yours with the
same title before it makes any again. They don't wait for a connection.

**Claude's words on an issue.** `issue-words.ts` in `packages/github` has Claude draft your reply and sum up a long
discussion with the requests that [work items](#azure-devops) use. A draft goes by the code of the open pull
request that was linked to the issue last, of those in your list that Claude may read; else by the issue alone, without
tools. Of a very long discussion Claude gets the newest part. What Claude wrote is dropped when you stop using GitHub or sign in as someone else.

## Logs and feedback

**Logs.** Main writes one file per process in the logs folder (`~/Library/Logs/MoonVane` on macOS,
`~/.config/moonvane/logs` on Linux): `main.log`, and `session-<id>.log` for each host's stdout and stderr. Only main
writes them, so no two processes rotate one file. Each rotates before 1 MB and keeps two old files
([decision 0005](decisions/0005-own-log-files.md)). An error the user sees is logged with its stack under a
six-character id and shown in a dismissible inline banner under the title bar (`ErrorBannerQueue` in
`src/main/app/error-banner.ts`, buffered until the window mounts); a native error box is used only for a fatal startup failure
before a window can open, and for a window that can't be drawn again. Help › Copy diagnostics puts the versions, the OS, each session's state,
what MoonVane [used in the last day](#performance) and the end of `main.log` on the clipboard.

**A view that can't be drawn.** An error that a component throws would have React take down the whole window. So each
view stands in an `ErrorBoundary`: the pages beside the sidebar, each session, each review and the Plan pane. Another
one round the whole window, Settings and the answer panel catches the rest. It says so in the view's place, with
the error under *What went wrong*, and sends it to `main.log` (`view:failed`). **Show it again** draws the view anew. Main logs a page whose process ended
by itself (`render-process-gone`). It loads the main window's again and says so in a banner (`pageEnded` in
`src/main/windows/main-windows.ts`); one that ends again within a minute stays as it is, and a dialog says so.

**Feedback.** Help › Send feedback… (⇧⌘F) captures the main window and opens it in a full-window editor where the user
marks it and writes what happened. Main checks the report, adds the version, commit and diagnostics, saves it under
`userData/feedback/<time>/`, then files an issue in `snuffish-labs/moonvane` labelled `feedback` with the user's own `gh`
token, which it never stores. Without `gh`, or when GitHub refuses, the folder is still saved and the status bar says
why. Every text that leaves the machine goes through `redact`: the home folder as `~`, token shapes removed
([decision 0014](decisions/0014-feedback-goes-to-a-folder-and-an-issue.md)).

## Performance

**What a reading is.** `Performance` reads the system's process table and `Usage` sorts it: each process belongs to the
nearest one over it that is known, and stays there when that one ends. A reading has to have seen the two together: what
a command leaves running when it ends within 30 seconds can be missed. Known are Electron's own processes
(`electron-processes.ts` says which is the window, a drawing or a host), each session's Claude Code, its terminals and
its app's servers. The hosts are shared by all sessions, so they count as MoonVane's. CPU is the difference in CPU time since the
reading before, and memory what would come free, with what forks share split between them ([decision 2452](decisions/2452-moonvane-keeps-what-it-uses.md)).

**Where the numbers come from.** On Linux from `/proc`. On macOS from `dist/native/mac-processes`, which
`scripts/mac-processes.ts` builds from C and main runs once per reading. A process's name comes from its arguments, read once
when it is new, and only the program's name or script is kept.

**What a session started.** The Agent SDK starts Claude Code and doesn't say so. Core listens to Node's `child_process`
channel in the session host, and the session that is running at that moment tells main the pid (`started`). So does a
command you run with `!`. What main itself starts, such as git, is `other`. The system adds what a process used to who
started it once it ends, so "Ended commands" is a row of its own in each part and session, and Claude Code isn't charged
for the tests it ran. Main's is under `other`, and the session host's under the session whose command ended (sessions
that each had one share it alike).

**The record.** `Recorder` writes a line every 30 seconds to the profile's `performance` folder, with the slow moments
since the last one. [Its fields](reference/profile.md#performance) are documented so that a session can read it. A
reading that fails is in `main.log` once, until it fails in another way.

**Slow moments.** `MainWatch` looks every 100 ms whether main was held up for 250 ms or more, and which call from a page
took longest. A Mac may let an app in the background wait, so then it counts only when main worked for a fifth of it. The
time the computer slept doesn't count. The window's own come from the preload's `long-animation-frame` observer
(`performance:slow`), with the view it showed.

**What shows it.** `servePerformance` gives the window at most 160 steps (`timelineOf`), however long the time, each with
the most of it, so a short burst shows in a week too. The Performance view asks for that again as often as a step is long,
and every two seconds for what is used now, with a reader of its own, so it takes nothing from the record. The line at
the sidebar's foot gets the last hour with each reading. Main keeps that hour in memory; the rest is read from the files
when it is asked for, 500 lines at a time, so that nothing else has to wait.

**A session that improves MoonVane** starts on a press alone. Main finds the checkout among the folders you worked in, by
its remote on GitHub, and writes the readings of that time beside the record (`performance:improve`). The window then
starts a session there that may read the record's folder too, and sends it the task of `src/renderer/performance/task.ts`.

## Core and features

`packages/core` (`@moonvane/core`) is the Claude Code session host and shared runtime: the Agent SDK stream, the
subagent tracker, cards and their broker, AG-UI DSL surface state and broker (`surfaces/`), `SessionHub` and
`session-host.ts` (`session/`), the chat transcript, billing checks, past sessions from Claude Code's transcripts,
plans and handoffs, the read-only host, the review's git diffs (`review/diff.ts`), the profile's JSON files
(`@moonvane/core/json-file`), and the generic session-host runtime primitives in `runtime/` (`lifecycle.ts`, `lock.ts`,
`process.ts`, `session-store.ts`, `last-session.ts`, `shell-quote.ts`, `tabs.ts`). `packages/dsl` (`@moonvane/dsl`) defines the
indentation-based surface DSL parser, typed AST, schema validator, patch engine and reply serializer shared by the host
and renderer. Main, `@moonvane/pulls` and `@moonvane/azure-devops` import core's lean subpaths
(`checklist-store`, `cwd`, `default-model`, `diff`, `env`,
`git-feeds`, `handoff`, `history`, `host-ask`, `json-file`, `last-session`, `lifecycle`, `lock`, `plan`, `plan-draft`, `process`,
`protocol`, `read-only`, `session-store`, `shell-quote`, `tabs`) so callers never pull the Agent SDK at launch. At run time both
packages load from their built `dist` (`npm run core:build`, part of `npm run build`).

A feature (`packages/core/src/feature.ts`) gives a session provider-neutral `ToolGroup` descriptors, `beforeTurn`
context hooks, a prompt to append and an optional plugin folder. `SessionHost` runs each session through a
`SessionProvider` (`packages/core/src/providers/provider.ts`): `ClaudeProvider` wraps those tool groups in Claude Agent
SDK in-process MCP servers (`packages/core/src/claude-code/feature.ts`), while non-Claude providers serve them over
loopback Streamable HTTP (`packages/core/src/mcp/local-bridge.ts`). The session host combines the AG-UI surface feature
(`packages/core/src/surfaces/feature.ts`), the checklist's tools, the `phase_done` and `work_done` tools (and `report`
and `read_notes`, for a coordinator's session), plus Claude-only lifecycle hooks (`PreCompact`, `PreToolUse`).

A feature imports only core's public exports. Its main-side code is one class in its package, and main passes in
everything that needs Electron ([decision 0027](decisions/0027-azure-devops-class-and-core-helpers.md)). For
Azure DevOps that class is `AzureDevOps`, which the steps under *Azure DevOps out of main* in the
[plan](design/plan-done.md#azure-devops-out-of-main) built. It holds the sign-in, the sync, the inbox, the operations on
one pull request, Claude's reads of them and new comments on your own pull requests; main keeps only the parsing at
the edge and its reactions. No general app-area contract exists: the class's interface is the PR inbox's, and a
general one waits for a second caller.

## Tests

`npm test` runs Vitest. MoonVane's integration tests start `@moonvane/core`'s real `SessionHub` and talk to it through
the same port a host uses; `tests/main/needs-you/needs-you.test.ts` answers a real `AskUserQuestion` card that way. Only what
crosses a process or the network is faked. CI also launches the built app under Xvfb (`npm run test:smoke`), runs
axe-core and screenshots over the component gallery (`npm run test:visual`), and holds startup, memory and bundle
size to their budgets. The full list is in [Development › What CI checks](development.md#what-ci-checks).

## Packaging

`electron-builder.yml` builds an ad-hoc signed macOS app (zip) and a Linux AppImage
([decision 0003](decisions/0003-tech-stack.md)); the Package workflow builds both from `main` and checks that the
packaged app starts the packaged session host. A server gets a `tar.gz` without Electron, with a Node of its own
(`scripts/server-package.mjs`, [decision 2886](decisions/2886-a-server-gets-one-file-with-its-own-node.md)). MoonVane's code goes in `app.asar`, with its production dependencies in
`app.asar/node_modules`. Those include the workspace packages main imports (`@moonvane/dsl`, `@moonvane/core`,
`@moonvane/pulls` and `@moonvane/azure-devops`), which is why they are in the root `dependencies`, not `devDependencies`; the Package workflow
checks that the packaged main loads all four. `@moonvane/core` and its production dependencies go beside `app.asar` in
`resources/core/node_modules` (staged from the workspace lockfile by `npm run core:deps`), and the Azure DevOps sync in
`resources/azure-devops`. Electron's fuses are set at packaging: no `runAsNode`, no `NODE_OPTIONS`, no `--inspect`, the
app only from an asar with its integrity checked, and cookies encrypted. The Release workflow builds the app again with
its version in it and publishes both files ([Release MoonVane](development.md#release-moonvane)). There is no auto-update.

`npm run package` writes the commit it builds from into the packaged `package.json`, as `commit`. With it `NewerBuilds`
(`src/main/updates/newer-build.ts`) compares that commit with the newest release's and tells the window what the release has
over it. It asks GitHub without a sign-in, at launch and every hour, and sends nothing but that commit
([decision 2403](decisions/2403-moonvane-asks-github-for-newer-builds.md),
[2850](decisions/2850-the-newer-build-notice-follows-releases.md)). It tells of nothing when there is no release, when the
running build isn't an ancestor of the newest one, and in a checkout, which has no `commit`. A look that fails is in
`main.log` only. The release you said Not this one to is in the profile's `newer-build.json`.

## Not yet

- **Notifications on a Mac.** An unsigned build from `npm start` gets none: `Notification` fails with
  `UNErrorDomain` error 1, and the Dock badge and bounce stand in. The packaged app is ad-hoc signed as
  `com.snuffish.moonvane`, which should fix that; its notification buttons are not yet checked on a Mac.

- **Back to CLI** hands the session to a terminal; MoonVane could pass `--return-to desktop` or its own target.
