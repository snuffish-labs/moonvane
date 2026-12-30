# 2663. An unchanged file shows for the answers on it

- **Status:** Accepted
- **Date:** 2026-12-30
- **Amends:** [2654. Claude answers each comment of your review](2654-claude-answers-each-comment-of-your-review.md)

## Context

Review opens on what changed since your review. When Claude disagrees, or doesn't fix something, it often leaves the file
alone, so the file isn't in that. Its answer then stood over the files without the code around it: 7 of 25 answers in a
trial with real sessions, and every one that disagreed. Claude also had no fitting state for a comment that only asked
something, and marked six such answers in three different ways
([#2662](https://github.com/snuffish-labs/moonvane/issues/2662)).

## Decision

- **A file Claude left as it was joins the changes for as long as an answer on it is to settle**, with the lines around the
  comments. Snuffish picked it on 2026-12-30 over switching to Whole session, which swaps the code you read, and over
  showing a few lines in the card, which leaves two places to look.
- **It is a file of the diffs, not a change.** It isn't counted, listed in Files, marked viewed or part of zen mode, and
  with nothing else to approve, Approve stays off.
- **The file is as Review read it**, by its blob in the point the diff was read from, not as it is on disk by then. So
  its lines and the changes beside them are from the same moment.
- **`answered` is a state of its own**, for a comment that only asked something and leaves nothing to do. Snuffish picked
  that on the same day over putting it with what was fixed, and over listing questions first.

## Consequences

- Every scope can hold such a file: a commented file that is committed shows in Not committed too, while its answer is to
  settle.
- You can't change the lines of such a file from Review.
- A question that led to a change is still *Fixed*, and one that shows a fault Claude left is *Not fixed*.
