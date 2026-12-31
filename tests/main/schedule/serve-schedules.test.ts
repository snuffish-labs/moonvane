import { expect, it, vi } from "vitest";
import { serveSchedules } from "../../../src/main/schedule/serve-schedules.js";
import type { ScheduleAsk, TrustAsk } from "../../../src/shared/schedule.js";

const ASK = {
  ...{ message: "Read new crash reports", folder: "/work/shop", folders: [], mode: null, model: null },
  ...{ worktree: false, when: { days: [1], time: "08:00" } },
};

it("schedules what the page asks for once it is checked, and after what was kept is read", async () => {
  let read = () => {};
  let asks: TrustAsk | null = null;
  const calls: unknown[] = [];
  const handlers = new Map<string, (arg: unknown) => unknown>();
  serveSchedules({
    handle: (channel, fn) => void handlers.set(channel, fn),
    scheduler: {
      load: () => new Promise<void>((resolve) => (read = resolve)),
      all: () => ({ list: [] }),
      add: async (ask) => void calls.push(["add", ask]),
      remove: async (id) => void calls.push(["remove", id]),
      run: async (id) => void calls.push(["run", id]),
    },
    trust: ({ trusted }) => (trusted === undefined && asks ? asks : null),
    check: vi.fn(async (ask: ScheduleAsk) => ({ ...ask, mode: "plan" as const })),
  });
  const ask = async (channel: string, arg?: unknown) => handlers.get(channel)?.(arg);
  const added = ask("schedules:add", ASK);
  await Promise.resolve();
  // A list that is read later would take its place.
  expect(calls).toEqual([]);
  read();
  await added;
  expect(await ask("schedules:list")).toEqual({ list: [] });
  await ask("schedules:run", "a");
  await ask("schedules:remove", "a");
  expect(calls).toEqual([
    ["add", { ...ASK, mode: "plan" }],
    ["run", "a"],
    ["remove", "a"],
  ]);
  // Nothing is scheduled until the folder's settings were asked about.
  asks = { hooks: 1, mcpServers: 0, files: 1, unreadable: 0, fingerprint: "f1" };
  calls.length = 0;
  expect(await ask("schedules:add", ASK)).toEqual(asks);
  expect(calls).toEqual([]);
  expect(await ask("schedules:add", { ...ASK, trusted: "f1" })).toBeNull();
  expect(calls).toEqual([["add", { ...ASK, trusted: "f1", mode: "plan" }]]);
  await expect(ask("schedules:add", { ...ASK, message: " " })).rejects.toThrow("needs a message");
  await expect(ask("schedules:run", 1)).rejects.toThrow("by its id");
});
