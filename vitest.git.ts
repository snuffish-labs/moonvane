import { devNull } from "node:os";

/** Git without your own settings, such as a signature on every commit, in the tests' throwaway repositories. */
export const ownGit = { GIT_CONFIG_GLOBAL: devNull };
