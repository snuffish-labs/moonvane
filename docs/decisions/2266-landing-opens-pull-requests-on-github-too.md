# 2266. Landing opens a coordinator's pull requests, on GitHub as in Azure DevOps

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

Once a coordinator's sessions were done, nothing said where their pull requests are opened. Landing opened drafts in Azure
DevOps alone, since "other remotes only get the push" ([0088](0088-moonvane-pushes-on-your-press.md)). On GitHub it
stopped at "pushed", and no place said what was next. Since then GitHub is a second source of pull requests
([2054](2054-github-is-a-second-source.md)), with a sign-in MoonVane may use. Snuffish picked *A · Landing opens them*
from three directions on 2026-12-28 ([#2254](https://github.com/snuffish-labs/moonvane/issues/2254)).

## Decision

- **Landing opens a draft on either host.** All that 0088 says about a press, a failure, one pull request per branch and
  its title and description holds on GitHub too. This replaces its *Other remotes only get the push* for GitHub; any other
  host still gets only the push.
- **Landing's button always says its next step:** push and open, only open what was pushed before, open what is left after
  a failure, sign in, track the repository, or go to Pull requests. No row stops at `pushed` where a pull request can follow.
- **MoonVane says how far the work is, not Claude.** The coordinator's turn stands for hours while you push and open, so what
  Claude wrote of it goes stale. It says what was done and checked, and MoonVane adds each session's line and what is next,
  from what Landing knows. The strip over a session and its row in the sidebar say the same.
- **A session you started yourself has Open PR on GitHub too,** with its sheet, where you read and change the title and the
  description before they are sent. They start from the last commit, since you gave no brief. One of a coordinator's
  sessions has Open Landing there instead, so each pull request has one place it is opened from.
- **`origin` says which repository it is.** So one you don't track in Settings gets its pull requests too. They are in no
  list here, so their numbers lead to GitHub until you press Track.
- **Without a sign-in it only pushes,** and says so before you press.
- **Where the repository allows no drafts, nothing is opened.** The row then has a button of its own that opens them ready
  for review. That asks people for a review, so main takes it only after GitHub has refused a draft there.
- **Whether one is still a draft comes from the last read.** Until a read has it, it is one if MoonVane opened it as one.

## Consequences

- You don't see a title or a description before they are sent. They are the session's name and the brief you read on the
  proposal card, in a draft that asks nobody.
- GitHub is asked once per read how a pull request ended that no list has, such as one in a repository you don't track.
- A repository that has another owner or name now is found by the address `origin` still has. MoonVane then can't tell that
  you track it, and offers to.
- When `origin` is your fork, the pull requests are opened in the fork, since that is the repository the branches go to.
