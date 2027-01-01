import { existsSync } from "node:fs";
import { devNull } from "node:os";
import { delimiter, join } from "node:path";

/** `path` without the folder whose `git` is Claude Code's wrapper. Its other guards, such as the one on `rm`, stay. */
export const withoutGitWrapper = (path: string) =>
  path
    .split(delimiter)
    .filter((folder) => !(folder.includes("/.claude/rm-guard/") && existsSync(join(folder, "git"))))
    .join(delimiter);

/**
 * Git for the tests' throwaway repositories, without your own settings, such as a signature on every commit. Claude
 * Code's wrapper guards against repositories you don't trust, and makes the tests several times slower. Only the tests
 * skip it (decision PRNUM).
 */
export const ownGit = { GIT_CONFIG_GLOBAL: devNull, PATH: withoutGitWrapper(process.env.PATH ?? "") };
