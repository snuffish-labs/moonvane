import type { ChildProcess } from "node:child_process";
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { currentSessionContext } from "./lifecycle.js";

/**
 * Tells the pid of each Claude Code this session starts. The Agent SDK starts it by itself and says nothing of it, but
 * Node tells of every process it starts, and does so in the async context of the session that asked. Returns what ends it.
 */
export function followClaudeCode(claude: string, tell: (pid: number) => void): () => void {
  const session = currentSessionContext();
  const onStart = (message: unknown) => {
    // Other sessions start theirs in the same process.
    const from = currentSessionContext();
    if (!from || (from !== session && from !== session?.outer)) return;
    const { process: child } = message as { process: ChildProcess };
    child.once("spawn", () => {
      if (child.pid !== undefined && child.spawnargs.includes(claude)) tell(child.pid);
    });
  };
  subscribe("child_process", onStart);
  return () => unsubscribe("child_process", onStart);
}
