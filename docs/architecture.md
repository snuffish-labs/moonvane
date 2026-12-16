# Architecture

Klådler is an Electron window around Visual Companion (`vc`, in `packages/vc` since plan phase 0a),
as an alternative to opening vc in a browser tab or using the Claude desktop app. vc is unchanged: Klådler
runs it in a utilityProcess (plan 0d1) and is one more client of its loopback server.

```mermaid
flowchart LR
  subgraph "Klådler (Electron)"
    Main["Main process<br/>src/main.ts"]
    Win["BrowserWindow<br/>Klådler's renderer on app://kladler<br/>(vc's session view inside)"]
    Watch["Needs you queue<br/>src/needs-you.ts<br/>(a CardWatcher per session)"]
    Main --> Win
    Main --> Watch
    Pre["Preload<br/>src/preload.cts"]
    Win --- Pre
  end
  VC["vc session host<br/>(utilityProcess, 127.0.0.1)"]
  Main -->|"utilityProcess.fork, wait for ready"| VC
  Pre -->|"session:connect (IPC)"| Main
  Win <-->|"MessageChannelMain port: the Hub's messages (the page's own tab)"| VC
  Watch <-->|"utilityProcess port (cards, answers)"| VC
  Watch -->|"Notification + actions"| OS["macOS Notification Center"]
```

## Pieces

