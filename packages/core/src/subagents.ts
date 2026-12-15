import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";

/** One step of a subagent's work: a tool call with its status, or text it wrote. */
export type SubagentStep =
  | { kind: "tool"; id: string; name: string; detail: string; status: "running" | "done" | "error" }
  | { kind: "text"; text: string };

export type SubagentStatus = "running" | "completed" | "failed" | "stopped";

/** A subagent (Agent tool) of this session, from the SDK's task events and its forwarded messages. */
export type SubagentInfo = {
  /** The SDK's task_id. */
  id: string;
  /** The main thread's Agent tool call that started it; null when the SDK did not say. */
  toolUseId: string | null;
  /** task_id of the subagent that started this one; null when the main thread did. */
  parentId: string | null;
  description: string;
  /** subagent_type, e.g. Explore or general-purpose. */
  agentType: string | null;
  /** The `name` the main thread gave it in the Agent call, if any: SendMessage reaches it by that name. */
  name?: string;
  prompt: string | null;
  status: SubagentStatus;
  background: boolean;
  startedAt: number;
  endedAt: number | null;
  tokens: number | null;
  toolUses: number;
  /** The SDK's summary when it ended, or the reason it failed. */
  summary: string | null;
  /** The Agent tool's result as the main thread got it (foreground subagents). */
  result: string | null;
  /** Newest last; the oldest drop off past SUBAGENT_STEPS. */
  steps: SubagentStep[];
  /** Steps dropped off the front. */
  droppedSteps: number;
};

/** Steps kept per subagent; the viewer says how many older ones it no longer has. */
export const SUBAGENT_STEPS = 300;

/** Characters kept of one text step, a prompt, a summary or a result. */
const TEXT_CAP = 4000;
/** Characters kept of a tool call's detail line. */
const DETAIL_CAP = 300;
/** Steps held for a parent tool call whose task_started has not arrived yet. */
const EARLY_CAP = 50;

const cap = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** Command, path or short input summary of a tool call, as the chat's tool lines show it. */
function toolDetail(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const o = input as Record<string, unknown>;
  for (const k of ["command", "file_path", "notebook_path", "url", "pattern", "description", "query"]) {
    if (typeof o[k] === "string") return cap(o[k] as string, DETAIL_CAP);
  }
  return cap(JSON.stringify(input), DETAIL_CAP);
}

/** The text of a tool_result's content: a string, or its text blocks joined. */
function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((b) =>
      b && typeof b === "object" && (b as { type?: unknown }).type === "text"
        ? String((b as { text?: unknown }).text ?? "")
        : "",
    )
    .join("\n");
}

type Block = {
  type?: string;
  id?: string;
  name?: string;
  input?: unknown;
  text?: string;
  tool_use_id?: string;
  is_error?: boolean;
  content?: unknown;
};

const blocks = (content: unknown): Block[] => (Array.isArray(content) ? (content as Block[]) : []);

/** True for a task that is a subagent, not a shell, monitor, workflow or MCP task. */
function isAgentTask(m: { task_type?: string; subagent_type?: string }): boolean {
  return Boolean(m.subagent_type) || (typeof m.task_type === "string" && m.task_type.endsWith("_agent"));
}

function endStatus(s: string | undefined): SubagentStatus | null {
  if (s === "completed") return "completed";
  if (s === "failed") return "failed";
  if (s === "stopped" || s === "killed") return "stopped";
  return null;
}

/**
 * Follows the session's subagents from the SDK stream: task_started / task_progress / task_updated /
 * task_notification for their state, and the messages with `parent_tool_use_id` for what they do.
 * `onChange` gets each subagent that changed, as a fresh copy.
 */
export class SubagentTracker {
  private byId = new Map<string, SubagentInfo>();
  /** Agent tool_use id → task id. */
  private byToolUse = new Map<string, string>();
  /** Steps of a parent tool call that arrived before its task_started. */
  private early = new Map<string, SubagentStep[]>();
  /** Tool calls a subagent made before its task_started told us its task id, by its Agent call. */
  private earlyCalls = new Map<string, string[]>();
  /** The `name` the main thread gave each Agent call, by its tool_use id (SendMessage reaches it by that name). */
  private names = new Map<string, string>();

  constructor(
    private onChange: (s: SubagentInfo) => void,
    private now: () => number = Date.now,
    /** A subagent made the tool call `toolUseId` (the inbox's asker, D4). */
    private onCall?: (toolUseId: string, taskId: string) => void,
  ) {}

  list(): SubagentInfo[] {
    return [...this.byId.values()].map(copy);
  }

