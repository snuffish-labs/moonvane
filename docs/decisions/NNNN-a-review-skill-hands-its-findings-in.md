# NNNN. A review skill hands its findings in

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

Teams have review skills of their own, which know their code better than a recipe of MoonVane's could. Run in a session,
such a skill ends in a long message in a chat, apart from the review where you read the code and write your comments
([#2554](https://github.com/snuffish-labs/moonvane/issues/2554)).

## Decision

- **MoonVane is where findings land, not one more reviewer.** Any skill can be the one that finds them.
- **A session hands them in with a tool**, `hand_in_findings`, that every ordinary session has. Its prompt says to use it once
  a pull request is reviewed, so a team changes nothing in its skill.
- **It needs no approval.** It only shows something to you, and posts nothing. What reaches the author still goes through your
  review and Post.
- **Each finding carries what a reviewer needs to judge it**: how serious it is, whether the review verified it, what
  happens, the proof and the fix, apart from the comment to the author.
- **MoonVane works out which pull request it is** from the number and the repository of the session's folder, and says no when
  it isn't in your list.
- **They are kept until the pull request leaves the list**, one report for each skill, the newest.

The other choices were to read findings out of the chat's text, which each skill writes its own way, and to have teams write
a file in a format of ours, which every skill would have to be changed for.

## Consequences

- The tool's text takes a little of every ordinary session's context.
- Whether a skill's findings come in depends on Claude calling the tool. The review shows nothing when it doesn't.
- `pull-findings.json` holds text about your code in the clear, as `first-reads.json` does.
- A session's own Review shows no findings yet.
