# 0025. Files open in Antigravity through its link, only inside a folder Klådler knows

- **Status:** Accepted; an absolute path from the session opens anywhere since [0034](0034-claude-opens-absolute-paths.md)
- **Date:** 2026-12-17

## Context

Snuffish asked on 2026-12-17 for every file path in Klådler to open the file in Antigravity, their editor
([#543](https://github.com/snuffish/kladler/issues/543)). Antigravity's docs name no way in from outside. Its
command-line launcher wasn't installed on their Mac, and they checked that
`open "antigravity-ide://file<absolute path>:<line>"` opens the file at the line. A path in a diff is relative to a
folder: a session's, or for a pull request a checkout Klådler doesn't know yet.

## Decision

- **The link, from main.** The renderer asks main to open a path in a folder it names by id (a session). Main builds
  `antigravity-ide://file<absolute path>:<line>` and hands it to the system with `shell.openExternal`.
- **Only inside the folder.** Main resolves the path against the session's folder and refuses one that leads out of
  it, so a diff can't open any other file on the disk.
- **Antigravity only.** It is the one editor asked for. Another editor comes with a Settings row and a new record.
- **Pull requests next.** Their paths open from your own checkout of each repository, a folder you pick once per
  repository in Settings, as a later step of #543.

## Consequences

- Nothing to install: the link works on a Mac where Antigravity is installed. Elsewhere `shell.openExternal` fails
  and the file says so.
- The path Klådler opens is checked in main, not trusted from the page.
