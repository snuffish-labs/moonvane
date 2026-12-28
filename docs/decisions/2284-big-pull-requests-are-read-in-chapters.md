# 2284. Claude reads a big pull request one chapter at a time

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

Claude's first read was one ask of 40 turns and 10 minutes, whatever the size of the pull request. It got the names of
the changed files but not their changes, and nothing noted which files it opened. On a pull request of 44 files it
suggested five comments, none on the later files, and Snuffish couldn't tell whether those were fine or never read.
Snuffish asked for big pull requests to be read by chapter, and to see which files were read.

## Decision

- **The changes go in the prompt.** Claude's tools show the branch as it is now, so a removed line reaches it no other
  way. The other choice was a file with the diff for Claude to open, but then whether it did is one more thing to hope
  for. One ask holds up to 60,000 characters of changes. The smallest files go first, and a file that doesn't fit is cut
  with a line that says so.
- **Big is more than 20 files to read**, or more changes than one ask holds in more than 5 files. Generated files and
  those that aren't text don't count.
- **Three kinds of ask.** One splits the pull request into at most 8 chapters. Each chapter is read by an ask of its own,
  with the same 40 turns and 10 minutes, and says what the other chapters must agree with. The last one gets what they
  found, looks for problems between them, and writes the summary, the tags and the walkthrough.
- **Three chapters at a time.** Each is a Claude Code process. One at a time would hold up the other pull requests in
  line for long, and all at once would take much memory.
- **At most 6 comments a chapter, and 5 between chapters.** A chapter asks for real problems and questions only, and says
  that most files need none.
- **What Claude saw comes from its Read calls that worked.** Two things are kept for each file to read: how much of its
  changes Claude saw, and how much of the file it opened. Opening a whole file makes up for added lines the prompt left
  out, but not for removed ones, which aren't in it any more. A file found with Grep alone counts as not opened.

## Consequences

- A big pull request costs more of the Claude limit than before: an ask for each chapter and two more. Tried with real
  Claude on 2026-12-28, on one of MoonVane's own with 44 files, it left 19 comments and not 3, 17 of them right, in 231
  seconds and not 100, with about four times the output tokens.
- A small one costs a little less than before, since Claude opens fewer files: 8 files took 56 seconds and not 76 over
  three runs. It then finds more in the changed lines, and less in the code that calls them.
- A chapter that fails doesn't take the others with it. When every chapter fails, or the split or the last ask does, the
  whole read fails, and Read again goes on from what was done until MoonVane restarts.
- Settings and the branch are checked before each ask, so a read that will be thrown away stops there.
- That a file's changes were in the prompt doesn't prove that Claude thought about them. The review must say what is
  known, not more.
