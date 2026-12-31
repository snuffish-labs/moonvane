// What help says of each part of a view (issue 2833), and the section of the guide that says more: the one list of which part
// links where. `npm run docs:site` fails on a section that is no longer there.

interface Part {
  title: string;
  /** Two sentences at most. `{queue.skip}` is a shortcut's key as it is bound, any other `{J}` a key that can't change. */
  says: string;
  /** Under `docs/`, without `.md`. */
  page: string;
  /** Its `##` heading there; null for what stands before the first one. */
  heading: string | null;
}

const NEEDS_YOU = "guide/answer-from-needs-you";

export const PARTS = {
  "needs-you": {
    title: "What waits here",
    says: "Everything that waits for you, from every session, with the open one beside the list. {window.needsYou} brings you here from anywhere in the window.",
    page: NEEDS_YOU,
    heading: null,
  },
  "needs-you.filters": {
    title: "Show one kind",
    says: "{⇥} shows the next filter and {⇧⇥} the one before. The number on each says how many wait under it.",
    page: NEEDS_YOU,
    heading: "Move through the queue",
  },
  "needs-you.sessions": {
    title: "What your sessions ask",
    says: "{J} and {K} open the next or previous card, and {queue.skip} skips to the next. Settings › Needs you & alerts says which comes first.",
    page: NEEDS_YOU,
    heading: "Move through the queue",
  },
  "needs-you.question": {
    title: "Answer a card",
    says: "Pick an option with {1–9}, or {question.recommended} for the one Claude recommends. No option is picked for you. {⌘↵} sends it.",
    page: NEEDS_YOU,
    heading: "Answer a card",
  },
  "needs-you.surface": {
    title: "Answer a card",
    says: "Pick one of the surface's choices with {1–9}, or {question.recommended} for the recommended one. Open in session is where you can reply on it.",
    page: NEEDS_YOU,
    heading: "Answer a card",
  },
  "needs-you.card": {
    title: "Answer a card",
    says: "Read what it asks for, then answer with the buttons under it. Open takes you to the session it came from.",
    page: NEEDS_YOU,
    heading: "Answer a card",
  },
  "needs-you.mentions": {
    title: "Someone mentioned you",
    says: "Open it to answer where it was written, or take it off the list with {queue.notNow}.",
    page: NEEDS_YOU,
    heading: "Mentions on work items",
  },
  "needs-you.builds": {
    title: "Builds that failed",
    says: "The latest build on a branch of yours failed. {⌘↵} starts a session that fixes it, and {queue.log} opens its log.",
    page: NEEDS_YOU,
    heading: "Failed builds on your branches",
  },
  "needs-you.cloud": {
    title: "Cloud sessions that ask",
    says: "A session on claude.ai waits for your answer. Open on claude.ai takes you there.",
    page: NEEDS_YOU,
    heading: "Questions from cloud sessions",
  },
  "needs-you.asked": {
    title: "Questions in a chat",
    says: "Claude ended a reply with a question instead of a card. Answer opens the chat, ready for you to write.",
    page: NEEDS_YOU,
    heading: "Questions Claude asked in the chat",
  },
  "needs-you.pushes": {
    title: "New pushes to review",
    says: "Someone pushed to a pull request you have a review session for. Open the review to see what the push answers.",
    page: NEEDS_YOU,
    heading: "Pushes to your reviews",
  },
  "needs-you.comments": {
    title: "Comments on your work",
    says: "A reviewer commented on a pull request of yours. Open the pull request to land on the first new comment.",
    page: NEEDS_YOU,
    heading: "Comments on your own pull requests",
  },
  "needs-you.quiet": {
    title: "Decided without you",
    says: "How often a coordinator went on because something you said covered the case. Click a row to see what it decided.",
    page: NEEDS_YOU,
    heading: "What a coordinator decided without you",
  },
  "needs-you.earlier": {
    title: "What left the queue",
    says: "What you answered before, and what went away by itself, newest first. Click a row to read it, or double-click to open its session.",
    page: NEEDS_YOU,
    heading: "See what you answered before",
  },
} as const satisfies Record<string, Part>;

export type HelpPart = keyof typeof PARTS;
