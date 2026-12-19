import type { MessagePart } from "@tanstack/ai";

export type ToolStatus = "running" | "done" | "error" | "idle";

/** A call with no result is running while the turn is live; once the turn ended it is just idle. */
export function toolStatus(
  part: Extract<MessagePart, { type: "tool-call" }>,
  results: Map<string, "done" | "error">,
  live: boolean,
): ToolStatus {
  const r = results.get(part.id);
  if (r) return r;
  if (part.state === "error") return "error";
  if (part.state === "complete") return "done";
  return live ? "running" : "idle";
}

/** A thinking block: open and streaming while it is the live part, folded once Claude moves on. */
export function Thinking({ text, live }: { text: string; live: boolean }) {
  const body = text.trim();
  if (!body) return live ? <div className="msg-think live">Thinking…</div> : null;
  return (
    <details className={live ? "msg-think live" : "msg-think"} open={live || undefined}>
      <summary>{live ? "Thinking…" : "Thought"}</summary>
      <div className="think-text">{body}</div>
    </details>
  );
}
