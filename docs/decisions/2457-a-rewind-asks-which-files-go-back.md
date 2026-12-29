# 2457. A rewind asks which files go back, from MoonVane's own snapshots

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Rewind to here took a message and all after it out of the conversation and left every file as it was, so Claude went on
from a conversation that no longer matched the folder ([#2378](https://github.com/snuffish-labs/moonvane/issues/2378)).
Snuffish picked the first of [three directions](https://claude.ai/artifact/SjVnywuxDuXgxV6rGUhkx1): it asks first, with a
tick for each file.

The Agent SDK can put files back itself (`rewindFiles`). Tried on 2026-12-29 with Agent SDK 0.3.358:

- It knows only the files that Claude's edit tools touched. What a command changed stays.
- It writes over what you changed in those files since, and doesn't say so.
- MoonVane's rewind goes on in a copy of the session, and the copy has none of the checkpoints.

## Decision

- **MoonVane keeps the folder as Claude begins on each message,** as a git tree, the way Review does
  ([decision 0009](0009-diff-snapshots.md)), and as Claude is done with it.
- **What changed between the two is Claude's, and what changed outside them isn't only Claude's.** Such a file starts
  without a tick, and so does one that another MoonVane session edited. It says who, as far as MoonVane knows.
- **Nothing is written that you didn't read.** When a file with a tick has changed since the list was made, nothing goes
  back, the conversation stays, and the list is read again.
- **The files go back before the conversation does.** When they can't, you are still where you were.
- **What is staged is left alone,** by you or by Claude, and what came in from `main` meanwhile stays. A file that goes back
  has its old text on disk, and a change to it that was staged is still staged.
- **When MoonVane doesn't have the folder from then, it rewinds as before,** without a question.

What we didn't pick:

- **Rewind at once, then offer.** The files are out of step with the conversation until you answer.
- **A menu on Rewind to here.** Three choices each time, and only a count of the files.
- **Claude Code's own checkpoints,** for the reasons above.

## Consequences

- Each message in a folder with git costs two snapshots, beside those Review takes.
- The snapshots are known only while the session is open. After a restart, or in a folder outside git, Rewind doesn't ask.
- Putting files back can't be undone, so the line in the chat names those that went back.
- What you change in a file while Claude works can't be told from what Claude changes.
- A file that git ignores isn't listed, and stays, also one that it began to ignore after the message.
- A message you send into a turn that runs has no snapshot of its own, so rewinding to it doesn't ask.
