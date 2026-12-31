import type { PermissionMode } from "@moonvane/core/protocol";

/** The Claude Code that starts for the session on New session: since when, and whether it is ready for a message. */
export type EarlyStart = { cwd: string; since: number; ready: boolean };

/** The session it starts for, as New session has it. `blockedServers`: the MCP servers it gets no tools of. */
export type EarlyAsk = {
  cwd: string;
  mode: PermissionMode | null;
  model: string | null;
  blockedServers: readonly string[];
};
