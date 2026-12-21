# 0049. A definition is found by searching the PR's clone, not by a language server

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

Plan step RX18 ([issue 758](https://github.com/snuffish-labs/moonvane/issues/758)) shows a name's definition from a
teammate's pull request without leaving the review. A diff holds only the changed lines, so the answer has to come from
the whole repository, which MoonVane already keeps as a clone ([0012](0012-pr-clones.md)).

A language server gives the exact answer: it resolves imports, overloads and types. But it needs one server per
language, installed and kept up to date. Most need the project restored and built first, which runs the branch's own
scripts, analyzers and plugins, and that is code from someone else. C#'s and TypeScript's also take many seconds and
much memory on a large repository, for each pull request opened.

## Decision

- **Search the text.** Main runs `git grep` for the name over the pull request's commit and keeps the lines that look
  like a declaration of it. The window picks among them with the grammars it already colours code with, as the review's
  go-to palette does for changed lines.
- **Say when it isn't sure.** With more than one declaration left, the peek lists them all instead of guessing.
- **Read git's objects, never the worktree.** The search names the commit, so nothing of the branch runs, no symlink is
  followed and no path can lead out of the clone. It fetches nothing.
- **Ask for no clone.** The clone comes with Claude's read. Until then the peek says there is no copy yet, rather than
  starting a download because the pointer rested on a word.

## Consequences

- It works in every language with a grammar, at once, with nothing to install.
- It matches names, not meanings. Two classes with a `Run` method give two candidates, and a name from a package gives
  none.
- A declaration in a shape the search doesn't know is missed, and the peek then says it found none.
- With Claude's reading turned off for a repository there is no clone, so there is no peek there either.
- A language server can replace the search behind the same channel if this turns out too weak. Running one on a
  teammate's code needs a decision of its own.
