# 2324. Claude Code says which models are older

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Claude Code 2.1.358 lists 14 models for a session, back to Opus 4.6, and the session menu showed them all alike. Most people
pick one of the newest four. MoonVane needs to know which those are.

## Decision

- **The menu follows Claude Code's own mark.** Each model it keeps out of its short list comes with `overflow: true`, and
  MoonVane puts those under *Older models*. They can all still be picked.
- **The app has no list of model names.** One would be wrong at the next release.

## Consequences

- The Agent SDK's types don't mention `overflow`, so `modelOptions` in `packages/core` checks it where it comes in. If it
  goes away, or an older Claude Code doesn't send it, every model shows in the one list, which then scrolls.
- What a model is for is Claude Code's own description, in English and as long as it makes it. A long one is cut, and stands
  in full on hover.
