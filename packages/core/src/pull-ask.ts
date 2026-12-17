// Claude's other reads of a teammate's pull request (plan M3 PC3, PC4): what one push changed and whether it answers
// each open thread, and the answer to a question you ask about the PR. Like the first read, they run read-only in
// Klådler's worktree of the PR (decision 0012) and hand back data; nothing reaches Azure DevOps unless you post it.

import type { FirstReadAsk, ReadConfig, SuggestedComment } from "./first-read.js";
import { readOnce } from "./first-read.js";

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

/** One question to Claude about a pull request (plan M3 PC4), with the ones asked before it in this review. */
export type QuestionAsk = Pick<FirstReadAsk, "title" | "author" | "source" | "target" | "files"> & {
  history: { question: string; answer: string }[];
  question: string;
};

/** Claude's answer, and a comment it suggests leaving on a line, if one fits; it becomes a draft only you see. */
export type Answer = { answer: string; comment: SuggestedComment | null };

/** Main's message to this read's process, and its one answer. */
export type PullAskRequest =
  { cwd: string; kind: "push"; ask: PushReadAsk } | { cwd: string; kind: "question"; ask: QuestionAsk };
export type PullAskReply =
  { type: "push"; read: PushRead } | { type: "answer"; answer: Answer } | { type: "failed"; error: string };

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

/** A push's read from the query's structured result, checked where it leaves the SDK: notes only on threads asked. */
export function pushReadOf(output: unknown, ask: PushReadAsk): PushRead {
  const { summary, threads } = (typeof output === "object" && output !== null ? output : {}) as Record<string, unknown>;
  if (typeof summary !== "string") throw new Error("Claude's read of the push came back without a summary");
  const asked = new Set(ask.threads.map((t) => t.id));
  const notes = (Array.isArray(threads) ? threads : [])
    .map((n: unknown) => (typeof n === "object" && n !== null ? (n as Record<string, unknown>) : {}))
    .filter(
      (n): n is ThreadNote =>
        typeof n.thread === "number" &&
        asked.delete(n.thread) &&
        (n.answered === "yes" || n.answered === "no" || n.answered === "partly") &&
        typeof n.note === "string" &&
        typeof n.reply === "string",
    )
    .map(({ thread, answered, note, reply }) => ({ thread, answered, note: note.trim(), reply: reply.trim() }));
  return { summary: summary.trim(), threads: notes };
}

/** Claude's read of one push, run in `cfg.cwd`; throws with why when it fails or isn't on the subscription. */
export function pushRead(ask: PushReadAsk, cfg: ReadConfig): Promise<PushRead> {
  return readOnce(pushPrompt(ask), PUSH_SCHEMA, cfg, "Claude's read of the push", (o) => pushReadOf(o, ask));
}

const ANSWER_SCHEMA = {
  type: "object",
  properties: {
    answer: { type: "string", description: "The answer, from the code, in at most 150 words." },
    comment: {
      type: ["object", "null"],
      description: "A comment worth leaving on a line, if the question leads to one; else null.",
      properties: { path: { type: "string" }, line: { type: "integer" }, text: { type: "string" } },
      required: ["path", "line", "text"],
    },
  },
  required: ["answer", "comment"],
};

function questionPrompt(ask: QuestionAsk): string {
  const files = ask.files.map((f) => `- ${f.path} (${f.status}, +${f.added} −${f.removed})`).join("\n");
  const before = ask.history.map((h) => `Q: ${h.question}\nA: ${h.answer}`).join("\n\n");
  return [
    `A reviewer of a teammate's pull request, "${ask.title}" by ${ask.author} from ${ask.source} into ${ask.target},`,
    "asks you about it. The working folder is the PR's source branch. Answer from the code, briefly, naming files and",
    "lines. You can read but not change anything. If the answer is worth a comment to the author on one line of a",
    "changed file, suggest it; the reviewer decides whether to post it. Changed files:",
    files,
    ...(before ? ["Asked before in this review:", before] : []),
    `Question: ${ask.question}`,
  ].join("\n");
}

/** An answer from the query's structured result, checked where it leaves the SDK: a comment only on a kept file. */
export function answerOf(output: unknown, ask: QuestionAsk): Answer {
  const { answer, comment } = (typeof output === "object" && output !== null ? output : {}) as Record<string, unknown>;
  if (typeof answer !== "string" || answer.trim() === "") throw new Error("Claude's answer came back empty");
  const kept = new Set(ask.files.filter((f) => f.status !== "deleted").map((f) => f.path));
  const c = typeof comment === "object" && comment !== null ? (comment as Record<string, unknown>) : null;
  const fits =
    c !== null &&
    typeof c.path === "string" &&
    kept.has(c.path) &&
    Number.isInteger(c.line) &&
    (c.line as number) >= 1 &&
    typeof c.text === "string" &&
    c.text.trim() !== "";
  return {
    answer: answer.trim(),
    comment: fits ? { path: String(c.path), line: Number(c.line), text: String(c.text).trim() } : null,
  };
}

/** Claude's answer to one question about the pull request, run in `cfg.cwd`; throws with why when it fails. */
export function askAboutPull(ask: QuestionAsk, cfg: ReadConfig): Promise<Answer> {
  return readOnce(questionPrompt(ask), ANSWER_SCHEMA, cfg, "Claude's answer", (o) => answerOf(o, ask));
}
