// Claude Code `SessionProvider` wrapper around the existing Claude Agent SDK `Agent` (plan MP3).

import type { Options } from "@anthropic-ai/claude-agent-sdk";
import { Agent, type AgentEvents } from "../agent/agent.js";
import type { ClaudeFeature } from "../claude-code/feature.js";
import { asClaudeCanUseTool } from "../claude-code/permissions.js";
import { CLAUDE_CAPABILITIES } from "../protocol.js";
import type { ProviderLaunchConfig, ProviderSessionAgent, SessionProvider } from "./provider.js";

export type ClaudeProviderDeps = {
  claudePath: string;
  env: Record<string, string | undefined>;
  /** Claude-Code-only lifecycle hooks (PreToolUse, PreCompact, PostCompact, ask-rules refresh). */
  hooks?: Options["hooks"];
};

/** Creates a `SessionProvider` backed by the Claude Agent SDK `Agent`. */
export function createClaudeProvider(deps: ClaudeProviderDeps): SessionProvider {
  return {
    id: "claude",
    capabilities: CLAUDE_CAPABILITIES,
    createAgent(config: ProviderLaunchConfig, events: AgentEvents): ProviderSessionAgent {
      const feature: ClaudeFeature | null = config.feature
        ? { ...config.feature, ...(deps.hooks ? { hooks: deps.hooks } : {}) }
        : null;
      const agent = new Agent(
        {
          claudePath: deps.claudePath,
          env: deps.env,
          cwd: config.cwd,
          forkOf: config.forkOf,
          ...(config.resumeAt !== undefined && { resumeAt: config.resumeAt }),
          ...(config.resume !== undefined && { resume: config.resume }),
          ...(config.title !== undefined && { title: config.title }),
          trusted: config.trusted,
          readOnly: config.readOnly,
          coordinator: config.coordinator,
          ...(config.permissionMode !== undefined && { permissionMode: config.permissionMode }),
          ...(config.model !== undefined && { model: config.model }),
          ...(config.effort !== undefined && { effort: config.effort }),
          canUseTool: asClaudeCanUseTool(config.cards),
          ...(config.subagents !== undefined && { subagents: config.subagents }),
          threadId: config.threadId,
          ...(config.disallowedTools !== undefined && { disallowedTools: config.disallowedTools }),
          feature,
        },
        events,
      );
      return Object.assign(agent, {
        setFolders: (folders: readonly string[]) => agent.control.setFolders(folders),
      });
    },
  };
}
