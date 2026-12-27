import type { ContextParts, UsageInfo } from "@moonvane/core/protocol";

/** What Claude Code loads before the first message, in tokens. */
const LOADED: ContextParts["loaded"] = [
  { id: "system_prompt", name: "System prompt", tokens: 3200, about: null },
  { id: "system_tools", name: "System tools", tokens: 11_900, about: null },
  { id: "mcp_tools", name: "MCP tools", tokens: 4100, about: "github, figma" },
  { id: "custom_agents", name: "Custom agents", tokens: 1300, about: "6" },
  { id: "memory_files", name: "Memory files", tokens: 2900, about: "2" },
  { id: "skills", name: "Skills", tokens: 5200, about: "42" },
];
const LOADED_TOKENS = 28_600;

/** A context of `tokens` in a window of a million, with what fills it. */
export function contextOf(tokens: number, autoCompact = 800_000): NonNullable<UsageInfo["context"]> {
  const talk = Math.max(0, tokens - LOADED_TOKENS);
  const share = (percent: number) => Math.round((talk * percent) / 100);
  return {
    ...{ tokens, max: 1_000_000, percent: tokens / 10_000, autoCompact },
    parts: {
      loaded: LOADED.map((p) => ({ ...p, tokens: Math.round(p.tokens * Math.min(1, tokens / LOADED_TOKENS)) })),
      conversation: {
        ...{ tokens: talk, claude: share(22), yours: share(3), results: share(63) },
        tools: [
          { name: "Bash", tokens: share(18) },
          { name: "Read", tokens: share(35) },
          { name: "Grep", tokens: share(6) },
          { name: "mcp__github__get_file", tokens: share(3) },
          { name: "Glob", tokens: share(1) },
        ],
      },
    },
  };
}
