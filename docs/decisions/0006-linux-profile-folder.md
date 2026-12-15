# 0006. Klådler's own profile folder on Linux

- **Status:** Accepted
- **Date:** 2026-12-15
- **Supersedes:** the Linux path in [0005](0005-own-log-files.md) (`~/.config/Klådler/logs`)

## Context

Electron names the profile folder (`userData`) after the app. On Linux, when the name has a letter outside ASCII,
as "Klådler" does, it takes `userData` to be `~/.config` itself: Chromium's profile (`Cookies`, `Local Storage`,
`Preferences`, caches and so on) lands loose among every other program's settings. An ASCII name gives
`~/.config/<name>`. macOS is not affected and keeps `~/Library/Application Support/Klådler`.

## Decision

- On Linux the main process sets `userData` to `~/.config/kladler` (`$XDG_CONFIG_HOME/kladler` when set) before
  anything reads it. Lowercase ASCII, like the package name and most Linux config folders.
- The logs move with it, to `~/.config/kladler/logs`.
- Nothing is migrated. What Electron wrote loose in `~/.config` is Chromium state for vc's page on a random loopback
  port (cookies and local storage that don't carry over between runs anyway) and caches, and those generic names
  could belong to another app with the same problem, so moving them automatically could take someone else's files.

## Consequences

- Klådler's Linux profile is one folder that can be backed up or deleted whole.
- Files from earlier runs stay in `~/.config` until removed by hand. Electron 45 writes these: `Cache`,
  `Code Cache`, `Cookies`, `Cookies-journal`, `Crashpad`, `DIPS`, `DawnGraphiteCache`, `DawnWebGPUCache`,
  `Dictionaries`, `Extension State`, `GPUCache`, `GPUPersistentCache`, `Local State`, `Local Storage`,
  `Network Persistent State`, `Preferences`, `Session Storage`, `Shared Dictionary`, `Trust Tokens`,
  `Trust Tokens-journal`, `blob_storage`, `declarative_performance_observer.db` and its `-journal`, plus the early
  logs in `~/.config/Klådler/logs`. Check a name isn't another program's before deleting it.
