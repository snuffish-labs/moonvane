# 2099. Your drafts can go to a pull request that no longer asks you

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

Main sends only to a pull request in the inbox, so the window can never have it write anywhere else. A pull request that
is open but no longer asks you leaves the inbox, and drafts you still had on it could only be discarded. Snuffish picked
to post them from there ([issue 1868](https://github.com/snuffish-labs/moonvane/issues/1868), drawing 3A).

## Decision

- **A way of its own beside the rule.** `postLeft` posts comments, replies and thread states, never a vote. `post` and
  every other write still refuse a pull request outside the inbox.
- **Main decides, not the window.** The pull request must be one of your review sessions', which a sync found open and no
  longer asking you. Azure DevOps is then asked again whether it is open.
- **Only as who began the review.** After a sign-in as someone else, every review of the account before looks as if it
  no longer asks you. So a session's pull request keeps who you are there, and main compares it with the sign-in. A
  review from before that was kept is refused, rather than posted as someone who may not have written it. Someone else can
  also sign in and write on the same review meanwhile, so each draft and thread state keeps who wrote it, and only those
  of who began the review go.
- **A comment without its push stays a draft.** Finish review puts such a comment on the latest push while you look at
  that code. Here there is no code to look at, so its line could be another one.

## Consequences

- Reviews started and drafts written before this can't be posted this way; Discard still works.
- One more request to Azure DevOps than Finish review makes, before anything is sent.
