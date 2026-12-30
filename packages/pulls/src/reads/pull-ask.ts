// Claude's other reads of a pull request: what one push of a teammate's changed and whether it answers each open thread
// (plan M3 PC3), and on your own pull request a next step for each reviewer's thread (plan M6 YP5). Builds
// ReadOnlyRequests and checks their structured output. Browser-safe: no Node or Agent SDK runtime imports.

import type { ReadOnlyRequest } from "@moonvane/core/read-only";
import { type Numbered, numberOf } from "../number.js";
import { type FirstReadAsk, READ_MAX_TURNS, READ_TIMEOUT_MS } from "./first-read.js";

/** An open thread as Claude is told it: where it is and what was said, oldest first. */
export type AskThread = { id: number; path: string | null; line: number | null; said: string[] };

/** What Claude is told about a push: the pull request, the two pushes compared, what changed and the open threads. */
export type PushReadAsk = Pick<FirstReadAsk, "title" | "author" | "files"> & {
  /** The push compared from (0: the target branch) and the one read. */
  from: number;
  to: number;
  threads: AskThread[];
};

/** Claude's note on one open thread: whether the push answers it, why, and a reply you could post. */
export type ThreadNote = { thread: number; answered: "yes" | "no" | "partly"; note: string; reply: string };

/** Claude's read of one push (board PRD-Iterations, PRD-Threads): what it changed, and its note on each open thread. */
export type PushRead = { summary: string; threads: ThreadNote[] };

/** What a review session hasn't been told yet of its pull request's branch, once the worktree is at it. */
export type BranchNews = {
  /** The commit the worktree is at. */
  head: string;
  /** What the session's conversation gets. */
  text: string;
  /** The push that came; null for a review opened again, whose conversation may be older than the branch. */
  push: ReviewPush | null;
};

/** A push to a pull request under review. */
export type ReviewPush = {
  iteration: number;
  /** How many of the open threads Claude judged it answers; null when it couldn't read it. */
  answered: number | null;
  threads: number;
  /** Who made it and when (ISO); null when Azure DevOps doesn't say, and in a file from before MoonVane kept them. */
  by: string | null;
  at: string | null;
};

/** What Claude is told about your own pull request (YP5): its branches, changed files and the reviewers' open threads. */
export type ThreadsAsk = Pick<FirstReadAsk, "title" | "source" | "target" | "files"> & { threads: AskThread[] };

/** The next steps Claude can suggest for a reviewer's thread, as the cards tag them. */
export const NEXT_STEPS = ["fix", "one-line", "answer", "push back"] as const;
export type NextStep = (typeof NEXT_STEPS)[number];

/** Claude's next step for one thread: why, in a line, and for answer and push back a reply you could post. */
export type ThreadSuggestion = { thread: number; step: NextStep; why: string; reply: string };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const PUSH_SCHEMA = {
  type: "object",
  properties: {
    summary: {
      type: "string",
      description: "What this push changed and what it means for the review, in at most 60 words.",
    },
    threads: {
      type: "array",
      description: "One entry per open thread you were given.",
      items: {
        type: "object",
        properties: {
          thread: { type: "integer" },
          answered: { type: "string", enum: ["yes", "no", "partly"] },
          note: { type: "string", description: "Why, in one or two sentences, naming the code." },
          reply: { type: "string", description: "A short reply the reviewer could post in the thread; empty if none." },
        },
        required: ["thread", "answered", "note", "reply"],
      },
    },
  },
  required: ["summary", "threads"],
};

