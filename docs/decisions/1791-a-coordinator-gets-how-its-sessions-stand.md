# 1791. A coordinator gets how its sessions stand with every message

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

A coordinator was told to call `list_sessions` at each wake ([0077](0077-moonvane-wakes-a-coordinator-with-facts.md)).
Used for real, it did so in 15 of 33 wakes, and its prompt said nothing of questions from the user. So "Where are we?"
was answered from what it had heard long before, and a headline said that all were done with one of three done
([#1779](https://github.com/snuffish-labs/moonvane/issues/1779)). A message you typed also overtook the facts that main
held for the next wake, up to a minute old.

What you type goes from the window straight to the session's host, so main can't add to it on the way.

## Decision

**MoonVane gives it both with every message, so nothing depends on the model asking.** A `UserPromptSubmit` hook in the
host asks main for what `list_sessions` returns and for the facts that no wake has told, and Claude Code puts the answer
beside the message.

- The hook runs just before Claude reads the message, so a queued one gets how things are then.
- The chat doesn't show it, and it is no message of yours: no word can be quoted from it.
- What went with your message wakes nobody any more.

What was tried on paper and left out:

- **A firmer prompt.** It was followed less than half of the time as it was.
- **The list in the wake's text.** Your own messages wouldn't have it, and the window shows a wake's text.
- **Facts sent to the host as they happen.** Decision 0077 keeps them in main, where they can still be merged or dropped.

A card you answer before the wake that would tell of it no longer causes one, and neither does your answer to an
approval. 0077 counted both. They still go with the next wake.

## Consequences

- Each message costs the tokens of the list, a few hundred for a handful of sessions, in place of a call and its answer.
- A message sent into a running turn has no such hook. Its facts go with the next wake.
- Claude Code cuts what a hook adds at 10,000 characters. MoonVane stays under that: with very many sessions Claude is told
  to call `list_sessions`, and facts that don't fit cause a wake as before.
- Checked with the bundled Claude Code against a stand-in for the API: the context reaches the request. Not yet checked
  with a real model.
