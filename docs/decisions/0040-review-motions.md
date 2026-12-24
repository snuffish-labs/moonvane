# 0040. Review motions start with a bracket, so chapters move with a double one

- **Status:** Accepted
- **Date:** 2026-12-21
- **Amended by:** [0078. A pull request's chapters stand beside its file tree](0078-chapters-stand-beside-the-tree.md)

## Context

A teammate's pull request's review moved with J/K and N only. Plan step RX13 (issue 752) adds Vim's motions for it:
`]c` and `[c` for the next and previous change, `]t` and `[t` for threads, `]s` and `[s` for Claude's suggestions, `]f`
and `[f` for files, `gg` and `G` for the ends of the open file, and `zc` and `zo` to fold a change. The proposal
*PR review, IDE-grade* draws them in its key panel.

`[` and `]` alone already did two things: in Chapters they stepped the chapters, and in Threads they step the filters.
A key that both acts at once and starts a motion would make `]c` step a chapter first.

## Decision

- **In Files, `[` and `]` only start a motion.** Alone they do nothing; the second key picks what to move to.
- **Chapters move with `]]` and `[[`,** Vim's section motion, in Chapters as `]` and `[` did, stopping at the ends as
  the Next and Previous chapter buttons do. Their key chips say `]]` and `[[`.
- **Threads keeps `[` and `]` alone** for its filters: no motion acts there, so nothing clashes.
- **A key that ends no motion drops it** and counts on its own, as Vim does: `]` then `v` marks the file viewed.
- **The keys of a motion are the review's alone.** The window's hint key `f` and the lists' `gg` never see them.
- **The motions wrap at the ends as Settings › Vim's Wrap at the ends says** for the lists; off, they stop and the status
  bar says there is no next one. The status bar says where a motion landed, such as `change 3 of 9`.
- **Zen mode is `⇧Z`, and `Space z` in the leader panel** (plan step RX19, issue 759, added 2026-12-21). `z` alone
  would make every `zc` and `zo` wait for a second key or toggle zen first, and `⇧⌘F` is Send feedback. `⇧Z` is free in
  the review, needs no ⌘, and reads as the same letter. Esc leaves zen before
  it leaves the review.

## Consequences

- `[` and `]` in Chapters now take two presses; the chips say so.
- `z` alone stays a prefix: zen mode has `⇧Z` instead of the proposal's `z`, and its chips say so.
- The session's own review keeps `[` and `]` for its files: these motions are the pull request review's only.
