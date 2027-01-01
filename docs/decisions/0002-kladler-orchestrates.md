# 0002. Klådler orchestrates every session; vc is a feature

- **Status:** Approved; per-session process clause superseded by [0030](0030-shared-session-host.md)
- **Date:** 2026-12-15
- **Supersedes:** the "Klådler wraps vc unchanged" model in `docs/architecture.md`

## Context

Today Klådler is a window around Visual Companion. vc is a whole app: it runs the Agent SDK `query()` for one Claude
Code session, keeps the transcript and the cards, serves its own web app, and adds the visual way of working
(screens, compare, contracts, Live, surfaces, decision records). Klådler only starts `vc --no-open`, shows its page
and listens on its socket for cards.

Snuffish wants it the other way round (2026-12-15): **Klådler is the orchestrator of the whole agentic workflow**,
and vc is one feature of it, a way of working with Claude through screens.

vc's code splits along that line. Roughly a quarter of it (about 6,000 of 25,000 lines) is orchestration; the rest is the visual feature:

| Orchestration (moves to Klådler's core) | Visual feature (stays vc) |
| --- | --- |
| `server/agent/` (SDK `query()`, AG-UI translation, permissions and cards, subagents, `!` shell), `server/session/` runner, switcher, history, settings, transcript, tabs, pending work, chat | `server/screens/`, `decisions/`, `live/`, `surfaces/`, the `show_screen` family of MCP tools, the screen and live ports, `runtime/`, the stage, compare, live and surface panes, the mixed-pick gate, the `/vc:*` skills |
| `web/chat/`, the cards UI, session menu, history | `web/panes/` |

## Decision

1. **Klådler owns every Claude Code session.** It runs the SDK inside an Electron `utilityProcess` (originally one process per session; later multiplexed in a shared session host in [decision 0030](0030-shared-session-host.md)) so a stuck
   or crashed session never takes down the window. Main coordinates sessions, Needs you, the Dock, menus and
   settings. The renderer is Klådler's React app: sidebar, Needs you, palette, chat, cards and the panes.
2. **A feature plugs in through the SDK's own extension points, nothing more.** A feature gives a session:
   MCP servers, hooks (for example PreToolUse and Stop), a prompt append, a Claude Code plugin folder (skills), and
   renderer panes. Klådler merges these into the session's `query()` options. vc is the first feature. The contract
   is written for vc and grows only when a second feature needs it (AGENTS.md: no speculative extension points).
3. **Screens keep their isolation.** Screen frames and the Live proxy stay on their own loopback ports, cross-origin
   from the app, exactly as in vc today. Only their host changes.
4. **One repository.** vc's code moves into this repository with its history, as `packages/vc`; Klådler's core and
   app live beside it. The protocol and the cards are shared, not copied.
5. **Phased, never big-bang.** Each phase leaves both apps working and every test green (see `docs/design/plan.md`,
   phase 0). vc's end-to-end tests move with it and keep running.

## Consequences

- Plan step 3 (vc's theme hook and embedded mode) mostly disappears: vc's panes render inside Klådler's renderer,
  so they wear Mocka through the same role tokens.
- Step 2 (many sessions) builds on Klådler's own session runner instead of one `vc` child process per session.
- `CardWatcher` and the copied `vc-protocol.ts` retire once main owns the cards directly.
- vc keeps no standalone host (Snuffish, 2026-12-15). Its own server, browser app, `vc` command and `vc mcp`
  retire in phase 0d, when Klådler runs sessions itself. Until then vc keeps working as it does today.
