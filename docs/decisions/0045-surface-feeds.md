# 0045. Surfaces show live data from a fixed list of feeds

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

`$data` in a surface changed only when Claude ran a turn and patched it. A pinned monitor, such as the state of the
working tree, went stale as soon as Claude stopped, and keeping it fresh cost a turn each time. Issue
[#712](https://github.com/snuffish-labs/moonvane/issues/712) asks for data MoonVane reads itself.

## Decision

- **A surface names feeds from a fixed list**, `feeds=["git.status"]`. The names are in `@moonvane/dsl`, so the same
  check runs on open and on patch. A surface can't pass a command, a path or an argument.
- **A feed only reads**, and only in the session's own folder or what MoonVane has already synced for it.
- **A feed's name is its place in `$data`**: `git.status` fills `$data.git.status`. The surface needs no binding of its
  own, and a feed that fails says so in the same place, as `error`.
- **The session host reads on a timer**, 3 seconds after the last read ended, and only while a surface shows the feed.
  A file watcher would need the ignore rules git already applies, and misses commits made in a worktree's own folder.
- **A new value goes out as a `STATE_DELTA` alone.** A surface patch also ends the `Running <action>…` pill, which only Claude's
  answer should do.

## Consequences

- An open surface with `git.status` runs `git status` every few seconds. It takes no lock, so it doesn't get in the way
  of git commands Claude runs, but it costs more in a very large repository.
- Claude doesn't see a feed's values. A click that needs them passes them along, as in `emit("commit", $data.git.status.branch)`.
- Each new feed is a change to MoonVane: a name, a reader, and a row in the
  [reference](../reference/dsl-surfaces.md#feeds).
