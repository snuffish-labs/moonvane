// A handoff between phases (plan M4, HO1a; decision 0017): a read-only fork of the ending session fills a fixed
// outline as data, Klådler adds what it checks itself, and the whole is kept as Markdown in the repository, where
// the next session reads it.

import type { Options } from "@anthropic-ai/claude-agent-sdk";
import { assertSubscription } from "./env.js";
import type { ReadQuery } from "./first-read.js";

/** What Claude writes, to the outline on canvas page I, board 2. */
export type HandoffOutline = {
  goal: string;
  done: string;
  decisions: string[];
  didntWork: string[];
  next: string[];
  readFirst: string[];
  questions: string[];
};

/** The last test run in a session: its command, whether it passed, how many tests passed if it said, and when. */
export type TestRun = { command: string; passed: boolean; count: number | null; at: number };
/** A pull request open from the session's branch. */
export type OpenPull = { number: number; url: string };

/** What Klådler checks itself instead of taking Claude's word for it; null where git has none (no commit, detached). */
export type HandoffChecks = {
  branch: string | null;
  commit: string | null;
  /** Changed or untracked paths `git status` lists. */
  uncommitted: number;
  /** How full the ending session's context was; null when its transcript doesn't say. */
  tokens: number | null;
  /** The session's last test run; null when it ran none. */
  tests: TestRun | null;
  /** The pull request open from the branch, "none", or null when nothing could tell (and in older handoffs). */
  pull: OpenPull | "none" | null;
};

/** A handoff as its file holds it: what it joins (`title`, phase `from` to phase `to`), the outline and the checks. */
export type Handoff = { title: string; from: number; to: number; outline: HandoffOutline; checks: HandoffChecks };

/** Main's message to the handoff's process: the Claude Code session to fork, and its folder. */
export type HandoffRequest = { cwd: string; sessionId: string };
/** Ask phase N (HO3c): the same, with the question to ask the fork. */
export type AskRequest = HandoffRequest & { question: string };
/** The process's one answer. */
export type HandoffReply =
  | { type: "written"; outline: HandoffOutline }
  | { type: "answered"; answer: string }
  | { type: "failed"; error: string };

/** Only tools that read: the fork writes no file, so the ending session's folder stays as it was. */
const READ_TOOLS = ["Read", "Grep", "Glob"];

const list = (description: string) => ({ type: "array", description, items: { type: "string" } });

const SCHEMA = {
  type: "object",
  properties: {
    goal: { type: "string", description: "The goal of the whole plan, in one or two sentences." },
    done: { type: "string", description: "What this session finished, naming files, functions and pull requests." },
    decisions: list("Each decision this session took, with why, in one sentence each."),
    didntWork: list("Each approach tried and dropped, and why, so the next session doesn't try it again."),
    next: list("The next steps, in the order to do them."),
    readFirst: list("Paths, relative to the folder, the next session should read before it starts."),
    questions: list("Questions still open for the user or the next session."),
  },
  required: ["goal", "done", "decisions", "didntWork", "next", "readFirst", "questions"],
};

const PROMPT = [
  "This session's phase of work ends here, and a fresh session will go on from a handoff you write now. It will not",
  "see this conversation, only the handoff. Fill the outline from what happened in this session: the goal of the plan,",
  "what was done, the decisions taken and why, what didn't work, the next steps, the files to read first, and the",
  "questions still open. Be specific and short. Leave out what every session loads anyway: CLAUDE.md, the user's",
  "settings and plan.md. Change nothing; read a file only to check a detail.",
].join("\n");

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
/** One line each: in the file a list item is one line, and a line can't start a section. */
const line = (s: string) => s.replace(/\s+/g, " ").trim();

/** The outline from the fork's structured result, checked where it leaves the SDK. */
export function outlineOf(output: unknown): HandoffOutline {
  const o = isObject(output) ? output : {};
  const lists = ["decisions", "didntWork", "next", "readFirst", "questions"] as const;
  if (typeof o.goal !== "string" || typeof o.done !== "string" || lists.some((k) => !Array.isArray(o[k])))
    throw new Error("Claude's handoff came back without its outline");
  const items = (k: (typeof lists)[number]) =>
    (o[k] as unknown[])
      .filter((s): s is string => typeof s === "string")
      .map(line)
      .filter(Boolean);
  return {
    goal: line(o.goal),
    done: line(o.done),
    decisions: items("decisions"),
    didntWork: items("didntWork"),
    next: items("next"),
    readFirst: items("readFirst"),
    questions: items("questions"),
  };
}

