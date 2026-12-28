import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { isServer } from "./server-command.js";

/** Ended tasks kept, the newest; a running one always is. */
const ENDED_KEPT = 20;
/** Characters kept of a description or a summary. */
const TEXT_CAP = 300;

export type BackgroundTask = {
  id: string;
  /** `shell`, `agent` or `workflow`; another kind has the name Claude Code gives it. */
  kind: string;
  description: string;
  status: "running" | "paused" | "completed" | "failed" | "stopped";
  /** ISO times; `endedAt` is null until it ends. */
  startedAt: string;
  endedAt: string | null;
  /** How it ended, or its latest progress, in Claude Code's words. */
  summary: string | null;
  /** A shell command that runs until it is stopped, such as a dev server. */
  server?: true;
};

type Status = BackgroundTask["status"];

/** `background` is false while a call waits for the task; `listed` once Claude Code's own list had it. */
type Tracked = BackgroundTask & { run: string; background: boolean; listed: boolean };

/** The fields read from the SDK's task_* messages and from an entry of its `background_tasks_changed`. */
type TaskEvent = {
  task_id?: string;
  run_id?: string;
  tool_use_id?: string;
  task_type?: string;
  description?: string;
  ambient?: boolean;
  is_backgrounded?: boolean;
  status?: string;
  summary?: string;
  patch?: { status?: string; description?: string; error?: string; is_backgrounded?: boolean };
};

const STATUS: Record<string, Status> = {
  pending: "running",
  running: "running",
  paused: "paused",
  completed: "completed",
  failed: "failed",
  stopped: "stopped",
  killed: "stopped",
};

const isLive = (status: Status) => status === "running" || status === "paused";

const cap = (s: string) => (s.length > TEXT_CAP ? `${s.slice(0, TEXT_CAP)}…` : s);

function kindOf(type: string | undefined): string {
  if (type === "local_bash") return "shell";
  if (type === "local_workflow") return "workflow";
  if (type?.endsWith("_agent")) return "agent";
  return type ?? "task";
}

/**
 * Follows what runs beside the session's turns, from the SDK stream: shell commands, subagents, workflows and
 * monitors. It starts and stops nothing. `onChange` gets the whole list, oldest first.
 */
export class BackgroundTaskTracker {
  private byId = new Map<string, Tracked>();
  /** The shell commands Claude called, by the call, until each has started: a task says only what Claude calls it. */
  private calls = new Map<string, string>();

  constructor(
    private onChange: (tasks: BackgroundTask[]) => void,
    private now: () => number = Date.now,
  ) {}

  handle(msg: SDKMessage): void {
    if (msg.type === "assistant") this.onCalls(msg.message.content);
    if (msg.type === "result") this.calls.clear();
    if (msg.type !== "system") return;
    if (msg.subtype === "background_tasks_changed") this.onList(msg.tasks);
    else if (msg.subtype === "task_started") this.onStarted(msg);
    else if (msg.subtype === "task_updated" || msg.subtype === "task_progress" || msg.subtype === "task_notification")
      this.onEvent(msg);
    else return;
    this.changed();
  }

  /** Claude Code stopped: nothing it ran is still running. */
  stopAll(): void {
    for (const t of this.byId.values()) this.setStatus(t, "stopped");
    this.changed();
  }

  private onCalls(content: Extract<SDKMessage, { type: "assistant" }>["message"]["content"]): void {
    for (const part of content) {
      if (part.type !== "tool_use" || part.name !== "Bash") continue;
      const { command } = part.input as { command?: unknown };
      if (typeof command === "string") this.calls.set(part.id, command);
    }
  }

  private changed(): void {
    const all = [...this.byId.values()];
    for (const t of all) if (!t.background && !isLive(t.status)) this.byId.delete(t.id);
    const ended = all
      .filter((t) => t.background && !isLive(t.status))
      .sort((a, b) => (a.endedAt ?? "").localeCompare(b.endedAt ?? ""));
    for (const t of ended.slice(0, -ENDED_KEPT)) this.byId.delete(t.id);
    const shown = [...this.byId.values()].filter((t) => t.background);
    this.onChange(shown.map(({ run: _run, background: _background, listed: _listed, ...task }) => task));
  }

  private onStarted(e: TaskEvent): void {
    if (!e.task_id || e.ambient) return;
    const before = this.byId.get(e.task_id);
    const run = e.run_id ?? "";
    // Run ids sort in the order the runs opened. Without them, a start after the end is a new run.
    const again = before && (run > before.run || (run === "" && !isLive(before.status)));
    const t = before && !again ? before : this.add(e.task_id, e);
    if (t.status === "paused") this.setStatus(t, "running");
    t.kind = kindOf(e.task_type);
    if (e.description) t.description = cap(e.description);
    if (e.is_backgrounded) t.background = true;
    const command = this.calls.get(e.tool_use_id ?? "");
    if (command !== undefined && isServer(command)) t.server = true;
  }

  private add(id: string, e: TaskEvent): Tracked {
    const t: Tracked = {
      id,
      kind: kindOf(e.task_type),
      description: cap(e.description ?? ""),
      status: "running",
      startedAt: new Date(this.now()).toISOString(),
      endedAt: null,
      summary: null,
      run: e.run_id ?? "",
      background: false,
      listed: false,
    };
    // A new run goes last, where the newest are.
    this.byId.delete(id);
    this.byId.set(id, t);
    return t;
  }

  private onEvent(e: TaskEvent): void {
    const t = this.byId.get(e.task_id ?? "");
    if (!t || (e.run_id ?? "") !== t.run) return;
    const { status, description, error, is_backgrounded } = e.patch ?? {};
    if (description) t.description = cap(description);
    if (is_backgrounded !== undefined) t.background = is_backgrounded;
    const summary = error || e.summary;
    if (summary) t.summary = cap(summary);
    const next = STATUS[status ?? e.status ?? ""];
    if (next) this.setStatus(t, next);
  }

  /** The first end sets the time; a later message about the same end may still correct how it ended. */
  private setStatus(t: Tracked, status: Status): void {
    if (!isLive(t.status) && (isLive(status) || status === "stopped")) return;
    // A task that goes on after a pause may not be back in the list yet.
    if (t.status !== status) t.listed = false;
    t.status = status;
    if (!isLive(status)) t.endedAt ??= new Date(this.now()).toISOString();
  }

  /** Every task that runs in the background now. One can leave it without a message of its own that it ended. */
  private onList(entries: readonly TaskEvent[]): void {
    const live = new Set<string>();
    for (const e of entries) {
      if (!e.task_id) continue;
      if (e.ambient) {
        // It still runs, but isn't activity any more.
        this.byId.delete(e.task_id);
        continue;
      }
      live.add(e.task_id);
      const before = this.byId.get(e.task_id);
      const t = before && (e.run_id ?? "") <= before.run ? before : this.add(e.task_id, e);
      t.background = true;
      t.listed = true;
    }
    for (const t of this.byId.values()) {
      // A task just started may not be in the list yet, and a paused one leaves it.
      if (t.listed && t.status === "running" && !live.has(t.id)) this.setStatus(t, "stopped");
    }
  }
}
