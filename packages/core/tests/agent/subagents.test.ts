import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { SubagentTracker } from "../../src/agent/subagents.js";
import { SUBAGENT_STEPS, type SubagentInfo } from "../../src/protocol.js";

const msg = (m: Record<string, unknown>) => m as unknown as SDKMessage;
const started = (over: Record<string, unknown> = {}) =>
  msg({
    type: "system",
    subtype: "task_started",
    task_id: "t1",
    tool_use_id: "toolu_a",
    description: "Find auth",
    subagent_type: "Explore",
    prompt: "Look for login code",
    ...over,
  });
const sub = (type: "assistant" | "user", content: unknown[], parent = "toolu_a") =>
  msg({ type, parent_tool_use_id: parent, message: { role: type, content } });
const toolUse = (id: string, name: string, input: unknown) => ({ type: "tool_use", id, name, input });

function tracker() {
  let t = 1000;
  const changes: SubagentInfo[] = [];
  const tr = new SubagentTracker(
    (s) => changes.push(s),
    () => t,
  );
  return { tr, changes, tick: (ms: number) => (t += ms), last: () => changes.at(-1)! };
}

describe("server/agent/subagents.ts SubagentTracker", () => {
  it("task_started adds a running subagent with its type, description and prompt", () => {
    const { tr, last } = tracker();
    tr.handle(started());
    expect(last()).toMatchObject({
      id: "t1",
      toolUseId: "toolu_a",
      agentType: "Explore",
      description: "Find auth",
      prompt: "Look for login code",
      status: "running",
      startedAt: 1000,
      endedAt: null,
      steps: [],
    });
  });

  it("takes the name from the Agent call, also when a subagent made it", () => {
    const { tr, last } = tracker();
    tr.handle(started());
    tr.handle(sub("assistant", [toolUse("toolu_n", "Agent", { name: "api", prompt: "Move the API" })]));
    tr.handle(started({ task_id: "t2", tool_use_id: "toolu_n", parent_task_id: "t1" }));
    expect(last()).toMatchObject({ id: "t2", parentId: "t1", name: "api" });
  });

  it("goes on with the steps and the call of an agent from before a restart, when Claude resumes it", () => {
    const { tr, last } = tracker();
    tr.handle(started());
    tr.handle(sub("assistant", [toolUse("r1", "Read", { file_path: "a.ts" })]));
    tr.handle(msg({ type: "system", subtype: "task_notification", task_id: "t1", status: "completed" }));
    const before = { ...last(), startedAt: 1000, endedAt: 5000 };
    const after = new SubagentTracker(
      () => undefined,
      () => 900_000,
      undefined,
      [before],
    );
    after.handle(sub("assistant", [toolUse("r0", "Read", { file_path: "0.ts" })]));
    after.handle(started({ tool_use_id: "toolu_b" }));
    after.handle(sub("assistant", [toolUse("r2", "Read", { file_path: "b.ts" })], "toolu_b"));
    expect(after.list()).toMatchObject([
      { id: "t1", toolUseId: "toolu_a", status: "running", steps: [{ id: "r1" }, { id: "r0" }, { id: "r2" }] },
    ]);
    // It worked for four seconds; the time since doesn't count.
    expect(after.list()[0]?.startedAt).toBe(896_000);
  });

  it("keeps the call that started an agent when another call resumes it", () => {
    const { tr, last } = tracker();
    tr.handle(started());
    tr.handle(msg({ type: "system", subtype: "task_notification", task_id: "t1", status: "completed" }));
    tr.handle(started({ tool_use_id: "toolu_resume" }));
    expect(last()).toMatchObject({ id: "t1", toolUseId: "toolu_a", status: "running" });
  });

  it("ignores shell tasks, ambient tasks and task events for unknown ids", () => {
    const { tr, changes } = tracker();
    tr.handle(
      msg({ type: "system", subtype: "task_started", task_id: "b1", task_type: "local_bash", description: "npm test" }),
    );
    tr.handle(started({ task_id: "w1", ambient: true }));
    tr.handle(
      msg({
        type: "system",
        subtype: "task_progress",
        task_id: "nope",
        usage: { total_tokens: 1, tool_uses: 1, duration_ms: 1 },
      }),
    );
    expect(changes).toHaveLength(0);
    expect(tr.list()).toHaveLength(0);
  });

  it("subagent tool calls and text become steps; results settle the call", () => {
    const { tr, last } = tracker();
    tr.handle(started());
    tr.handle(
      sub("assistant", [{ type: "text", text: "  Looking  " }, toolUse("toolu_r", "Read", { file_path: "/src/a.ts" })]),
    );
    expect(last().steps).toEqual([
      { kind: "text", text: "Looking" },
      { kind: "tool", id: "toolu_r", name: "Read", detail: "/src/a.ts", status: "running" },
    ]);
    tr.handle(sub("user", [{ type: "tool_result", tool_use_id: "toolu_r", is_error: true }]));
    expect(last().steps[1]).toMatchObject({ status: "error" });
    expect(last().toolUses).toBe(1);
  });

  it("keeps steps that arrive before task_started and adds them when it does", () => {
    const { tr, changes, last } = tracker();
    tr.handle(sub("assistant", [toolUse("toolu_g", "Grep", { pattern: "login" })]));
    expect(changes).toHaveLength(0);
    tr.handle(started());
    expect(last().steps).toEqual([{ kind: "tool", id: "toolu_g", name: "Grep", detail: "login", status: "running" }]);
  });

  it("progress sets tokens and tool count; a notification ends it with its summary", () => {
    const { tr, tick, last } = tracker();
    tr.handle(started({ is_backgrounded: true }));
    tr.handle(sub("assistant", [toolUse("toolu_r", "Read", { file_path: "/x" })]));
    tr.handle(
      msg({
        type: "system",
        subtype: "task_progress",
        task_id: "t1",
        description: "Find auth",
        usage: { total_tokens: 1200, tool_uses: 4, duration_ms: 9 },
      }),
    );
    expect(last()).toMatchObject({ tokens: 1200, toolUses: 4, background: true });
    tick(5000);
    tr.handle(
      msg({
        type: "system",
        subtype: "task_notification",
        task_id: "t1",
        status: "completed",
        summary: "Found it in auth.ts",
        output_file: "",
      }),
    );
    expect(last()).toMatchObject({ status: "completed", endedAt: 6000, summary: "Found it in auth.ts" });
    expect(last().steps[0]).toMatchObject({ status: "done" });
  });

  it("task_updated ends it: failed with the error, killed as stopped", () => {
    const { tr, last } = tracker();
    tr.handle(started());
    tr.handle(
      msg({ type: "system", subtype: "task_updated", task_id: "t1", patch: { status: "failed", error: "boom" } }),
    );
    expect(last()).toMatchObject({ status: "failed", summary: "boom" });
    tr.handle(started({ task_id: "t2", tool_use_id: "toolu_b" }));
    tr.handle(msg({ type: "system", subtype: "task_updated", task_id: "t2", patch: { status: "killed" } }));
    expect(last()).toMatchObject({ id: "t2", status: "stopped" });
  });

  it("a foreground subagent's Agent tool result on the main thread is its result and its end", () => {
    const { tr, last } = tracker();
    tr.handle(started());
    tr.handle(
      msg({
        type: "user",
        parent_tool_use_id: null,
        message: {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: "toolu_a",
              content: [{ type: "text", text: "Auth lives in src/auth." }],
            },
          ],
        },
      }),
    );
    expect(last()).toMatchObject({ status: "completed", result: "Auth lives in src/auth." });
  });

  it("a background subagent's placeholder result does not end it", () => {
    const { tr, last } = tracker();
    tr.handle(started({ is_backgrounded: true }));
    tr.handle(
      msg({
        type: "user",
        parent_tool_use_id: null,
        message: {
          role: "user",
          content: [{ type: "tool_result", tool_use_id: "toolu_a", content: "Running in the background" }],
        },
      }),
    );
    expect(last()).toMatchObject({ status: "running", result: null });
  });

  it("stopAll marks running subagents stopped and leaves ended ones", () => {
    const { tr, changes } = tracker();
    tr.handle(started());
    tr.handle(started({ task_id: "t2", tool_use_id: "toolu_b" }));
    tr.handle(
      msg({
        type: "system",
        subtype: "task_notification",
        task_id: "t2",
        status: "completed",
        summary: "",
        output_file: "",
      }),
    );
    const before = changes.length;
    tr.stopAll();
    expect(changes.slice(before).map((s) => [s.id, s.status])).toEqual([["t1", "stopped"]]);
  });

  it("keeps the newest SUBAGENT_STEPS steps and counts the dropped ones", () => {
    const { tr, last } = tracker();
    tr.handle(started());
    for (let i = 0; i < SUBAGENT_STEPS + 5; i++)
      tr.handle(sub("assistant", [toolUse(`toolu_${i}`, "Read", { file_path: `/f${i}` })]));
    expect(last().steps).toHaveLength(SUBAGENT_STEPS);
    expect(last().droppedSteps).toBe(5);
    expect(last().steps[0]).toMatchObject({ id: "toolu_5" });
  });

  it("hands out copies: a later change does not alter an earlier entry", () => {
    const { tr, changes } = tracker();
    tr.handle(started());
    tr.handle(sub("assistant", [toolUse("toolu_r", "Read", { file_path: "/x" })]));
    tr.handle(sub("user", [{ type: "tool_result", tool_use_id: "toolu_r" }]));
    expect(changes[1]!.steps[0]).toMatchObject({ status: "running" });
    expect(changes[2]!.steps[0]).toMatchObject({ status: "done" });
  });
});
