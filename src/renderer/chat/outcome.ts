// What a finished call came to, read from its input and what the tool answered: a file's lines, a test run's count, an
// exit code. What can't be read is left out, never guessed. Pure.

import { isTestCommand, type TestCounts, testCounts } from "../../shared/test-runs.js";
import { commonWords } from "../review/word-diff.js";
import { isDenied, type ToolCall, type ToolStatus, toolInput } from "./turn.js";

export type Lines = { added: number; removed: number };

export interface Outcome {
  status: ToolStatus;
  /** `212 passed`, `2 failed`, `exit code 1`; "" where only the status is known. */
  word: string;
  /** What an edit added to its file and took out of it. */
  lines: Lines | null;
  /** You denied the call, so it never ran. */
  denied?: true;
}

/** Past this many pairs of lines an edit isn't compared while the chat draws, and has no count. */
const MOST_PAIRS = 250_000;

/** How many lines a whole file has; the line break that ends the last one doesn't start another. */
const fileLines = (text: string) => (text === "" ? 0 : text.replace(/\n$/, "").split("\n").length);

/** The lines two pieces of a file don't share. A piece can start or end inside a line, so its edges count as lines. */
function changedLines(before: string, after: string): Lines | null {
  const a = before.split("\n");
  const b = after.split("\n");
  if (a.length * b.length > MOST_PAIRS) return null;
  const { keptA, keptB } = commonWords(a, b);
  return { added: b.length - keptB.size, removed: a.length - keptA.size };
}

/**
 * An edit's lines as a diff: ` ` before one that stays, `-` one that went and `+` one that came. Texts too long to
 * compare are all gone and all new.
 */
export function lineChanges(before: string, after: string): string[] {
  const a = before === "" ? [] : before.split("\n");
  const b = after === "" ? [] : after.split("\n");
  const { keptA, keptB } =
    a.length * b.length > MOST_PAIRS ? { keptA: new Set(), keptB: new Set() } : commonWords(a, b);
  const out: string[] = [];
  let j = 0;
  const came = () => {
    for (; j < b.length && !keptB.has(j); j++) out.push(`+${b[j]}`);
  };
  a.forEach((line, i) => {
    if (!keptA.has(i)) {
      out.push(`-${line}`);
      return;
    }
    came();
    out.push(` ${line}`);
    j++;
  });
  came();
  return out;
}

/** The sum; null when any of them isn't known, or there are none. */
export function allLines(all: readonly (Lines | null)[]): Lines | null {
  if (all.length === 0) return null;
  let sum: Lines = { added: 0, removed: 0 };
  for (const lines of all) {
    if (!lines) return null;
    sum = { added: sum.added + lines.added, removed: sum.removed + lines.removed };
  }
  return sum;
}

function editLines(edit: unknown): Lines | null {
  const { old_string, new_string, replace_all } = (edit ?? {}) as Record<string, unknown>;
  // How many places a replace-all hit isn't in its input.
  if (typeof old_string !== "string" || typeof new_string !== "string" || replace_all === true) return null;
  // Nothing replaced is a new file.
  return old_string === "" ? { added: fileLines(new_string), removed: 0 } : changedLines(old_string, new_string);
}

function countLines(call: ToolCall, output: string): Lines | null {
  const input = toolInput(call);
  if (call.name === "Edit") return editLines(input);
  if (call.name === "MultiEdit") return allLines(Array.isArray(input.edits) ? input.edits.map(editLines) : []);
  // Written over a file that was there, how many lines it had isn't known.
  const fresh = call.name === "Write" && /^File created/.test(output);
  return fresh && typeof input.content === "string" ? { added: fileLines(input.content), removed: 0 } : null;
}

/** An edit is compared once, not on every piece of text that streams in after it. */
const counted = new WeakMap<ToolCall, Lines | null>();

function linesIn(call: ToolCall, output: string): Lines | null {
  const known = counted.get(call);
  if (known !== undefined) return known;
  const lines = countLines(call, output);
  counted.set(call, lines);
  return lines;
}

/** A command's output is read for its tests once too, and again only when it changed. */
const tested = new WeakMap<ToolCall, { output: string; tests: TestCounts | null }>();

function testsIn(call: ToolCall, output: string): TestCounts | null {
  const known = tested.get(call);
  if (known?.output === output) return known.tests;
  const command = toolInput(call).command;
  const tests = typeof command === "string" && isTestCommand(command) ? testCounts(output) : null;
  tested.set(call, { output, tests });
  return tests;
}

function commandOutcome(call: ToolCall, status: "done" | "error", output: string): Outcome {
  const tests = testsIn(call, output);
  // `npm test | tail` ends well whatever the tests did, so the count decides.
  if (tests && tests.failed > 0) return { status: "error", word: `${tests.failed} failed`, lines: null };
  if (status === "error") {
    const code = /^Exit code (\d+)/.exec(output)?.[1];
    return { status, word: code ? `exit code ${code}` : "", lines: null };
  }
  return { status, word: tests ? `${tests.passed} passed` : "", lines: null };
}

export function outcomeOf(call: ToolCall, status: ToolStatus, output: string): Outcome {
  if ((status === "error" || status === "idle") && isDenied(output))
    return { status, word: "", lines: null, denied: true };
  if (call.name === "Bash" && (status === "done" || status === "error")) return commandOutcome(call, status, output);
  return { status, word: "", lines: status === "done" ? linesIn(call, output) : null };
}
