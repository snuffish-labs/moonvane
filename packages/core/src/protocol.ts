// The shapes the core shares with a page: cards, subagents and transcript messages. No runtime imports, so a browser bundle and its
// typecheck can use it (`@kladler/core/protocol`).

export type QuestionOption = { label: string; description: string; preview?: string };
export type Question = { question: string; header: string; multiSelect: boolean; options: QuestionOption[] };

export type ApprovalCard = {
  id: string;
  kind: "approval";
  tool: string;
  /** Command, path or short input summary shown in the black box. */
  detail: string;
  /** Rule "Always" would add for this session, e.g. `Bash(npm test)`; null when the CLI offered none. */
  rule: string | null;
};
export type QuestionCard = { id: string; kind: "question"; questions: Question[] };
export type TrustCard = { id: string; kind: "trust"; cwd: string };
export type Card = ApprovalCard | QuestionCard | TrustCard;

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

/** A pasted image: base64 bytes, no data: prefix. */
export type ImageInput = { mimeType: string; data: string };

/** Metadata flag on the system messages that carry a notice ("Stopped.", token rejected, ...). */
export const NOTICE_FLAG = "vcNotice";
/** Metadata flag on the system message that carries a `! <cmd>` result (a BashResult under the flag). */
export const BASH_FLAG = "vcBash";
export type BashResult = { command: string; output: string; exitCode: number | null; timedOut: boolean };
