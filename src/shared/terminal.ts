// The terminals of a session (plan LD6), as main and the window's page speak of them.

/** One of a session's terminals. */
export interface Terminal {
  id: string;
  /** The command that runs in it, as it was typed; null while its shell waits for one. */
  doing: string | null;
  /** Why it is over, when that is worth reading; one that you ended is gone from the list instead. */
  ended: string | null;
}

/** What your server's view stands under, in place of a session (plan SV8). */
export const SERVER_VIEW = "your-server";

/** What that view can open on: the words of `moonvane --remote-control` that Settings has a button for. */
export const VIEW_WORDS = [
  "clone",
  "logs",
  "update",
  "sign-in claude",
  "sign-in antigravity",
  "sign-in github",
  "sign-in azure",
] as const;
export type ViewWord = (typeof VIEW_WORDS)[number];

/** How many characters fit in it. */
export interface TerminalSize {
  cols: number;
  rows: number;
}