function pushPrompt(ask: PushReadAsk): string {
  const from = ask.from === 0 ? "the target branch" : `push ${ask.from}`;
  const files = ask.files.map((f) => `- ${f.path} (${f.status}, +${f.added} −${f.removed})`).join("\n");
  const threads = ask.threads
    .map((t) => {
      const where = t.path ? `${t.path}${t.line ? `:${t.line}` : ""}` : "the whole pull request";
      return `- Thread ${t.id} on ${where}:\n${t.said.map((s) => `  ${s}`).join("\n")}`;
    })
    .join("\n");
  return [
    `You are helping a reviewer of a teammate's pull request, "${ask.title}" by ${ask.author}. The working folder is`,
    `the PR's source branch at push ${ask.to}. Since ${from}, these files changed:`,
    files || "(none)",
    "Say briefly what this push changed. Then, for each open review thread below, read the code as it is now and say",
    "whether the push answers it (yes, no or partly), why, and a short reply the reviewer could post. Open threads:",
    threads || "(none)",
  ].join("\n");
}

/** Builds the read-only request for Claude's read of one push in `cwd`. */
export function pushReadRequest(cwd: string, ask: PushReadAsk): ReadOnlyRequest {
  return {
    cwd,
    prompt: pushPrompt(ask),
    schema: PUSH_SCHEMA,
    maxTurns: READ_MAX_TURNS,
    timeoutMs: READ_TIMEOUT_MS,
    kind: "push-read",
    what: "Claude's read of the push",
  };
}

