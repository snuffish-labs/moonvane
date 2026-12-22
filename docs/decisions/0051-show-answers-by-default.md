# 0051. Claude shows an answer on the stage when it can be shown

- **Status:** Accepted
- **Date:** 2026-12-22

## Context

Asked for a list of pull requests, Claude answered with two Markdown tables in the chat and left the stage empty.
Two things led there:

- `SURFACE_PROMPT` offered surfaces for asking, trade-offs, live progress and mockups. An answer was none of these.
- Claude Code puts MCP tools behind tool search unless their server says otherwise, so Claude saw only the names of the
  surface tools until it looked them up.

## Decision

- **A surface is the default for every answer that has a shape:** three or more things with the same fields, a comparison, a
  flow, numbers, status, a mockup. It opens on the stage with `wait=false`, and nobody has to ask for it.
- **The chat keeps the takeaway,** in a line or two. No Markdown table, ASCII drawing or Mermaid block goes there.
- **The newest answer comes forward on the stage,** unless a question there waits for the user. Before, a second surface
  that didn't wait opened in a tab behind the first, so the takeaway stood beside the wrong surface.
- **An answer with nothing to show stays in the chat:** one fact, a short explanation, a snippet, or text the user wants
  as text. Without this line every reply would open the stage.
- **The surface tools are always loaded** (`alwaysLoad`), so opening one takes no search first.
- **A subagent opens one only when told to,** because it reports to the agent that started it.

MoonVane doesn't turn a Markdown table into a surface by itself. Claude knows which columns, groups and filter the answer
needs, and a table the user asked for as text has to stay text.

## Consequences

- Each session's prompt is longer by the rules, one example and the three tools' schemas.
- It is an instruction, so Claude can still miss it. `npm run eval:dsl` asks plain questions and scores where the answer
  went; run it live after a change to the prompt.
- What a surface shows isn't in the chat, so a resumed session opens the surfaces that were open when it ended. History's
  search doesn't read surfaces yet: there an earlier answer is found under Screens, by its title.
- A read-only session ([0050](0050-review-is-a-read-only-session.md)) has no surface tools and still answers in the chat.
