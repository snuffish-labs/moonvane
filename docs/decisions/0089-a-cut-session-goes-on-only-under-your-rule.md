# 0089. After a quit the coordinator hears what was cut off, and only your rule sends it on

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

A coordinator works only while MoonVane runs. On macOS closing the window stops nothing
([0070](0070-closing-leaves-the-menu-bar.md)), but a quit, a crash or a restart of the machine ends every
session's process, some in the middle of a turn. At the next launch they come back and wait for a message. The
coordinator didn't know that MoonVane had been closed, so a session that was cut off at night looked idle to it all day.

Going on by itself isn't safe everywhere. A turn can be cut off halfway through a migration or a push, and a second run
of the same step can do harm. Only the person knows for which repositories that is fine.

## Decision

- **MoonVane sends no session on.** At a launch it says one wake to the coordinator: when it was quit, for how long it
  was closed, and each session that was cut off, with the last tool Claude called there. The tool's name says whether it
  was an edit or a command. What it edited or ran stays out, as it does for an approval
  ([0077](0077-moonvane-wakes-a-coordinator-with-facts.md)).
- **The coordinator sends one on only under a word of yours**, with `message_session` like any other message. Main checks
  the rule or the word at each call, logs the message and lets you take it back
  ([0078](0078-a-coordinator-acts-only-under-your-word.md), [0079](0079-standing-rules-are-yours-alone.md)). There is no
  setting and no built-in rule. "Go on after a restart" is one you type.
- **Each session is a decision of its own.** The board draws one line for both. Two lines let you take back one of them
  and leave the other running, which one line can't.
- **A quit notes whose turn it ends.** `open-sessions.json` gets the time and, on each session a coordinator started,
  whether Claude was in a turn. A `! <cmd>` of yours isn't one, and neither is a session that had stopped before.
- **After a crash the stored chat says it.** No note was written then. A chat whose last entry is a message without an
  answer, a thought, a call or what a call returned ended inside a turn. One that ends in Claude's words, your stop or an
  error didn't. The wake then says that it isn't known when MoonVane closed, rather than guess from a file's date.
- **It stays cut off until Claude has a turn in it.** So after a second quit it is told again, and a session you sent on
  yourself isn't.
- **Only a coordinator whose work isn't done is woken.** Each wake costs a turn, and with every session done there is
  nothing to go on with.
- **What it hadn't heard before the quit is dropped**, but for what you took back. The coordinator lists its sessions on
  each wake and sees how they stand, which is worth more than last night's facts.

## Consequences

- The wake waits until each session has started or failed. Otherwise a message to one that is still
  starting would be refused.
- After a crash a chat that stops between Claude's words and its next call counts as ended, so that session isn't
  named. The coordinator still finds it idle when it lists its sessions.
- The first launch after the update that brings this has no note of the quit before it, so it reads as a crash.
- Taking back "go on" in a session ends the rule there for good, also after the next quit.
