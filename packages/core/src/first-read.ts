// Claude's first read of a teammate's pull request (plan M3, F2; decision 0012): one read-only query in Klådler's
// worktree of the PR, which hands back a summary and the order to read the files in, as data.

import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { assertSubscription } from "./env.js";

/** What Claude is told about the pull request; the files are read from the worktree it runs in. */
export type FirstReadAsk = {
  title: string;
  author: string;
  /** Branch names, source then target. */
  source: string;
  target: string;
  /** The changed files, as the review view lists them, with what changed in each. */
  files: { path: string; status: string; added: number; removed: number }[];
};

/** A comment Claude suggests on a line of a changed file as the pull request has it (the new side). */
export type SuggestedComment = { path: string; line: number; text: string };

/** The preview's tags (board V-PRs): about how long a review takes, how many likely bugs, whether tests came with it. */
export type ReadSignals = { minutes: number; likelyBugs: number; testsAdded: boolean };

/**
 * A summary for the inbox's preview, every changed file once in the order to review them with why, and the comments
 * Claude would leave, which the review view offers as drafts only you see (plan M3 T4). `signals` is null in reads
 * kept from before they were asked for.
 */
export type FirstRead = {
  summary: string;
  order: { path: string; why: string }[];
  comments: SuggestedComment[];
  signals: ReadSignals | null;
};

/** Main's message to the first read's process: the worktree to read in, and what to tell Claude. */
export type FirstReadRequest = { cwd: string; ask: FirstReadAsk };
/** The process's one answer. */
export type FirstReadReply = { type: "read"; read: FirstRead } | { type: "failed"; error: string };

export type ReadQuery = (params: { prompt: string; options: Options }) => AsyncIterable<SDKMessage>;

/** Only tools that read: the branch is someone else's code, so nothing in it runs and nothing changes. */
const READ_TOOLS = ["Read", "Grep", "Glob"];

const SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string", description: "What the pull request does and what to look at, in at most 120 words." },
    order: {
      type: "array",
      items: {
        type: "object",
        properties: { path: { type: "string" }, why: { type: "string", description: "One short sentence." } },
        required: ["path", "why"],
      },
    },
    comments: {
      type: "array",
      description: "Comments worth leaving for the author, at most 10; empty when there is nothing to say.",
      items: {
        type: "object",
        properties: {
          path: { type: "string" },
          line: { type: "integer", description: "The line in the file as the pull request has it." },
          text: { type: "string", description: "The comment, as a reviewer would write it to the author." },
        },
        required: ["path", "line", "text"],
      },
    },
    minutes: { type: "integer", description: "About how many minutes a careful review of this pull request takes." },
    likelyBugs: { type: "integer", description: "How many of the changes are likely bugs; 0 when none are." },
    testsAdded: { type: "boolean", description: "Whether the pull request adds or changes tests." },
  },
  required: ["summary", "order", "comments", "minutes", "likelyBugs", "testsAdded"],
};

function promptFor(ask: FirstReadAsk): string {
  const files = ask.files.map((f) => `- ${f.path} (${f.status}, +${f.added} −${f.removed})`).join("\n");
  return [
    `You are giving a reviewer a first read of a teammate's pull request: "${ask.title}" by ${ask.author},`,
    `from ${ask.source} into ${ask.target}. The working folder is the PR's source branch. Read the changed files and`,
    "what they touch, then write a short summary of what the PR does and where a reviewer should look closely, and",
    "list every changed file once in the order a reviewer should read them, with why. Then suggest comments the",
    "reviewer could leave on specific lines: real problems or questions only, not style nits or praise. Last, say about",
    "how long a careful review takes, how many changes are likely bugs, and whether tests were added. Changed files:",
    files,
  ].join("\n");
}

/** A first read from the query's structured result, checked where it leaves the SDK. */
export function firstReadOf(output: unknown, ask: FirstReadAsk): FirstRead {
  const { summary, order, comments, minutes, likelyBugs, testsAdded } = (
    typeof output === "object" && output !== null ? output : {}
  ) as Record<string, unknown>;
  if (typeof summary !== "string" || !Array.isArray(order))
    throw new Error("Claude's first read came back without a summary");
  const changed = new Set(ask.files.map((f) => f.path));
  const listed = order
    .map((o: unknown) => (typeof o === "object" && o !== null ? (o as Record<string, unknown>) : {}))
    .filter((o): o is { path: string; why: string } => typeof o.path === "string" && typeof o.why === "string")
    // Each changed file once, at its first place.
    .filter((o) => changed.delete(o.path));
  // Files Claude left out still get reviewed, after the ones it ordered.
  const seen = new Set(listed.map((o) => o.path));
  const rest = ask.files.filter((f) => !seen.has(f.path)).map((f) => ({ path: f.path, why: "" }));
  return {
    summary,
    order: [...listed, ...rest],
    comments: commentsOf(comments, ask),
    signals: signalsOf({ minutes, likelyBugs, testsAdded }),
  };
}

/** The tags, or null when one is missing or out of range: a wrong tag is worse than none. */
export function signalsOf(v: Record<string, unknown>): ReadSignals | null {
  const { minutes, likelyBugs, testsAdded } = v;
  const count = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;
  if (!count(minutes) || !count(likelyBugs) || typeof testsAdded !== "boolean") return null;
  return { minutes, likelyBugs, testsAdded };
}

/** Comments on lines of files the pull request keeps; a deleted file has no line to comment on. */
function commentsOf(comments: unknown, ask: FirstReadAsk): SuggestedComment[] {
  const kept = new Set(ask.files.filter((f) => f.status !== "deleted").map((f) => f.path));
  return (Array.isArray(comments) ? comments : [])
    .map((c: unknown) => (typeof c === "object" && c !== null ? (c as Record<string, unknown>) : {}))
    .filter(
      (c): c is SuggestedComment =>
        typeof c.path === "string" &&
        kept.has(c.path) &&
        Number.isInteger(c.line) &&
        (c.line as number) >= 1 &&
        typeof c.text === "string" &&
        c.text.trim() !== "",
    )
    .map(({ path, line, text }) => ({ path, line, text: text.trim() }));
}

/** Runs one first read in `cwd` and returns it; throws with why when the query fails or isn't on the subscription. */
export async function firstRead(
  ask: FirstReadAsk,
  cfg: { cwd: string; claudePath: string; env: Record<string, string | undefined>; query: ReadQuery },
): Promise<FirstRead> {
  const options: Options = {
    pathToClaudeCodeExecutable: cfg.claudePath,
    env: cfg.env,
    cwd: cfg.cwd,
    // Neither the branch's settings nor the user's: no hook, MCP server or allow rule runs here.
    settingSources: [],
    tools: READ_TOOLS,
    allowedTools: READ_TOOLS,
    // Anything not allowed above is refused, never asked: nobody is there to answer.
    permissionMode: "dontAsk",
    maxTurns: 40,
    systemPrompt: { type: "preset", preset: "claude_code" },
    outputFormat: { type: "json_schema", schema: SCHEMA },
  };
  for await (const msg of cfg.query({ prompt: promptFor(ask), options })) {
    if (msg.type === "system" && msg.subtype === "init") assertSubscription(msg);
    if (msg.type === "result") {
      if (msg.subtype !== "success") throw new Error(`Claude's first read stopped: ${msg.subtype}`);
      return firstReadOf(msg.structured_output, ask);
    }
  }
  throw new Error("Claude's first read ended without a result");
}
