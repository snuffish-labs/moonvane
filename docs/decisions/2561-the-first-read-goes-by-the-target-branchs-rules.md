# 2561. Claude's first read goes by the target branch's rules

- **Status:** Accepted
- **Date:** 2026-12-30
- **Amends:** [0012. Claude's first read of a teammate's PR runs in Klådler's own clone](0012-pr-clones.md)

## Context

A team can keep its rules for Claude in `.claude/rules`, each for the files its `paths` name. Claude's first read of a
pull request loads no settings, so that a branch can't run or allow anything, and with them went the rules. Its comments
then missed what the team cares about ([#2553](https://github.com/snuffish-labs/moonvane/issues/2553)).

## Decision

- **MoonVane puts the rules in the prompt itself.** The read still loads no settings, `CLAUDE.md`, hook or MCP server.
- **They come from the target branch.** One that the pull request adds or changes doesn't count, so a branch can't soften
  the rules it is reviewed by. When the host has no such branch any more, there are none.
- **Only rules about the changed files go along**, by their `paths`, which `rules.ts` in core reads as Claude Code says it
  does. A pattern it can't work out counts for every file: a rule too many costs less than one missed. A file that moved
  is held to the rules of where it was, too.
- **A chapter of a big pull request gets the rules for its own files.** The ask that looks across the chapters gets them
  all, since some rules are about what two parts must agree on.
- **At most 60,000 characters of rules in one ask**, the shortest first. What doesn't fit is named to Claude and in the log.

The other choice was to load the project's settings in the read. They bring hooks and permissions along, and they are the
branch's own.

## Consequences

- A read in a repository with rules takes more of the Claude limit, and fetches the target branch too.
- What a rule only points at, such as another document, Claude opens in the folder as the pull request has it.
- Whoever can push to the target branch decides the rules. That is the author too, when a pull request goes into a branch
  of their own. The read can still only read and suggest.
- `CLAUDE.md`, `REVIEW.md` and rules that are links are left out.
- Nothing in the review says yet which rules Claude went by.
