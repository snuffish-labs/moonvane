// What a coordinator's wake says of a session that waited for you and of what you then did. Main writes these after the
// session's link, and the window finds in them what came of an older turn.

/** Before what the card is: `put up a question card for the person: …`. */
export const PUT_UP = "put up";
export const A_SCREEN = "a screen";
export const ENDED = "ended a turn";
/** Of a session whose turn is over, before what it started and goes on after. */
export const STILL_RUNS = "What it started still runs";
/** Before what the session asked in its chat. */
export const ENDED_ASKING = `${ENDED} with a question in its chat`;
export const IS_DONE = "reported that it is done";
/** One that waited in the queue. */
export const LEFT_QUEUE = "started: it was its turn in the queue";
export const STOPPED = "stopped: its process ended";
export const RUNS_AGAIN = "runs again: the person started it";
/** Before what you picked: `“Which?” “This”`, or `allowed`. */
export const GOT_ANSWER = "got the person's answer to its card";
/** Before what you wrote. */
export const GOT_MESSAGE = "got a message from the person";
