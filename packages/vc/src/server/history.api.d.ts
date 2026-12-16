// The types Klådler's main process sees for `visual-companion/history`; history.ts must keep matching it.

/** How many screens each Claude Code session showed, by session id, across every project's artifact folder. */
export declare function screensBySession(env?: NodeJS.ProcessEnv): Record<string, number>;

/** How many decision records each Claude Code session wrote, by session id, in the repositories of `folders`. */
export declare function decisionsBySession(folders: readonly string[]): Promise<Record<string, number>>;

/** A screen vc showed under a Claude Code session: its file name, saved copy and when it was first shown (ms). */
export declare type ShownScreen = { session: string; file: string; path: string; at: number };

/** Every screen vc showed under a Claude Code session, newest first, across every project's artifact folder. */
export declare function pastScreens(env?: NodeJS.ProcessEnv): ShownScreen[];

/** A decision record a Claude Code session wrote: its number, topic, date (YYYY-MM-DD) and status. */
export declare type PastDecision = {
  session: string;
  id: string;
  topic: string;
  date: string;
  status: "active" | "superseded" | "revoked";
};

/** Every decision record a Claude Code session wrote in the repositories of `folders`, newest first. */
export declare function pastDecisions(folders: readonly string[]): Promise<PastDecision[]>;
