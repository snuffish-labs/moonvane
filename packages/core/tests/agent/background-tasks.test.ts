import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { type BackgroundTask, BackgroundTaskTracker } from "../../src/agent/background-tasks.js";

function tracker() {
  let now = Date.parse("2026-12-21T10:00:00Z");
  let last: BackgroundTask[] = [];
  const tr = new BackgroundTaskTracker(
    (tasks) => {
      last = tasks;
    },
    () => now,
  );
  const send = (subtype: string, m: Record<string, unknown>) =>
    tr.handle({ type: "system", subtype, ...m } as unknown as SDKMessage);
  const shell = { task_id: "t1", task_type: "local_bash", description: "Run the tests" };
  return {
    tr,
    send,
    shell,
    start: (m: Record<string, unknown> = {}) => send("task_started", { ...shell, is_backgrounded: true, ...m }),
    list: (...tasks: Record<string, unknown>[]) => send("background_tasks_changed", { tasks }),
    later: () => {
      now += 60_000;
    },
    tasks: () => last,
    statuses: () => last.map((t) => `${t.id}:${t.status}`),
  };
}

describe("BackgroundTaskTracker", () => {
  it("follows a task from its start to its end", () => {
    const { start, send, later, tasks } = tracker();
    start();
    const running = {
      id: "t1",
      kind: "shell",
      description: "Run the tests",
      status: "running",
      startedAt: "2026-12-21T10:00:00.000Z",
      endedAt: null,
      summary: null,
    };
    expect(tasks()).toEqual([running]);
    later();
    send("task_updated", { task_id: "t1", patch: { status: "failed" } });
    later();
    send("task_notification", { task_id: "t1", status: "failed", summary: "Exit code 1" });
    expect(tasks()).toEqual([
      { ...running, status: "failed", endedAt: "2026-12-21T10:01:00.000Z", summary: "Exit code 1" },
    ]);
  });

  it("knows a server by the command of the call that started it", () => {
    const { tr, start, tasks } = tracker();
    const input = { command: "npm run dev", description: "Start the dev server", run_in_background: true };
    const content = [{ type: "tool_use", id: "call", name: "Bash", input }];
    tr.handle({ type: "assistant", message: { content } } as unknown as SDKMessage);
    start({ tool_use_id: "call" });
    start({ task_id: "t2", tool_use_id: "other" });
    expect(tasks().map((t) => t.server)).toEqual([true, undefined]);
  });

  it("leaves out what a turn waits for until it moves to the background, and what isn't activity", () => {
    const { start, send, statuses } = tracker();
    start({ is_backgrounded: false });
    start({ task_id: "t2", is_backgrounded: false });
    start({ task_id: "t3", ambient: true });
    expect(statuses()).toEqual([]);
    send("task_updated", { task_id: "t1", patch: { is_backgrounded: true } });
    send("task_notification", { task_id: "t2", status: "completed", summary: "" });
    expect(statuses()).toEqual(["t1:running"]);
  });

  it("takes Claude Code's list over missed messages, but doesn't end a task the list never had", () => {
    const { start, list, shell, statuses } = tracker();
    list({ ...shell, task_id: "a" }, { ...shell, task_id: "b" }, { ...shell, task_id: "c", ambient: true });
    expect(statuses()).toEqual(["a:running", "b:running"]);
    start({ task_id: "new" });
    list({ ...shell, task_id: "a" });
    expect(statuses()).toEqual(["a:running", "b:stopped", "new:running"]);
    list({ ...shell, task_id: "a", ambient: true });
    expect(statuses()).toEqual(["b:stopped", "new:running"]);
  });

  it("doesn't bring back an ended task that is still in the list, and keeps a paused one", () => {
    const { list, send, shell, statuses } = tracker();
    const two = { ...shell, task_id: "t2" };
    list(shell, two);
    send("task_notification", { task_id: "t1", status: "completed", summary: "Done" });
    send("task_updated", { task_id: "t2", patch: { status: "paused" } });
    list(shell, two);
    list();
    expect(statuses()).toEqual(["t1:completed", "t2:paused"]);
    send("task_updated", { task_id: "t2", patch: { status: "running" } });
    list();
    expect(statuses()).toEqual(["t1:completed", "t2:running"]);
  });

  it("shows a resumed task as a new run, and ignores late messages of the old one", () => {
    const { start, send, later, tasks } = tracker();
    start({ run_id: "r1" });
    send("task_notification", { task_id: "t1", run_id: "r1", status: "failed", summary: "Broke" });
    later();
    start({ run_id: "r2" });
    send("task_notification", { task_id: "t1", run_id: "r1", status: "failed", summary: "Broke" });
    expect(tasks()).toMatchObject([
      { status: "running", startedAt: "2026-12-21T10:01:00.000Z", endedAt: null, summary: null },
    ]);
  });

  it("keeps every running task and the last 20 that ended, and stops them all with Claude Code", () => {
    const { tr, start, send, later, statuses } = tracker();
    start({ task_id: "long" });
    for (let i = 1; i <= 25; i++) {
      start({ task_id: `e${i}` });
      send("task_notification", { task_id: `e${i}`, status: "completed", summary: "" });
    }
    expect(statuses()).toHaveLength(21);
    expect(statuses().slice(0, 2)).toEqual(["long:running", "e6:completed"]);
    later();
    send("task_notification", { task_id: "long", status: "failed", summary: "Exit code 1" });
    expect(statuses()).toHaveLength(20);
    expect(statuses().slice(0, 2)).toEqual(["long:failed", "e7:completed"]);
    start({ task_id: "last" });
    tr.stopAll();
    expect(statuses().filter((s) => s.endsWith("stopped"))).toEqual(["last:stopped"]);
  });
});
