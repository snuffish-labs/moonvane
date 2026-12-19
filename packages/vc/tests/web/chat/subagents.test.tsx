// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../setup-ui-sdk";
import type { SubagentInfo } from "../../../src/shared/protocol";
import { App } from "../../../src/web/App";
import { initialState, reduce } from "../../../src/web/state/state";
import { chatProps, stubSocket, testChat, testSession, testStarting } from "../session";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tick = () => act(() => new Promise<void>((r) => setTimeout(r, 10)));

function fakeSocket() {
  let push: (m: unknown) => void = () => {};
  const sent: { type: string; [k: string]: unknown }[] = [];
  const ws = vi.fn(function (this: Record<string, unknown>) {
    this.readyState = 1;
    this.send = (d: string) => void sent.push(JSON.parse(d));
    this.close = () => {};
    push = (m) => (this.onmessage as (e: { data: string }) => void)({ data: JSON.stringify(m) });
    setTimeout(() => (this.onopen as () => void)?.());
  });
  stubSocket(ws);
  return { sent, push: (m: unknown) => act(() => push(m)) };
}

const hello = (over: Record<string, unknown> = {}) => ({
  type: "hello",
  context: { cwd: "/r", forkOf: null, sessionId: null },
  auth: "subscription",
  threadId: "t1",
  messages: [],
  cards: [],
  openScreens: [],
  busy: true,
  handover: null,
  stopped: false,
  ...over,
});

const agent = (over: Partial<SubagentInfo> = {}): SubagentInfo => ({
  id: "task1",
  toolUseId: "call1",
  parentId: null,
  description: "Find auth code",
  agentType: "Explore",
  prompt: "Look for the login flow",
  status: "running",
  background: false,
  startedAt: Date.now() - 5000,
  endedAt: null,
  tokens: 1500,
  toolUses: 1,
  summary: null,
  result: null,
  steps: [
    { kind: "text", text: "Searching the repo" },
    { kind: "tool", id: "r1", name: "Grep", detail: "login", status: "running" },
  ],
  droppedSteps: 0,
  ...over,
});

describe("subagents state", () => {
  it("hello sets the list; a subagent message replaces its entry or adds a new one", () => {
    let s = reduce(initialState, hello({ subagents: [agent()] }) as never);
    expect(s.subagents).toHaveLength(1);
    s = reduce(s, { type: "subagent", subagent: agent({ status: "completed" }) });
    expect(s.subagents.map((x) => x.status)).toEqual(["completed"]);
    s = reduce(s, { type: "subagent", subagent: agent({ id: "task2" }) });
    expect(s.subagents.map((x) => x.id)).toEqual(["task1", "task2"]);
  });
});

describe("the subagents vc hands Klådler's chat column", () => {
  it("lists them, stops one and sends a note with its pinned steps, and says when the note reached Claude", async () => {
    const s = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await s.push(hello({ subagents: [agent()] }));
    await tick();
    const slot = () => chatProps().subagents;
    expect(slot().list.map((a) => a.id)).toEqual(["task1"]);
    slot().stop?.("task1");
    slot().note("task1", "skip the tests folder", [3]);
    expect(s.sent.filter((m) => m.type === "stop-subagent" || m.type === "subagent-note")).toEqual([
      { type: "stop-subagent", id: "task1" },
      { type: "subagent-note", id: "task1", text: "skip the tests folder", pins: [3] },
    ]);
    await s.push({ type: "subagent-note-sent", id: "task1" });
    expect(slot().noteSent?.id).toBe("task1");
    await s.push({ type: "subagent", subagent: agent({ status: "completed", endedAt: Date.now() }) });
    expect(slot().list.map((a) => a.status)).toEqual(["completed"]);
  });

  it("offers no Stop while the session is stopped", async () => {
    const s = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await s.push(hello({ subagents: [agent()], stopped: true }));
    await tick();
    expect(chatProps().subagents.stop).toBeUndefined();
  });
});