| Part | Files | Job |
| --- | --- | --- |
| Main process | `src/main.ts` | Picks the project folder (`--dir`, `KLADLER_DIR`, else a folder dialog; a missing folder is an error before vc starts), starts the first session in it, serves Klådler's page (`dist/renderer`, at `app://kladler`) and opens the window on it once that session is ready, follows each session's cards, and stops every session when the app quits. The only file that imports Electron. |
| Sessions | `src/sessions.ts` (`Sessions`), `src/shell.ts` (`vcHost`), `src/main.ts` (`sessionsFor`, `serveSessions`) | Plan step 2a: each session is vc's session host module (`dist/server/cli/host.js` in `$VC_HOME`, else `packages/vc`) forked in a `utilityProcess` of its own (`serviceName` "vc session") on Electron's own Node, so a launch from Finder needs no Node on `PATH`, and Electron reaps it when the app quits. `Sessions` starts, stops and restarts them and keeps the list (id, folder, starting, running or stopped, exit code, error); it takes `fork` from main, so it has no Electron import. A session is ready once its host posts `ready` on its parent port (plan 0d5a); one that ends first fails `start` with the end of its stderr, and one that dies later stays listed as stopped and is shown in an error dialog. Its host tells main the Claude Code session it runs (`HostMsg` `session`), and a restart forks the host with `--resume <id>`, so the conversation goes on where it was, after a crash too (plan 7b); the window's page reconnects to it on its own. The first session starts in the launch folder, and the window opens once it is ready. Arguments after `--` go to every session's vc. A missing build is an error that says to run `npm run vc:build`. |
| Review | `src/diff.ts` (`snapshot`, `diffSince`, `branchBase`), `src/review.ts` (`Reviews`), `src/main.ts` (`serveReview`) | Plan step 6: what Claude changed, from git. A point in time is a git tree written from a copy of the index, so untracked files count and the user's staging is untouched ([decision 0009](decisions/0009-diff-snapshots.md)). `Reviews` keeps each session's folder as it was when the session first appeared (a restart keeps it) and answers the page's `kladler.review.diff(sessionId, scope)` (`review:diff`): This turn diffs from the folder as it was when the latest turn started, Since my review from when the page last called `kladler.review.reviewed` (`review:done`, after Approve or Request changes), (the host's `turn` message, posted when the session turns busy), Whole session from that first point, Branch vs main from the merge base with `origin/HEAD`, `main` or `master`. Main runs it, not the core package: the packaged main has only `dist`, no `node_modules`. A folder outside git fails only the diff, with git's message. |
| Page | `src/main.ts` (`servePage`), `src/shell.ts` (`pageFile`, `PAGE_CSP`), `src/renderer` | The renderer draws the window's chrome (`src/renderer/window`, plan 2b1: the title bar, the sidebar with a row per session and ⌘1–9, the footer) and makes the window's `Session` (vc's `createSession`: the connection over the session port, the reduced state and the chat stream) and mounts vc's session view with it. The window loads `app://kladler/`, a standard, secure scheme that main serves from Klådler's renderer build (`dist/renderer`, from `src/renderer` with `vite.renderer.config.ts`): `index.html` and `/assets/<name>` only, with vc's content security policy, frames from any 127.0.0.1 port. vc's process gets `KLADLER_PAGE_ORIGIN`, so its screens and Live let that origin frame them, and `KLADLER_LIVE_KEY`, a random key main also puts on the page's own loopback frame loads as `x-kladler-live`, so the Live port lets the cross-site page in; the Live proxy then makes the app's cookies `SameSite=None; Secure` so a login sticks in the third-party frame ([decision 0008](decisions/0008-page-from-kladler.md)). `src/renderer/chat` holds Klådler's chat: the renderer passes `ChatColumn` (the chat log and the message box) to vc's session view, which renders it in its chat slot (`packages/vc/src/web/chat-slot.ts`) with the session's messages, open cards, draft and actions (plan 0d4c2c2, 0d4c3). A question option's preview is HTML from Claude, framed with an empty `sandbox` and a content security policy that allows no scripts or network (`previewDoc` in `@kladler/core/protocol`). The window keeps a vc view per session (`src/renderer/session-views.tsx`, `SessionViews`): each mounts the first time its session is shown and then stays, hidden behind the shown one, so switching keeps its screens and Live loaded; a hidden view's hotkeys and alerts are off (`mountSessionView` returns `show(visible)`, plan 3b4). |
| Window | `src/main.ts` (`createWindow`), `src/shell.ts` (`staysInWindow`, `opensExternally`, `onWindowClose`) | `contextIsolation`, `sandbox`, no Node in the page. On macOS the system title bar is hidden (`hiddenInset`) and the traffic lights sit inside the renderer's own title bar, which moves the window; Linux keeps its system frame for now. Top-level navigation stays on the page's scheme and host; `http(s)` links and `window.open` go to the system browser, other schemes nowhere. Screens, the Live pane and surfaces are frames, so they keep vc's own port isolation. `backgroundThrottling: false` keeps the page's timers and socket at full speed while hidden or minimised. |
| Session port | `src/main.ts` (`serveSessions`), `src/preload.cts`; vc's `src/server/host-port.ts` (`connectTab`), `src/web/state/socket.ts` | Plan 0d3: the page talks to its session over a port, not a WebSocket. The preload gives the page `kladler.connect(id?)`, which asks main over IPC (`session:connect`) for a port to that session, the first one when it names none, and the session list and intents of step 2a: `kladler.sessions(fn)` (the list now and on every change, `sessions:list` and `sessions:changed`), `start(folder, mode?)` (a permission mode from the New session sheet, checked in main, passed to vc as `--permission-mode` and kept for restarts), `stop(id)` and `restart(id)` (`session:start`, `session:stop`, `session:restart`), and for starting one (step 5) `pickFolder()` (the system's folder picker, `folders:pick`) and `recentFolders()` (the folders Claude Code worked in that still exist, newest first, from its session history through core's `listHistory` and `recentFolders`, `folders:recent`). Main answers only the window's top frame on the page's origin. Main checks that the ask comes from the window's top frame on the page's origin, makes a `MessageChannelMain`, posts one end to vc's process with a `tab` message and the other to the page (`session:port`); it keeps neither end. The preload posts the port to the page's own origin, and vc makes it a tab of the Hub. Both ways carry the Hub's own messages as JSON text, the same as the socket's (decision: reuse the Hub's protocol, no new session API). Each ask is a new tab, so a reloaded page asks again; the tab leaves when the page's end closes. vc's end-to-end tests give the page its session the same way, through a Playwright binding to a Hub tab (`bridgeSession` in `tests/e2e/page.ts`). vc has no `/ws` and no app port: its host runs only with Klådler's port. |
| Minimise and close | `onWindowClose` | Minimising changes nothing for vc. On macOS, closing the window hides it: vc, Claude Code and open cards keep running, and the Dock icon (`activate`) shows it again. Cmd+Q (`before-quit`) sends vc's process SIGTERM, which denies open cards and stops Claude Code. Elsewhere closing quits. |
| Needs you bridge | `src/ipc.ts` (types), `src/preload.cts`, `src/main.ts` (`serveNeedsYou`) | The page's `kladler.needsYou`: `onQueue` gets the queue now (`needs-you:get`) and then each change main pushes (`needs-you:queue`); `answer` (`needs-you:answer`) sends an answer to a card's session, its shape checked in main (`answerMsgOf`); `next` (`needs-you:next`) is ⌘J's next card. Main serves these only to the window's top frame on the page's origin, as it does the session port. |
| Cards from the main process | `src/needs-you.ts`, `src/card-watcher.ts`, `src/cards.ts`; vc's `src/server/host-port.ts` | vc's session, run in a utilityProcess, connects its parent port to the Hub as one more tab (`connectHostPort`) and posts the open cards to main as typed messages (`HostMsg` in `@kladler/core/protocol`: the list, `card`, `card-closed`; also `ready`, and `session` with Claude Code's session id for a restart). A `CardWatcher` per session checks each message where it enters, keeps that session's open cards, and posts a `MainMsg` answer for a card that is still open. When the process exits, every card closes. `NeedsYou` (plan step 4) keeps one queue of every session's cards in the order they came: main sets the Dock badge to its length, bounces the Dock once when it fills while the window is out of sight, and walks it for ⌘J (`next`). A session watched again under the same id (a restart) drops the old process's cards and ignores its later messages. |
| Notifications | `src/cards.ts` (`noticeFor`, `answerFor`), `shouldNotify` | A card notifies unless the window is shown, restored and focused. Buttons only where one press is a whole answer: Allow and Deny on an approval (Always adds a permission rule, so it stays in the window), and the options of a card with one single-select question of at most 4 options. A trust prompt, several questions or a multi-select question only open the window. Clicking a notification shows the window; a card closed anywhere closes its notification; focusing the window clears them all. A button for a card answered meanwhile opens the window instead. |
| Core | `packages/core` (`@kladler/core`) | The Claude Code session without vc or a window (plan phase 0b), filled one area at a time: so far the SDK stream glue (`agui.ts`), the subagent tracker, the cards and their broker, the chat transcript, the agent session with its billing checks (`agent.ts`, `env.ts`), past sessions from Claude Code's transcripts (`history.ts`, `cwd.ts`), and the rules for what a session switch starts (`switch.ts`). vc passes its own MCP server, hooks and plugin folder in. vc imports it; tests and typechecks read its source (the `@kladler/source` condition, or an alias in vc's Vitest configs), and at run time it is the built `dist` (`npm run core:build`, part of `npm run vc:build`). It is held to Klådler's Biome, Knip and tsconfig rules. |
| Feature contract | `packages/core/src/feature.ts` (`Feature`), `packages/vc/src/server/feature.ts` (`vcFeature`) | What a feature gives one session: in-process MCP servers, SDK hooks, a prompt append and a Claude Code plugin folder. The core's `Agent` merges it into the `query()` options; a session without one is plain Claude Code. vc is the only feature: its `show_screen` tools, the contract and mixed-pick hooks, `prompt.md` plus the repository's decision records, and the `/vc:*` skills. Renderer panes join the contract in 0d, with Klådler's first renderer. |
| Logs | `src/log.ts` (`openLog`, `withErrorId`) | One file per process in Electron's logs folder (`~/Library/Logs/Klådler` on macOS, `~/.config/kladler/logs` on Linux, inside the profile folder that decision 0006 gives Klådler there): `main.log` for the main process, `session-<id>.log` for each session's stdout and stderr (plan 7b), written only by main, so no two processes rotate one file. Ids count from 1 each launch, so a later launch's session 1 appends to the same file after a `started` line. Each rotates before 1 MB and keeps two old files (decision 0005). An error the user sees (vc failing to start, an uncaught exception or rejection in main) is logged with its stack under a six-character id, and the dialog shows that id. Help › Reveal logs shows `main.log` in Finder or the file manager. |

