# 2452. MoonVane keeps what it and its sessions use, on this computer

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Snuffish asked on 2026-12-29 for a way to see how MoonVane does for CPU and memory, and to use that to make MoonVane
itself better ([#2442](https://github.com/snuffish-labs/moonvane/issues/2442)). The budgets in CI
([decision 0021](0021-performance-budgets.md)) measure a fresh app for a minute, not a day with six sessions.

Electron tells of its own processes only. Claude Code and what it starts, such as a build, are ordinary processes that
the system alone knows, and they are where most of the CPU goes.

## Decision

- **Everything is read from the system's process table,** Electron's own processes too, so all numbers mean the same.
  Electron says only what each of its processes is for.
- **CPU is a share of one core,** as `top` and Activity Monitor say it: two busy cores are 200 %. It is the CPU time used
  between two readings, with that of processes that ended meanwhile where the system still tells it.
- **Memory is what would come free if the process ended.** On macOS that is the footprint, which Activity Monitor calls
  Memory; on Linux the process's own pages, in memory and swapped out. The usual resident size counts what processes
  share once for each: for one session on Linux it said 870 MB where 391 were used. Processes that are forks of one
  another, as a browser's are on Linux, also share pages of their own, which are split between them: 60 browsers of a
  test run had 6.2 GB before that, where the computer used 5.2.
- **A small program of our own reads it on macOS,** `src/native/mac-processes.c`, built by `npm run build`. It asks the
  system about every process in about 5 ms.
- **A reading every 30 seconds, always,** in the profile's `performance` folder: a file per day, seven days, 30 MB at
  most. A slow afternoon can then be looked at the day after. When main or a window stood still for 250 ms or more, that
  is in it too.
- **Nothing leaves the computer by itself.** The record names programs and sessions' ids, never folders, commands or
  what was said. Copy diagnostics and Send feedback get numbers and MoonVane's own parts only, since the repository is
  public.
- **It only shows.** It ends no process and warns of nothing.

What we didn't pick:

- **`ps` on macOS.** It takes about 40 ms of CPU each time, has no footprint and leaves out what ended children used.
  Its resident size was between half and almost four times the footprint.
- **`top` or `footprint` on macOS.** They have the right number, but take about a second in all, or 80 ms per process.
- **A package for it.** Those we know run the same commands, or are native code we would have to trace.
- **A switch to turn the record off.** It costs too little to need one, and the day you want it is the day after.

## Consequences

- `npm run build` on a Mac needs the C compiler from Apple's command line tools, which `git` needs there too.
- What root's processes use can't be read on macOS. No session starts one without `sudo`.
- MoonVane runs on macOS and Linux only, and the reading fails on anything else.
- Any session can read the record. Its fields are in [the profile page](../reference/profile.md#performance), and each
  line says which build it was.
