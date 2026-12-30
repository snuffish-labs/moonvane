// The review skills you can start on a pull request, as main finds them and the Reviews panel lists them (plan RV3).

/** `yours`: from your own `~/.claude`, and not from the repository. */
export type ReviewSkill = { name: string; description: string; yours: boolean };

/**
 * Your folder of the pull request's repository, null when MoonVane knows none, and the skills a session there has. `off`:
 * Settings › Accounts has Claude read no code there, so none can start.
 */
export type ReviewSkills = { folder: string | null; skills: ReviewSkill[]; off?: true };
