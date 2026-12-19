import type { MessagePart, UIMessage } from "@tanstack/ai";
import type { ClientMsg, ImageInput } from "../../shared/protocol";

export type QueuedChat = { id: string; text: string; images: ImageInput[] };
export type ChatSnapshot = { messages: UIMessage[]; queue: QueuedChat[] };

type ToolCallPart = Extract<MessagePart, { type: "tool-call" }>;

/** The text of the last user message. */
export function lastUserText(messages: ReadonlyArray<unknown>): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as UIMessage;
    if (m?.role !== "user") continue;
    return m.parts.map((p) => (p.type === "text" ? p.content : "")).join("");
  }
  return "";
}

/** The pasted images of the last user message, as base64 with their type. */
export function lastUserImages(messages: ReadonlyArray<unknown>): ImageInput[] {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as UIMessage;
    if (m?.role !== "user") continue;
    return m.parts.flatMap((p) =>
      p.type === "image" && p.source.type === "data" ? [{ mimeType: p.source.mimeType, data: p.source.value }] : [],
    );
  }
  return [];
}

function userParts(text: string, images: ImageInput[]): MessagePart[] {
  const parts: MessagePart[] = images.map((i) => ({
    type: "image",
    source: { type: "data", value: i.data, mimeType: i.mimeType },
  }));
  if (text.trim() || parts.length === 0) parts.push({ type: "text", content: text });
  return parts;
}

function newId(prefix: string): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function updateMessageAt(messages: UIMessage[], index: number, transform: (m: UIMessage) => UIMessage): UIMessage[] {
  const current = messages[index];
  if (!current) return messages;
  const next = messages.slice();
  next[index] = transform(current);
  return next;
}

function updateToolCallPart(
  parts: MessagePart[],
  toolCallId: string,
  transform: (p: ToolCallPart) => ToolCallPart,
): MessagePart[] {
  const idx = parts.findLastIndex((p) => p.type === "tool-call" && p.id === toolCallId);
  if (idx < 0) return parts;
  const next = parts.slice();
  next[idx] = transform(parts[idx] as ToolCallPart);
  return next;
}

function appendStreamText(
  parts: MessagePart[],
  kind: "text" | "thinking",
  delta: string,
  appendToLast: boolean,
): MessagePart[] {
  const last = parts[parts.length - 1];
  if (appendToLast && last && last.type === kind) {
    const next = parts.slice();
    next[next.length - 1] = { ...last, content: last.content + delta } as MessagePart;
    return next;
  }
  return [...parts, { type: kind, content: delta } as MessagePart];
}

function isErrorResult(chunk: Record<string, unknown>): boolean {
  return chunk.isError === true || chunk.state === "error" || chunk.state === "output-error";
}

/**
 * The chat stream store for one thread: maintains immutable `UIMessage[]` (preserving references of completed
 * turns so memoized turns skip re-renders), queues sends while a turn runs, and posts outgoing turns.
 */
export class ChatConnection {
  private snap: ChatSnapshot = { messages: [], queue: [] };
  private listeners = new Set<() => void>();
  private running = false;
  private activeId: string | null = null;
  private openText = false;
  private openThinking = false;