  /** Claude Code stopped: nothing it ran is still running. */
  stopAll(): void {
    for (const s of this.byId.values()) {
      if (s.status !== "running") continue;
      this.end(s, "stopped");
      this.onChange(copy(s));
    }
  }

  handle(msg: SDKMessage): void {
    if (msg.type === "system") {
      this.onSystem(msg as SDKMessage & { subtype: string });
      return;
    }
    if (msg.type !== "assistant" && msg.type !== "user") return;
    const parent = (msg as { parent_tool_use_id?: string | null }).parent_tool_use_id;
    const content = (msg as { message?: { content?: unknown } }).message?.content;
    if (!parent) {
      if (msg.type === "user") this.onMainResults(content);
      else this.onMainCalls(content);
    } else if (msg.type === "assistant") this.onSubagentCalls(parent, content, (msg as { agent_id?: string }).agent_id);
    else this.onSubagentResults(parent, content);
  }

  /** A subagent's own tool calls and text, under its Agent call `parent`. */
  private onSubagentCalls(parent: string, content: unknown, agentId: string | undefined): void {
    for (const b of blocks(content)) if (b.type === "tool_use" && b.id) this.noteCall(parent, b.id, agentId);
    for (const b of blocks(content)) {
      if (b.type === "tool_use" && b.id)
        this.addStep(parent, {
          kind: "tool",
          id: b.id,
          name: b.name ?? "tool",
          detail: toolDetail(b.input),
          status: "running",
        });
      else if (b.type === "text" && b.text?.trim())
        this.addStep(parent, { kind: "text", text: cap(b.text.trim(), TEXT_CAP) });
    }
  }

  /** Results of a subagent's tool calls, under its Agent call `parent`. */
  private onSubagentResults(parent: string, content: unknown): void {
    for (const b of blocks(content))
      if (b.type === "tool_result" && b.tool_use_id)
        this.settleStep(parent, b.tool_use_id, b.is_error ? "error" : "done");
  }

  /** Who made a tool call: the message's own `agent_id`, else the task its Agent call started (maybe later). */
  private noteCall(parent: string, toolUseId: string, agentId: string | undefined): void {
    const taskId = agentId || this.byToolUse.get(parent);
    if (taskId) {
      this.onCall?.(toolUseId, taskId);
      return;
    }
    const list = this.earlyCalls.get(parent) ?? [];
    if (list.length < EARLY_CAP) list.push(toolUseId);
    this.earlyCalls.set(parent, list);
  }

  private onSystem(m: SDKMessage & { subtype: string }): void {
    const t = m as unknown as TaskEvent;
    if (!t.task_id) return;
    if (m.subtype === "task_started") {
      this.onTaskStarted(t, t.task_id);
      return;
    }
    const s = this.byId.get(t.task_id);
    if (!s) return;
    if (m.subtype === "task_progress") readUsage(s, t);
    else if (m.subtype === "task_updated") this.onTaskUpdated(s, t);
    else if (m.subtype === "task_notification") {
      readUsage(s, t);
      this.end(s, endStatus(t.status as string) ?? "completed");
    } else return;
    this.onChange(copy(s));
  }

  private onTaskStarted(t: TaskEvent, taskId: string): void {
    if (t.ambient || !isAgentTask(t)) return;
    const s: SubagentInfo = this.byId.get(taskId) ?? {
      id: taskId,
      toolUseId: t.tool_use_id ?? null,
      parentId: null,
      description: "",
      agentType: null,
      prompt: null,
      status: "running",
      background: false,
      startedAt: this.now(),
      endedAt: null,
      tokens: null,
      toolUses: 0,
      summary: null,
      result: null,
      steps: [],
      droppedSteps: 0,
    };
    s.description = String(t.description ?? s.description);
    s.agentType = t.subagent_type ?? s.agentType;
    if (typeof t.prompt === "string") s.prompt = cap(t.prompt, TEXT_CAP);
    s.background = t.is_backgrounded === true;
    s.parentId = typeof t.parent_task_id === "string" ? t.parent_task_id : s.parentId;
    s.status = "running";
    s.endedAt = null;
    this.byId.set(s.id, s);
    if (t.tool_use_id) this.linkAgentCall(s, t.tool_use_id);
    this.onChange(copy(s));
  }

  /** Ties a started task to the Agent call that started it, with what arrived for that call before it. */
  private linkAgentCall(s: SubagentInfo, toolUseId: string): void {
    s.toolUseId = toolUseId;
    const name = this.names.get(toolUseId);
    if (name) s.name = name;
    this.byToolUse.set(toolUseId, s.id);
    for (const st of this.early.get(toolUseId) ?? []) push(s, st);
    this.early.delete(toolUseId);
    for (const call of this.earlyCalls.get(toolUseId) ?? []) this.onCall?.(call, s.id);
    this.earlyCalls.delete(toolUseId);
  }

