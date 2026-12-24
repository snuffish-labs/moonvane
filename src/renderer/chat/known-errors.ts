// What Claude Code writes when a request of its own fails, in plain words (DESIGN.md "Chat log"). Pure.

/** What went wrong in plain words, and how to carry on, by what Claude Code writes about it. */
const KNOWN: { said: RegExp; what: string; carryOn?: string }[] = [
  {
    said: /hit your .*limit/i,
    what: "You've reached your limit.",
    carryOn: "Send a message once it resets to carry on",
  },
  {
    said: /out of (extra usage|usage credits)/i,
    what: "Your usage is used up.",
    carryOn: "Send a message once your limit resets or more usage has been added",
  },
  {
    said: /org is out of usage|credit balance is too low/i,
    what: "There are no funds left to pay for Claude.",
    carryOn: "Send a message once funds have been added",
  },
  { said: /prompt is too long/i, what: "The conversation is too long.", carryOn: "Send /compact to make room" },
  {
    said: /not logged in|login expired|run \/login|failed to authenticate|OAuth (access )?token/i,
    what: "Claude rejected its token.",
  },
  { said: /\b529\b|overloaded/i, what: "The API was overloaded." },
  { said: /API Error: 5\d\d/, what: "The API had an error." },
  { said: /unable to connect to API|connection error/i, what: "The API couldn't be reached." },
];

export const knownError = (error: string) => KNOWN.find((k) => k.said.test(error));
