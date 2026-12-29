# 0078. A coordinator acts without you only under a word of yours

- **Status:** Accepted. A word given after the user marked a session done opens it again
  ([1814](1814-a-session-is-done-again-and-your-word-opens-one.md)). A quote that asks for a push can be shorter than 8
  characters, and is widened to its sentence ([2260](2260-a-coordinator-passes-on-a-push-you-ask-for.md)).
- **Date:** 2026-12-23

## Context

A coordinator ([0071](0071-a-coordinator-is-a-session-without-file-tools.md)) hears that two of its sessions change the
same file, or that one asks something the user settled hours ago, while the user is asleep
([0077](0077-moonvane-wakes-a-coordinator-with-facts.md)). To be of use then it has to write to a session. That is the
first thing Claude does in MoonVane that makes another Claude work without a card in between, and what a coordinator reads
all day is text by others: answers of sessions, which quote files, web pages and work items. An instruction hidden in
one of those must not reach a session through it, and neither may the model's own idea of what the user would want.

Ways to decide what it may send:

| Way | What is wrong with it |
| --- | --- |
| The prompt says when it may | Nothing holds it. A model that is misled, or sure of itself, writes anyway. |
| A card for each message | The user is away, so everything waits for the morning. |
| A setting that lets it write | All or nothing, set before anyone knows the question. |
| A second model judges each message | It costs a turn each time, and it can be misled by the same text. |
| It quotes what the user said, and MoonVane looks the quote up | It covers only what the user said. That is the point. |

## Decision

- **A word is the user's own quote.** `note_word` takes a quote, and main looks for it in the messages the user typed to
  that coordinator: letter for letter apart from case and runs of spaces, from one message, at least 8 characters, and
  never from or to the middle of a word or number. "Able to land" isn't in "unable to land", nor "#4211" in "#42110". The
  word is kept as the user typed it, not as the model quoted it.
- **Main has its own list of what the user typed.** The hub posts `sent` only for what the user sends. A wake, a brief, an
  answer of a session, a click on a surface and the coordinator's own text never get into that list. Nor does what
  *Start from work item* puts in a message from Azure DevOps, the item's title included, since others wrote it.
- **`message_session` is the only way to write to a session, and main checks each one.** The session is one this
  coordinator started and isn't done, the word is a good word of this coordinator, and the message is written to the log
  before it is sent. If the log can't be written, nothing is sent. The checks and the sending happen in one go, so
  nothing can end the word in between.
- **Every use shows.** The session shows the message as the coordinator's, with the user's word under it, and its Claude
  reads that the coordinator wrote it. `coordinators.json` keeps the time, the session, the text, a summary and the word.
- **A word ends with its work.** Once none of the coordinator's sessions is open its words end, and what the user typed
  before can't be quoted again. What they said for one batch of work isn't a rule for the next. A word also ends when
  the user takes it back, or rewinds the conversation to before the message it is from. MoonVane sees a push some time
  after it was made. So what the user typed since it last saw something left to push stays, as in "merge it" right after a
  push of their own ([2335](2335-words-after-a-push-stay.md)).
- **Taking back stops, and doesn't undo.** A word that was taken back can't be used again, and the same quote can't bring
  it back unless the user types it anew. What the session did meanwhile stays: MoonVane can't know which of its commits
  came from one message. It counts them for the user instead.
- **Only the user takes back.** The window asks main for it, and no tool of the coordinator's does. MoonVane tells the
  session, in fixed words of its own, so nothing the coordinator writes stands between the user and the session. A message
  that Claude hasn't got yet is withdrawn, and the session is told nothing.

## Consequences

- MoonVane checks that the user said it, not that it fits. "#4211 goes first if two collide" is a good word under a message
  about something else. Only the prompt asks for a word that plainly covers the case, so what limits a wrong use is that
  it shows, can be taken back, and reaches no further than a session can. That session still asks for its own approvals.
- A quote can leave out what stood around it: "delete the old list" stands in "don't delete the old list". The log and the
  session show the quote, so the user can see it.
- The summary is the coordinator's own words, and it can be wrong. The log has the message's text beside it.
- What the user pastes counts as typed, whoever wrote it first. Only the part MoonVane itself copies, and what stands
  quoted in lines that start with `>`, can be told apart. A word never spans a quote.
- Without a word that covers it, a question waits for the user, also at night. Rules that stand for longer are
  [0092](0092-standing-rules-are-yours-alone.md). Passing a question on (CO8) is a later step. An answer of yours to a
  question the coordinator asks itself is a word too ([0086](0086-a-coordinator-asks-and-your-answer-is-a-word.md)).
- A message waits in the session's process until its turn is over. A word that ends meanwhile with its work or by a rewind
  doesn't stop it: it was sent while the word was good. Only taking that message back withdraws it. Another message under
  the same word stands until it is taken back too. If the process ends first the message is lost though the log has it. The coordinator hears that the
  session stopped, and can send it again.
- Taking back asks the session to stop. It isn't a stop, unless you say so ([1804](1804-take-back-asks-about-a-running-turn.md)): a turn that runs goes on to its end first, and what comes after is
  up to its Claude, as with anything it is told. Stop in the session ends a turn at once.
- What was done since is counted by commit time, so commits of the user's own in that worktree count too, and one made
  in the same second as the message doesn't.
- `coordinators.json` holds what the user typed to a coordinator until its work ends, and its words and log until it is
  archived. A session keeps the word it was told under in `~/.moonvane/said.jsonl`, with who wrote each of its messages.
  Both are in the clear and readable by the user alone.
