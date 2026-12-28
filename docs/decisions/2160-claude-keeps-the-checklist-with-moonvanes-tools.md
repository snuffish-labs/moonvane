# 2160. Claude keeps the checklist and its choices with tools of MoonVane's own

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

A session should show what Claude set out to do, how far it is, and what it settled for the user on the way
([#2151](https://github.com/snuffish-labs/moonvane/issues/2151)). Claude Code has a task list of its own, which looks like
the source to use. It was tried on 2026-12-28 against a tool of MoonVane's own, in 16 sessions on Opus 5.6 in a
throwaway repository:

- Claude Code's Task tools, only turned on, gave no list at all. With a line in the prompt they gave a good one, in 18 to
  42 calls for each request.
- MoonVane's own tool with a line in the prompt gave as good a list, in 4 to 13 calls, and none for a question or a small
  fix.
- Claude Code's list starts over in a fork and after a rewind, a compact takes its calls out of the stored
  conversation, and a subagent writes in the same list.

What Claude decided for the user is in no list. Reading it out of what Claude writes would be a guess.

## Decision

Every session but a read-only one and a coordinator gets two tools from MoonVane, and a part of the prompt that says when
to use them:

- `checklist` takes the whole list each time, so the last call is the list.
- `note_choice` takes one choice: what Claude chose, over what and why. Only what Claude notes with it is shown.

Both are always loaded and need no approval, as they only change what the chat shows. A subagent's call is refused.
MoonVane keeps both by session id, under the message Claude had read, in `~/.moonvane/checklists`. Claude Code's own task
list isn't shown.

## Consequences

- The prompt and the two tools take room in every session's context, also in one that never uses them.
- Whether there is a list is up to Claude. When it forgets to update it the list is behind, and MoonVane doesn't
  guess. Once the turn ends nothing is said to be under way.
- A skill that tells Claude to keep Claude Code's list gives two lists, of which MoonVane shows its own. The prompt says
  that another list doesn't take its place.
- A conversation that went on in a terminal comes back with the list as MoonVane last had it.
