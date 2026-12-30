# MMMM. A review skill runs in your own folder

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

You can start your team's review skill from the pull request it is to review
([#2555](https://github.com/snuffish-labs/moonvane/issues/2555)). A skill is text and scripts that Claude follows, and a
pull request can change the skill that is about to review it. MoonVane's own reads of a pull request can't run one: they
only read, and load no settings.

## Decision

- **The skill comes from your own folder of the repository, or from `~/.claude`.** The pull request's version is never read
  or run. Settings › Accounts says which folder is yours; without that, it is the last one you worked in whose remote is
  the repository. A folder that holds a teammate's branch doesn't count, and none starts while yours has a teammate's
  pull request checked out, by its branch or its commit.
- **It runs as an ordinary session in that folder**, started with `/team-review 1482`, as you would start it yourself. It has
  your settings and asks for approval as any session does.
- **The panel lists the skills that review**, by the name or by what the description says of it.
- **Reviewing again goes on in the same session**, which knows what it found the last time.

The other choices were to run the skill inside the review's read-only session, where a skill that runs a command or
starts agents stops halfway, and to give each run a worktree of its own, which a skill that reads the pull request
from its host has no use for.

## Consequences

- A skill that a pull request adds or changes can be started only once it is in your folder.
- MoonVane posts nothing of what a skill finds. The skill can still do what you approve in its session.
- A skill that reviews but doesn't say so isn't listed, nor is one from a plugin. `/its-name` works in a session as before.
- Without a folder of the repository on the computer, no skill can start.
