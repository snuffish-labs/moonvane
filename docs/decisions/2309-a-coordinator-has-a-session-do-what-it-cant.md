# 2309. A coordinator has a session do what it can't, merging included

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

A coordinator has no tool that reads a file, runs a command or sends anything
([0071](0071-a-coordinator-is-a-session-without-file-tools.md)). [2260](2260-a-coordinator-passes-on-a-push-you-ask-for.md)
let it pass on a push or a pull request you type to it, and left every merge out. So "PRs created, set auto-merge" got the
answer that this stays with you, with commands to run by hand. It also offered to open two pull requests that MoonVane
itself showed as open.

Snuffish asked to have that fixed, asked whether a session can't do everything the coordinator can't, and said yes to
passing on "merge it" too.

## Decision

- **"I can't" is no answer when a session can.** The coordinator hands what you type to it to a session it started, or
  proposes a new one when none fits, and says which has it.
- **What is sent or merged goes by the rules of 2260.** Your own typed words have to ask for it. A standing rule, an answer
  to its own question, a report, a file or a work item never counts, and it doesn't bring it up itself.
- **The session's card stays,** in every permission mode ([0090](0090-a-coordinators-session-asks-before-it-sends.md)), until
  you press Always on one of its kind ([2301](2301-always-covers-one-kind-of-call.md)). It covers `gh pr merge`, with and without `--auto`, and
  Azure DevOps' auto-complete already.
- **Merging and auto-merge are two things.** The session does the one you asked for. It reads the pull request's state
  first, and stops when a check still runs or has failed and the command would merge at once all the same. "Merge it
  anyway", typed to either, has it go on. It goes past what the repository requires only when you ask for that in its own chat.
- **A draft is marked ready for review first,** as a command with a card of its own, since a draft isn't merged.
- **`list_sessions` says which pull request a session has open,** from what Landing knows. When it knows of
  none it says nothing, since there can be one it doesn't see, and the session looks for itself.
- **A brief lets a new session send nothing.** The coordinator writes the brief, so it isn't your word. The session
  prepares the comment or the work item, and sends it on a message under what you typed.
- **A quote that leaves out a "not", an "if" or a "when" is widened to its whole sentence,** or list item, as one for a push
  already was. So "Don't open an issue yet" can't be quoted without its "Don't". The words are known in English and Swedish.
- **What no session can do stays yours,** and the coordinator says where: answering a card, starting, restarting, stopping
  or archiving a session, and MoonVane's settings, limits and rules.

## Consequences

- The coordinator gets no new tool. What it may ask a session for grows, and so does what such a session takes your quoted
  words as leave for.
- That a session stops before such a merge, and that the coordinator hands work on, is in their prompts, and nothing checks
  it. The card shows the command and is where you decide. What the command does is in the words the session gives with it,
  which show among its steps, not on the card.
- For a draft you answer two cards per pull request.
- The card sees what goes to GitHub and Azure DevOps. What a session sends anywhere else goes as its permission mode says.
- A quote can now be longer than what the coordinator chose, and taking it back takes back the whole sentence.
- What MoonVane knows of a pull request is as old as its last read of the host.
