# 0031. Deepen the session host seam and isolate shared-pool termination

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

[Decision 0030](0030-shared-session-host.md) multiplexed all open sessions into one shared `"vc session"`
`utilityProcess` (`SessionPool` in `src/session-pool.ts`), leaving `Sessions` (`src/sessions.ts`) unchanged. That left
two problems:

1. **Unsafe shared-pool kill escalation.** `Sessions.end` armed a 5 s `KILL_MS` timer that ran `ps` and sent `SIGKILL`
   to `child.pid` and its descendants. Under `SessionPool`, every session handle returns the shared pool's PID, so a
   single hung session triggered `SIGKILL` against the pool and killed every healthy sibling session co-hosted in it.
2. **Shallow host-message seam.** `Sessions`, `CardWatcher`, `src/main.ts` (`fromHost` and `describeFrom`), and vc's
   `host-port.ts` each attached separate message listeners and re-parsed raw `HostMsg` or `AnswerMsg` payloads.
   `src/main.ts` maintained its own `turnsFrom` stale-child map, while `describeFrom` had no cross-restart guard.

## Decision

1. **Share edge parsers and typed pool messages in `@kladler/core/protocol`.** `packages/core/src/protocol.ts` now
   defines `PoolMainMsg` (`spawn`, `stop`), `PoolHostMsg` (`log`, `exit`), and pure edge parsers `hostMsgOf`,
   `answerMsgOf`, `poolMainMsgOf`, and `poolHostMsgOf` with zero Node imports. `packages/vc/src/server/host-port.ts`
   uses `answerMsgOf` instead of its local duplicate.
2. **Isolate per-session termination inside `runPool` and `SessionPool`.**
   - `attachPoolPort` (`packages/vc/src/server/cli/main.ts`) parses `PoolMainMsg` and arms an unref'd 3.5 s
     (`POOL_STOP_MS`) force-finish timer when `stop` arrives. Even if `runSession` hangs before `onStopReady` or stalls
     in `shutdown`, the pool closes the session port and emits `{ type: "exit", id, code: 0 }`.
   - `SessionPool` (`src/session-pool.ts`) assigns a monotonic internal `runId` per spawn so late `log` or `exit`
     messages from an earlier run never collide with a restarted session, and owns `KILL_MS` (5 s), `descendants`, and
     `SIGKILL` escalation.
   - If a stopped session does not exit within `KILL_MS`, `SessionPool` escalates to `SIGKILL` (and retires the pool
     before running `ps`) only when no sibling session is active in that pool, reporting via `onKilled`. When siblings
     remain active, `SessionPool` detaches the hung handle without `SIGKILL` and reports via `onHung`.
3. **Deepen `Sessions` (`src/sessions.ts`) to own the single-parse host seam.** `Sessions` attaches one `message`
   listener per spawned child, guards `entry.child === child` and parses `hostMsgOf` once, handles `ready` and
   `session`, and dispatches `events.message` and `events.badMessage`. It exposes `send(id, msg)` and
   `connectTab(id, port)` so `src/main.ts` drops direct `sessions.process(id)` access, raw `child.on("message")`
   listeners, and `turnsFrom`, and guards transcript title updates with a per-session generation counter
   (`describeGen`).

## Consequences

- Stopping a hung session can no longer take down healthy sibling sessions in the shared host process.
- A sole hung session still escalates to `SIGKILL` on its pool process and descendants, and the next session forks a
  fresh pool.
- Host protocol parsing lives in one browser-safe module (`@kladler/core/protocol`), preparing `CardWatcher` to be
  retired into `NeedsYou` in the next step.
