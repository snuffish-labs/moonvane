import type { PermissionMode, SlashCommandInfo } from "@moonvane/core/protocol";

/**
 * The Claude Code that starts for the session on New session: since when, whether it is ready for a message, and the
 * commands and skills it offers, null until it has listed them.
 */
export type EarlyStart = { cwd: string; since: number; ready: boolean; commands: SlashCommandInfo[] | null };

/** The session it starts for, as New session has it. `blockedServers`: the MCP servers it gets no tools of. */
export type EarlyAsk = {
  cwd: string;
  mode: PermissionMode | null;
  model: string | null;
  blockedServers: readonly string[];
};
