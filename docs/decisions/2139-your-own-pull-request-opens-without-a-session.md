# 2139. Your own pull request opens without a session

- **Status:** Accepted
- **Date:** 2026-12-28
- **Amends:** [0054. Your own pull request is one session](0054-your-own-pull-request-is-one-session.md)

## Context

Opening your own pull request started its session, so a look at it took a checkout of its branch, a row in the sidebar
and often a question about the folder's settings
([#2138](https://github.com/snuffish-labs/moonvane/issues/2138)). Nothing said that it would. With no comment left to work
through it opened as a review with a vote, as if it were a teammate's.

## Decision

Snuffish picked *C · You choose in the palette* from [three directions](https://claude.ai/artifact/R63MJT86437UF8BxYpWKvC) on
2026-12-28.

- **Opening it starts nothing.** It opens to read in Pull requests, always on its author's page. One that has a session
  opens over that, as before.
- **You start Claude.** Start with Claude (⌘↵) on the page, ⌘↵ on its row in the palette, or the first fix. The page
  stays, now over the session. The palette has the same two keys on a work item.
- **The title bar keeps its order.** The session shows Chat, Pull request and Review, always in those places.
- **Its row goes back to what you had open.** That is the pull request or the chat, but the chat when Claude waits on you.

The rest of decision 0054 holds: there is one session per pull request, and a fix is a message to it.

## Consequences

- The first fix waits for the checkout and the session, which opening it had done before.
- *Start review* on your own pull request still starts the session, since its Ask Claude needs one.