/** Claude's words without the backslashes it sometimes puts before quotes, as in JSON; code keeps its own. */
const plain = (text: string) =>
  text
    .split(/(`[^`]*`)/)
    .map((part) => (part.startsWith("`") ? part : part.replaceAll('\\"', '"')))
    .join("")
    .trim();

/** A push's read from the query's structured result, checked where it enters main: notes only on threads asked. */
export function pushReadOf(output: unknown, ask: PushReadAsk): PushRead {
  const { summary, threads } = isObject(output) ? output : {};
  if (typeof summary !== "string") throw new Error("Claude's read of the push came back without a summary");
  const asked = new Set(ask.threads.map((t) => t.id));
  const notes = (Array.isArray(threads) ? threads : [])
    .filter(
      (n): n is ThreadNote =>
        isObject(n) &&
        typeof n.thread === "number" &&
        asked.delete(n.thread) &&
        (n.answered === "yes" || n.answered === "no" || n.answered === "partly") &&
        typeof n.note === "string" &&
        typeof n.reply === "string",
    )
    .map(({ thread, answered, note, reply }) => ({ thread, answered, note: plain(note), reply: plain(reply) }));
  return { summary: plain(summary), threads: notes };
}

const ANSWERED = { yes: "answered", partly: "partly answered", no: "not answered" } as const;

/** What a review session is told of a push: the line `newsOf` knows it by, then Claude's read of it as Markdown. */
export function pushContext(pull: Numbered, iteration: number, read: PushRead, threads: AskThread[]): string {
  const notes = threads.map((t) => {
    const where = t.path ? `${t.path}${t.line ? `:${t.line}` : ""}` : "The whole pull request";
    const said = read.threads.find((n) => n.thread === t.id);
    return `- ${where}, ${said ? `${ANSWERED[said.answered]}: ${said.note}` : "which Claude didn't check"}`;
  });
  return [
    `${pushCame(pull, iteration)}\n\n${read.summary}`,
    ...(notes.length > 0 ? [`The open threads:\n\n${notes.join("\n")}`] : []),
  ].join("\n\n");
}

/** What a review session is told of a push Claude couldn't read. */
export const unreadPushContext = (pull: Numbered, iteration: number, why: string) =>
  `${pushCame(pull, iteration)}\n\nIts changes weren't summarised: ${why}`;

/** What a review session is told when it opens again, after pushes it may not know of. */
export const reopenedContext = (pull: Numbered) =>
  `The review of ${numberOf(pull)} is open again, and the working folder is at its latest push.\n\nThe code may have changed since the messages above.`;

const pushCame = (pull: Numbered, iteration: number) =>
  `Push ${iteration} to ${numberOf(pull)} came in, and the working folder is at it now.`;

/** The news a message in a review session tells of its pull request, as a title and what it says; null for any other. */
export function newsOf(text: string): { title: string; said: string } | null {
  const push = /^Push (\d+) to [!#]\d+ came in, and the working folder is at it now\.\n\n/.exec(text);
  if (push) return { title: `Push ${push[1]} came`, said: text.slice(push[0].length) };
  const reopened = /^The review of [!#]\d+ is open again, and the working folder is at its latest push\.\n\n/.exec(
    text,
  );
  return reopened && { title: "Review opened again", said: text.slice(reopened[0].length) };
}

const THREADS_SCHEMA = {
  type: "object",
  properties: {
    suggestions: {
      type: "array",
      description: "One entry per open thread you were given.",
      items: {
        type: "object",
        properties: {
          thread: { type: "integer" },
          step: { type: "string", enum: [...NEXT_STEPS] },
          why: { type: "string", description: "Why, in one sentence, naming the code." },
          reply: {
            type: "string",
            description: "For answer and push back, a short reply the author could post; empty for fix and one-line.",
          },
        },
        required: ["thread", "step", "why", "reply"],
      },
    },
  },
  required: ["suggestions"],
};

function threadsPrompt(ask: ThreadsAsk): string {
  const files = ask.files.map((f) => `- ${f.path} (${f.status}, +${f.added} −${f.removed})`).join("\n");
  const threads = ask.threads
    .map((t) => {
      const where = t.path ? `${t.path}${t.line ? `:${t.line}` : ""}` : "the whole pull request";
      return `- Thread ${t.id} on ${where}:\n${t.said.map((s) => `  ${s}`).join("\n")}`;
    })
    .join("\n");
  return [
    `You are helping the author of a pull request, "${ask.title}" from ${ask.source} into ${ask.target}, work through`,
    "the reviewers' comments. The working folder is the PR's branch at its latest push; you can read but not change",
    "anything. For each open thread below, read the code and suggest the author's next step:",
    "- fix: it needs a code change, which the author will hand to a session of its own;",
    "- one-line: the change is a line or two, such as a typo or a rename in one place;",
    "- answer: it is a question, or asks for something the code already does; reply instead of changing code;",
    "- push back: doing it would be wrong or out of scope; say so politely, with the reason.",
    "Give one sentence of why, naming the code, and for answer and push back a short reply in the author's voice.",
    "Changed files:",
    files || "(none)",
    "Open threads:",
    threads || "(none)",
  ].join("\n");
}

const isStep = (v: unknown): v is NextStep => typeof v === "string" && (NEXT_STEPS as readonly string[]).includes(v);

/** Builds the read-only request for next steps on your own pull request (YP5) in `cwd`. */
export function threadsReadRequest(cwd: string, ask: ThreadsAsk): ReadOnlyRequest {
  return {
    cwd,
    prompt: threadsPrompt(ask),
    schema: THREADS_SCHEMA,
    maxTurns: READ_MAX_TURNS,
    timeoutMs: READ_TIMEOUT_MS,
    kind: "next-steps",
    what: "Claude's next steps",
  };
}

/** Suggestions from the query's structured result, checked where it enters main: one per thread asked, at most. */
export function suggestionsOf(output: unknown, ask: ThreadsAsk): ThreadSuggestion[] {
  const { suggestions } = isObject(output) ? output : {};
  if (!Array.isArray(suggestions)) throw new Error("Claude's next steps came back without a list");
  const asked = new Set(ask.threads.map((t) => t.id));
  return suggestions
    .filter(
      (n): n is ThreadSuggestion =>
        isObject(n) &&
        typeof n.thread === "number" &&
        asked.delete(n.thread) &&
        isStep(n.step) &&
        typeof n.why === "string" &&
        typeof n.reply === "string",
    )
    .map(({ thread, step, why, reply }) => ({ thread, step, why: why.trim(), reply: reply.trim() }));
}
