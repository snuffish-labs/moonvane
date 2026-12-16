// The types Klådler's main process sees for `visual-companion/history`; history.ts must keep matching it.

/** How many screens each Claude Code session showed, by session id, across every project's artifact folder. */
export declare function screensBySession(env?: NodeJS.ProcessEnv): Record<string, number>;
