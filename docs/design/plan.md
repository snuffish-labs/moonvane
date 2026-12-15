# Build plan

How the [design base](README.md) gets built, as a series of pull requests. Each one is mergeable on its own, leaves the app working, and meets the definition of done in [`../development.md`](../development.md): tests, screenshots in Mocha and Latte at 1440×900 compared with the canvas, and a `/design-review` pass. From phase 0a on, vc lives in this repository and every PR goes to `snuffish/kladler`.

**Status:** approved by Snuffish on 2026-12-15. Step 1 is in progress; finished items are marked ✓.

## 1. Tokens and the Spark (`/ds-make`)

- ✓ `src/ui/tokens.css`: every role in `DESIGN.md` for Mocha and Latte, type scale (with `--text-3xl`), spacing, radii, `--code-*` syntax roles. Theme follows the system through `color-scheme`; the manual override is `nativeTheme.themeSource`, set from Settings in step 7.
- ✓ A contrast test in vitest over the pairs in `DESIGN.md`, so a Latte change that drops below AA fails CI.
- ✓ A test that fails on hex or Catppuccin names used outside `tokens.css`, so rules stay on role tokens.
- ✓ Figtree and JetBrains Mono bundled with `@fontsource`.
- ✓ The Spark as one SVG component, the four spinners in CSS, reduced-motion fallback.
- Icon assets: 1024 master, `.icns`, Latte appearance, menu-bar template image, Dock state variants.
- ✓ Base components: button, card, question card, status pill, status ring, pane, session row, key chip, draft comment, diff line, file row.

## Phase 0: Klådler takes over orchestration

From [decision 0002](../decisions/0002-kladler-orchestrates.md). Four PRs, each leaving vc and Klådler working with
every test green. Steps 2 onwards build on it.

- **0a. One repository.** vc moves in as `packages/vc` with its history; its CI (unit and end-to-end) runs here.
  No code changes.
- **0b. The core.** vc's orchestration (SDK session, transcript, permissions and cards, runner, switcher, history,
  settings) moves to `packages/core` behind one session API. vc's server uses it, so vc behaves exactly as before.
- **0c. The feature contract.** vc's screens, compare, contracts, Live, surfaces, records, the mixed-pick gate and
  `/vc:*` skills register with a session as MCP servers, hooks, a prompt append, a plugin folder and panes. Written
  for vc only.
- **0d. Klådler runs sessions.** Main starts each session in a `utilityProcess` with the core and the vc feature;
  the renderer shows Klådler's chat and cards with vc's panes. `CardWatcher` and `vc-protocol.ts` retire, and so do vc's own server, browser app, `vc` command and `vc mcp`.

## 2. The window and many sessions

- A Klådler renderer (React, matching vc) for the chrome: hidden-inset title bar, 240px sidebar, home composer, footer.
- A session manager in the main process on top of phase 0: one `utilityProcess` per session, with start, stop, restart and crash handling, feeding a shared state store.
- Session rows (three lines, ⌘1–9), the home view and first run (setup checks, folders from `~/.claude/projects`).
- Architecture doc updated for the multi-vc model.
- A screenshot script (Playwright against the built renderer, as vc's `scripts/screenshots.ts` does) for every view in Mocha and Latte at 1440×900, and an axe-core check of the same views in CI that fails on serious or critical issues.

## 3. vc's panes in Klådler

- vc's panes on Mocka role tokens, and screens Claude makes pick them up (replaces the theme hook and embedded mode:
  vc's panes now render in Klådler's renderer).
- The docked inspector and one pane model; `⌘L` for the message box.

## 4. Needs you, palette and the Dock

- Cross-session Needs you queue: filters, one open card, answer, skip, 8s outbox with Undo, `aria-live` announcements, ⌘0 / ⌘J / ⇧⌘J.
- ⌘K palette across sessions, screens, decisions, commands and Settings rows.
- Dock icon states and badge, one bounce, Dock right-click menu with answer submenus.
- Menu-bar status ring (Tray) with its answer panel, ⌥⌘J system-wide.

## 5. Ways in and history

- ⌘N sheet, trust prompt, dropping a folder on the window, sidebar or Dock icon, "New session in ▸", ⌥⌘N.
- `kladler` command (installable from Settings), resume a CLI session (⇧⌘O), Back to CLI (⇧⌘E).
- History (⌘Y): index of ended sessions with search over titles, transcripts and screens; reopen and continue.

## 6. Reviewing Claude's changes

- Review tab per session (⇧⌘R) on top of `git diff`: file list, viewed state stored per session and file hash, "changed since you viewed it", scopes (this turn, since my review, session, branch vs main).
- Split and unified diff with syntax colours, show more lines, revert hunk.
- Line comments as drafts; Approve / Request changes sends them to the session as one message.
- The in-chat approval card opens this view scoped to This turn.

## 7. Settings and keyboard

- Settings window (⌘,) with search and the sections from the Settings map, plus Accounts. Klådler settings in one `settings.json`; Sessions and Permissions read and write Claude Code's own settings files.
- Keyboard rebinding with conflict checks; the `?` shortcuts sheet.

## 8. Teammates' pull requests (Azure DevOps)

- Accounts: sign in with `az login` or a token kept in the macOS keychain (Electron `safeStorage`); pick orgs and repos.
- PR inbox (⇧⌘P), polled every minute: waiting on you, updated since your review, yours; build and policy status.
- PR review: the same review view, plus Claude's first read and suggested order from a **read-only** session on the PR branch, draft comments only you see, teammates' threads synced both ways, Post with a vote. Nothing reaches DevOps without Post.

## 9. The rest

- Session menu (model, effort, mode, compact, rename, archive), subagents panel, usage popover and limit banner.
- Split view (⌘\), breakpoints (inspector sheet below 1200, rail below 960).
- Update notice and About.

## 10. Logs you can read

- One log file per process: main, and each session's process, rotated by size. A "Reveal logs" menu item and a
  copy-diagnostics action (versions, settings without secrets, the last lines of each log).
- Errors that reach the user carry a short id that is also in the log.

## 11. Session safety

- Crash recovery: a session process that dies is restarted or shown as stopped with its last state, never lost
  silently. Open cards are settled the same way vc's pending work is today.
- Resume after a restart: open sessions come back on launch, resumed through the SDK.
- An audit of what an agent was allowed to do: every approval, permission rule and mode change per session, with
  who or what allowed it, readable in the session and kept with History.

## 12. Cost and usage

- Tokens and spend per session and per day from the SDK's usage data, in the session header and the usage popover.
- Limits shown before they are hit: a threshold in Settings, a warning in Needs you, the banner from step 9.

## 13. Two machines

- Decide whether settings and history sync between the Mac and Snuffish-PC (and how: a folder Snuffish already
  syncs, or git) or stay per machine on purpose. Record the answer; build only what it needs.

## 14. Performance budgets

- Startup time to a usable window, memory per idle session and per busy session, measured in CI on every PR with a
  budget that fails the build when crossed. Budgets set from the first measurement, tightened by hand.

## Open questions

- Packaging (picked 2026-12-15): an ad-hoc signed macOS `.app` and a Linux AppImage, no auto-update yet. A Developer ID and notarization can follow without redoing it. Until it lands, notifications stay off on the Mac and the Dock carries the state.
- Whether approving a review in Klådler should also push and update the PR is a Settings choice, off by default.
