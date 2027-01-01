# 0005. Log files without a logging library

- **Status:** Accepted; its Linux path superseded by [0006](0006-linux-profile-folder.md)
- **Date:** 2026-12-15

## Context

Plan step 7 asks for one log file per process, rotated by size, a "Reveal logs" menu item, and a short id on every
error the user sees, also written in the log. `electron-log` and `winston` do this and more: transports, remote
sinks, console hooks, formatting options. Klådler needs none of that yet, and AGENTS.md asks for a reason before
any new runtime dependency.

## Decision

- `src/log.ts` writes the files itself with `node:fs`: one line per entry (`<ISO time> <level> <text>`), levels
  `info`, `warn` and `error`. About 50 lines.
- Writes are synchronous, so the lines just before a crash reach the disk. The main process logs a few lines a
  minute; this only needs revisiting if a busy process (a session's) turns out to log much more.
- Each file is rotated before it would pass 1 MB, keeping two old ones (`main.1.log`, `main.2.log`).
- Files live in Electron's logs folder: `~/Library/Logs/Klådler` on macOS, `~/.config/Klådler/logs` on Linux.
- An error the user sees gets a six-character hex id, written with its stack in the log and shown under the message.
- The main process writes `main.log`; each session's output goes to `session-<id>.log` (plan step 7b), stdout as
  `info` and stderr as `warn`.

## Consequences

- No dependency to audit or upgrade, and the format is plain text anyone can grep.
- No log levels to switch, no JSON lines. If a later step needs either, it changes `src/log.ts` or brings a library
  in a new record.
