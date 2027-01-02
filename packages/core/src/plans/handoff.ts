// A handoff between phases (plan M4, HO1a; decision 0017): a read-only fork of the ending session fills a fixed
// outline as data, MoonVane adds what it checks itself, and the whole is kept as Markdown in the repository, where
// the next session reads it.

import type { ProviderId } from "../protocol.js";
import { type ReadOnlyRequest, wrongForm } from "../read-only/read-only.js";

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

/**
 * The last test run in a session: its command, how it ended (`ran` when its output doesn't say for sure), how many
 * passed when it passed, and when.
 */
export type TestRun = { command: string; result: "passed" | "failed" | "ran"; count: number | null; at: number };
/** A pull request open from the session's branch. */
export type OpenPull = { number: number; url: string };

/** What MoonVane checks itself instead of taking Claude's word for it; null where git has none (no commit, detached). */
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

/** A handoff as its file holds it: what it joins (`title`, phase `from` to phase `to` or null without a plan), the outline and the checks. */
export type Handoff = {
  title: string;
  from: number | null;
  to: number | null;
  outline: HandoffOutline;
  checks: HandoffChecks;
};

/** Main's input to build a handoff query: the session to fork, its folder, optional provider, and whether it runs a plan. */
export type HandoffRequest = { cwd: string; sessionId: string; inPlan?: boolean; provider?: ProviderId };
/** Ask phase N (HO3c): the same, with the question to ask the fork. */
export type AskRequest = { cwd: string; sessionId: string; question: string; provider?: ProviderId };

/** A handoff or Ask phase N query that runs longer than this is stopped and shown as failed. */
export const HANDOFF_TIMEOUT_MS = 5 * 60_000;

/** What the read-only query is called in its errors. */
const HANDOFF = "Claude's handoff";
const list = (description: string) => ({ type: "array", description, items: { type: "string" } });

const schemaFor = (inPlan: boolean) => ({
  type: "object",
  properties: {
    goal: {
      type: "string",
      description: inPlan
        ? "The goal of the whole plan, in one or two sentences."
        : "The goal of this work, in one or two sentences.",
    },
    done: { type: "string", description: "What this session finished, naming files, functions and pull requests." },
    decisions: list(
      "Each decision this session took and any constraint or boundary the user set, with why, in one sentence each.",
    ),
    didntWork: list("Each approach tried and dropped, and why, so the next session doesn't try it again."),
    next: list(
      "The next steps, in the order to do them. If the user said to wait or to leave something alone, that comes first, in the user's words.",
    ),
    readFirst: list("Paths, relative to the folder, the next session should read before it starts."),
    questions: list("Questions still open for the user or the next session."),
  },
  required: ["goal", "done", "decisions", "didntWork", "next", "readFirst", "questions"],
});

const promptFor = (inPlan: boolean) =>
  inPlan
    ? [
        "This session's phase of work ends here, and a fresh session will go on from a handoff you write now. It will not",
        "see this conversation, only the handoff. Fill the outline from what happened in this session: the goal of the plan,",
        "what was done, the decisions taken and why, what didn't work, the next steps, the files to read first, and the",
        "questions still open. If the user told you to wait or to leave something alone, put that first in next steps, in the",
        "user's words. If the user didn't, add no such limit of your own: the next session starts right away, and nobody",
        "has to approve it first. Be specific and short. Leave out what every session loads anyway: CLAUDE.md, the user's",
        "settings and plan.md. Change nothing yourself; read a file only to check a detail.",
      ].join("\n")
    : [
        "This session ends here, and a fresh session will go on from a handoff you write now. It will not see this",
        "conversation, only the handoff. Fill the outline from what happened in this session: the goal of this work, what",
        "was done, the decisions taken and why, what didn't work, the next steps, the files to read first, and the",
        "questions still open. If the user told you to wait, to leave something alone or to keep it for later, put that",
        "first in next steps, in the user's words, so the next session respects it. If the user didn't, add no such limit of",
        "your own. Be specific and short. Leave out what every session loads anyway: CLAUDE.md and the user's settings.",
        "Change nothing yourself; read a file only to check a detail.",
      ].join("\n");

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
/** One line each: in the file a list item is one line, and a line can't start a section. */
const line = (s: string) => s.replace(/\s+/g, " ").trim();

