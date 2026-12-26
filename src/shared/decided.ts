// What a coordinator sent its sessions without asking you (decision 0078), as main gives it to the window. Types only.

/** What a session did from when it got a message until it was told that this no longer stands. */
export type Since = {
  /** The turn on the message is the first. */
  turns: number;
  commits: number;
  /** The newest commit's; null for none. */
  subject: string | null;
  /** Files with changes that aren't committed, as of then. */
  files: number;
};

/** You took a decision back. */
export type TakenBack = {
  at: number;
  /**
   * `never`: the session never got the message, so nothing was said to it. `waits`: MoonVane tells it that the message
   * no longer stands once its turn is over, or once you start it again. `told`: it has.
   */
  told: "never" | "waits" | "told";
  /** You had its running turn stopped for it. */
  stopped?: true;
  /** Absent until it is counted, and where the session never got the message; null when it couldn't be. */
  since?: Since | null;
};

/** A session is in the middle of a turn, with a message you want to take back: you say first what happens to that turn. */
export type AtWork = {
  /** When the turn began, as `SessionInfo.activeAt` has it while it runs. */
  since: number;
  /** It is the turn on the message, and not a later one. */
  first: boolean;
  /** The commits since it got the message; null when they couldn't be counted. */
  commits: number | null;
};

/** What happens to the turn that began at `since`: it ends now, or goes on to its end. */
export type ItsTurn = { since: number; end: "stop" | "finish" };

/** A message a coordinator sent a session under your word. */
export type Decided = {
  id: string;
  at: number;
  /** The session's link (`SessionInfo.link`). */
  session: string;
  /** What the coordinator says of it, for you. */
  summary: string;
  /** Your word, or with `rule` the standing rule it went under, as you typed it. */
  word: string;
  rule?: true;
  /** Its session was marked done, and that took the mark off. */
  opened?: true;
  /** When you gave the answer it was sent under; absent for a word you typed and for a rule. */
  answered?: number;
  back?: TakenBack;
};

/** What each coordinator decided, oldest first, by its link. */
export type DecidedBy = Record<string, Decided[]>;
