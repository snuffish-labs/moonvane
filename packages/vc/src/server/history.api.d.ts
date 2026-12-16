// The types Klådler's main process sees for `visual-companion/history`; history.ts must keep matching it.

/** How many screens each Claude Code session showed, by session id, across every project's artifact folder. */
export declare function screensBySession(env?: NodeJS.ProcessEnv): Record<string, number>;

/** How many decision records each Claude Code session wrote, by session id, in the repositories of `folders`. */
export declare function decisionsBySession(folders: readonly string[]): Promise<Record<string, number>>;
