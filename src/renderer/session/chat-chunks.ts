// The chat between two snapshots: each live chunk put where the hub's transcript puts it. Pure, and worked out from the
// messages alone, so it goes on right after any snapshot or reconnect.

import { STEERED_FLAG } from "@moonvane/core/protocol";
import type { MessagePart, StreamChunk, UIMessage } from "@tanstack/ai";

type Messages = readonly UIMessage[];
type Chunk = StreamChunk & Record<string, unknown>;

const localId = () => `a-${crypto.randomUUID()}`;

/**
 * The messages with `chunk` in them; the same array when it changes nothing the chat shows. `before` is the last of
 * Claude's messages from the run before this one: a run that starts on its own has no message of yours between them.
 */
export function applyChatChunk(messages: Messages, chunk: Chunk, before: string | null): Messages {
  const { type, delta, messageId, toolCallId } = chunk;
  if (type === "TEXT_MESSAGE_CONTENT" && typeof delta === "string") {
    return grow(...withMessage(messages, messageId, before), "text", delta);
  }
  if (type === "REASONING_MESSAGE_CONTENT" && typeof delta === "string") {
    // Its id names the thinking, not a message: it belongs to the message Claude is on.
    return grow(...withMessage(messages, undefined, before), "thinking", delta);
  }
  return typeof toolCallId === "string" ? applyToolChunk(messages, chunk, toolCallId, before) : messages;
}

/** A call's input isn't read piece by piece: its end brings it whole, and thousands of pieces would each draw the chat. */
function applyToolChunk(messages: Messages, chunk: Chunk, id: string, before: string | null): Messages {
  // A message sent into the running turn can stand between a call and its result, so look past the last message.
  const at = messages.findLastIndex((m) => m.parts.some((p) => p.type === "tool-call" && p.id === id));
  const owner = messages[at];
  if (chunk.type === "TOOL_CALL_START" && typeof chunk.toolCallName === "string" && !owner) {
    const call: MessagePart = {
      type: "tool-call",
      id,
      name: chunk.toolCallName,
      arguments: "",
      state: "awaiting-input",
    };
    const [all, to] = withMessage(messages, chunk.parentMessageId, before);
    return setParts(all, to, (parts) => [...parts, call]);
  }
  if (chunk.type === "TOOL_CALL_END" && owner) {
    const whole = {
      input: chunk.input,
      arguments: JSON.stringify(chunk.input ?? {}),
      state: "input-complete" as const,
    };
    return setParts(messages, at, (parts) =>
      parts.map((p) => (p.type === "tool-call" && p.id === id ? { ...p, ...whole } : p)),
    );
  }
  if (chunk.type === "TOOL_CALL_RESULT" && typeof chunk.content === "string" && owner) {
    const state = (chunk as { state?: unknown }).state === "output-error" ? "error" : "complete";
    const result: MessagePart = { type: "tool-result", toolCallId: id, content: chunk.content, state };
    return setParts(messages, at, (parts) => [...parts, result]);
  }
  return messages;
}

/** The place of the message Claude is on, past what was sent into the running turn and the session's notes; or -1. */
function openMessage(messages: Messages, before: string | null): number {
  const at = messages.findLastIndex(
    (m) => m.role === "assistant" || (m.role === "user" && !m.metadata?.[STEERED_FLAG]),
  );
  const found = messages[at];
  return found?.role === "assistant" && found.id !== before ? at : -1;
}

/** The messages with Claude's message `id` among them, and its place. Without an id it is the one Claude is on. */
function withMessage(messages: Messages, id: unknown, before: string | null): [Messages, number] {
  const open = openMessage(messages, before);
  const known = typeof id === "string" ? messages.findLastIndex((m) => m.id === id) : open;
  if (known >= 0) return [messages, known];
  const made = typeof id === "string" ? id : localId();
  const current = messages[open];
  // Thinking comes before its message has an id: the message that holds only thinking is this one.
  if (current?.parts.every((p) => p.type === "thinking")) {
    return [messages.with(open, { ...current, id: made }), open];
  }
  return [[...messages, { id: made, role: "assistant", parts: [], createdAt: new Date() }], messages.length];
}

function setParts(messages: Messages, at: number, change: (parts: MessagePart[]) => MessagePart[]): Messages {
  return messages.map((m, i) => (i === at ? { ...m, parts: change(m.parts) } : m));
}

function grow(messages: Messages, at: number, kind: "text" | "thinking", delta: string): Messages {
  return setParts(messages, at, (parts) => {
    const tail = parts.at(-1);
    if (tail?.type !== kind) return [...parts, { type: kind, content: delta } as MessagePart];
    return [...parts.slice(0, -1), { ...tail, content: tail.content + delta }];
  });
}
