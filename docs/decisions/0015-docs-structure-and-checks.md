# 0015. Docs follow Diátaxis, live in the repository, and are checked in CI

- **Status:** Accepted; item 3 superseded by [2837](2837-a-docs-site-from-the-same-markdown.md)
- **Date:** 2026-12-16

## Context

On 2026-12-16 Snuffish asked for well-structured, thorough docs that stay good over time. The repository already had
good pages (rules, development, architecture, 14 decisions, the design base and plan), but no index, no written
style, reference packed into one table in `architecture.md`, and nothing that checked docs against the code. Drift
had started: the README and `architecture.md` still described Klådler as a window around a standalone vc a day after
[decision 0002](0002-kladler-orchestrates.md) changed that.

## Decision

1. Each page is one kind: tutorial, how-to, reference, explanation, or spec and plan
   ([Diátaxis](https://diataxis.fr), with the design base and plan kept as they are). `docs/README.md` indexes them
   by kind and by reader.
2. `docs/style.md` is the style guide and `docs/glossary.md` holds the domain words.
3. Docs stay Markdown in the repository, rendered by GitHub. There is no docs site for now (Snuffish's pick on a
   decision card, 2026-12-16): the readers are Snuffish and agents working in the repository, and a site would be
   one more build to keep green.
4. Docs are kept current by checks, not by memory: a docs check and Markdown lint in `npm run check`, then reference
   pages tested against the code they describe (the docs track in [the plan](../design/plan-done.md#docs)).

## Consequences

- A new page picks its kind and joins the index in the same PR.
- A site (VitePress or Starlight) can come later without moving a page, since both read a folder of Markdown.
- Reference moves out of `architecture.md` step by step, so that page can go back to explaining the processes.