  constructor(private post: (m: ClientMsg) => void) {}

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): ChatSnapshot => this.snap;

  send(text: string, images: ImageInput[] = []): void {
    if (this.running) {
      this.snap = { ...this.snap, queue: [...this.snap.queue, { id: newId("q"), text, images }] };
      this.emit();
      return;
    }
    this.dispatchSend(text, images);
    this.emit();
  }

  push(raw: unknown): void {
    if (!raw || typeof raw !== "object") return;
    const chunk = raw as Record<string, unknown>;
    const type = chunk.type;
    if (typeof type !== "string") return;

    if (this.handleLifecycle(type, chunk)) return;
    if (this.handleContent(type, chunk)) return;
    this.handleTool(type, chunk);
  }

  private handleLifecycle(type: string, chunk: Record<string, unknown>): boolean {
    switch (type) {
      case "MESSAGES_SNAPSHOT": {
        const list = Array.isArray(chunk.messages) ? (chunk.messages as UIMessage[]) : [];
        this.resetStream();
        this.snap = { ...this.snap, messages: list };
        this.emit();
        return true;
      }
      case "RUN_STARTED":
        this.running = true;
        this.resetStream();
        return true;
      case "RUN_FINISHED":
      case "RUN_ERROR": {
        this.running = false;
        this.resetStream();
        const next = this.snap.queue[0];
        if (next) {
          this.snap = { ...this.snap, queue: this.snap.queue.slice(1) };
          this.dispatchSend(next.text, next.images);
          this.emit();
        }
        return true;
      }
      default:
        return false;
    }
  }

  private handleContent(type: string, chunk: Record<string, unknown>): boolean {
    switch (type) {
      case "TEXT_MESSAGE_START": {
        const idx = this.ensureAssistantIndex(typeof chunk.messageId === "string" ? chunk.messageId : undefined);
        this.activeId = this.snap.messages[idx]?.id ?? this.activeId;
        this.openText = true;
        this.openThinking = false;
        return true;
      }
      case "TEXT_MESSAGE_CONTENT": {
        if (typeof chunk.delta !== "string") return true;
        const idx = this.ensureAssistantIndex(typeof chunk.messageId === "string" ? chunk.messageId : undefined);
        const append = this.openText;
        this.openText = true;
        this.openThinking = false;
        this.snap = {
          ...this.snap,
          messages: updateMessageAt(this.snap.messages, idx, (m) => ({
            ...m,
            parts: appendStreamText(m.parts, "text", chunk.delta as string, append),
          })),
        };
        this.emit();
        return true;
      }
      case "TEXT_MESSAGE_END":
        this.openText = false;
        return true;
      case "REASONING_MESSAGE_START":
      case "REASONING_START":
        this.openThinking = false;
        this.openText = false;
        return true;
      case "REASONING_MESSAGE_CONTENT": {
        if (typeof chunk.delta !== "string") return true;
        const idx = this.ensureAssistantIndex();
        const append = this.openThinking;
        this.openThinking = true;
        this.openText = false;
        this.snap = {
          ...this.snap,
          messages: updateMessageAt(this.snap.messages, idx, (m) => ({
            ...m,
            parts: appendStreamText(m.parts, "thinking", chunk.delta as string, append),
          })),
        };
        this.emit();
        return true;
      }
      case "REASONING_MESSAGE_END":
      case "REASONING_END":
        this.openThinking = false;
        return true;
      default:
        return false;
    }
  }

  private handleTool(type: string, chunk: Record<string, unknown>): void {
    const id = typeof chunk.toolCallId === "string" ? chunk.toolCallId : "";
    if (!id) return;
    switch (type) {
      case "TOOL_CALL_START":
        this.handleToolStart(id, chunk);
        return;
      case "TOOL_CALL_ARGS":
        this.handleToolArgs(id, chunk);
        return;
      case "TOOL_CALL_END":
        this.handleToolEnd(id, chunk);
        return;
      case "TOOL_CALL_RESULT":
        this.handleToolResult(id, chunk);
        return;
    }
  }

  private handleToolStart(id: string, chunk: Record<string, unknown>): void {
    const name = typeof chunk.toolCallName === "string" ? chunk.toolCallName : "";
    const idx = this.ensureAssistantIndex();
    this.openText = false;
    this.openThinking = false;
    this.snap = {
      ...this.snap,
      messages: updateMessageAt(this.snap.messages, idx, (m) =>
        m.parts.some((p) => p.type === "tool-call" && p.id === id)
          ? m
          : { ...m, parts: [...m.parts, { type: "tool-call", id, name, arguments: "", state: "awaiting-input" }] },
      ),
    };
    this.emit();
  }

  private handleToolArgs(id: string, chunk: Record<string, unknown>): void {
    if (typeof chunk.delta !== "string") return;
    const idx = this.findMessageWithTool(id);
    if (idx < 0) return;
    const delta = chunk.delta;
    this.snap = {
      ...this.snap,
      messages: updateMessageAt(this.snap.messages, idx, (m) => ({
        ...m,
        parts: updateToolCallPart(m.parts, id, (p) => ({
          ...p,
          arguments: p.arguments + delta,
          state: "input-streaming",
        })),
      })),
    };
    this.emit();
  }

  private handleToolEnd(id: string, chunk: Record<string, unknown>): void {
    const idx = this.findMessageWithTool(id);
    if (idx < 0) return;
    const hasInput = "input" in chunk && chunk.input !== undefined;
    this.snap = {
      ...this.snap,
      messages: updateMessageAt(this.snap.messages, idx, (m) => ({
        ...m,
        parts: updateToolCallPart(m.parts, id, (p) => ({
          ...p,
          state: "input-complete",
          ...(hasInput ? { input: chunk.input, arguments: p.arguments || JSON.stringify(chunk.input) } : {}),
        })),
      })),
    };
    this.emit();
  }

  private handleToolResult(id: string, chunk: Record<string, unknown>): void {
    const idx = this.findMessageWithTool(id);
    const targetIdx = idx >= 0 ? idx : this.ensureAssistantIndex();
    const content = typeof chunk.content === "string" ? chunk.content : JSON.stringify(chunk.content ?? "");
    const state = isErrorResult(chunk) ? "error" : "complete";
    this.openText = false;
    this.openThinking = false;
    this.snap = {
      ...this.snap,
      messages: updateMessageAt(this.snap.messages, targetIdx, (m) => ({
        ...m,
        parts: [...m.parts, { type: "tool-result", toolCallId: id, content, state }],
      })),
    };
    this.emit();
  }

  private ensureAssistantIndex(preferredId?: string): number {
    const list = this.snap.messages;
    if (this.activeId) {
      const at = list.findIndex((m) => m.id === this.activeId);
      if (at >= 0) return at;
    }
    const last = list[list.length - 1];
    if (last && last.role === "assistant" && (last.parts.length === 0 || (preferredId && last.id === preferredId))) {
      this.activeId = last.id;
      return list.length - 1;
    }
    const msg: UIMessage = { id: preferredId ?? newId("msg"), role: "assistant", parts: [] };
    this.activeId = msg.id;
    this.snap = { ...this.snap, messages: [...list, msg] };
    return list.length;
  }

  private findMessageWithTool(toolCallId: string): number {
    return this.snap.messages.findLastIndex((m) => m.parts.some((p) => p.type === "tool-call" && p.id === toolCallId));
  }

  private dispatchSend(text: string, images: ImageInput[]): void {
    this.running = true;
    this.resetStream();
    const msg: UIMessage = { id: newId("user"), role: "user", parts: userParts(text, images) };
    this.snap = { ...this.snap, messages: [...this.snap.messages, msg] };
    const runId = newId("run");
    this.post({ type: "send", text, runId, ...(images.length ? { images } : {}) });
  }

  private resetStream(): void {
    this.activeId = null;
    this.openText = false;
    this.openThinking = false;
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}
