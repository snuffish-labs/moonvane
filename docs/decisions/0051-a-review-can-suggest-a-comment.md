# 0051. A read-only session can suggest a comment

- **Status:** Accepted
- **Date:** 2026-12-22
- **Amends:** [0050. A teammate's pull request review is a read-only session](0050-review-is-a-read-only-session.md)

## Context

Ask Claude became the review session's own conversation (RS3). The one-shot question it replaces answered with a comment
in its structured output, which the window offered as a draft. A session answers in prose, and decision 0050 gave it none
of MoonVane's own tools, so it had no way to suggest one. Reading comments out of prose would guess at places and words.

## Decision

A read-only session has one tool of MoonVane's, `suggest_comment`, allowed without asking.

- **It changes nothing and sends nothing.** It checks that the file is in the folder and has the line, and answers. The
  branch can talk Claude into calling it, and all that gives is a draft only you see.
- **The conversation is the record.** The window finds the suggestions in the session's messages, so they need no file or
  channel of their own, and are there again when the session is brought back.
- **They show as the first read's do:** a dashed draft at its line, added with A, edited with E, discarded with X. What
  you handled is kept in the page's storage for the pull request, across pushes, since the conversation is too.
- **Nothing else of decision 0050 changes.** No settings, no other MCP server, no surfaces, and `dontAsk`.

## Consequences

- The one-shot reads keep only Read, Grep and Glob. Their suggestions stay in their structured output.
- A push can move the line a suggestion is on. Until pushes reach the session (RS4), it shows at the line as Claude gave
  it.
- A long conversation keeps only its newest messages when it is brought back, and the suggestions in older ones go with
  them.
