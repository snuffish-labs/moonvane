# 2353. Your pick stays beside what Claude Code runs

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Claude Code can run a session on another model or in another mode than the one picked. Haiku in Plan is answered by Sonnet,
and Auto ends for a model that has no Auto. MoonVane showed only the pick, so it said what wasn't true.

## Decision

- **What runs comes from the turns.** The model is the one Claude Code names on its answers and at the start of a turn. Its
  reading of the context can name the picked one, so that counts only until the first turn after a change.
- **The pick isn't replaced.** The session's settings keep it, and `runsIn` says the mode it is in when that differs. Claude
  Code goes back to the pick by itself when it can, and then nothing has to be put back.
- **In and out of Plan is a pick.** You approve both, so the new mode takes the place of the old one.
- **It is said twice.** The status bar and the menu show both names for as long as they differ, and a line over the message
  box says it in words until you press OK. Snuffish picked both on
  [#2330](https://github.com/snuffish-labs/moonvane/issues/2330).

## Consequences

- MoonVane has no list of which model runs as which. It says what happened, not why, and only from the first answer on.
- A model whose list entry doesn't say what it stands for can't be compared, so nothing is said of it.
- After a restart a session goes on in the mode it was in, not the one you picked, as before.
