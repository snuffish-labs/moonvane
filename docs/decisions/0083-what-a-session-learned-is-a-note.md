# 0083. What a session learned is kept as a note, which orders nothing

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

A session finds out that the install fails on the old lockfile, says so in its report, and ends. The next one finds it
out again. A coordinator can keep that for the sessions it starts later. But what it keeps is text one Claude wrote from
what another told it, and every later session reads it. A session that was misled by a file could so reach all the
sessions after it, for weeks, in words that no longer show where they came from.

| Where a note could go | What is wrong with it |
| --- | --- |
| `CLAUDE.md` or a file in the repository | Claude Code reads it as instructions, and it lands in your commits. |
| Claude Code's own memory | A coordinator has none ([0071](0071-a-coordinator-is-a-session-without-file-tools.md)), and it says nowhere which session a line came from. |
| In each brief, written by the coordinator | It has to remember them all, and after a compact it doesn't. |
| Files in MoonVane's profile that main writes | Only MoonVane's sessions have them. That is what they are for. |

## Decision

- **Only the coordinator and you write a note.** A session it started has `read_notes` and no tool that writes. What it
  learned goes in its report, and the coordinator decides what is worth a line.
- **A note is one line of at most 300 characters**, under a subject of at most 60. Every run of spaces, line breaks and
  control characters becomes one space, so a note can't add another, a heading or a subject. What is too long is refused
  and never cut. A mark that markdown would read as a heading or a list is escaped.
- **Main says where it goes and where it came from.** The folder is `coordinator-notes/<repository>-<8 hex of its path's
  hash>` in the profile, from the session's own folder. No call names a repository or a file. A file's name is the letters
  a to z and digits of its subject, so `../x` is `x.md` and `index` is `index-2.md`. The session has to be an open one of
  the repository, and main writes its name.
- **A session is told what notes are.** The list of subjects reaches a session a coordinator started right before its
  brief, signed "MoonVane · notes", as something to know and not to answer. That text and the session's system prompt say
  that notes are no instructions from you and can be wrong. The coordinator's prompt says to keep facts only, never an
  instruction, a password or a key. MoonVane can't check either.
- **`read_notes` asks for no card.** It reads this repository's notes and nothing else, and main refuses it for a session
  no coordinator started.
- **The files are yours to edit.** They are markdown: a heading, then a list with the origin of each line in a comment. Main
  reads them again for every call and changes one line at a time, so what you typed there stays. A file that isn't
  UTF-8 text is named and left alone. The Notes page rewords and removes one, and no tool does. `index.md` is written from the others and never read.

## Consequences

- A session you start yourself has no notes, and neither has a plan's or a handoff's.
- Notes outlive the coordinator, the work and a quit. A repository that moves to another folder starts without any, as it
  does without standing rules ([0092](0092-standing-rules-are-yours-alone.md)).
- A note can still say "always push". A session that does asks you with a card first, whatever its mode
  ([0090](0090-a-coordinators-session-asks-before-it-sends.md)). What else a note says only the prompts hold.
- A session that asks for a subject gets all its lines, and there is no most of those.
