# Architecture

Visual Companion (vc) is a feature of a Klådler session ([decision 0002](../../../docs/decisions/0002-kladler-orchestrates.md)). Klådler's main process forks one vc session host per session, as an Electron `utilityProcess`. The host runs the Claude Code session through the Agent SDK and adds vc's tools, hooks, prompt and plugin to it. It also serves screens and Live on loopback ports of its own.

Klådler's window mounts vc's view (`src/web`) beside its own chat column. The view reaches the host over the session port that Klådler's main process hands the window. Main holds a second link, the host's parent port, for cards, answers and status.

This page covers the inside of the host and the view, and the security model. How Klådler starts, stops and brings back hosts is in [Klådler's architecture](../../../docs/architecture.md#sessions).

```mermaid
flowchart LR
  subgraph Window["Klådler's window"]
    App["vc's view<br/>(src/web, mounted by Klådler)"]
    Frame["Screen frame<br/>screen port, cross-origin<br/>(src/runtime)"]
    LiveFrame["Live frame<br/>live port, the user's app<br/>(src/runtime/live.ts)"]
    App <-->|postMessage| Frame
    App <-->|postMessage| LiveFrame
  end
  Main["Klådler's main process"]
  subgraph Host["vc session host (Klådler utilityProcess)"]
    HTTP["AppServer<br/>screen port + live port<br/>(src/server/http/http.ts)"]
    Hub["Hub<br/>transcript, cards, screens<br/>(src/server/session/hub.ts)"]
    Agent["Agent + translator<br/>AG-UI chunks<br/>(src/server/agent/agent.ts)"]
    HTTP <--> Hub
    Hub <--> Agent
  end
  SDK["Claude Agent SDK<br/>query()"]
  DevServer["The user's dev server<br/>(localhost)"]
  App <-->|"session port (Klådler)"| Hub
  Main <-->|"parent port: cards, answers, status"| Hub
  Frame -->|"screen HTML + files<br/>(screen port, screen cap)"| HTTP
  LiveFrame -->|"pages and calls<br/>(live port)"| HTTP
  HTTP -->|"one approved origin"| DevServer
  Agent <--> SDK
```

## Pieces

Each row is one concern, the files that own it, and the section below that explains it.

| Part | Files | Job |
| --- | --- | --- |
| Entry | `src/server/cli/host.ts`, `main.ts`, `args.ts` | Parse flags, load the token, wire the parts and connect Klådler's ports. [Entry](#entry) |
| Session runner | `src/server/session/session-runner.ts` | Run one Claude Code session at a time and switch between them. [Sessions and switches](#sessions-and-switches) |
| Pending work | `src/server/session/pending-work.ts` | What each event does to open cards and waiting screens. [Pending work](#pending-work) |
| Session store | `src/server/session/session-store.ts` | The `.visual-companion/` layout and the one jsonl reader. [Session store](#session-store) |
| HTTP | `src/server/http/http.ts`, `auth.ts`, `files.ts` | The screen port and the live port. [Ports](#ports) |
| Hub | `src/server/session/hub.ts`, `src/server/agent/transcript.ts` | The app session's state, shared by every tab. [The Hub](#the-hub) |
| Cards | `src/server/agent/permissions.ts` | Approvals, questions and the trust prompt. [Cards](#cards) |
| Screens | `src/server/screens/show-screen.ts`, `answer.ts`, `src/server/decisions/decision-log.ts`, `src/server/session/session-files.ts` | The `show_screen` tool, its answers and the decision log. [Screens](#screens) |
| Drawings | `src/server/screens/drawings.ts` | Crops of the boxes and marks the user draws. [Drawings](#drawings) |
| Compare | `src/server/screens/compare.ts`, `browser.ts` | The `compare_screen` tool and its headless Chromium. [Compare](#compare) |
| Compare notes and Code | `src/web/panes/ComparePane.tsx`, `ScreenController.compareSubmit`, `src/server/screens/compare-code.ts` | Notes sent from the compare view, and the Code section. [Compare notes and Code](#compare-notes-and-code) |
| Build contract | `src/server/decisions/contract.ts` | The `submit_contract` tool and the contract's state. [Build contract](#build-contract) |
| Session export | `src/server/decisions/export.ts`, `ScreenController.exportSession` | The whole session as one HTML file. [Session export](#session-export) |
| Decision records | `src/server/decisions/records.ts`, `decision-record.ts` | Save to repo, supersede and the record files. [Decision records](#decision-records) |
| Records in use | `why.ts`, `context.ts`, `session/records-view.ts` | Records in the prompt, on edits and in History. [Records in use](#records-in-use) |
| Live pane | `src/server/live/live-proxy.ts`, `src/server/session/live-controller.ts`, `src/runtime/live.ts`, `src/web/panes/LivePane.tsx` | The user's running app in the pane, with notes. [Live pane](#live-pane) |
| Surfaces (experimental) | `src/server/surfaces/`, `src/shared/surface-catalog.ts`, `src/web/surfaces/`, `src/web/panes/SurfacePane.tsx` | A2UI surfaces rendered from data. [Surfaces](#surfaces) |
| Session settings | `SettingsController.change`, `Agent.control` | Model, effort and mode changes from Klådler's session menu. [Session settings](#session-settings) |
| Agent | `src/server/agent/agent.ts`, `agui.ts`, `src/server/cli/env.ts` | The SDK `query()`, its turns and `!` shell commands. [Agent](#agent) |
| Bundled plugin | `src/plugin/`, `buildOptions`, `hasPluginCommands` | vc's own `/vc:` skills. [Bundled plugin](#bundled-plugin) |
| Mixed-pick gate | `src/server/decisions/mix-gate.ts`, `Hub.onBeforeEdit`, `insideProject`, `bashWriteTargets` | Refuse project edits until a mixed pick is shown combined. [Mixed-pick gate](#mixed-pick-gate) |
| Shared | `src/shared/` | Zero-dependency code for server, view and runtime. [Shared code](#shared-code) |
| Web view | `src/web/App.tsx`, `state/`, `chat/`, `panes/`, `chrome/` | What Klådler mounts beside its chat. [The view](#the-view) |
| Screen runtime | `src/runtime/` | The script inside each screen frame. [Screen runtime](#screen-runtime) |

## Entry

`src/server/cli/host.ts` is the module Klådler's main process forks. It parses the flags (`args.ts`), loads the subscription token and wires the parts in `main.ts`. It then connects Klådler's session port. Started without that port, it refuses to run.

## Sessions and switches

`SessionRunner` runs one Claude Code session at a time. It starts the first one. On a switch (fork, new, rewind, resume) it stops the old agent, moves the session lock, resets the Hub and starts the next.

`nextSession` decides what each kind of switch starts. A generation counter makes a replaced agent's events stale. `main.ts` supplies the agent factory.

`--resume <id>` resumes a session of the folder in place. It is how Klådler restarts a session that stopped. What a run brings back for the session it picks up is in [Bringing screens back](#bringing-screens-back).

## Pending work

`settle` in `pending-work.ts` says what each event does to open cards and waiting screens. The events are a lost tab (a window's session port), a switch, an interrupt, Back and a stop.

`isRestorable` says which of those screens wait again after a restart: only those the user did not choose to end. A lost tab, a switch and a stop are restorable. An interrupt and Back are not.

## Session store

`session-store.ts` owns the `.visual-companion/` layout: folder and log names, and `contractFile`. It keeps the list of app-session folders.

It holds the one jsonl reader. A missing file reads as empty, and a torn line is skipped.

## Ports

vc has no app port. Klådler's page is Klådler's own, and it reaches the Hub over Klådler's session port (`src/server/host-port.ts`).

`AppServer` (`src/server/http/http.ts`) listens on two loopback ports:

- **The screen port.** It serves screens and their files, and nothing else (see [Security](#security)).
- **The live port.** `LiveProxy` serves the user's app there (see [Live pane](#live-pane)).

## The Hub

The Hub (`src/server/session/hub.ts`) is the app session: the chat transcript (`src/server/agent/transcript.ts`), cards, the current screen and the busy state.

Each connected port is a tab. Every tab sees the same state. Klådler's window is one tab per session view (`connectTab`). Klådler's main process is one more, over the host's parent port (`connectHostPort`).

## Cards

`canUseTool` (`src/server/agent/permissions.ts`) turns approvals, `AskUserQuestion` and the trust prompt into cards. Each card is a promise the window settles.

## Screens

`show_screen` is an in-process MCP tool (`src/server/screens/show-screen.ts`). One screen shows at a time; a new one supersedes the old.

`answer.ts` builds one `AnswerContent` from the user's answer: the JSON, crops of drawn boxes and pasted images. It goes to the tool result. For a `wait: false` screen or a restored one, it goes into a chat message instead.

`DecisionLog` (`src/server/decisions/decision-log.ts`) is the one writer and reader of `results.jsonl`, `log.jsonl` and `decisions.md`. It reads in two scopes: `run` and `lineage`.

`show_screen` and `update_screen` both refuse the generated `contract-` and `compare-` screens (`GENERATED_SCREEN`). The server owns those screens' choices and field names.

How one screen travels from Claude to the user and back is in [A screen round trip](#a-screen-round-trip).

## Drawings

Boxes the user drags in draw mode come back in `drawings` (`src/server/screens/drawings.ts`). Each holds page coordinates at the drawn viewport width, the note, and the selectors of the elements the box covers (`elementsIn` in the runtime).

`show_screen` then works on them:

1. It screenshots the screen once per width, full page, through the Compare browser.
2. It crops each box with a 16 px margin and a drawn outline. A `kind: "mark"` gets its pen strokes and arrows painted in instead: 3 px lines and 10 px arrowhead lines.
3. It saves each crop as `drawings/<screen>-<n>.png`.
4. It returns the crops as image blocks after the JSON.

If the shot fails, the JSON says why and the boxes still go through.

Marks come from the Pen and Arrow tools (`src/runtime/`). They keep their simplified strokes (RDP at 1.5 px) in `results.jsonl` and the draft. A mark holds at most 200 points per stroke, and 12 strokes plus arrows. `src/shared/result-fields.ts` checks this against `src/shared/limits.ts`.

`answerContent` (`src/server/screens/answer.ts`) leaves the strokes out of the JSON Claude gets. It keeps each arrow's `fromElement` and `toElement`. It builds the same content for the tool result and for the chat message of a `wait: false` or restored answer (`toMessage`, with the crops as images).

## Compare

The `compare_screen` tool (`src/server/screens/compare.ts`) checks a build against its agreed mockup:

1. It screenshots the mockup, from its cap URL, which the server builds from the screen name.
2. It screenshots the running page.
3. It clips both to one size and diffs them with `pixelmatch`, overall and on a 3×3 grid.
4. It probes the contract rows on the page with their selectors.
5. It shows a generated `compare-<stem>-<n>.html` screen.

Only Approve on that screen moves the contract to approved. It logs a `compare-approved` line with the HEAD commit.

The shots run in a headless Chromium (`playwright-core`, `browser.ts`), started on first use. When Chromium closes or crashes, `CompareBrowser` forgets it (a `disconnected` listener) and launches a new one on the next shot.

## Compare notes and Code

**Notes.** The compare view's Comment (C) and Draw (D) act on the newer screen's frame, with the screen runtime, as in the pane (`src/web/panes/ComparePane.tsx`). Send asks that frame for its state (`collect`) and posts `compare-submit` with both screen ids.

`ScreenController.compareSubmit` checks that both screens were shown and checks the state as it checks a screen result. It crops drawn boxes as `show_screen` does (`cropScreen`). It hands the `compare-notes` message (`notesMessage` in `src/server/screens/answer.ts`) and the crops to `Hub.submit`, the `wait: false` answer path. No screen's tool call is answered. The tab gets `compare-sent` and reloads the newer screen clean.

**Code.** compare_screen's generated screen gains a Code section when the mockup's last pick line has a `head`. `codeSince` (`src/server/screens/compare-code.ts`) runs `git diff --numstat <head>` against the working tree, plus untracked files. Symlinks are listed, never read.

It keeps each file's diff, up to 20 000 characters each and 40 files. It saves them as `compare-<stem>-<n>-code.json` in `content/` and lists the files, each linked to its diff below.

On Approve, the `compare-approved` line carries `code: {base, file, files}`. The session export shows the same section under the approved build.

## Build contract

The `submit_contract` tool (`src/server/decisions/contract.ts`) takes the rows, checked with zod: at most 24, no state keys. It shows them as a generated `contract-<stem>-<n>.html` screen whose field names the server owns. The user's answer merges into the server-held rows by row index.

`ContractStore` keeps the state (agreed, built, compared, approved) and the Stop-hook reminder, sent once per contract.

## Session export

The window posts `export-session` when the user presses **⇩ Export**. `renderExport` (`src/server/decisions/export.ts`) builds one HTML file from:

- every screen shown, except the generated contract and compare screens;
- the pick lines, inherited and this run's, the last per screen winning;
- the `compare-approved` lines;
- `ContractStore.all()`.

Each screen becomes a sandboxed `srcdoc` frame with the frame CSS and a `default-src 'none'` CSP. Picks are marked by adding `selected` to their `data-choice` tags. `files/` images and drawing crops are inlined as data URLs, 2 MB each at most, from inside the session folder only.

`ScreenController.exportSession` writes the file to `export.html` (mode 0600) and sends it back as `session-export` for the tab to download.

## Decision records

"Save to repo" on an approved contract posts `save-decision` from the chip. `src/server/decisions/records.ts` then works through these steps:

1. **Ask.** It asks once per repository with an approval card. Allowed roots are kept in `.visual-companion/decision-records.json`.
2. **Number.** It takes the next number with a `wx` create of `docs/decisions/NNNN-<mockup>.md` at the git top folder. When another save took the same number under another slug, it gives that number up and takes the next.
3. **Write.** It writes `NNNN-<mockup>.json` and the `.md` from one `DecisionRecord` object (`decision-record.ts`). The object holds the contract rows, the last pick's fields, the `compare-approved` line, `agreedHead`, and the files: those in `git diff <agreedHead>` plus those the edit hook saw.
4. **Copy.** It copies the mockup with its `files/` (2 MB cap) to `NNNN-<mockup>/mockup.html`.

When any step fails, the files of that number are removed, so no empty record is left. vc never commits.

`validateRecord` takes only a `mockup.path` of the form `NNNN-<slug>/mockup.html`. Every read of a mockup (`RecordsView`) resolves the path and refuses one outside `docs/decisions` (`inRecordsDir`).

**Supersede.** Before writing, `supersedeTarget` finds the record the new one replaces: `supersedes` from `submit_contract`, else the active record with the same topic. One card asks. `setRecordStatus` then rewrites only that record's status fields and its `.md` status line.

`loadRecords` lists a `.md` without JSON as legacy.

## Records in use

- **`mcp__vc__why`** (`why.ts`) lists the active records whose `code.files` hold a file. Given a line, git blame's commit for it must come after `agreedHead`, and at or before the commit that added the record.
- **`context.ts`** appends the index of active records to the prompt at launch. It also adds an `additionalContext` note once per file on the PreToolUse edit hook. That runs after the mixed-pick gate and never denies.
- **`RecordsView`** (`session/records-view.ts`) serves vc's History panel's Decisions tab (`list-records`, `open-record`), the read-only `record-NNNN` screen route (frame CSS, no runtime), and the chip's `supersedes`.

## Live pane

The Live pane shows the user's running app (`src/web/panes/LivePane.tsx`), served by `LiveProxy` (`src/server/live/live-proxy.ts`) and steered by `LiveController` (`src/server/session/live-controller.ts`).

### Opening an app

An app opens in one of two ways:

- **Claude calls `open_live({url})`.** The tool is auto-allowed. Its handler asks for each new origin on an approval card and keeps the answer in `LiveController`'s `framed` set.
- **The user types a URL** (`open-live`). The typing is the approval.

Either URL must pass `checkLiveUrl`: http(s), no userinfo, a hostname of exactly `localhost`, `127.0.0.1` or `[::1]`, and never one of vc's ports.

### The proxy

`LiveProxy` listens on the live port, a loopback port of its own. It forwards HTTP and WebSocket requests to the one open origin, with Host, Origin and Referer as the app's own.

On the way back it:

- drops `X-Frame-Options` and the app's `frame-ancestors`, putting vc's app origins in their place;
- adds its runtime as the last `<head>` script of each page (`/__vc/live.js`), with a nonce, and adds `'self'` to a strict `script-src`;
- refuses a redirect off the origin;
- keeps cookies as host cookies of the live port.

The pane frames `http://127.0.0.1:<live port>/<path>`.

### Calls to other local servers

The app may call another loopback server, such as its API on another port. On the live origin those calls would be cross-origin, and cross-site from 127.0.0.1 for the app's SameSite cookies.

So the runtime rewrites them onto the live port under `/__vc/to/<scheme>/<host>/<port>/` (`routeUrl` in `src/shared/live-route.ts` and `src/runtime/live-route.ts`). It covers fetch, XHR, WebSocket, EventSource and sendBeacon.

`LiveProxy` forwards such a path only while an app is open, and never to vc's ports. It waits until `LiveController`'s route gate allows the origin. The gate asks on one approval card per origin (`askRoute`), once however many calls wait. A no holds until the app is opened again.

The two cards are kept apart (`framed` and `routed`). Allowing an origin as a route never lets Claude open it without its own card. Opening it never allows it as a route.

A routed request sends Origin and Referer as the app's own. The proxy keeps the server's redirects on the route and puts the route in front of a cookie path below `/`. It adds no runtime to routed pages.

### Messages from the frame

The runtime reports the page (`ready`) and passes keys up. `liveMessage` drops any message that is not from that frame's window at the live origin, or does not match the protocol field by field. In an `annotations` batch it drops only the notes that fail `checkAnnotation` and keeps the rest.

### Notes

The live runtime runs Comment (C) and Draw (D) over the app's `<body>`, with the screen runtime's own modules. It adds Pick (P): click, and Shift-click adds. In Comment and Pick the app gets no clicks.

Each change posts every note of that load of the page (`annotations`). Each note keeps the URL and element it was made on, so a single-page app's route change keeps earlier notes as they were. URLs and notes are cut to 2000 characters (`LIVE_URL_MAX`, `LIVE_NOTE_MAX`).

Each note carries, from `src/runtime/live-element.ts`:

- the element's selector from `<body>`;
- its text;
- a 2 KB outerHTML excerpt;
- a few computed styles;
- a source hint: `data-inspector-*`, `data-source` or React's `_debugSource`.

The pane queues notes per load, so a navigation keeps the earlier page's. Past 50 queued notes (`LIVE_MAX_ANNOTATIONS`) Send is disabled, and the pane shows the count and how many to remove.

### Sending notes

Send posts `live-submit`. `LiveController.submit` then:

1. checks each note again (`checkAnnotation`, `src/shared/live-protocol.ts`) and that it is on the live origin;
2. crops drawn areas, at most 8, from a fresh full-page shot of the app's own URL, through compare_screen's browser (`cropDrawings` with `kind: "page"`);
3. hands the `live-notes` message (`notesMessage` in `src/server/screens/answer.ts`) and the crops to `Hub.submit`.

That is the path a `wait: false` screen's answer takes, so it works mid-turn and with no screen open. It logs a `live-notes` event. The tab gets `live-sent` and clears its queue.

## Surfaces

Surfaces are experimental A2UI v1.0 surfaces. Claude calls `show_surface({title, messages})` and `update_surface({messages})`; both are auto-allowed and return at once.

vc's catalog (`vc.local:catalog/v1`) is the A2UI basic catalog plus vc's `Rank` and `Recommendation`. It is declared once, as JSON, in `src/shared/surface-catalog.ts`.

**Checking a call.** `SurfaceController` (`src/server/surfaces/`) checks each call's envelopes: v1.0, one operation, a surface id, at most 50 messages and 200 000 characters. It then replays the surface's earlier messages and the new ones through a fresh `@a2ui/web_core` `MessageProcessor` under `STRICT_VALIDATION`. That catches unknown components, bad properties, dangling or orphan children and a missing root. A rejected call changes nothing and returns the renderer's errors.

**Keeping them.** The controller keeps each surface's messages, so a hello replays them. It broadcasts `surface` (`reset` for a new or re-shown surface) and `surface-closed`.

**Rendering.** The view loads the A2UI code (Lit, the core, `@a2ui/react`) as its own chunk with the first surface (`LazySurfaces`). It renders in the view's own DOM, with no frame: surfaces are data, never HTML or script. A Button's action goes to the server as `surface-action`. The controller checks it names an open surface and hands `surfaceActionText` to `Hub.submit`, the `wait: false` answer path.

Surfaces are not kept across a vc restart, and not in the session export.

## Session settings

Klådler's session menu (`src/renderer/session-menu/SessionMenu.tsx` at the repository root, in the status bar) sends `set-model`, `set-mode` and `set-effort` over the session port.

`SettingsController.change` checks each one: a model from `supportedModels()`, a mode from `PERMISSION_MODES`, an effort the model's `supportedEffortLevels` lists. It applies them with `setModel`, `setPermissionMode` and `applyFlagSettings({effortLevel})`. The effort is built server-side, since Query has no effort setter. It then broadcasts `session-settings` with the values in effect.

vc's `main.ts` starts every later session of the host with them (`launchSettings`): a rewind, a fork, a new session or a resume.

vc has no session menu of its own: on a phone the ⋯ menu shows the model and effort, read-only.

## Agent

`Agent` (`src/server/agent/agent.ts`) runs the SDK `query()` with the appended `src/server/agent/prompt.md`, the token (`src/server/cli/env.ts`) and the chosen permission mode.

Each `send()` is a turn. Its messages go through `translateSdkStream` (`agui.ts`) and come out as AG-UI chunks, as [Chat over AG-UI](#chat-over-ag-ui) describes.

**Shell commands.** A composer message that starts with `!` runs as a shell command in the project folder instead (`ChatController.runBash`, `runShell` in `src/server/agent/bash.ts`). The shell leads its own process group. Stop and the 2-minute timeout reach everything it started: SIGTERM, then SIGKILL after 3 s. The result comes when the shell exits, so a background child that keeps the output open does not hold the session busy.

## Bundled plugin

vc's own plugin, `vc`, lives in `src/plugin/`: `.claude-plugin/plugin.json` and `skills/<name>/SKILL.md`. `buildOptions` passes it as `plugins: [{type: "local", path, skipMcpDiscovery: true}]`. It is read from `src/`, as `prompt.md` is, so the build copies nothing. Its skills show as `/vc:<name>`.

It has no `hooks/` and no `.mcp.json` (`tests/plugin/plugin.test.ts` checks this). So it runs nothing in a folder the user did not trust.

When the session's command list has no `vc:` command (`hasPluginCommands`), `main.ts` warns once on stderr.

## Mixed-pick gate

The gate (`src/server/decisions/mix-gate.ts`) is a `PreToolUse` hook on `GATED_TOOLS`: the edit tools plus Bash. Hooks run before `canUseTool`, and also in `acceptEdits` and `auto`.

**What is pending.** `pendingMix` reads the session lineage's `results.jsonl` lines (`decisionLog(files).lines("lineage")`). Those are the inherited lines, plus this run's lines of the current session and of the sessions `restoreSession` found. A line with no `session`, written before one was known, counts too.

A pick with a `mix` stays pending until one of these:

- a later version of that screen is sent without a mix, and without a defer or delegate verdict (a later version is one with `replaces`, which pick lines now carry, or `-vN`);
- a `mix-waived` line names it.

**What is denied.** While one is pending, an edit whose `file_path` or `notebook_path` resolves, symlinks included, inside the session's `cwd` and outside the artifact root is denied (`insideProject`, `Hub.onBeforeEdit`). So is a Bash command that plainly writes such a path. `bashWriteTargets` in `src/server/agent/bash.ts` recognises redirections, `tee`, `cp` and `mv` destinations, `sed -i`, `git apply` and the like, also inside `sh -c`.

A write it cannot recognise goes through: `npm run build`, `python -c`, a path with `$x`. The Bash check fails open.

Each deny gives a reason that names the screen and its mixed parts.

**Waiving it.** The `skip_combined_mockup` tool is auto-allowed; its handler opens the app's own approval card. On Allow it appends `mix-waived`.

An error in the check lets the edit through and warns on stderr.

## Shared code

`src/shared/` holds zero-dependency code shared by the server, the view and the runtime:

- `protocol.ts`: wire types and caps (`CAPS`).
- `frame-protocol.ts`: screen frame messages and their checks.
- `frame-session.ts`: the frame session the view's panes share: transport and draft-store ports, the first-report rule, collect, accept and modes.
- `live-protocol.ts` and `live-route.ts`: Live frame messages, their checks and the Live route rewrite.
- `result-fields.ts`: the result fields' validators and summaries.
- `limits.ts`: the limits the runtime enforces too: text, label and entry caps, drawing and token limits.
- `screen-versions.ts`: screen version helpers.
- `surface-catalog.ts`: the surface catalog.
- `css-escape.ts`: a `CSS.escape` with a fallback.
- `markdown/`: the chat's Markdown.

## The view

`src/web` is what Klådler's renderer mounts with `mountSessionView` (`session-view.tsx`), one per session. Its handle shows or hides the view, and `backToCli()` opens Back to CLI's dialog for Klådler's session menu, as ⇧⌘E does. `App.tsx` holds the panes (`panes/`), the cards, the state (`state/`) and vc's chrome (`chrome/`).

Klådler hands the view its chat column (`ChatColumn`) for the chat slot, and draws the title bar, sidebar and status bar itself. The view keeps the chat's state in `ChatConnection` (`state/session.ts`, `state/chat-connection.ts`).

vc's top bar (`chrome/TopBar.tsx`) shows only on the hand-over page, after Back: the session's name, its status, Export and the shortcuts. Below 768 px the view draws a phone bar instead (`chrome/PhoneBar.tsx`), whose ⋯ menu (`OverflowMenu.tsx`) holds the status, contract, model and usage, then Alerts, Export, History and Back.

## Screen runtime

`src/runtime/` runs inside each screen frame (`index.ts`). Its modules:

- `inputs.ts`: choices, fields, ranks, sliders and scores.
- `comments.ts`: comments.
- `draw.ts`: Draw mode.
- `edits.ts`: Edit mode.
- `view.ts`: tokens, theme and viewport.
- `columns.ts`: the Columns and Scaled layouts.
- `combined.ts`: mix and match.
- `quote.ts`: Quote.
- `frame.css` and `overlay.css`.

It stops the user at the server's caps (`src/shared/limits.ts`): `maxLength` on notes and text fields, a cut on edited text and rank items, and no comment past 50.

The Live pane's runtime (`live.ts`, `live-element.ts`, `live-route.ts`) is built from the same folder.

## Chat over AG-UI

The chat is a typed AG-UI stream store (`ChatConnection`) over the window's session port. vc's view hands the messages to Klådler's chat column. The backend stays on the Agent SDK.

1. Klådler's message box calls the slot's `send`, which calls `ChatConnection.send`. It posts `{type: "send", text, runId}` (or queues the message while a turn is running).
2. The Hub adds the user message to its `Transcript` (a server-side `StreamProcessor`) and broadcasts a `MESSAGES_SNAPSHOT` to every tab. It then calls `Agent.send(text, runId)`.
3. The agent opens a turn per `send()`. The SDK answers turns in order, so each result closes the head turn. Each turn gets its own `translateSdkStream`, with the window's `runId` and the app's thread id. `includePartialMessages` makes the text stream token by token.
4. Each chunk goes to `Hub.onAgentChunk`. Tool results are cut at `CAPS.value`. The chunk joins the transcript and is broadcast as `{type: "agui", chunk}`. A `RUN_ERROR` adds a notice: "Stopped.", the token message, or the error text.
5. A tab that connects gets the transcript in `hello`, and `ChatConnection` initializes from it. A reconnect replaces it with a fresh snapshot.
6. Notices are system messages with `metadata.vcNotice`, so a snapshot keeps them in order. `AskUserQuestion` tool parts are not rendered; its card shows the question.

Approvals, questions, trust and screens do not go through AG-UI. They stay `card` and `screen` messages.

### Reconnects and drafts

Messages sent while offline wait for the next hello. They go out only if its thread id is the one they were typed in, and at most 100 wait. After five failed reconnects in a row, the banner over the pane says vc cannot be reached.

The composer draft is kept per thread in `sessionStorage`, so a reload keeps it.

A waiting screen is kept the same way. The pane's `FrameSession` (`src/shared/frame-session.ts`, also used by the compare view) saves every state the frame reports, plus the screen's message, under the thread id and screen file. When the frame first reports after a reload, the session answers with a `restore` message. The runtime's `apply` puts choices, fields, rank order, sliders and comments back without logging them as clicks. The view drops the draft once that screen stops waiting.

### New versions of a screen

A screen that is a new version of an earlier one gets `replaces` on its card. That is the file named in `show_screen`'s `replaces`, else the closest lower `-vN` of the same name (`src/shared/screen-versions.ts`).

If the user sent the earlier one, its card also carries `carry`: those picks and comments, without the message. On the frame's first report, with no saved draft, the session sends them in a `restore` with `carried: true`. The runtime tags those comments and reports them with `carried: true` until the user removes them.

### Screen diffs

The compare view's Diff sends `diff-screens` with two screen ids and the pane width. The Hub accepts only ids of screens it served, and runs one diff at a time.

`diffScreens` (`src/server/screens/screen-diff.ts`) shoots both screens as mockups through `CompareBrowser` and runs `diffPngs`. The asking tab gets a `screen-diff` with the match, the grid and the image as a `data:` URL. Klådler's page CSP (`src/shell.ts` at the root) allows images only from itself and `data:`. Nothing is written to disk.

## A screen round trip

1. Claude calls `mcp__vc__show_screen({file, html})`. `canUseTool` allows it without a card.
2. `ScreenBroker.show` saves the file and broadcasts a `screen` message to every tab.
3. The view loads the screen in an iframe from the screen port. The server wraps the fragment with the frame CSS and the runtime script, under a per-response nonce.
4. The runtime tracks picks and posts the state to the view. **Send to Claude** submits it over the session port.
5. `ScreenBroker.submit` checks the result against the size caps, records the pick, and resolves the tool call with `{status: "sent", file, result}`.

The caps in step 5 allow:

- titles in `labels` only for choices the result names: picked, recommended, mixed in, commented on or scored;
- `scores` as whole numbers from 1 to 10;
- `verdict` only as `defer` or `delegate`.

`DecisionLog.appendPick` (`src/server/decisions/decision-log.ts`) records the pick:

1. It writes `result.json` atomically: a temp file, then a rename.
2. It appends a line to `results.jsonl` with `followedRecommendation` and the `head` commit, read by `src/server/util/git.ts` when the screen was shown.
3. It rebuilds `decisions.md` from `results.jsonl` (`src/server/decisions/decisions.ts`).

Lines with a `type` field in `results.jsonl` are other events (`DecisionLog.appendEvent`), not picks.

### Session lineage

`SessionFiles` stamps the Claude Code `session` on every `results.jsonl` line. `ContractStore.save` stamps it on each contract.

When a run picks up a session (`vc --fork`, `vc --continue`, `--resume`, Resume, a fork from History), `SessionRunner.restore` does four things:

- `Hub.continueFrom` writes a `{t: "continues", session, from}` line to `screens.jsonl` once the new session id is known. It writes nothing for an in-place resume.
- `lineage` follows those lines back through every session the chain continues.
- `findContracts` loads the latest contract per mockup into the store, so the chip and the Stop-hook reminder pick up again.
- `findDecisionLines` collects the pick and compare lines that other runs wrote under those sessions. They go to `decisionLog(files).continue({lineage, inherited})`, which keeps them as the inherited lines `decisions.md` puts before this run's own.

### Bringing screens back

Each run also appends to `screens.jsonl` in its app-session folder:

- a `shown` line for each screen, with its path and the Claude Code session it belongs to, logged once the agent reports the session id;
- a `closed` line with the status and, for a cancel, the reason.

When vc picks up a session, `findScreens` looks through every app-session folder under the artifact roots for that session's screens. `Hub.restoreScreens` puts them back in the pane under new ids. Only paths inside a `.visual-companion` folder are accepted from the log.

The last screen waits again when it has no `closed` line (a crash), or when it was cancelled by a stop, a session switch or a lost tab (`isRestorable`). Its answer goes to Claude as a user message (`toMessage("restored", …)` in `src/server/screens/answer.ts`), with the crops of drawn boxes as a tool result has them. The `show_screen` call that made it ended with the old process.

## Security

- **Loopback only.** vc's ports bind `127.0.0.1`; there is no `--host`.
- **No app port.** vc's view reaches the Hub only over the session port that Klådler's main process hands its window (a `MessageChannelMain` end). No other process or page can talk to the session. A message on that port over `CAPS.tabMessage` (10 MiB) is refused.
- **Screen frames.** They load from the screen port, so they are cross-origin to Klådler's page and cannot reach its DOM, storage or session port. See [The screen port](#the-screen-port).
- **Question previews.** They render in a frame with an empty `sandbox`: no scripts at all.
- **The live port.** See [The live port](#the-live-port).
- **compare_screen.** It takes only loopback URLs. See [Compare's browser](#compares-browser).
- **Subscription only.** vc refuses to start when Claude Code would bill an API key instead of the subscription token.
- **Modes.** `--permission-mode` and the session menu accept `default`, `acceptEdits`, `plan` and `auto`. `bypassPermissions` is left out on purpose.

### The screen port

The screen port serves only two paths, behind a separate screen key that reads screens and files only:

- `/cap/<screen cap>/<screen id>/`
- `/cap/<screen cap>/<screen id>/files/<name>`

A file comes from the folder its screen was saved in, so a screen brought back from an earlier run reads that run's files.

`files/` serves images only: png, jpg, jpeg, gif, webp, ico and svg (`IMAGE_TYPES` in `files.ts`). Each goes out under `default-src 'none'; style-src 'unsafe-inline'; sandbox` (`FILE_CSP`). Every other name gets a 404. So a saved screen's `.html` is never served as a plain page, which keeps the next paragraph true. A screen or file gone from disk is a 404 too, and never stops vc.

A screen's CSP allows only the nonce'd runtime script and blocks `connect-src` and form posts. Only Klådler's page (`app://kladler`) may frame it. So scripts Claude writes into a screen do not run.

The frame has no `sandbox` attribute; the screen port's origin isolates it. The pane takes a frame message only from that frame's window at the screen's origin (`screenMessage` in `src/shared/frame-protocol.ts`). A frame that navigates elsewhere cannot post picks.

### The live port

The Live pane's app loads from the live port, so it is cross-origin to Klådler's page and to the screens.

The live port answers only requests that meet all three:

- the Host names it;
- the Origin, when sent, is its own;
- `Sec-Fetch-Site` is not `cross-site`.

So no other site can reach the user's app through vc with the app's own Origin, WebSocket included.

It forwards only to the origin the user approved (on a card, when Claude opened it), and never to vc's own ports. It checks this on every request.

Only Klådler's page may frame it. Its frame loads carry Klådler's Live key, since `app://` is cross-site to the live port.

The app's own scripts share the page with the live runtime and could post its messages. That is accepted, since it is the user's own app.

### Compare's browser

`compare_screen` takes only `http(s)` URLs whose hostname is exactly `localhost`, `127.0.0.1` or `[::1]`, with no user name or password, and never vc's own two ports (screen and live).

The handler checks this, and the URL the page lands on after redirects, because `canUseTool` may be skipped in `auto` mode. The browser checks it again: a route on its context aborts every request a page makes off loopback or to vc's ports. Only the mockup page may load the screen cap prefix.

The first shot of each origin waits for an approval card. Screenshots are written with `wx`, mode 0600, under `content/`. Screens read them through the cap's `files/` route.

## Tests

`npm test` runs Vitest with `query()` mocked: no network and no token. Server tests cover the screen and Live routes, the session port, the Hub, permissions and the agent wrapper. Web tests cover the screen runtime and the frame isolation.

`npm run test:e2e` runs `tests/e2e/*.e2e.ts`, after `npm run build` here and at the root. It runs against the real `AppServer` and `Hub` and Klådler's built page in headless Chrome, with a stand-in agent and no Claude session. `tests/e2e/page.ts` serves the page (`dist/renderer`) and bridges its session to a Hub tab. The tests cover:

- the screen loop through a reload and Send;
- mix and match;
- a new version starting from the earlier answer, with the compare modes and a real pixel diff;
- an approval card answered in the page;
- Save to repo with its folder card;
- the Live pane on a fixture dev server that refuses framing (`tests/e2e/fixture-app.ts`): its CSP'd script and reload WebSocket through the live port, route changes, Dark, and Comment, Draw and Pick on two pages sent as one chat message with a crop;
- notes in the compare view sent as one chat message with a crop.

`tests/spikes/d0-sdk.test.ts` runs the real SDK `query()` against `tests/spikes/fake-cli.mjs`, a stand-in Claude Code on the SDK's stdin and stdout protocol. It checks what `canUseTool` and an MCP tool handler learn about a subagent's call, and that `stopTask` sends its own `stop_task` request (phase D's D0).

`tests/plugin/plugin-load.test.ts` starts a real Claude Code child with the plugin, in a fresh temp folder, and a prompt that never yields: no model turn, no tokens. It checks `supportedCommands()`. It runs only with `VC_PLUGIN_SMOKE=1`, since it needs `claude` and the token file.

On 2026-12-04 (SDK 0.3.335) it listed the skill as `vc:redesign` with `settingSources: ["user"]` (an untrusted folder) and with all three sources. So the plugin loads whether or not the user trusts the folder. It now expects all thirteen skills under both settings: `vc:redesign`, `vc:explain`, `vc:triage`, `vc:suggest`, `vc:debug`, `vc:onboard`, `vc:testgap`, `vc:postmortem`, `vc:upgrade`, `vc:schema`, `vc:circuit`, `vc:perf` and `vc:api`.

Locally the suite is skipped when no Chrome (`VC_CHROME`, `CHROME` or the usual paths) or no build is found. In CI either one missing is an error.

Klådler's CI (the root `.github/workflows/ci.yml`, job `check`) runs vc's typecheck, `npm test`, the build and the end-to-end suite on every pull request and on pushes to `main`.
