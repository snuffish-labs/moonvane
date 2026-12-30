# 2591. An answer from Needs you goes at your next press

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

An answer from Needs you waited 8 seconds before it was sent, so that Undo could take it back. Measured, that was the
longest wait in the app: 8.0 seconds until Claude had the answer, against 8 ms for the same Allow in the session
([#2565](https://github.com/snuffish-labs/moonvane/issues/2565)). Snuffish picked *B. At your next press* on 2026-12-30
from three drawn directions. The others were to send at once, without Undo, and to send approvals at once and hold only
answers to questions.

## Decision

- **Your next press or click in the window sends the answer.** U or Undo as that press takes it back. When you press
  nothing, it goes when the Undo window ends.
- **What may lead to Undo doesn't count:** a right-click, ⇧F10 and the keys that walk a menu, Tab, and U where it can't
  undo. Nor does what belongs to another press: a modifier on its own, a held key's repeats and the second click of a
  double-click.
- **Quitting doesn't count,** neither ⌘Q nor what you press in its question. Quit now drops an Allow that hasn't left, so
  that no command starts and is cut off.
- **The window sees the press and main sends.** Main still holds the answer, so closing or quitting can't lose it, and
  its own time runs out if the window never asks.
- **An answer from the phone keeps its whole Undo window.** A press on the computer may be someone who hasn't seen it,
  and the phone still shows Undo.

## Consequences

- A wrong answer can be taken back only as the very next thing you do in the window.
- Going to the answered session sends the answer, so its folded card with Undo shows only for answers from the phone.
- A press in another app, or inside a drawing with code, isn't seen. The answer then goes when its time ends.
