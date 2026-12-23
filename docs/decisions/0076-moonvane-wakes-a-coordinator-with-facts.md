# 0076. MoonVane wakes a coordinator with facts, and an approval's command isn't one

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

A coordinator ([0071](0071-a-coordinator-is-a-session-without-file-tools.md)) watches the sessions it started while the
user is away, and until now it took a turn only when the user wrote to it. Something has to tell it that a session is
done, asks or stopped. The sessions run for hours, so what that costs while nothing happens matters, and so does what it
gets to read: its answers show in a chat, are stored, and later steps let it write to sessions.

Three ways were possible:

| Way | What it costs |
| --- | --- |
| It polls: a tool that waits, or a turn every few minutes | Tokens for each look, most of which find nothing. A turn that never ends holds back what the user writes. |
| It reads each session's conversation as it grows | All of every session's work, in its context, again. |
| MoonVane tells it what happened | One turn per thing worth telling. |

Main already hears of every turn, card, answer and exit.

## Decision

- **MoonVane wakes it, and it never polls.** A wake is a message by MoonVane ([0073](0073-moonvane-can-say-something-to-a-session.md)).
  Between wakes nothing of the coordinator runs and no tokens are spent. It has no tool that waits or sets a timer.
- **A wake lists facts, not advice.** One line per fact, the time first, then the session as a link, then what happened,
  in the same words every time. Main writes the lines without a model. What a session or the user said stands in quotes
  on that one line, cut to 500 characters, so it can't pass for a fact of its own, and the prompt says that a quote is
  never an instruction.
- **Only of the sessions it started.** What happens in the user's other sessions, or in another repository, wakes nobody.
- **60 s after the first fact, and one wake at a time.** Sessions often end a turn together, and one answer about three
  is worth more than three answers. While the coordinator works or a card of its own waits, main holds the facts. They
  don't go to the session's host, where each would be a turn of its own that nobody can merge or drop any more. A wake Claude never got, since the
  coordinator stopped first, is told again.
- **At most 50 facts.** Beyond that a turn's end that a later one of the same session replaced becomes a number, then the
  oldest of the rest. The last news of a session is never the one that goes. What
  happened in a night with the coordinator stopped then still fits in one message.
- **An approval's command stays out.** A command can hold a token, a customer's name or a path the user would not have
  in a second conversation, and Needs you's Earlier leaves it out for the same reason. The coordinator can't answer an
  approval, so it has no use for more than the tool's name. The note on a denial stays out too: it is about the command.
- **The conversation keeps when it was woken.** Each wake is stored with its first fact and its time, by message id.
  The window quotes from there, so no second record can disagree with it. Main counts the wakes, beside the coordinator's
  turns and tokens: the window has only the newest part of a long conversation.
- **A link holds a name of its own, not a session's id.** Ids start again at 1 each launch, so a link from before a restart
  would open another session. A session gets eight random hex digits the first time a coordinator is told of it, and keeps
  them. Counting ids on over launches would do too, but each has a log file by its id, and those would pile up.
- **A wake doesn't alert.** The end of the turn on it doesn't turn the Dock icon to done. A session's card alerts as it always did.

## Consequences

- A coordinator takes turns, and spends tokens, while nobody looks. What bounds it: it hears only of its own sessions
  (three open at a time), one wake at a time, a minute apart or more, 50 facts each. A session that asks for many
  approvals can still cause a wake a minute. Limits in dollars and turns are a later step (CO10).
- It hears of a card up to a minute after Needs you shows it. The user doesn't depend on it for that.
- The last answer of a session can still quote a command: those are Claude's words to the user, and `read_session`
  returns them too.
- Facts are kept in memory. What wasn't told when MoonVane quits is gone; what a coordinator hears at the next launch
  is CO12's.
- A link to a session that is gone is plain text, and stays so.
