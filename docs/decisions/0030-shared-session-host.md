# 0030. Multiplex sessions in one shared utilityProcess

- **Status:** Accepted; its `utilityProcess` superseded by [2706](2706-the-session-host-is-a-process-of-its-own.md)
- **Date:** 2026-12-18
- **Supersedes:** the "one session per Electron `utilityProcess`" clause of [0002. Klådler orchestrates every session](0002-kladler-orchestrates.md)

## Context

Under [decision 0002](0002-kladler-orchestrates.md), each open session forked its own Electron `utilityProcess` (`"vc session"`). Profiling on Electron 45 established an irreducible **122 MB RSS / ~363 ms fork floor** for an empty `utilityProcess` before loading any vc or Claude Agent SDK code; once vc's host imports loaded, each open session cost **~177–195 MB RSS** and **~467–562 ms** to launch a second session, regardless of optimizations inside `packages/vc`.

## Decision

1. **One shared `"vc session"` `utilityProcess` (`--pool`) hosts every open session.** `SessionPool` (`src/session-pool.ts`) forks one host process lazily with `host.ts --pool` and multiplexes all active sessions inside it via `runPool()` (`packages/vc/src/server/cli/main.ts`).
2. **Per-session isolation stays intact at the IPC, child-process, and port boundaries:**
   - Each session receives its own `MessageChannelMain` data port (`MainMsg` / `HostMsg` + tab ports), stdout/stderr `PassThrough` streams, `SessionFiles`, `Hub`, ephemeral loopback `AppServer`, and Agent SDK child process (`claude`).
   - Control messages (`spawn`, `stop`, `log`, `exit`) travel over the shared `utilityProcess` `parentPort`. Stopping one session tears down only that session's server, agent child, and port without exiting siblings or the host process.
3. **Crash recovery stays automatic.** If the shared `utilityProcess` crashes or exits unexpectedly, `SessionPool` closes and emits `"exit"` on every active session handle (`Sessions.died` surfaces it to the user), and forks a fresh pool process on the next session start or restart.
4. **Standalone mode remains available.** Running `host.ts` without `--pool` still executes `main()` as a single-session process for standalone verification and packaging checks.

## Consequences

- Starting a second or subsequent session avoids spawning Electron/V8 and re-importing `@kladler/core` and `@anthropic-ai/claude-agent-sdk`, cutting second-session RSS overhead from ~177 MB/process to marginal JS/HTTP/Claude-child state and cutting second-session startup latency to warm in-process setup.
- Trade-off: an uncaught fatal V8 error (such as an OOM in Chromium's Node heap) in the host process affects all sessions currently co-hosted inside it, though each Claude Code CLI execution still runs in its own OS child process.
- `Sessions` (`src/sessions.ts`), `CardWatcher`, and the renderer keep their `SessionProcess` abstraction unchanged.
