# 0088. MoonVane pushes a coordinator's sessions on your press, and on nothing else

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

A coordinator's sessions commit and don't push. [0084](0084-the-order-to-land-in-comes-from-git.md) works out the order
to push them in, and until now you did each push by hand, in the right order, from three or four worktrees. MoonVane has
pushed only fixes to a pull request of yours before ([0023](0023-fixes-on-your-own-pr.md)). A push is seen by others and can't
be taken back, so the question is who may start one, and what exactly it sends.

## Decision

- **Only the button on Landing pushes.** The window asks over `coordinator:push`, which main takes from its own page alone.
  A coordinator has no tool for it, no wake and no rule of yours starts it, and it doesn't ask you to confirm: the page
  says what the button will do.
- **Main checks at the press, and trusts nothing the page had.** Every session is done, runs nothing and has no card that
  waits. Git is asked again whether anything isn't committed, and works the order out again. The order, each branch, each
  commit and the address have to be the ones you saw. Otherwise nothing is pushed and the page says why. A worktree can have
  settings of its own, so its address is read once more right before its push.
- **It pushes the commit you saw,** as `git push origin <commit>:refs/heads/<branch>`, so nothing goes that was committed a
  moment later. The branch then follows the one on `origin`, as after `git push -u`.
- **Never forced, and never another branch.** A session's own branch is the one MoonVane made its worktree for. One that has
  another checked out holds the button back, and so does one on the branch the work lands on.
- **Nothing beside the branch goes along:** no tags and no submodules, whatever git's settings say.
- **Git signs in as it does in a terminal.** MoonVane adds no sign-in of its own, and neither git nor `ssh` may ask for one.
- **The repository's hooks don't run.** A session can write a `pre-push` hook, and nobody would see what it does. Git LFS sends
  its files from such a hook, so MoonVane doesn't push a branch that changes a file LFS keeps, and says to use a terminal.
- **A failure stops at its row.** The row has git's own words and the rest isn't pushed. What `origin` has already is passed
  over, so the next press goes on from there.
- **A session with nothing to push is passed over,** isn't counted and doesn't hold the button back once it is done.
- **`landed.json` keeps which commit went where, and when.** Git knows the first only until the branch is deleted on the
  remote, and not the second. Once `origin` is another address, nothing counts as pushed there until it is.

## Consequences

- A check you run in a `pre-push` hook doesn't run here. It has to run before that or in CI.
- A branch your session renamed on purpose has to be pushed from a terminal.
- A branch of that name that others have on `origin` moves forward when yours is built on it, as with any push. You see the
  names on the proposal card.
- A session can change where `origin` points while it works. The page has the address as the line's tooltip, and a change
  after you saw it stops the push.
- Whether a session may push by itself is up to its own mode and your words, not to this.
