# 2247. A tag says it is the reviewers' turn

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

On your own pull request, *Ask for re-review* opened a window with a note. Post sent the note as a comment that mentioned
every reviewer in Azure DevOps, and on GitHub it also asked each of them for a new review. On a pull request without
reviewers it posted a comment to nobody. Snuffish's team already says the same thing with a tag on the pull request,
*Waiting for Reviewer*, and Snuffish said that setting it is enough
([#2246](https://github.com/snuffish-labs/moonvane/issues/2246)).

## Decision

⇧⌘R and its button set the tag *Waiting for Reviewer*. There is no window and no comment. Snuffish picked the button from
three drawn directions.

- **On GitHub it is a label of the same name,** and MoonVane no longer asks each reviewer there for a new review.
- **The tag's name is fixed.** One team uses it, and nobody has asked for another.
- **MoonVane never takes it off by itself.** A push or a vote doesn't tell whose turn it is. Take off does, on the same key.
- **The key keeps its id,** `ownPull.askAgain`, so a key you changed in Settings still works.

What Snuffish didn't pick:

- **A tick among all the tags.** It no longer reads as the last step, so it is easier to forget after a push.
- **Set along with the push.** A push you didn't mean as finished would tell the reviewers to look.

## Consequences

- Azure DevOps mentions nobody, so a reviewer learns of it from the tag and not from a mention.
- A note to the reviewers is written in a thread, or in Azure DevOps or on GitHub.
