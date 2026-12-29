// The terminals of a session (plan LD6), as main and the window's page speak of them.

/** One of a session's terminals. */
export interface Terminal {
  id: string;
  /** The command that runs in it, as it was typed; null while its shell waits for one. */
  doing: string | null;
  /** Why it is over, when that is worth reading; one that you ended is gone from the list instead. */
  ended: string | null;
}

/** How many characters fit in it. */
export interface TerminalSize {
  cols: number;
  rows: number;
}
