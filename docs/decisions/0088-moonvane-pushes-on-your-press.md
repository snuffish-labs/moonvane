# 0088. MoonVane pushes a coordinator's sessions and opens their pull requests on your press, and on nothing else

- **Status:** Accepted. A session with files that aren't committed no longer holds the others back, and Landing
  can commit them ([1817](1817-landing-commits-and-a-gone-folder-comes-back.md)). GitHub gets pull requests too
  ([2266](2266-landing-opens-pull-requests-on-github-too.md)), and you can leave sessions out
  ([2428](2428-you-untick-what-stays-out-of-landing.md)).
- **Date:** 2026-12-24

## Context

A coordinator's sessions commit and don't push. [0084](0084-the-order-to-land-in-comes-from-git.md) works out the order
to push them in, and until now you did each push by hand, in the right order, from three or four worktrees. MoonVane has
pushed only fixes to a pull request of yours before ([0023](0023-fixes-on-your-own-pr.md)). A push is seen by others and can't
be taken back, so the question is who may start one, and what exactly it sends.

## Decision

- **Only the button on Landing pushes or opens a pull request.** The window asks over `coordinator:push`, which main takes from its own page alone.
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
- **In Azure DevOps it opens a draft pull request too,** right after each push, where `origin` is there and you are signed in.
  It goes from the session's branch into the branch the work lands on. It is a draft, so it asks nobody for a review until you
  publish it.
- **The pull request has the session's name as its title and its brief as its description,** and nothing else: no reviewers, no
  work items, no report of Claude's. The brief is what the coordinator told the session to do, which you read on the
  proposal card before you started it. MoonVane leaves out the lines it puts under a brief itself. When the conversation no longer
  has the brief, as after `/clear`, the description is empty.
- **One pull request for a branch.** One that is open from it already, also one you opened, isn't opened again. New commits go into it.
  Once it is completed or abandoned, another is opened only for new commits. A sync can be minutes old, so main asks Azure
  DevOps at the press whether it is still open, and has you look again when it isn't.
- **Other remotes only get the push.** So does Azure DevOps while you are signed out, and the page says so before you press.
- **A failure stops at its row.** The row has git's or Azure DevOps's own words and the rest isn't sent. What is there already is
  passed over, so the next press goes on from there: a branch that arrived isn't pushed again for its pull request.
- **A session with nothing to push is passed over,** isn't counted and doesn't hold the button back once it is done.
- **`landed.json` keeps which commit went where, when, and as which pull request.** Git knows the first only until the branch
  is deleted on the remote, and not the rest. Once `origin` is another address, nothing counts as pushed there until it is.

## Consequences

- A check you run in a `pre-push` hook doesn't run here. It has to run before that or in CI.
- A branch your session renamed on purpose has to be pushed from a terminal.
- A branch of that name that others have on `origin` moves forward when yours is built on it, as with any push. You see the
  names on the proposal card.
- A session can change where `origin` points while it works. The page has the address as the line's tooltip, and a change
  after you saw it stops the push.
- A session of a coordinator's that pushes by itself asks you with a card first, whatever its mode
  ([0090](0090-a-coordinators-session-asks-before-it-sends.md)).
