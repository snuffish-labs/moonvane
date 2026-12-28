// What a session started that runs on once its turn is over, in words for its row, its chat and a phone (board CO-still-runs).

import type { RunningTask } from "@moonvane/core/protocol";

/** What Claude goes on after once it ends: not a server, which runs until it is stopped. */
export const awaited = (tasks: readonly RunningTask[] = []): RunningTask[] => tasks.filter((t) => !t.server);

/** Of those, what isn't a subagent: a shell, a workflow or a monitor. */
export const commandsIn = (tasks: readonly RunningTask[] | undefined) =>
  awaited(tasks).filter((t) => t.kind !== "agent");

export const subagentWords = (agents: number) => (agents === 1 ? "1 subagent works" : `${agents} subagents work`);

/** "Run the full tests" for one, else "1 subagent works, 2 commands run". */
export function tasksWords(tasks: readonly RunningTask[]): string {
  if (tasks.length === 1 && tasks[0]?.description) return tasks[0].description;
  const commands = commandsIn(tasks).length;
  const agents = tasks.length - commands;
  return [
    ...(agents > 0 ? [subagentWords(agents)] : []),
    ...(commands > 0 ? [commands === 1 ? "1 command runs" : `${commands} commands run`] : []),
  ].join(", ");
}

export const startedFirst = (tasks: readonly { startedAt: number }[]) => Math.min(...tasks.map((t) => t.startedAt));
