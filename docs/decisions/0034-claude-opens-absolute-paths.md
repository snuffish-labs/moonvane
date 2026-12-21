# 0034. A file Claude names by its absolute path opens wherever it is

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

[Decision 0025](0025-open-files-in-antigravity.md) opens a file only inside the session's folder, so a diff can't open
any other file on the disk. Surfaces and the chat's file links use the same way in, `review:open`. On 2026-12-21 a
surface listed screenshots Claude had saved in `~/.cache/agent-artifacts`, outside the repository, and each row failed
with "isn't a file in" the folder. Claude worked around it by opening the screenshots in a browser.

## Decision

- **Absolute paths from the session open anywhere.** `review:open` opens an absolute path wherever it is, as long as
  it names a file. Claude in that session can already read the whole disk, so opening a file it names in the editor
  gives it nothing new.
- **Relative paths stay inside the folder.** A diff's paths are relative, so they keep 0025's check, symlinks
  included.
- **Pull requests keep the check.** A path in a pull request comes from other people, so `pulls:open-file` still
  refuses anything outside the checkout.

## Consequences

- A surface or a chat link can point at screenshots, logs or notes Claude keeps outside the repository.
- A link in the chat can hold text Claude quoted from elsewhere, such as a pull request comment, so one click can open
  any file in the editor. Opening only shows the file; Antigravity runs nothing from it.
- A path that names no file, or a folder, fails with "isn't a file", and the surface shows it.
