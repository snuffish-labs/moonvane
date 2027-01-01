# 2260. A coordinator passes on a push or a pull request you ask it for

- **Status:** Accepted; the card that stays each time amended by [2301](2301-always-covers-one-kind-of-call.md).
  A merge, auto-merge and anything else a session can do are passed on too, and MoonVane tells the
  coordinator which pull requests are open ([2309](2309-a-coordinator-has-a-session-do-what-it-cant.md))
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
- **A quote that names a push or a PR may be shorter than 8 characters,** such as "open PR" or "push it". The limit keeps a
  "yes" from being stretched, and these say what they ask for.
- **MoonVane widens such a quote to the whole sentence it stands in.** Quoting "push it" out of "Don't push it before noon"
  gives "Don't push it before noon", to the coordinator, to the session and to you.

## Consequences

- A condition in the sentence before isn't in the quote: "Wait for Anna. Then push it" becomes "Then push it".
- What you asked for before a session was marked done doesn't open it, as in
  [1814](1814-a-session-is-done-again-and-your-word-opens-one.md). A session with commits that aren't pushed isn't over yet,
  so an early "open a PR when it's done" works there. One whose branch is pushed already needs you to ask again.
- MoonVane doesn't check that the words ask for a push: the two prompts do, and then your answer on the card. A
  coordinator that is misled can get as far as that card, as it could before.
- What the coordinator can say about the pull request comes from the session's report. MoonVane doesn't look up whether it
  is open.
- Short requests are found by the words "push" and "PR". In a language that uses neither, a request takes 8 characters and isn't widened.