/** How a fork runs: where Claude Code is, its environment, the SDK's query, and how long it may take. */
type ForkConfig = { claudePath: string; env: Record<string, string | undefined>; query: ReadQuery; timeoutMs: number };

/**
 * Forks the Claude Code session `sessionId` in `cwd` read-only and asks it `prompt`; the session itself, its transcript
 * included, stays as it was. Resolves with the result; throws with why (naming `what`) when the fork fails, isn't on
 * the subscription or runs past its time limit.
 */
async function askFork(
  { cwd, sessionId }: HandoffRequest,
  prompt: string,
  outputFormat: Options["outputFormat"],
  what: string,
  cfg: ForkConfig,
): Promise<{ result: string; structured_output?: unknown }> {
  const abortController = new AbortController();
  const timer = setTimeout(() => abortController.abort(), cfg.timeoutMs);
  const options: Options = {
    pathToClaudeCodeExecutable: cfg.claudePath,
    env: cfg.env,
    cwd,
    resume: sessionId,
    forkSession: true,
    // The fork is not a session of its own: nothing in History, nothing to resume.
    persistSession: false,
    // No hook, MCP server or allow rule runs in the fork.
    settingSources: [],
    tools: READ_TOOLS,
    allowedTools: READ_TOOLS,
    // Anything not allowed above is refused, never asked: nobody is there to answer.
    permissionMode: "dontAsk",
    maxTurns: 20,
    systemPrompt: { type: "preset", preset: "claude_code" },
    ...(outputFormat ? { outputFormat } : {}),
    abortController,
  };
  try {
    for await (const msg of cfg.query({ prompt, options })) {
      if (msg.type === "system" && msg.subtype === "init") assertSubscription(msg);
      if (msg.type === "result") {
        if (msg.subtype !== "success") throw new Error(`${what} stopped: ${msg.subtype}`);
        return msg;
      }
    }
  } catch (err) {
    if (abortController.signal.aborted)
      throw new Error(`${what} took longer than ${cfg.timeoutMs / 60_000} minutes and was stopped`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
  throw new Error(`${what} ended without a result`);
}

/** Forks the session and asks it for the outline (HO1a). */
export async function writeHandoff(request: HandoffRequest, cfg: ForkConfig): Promise<HandoffOutline> {
  const done = await askFork(request, PROMPT, { type: "json_schema", schema: SCHEMA }, "Claude's handoff", cfg);
  return outlineOf(done.structured_output);
}

/**
 * Ask phase N (HO3c): forks an earlier phase's session and asks it one question, without changing it. Resolves with
 * its answer as it wrote it.
 */
export async function askSession(request: HandoffRequest, question: string, cfg: ForkConfig): Promise<string> {
  const prompt = [
    "A later session that carries on this work asks you a question. Answer it from what happened in this session,",
    "short and specific. Change nothing; read a file only to check a detail. The question:",
    "",
    question,
  ].join("\n");
  const answer = (await askFork(request, prompt, undefined, "The earlier phase's answer", cfg)).result.trim();
  if (!answer) throw new Error("The earlier phase answered with nothing");
  return answer;
}

/** The outline's sections in the file, in order, with their headings. */
const SECTIONS = [
  ["goal", "Goal of the plan"],
  ["done", "Done in this phase"],
  ["decisions", "Decisions and why"],
  ["didntWork", "What didn't work"],
  ["next", "Next steps"],
  ["readFirst", "Read first"],
  ["questions", "Open questions"],
] as const;
const CHECKS = "Klådler's checks";
const NONE = "None.";
const TITLE = /^# Handoff (\d+) → (\d+) · (.+)$/;

/**
 * "passed · 212 · 2026-12-16T21:04:00.000Z · npm test": the command last, since it may hold anything, on one line so
 * a command over several lines can't add lines to the checks. A run without a time has none.
 */
const testsText = (t: TestRun) =>
  [
    t.passed ? "passed" : "failed",
    ...(t.count === null ? [] : [t.count]),
    ...(Number.isFinite(t.at) ? [new Date(t.at).toISOString()] : []),
    t.command.replace(/\s+/g, " ").trim(),
  ].join(" · ");

function testsOf(text: string): TestRun | null {
  const m = /^(passed|failed)(?: · (\d+))?(?: · (\d{4}-\d\d-\d\dT\S+))? · (.+)$/.exec(text);
  if (!m) return null;
  return {
    passed: m[1] === "passed",
    count: m[2] === undefined ? null : Number(m[2]),
    at: m[3] === undefined ? Number.NaN : Date.parse(m[3]),
    command: m[4] ?? "",
  };
}

function pullOf(text: string): OpenPull | "none" | null {
  if (text === "none") return "none";
  const m = /^(\d+) · (\S+)$/.exec(text);
  return m ? { number: Number(m[1]), url: m[2] ?? "" } : null;
}

/** The handoff as Markdown, as `readHandoff` reads it back. */
export function handoffMarkdown(h: Handoff): string {
  const body = SECTIONS.map(([key, heading]) => {
    const value = h.outline[key];
    const text = typeof value === "string" ? value || NONE : value.map((s) => `- ${s}`).join("\n") || NONE;
    return `## ${heading}\n\n${text}\n`;
  });
  const c = h.checks;
  const files = c.uncommitted === 1 ? "1 file" : `${c.uncommitted} files`;
  const checks = [
    `- Branch: ${c.branch ?? "none"}`,
    `- Last commit: ${c.commit ?? "none"}`,
    `- Uncommitted: ${c.uncommitted ? files : "none"}`,
    `- Tokens used: ${c.tokens ?? "unknown"}`,
    `- Tests: ${c.tests ? testsText(c.tests) : "none"}`,
    `- Pull request: ${c.pull === null ? "unknown" : c.pull === "none" ? "none" : `${c.pull.number} · ${c.pull.url}`}`,
  ];
  return [`# Handoff ${h.from} → ${h.to} · ${h.title}\n`, ...body, `## ${CHECKS}\n\n${checks.join("\n")}\n`].join("\n");
}

/** A handoff file read back; throws with what is missing when the file isn't one. */
export function readHandoff(markdown: string): Handoff {
  const [first = "", ...rest] = markdown.split("\n");
  const title = TITLE.exec(first.trim());
  if (!title) throw new Error("Not a handoff: the first line isn't its title");
  const sections = new Map<string, string[]>();
  let lines: string[] = [];
  for (const l of rest) {
    if (!l.startsWith("## ")) {
      lines.push(l);
      continue;
    }
    lines = [];
    sections.set(l.slice(3).trim(), lines);
  }
  const section = (heading: string) => {
    const got = sections.get(heading);
    if (!got) throw new Error(`Not a handoff: it has no "${heading}" section`);
    const text = got.join("\n").trim();
    return text === NONE ? "" : text;
  };
  const items = (heading: string) =>
    section(heading)
      .split("\n")
      .filter((l) => l.startsWith("- "))
      .map((l) => l.slice(2).trim());
  const outline = Object.fromEntries(
    SECTIONS.map(([key, heading]) => [key, key === "goal" || key === "done" ? section(heading) : items(heading)]),
  ) as HandoffOutline;
  const said = (label: string) =>
    items(CHECKS)
      .find((l) => l.startsWith(`${label}: `))
      ?.slice(label.length + 2);
  const check = (label: string) => {
    const hit = said(label);
    if (hit === undefined) throw new Error(`Not a handoff: its checks don't say "${label}"`);
    return hit;
  };
  // Handoffs written before Klådler checked tests and the pull request don't say them.
  const tests = said("Tests");
  const pull = said("Pull request");
  const orNull = (v: string) => (v === "none" || v === "unknown" ? null : v);
  const tokens = orNull(check("Tokens used"));
  return {
    title: (title[3] ?? "").trim(),
    from: Number(title[1]),
    to: Number(title[2]),
    outline,
    checks: {
      branch: orNull(check("Branch")),
      commit: orNull(check("Last commit")),
      uncommitted: Number.parseInt(check("Uncommitted"), 10) || 0,
      tokens: tokens === null ? null : Number(tokens),
      tests: tests === undefined ? null : testsOf(tests),
      pull: pull === undefined ? null : pullOf(pull),
    },
  };
}
