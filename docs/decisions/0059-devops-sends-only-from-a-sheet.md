# 0059. DevOps sends only from a sheet you approve

- **Status:** Accepted; your own drop of a card on the board is sent without the sheet by 2245
- **Date:** 2026-12-22

## Context

MoonVane gets a DevOps view: your work items, sprints and discussions from Azure DevOps, tied to Claude sessions.
Until now it wrote to Azure DevOps only for pull requests: Post, Reply and Push. Work items are shared with people who
don't use MoonVane, and a comment or a move notifies them at once. Others also change the same items all day, so what
you see can be old when you act on it. Snuffish approved the
[mockups](https://claude.ai/artifact/WgXd2CiYwLHHCsYAwRtj6G) and the
[build plan](https://claude.ai/artifact/QQ7MJqhvEzSVb81PvjdFDj). Tracking issue
[#1119](https://github.com/snuffish-labs/moonvane/issues/1119) holds the steps.

## Decision

- **Only you send.** Every change to a work item goes through one sheet that shows all of it, and through one module.
  A session gets no tool that reaches Azure DevOps. Claude can put a draft on the sheet and nothing more.
- **Nothing moves by itself.** When a pull request opens or is merged, MoonVane asks. *Never* is the other choice.
- **A change carries the revision you saw.** Azure DevOps refuses it when the item has moved on. MoonVane then reads
  the item again, and asks when the same field or the state changed.
- **No blind resend.** When no answer comes, MoonVane looks whether the change arrived before it offers to send again.
- **Reading comes first.** The first ten steps only read, and each is useful without the ones after it.
- **One package and one sync process,** as [decision 0007](0007-features-are-packages.md) says. Work items have a
  timer of their own, so they never hold up pull requests.
- **A copy is kept in the profile** for speed and offline use: your items, the current sprint and the items opened
  last. It is readable only by you, not encrypted, and deleted at sign-out.
- **The approved mockups are the boards.** They replace the canvas pages *E · DevOps* and *F* for this view.

## Consequences

- Sending takes one more key press than in Azure DevOps.
- Work item text lies in the profile in the clear, as the pull request clones already do.
- A token needs Project and Team (Read), and Work Items (Read & write) from the first step that sends.
