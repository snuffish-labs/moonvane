# NNNN. A coordinator passes on a push or a pull request you ask it for

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

A coordinator writes to its sessions under your words ([0078](0078-a-coordinator-acts-only-under-your-word.md)), but its
prompt forbade it to tell one to push or to open a pull request, whatever you typed. So "create PR" got the answer that
you should type it in the session. That sent you away from the one place you were working in, for a request that was
plainly yours. The session's own card ([0090](0090-a-coordinators-session-asks-before-it-sends.md)) guards the push
either way.

## Decision

- **What you type to the coordinator can ask a session to push or to open its pull request.** It passes that on with
  `message_session`, also to a session that is done. When several could be meant it asks you which, and still sends it
  under what you typed.
- **Only words you typed count.** It never does so on its own idea, because a session, a file or a work item says so,
  under a standing rule, or under an answer to a question of its own. A merge isn't passed on.
- **The session reads your words, not only the coordinator's.** MoonVane quotes the word in the line over the message,
  from its own list of what you typed. So the session can see that you asked for a push. When the words are about something
  else, or there are none, it says that you have to ask. A message under a standing rule has no quote.
- **The card stays,** each time and in every permission mode. The coordinator still has no tool that pushes or opens
  anything.
- **A quote may be shorter than 8 characters when it is a whole message that names a push or a PR,** such as "open PR"
  or "push it". The limit keeps a "yes" from being stretched, and these say what they ask for. Part of a longer message
  still needs 8, so "push it" can't be cut out of "don't push it".

## Consequences

- MoonVane doesn't check that the words ask for a push: the two prompts do, and then your answer on the card. A
  coordinator that is misled can get as far as that card, as it could before.
- What the coordinator can say about the pull request comes from the session's report. MoonVane doesn't look up whether it
  is open.
- Short requests are found by the words "push" and "PR". In a language that uses neither, a request takes 8 characters.
