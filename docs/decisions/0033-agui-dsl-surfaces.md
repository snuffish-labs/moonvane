# 0033. Replace Visual Companion with native AG-UI + DSL surfaces

- **Status:** Accepted
- **Date:** 2026-12-19

## Context

Klådler previously hosted Visual Companion (`packages/vc`) inside each session to render HTML screens in loopback
iframes, run a Live proxy pane and offer side-by-side HTML mockup comparison. That architecture carried three ongoing
costs:

1. **Two UI stacks and iframe boundaries.** Agent-authored HTML ran in loopback iframes with custom CSP exemptions,
   a per-launch `KLADLER_LIVE_KEY` header hook, cross-frame message bridges and a separate session web bundle.
2. **Unused surface area.** The Live pane and HTML Compare mode were no longer used in day-to-day sessions.
3. **Token and interaction drift.** Raw HTML screens had to restyle themselves to match Mocha and Latte, and could not
   natively share Klådler's focus rules, keyboard shortcuts, `Needs you` outbox or accessible components.

## Decision

Remove `packages/vc`, the Live pane and HTML Compare completely, and replace them with a unified AG-UI + primitive DSL
system:

1. **`@kladler/dsl` (`packages/dsl`).** An indentation-based, line-oriented DSL parsed into a typed AST with schema
   validation, deterministic `patch` operations (`set`, `append`, `remove`, `replace`, `data`) and a concise
   structured `reply` serializer (`pick`, `field`, `pin`, `comment`, `action`). No raw HTML or scripts are supported.
   [Decision 0095](0095-drawings-with-code-run-sealed.md) lets one primitive hold them, sealed off from the window.
2. **AG-UI surface runtime in `@kladler/core`.** `SurfaceStore`, `SurfaceBroker`, `createSurfaceFeature` (in-process
   MCP tools `surface_open`, `surface_patch`, `surface_close`) and `SessionHub` / `session-host.ts` live directly in
   `@kladler/core`. Surfaces travel over AG-UI `STATE_SNAPSHOT`, `STATE_DELTA` and `CUSTOM` events on the existing
   session port, while blocking surfaces also project into Electron main (`surfaces`, `surface`, `surface-closed`) for
   `Needs you` and OS notifications.
3. **Native React `SurfaceRenderer`, `SurfaceStage` and `SessionView`.** Klådler's renderer draws DSL surfaces directly
   with Mocka role tokens (`src/renderer/surface`, `src/renderer/session`), supporting both live `$data.*` views with
   local `$ui.*` state and blocking decision, review and mockup surfaces with `1`–`9` option picking, `⇧R` accept
   recommended and `⌘↵` reply submission.
4. **Tighter shell security and simpler packaging.** `PAGE_CSP` drops loopback HTTP frames (`frame-src 'self'`),
   `KLADLER_LIVE_KEY` and `onBeforeSendHeaders` are removed, and `scripts/core-deps.mjs` stages only `@kladler/core`,
   `@kladler/dsl` and their production dependencies into `resources/core/node_modules`.
5. **Klådler's shell stays bespoke React.** Chat, composer, Shiki diff `ReviewView`, sidebar workspaces, `⌘K`, Vim keys,
   Settings and Azure DevOps remain bespoke React views rather than DSL surfaces.

## Consequences

- Supersedes the Live pane and loopback screen iframe parts of [decision 0008](0008-page-from-kladler.md) and
  [decision 0020](0020-screens-get-no-web-permissions.md), and the `packages/vc` hosting clause of
  [decision 0002](0002-kladler-orchestrates.md).
- Every agent-rendered view automatically inherits Mocha/Latte contrast tokens, reduced-motion handling, keyboard
  accessibility and `Needs you` undo/notification integration without iframes or a second frontend bundle.
- Packaging and CI drop the `packages/vc` workspace, its build step and its three-shard Playwright suite, reducing
  build and CI time while keeping full unit, visual/axe and Electron smoke coverage in Klådler.
