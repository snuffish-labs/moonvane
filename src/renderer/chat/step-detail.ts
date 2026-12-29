// What one step of a turn did and what came back, as the blocks its popup shows. Pure.

import { extractPartialDslArg, isSurfaceOpenToolName, isSurfacePatchToolName } from "../session/surface-store.js";
import { lineChanges } from "./outcome.js";
import { AGENT_TOOLS, detailOf, type ToolCall, type ToolStatus, toolInput, UNANSWERED } from "./turn.js";

export type Block =
  | { kind: "code"; lang: string; text: string }
  /** Markdown, under who or what it is from. */
  | { kind: "prose"; name: string; text: string }
  | { kind: "note"; text: string };

const code = (lang: string, text: string): Block[] => (text ? [{ kind: "code", lang, text }] : []);
const prose = (name: string, text: unknown): Block[] =>
  typeof text === "string" && text.trim() ? [{ kind: "prose", name, text }] : [];
const note = (text: string): Block[] => [{ kind: "note", text }];

/** Where the session keeps the start of a long output, and leaves out its middle: core's `capResult`. */
const CUT_AT = 200;
const CUT = "\n…\n";
export const isCut = (output: string): boolean => output.startsWith(CUT, CUT_AT);

const NOTHING: Record<ToolStatus, string> = {
  running: "It still runs.",
  done: "It gave nothing back.",
  error: "It failed, and didn't say why.",
  idle: "It was stopped before it gave anything back.",
  unfinished: "The turn ended before it gave anything back.",
};

function editDiff(edit: unknown): Block[] {
  const { old_string, new_string } = (edit ?? {}) as Record<string, unknown>;
  if (typeof old_string !== "string" || typeof new_string !== "string") return [];
  return code("diff", lineChanges(old_string, new_string).join("\n"));
}

/** What a call changed in a file; null for a call that changes none. */
function changeOf(call: ToolCall): Block[] | null {
  const input = toolInput(call);
  if (call.name === "Edit") return editDiff(input);
  if (call.name === "MultiEdit") return Array.isArray(input.edits) ? input.edits.flatMap(editDiff) : [];
  if (call.name !== "Write" && call.name !== "NotebookEdit") return null;
  const written = input.content ?? input.new_source;
  const lang = /\.(\w+)$/.exec(String(input.file_path ?? ""))?.[1]?.toLowerCase();
  return typeof written === "string" ? code(lang ?? "text", written) : [];
}

/** What a call was given, but for what the step's title says already. */
function givenTo(call: ToolCall): Block[] {
  const input = toolInput(call);
  if (isSurfaceOpenToolName(call.name) || isSurfacePatchToolName(call.name))
    return code("dsl", extractPartialDslArg(call.arguments) ?? "");
  const { key, text } = detailOf(call);
  const titled = key !== null && !text.includes("\n") && text === input[key];
  if (call.name === "Bash") return titled ? [] : code("bash", String(input.command ?? ""));
  const rest = Object.entries(input).filter(([name]) => !titled || name !== key);
  return rest.length > 0 ? code("json", JSON.stringify(Object.fromEntries(rest), null, 2)) : [];
}

/** What a change says that is its own text: Claude Code only says that it did it. */
const saysItself = (change: Block[] | null, status: ToolStatus) =>
  status === "done" && change !== null && change.length > 0;

/** Whether what a step shows has the call's output in it. */
export const showsOutput = (call: ToolCall, status: ToolStatus): boolean => !saysItself(changeOf(call), status);

export function blocksOf(call: ToolCall, status: ToolStatus, answered: string): Block[] {
  const output = answered === UNANSWERED ? "" : answered;
  if (AGENT_TOOLS.has(call.name)) {
    const back = prose("Came back with", output);
    return [...prose("Asked", toolInput(call).prompt), ...(back.length > 0 ? back : note(NOTHING[status]))];
  }
  const change = changeOf(call);
  if (change && saysItself(change, status)) return change;
  const back = output.trim() ? code("output", output) : note(NOTHING[status]);
  return [...(change ?? givenTo(call)), ...back];
}
