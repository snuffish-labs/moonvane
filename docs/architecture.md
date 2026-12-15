# Architecture

Klådler is an Electron window around Visual Companion (`vc`, in `packages/vc` since plan phase 0a),
as an alternative to opening vc in a browser tab or using the Claude desktop app. vc is unchanged: Klådler
starts it as a child process and is one more client of its loopback server.

```mermaid
flowchart LR
  subgraph "Klådler (Electron)"
    Main["Main process<br/>src/main.ts"]
    Win["BrowserWindow<br/>vc's web app"]
    Watch["CardWatcher<br/>src/card-watcher.ts"]
    Main --> Win
    Main --> Watch
  end
  VC["vc --no-open<br/>(child process, 127.0.0.1)"]
  Main -->|"spawn, read URL line"| VC
  Win <-->|"/ws (the app's own tab)"| VC
  Watch <-->|"/ws (a second tab)"| VC
  Watch -->|"Notification + actions"| OS["macOS Notification Center"]
```

## Pieces

| Part | Files | Job |
| --- | --- | --- |
| Main process | `src/main.ts` | Picks the project folder (`--dir`, `KLADLER_DIR`, else a folder dialog), starts vc, opens the window on vc's URL, starts the card watcher, and stops vc when the app quits. The only file that imports Electron. |
| Starting vc | `src/shell.ts` (`vcBin`, `vcArgs`, `vcUrlFrom`) | Runs `$VC_HOME/bin/vc`, else `packages/vc/bin/vc`, always with `--no-open`; arguments after `--` go to vc. vc runs on Electron's own Node (`ELECTRON_RUN_AS_NODE=1`), so a launch from Finder needs no Node on `PATH`; `KLADLER_NODE` names another Node. The URL comes from vc's `Visual Companion: http://127.0.0.1:<port>/` line, loopback only. If vc exits first, the error dialog shows its stderr (a missing token, say). |
| Window | `src/main.ts` (`createWindow`), `src/shell.ts` (`staysInWindow`, `opensExternally`, `onWindowClose`) | `contextIsolation`, `sandbox`, no Node in the page. Top-level navigation stays on vc's origin; `http(s)` links and `window.open` go to the system browser, other schemes nowhere. Screens, the Live pane and surfaces are frames, so they keep vc's own port isolation. `backgroundThrottling: false` keeps the page's timers and socket at full speed while hidden or minimised. |
| Minimise and close | `onWindowClose` | Minimising changes nothing for vc. On macOS, closing the window hides it: vc, Claude Code and open cards keep running, and the Dock icon (`activate`) shows it again. Cmd+Q (`before-quit`) closes the card socket and sends vc SIGTERM, which denies open cards and stops Claude Code. Elsewhere closing quits. |
| Cards from the main process | `src/card-watcher.ts`, `src/cards.ts` | The main process opens its own WebSocket to vc's `/ws` (Node's `ws`, no `Origin`, which vc allows). It follows `hello`, `card` and `card-closed`, keeps the open cards, sets the Dock badge to their count, bounces the Dock when a card opens unseen, and sends `{type: "answer"}` for a card that is still open. |
| Notifications | `src/cards.ts` (`noticeFor`, `answerFor`), `shouldNotify` | A card notifies unless the window is shown, restored and focused. Buttons only where one press is a whole answer: Allow and Deny on an approval (Always adds a permission rule, so it stays in the window), and the options of a card with one single-select question of at most 4 options. A trust prompt, several questions or a multi-select question only open the window. Clicking a notification shows the window; a card closed anywhere closes its notification; focusing the window clears them all. A button for a card answered meanwhile opens the window instead. |
<<<<<<< HEAD
| Core | `packages/core` (`@kladler/core`) | The Claude Code session without vc or a window (plan phase 0b), filled one area at a time: so far the SDK stream glue (`agui.ts`), the subagent tracker, the cards and their broker, the chat transcript, the agent session with its billing checks (`agent.ts`, `env.ts`), and past sessions from Claude Code's transcripts (`history.ts`, `cwd.ts`). vc passes its own MCP server, hooks and plugin folder in. vc imports it; tests and typechecks read its source (the `@kladler/source` condition, or an alias in vc's Vitest configs), and at run time it is the built `dist` (`npm run core:build`, part of `npm run vc:build`). It is held to Klådler's Biome, Knip and tsconfig rules. |
| Logs | `src/log.ts` (`openLog`, `withErrorId`) | One file per process in Electron's logs folder (`~/Library/Logs/Klådler` on macOS, `~/.config/kladler/logs` on Linux, inside the profile folder that decision 0006 gives Klådler there): `main.log` for the main process, `vc.log` for vc's stdout and stderr. Each rotates before 1 MB and keeps two old files (decision 0005). An error the user sees (vc failing to start, an uncaught exception or rejection in main) is logged with its stack under a six-character id, and the dialog shows that id. Help › Reveal logs shows `main.log` in Finder or the file manager. |
=======
| Core | `packages/core` (`@kladler/core`) | The Claude Code session without vc or a window (plan phase 0b), filled one area at a time: so far the SDK stream glue (`agui.ts`), the subagent tracker, the cards and their broker, the chat transcript, the agent session with its billing checks (`agent.ts`, `env.ts`), past sessions from Claude Code's transcripts (`history.ts`, `cwd.ts`), and the rules for what a session switch starts (`switch.ts`). vc passes its own MCP server, hooks and plugin folder in. vc imports it; tests and typechecks read its source (the `@kladler/source` condition, or an alias in vc's Vitest configs), and at run time it is the built `dist` (`npm run core:build`, part of `npm run vc:build`). It is held to Klådler's Biome, Knip and tsconfig rules. |
| Logs | `src/log.ts` (`openLog`, `withErrorId`) | One file per process in Electron's logs folder (`~/Library/Logs/Klådler` on macOS, `~/.config/Klådler/logs` on Linux): `main.log` for the main process, `vc.log` for vc's stdout and stderr. Each rotates before 1 MB and keeps two old files (decision 0005). An error the user sees (vc failing to start, an uncaught exception or rejection in main) is logged with its stack under a six-character id, and the dialog shows that id. Help › Reveal logs shows `main.log` in Finder or the file manager. |
>>>>>>> origin/main
| vc protocol | `src/vc-protocol.ts` | The card and answer shapes, copied from vc's `src/shared/protocol.ts`. |

