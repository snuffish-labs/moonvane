// The limits MoonVane holds a coordinator's sessions to (decision 0087), as main gives them to the window.

export type Limits = {
  /** How many of the sessions a coordinator started run at a time; one marked done doesn't count. */
  sessions: number;
};
