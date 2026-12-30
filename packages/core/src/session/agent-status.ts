import type { UsageUpdate } from "../agent/agent.js";
import {
  EMPTY_USAGE,
  type McpServerInfo,
  type SlashCommandInfo,
  type SubagentInfo,
  type UsageInfo,
} from "../protocol.js";
import type { ModelWindows } from "./model-windows.js";

export type AuthState = "starting" | "subscription" | "failed";

export type AgentStatusMsg =
  | { type: "auth"; auth: AuthState; error?: string }
  | { type: "project-settings"; loaded: boolean }
  | { type: "subagent"; subagent: SubagentInfo }
  | { type: "commands"; commands: SlashCommandInfo[] }
  | { type: "mcp-servers"; servers: McpServerInfo[] }
  | { type: "usage"; usage: UsageInfo };

export type AgentStatusHello = {
  auth: AuthState;
  authError?: string;
  projectSettings: boolean | null;
  usage: UsageInfo;
  commands: SlashCommandInfo[];
  /** Null until Claude Code says which there are. */
  mcpServers: McpServerInfo[] | null;
  subagents: SubagentInfo[];
};

/** What the agent reports about the session (sign-in, usage, commands, subagents); reset per session. */
export class AgentStatus {
  auth: AuthState = "starting";
  /** Whether the session loads the folder's project settings; null until that is decided (a trust card may ask). */
  private projectSettings: boolean | null = null;
  /** Why Claude Code did not start; set only with auth "failed". */
  private authError: string | undefined;
  usage: UsageInfo = EMPTY_USAGE;
  private commands: SlashCommandInfo[] = [];
  mcpServers: McpServerInfo[] | null = null;
  /** This session's subagents by task id, in start order. */
  private subagents = new Map<string, SubagentInfo>();

  constructor(
    private broadcast: (msg: AgentStatusMsg) => void,
    private windows?: ModelWindows,
  ) {}

  /** The hello's share. */
  hello(): AgentStatusHello {
    return {
      auth: this.auth,
      ...(this.authError ? { authError: this.authError } : {}),
      projectSettings: this.projectSettings,
      usage: this.usage,
      commands: this.commands,
      mcpServers: this.mcpServers,
      subagents: this.allSubagents(),
    };
  }

  /** `error` is kept only with "failed": the connecting overlay shows it. */
  setAuth(auth: AuthState, error?: string): void {
    this.auth = auth;
    this.authError = auth === "failed" ? error : undefined;
    this.broadcast({ type: "auth", auth, ...(this.authError ? { error: this.authError } : {}) });
  }

  /** The start's settings step is done: every tab's starting state ticks it. */
  setProjectSettings(loaded: boolean): void {
    this.projectSettings = loaded;
    this.broadcast({ type: "project-settings", loaded });
  }

  /** A subagent started or changed: every tab gets the new entry. */
  updateSubagent(subagent: SubagentInfo): void {
    this.subagents.set(subagent.id, subagent);
    this.broadcast({ type: "subagent", subagent });
  }

  allSubagents(): SubagentInfo[] {
    return [...this.subagents.values()];
  }

  subagent(id: string): SubagentInfo | undefined {
    return this.subagents.get(id);
  }

  setCommands(commands: SlashCommandInfo[]): void {
    this.commands = commands;
    this.broadcast({ type: "commands", commands });
  }

  setMcpServers(servers: McpServerInfo[]): void {
    this.mcpServers = servers;
    this.broadcast({ type: "mcp-servers", servers });
  }

  /** An early reading in the window that a Claude Code before this one had: after a rewind, or before a restart. */
  private inWindow({ fields, early }: UsageUpdate): UsageUpdate["fields"] {
    const now = fields?.context;
    const model = fields?.model ?? this.usage.model;
    if (!now || !model) return fields;
    if (!early) {
      this.windows?.keep(model, now);
      return fields;
    }
    const window = (model === this.usage.model && this.usage.context) || this.windows?.of(model);
    if (!window) return fields;
    const { max, autoCompact } = window;
    return { ...fields, context: { ...now, max, autoCompact, percent: (now.tokens / max) * 100 } };
  }

  /** Merges a usage reading from the agent and sends the whole meter to every tab. */
  updateUsage(update: UsageUpdate): void {
    const u = this.usage;
    const rl = update.rateLimit;
    const rateLimits = rl ? [...u.rateLimits.filter((r) => r.window !== rl.window), rl] : u.rateLimits;
    this.usage = { ...u, ...this.inWindow(update), rateLimits };
    this.broadcast({ type: "usage", usage: this.usage });
  }
}