/** The outline from the fork's structured result, checked where it leaves the SDK. */
export const outlineOf = (output: unknown): HandoffOutline => checked(output, line);
/** The outline as you edited it: its goal and what was done keep the lines you gave them. */
export const editedOutlineOf = (edited: unknown): HandoffOutline => checked(edited, (s) => s.trim());

function checked(output: unknown, text: (s: string) => string): HandoffOutline {
  const o = isObject(output) ? output : {};
  const lists = ["decisions", "didntWork", "next", "readFirst", "questions"] as const;
  if (typeof o.goal !== "string" || typeof o.done !== "string" || lists.some((k) => !Array.isArray(o[k])))
    throw new Error(wrongForm(HANDOFF));
  const items = (k: (typeof lists)[number]) =>
    (o[k] as unknown[])
      .filter((s): s is string => typeof s === "string")
      .map(line)
      .filter(Boolean);
  return {
    goal: text(o.goal),
    done: text(o.done),
    decisions: items("decisions"),
    didntWork: items("didntWork"),
    next: items("next"),
    readFirst: items("readFirst"),
    questions: items("questions"),
  };
}

/** Builds the read-only request that forks a session and asks it for the handoff outline (HO1a). */
export function handoffReadRequest({ cwd, sessionId, inPlan = true, provider }: HandoffRequest): ReadOnlyRequest {
  return {
    cwd,
    ...(provider !== undefined && { provider }),
    prompt: promptFor(inPlan),
    schema: schemaFor(inPlan),
    resume: sessionId,
    forkSession: true,
    maxTurns: 20,
    timeoutMs: HANDOFF_TIMEOUT_MS,
    kind: "handoff",
    what: HANDOFF,
  };
}

/** Builds the read-only request for Ask phase N (HO3c): forks an earlier phase's session and asks one question. */
export function askSessionReadRequest({ cwd, sessionId, question, provider }: AskRequest): ReadOnlyRequest {
  const prompt = [
    "A later session that carries on this work asks you a question. Answer it from what happened in this session,",
    "short and specific. Change nothing; read a file only to check a detail. The question:",
    "",
    question,
  ].join("\n");
  return {
    cwd,
    ...(provider !== undefined && { provider }),
    prompt,
    resume: sessionId,
    forkSession: true,
    maxTurns: 20,
    timeoutMs: HANDOFF_TIMEOUT_MS,
    kind: "earlier-session",
    what: "The earlier session's answer",
  };
}

/** The trimmed plain-text answer from Ask phase N, rejecting an empty reply. */
export function askAnswerOf(result: string): string {
  const answer = result.trim();
  if (!answer) throw new Error("The earlier session answered with nothing");
  return answer;
}

/** The outline's sections in the file, in order, with their plan and standalone headings. */
const SECTIONS: readonly [keyof HandoffOutline, string, string][] = [
  ["goal", "Goal of the plan", "Goal"],
  ["done", "Done in this phase", "Done"],
  ["decisions", "Decisions and why", "Decisions and why"],
  ["didntWork", "What didn't work", "What didn't work"],
  ["next", "Next steps", "Next steps"],
  ["readFirst", "Read first", "Read first"],
  ["questions", "Open questions", "Open questions"],
];
const CHECKS = "MoonVane's checks";
const HEADINGS = new Set([...SECTIONS.flatMap(([, plan, standalone]) => [plan, standalone]), CHECKS]);
/** The section a line starts, if it does. */
const headingOf = (l: string) => {
  const name = l.startsWith("## ") ? l.slice(3).trim() : "";
  return HEADINGS.has(name) ? name : null;
};
/** A heading in a text that is named as a section goes down a level, or the file would be read as if it started there. */
const underItsSection = (text: string) =>
  text
    .split("\n")
    .map((l) => (headingOf(l) ? `#${l}` : l))
    .join("\n");
