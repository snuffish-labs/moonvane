# 2680. The review skill you used last stands first

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

The Reviews panel ([decision 2653](2653-a-review-skill-runs-in-your-own-folder.md)) listed the skills by name, and ↵ started
the first. In a repository with eight of them that was the dependency review, not the team's own
([#2675](https://github.com/snuffish-labs/moonvane/issues/2675)).

## Decision

- **The skill you started last in a repository stands first**, says when, and has the filled Start that ↵ presses.
  Snuffish picked it from three directions on 2026-12-31.
- **Each repository remembers its own**, in `pull-skills.json` in the profile.
- **Before you have used one there, no Start is filled**, and ↵ starts none.
- **Starting counts, reviewing again doesn't.** Review again goes on in a session that is there already.

The other choices were a skill that you pin, which is something to set up in each repository, and no first one at all,
where the arrow keys pick, which costs a press every time.

## Consequences

- The order changes when you start another skill, the next time the panel opens.
- A skill you start yourself in a session doesn't count, since MoonVane doesn't know it as a review of a pull request.
- When the skill isn't in your folder any more, the others go by name and no Start is filled.
