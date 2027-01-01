# 0003. The tech stack

- **Status:** Approved; its "no UI kit" part superseded by [0004](0004-ui-sdk-for-hard-widgets.md)
- **Date:** 2026-12-15
- **Superseded in part by:** [0030](0030-shared-session-host.md) (per-session `utilityProcess` clause)

## Context

Decision 0002 makes Klådler the orchestrator of every Claude Code session, with vc as a feature. Before phase 0b
sets the core in code, the stack is written down so agents don't reopen it PR by PR. Agreed with Snuffish on
2026-12-15. It records what is mostly already here.

## Decision

| Layer | Choice | Why |
| --- | --- | --- |
| Shell | Electron | The Claude Agent SDK is a Node library and Electron's main process is Node, so Klådler owns sessions directly. Tauri would need a Node sidecar for the SDK anyway. |
| Language | TypeScript, strict (see 0001), everywhere | One language across main, sessions, preload, renderer and vc. |
| Sessions | The Agent SDK in one Electron `utilityProcess` per session; main coordinates | A stuck or crashed session can't freeze the window or take other sessions with it. |
| IPC | One shared protocol module of typed messages; every message from another process is parsed with a schema where it enters | AGENTS.md: parse at the edges. vc already uses zod, so zod is the schema library. |
| UI | React, styled with the role tokens in `src/ui/tokens.css` (CSS variables); ui-sdk for the hard widgets ([0004](0004-ui-sdk-for-hard-widgets.md)) | vc's panes are React and carry over; `DESIGN.md` owns the look. |
| Features | MCP servers, SDK hooks, a prompt append, a Claude Code plugin folder (skills) and renderer panes | The SDK's own extension points (0002). vc is the first feature. |
| Storage | SQLite for history and search; plain JSON for settings a person can edit; Claude Code's own files read where they live, never copied | History needs full-text search; settings should stay hand-editable. The SQLite binding (Node's built-in `node:sqlite` or a native module) is picked in the History step against the Electron version of the day. |
| Repo and tooling | npm workspaces (from phase 0b), Biome, Knip, Vitest, Playwright | Already in place (0001); workspaces come when vc and the core share code. |
| Platforms | macOS and Linux | Snuffish's two machines. Windows is not a target. |
| Packaging | An ad-hoc signed macOS `.app` and a Linux AppImage; no auto-update yet | Free, and fixes notifications on the Mac. A Developer ID and notarization can come later on the same packaging. |

## Consequences

- A new framework, state library, CSS approach or storage engine needs a new record that supersedes this one.
- Anything in the renderer that needs Node goes through the preload bridge, never `nodeIntegration`.
