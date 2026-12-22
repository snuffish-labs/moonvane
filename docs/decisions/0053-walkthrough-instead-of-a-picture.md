# 0053. The Overview explains a pull request in steps, not with a picture

- **Status:** Accepted
- **Date:** 2026-12-22

## Context

The Overview of a teammate's pull request had Claude's summary, a list of places to look, the chapters and a small
picture Claude picked the parts of. Snuffish found it didn't help them understand a pull request. Of the seven new
directions drawn for it, the first three were turned down for the same reason: they looked good and explained little.

## Decision

Snuffish picked the walkthrough (tracking issue [#1016](https://github.com/snuffish-labs/moonvane/issues/1016)). Claude's
first read explains the change in at most eight steps, each a few sentences about lines of the diff.

- **Claude names lines and never quotes them.** MoonVane shows the real code from the diff or the file, so a step can't
  show code that isn't there.
- **The picture goes**, and with it the scene and props in the first read. It said less than the summary above it.
- **A likely bug or a question belongs to its step**, beside the code it is about, not to a list of its own.
- **Reads kept from before have no steps.** They keep the summary, where to look and what changed until the next push
  is read, rather than being read again at a cost.

## Consequences

- The first read asks Claude for more, so it takes longer and uses more tokens.
- Claude can still name the wrong lines. The code beside the words makes that easy to see.
- The Overview has two layouts until the kept reads from before are gone.
