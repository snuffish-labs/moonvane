// How Claude's side of a turn reads: each tool call as one line, its status, and which text part is the turn's
// final reply. Pure, so the chat column (0d4c2c) and the tests share it.

import { STEERED_FLAG, TURN_FLAG, type TurnEnd, type TurnInfo } from "@moonvane/core/protocol";
import type { MessagePart, UIMessage } from "@tanstack/ai";
import { opensWithResult } from "./markdown-profiles.js";

export type ToolCall = Extract<MessagePart, { type: "tool-call" }>;
export type ToolStatus = "running" | "done" | "error" | "idle";
export type ToolResults = ReadonlyMap<string, "done" | "error">;

/** vc's screen tool: its line says the screen waits for the user's Send. */
export const SHOW_SCREEN = "mcp__vc__show_screen";
/** The main thread's subagent calls: Agent, and Task on older CLIs. */
const AGENT_TOOLS = new Set(["Agent", "Task"]);
const MAX_DETAIL = 120;

/** Tool-call id → whether its result came back clean or as an error. */
export function toolResults(messages: readonly UIMessage[]): ToolResults {
  const out = new Map<string, "done" | "error">();
  for (const m of messages) {
    for (const p of m.parts)
      if (p.type === "tool-result") out.set(p.toolCallId, p.state === "error" ? "error" : "done");
  }
  return out;
}

/** A call with no result is running while the turn is live; once the turn has ended it is idle. */
export function toolStatus(call: ToolCall, results: ToolResults, live: boolean): ToolStatus {
  const result = results.get(call.id);
  if (result) return result;
  if (call.state === "error") return "error";
  if (call.state === "complete") return "done";
  return live ? "running" : "idle";
}

function toolInput(call: ToolCall): Record<string, unknown> {
  if (call.input && typeof call.input === "object") return call.input as Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(call.arguments || "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    // Arguments still streaming are half-written JSON; the line shows the call's name until they complete.
    return {};
  }
}

const cut = (s: string) => (s.length > MAX_DETAIL ? `${s.slice(0, MAX_DETAIL)}…` : s);
const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);

/** What a running call does, in Claude's own words where it gave some: `Running the tests`, else `Running Bash`. */
export function nowDoing(call: ToolCall): string {
  // Only these tools' description says what the call does; an issue tracker's is the whole issue.
  const own = call.name === "Bash" || AGENT_TOOLS.has(call.name) ? text(toolInput(call).description) : undefined;
  return own ? cut(own) : `Running ${shortName(call.name)}`;
}

/** The black-box text of a call: its command, path or a short summary of its input. */
function detail(input: Record<string, unknown>): string {
  const found = ["command", "file_path", "notebook_path", "url", "pattern"].map((k) => text(input[k])).find(Boolean);
  return found ?? JSON.stringify(input);
}

/** `tool · detail`, the detail cut at 120 characters. */
export function toolLine(call: ToolCall): string {
  // Half an input says nothing yet, and a screen isn't up until its call is whole.
  if (call.state === "awaiting-input" || call.state === "input-streaming") return call.name;
  const input = toolInput(call);
  if (call.name === SHOW_SCREEN) return `show_screen · ${String(input.file ?? "")} · waiting for Send`;
  if (AGENT_TOOLS.has(call.name) && text(input.description)) {
    return [call.name, text(input.subagent_type), text(input.description)].filter(Boolean).join(" · ");
  }
  return `${call.name} · ${cut(detail(input))}`;
}

/** `mcp__server__tool` → `tool`, for a group's tally. */
export const shortName = (name: string) => name.replace(/^mcp__.+?__/, "");

/**
 * `<message id>:<part index>` of each turn's final reply: the last non-empty assistant text before the next user
 * message. A turn still running (`busy`, the last one) has none yet.
 */
export function finalReplies(messages: readonly UIMessage[], busy: boolean): Set<string> {
  const out = new Set<string>();
  let last: string | null = null;
  for (const m of messages) {
    if (m.role === "user" && !m.metadata?.[STEERED_FLAG] && last) {
      out.add(last);
      last = null;
    }
    if (m.role !== "assistant") continue;
    m.parts.forEach((p, i) => {
      if (p.type === "text" && p.content.trim()) last = `${m.id}:${i}`;
    });
  }
  if (last && !busy) out.add(last);
  return out;
}

/** Runs of this many tool calls or more fold into one group. */
const GROUP_MIN = 3;

/** One thing Claude's side of a message shows, with `at`, its part's index. */
export type Block =
  | { kind: "text"; at: number; content: string; final: boolean }
  | { kind: "thinking"; at: number; content: string; live: boolean }
  | { kind: "tool"; at: number; call: ToolCall }
  | { kind: "group"; at: number; calls: ToolCall[] };

