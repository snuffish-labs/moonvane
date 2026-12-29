# 2390. A session opens at the end of its conversation

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Since [0046](0046-chat-in-two-sides.md), opening a session or coming back to it landed at the start of its newest turn,
so that a long answer could be read from its top. The end of that turn was then under the message box, with what it asks
of you and its buttons. And since landing there counted as having scrolled up, the session came back at the same place
each time. Snuffish reported it as a bug on 2026-12-29, for a session and for a coordinator: the chat isn't at the
bottom.

## Decision

- **Going to a session lands at the end of its conversation,** each time: when it opens, and when you come back to it from
  another session or view, also where you had scrolled up in it.
- **It stays at the end while more is drawn there.** A coordinator's next step or a diagram comes after the messages do.
  Your first press or scroll ends this, since what you open grows as well.
- **What isn't leaving the session keeps your place.** When only the chat was away, behind a maximized stage or plan,
  the session's Review or a coordinator's Landing, Notes or Rules, you go on where you were unless something has happened since.
- **Jump to latest still goes to the newest turn's start.** You press it while you read older turns, to read what came.

## Consequences

- A long answer is read by scrolling up to its start.
- A place you had scrolled up to is lost when you look at another session.
