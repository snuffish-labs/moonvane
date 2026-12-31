// The scheduled sessions' IPC (plan LD9): the page lists them, and only what it asks for is ever scheduled.

import type { ScheduleAsk, TrustAsk } from "../../shared/schedule.js";
import { askOf, type Scheduler } from "./schedules.js";

const idOf = (id: unknown): string => {
  if (typeof id !== "string") throw new Error("A schedule is named by its id");
  return id;
};

export function serveSchedules(deps: {
  handle: (channel: string, fn: (arg: unknown) => unknown) => void;
  scheduler: Pick<Scheduler, "load" | "all" | "add" | "remove" | "run">;
  /** The same with its folders checked and its mode named. */
  check: (ask: ScheduleAsk) => Promise<Parameters<Scheduler["add"]>[0]>;
  /** What to ask of the folder's settings first; null for nothing. */
  trust: (ask: ScheduleAsk) => TrustAsk | null;
}): { loaded: Promise<void> } {
  const { handle, scheduler, check, trust } = deps;
  const loaded = scheduler.load();
  handle("schedules:list", () => loaded.then(() => scheduler.all()));
  handle("schedules:add", async (ask) => {
    await loaded;
    const checked = await check(askOf(ask));
    const asks = trust(checked);
    if (!asks) await scheduler.add(checked);
    return asks;
  });
  handle("schedules:remove", (id) => loaded.then(() => scheduler.remove(idOf(id))));
  handle("schedules:run", (id) => loaded.then(() => scheduler.run(idOf(id))));
  return { loaded };
}