/**
 * Claude's side of one message, in order. Runs of three or more calls fold into a group; a screen waiting for Send
 * stands alone, so a fold never hides it. The question card shows AskUserQuestion, so it gets no block, and parts
 * that show nothing don't split a run.
 */
export function turnBlocks(message: UIMessage, live: boolean, replies: ReadonlySet<string>): Block[] {
  const out: Block[] = [];
  let run: { at: number; calls: ToolCall[] } | null = null;
  const flush = () => {
    if (run && run.calls.length >= GROUP_MIN) out.push({ kind: "group", at: run.at, calls: run.calls });
    else if (run) for (const call of run.calls) out.push({ kind: "tool", at: run.at, call });
    run = null;
  };
  const lastIndex = message.parts.length - 1;
  message.parts.forEach((part, at) => {
    if (part.type === "tool-call" && part.name === SHOW_SCREEN) {
      flush();
      out.push({ kind: "tool", at, call: part });
    } else if (part.type === "tool-call" && part.name !== "AskUserQuestion") {
      run ??= { at, calls: [] };
      run.calls.push(part);
    } else if (part.type === "text" && part.content.trim()) {
      flush();
      out.push({ kind: "text", at, content: part.content, final: replies.has(`${message.id}:${at}`) });
    } else if (part.type === "thinking" && (part.content.trim() || (live && at === lastIndex))) {
      flush();
      out.push({ kind: "thinking", at, content: part.content, live: live && at === lastIndex });
    }
  });
  flush();
  return out;
}

/** One turn: the user's message, everything until their next one, and how it went. */
export interface Turn {
  /** The user's message; null for what stands before the first one, such as a trimmed log's leading reply. */
  user: UIMessage | null;
  /** Claude's messages, the session's notes, and messages of yours sent into the running turn. */
  rest: UIMessage[];
  /** Null for a `! <cmd>` run, which asks Claude nothing, and where the times aren't known. */
  info: TurnInfo | null;
}

/** The conversation as turns, oldest first, every message in exactly one. */
export function groupTurns(messages: readonly UIMessage[]): Turn[] {
  const out: Turn[] = [];
  for (const m of messages) {
    const open = out.at(-1);
    if (m.role === "user" && !(open && m.metadata?.[STEERED_FLAG])) {
      out.push({ user: m, rest: [], info: (m.metadata?.[TURN_FLAG] as TurnInfo | undefined) ?? null });
    } else if (open) open.rest.push(m);
    else out.push({ user: null, rest: [m], info: null });
  }
  return out;
}

/**
 * The reply whose first paragraph titles a turn that is done: its `<message id>:<part index>` and its text. Null while
 * the turn runs, when it was stopped or failed, when it ended on a tool call instead of a reply, and when that reply
 * opens with anything but a short paragraph.
 */
export function turnResult(turn: Turn): { key: string; source: string } | null {
  if (turn.info?.end !== "done") return null;
  for (const m of turn.rest.toReversed()) {
    if (m.role !== "assistant") continue;
    const at = m.parts.findLastIndex((p) => p.type === "tool-call" || (p.type === "text" && p.content.trim()));
    const part = m.parts[at];
    if (!part) continue;
    if (part.type !== "text") return null;
    return opensWithResult(part.content) ? { key: `${m.id}:${at}`, source: part.content } : null;
  }
  return null;
}

const MINUTE = 60_000;

/** `40 s`, `14 min`, `1 h 5 min`. */
export function lasted(ms: number): string {
  if (ms < MINUTE) return `${Math.round(ms / 1000)} s`;
  const minutes = Math.round(ms / MINUTE);
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes} min`;
  return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
}

/** The time of day, with `yesterday` or the date when it wasn't today. */
function clockTime(at: number, now: number): string {
  const then = new Date(at);
  const time = then.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const today = new Date(now);
  if (then.toDateString() === today.toDateString()) return time;
  today.setDate(today.getDate() - 1);
  if (then.toDateString() === today.toDateString()) return `${time} yesterday`;
  return `${time}, ${then.toLocaleDateString([], { day: "numeric", month: "short" })}`;
}

/** How a turn ended, in words and when: `Done in 14 min`, `10:19`; null while it runs. */
export function turnEnding(
  { startedAt, endedAt, end }: TurnInfo,
  now: number,
): { end: TurnEnd; title: string; detail: string } | null {
  if (endedAt === undefined || end === undefined) return null;
  const time = clockTime(endedAt, now);
  const took = lasted(endedAt - startedAt);
  if (end === "done") return { end, title: `Done in ${took}`, detail: time };
  return { end, title: end === "stopped" ? "You stopped it" : "Ended with an error", detail: `${time}, after ${took}` };
}
