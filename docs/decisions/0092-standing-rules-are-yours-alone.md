# 0092. Standing rules are the user's alone to write

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

A word ends with its work ([0078](0078-a-coordinator-acts-only-under-your-word.md)), so each evening the user says the
same things again: go on after a restart, fix a failed build. Rules that stand for longer let a coordinator act in a case
the user decided weeks ago. That is more than a word gives it: the user may have forgotten the rule, and no message of
theirs is near to show what they meant. So who can make a rule matters more than for a word.

| Way | What is wrong with it |
| --- | --- |
| The user says "always" in the conversation, and the coordinator keeps it | The model decides what the user meant for good. A misled one keeps a rule that nobody gave. |
| A tool that adds one, with a card for the user | The model writes the rule and the user presses a button at the end of the day. |
| A file in the repository | A branch, a pull request or a session can change it. |
| The user types it on a page of the window | It takes a visit to the page. That is the point. |

## Decision

- **Only the window adds and removes a standing rule**, on the coordinator's Rules page, over IPC that takes the window's
  main frame alone. `CoordinateCall` has no call for it, so no tool of a coordinator reaches it.
  `list_words` returns the rules, and `message_session` takes one's id as its `word`.
- **A rule belongs to the repository.** It is kept in `coordinators.json` by the repository's path, so it outlives the
  work, the coordinator and a quit. A coordinator of another repository can't use it.
- **A rule is one line of the user's.** Line breaks become spaces. It needs a letter, has at most 200 characters, and
  isn't there already in other capitals. What is too long is refused and never cut, since the end of a rule is often its
  condition. It isn't changed: remove it and add another.
- **Adding counts once it is written, removing at once.** A rule that can't be written isn't added. One that is removed is
  gone from memory also when the file can't be written, and an error says so.
- **What was sent keeps the rule's text.** The log and the session say `Standing rule: go on after a restart`, also once the
  rule is removed. A use that is taken back still counts as a use.
- **Take back ends a rule for that session alone.** The user takes back a message, not the rule, which is right for the
  other sessions. Without an end the coordinator could send the same again a minute later, so main refuses the rule for
  that session from then on. To end it everywhere the user removes it.
- **What is always the user's can't be a rule.** The page lists it: cards, trust, permission modes, and what leaves for
  Azure DevOps or GitHub. A rule lets a coordinator write to a session and nothing else, so whatever it says, the
  coordinator answers no card and pushes nothing itself.

## Consequences

- Every check that 0078 puts on `message_session` still holds: a session of its own that isn't done, a log written first,
  and the message shown in the session.
- MoonVane can't tell whether a rule covers the case. Only the prompt asks for that, as with a word. "Do what you think is
  best" is a rule MoonVane takes, and the user has then said so.
- A rule may ask for something a session has to ask approval for. The session then asks as its permission mode says. For a push,
  a merge and anything sent to Azure DevOps or GitHub it asks in every mode
  ([0090](0090-a-coordinators-session-asks-before-it-sends.md)). MoonVane takes "Push when the tests pass" as a rule, and it
  lets nothing out without your card. The prompts still say never to ask for one, and never to push on the coordinator's word.
- What the user types to the coordinator stays a word, also with "always" in it. The coordinator can say that a rule would
  help, and the user adds it on the page. A draft for them to save comes with CO8.
- A repository that moves to another folder has no rules there, as it has no coordinator there.
- An older MoonVane drops the rules when it writes `coordinators.json`.