  private onTaskUpdated(s: SubagentInfo, t: TaskEvent): void {
    const p = (t.patch ?? {}) as { status?: string; description?: string; error?: string; is_backgrounded?: boolean };
    if (typeof p.description === "string") s.description = p.description;
    if (typeof p.is_backgrounded === "boolean") s.background = p.is_backgrounded;
    if (p.error) s.summary = cap(p.error, TEXT_CAP);
    const end = endStatus(p.status);
    if (end) this.end(s, end);
  }

  /** The first end sets the time; a later event for the same end may still correct the status. */
  private end(s: SubagentInfo, status: SubagentStatus): void {
    s.endedAt ??= this.now();
    s.status = status;
    for (const st of s.steps)
      if (st.kind === "tool" && st.status === "running") st.status = status === "completed" ? "done" : "error";
  }

  /** The main thread's Agent calls: the `name` it gave the subagent, kept for task_started (or set now). */
  private onMainCalls(content: unknown): void {
    for (const b of blocks(content)) {
      if (b.type !== "tool_use" || !b.id || (b.name !== "Agent" && b.name !== "Task")) continue;
      const name = (b.input as { name?: unknown } | undefined)?.name;
      if (typeof name !== "string" || !name.trim()) continue;
      this.names.set(b.id, cap(name.trim(), 100));
      const s = this.byId.get(this.byToolUse.get(b.id) ?? "");
      const given = this.names.get(b.id);
      if (s && given && s.name !== given) {
        s.name = given;
        this.onChange(copy(s));
      }
    }
  }

  /** The main thread got an Agent tool's result: a foreground subagent's answer, and its end. */
  private onMainResults(content: unknown): void {
    for (const b of blocks(content)) {
      if (b.type !== "tool_result" || !b.tool_use_id) continue;
      const id = this.byToolUse.get(b.tool_use_id);
      const s = id ? this.byId.get(id) : undefined;
      if (!s || s.background) continue;
      s.result = cap(resultText(b.content).trim(), TEXT_CAP) || null;
      if (s.status === "running") this.end(s, b.is_error ? "failed" : "completed");
      this.onChange(copy(s));
    }
  }

  private addStep(parent: string, step: SubagentStep): void {
    const id = this.byToolUse.get(parent);
    const s = id ? this.byId.get(id) : undefined;
    if (!s) {
      const list = this.early.get(parent) ?? [];
      if (list.length < EARLY_CAP) list.push(step);
      this.early.set(parent, list);
      return;
    }
    push(s, step);
    if (step.kind === "tool") s.toolUses = Math.max(s.toolUses, s.steps.filter((x) => x.kind === "tool").length);
    this.onChange(copy(s));
  }

  private settleStep(parent: string, toolUseId: string, status: "done" | "error"): void {
    const id = this.byToolUse.get(parent);
    const s = id ? this.byId.get(id) : undefined;
    const steps = s?.steps ?? this.early.get(parent) ?? [];
    const step = steps.find((x) => x.kind === "tool" && x.id === toolUseId);
    if (step?.kind !== "tool") return;
    step.status = status;
    if (s) this.onChange(copy(s));
  }
}

/** The fields of the SDK's task_* system messages this tracker reads. */
type TaskEvent = Record<string, unknown> & {
  task_id?: string;
  tool_use_id?: string;
  task_type?: string;
  subagent_type?: string;
  ambient?: boolean;
};

/** task_progress and task_notification carry the same usage and summary fields. */
function readUsage(s: SubagentInfo, t: TaskEvent): void {
  const u = t.usage as { total_tokens?: number; tool_uses?: number } | undefined;
  if (typeof u?.total_tokens === "number") s.tokens = u.total_tokens;
  if (typeof u?.tool_uses === "number") s.toolUses = u.tool_uses;
  if (typeof t.summary === "string" && t.summary) s.summary = cap(t.summary, TEXT_CAP);
}

function push(s: SubagentInfo, step: SubagentStep): void {
  s.steps.push(step);
  if (s.steps.length > SUBAGENT_STEPS) {
    const over = s.steps.length - SUBAGENT_STEPS;
    s.steps.splice(0, over);
    s.droppedSteps += over;
  }
}

function copy(s: SubagentInfo): SubagentInfo {
  return { ...s, steps: s.steps.map((x) => ({ ...x })) };
}
