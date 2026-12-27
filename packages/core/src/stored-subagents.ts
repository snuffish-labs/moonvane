import type { SDKMessage, SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import { SYNTHETIC, writtenAt } from "./history.js";
import type { SubagentInfo } from "./protocol.js";
import { SubagentTracker } from "./subagents.js";

/** Longest line of a prompt that stands in for a task no stored call names. */
const TASK_CAP = 80;

type Content = {
  type?: string;
  id?: string;
  text?: string;
  input?: { description?: unknown; subagent_type?: unknown; run_in_background?: unknown };
};

function contentOf(m: SessionMessage | undefined): Content[] {
  const content = (m?.message as { content?: unknown } | undefined)?.content;
  if (typeof content === "string") return [{ type: "text", text: content }];
  return Array.isArray(content) ? (content as Content[]) : [];
}

const textOf = (m: SessionMessage | undefined) =>
  contentOf(m)
    .flatMap((b) => (b.type === "text" && b.text ? [b.text] : []))
    .join("\n")
    .trim();

/** How an agent ended, by its last entry: with an answer, with an error Claude Code wrote for it, or cut off. */
function endOf(messages: SessionMessage[]): { status: "completed" | "failed" | "stopped"; said: string } {
  const last = messages.at(-1);
  const said = textOf(last);
  if (last?.type !== "assistant" || !said || contentOf(last).some((b) => b.type === "tool_use"))
    return { status: "stopped", said: "" };
  const { model } = last.message as { model?: unknown };
  return { status: model === SYNTHETIC ? "failed" : "completed", said };
}

/**
 * The subagents a stored session ran, in start order and all ended, from the transcripts Claude Code keeps of them.
 * `main` holds the session's own messages. The transcripts don't say how many tokens an agent used.
 */
export async function storedSubagents(session: string, main: SessionMessage[]): Promise<SubagentInfo[]> {
  // Loaded when it's needed, as history.ts does.
  const { listSubagents, getSubagentMessages } = await import("@anthropic-ai/claude-agent-sdk");
  const ids = await listSubagents(session);
  const agents = (await Promise.all(ids.map(async (id) => ({ id, messages: await getSubagentMessages(session, id) }))))
    // Without a call nobody asked for it: Claude Code keeps what it runs for itself, such as a compact, there too.
    .flatMap(({ id, messages }) => {
      const call = messages[0]?.parent_tool_use_id;
      return call ? [{ id, call, messages, startedAt: writtenAt(messages[0]) ?? 0 }] : [];
    })
    .sort((a, b) => a.startedAt - b.startedAt);
  const everything = [...main, ...agents.flatMap((a) => a.messages)];
  const calls = new Map(
    everything.flatMap((m) => contentOf(m).flatMap((b) => (b.type === "tool_use" && b.id ? [[b.id, b.input]] : []))),
  );

  let now = 0;
  const tracker = new SubagentTracker(
    () => undefined,
    () => now,
  );
  const replay = (m: object) => tracker.handle(m as SDKMessage);
  for (const m of main) replay(m);
  for (const { id, call, messages, startedAt } of agents) {
    now = startedAt;
    const asked = calls.get(call);
    const prompt = textOf(messages[0]);
    replay({
      type: "system",
      subtype: "task_started",
      task_id: id,
      tool_use_id: call,
      task_type: "local_agent",
      description: asked?.description ?? prompt.split("\n")[0]?.slice(0, TASK_CAP),
      subagent_type: asked?.subagent_type,
      prompt,
      parent_task_id: messages[0]?.parent_agent_id,
      is_backgrounded: asked?.run_in_background === true,
    });
    for (const m of messages) replay(m);
    now = writtenAt(messages.at(-1)) ?? startedAt;
    const { status, said } = endOf(messages);
    replay({ type: "system", subtype: "task_notification", task_id: id, status, summary: said });
  }
  return tracker.list();
}