## Why the second socket matters

vc counts each WebSocket as a tab. When the last tab has been gone for 30 s it settles `tab-lost`: open
approval and question cards are denied and a waiting screen is cancelled
(`src/server/session/pending-work.ts` in vc). The main process's socket is a tab that lives as long as the
app, so a hidden window, a minimised window or a page reload never ends the user's open cards. The
integration test `keeps a card open while only the main process is connected` checks this against vc's
real server, next to one showing the card is denied without it.

## Tests

`npm test` runs Vitest. `tests/cards.test.ts` and `tests/shell.test.ts` cover the pure parts.
`tests/card-watcher.test.ts` starts vc's real `AppServer` and `Hub` from source (the workspace's `packages/vc`, or
`VC_HOME` for another copy) and answers a real `AskUserQuestion` card from a `CardWatcher`. CI runs them next to
vc's own unit and end-to-end tests. `npm run test:visual` (`tests/visual`) serves the built component gallery with `vite preview`, screenshots its
Mocha and Latte halves and runs axe-core over it in Chromium. Electron itself is not started in CI
(`ELECTRON_SKIP_BINARY_DOWNLOAD`); the window was smoke-tested by hand under Xvfb.

## Packaging

`electron-builder.yml` builds an ad-hoc signed macOS app (zip) and a Linux AppImage (decision 0003); the
**Package** workflow builds both from `main`. Klådler's code goes in `app.asar`; vc goes beside it in the
resources folder (`vc/`: `bin`, `dist`, `src`, and the production `node_modules` that `npm run vc:deps` stages
from the workspace lockfile), and `vcBin` finds it there when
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
