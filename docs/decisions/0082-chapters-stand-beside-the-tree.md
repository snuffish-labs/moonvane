# 0082. A pull request's chapters stand beside its file tree, not in a view of their own

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

The Chapters lens (plan step CH2) showed Claude's chapters in reading order in place of the files: each with its story,
its files and minutes, and beside them the open one with what to check and *Read this chapter*. Since then the chapters
became rows of the file tree under *Suggested*, with the same order, titles, minutes, files and progress. What the lens
alone still had was a chapter's story, its count and *Read this chapter*, and reading them meant leaving the diffs.

Snuffish picked the tree with the lens retired on 2026-12-23, on the page *File tree: three directions*.

## Decision

- **The lens goes,** with its switch in the header.
- **The chapter you are in heads the context rail:** its number, minutes, title, story, what to check, how many of its
  files are viewed, and *Read this chapter*. It is the open chapter in *Suggested*, else the one of the file in view, so
  *Folders* has it too. A narrow review has no rail, so there it stands over the tree.
- **What to check stays a list to tick.** The board draws it as a line of text, which would take the ticks away.
- **⇧C goes to the tree** on *Suggested*, with the focus on the open chapter, and its chip is on that button.
- **`]]` and `[[` open the next or previous chapter in the tree,** and the rail's head follows. The diffs stay where they
  are, as when you open a chapter with a click. While you read one chapter alone, they read the next one instead.
  This amends [0040](0040-review-motions.md), where they acted only in the lens.

## Consequences

- A chapter's story and checks are in sight while you read its files.
- ↵ no longer reads a chapter: it opens and folds the row the focus is in. *Read this chapter* is a button with no key.
- Where the rail starts hidden (below 1280px), ⌘\\ brings the chapter's story and checks.
- A file Claude gave no reason for says nothing under *This file*: its chapter's story, which stood in there, is over it.
- A chapter with only generated files has no row in the tree, so the keys pass it by and it can't be read alone.
