# 2501. Trust covers what a skill, an agent or a command can run

- **Status:** Accepted
- **Date:** 2026-12-30
- **Amends:** [0011. "Remember for this folder" holds to a fingerprint of what the folder can run](0011-remembered-trust.md),
  [2420. A session keeps the trust you gave in it over a restart](2420-a-session-keeps-its-trust.md)
- **Amended by:** [2538. Trust covers the skills in subfolders that can run something](2538-trust-covers-skills-in-subfolders.md)

## Context

0011 left skills, agents and commands out of the fingerprint, as instructions that run under the user's own permissions.
Claude Code now takes settings from the top of those files too: hooks, tools that need no approval, and an agent's
permission mode and MCP servers. A skill folder can also be a plugin with hooks and servers of its own. In a real test a
hook that was added to a skill ran in a remembered folder without the card coming back
([#2481](https://github.com/snuffish-labs/moonvane/issues/2481)).

The same test found that a session where you ticked *Remember* in one worktree asked again after you remembered another
worktree with other settings: a repository keeps one fingerprint, and the session had none of its own
([#2482](https://github.com/snuffish-labs/moonvane/issues/2482)).

## Decision

- **The fingerprint has the frontmatter that runs or allows something**, and the card lists that file with its hooks and
  servers. New words in a skill don't ask again, as 0011 wants.
- **Every field counts but those known to do neither**, such as `name`, `description` and `model`. A field that a later
  Claude Code adds asks until it is on that list.
- **The fingerprint goes by lines of text**, not by what a YAML parser makes of them: a parser that reads a file another
  way than Claude Code's would let a hook by. Only the card uses a parser, the `yaml` package.
- **A skill that is a plugin counts with every JSON file in it**, since its manifest can name any of them.
- **A yes with *Remember* stays with its session too**, as one without does in 2420. Forget still ends both.

## Consequences

- A remembered folder with such a skill, agent or command asks once more after the update. Others keep their answer.
- A script that a hook runs can still change without a question, as before.
- A skill in a subfolder of where the session started loads once Claude works there, and isn't covered.