## Why main is a tab

vc counts each WebSocket, and each port from Klådler's window, as a tab. When the last tab has been gone for 30 s it settles `tab-lost`: open
approval and question cards are denied and a waiting screen is cancelled
(`src/server/session/pending-work.ts` in vc). The main process's port is a tab that lives as long as the
session's process, so a hidden window, a minimised window or a page reload never ends the user's open cards. The
integration test `keeps a card open while only the main process is connected` checks this against vc's real Hub.

## Tests

`npm test` runs Vitest. `tests/cards.test.ts` and `tests/shell.test.ts` cover the pure parts.
`tests/card-watcher.test.ts` starts vc's real `Hub` from source (the workspace's `packages/vc`, or `VC_HOME` for
another copy), joins it to a `CardWatcher` through `connectHostPort`, and answers a real `AskUserQuestion` card. CI runs them next to
vc's own unit and end-to-end tests. `npm run test:visual` (`tests/visual`) serves the built component gallery with `vite preview`, screenshots its
Mocha and Latte halves and runs axe-core over it in Chromium. Electron itself is not started in CI
(`ELECTRON_SKIP_BINARY_DOWNLOAD`); the window was smoke-tested by hand under Xvfb.

## Packaging

`electron-builder.yml` builds an ad-hoc signed macOS app (zip) and a Linux AppImage (decision 0003); the
**Package** workflow builds both from `main`. Klådler's code goes in `app.asar`; vc goes beside it in the
resources folder (`vc/`: `bin`, `dist`, `src`, and the production `node_modules` that `npm run vc:deps` stages
from the workspace lockfile), and `vcHost` finds it there when
`app.isPackaged`. Electron's fuses are set at packaging: no `NODE_OPTIONS`, no `--inspect`, the app only from an
asar with its integrity checked, cookies encrypted. `runAsNode` stays on, since vc runs on the app's own Electron as
Node; it goes off in plan phase 0d, when sessions move to `utilityProcess`. The workflow checks that the packaged
binary starts the packaged vc. Nothing is published and there is no auto-update yet.

## Not yet

- Notifications on a Mac. An unsigned dev build (`npm start`) gets none: the main process's `Notification` fails
  with `UNErrorDomain` error 1. The packaged app is ad-hoc signed as `com.snuffish.kladler`, which should fix that,
  but its notification buttons are still untested on a Mac. The Dock badge and bounce stay either way.
- Back to CLI hands the session to a terminal; Klådler could pass `--return-to desktop` or its own target.
- One project per app instance.