const NONE = "None.";
const PHASE_TITLE = /^# Handoff (\d+) → (\d+) · (.+)$/;
const STANDALONE_TITLE = /^# Handoff · (.+)$/;

/**
 * "passed · 212 · 2026-12-16T21:04:00.000Z · npm test": the command last, since it may hold anything, on one line so
 * a command over several lines can't add lines to the checks. A run without a time has none.
 */
const testsText = (t: TestRun) =>
  [
    t.result,
    ...(t.count === null ? [] : [t.count]),
    ...(Number.isFinite(t.at) ? [new Date(t.at).toISOString()] : []),
    t.command.replace(/\s+/g, " ").trim(),
  ].join(" · ");

function testsOf(text: string): TestRun | null {
  const m = /^(passed|failed|ran)(?: · (\d+))?(?: · (\d{4}-\d\d-\d\dT\S+))? · (.+)$/.exec(text);
  if (!m) return null;
  return {
    result: m[1] as TestRun["result"],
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
  const hasPhases = h.from !== null && h.to !== null;
  const body = SECTIONS.map(([key, planHeading, standaloneHeading]) => {
    const heading = hasPhases ? planHeading : standaloneHeading;
    const value = h.outline[key];
    const text =
      typeof value === "string" ? underItsSection(value) || NONE : value.map((s) => `- ${s}`).join("\n") || NONE;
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
  const header = hasPhases ? `# Handoff ${h.from} → ${h.to} · ${h.title}\n` : `# Handoff · ${h.title}\n`;
  return [header, ...body, `## ${CHECKS}\n\n${checks.join("\n")}\n`].join("\n");
}

function parseTitle(first: string): { title: string; from: number | null; to: number | null } {
  const trimmed = first.trim();
  const phased = PHASE_TITLE.exec(trimmed);
  if (phased) return { title: (phased[3] ?? "").trim(), from: Number(phased[1]), to: Number(phased[2]) };
  const standalone = STANDALONE_TITLE.exec(trimmed);
  if (standalone) return { title: (standalone[1] ?? "").trim(), from: null, to: null };
  throw new Error("Not a handoff: the first line isn't its title");
}

/** A handoff file read back; throws with what is missing when the file isn't one. */
export function readHandoff(markdown: string): Handoff {
  const [first = "", ...rest] = markdown.split("\n");
  const { title, from, to } = parseTitle(first);
  const sections = new Map<string, string[]>();
  let lines: string[] = [];
  for (const l of rest) {
    const heading = headingOf(l);
    // What was done can have headings of its own.
    if (heading === null) {
      lines.push(l);
      continue;
    }
    lines = [];
    sections.set(heading, lines);
  }
  const section = (primary: string, alt?: string) => {
    const got = sections.get(primary) ?? (alt ? sections.get(alt) : undefined);
    if (!got) throw new Error(`Not a handoff: it has no "${primary}" section`);
    const text = got.join("\n").trim();
    return text === NONE ? "" : text;
  };
  const items = (heading: string) =>
    section(heading)
      .split("\n")
      .filter((l) => l.startsWith("- "))
      .map((l) => l.slice(2).trim());
  const hasPhases = from !== null && to !== null;
  const outline = Object.fromEntries(
    SECTIONS.map(([key, planHeading, standaloneHeading]) => {
      const primary = hasPhases ? planHeading : standaloneHeading;
      const alt = hasPhases ? standaloneHeading : planHeading;
      return [key, key === "goal" || key === "done" ? section(primary, alt) : items(primary)];
    }),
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
  // Handoffs written before MoonVane checked tests and the pull request don't say them.
  const tests = said("Tests");
  const pull = said("Pull request");
  const orNull = (v: string) => (v === "none" || v === "unknown" ? null : v);
  const tokens = orNull(check("Tokens used"));
  return {
    title,
    from,
    to,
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
