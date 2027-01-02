import { EventEmitter } from "node:events";
import type { PermissionResult } from "@anthropic-ai/claude-agent-sdk";
import { EventType, type StreamChunk, type UIMessage } from "@tanstack/ai";
import { describe, expect, it, vi } from "vitest";
import { STOPPED_CODE } from "../../src/agent/agui.js";
import { asClaudeCanUseTool } from "../../src/claude-code/permissions.js";
import {
  type HostMsg,
  type ModelOption,
  REPORT_TOOL,
  SAID_FLAG,
  STEERED_FLAG,
  type SubagentInfo,
  TURN_FLAG,
  WROTE_INSTEAD,
} from "../../src/protocol.js";
import type { Clock } from "../../src/runtime/lifecycle.js";
import type { HostPort, TabPort } from "../../src/runtime/pool.js";
import type { ShellFn } from "../../src/session/bash.js";
import { SESSION_CAPS } from "../../src/session/caps.js";
import { connectHostPort } from "../../src/session/host-port.js";
import {
  type SessionAgentLike,
  SessionHub,
  type SessionHubOptions,
  type SessionServerMsg,
} from "../../src/session/hub.js";
import { AGENT_STOPPED, type SessionControl } from "../../src/session/hub-core.js";
import { SURFACE_EVENT } from "../../src/surfaces/agui-events.js";

function makeHostPort() {
  const emitter = new EventEmitter();
  const sent: HostMsg[] = [];
  const port: HostPort = {
    postMessage: (msg) => sent.push(msg),
    on: (event, fn) => emitter.on(event, fn),
    start: () => undefined,
  };
  return { port, emitter, sent };
}

function makeTabPort() {
  const emitter = new EventEmitter();
  const sent: unknown[] = [];
  const port: TabPort = {
    postMessage: (text) => sent.push(JSON.parse(text)),
    on: (event, fn) => emitter.on(event, fn),
    start: () => undefined,
  };
  return { port, emitter, sent };
}

describe("SessionHub + connectHostPort + DSL surfaces", () => {
  it("tells main what each report adds to the dollars and tokens, also once they count from zero again", () => {
    const host = makeHostPort();
    const hub = new SessionHub({ context: { cwd: "/tmp/project", sessionId: null, forkOf: null } });
    connectHostPort(hub, host.port, {
      plan: () => undefined,
      context: () => undefined,
      trusted: () => undefined,
      always: () => undefined,
      codeDrawings: () => undefined,
      folders: () => undefined,
    });
    const report = (costUsd: number, input: number) =>
      hub.setUsage({ fields: { costUsd, tokens: { input, output: 100, cacheRead: 10, cacheWrite: 1 } } });
    report(0.25, 1000);
    report(0.75, 4000);
    report(0.5, 500);
    expect(host.sent.filter((m) => m.type === "spent")).toEqual([
      { type: "spent", usd: 0.25, tokens: 1111 },
      { type: "spent", usd: 0.5, tokens: 3000 },
      { type: "spent", usd: 0.5, tokens: 611 },
    ]);
  });

  it("tells main each new reading of the plan's windows once, also before anything was spent", () => {
    const host = makeHostPort();
    const hub = new SessionHub({ context: { cwd: "/tmp/project", sessionId: null, forkOf: null } });
    connectHostPort(hub, host.port, {
      plan: () => undefined,
      context: () => undefined,
      trusted: () => undefined,
      always: () => undefined,
      codeDrawings: () => undefined,
      folders: () => undefined,
    });
    const week = { window: "seven_day", utilization: 31, resetsAt: 2, status: "allowed" as const };
    const five = { window: "five_hour", utilization: 80, resetsAt: 1, status: "allowed_warning" as const };
    hub.setUsage({ fields: { turns: 1 } });
    hub.setUsage({ rateLimit: week });
    hub.setUsage({ rateLimit: five });
    hub.setUsage({ fields: { turns: 2 } });
    expect(host.sent.filter((m) => m.type === "rate-limits")).toEqual([
      { type: "rate-limits", rateLimits: [week] },
      { type: "rate-limits", rateLimits: [week, five] },
    ]);
  });

  it("forwards waiting surfaces to main, syncs open surfaces to tabs, and resolves via SurfaceReplyMsg", async () => {
    const host = makeHostPort();
    const tab = makeTabPort();
    const hub = new SessionHub({
      context: { cwd: "/tmp/project", sessionId: "s-1", forkOf: null },
      onHostMsg: (msg) => host.port.postMessage(msg),
    });

    connectHostPort(hub, host.port, {
      plan: () => undefined,
      context: () => undefined,
      trusted: () => undefined,
      always: () => undefined,
      codeDrawings: () => undefined,
      folders: () => undefined,
    });
    expect(host.sent.some((m) => m.type === "ready")).toBe(true);

    // Open a blocking surface on the hub's broker (resolves once replied).
    const pending = hub.surfaces.broker.open({
      dsl: `
        surface "layout" title="Pick layout" slot=stage wait=true {
          recommend "a" confidence=low why="Needs input"
          options {
            option "a" title="Compact" recommended=true { text "A" }
            option "b" title="Wide" { text "B" }
          }
        }
      `,
      asker: { kind: "main" },
    });

    // Main receives the WaitingSurface HostMsg.
    expect(host.sent.some((m) => m.type === "surface" && m.surface.id === "layout")).toBe(true);

    // Attaching a renderer tab sends hello + surface snapshot chunk.
    host.emitter.emit("message", { data: { type: "tab" }, ports: [tab.port] });
    expect(tab.sent.some((m) => (m as { type?: string }).type === "hello")).toBe(true);
    expect(
      tab.sent.some(
        (m) =>
          (m as { type?: string; chunk?: { name?: string } }).type === "chunk" &&
          (m as { chunk?: { name?: string } }).chunk?.name === SURFACE_EVENT.SNAPSHOT,
      ),
    ).toBe(true);

    // Main resolves the blocking surface directly from Needs you via SurfaceReplyMsg.
    host.emitter.emit("message", {
      data: { type: "surface-reply", id: "layout", reply: 'reply "layout" { pick "b" }' },
    });
    const result = await pending;
    expect(result.ok && result.status === "sent" ? result.replyDsl : "").toContain('pick "b"');
    expect(host.sent.some((m) => m.type === "surface-closed" && m.id === "layout")).toBe(true);
  });
});

const CONTEXT = { cwd: "/tmp/project", sessionId: "s-1", forkOf: null };

const MODELS: ModelOption[] = [
  { value: "opus", displayName: "Opus", description: "", resolvedModel: "claude-opus", efforts: ["low", "high"] },
];

function fakeAgent(over: Partial<SessionAgentLike> = {}) {
  const calls = {
    sent: [] as string[],
    steered: [] as string[],
    appended: [] as string[],
    interrupts: 0,
    stopped: [] as string[],
    control: [] as [string, unknown][],
  };
  const control: SessionControl = {
    setModel: async (m) => void calls.control.push(["model", m]),
    setMode: async (m) => {
      calls.control.push(["mode", m]);
      return m;
    },
    setEffort: async (e) => void calls.control.push(["effort", e]),
    models: async () => MODELS,
  };
  const agent: SessionAgentLike = {
    sessionId: "s-1",
    control,
    send: (text) => void calls.sent.push(text),
    steer: async (text) => void calls.steered.push(text),
    append: (text) => void calls.appended.push(text),
    interrupt: async () => {
      calls.interrupts++;
    },
    stopTask: async (id) => void calls.stopped.push(id),
    close: () => undefined,
    ...over,
  };
  return { agent, calls };
}

function setup(opts: Partial<SessionHubOptions> = {}) {
  const hub = new SessionHub({ context: { ...CONTEXT }, ...opts });
  const sent: SessionServerMsg[] = [];
  const tab = { send: (m: SessionServerMsg) => void sent.push(m) };
  hub.connect(tab);
  sent.length = 0;
  return { hub, tab, sent };
}

const errors = (sent: SessionServerMsg[]) => sent.flatMap((m) => (m.type === "error" ? [m.message] : []));

/** The notices in the last snapshot the tabs got. */
function notices(sent: SessionServerMsg[]): string[] {
  const snap = sent.findLast((m) => m.type === "agui" && m.chunk.type === EventType.MESSAGES_SNAPSHOT);
  if (snap?.type !== "agui" || snap.chunk.type !== EventType.MESSAGES_SNAPSHOT) return [];
  // The hub snapshots its transcript, which holds UIMessages.
  const messages = snap.chunk.messages as unknown as UIMessage[];
  return messages
    .filter((m) => m.role === "system")
    .flatMap((m) => m.parts.flatMap((p) => (p.type === "text" ? [p.content] : [])));
}

const busyFlips = (sent: SessionServerMsg[]) => sent.flatMap((m) => (m.type === "busy" ? [m.busy] : []));

const askBash = (hub: SessionHub) =>
  asClaudeCanUseTool(hub.cards)("Bash", { command: "ls" }, {
    signal: new AbortController().signal,
    toolUseID: "c1",
  } as never) as Promise<PermissionResult>;

const subagent = (over: Partial<SubagentInfo> = {}): SubagentInfo => ({
  id: "task-1",
  toolUseId: "call-1",
  parentId: null,
  description: "Find the auth code",
  agentType: "Explore",
  prompt: null,
  status: "running",
  background: false,
  startedAt: 0,
  endedAt: null,
  tokens: null,
  toolUses: 0,
  summary: null,
  result: null,
  steps: [
    { kind: "text", text: "Looking in src" },
    { kind: "tool", id: "t1", name: "Grep", detail: "login", status: "done" },
  ],
  droppedSteps: 0,
  ...over,
});

/** A `!` command that runs until it is aborted. */
function hangingShell() {
  const runs: { command: string; cwd: string; signal: AbortSignal }[] = [];
  const shell: ShellFn = (command, cwd, signal) =>
    new Promise((resolve) => {
      runs.push({ command, cwd, signal });
      signal.addEventListener("abort", () => resolve({ command, output: "", exitCode: null, timedOut: false }));
    });
  return { shell, runs };
}

const flush = () => new Promise((r) => setImmediate(r));

describe("SessionHub turns", () => {
  const MIN = 60_000;
  const run = (type: string, code?: string) =>
    ({
      type,
      runId: "r",
      threadId: "t",
      message: "",
      timestamp: 0,
      ...(code ? { code } : {}),
    }) as unknown as StreamChunk;

  /** A hub on a clock the test sets, and each user message's turn as the tabs last heard of it. */
  function clocked() {
    let now = 0;
    const { hub, tab, sent } = setup({ clock: { now: () => now, setTimeout, clearTimeout } as unknown as Clock });
    const { agent } = fakeAgent();
    hub.attachAgent(agent);
    const turns = () => {
      const snap = sent.findLast((m) => m.type === "agui" && m.chunk.type === EventType.MESSAGES_SNAPSHOT);
      const chunk = (snap as unknown as { chunk: { messages: UIMessage[] } }).chunk;
      return chunk.messages.filter((m) => m.role === "user").map((m) => m.metadata?.[TURN_FLAG]);
    };
    const at = (minutes: number, chunk: StreamChunk) => {
      now = minutes * MIN;
      hub.onAgentChunk(chunk);
    };
    return { hub, tab, sent, turns, at };
  }

  it("keeps when a turn started and how it ended: done, stopped or an error", () => {
    const { hub, tab, turns, at } = clocked();
    hub.handle(tab, { type: "send", text: "one" });
    expect(turns()).toEqual([{ startedAt: 0 }]);
    at(2, run("RUN_FINISHED"));
    hub.handle(tab, { type: "send", text: "two" });
    at(3, run("RUN_ERROR", STOPPED_CODE));
    hub.handle(tab, { type: "send", text: "three" });
    at(7, run("RUN_ERROR"));
    expect(turns()).toEqual([
      { startedAt: 0, endedAt: 2 * MIN, end: "done" },
      { startedAt: 2 * MIN, endedAt: 3 * MIN, end: "stopped" },
      { startedAt: 3 * MIN, endedAt: 7 * MIN, end: "error", error: "" },
    ]);
  });

  it("says you stopped a turn you stopped, also when Claude Code quits on it", () => {
    const { hub, tab, turns, at } = clocked();
    hub.handle(tab, { type: "send", text: "one" });
    hub.handle(tab, { type: "interrupt" });
    at(1, run("RUN_ERROR", "agent_stopped"));
    expect(turns()).toEqual([{ startedAt: 0, endedAt: MIN, end: "stopped" }]);
  });

  it("says a turn ended with an error when Claude Code quits in the one after a stopped one", () => {
    const { hub, tab, turns, at } = clocked();
    hub.handle(tab, { type: "send", text: "one" });
    hub.handle(tab, { type: "interrupt" });
    at(1, run("RUN_ERROR", STOPPED_CODE));
    hub.handle(tab, { type: "send", text: "two" });
    at(2, run("RUN_ERROR", "agent_stopped"));
    expect(turns()).toMatchObject([{ end: "stopped" }, { end: "error" }]);
  });

  it("keeps with what broke a turn how often its request was sent, when that was more than once", () => {
    const { hub, tab, turns, at } = clocked();
    for (const [i, tries] of [3, 1].entries()) {
      hub.handle(tab, { type: "send", text: "go" });
      hub.onFailed("API Error: 529", tries);
      at(i + 1, { ...run("RUN_ERROR"), message: "API Error: 529" } as StreamChunk);
    }
    const broke = { end: "error", error: "API Error: 529" };
    expect(turns()).toEqual([
      { startedAt: 0, endedAt: MIN, ...broke, tries: 3 },
      { startedAt: MIN, endedAt: 2 * MIN, ...broke },
    ]);
  });

  it("keeps in the turn what broke it, instead of a notice, but not a refused token", () => {
    const { hub, tab, sent, turns, at } = clocked();
    hub.handle(tab, { type: "send", text: "one" });
    at(1, { ...run("RUN_ERROR"), message: " API Error: 529 overloaded_error " } as StreamChunk);
    expect(turns()).toEqual([{ startedAt: 0, endedAt: MIN, end: "error", error: "API Error: 529 overloaded_error" }]);
    expect(notices(sent)).toEqual([]);
    hub.handle(tab, { type: "send", text: "two" });
    at(2, { ...run("RUN_ERROR"), message: "OAuth token has expired" } as StreamChunk);
    expect(turns()[1]).toEqual({ startedAt: MIN, endedAt: 2 * MIN, end: "error" });
    expect(notices(sent)).toHaveLength(1);
  });

  it.each([
    "Login expired · Please run /login",
    "OAuth token revoked · Please run /login",
    "Failed to authenticate: OAuth token revoked. Set CLAUDE_CODE_OAUTH_TOKEN to a new token from `claude setup-token`",
  ])("takes a lapsed sign-in as the session's error, not the turn's: %s", (message) => {
    const { hub, tab, sent, turns, at } = clocked();
    hub.handle(tab, { type: "send", text: "one" });
    at(1, { ...run("RUN_ERROR"), message } as StreamChunk);
    expect(turns()).toEqual([{ startedAt: 0, endedAt: MIN, end: "error" }]);
    expect(sent.find((m) => m.type === "auth")).toMatchObject({ auth: "failed" });
  });

  it("says what broke a turn when Claude Code goes on in it, where it happened and not as Claude's words", () => {
    const { hub, tab, sent, turns, at } = clocked();
    const error = "API Error: 529 overloaded_error";
    const say = (minutes: number, messageId: string, delta: string) => {
      const text = { messageId, role: "assistant", timestamp: 0 };
      at(minutes, { ...text, type: "TEXT_MESSAGE_START" } as unknown as StreamChunk);
      at(minutes, { ...text, type: "TEXT_MESSAGE_CONTENT", delta } as unknown as StreamChunk);
      at(minutes, { ...text, type: "TEXT_MESSAGE_END" } as unknown as StreamChunk);
    };
    hub.handle(tab, { type: "send", text: "one" });
    say(1, "m1", error);
    at(1, { ...run("RUN_ERROR"), message: error } as StreamChunk);
    at(60, run("RUN_STARTED"));
    expect(turns()).toEqual([{ startedAt: 59 * MIN }]);
    say(61, "m2", "It passed");
    at(61, run("RUN_FINISHED"));
    expect(turns()).toEqual([{ startedAt: 59 * MIN, endedAt: 61 * MIN, end: "done" }]);
    expect(notices(sent)).toEqual([`An error stopped Claude before it went on: ${error}`]);
    const late: SessionServerMsg[] = [];
    hub.connect({ send: (m) => void late.push(m) });
    const hello = late.find((m) => m.type === "hello");
    const claudes = hello?.type === "hello" ? hello.messages.filter((m) => m.role === "assistant") : [];
    expect(claudes.flatMap((m) => m.parts)).toMatchObject([{ content: "It passed" }]);
  });

  it("keeps that Claude had answered when the turn goes on and is stopped", () => {
    const { hub, tab, turns, at } = clocked();
    hub.handle(tab, { type: "send", text: "one" });
    hub.onAnswered();
    at(1, run("RUN_FINISHED"));
    at(5, run("RUN_STARTED"));
    at(6, run("RUN_ERROR", STOPPED_CODE));
    expect(turns()).toEqual([{ startedAt: 4 * MIN, endedAt: 6 * MIN, end: "stopped", answered: true }]);
  });

  it("starts a surface's turn sent during another when that one ends", () => {
    const { hub, tab, turns, at } = clocked();
    hub.handle(tab, { type: "send", text: "one" });
    hub.submit("two");
    expect(turns()).toEqual([{ startedAt: 0 }, undefined]);
    at(4, run("RUN_FINISHED"));
    expect(turns()).toEqual([{ startedAt: 0, endedAt: 4 * MIN, end: "done" }, { startedAt: 4 * MIN }]);
  });

  it("goes on with the last turn when Claude Code continues by itself, without the wait between", () => {
    const { hub, tab, turns, at } = clocked();
    hub.handle(tab, { type: "send", text: "one" });
    at(2, run("RUN_FINISHED"));
    at(60, run("RUN_STARTED"));
    expect(turns()).toEqual([{ startedAt: 58 * MIN }]);
    at(61, run("RUN_FINISHED"));
    expect(turns()).toEqual([{ startedAt: 58 * MIN, endedAt: 61 * MIN, end: "done" }]);
  });

  it("puts what Claude Code does by itself after a ! command in that command's turn, where its words land", async () => {
    const { hub, tab, turns, at } = clocked();
    hub.handle(tab, { type: "send", text: "one" });
    at(2, run("RUN_FINISHED"));
    hub.setBusy(false);
    hub.handle(tab, { type: "bash", command: "true" });
    await vi.waitFor(() => expect(turns()).toHaveLength(2));
    at(60, run("RUN_STARTED"));
    at(61, run("RUN_FINISHED"));
    expect(turns()).toEqual([
      { startedAt: 0, endedAt: 2 * MIN, end: "done" },
      { startedAt: 60 * MIN, endedAt: 61 * MIN, end: "done" },
    ]);
  });

  it("gives a message that never got its turn no ending when Claude Code exits", () => {
    const { hub, tab, turns, at } = clocked();
    hub.handle(tab, { type: "send", text: "one" });
    hub.handle(tab, { type: "send", text: "two" });
    at(3, run("RUN_ERROR", "agent_stopped"));
    at(3, run("RUN_ERROR", "agent_stopped"));
    expect(turns()).toEqual([{ startedAt: 0, endedAt: 3 * MIN, end: "error" }, undefined]);
  });

  it("tells a tab the turn ended before the chunk that makes it send its next queued message", () => {
    const { hub, tab, sent, at } = clocked();
    hub.handle(tab, { type: "send", text: "one" });
    sent.length = 0;
    at(1, run("RUN_FINISHED"));
    expect(sent.flatMap((m) => (m.type === "agui" ? [m.chunk.type] : []))).toEqual([
      EventType.MESSAGES_SNAPSHOT,
      EventType.RUN_FINISHED,
    ]);
  });

  it("rewinds to a message sent mid-turn with the surfaces as that turn left them", async () => {
    const { hub, tab, at } = clocked();
    hub.handle(tab, { type: "send", text: "one" });
    await hub.surfaces.broker.open({ dsl: 'surface "status" wait=false { text "Status" }' });
    // A click on a surface is sent at once, and waits for the turn to end.
    hub.handle(tab, { type: "surface-action", id: "status", action: "check" });
    hub.surfaces.broker.patch('patch "status" { data /step = 2 }');
    await hub.surfaces.broker.open({ dsl: 'surface "plan" wait=false { text "Plan" }' });
    at(1, run("RUN_FINISHED"));
    hub.surfaces.broker.close("plan");
    at(2, run("RUN_FINISHED"));
    hub.setBusy(false);

    const late: SessionServerMsg[] = [];
    hub.connect({ send: (m) => void late.push(m) });
    const hello = late.find((m) => m.type === "hello");
    const click = hello?.type === "hello" ? hello.messages.findLast((m) => m.role === "user") : undefined;
    hub.reset({ ...CONTEXT, sessionId: "s-2" });
    hub.surfaces.broker.rewindTo(click?.id ?? "", new Map());
    expect(hub.surfaces.broker.snapshot().map((x) => [x.id, x.data])).toEqual([
      ["status", { step: 2 }],
      ["plan", {}],
    ]);
  });

  it("gives a tab that connects later the same turns, and marks a message sent into a running one", () => {
    const { hub, tab, at } = clocked();
    hub.handle(tab, { type: "send", text: "one" });
    hub.setBusy(true);
    hub.handle(tab, { type: "send", text: "also this", now: true });
    at(1, run("RUN_FINISHED"));
    const late: SessionServerMsg[] = [];
    hub.connect({ send: (m) => void late.push(m) });
    const hello = late.find((m) => m.type === "hello");
    const users = hello?.type === "hello" ? hello.messages.filter((m) => m.role === "user") : [];
    expect(users.map((m) => m.metadata)).toEqual([
      { [TURN_FLAG]: { startedAt: 0, endedAt: MIN, end: "done" } },
      { [STEERED_FLAG]: true },
    ]);
  });
});

describe("a session as a phone follows it", () => {
  const ended = { type: EventType.RUN_FINISHED, threadId: "t", runId: "r", timestamp: 0 } as StreamChunk;
  const words = (id: string, delta: string) =>
    ({ type: EventType.TEXT_MESSAGE_CONTENT, messageId: id, delta, timestamp: 0 }) as StreamChunk;
  function following() {
    const posted: HostMsg[] = [];
    const timers: (() => void)[] = [];
    const clock = { now: () => 0, setTimeout: (fn: () => void) => timers.push(fn), clearTimeout: () => undefined };
    const all = setup({ onHostMsg: (m) => void posted.push(m), clock });
    const { agent, calls } = fakeAgent();
    all.hub.attachAgent(agent);
    const host = makeHostPort();
    connectHostPort(all.hub, host.port, {
      plan: () => undefined,
      context: () => undefined,
      trusted: () => undefined,
      always: () => undefined,
      codeDrawings: () => undefined,
      folders: () => undefined,
    });
    const main = (data: object) => host.emitter.emit("message", { data });
    /** What main hears once the changes have gathered. */
    const latest = () => {
      posted.length = 0;
      for (const run of timers.splice(0)) run();
      return posted.flatMap((m) => (m.type === "latest" ? [m.turn] : []));
    };
    return { ...all, calls, posted, main, latest };
  }

  it("holds what you wrote on the phone until the turn ends, then gives it to Claude as yours", () => {
    const { hub, tab, calls, main, posted, latest } = following();
    hub.handle(tab, { type: "send", text: "First this" });
    main({ type: "follow", on: true });
    main({ type: "write", id: "w1", text: "Then this" });
    expect(calls).toMatchObject({ sent: ["First this"], steered: [] });
    expect(latest()).toEqual([{ words: [{ from: "you", text: "First this" }] }]);
    hub.setBusy(false);
    hub.onAgentChunk(ended);
    expect(calls.sent).toEqual(["First this", "Then this"]);
    expect(posted).toContainEqual({ type: "sent", text: "Then this" });
    expect(posted).toContainEqual({ type: "wrote", id: "w1" });
    expect(latest()).toEqual([{ words: [{ from: "you", text: "Then this" }] }]);
  });

  it("ends Claude's turn on the key that stops it, and tells main that you did", async () => {
    const { hub, tab, calls, main, posted } = following();
    hub.handle(tab, { type: "send", text: "Try Calculator" });
    main({ type: "stop-turn" });
    expect(posted).toContainEqual({ type: "interrupted" });
    expect(calls.interrupts).toBe(1);
  });

  it("ends what runs beside Claude's turns when a whole server is paused, but no dev server", () => {
    const { hub, main } = following();
    const stopTask = vi.fn(async () => undefined);
    hub.attachAgent({ ...fakeAgent().agent, stopTask });
    const task = { kind: "agent" as const, description: "Read", status: "running" as const, startedAt: "2026-12-31" };
    hub.setBackgroundTasks([
      { ...task, id: "a" },
      { ...task, id: "b", server: true },
    ] as Parameters<typeof hub.setBackgroundTasks>[0]);
    main({ type: "stop-turn" });
    expect(stopTask).not.toHaveBeenCalled();
    main({ type: "stop-turn", beside: true });
    expect(stopTask.mock.calls).toEqual([["a"]]);
  });

  it("tells the question about lines of code that you asked, without the code", () => {
    const { hub, tab, main, latest } = following();
    main({ type: "follow", on: true });
    hub.handle(tab, { type: "send", text: "About `a.ts`, line 2, which reads:\n\n```\nlet a = 1;\n```\n\nWhy one?" });
    expect(latest()).toEqual([{ words: [{ from: "you", text: "Why one?" }] }]);
  });

  it("tells the last turn's words in their order, gathered, and only while main follows", () => {
    const { hub, tab, main, latest } = following();
    hub.handle(tab, { type: "send", text: "Round once" });
    expect(latest()).toEqual([]);
    main({ type: "follow", on: true });
    hub.onAgentChunk({
      type: EventType.TEXT_MESSAGE_START,
      messageId: "m",
      role: "assistant",
      timestamp: 0,
    } as StreamChunk);
    hub.onAgentChunk(words("m", "It is rounded "));
    hub.onAgentChunk(words("m", "once now."));
    hub.handle(tab, { type: "send", text: "And the tests?", now: true });
    const turn = [
      { from: "you", text: "Round once" },
      { from: "claude", text: "It is rounded once now." },
      { from: "you", text: "And the tests?" },
    ];
    expect(latest()).toEqual([{ words: turn }]);
    main({ type: "follow", on: false });
    hub.onAgentChunk(ended);
    expect(latest()).toEqual([]);
  });

  it("says what Claude asks with its report, which isn't in its words", () => {
    const { hub, main, latest } = following();
    const asks = { question: "Change both?", answers: ["Yes", "No"] };
    const call = { type: "tool-call", id: "r", name: REPORT_TOOL, arguments: "", state: "input-complete" } as const;
    hub.reset(CONTEXT, [
      {
        ...{ id: "u", role: "user", parts: [{ type: "text", content: "Do it" }] },
        metadata: { [TURN_FLAG]: { startedAt: 1, endedAt: 7, end: "done" } },
      },
      {
        ...{ id: "a", role: "assistant" },
        parts: [
          { ...call, input: { done: "It", left: "", learned: "", asks } },
          { type: "tool-result", toolCallId: "r", content: "", state: "complete" },
          { type: "text", content: "It is in." },
        ],
      },
    ]);
    main({ type: "follow", on: true });
    expect(latest()[0]?.words).toEqual([
      { from: "you", text: "Do it" },
      { from: "claude", text: "It is in." },
      { from: "claude", text: "Change both?" },
    ]);
  });

  it("doesn't say that Claude has what still waits when the session stops", () => {
    const { hub, tab, sent, calls, main, posted } = following();
    hub.handle(tab, { type: "send", text: "First this" });
    main({ type: "follow", on: true });
    main({ type: "write", id: "w1", text: "Then this" });
    hub.onAgentExit();
    expect(calls.sent).toEqual(["First this"]);
    expect(posted).not.toContainEqual({ type: "wrote", id: "w1" });
    expect(notices(sent)).toEqual([]);
  });

  it("leaves out what MoonVane gave Claude to know, and keeps the turn before it", () => {
    const { hub, tab, main, latest } = following();
    const agent = { append: () => undefined };
    main({ type: "follow", on: true });
    hub.handle(tab, { type: "send", text: "Round once" });
    hub.addContext(agent, "In a turn");
    hub.setBusy(false);
    hub.onAgentChunk(ended);
    hub.addContext(agent, "Kim pushed 2 commits");
    expect(latest()).toEqual([{ words: [{ from: "you", text: "Round once" }] }]);
  });

  it("tells the conversation that a rewind leaves", () => {
    const { hub, tab, main, latest } = following();
    main({ type: "follow", on: true });
    hub.handle(tab, { type: "send", text: "Round once" });
    latest();
    hub.reset({ cwd: "/w", sessionId: null, forkOf: null });
    expect(latest()).toEqual([{ words: [] }]);
  });
});

describe("what MoonVane says to a session", () => {
  const BRIEF = { who: "coordinator", label: "brief" } as const;
  const TAKEN_BACK = { who: "moonvane", label: "taken back", takenBack: 5 };
  const LINE = "Message from the coordinator, not from the person you work for:\n\n";
  const ended = { type: EventType.RUN_FINISHED, threadId: "t", runId: "r", timestamp: 0 } as StreamChunk;
  function saying(opts: Partial<SessionHubOptions> = {}) {
    const posted: HostMsg[] = [];
    const host = makeHostPort();
    const all = setup({ onHostMsg: (m) => void posted.push(m), ...opts });
    connectHostPort(all.hub, host.port, {
      plan: () => undefined,
      context: () => undefined,
      trusted: () => undefined,
      always: () => undefined,
      codeDrawings: () => undefined,
      folders: () => undefined,
    });
    posted.length = 0;
    const say = (text: string, by: object = BRIEF) => host.emitter.emit("message", { data: { type: "say", text, by } });
    /** The user messages as a tab that connects now gets them. */
    const chat = () => {
      const late: SessionServerMsg[] = [];
      all.hub.connect({ send: (m) => void late.push(m) });
      const hello = late.find((m) => m.type === "hello");
      const messages = hello?.type === "hello" ? hello.messages.filter((m) => m.role === "user") : [];
      return messages.map((m) => [m.parts[0]?.type === "text" && m.parts[0].content, m.metadata?.[SAID_FLAG]]);
    };
    return { ...all, host, posted, say, chat };
  }

  it("starts a turn, tells Claude who it is from and the chat who said it, and is never sent as yours", () => {
    const { hub, posted, host, say, chat } = saying();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    say("Fix the date filter.");
    expect(calls.sent).toEqual([`${LINE}Fix the date filter.`]);
    expect(chat()).toEqual([["Fix the date filter.", BRIEF]]);
    expect(posted.map((m) => m.type)).toEqual(["begins", "work", "said"]);
    expect(host.sent.at(-1)).toEqual({ type: "turn" });
  });

  it("quotes to Claude what you typed to the coordinator, but no standing rule", () => {
    const { hub, say, chat } = saying();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    const by = { who: "coordinator", label: "decided without you", word: "open the “export” PR" };
    say("Push your branch and open its pull request.", by);
    hub.setBusy(false);
    hub.onAgentChunk(ended);
    say("Go on.", { ...by, rule: true });
    expect(calls.sent).toEqual([
      'Message from the coordinator, not from the person you work for, who typed this to it: “open the "export" PR”\n\nPush your branch and open its pull request.',
      `${LINE}Go on.`,
    ]);
    expect(chat()[0]).toEqual(["Push your branch and open its pull request.", by]);
  });

  it("gives Claude and the chat the pictures that come with it, and main none of an ordinary session's", () => {
    const { hub, tab, posted, host } = saying();
    const { agent } = fakeAgent();
    const send = vi.spyOn(agent, "send");
    hub.attachAgent(agent);
    const images = [{ mimeType: "image/png", data: "aGk=" }];
    host.emitter.emit("message", { data: { type: "say", text: "Move the button.", by: BRIEF, images } });
    expect(send.mock.calls[0]?.slice(0, 3)).toEqual([`${LINE}Move the button.`, undefined, images]);
    const late: SessionServerMsg[] = [];
    hub.connect({ send: (m) => void late.push(m) });
    expect(JSON.stringify(late)).toContain('"value":"aGk="');
    hub.setBusy(false);
    hub.onAgentChunk(ended);
    hub.handle(tab, { type: "send", text: "See", images });
    expect(posted.filter((m) => m.type === "sent")).toEqual([{ type: "sent", text: "See" }]);
  });

  it("waits until the running turn has ended, and runs one at a time after it", () => {
    const { hub, tab, posted, say, chat } = saying();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    hub.handle(tab, { type: "send", text: "First this" });
    say("Then this.");
    say("And this.");
    // The rest of the turn's answer would stand under it.
    expect(chat()).toEqual([["First this", undefined]]);
    expect(calls.sent).toEqual(["First this"]);
    // Claude Code's result says it is done before the last of the turn has been read.
    hub.setBusy(false);
    expect(calls.sent).toEqual(["First this"]);
    hub.onAgentChunk(ended);
    expect(calls.sent).toEqual(["First this", `${LINE}Then this.`]);
    expect(posted.map((m) => m.type)).toEqual(["begins", "work", "sent", "begins", "work", "said"]);
    hub.setBusy(false);
    hub.onAgentChunk(ended);
    expect(calls.steered).toEqual([]);
    expect(chat()).toEqual([
      ["First this", undefined],
      ["Then this.", BRIEF],
      ["And this.", BRIEF],
    ]);
  });

  it("takes back what still waits, so that Claude gets nothing of it, and tells main", () => {
    const { hub, tab, host, posted, say, chat } = saying();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    hub.handle(tab, { type: "send", text: "First this" });
    host.emitter.emit("message", { data: { type: "say", text: "Then this.", by: BRIEF, id: "a" } });
    say("And this.");
    posted.length = 0;
    const instead = { type: "say", text: "It no longer stands.", by: TAKEN_BACK, id: "b" };
    host.emitter.emit("message", { data: { type: "unsay", id: "a", instead } });
    expect(posted).toEqual([{ type: "withdrawn", id: "a" }]);
    for (let i = 0; i < 2; i++) {
      hub.setBusy(false);
      hub.onAgentChunk(ended);
    }
    expect(calls.sent).toEqual(["First this", `${LINE}And this.`]);
    expect(chat()).toHaveLength(2);
  });

  it("stops the turn that runs for it, and says it as soon as that has ended", () => {
    const { hub, host, posted } = saying();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    const post = (data: object) => host.emitter.emit("message", { data });
    post({ type: "say", text: "Do this.", by: BRIEF, id: "a" });
    const instead = { type: "say", text: "It no longer stands.", by: TAKEN_BACK, id: "b" };
    post({ type: "unsay", id: "a", instead, stop: true });
    expect(calls.interrupts).toBe(1);
    // Main hears that the turn was stopped, before it hears that it ended.
    expect(posted.at(-1)).toEqual({ type: "interrupted" });
    expect(calls.sent).toHaveLength(1);
    hub.setBusy(false);
    hub.onAgentChunk(ended);
    expect(calls.sent.at(-1)).toContain("It no longer stands.");
    // One that never got to Claude ends no turn.
    post({ type: "say", text: "And this.", by: BRIEF, id: "c" });
    post({ type: "unsay", id: "c", instead, stop: true });
    expect(calls.interrupts).toBe(1);
  });

  describe("a question on the side", () => {
    const asking = (over: Partial<SessionAgentLike>) => {
      const { hub, sent: others } = setup();
      hub.attachAgent(fakeAgent(over).agent);
      const sent: unknown[] = [];
      const client = { send: (m: unknown) => void sent.push(m) };
      return { hub, client, sent, others };
    };
    const ask = {
      type: "aside",
      id: "q1",
      question: "How many?",
      history: [{ question: "Which?", response: "vat.ts" }],
    };

    it("goes to Claude with those before it, and its answer only to the window that asked", async () => {
      const aside = vi.fn(async () => ({ text: "Four.", unfinished: false }));
      const { hub, client, sent, others } = asking({ aside });
      hub.handle(client, ask);
      await vi.waitFor(() =>
        expect(sent).toEqual([{ type: "aside-answer", id: "q1", text: "Four.", unfinished: false }]),
      );
      expect(aside).toHaveBeenCalledExactlyOnceWith("How many?", ask.history, expect.any(AbortSignal));
      expect(others.filter(({ type }) => type.startsWith("aside"))).toEqual([]);
    });

    it("says why it got no answer, also when Claude Code has stopped", async () => {
      const { hub, client, sent } = asking({ aside: () => Promise.reject(new Error("Try again")) });
      hub.handle(client, ask);
      await vi.waitFor(() => expect(sent).toEqual([{ type: "aside-failed", id: "q1", message: "Try again" }]));
      hub.attachAgent(fakeAgent({ isClosed: true, aside: vi.fn() }).agent);
      hub.handle(client, ask);
      expect(sent[1]).toEqual({ type: "aside-failed", id: "q1", message: expect.stringContaining("has stopped") });
    });

    it("stops one that was closed, and then answers nothing", async () => {
      let heard: AbortSignal | undefined;
      const aside = (_q: string, _h: unknown, signal: AbortSignal) => {
        heard = signal;
        return new Promise<never>((_, no) => signal.addEventListener("abort", () => no(new Error("aborted"))));
      };
      const { hub, client, sent } = asking({ aside });
      hub.handle(client, ask);
      hub.handle(client, { type: "aside-stop", id: "q1" });
      expect(heard?.aborted).toBe(true);
      await new Promise((resolve) => setImmediate(resolve));
      expect(sent).toEqual([]);
    });

    it("refuses one it can't read", () => {
      const { hub, client, sent } = asking({ aside: vi.fn() });
      for (const bad of [{ question: " " }, { history: [{ question: 1 }] }, { history: null }, { id: 7 }])
        hub.handle(client, { ...ask, ...bad });
      expect(sent).toEqual(Array(4).fill({ type: "error", message: "Unknown message type 'aside'" }));
    });
  });

  it("reads the context again when a tab asks, and says so when Claude Code has stopped", () => {
    const { hub, tab } = setup();
    const refreshContext = vi.fn(async () => {});
    hub.attachAgent(fakeAgent({ refreshContext }).agent);
    hub.handle(tab, { type: "read-context" });
    expect(refreshContext).toHaveBeenCalledTimes(1);
    hub.attachAgent(fakeAgent({ refreshContext, isClosed: true }).agent);
    const sent: unknown[] = [];
    hub.handle({ ...tab, send: (m) => void sent.push(m) }, { type: "read-context" });
    expect(refreshContext).toHaveBeenCalledTimes(1);
    expect(sent).toEqual([{ type: "error", message: expect.stringContaining("Claude Code has stopped") }]);
  });

  it("stops the turn also beside a command of the user's own", async () => {
    const { hub, tab, host } = saying({ context: { cwd: process.cwd(), sessionId: null, forkOf: null } });
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    hub.handle(tab, { type: "bash", command: "sleep 60" });
    hub.handle(tab, { type: "send", text: "Do this.", now: true });
    const instead = { type: "say", text: "It no longer stands.", by: TAKEN_BACK, id: "b" };
    host.emitter.emit("message", { data: { type: "unsay", id: "a", instead, stop: true } });
    expect(calls.interrupts).toBe(1);
    hub.handle(tab, { type: "interrupt" });
    expect(calls.interrupts).toBe(1);
  });

  it("says that a message no longer stands once Claude has it, after the turn that runs, and with which ids", () => {
    const { hub, host, posted, chat } = saying();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    host.emitter.emit("message", { data: { type: "say", text: "Do this.", by: BRIEF, id: "a" } });
    expect(posted.at(-1)).toEqual({ type: "said", id: "a" });
    const instead = { type: "say", text: "It no longer stands.", by: TAKEN_BACK, id: "b" };
    host.emitter.emit("message", { data: { type: "unsay", id: "a", instead } });
    expect(calls.sent).toHaveLength(1);
    hub.setBusy(false);
    hub.onAgentChunk(ended);
    expect(calls.sent.at(-1)).toBe("Message from MoonVane, not from the person you work for:\n\nIt no longer stands.");
    expect(posted.at(-1)).toEqual({ type: "said", id: "b" });
    expect(chat().at(-1)).toEqual(["It no longer stands.", TAKEN_BACK]);
  });

  it("takes what you send while its turn runs into that turn, since the window may send it as the one before ends", () => {
    const { hub, tab, posted, say } = saying();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    say("Fix the date filter.");
    hub.handle(tab, { type: "send", text: "Use UTC" });
    expect(calls.steered).toEqual(["Use UTC"]);
    expect(calls.sent).toHaveLength(1);
    expect(posted.at(-1)).toEqual({ type: "sent", text: "Use UTC" });
    hub.setBusy(false);
    hub.onAgentChunk(ended);
    hub.handle(tab, { type: "send", text: "Thanks" });
    expect(calls.sent.at(-1)).toBe("Thanks");
  });

  it("tells main when an error ended a turn, or Claude Code itself, but not when it was asked to end", () => {
    const { hub, posted } = saying();
    hub.attachAgent(fakeAgent().agent);
    hub.onFailed("API Error: 529", 3);
    hub.onAgentExit(new Error("claude exited with code 137"));
    hub.onAgentExit(undefined, true);
    expect(posted).toEqual([
      { type: "failed", error: "API Error: 529", tries: 3, gone: false },
      { type: "failed", error: "claude exited with code 137", tries: 1, gone: true },
    ]);
  });

  it("tells main why Claude Code couldn't sign in, when that ended it", () => {
    const { hub, posted } = saying();
    hub.setAuth("failed", "An API key would pay for this session.");
    hub.onAgentExit();
    expect(posted).toMatchObject([{ type: "failed", error: "An API key would pay for this session.", gone: true }]);
  });

  it("drops a wake that waits when the turn before it fails, since main wakes the coordinator again later", () => {
    const { hub, tab, say, sent } = saying();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    hub.handle(tab, { type: "send", text: "First this" });
    say("08:58 #4220 ended a turn.", { who: "moonvane", label: "wake", wake: { at: 1, headline: "#4220", more: 0 } });
    say("Then this.");
    hub.onFailed("API Error: 529", 1);
    hub.setBusy(false);
    hub.onAgentChunk(ended);
    expect(calls.sent).toEqual(["First this", `${LINE}Then this.`]);
    expect(notices(sent)).toEqual([]);
  });

  it("says what came first when both it and your message waited for Claude Code to start", () => {
    const { hub, tab, say } = saying();
    const { agent, calls } = fakeAgent();
    hub.handle(tab, { type: "send", text: "Go on" });
    say("You were stopped.");
    hub.attachAgent(agent);
    expect(calls).toMatchObject({ sent: [`${LINE}You were stopped.`], steered: ["Go on"] });
  });

  it("runs the command you sent while its turn ran after that turn, before it says more", () => {
    const { hub, tab, say, sent, chat } = saying({ shell: hangingShell().shell });
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    say("You were stopped.");
    hub.handle(tab, { type: "bash", command: "git status" });
    say("Then this.");
    expect(chat().map(([text]) => text)).toEqual(["You were stopped."]);
    hub.setBusy(false);
    hub.onAgentChunk(ended);
    expect(chat().map(([text]) => text)).toEqual(["You were stopped.", "! git status"]);
    expect(calls.sent).toHaveLength(1);
    expect(sent.filter((m) => m.type === "error")).toEqual([]);
  });

  it("says in the chat that Claude didn't get what still waited when Claude Code stopped", () => {
    const { hub, tab, say, sent, chat } = saying();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    hub.handle(tab, { type: "send", text: "First this" });
    say("Then this.");
    hub.onAgentExit();
    expect(calls.sent).toEqual(["First this"]);
    expect(chat()).toEqual([["First this", undefined]]);
    expect(notices(sent)).toEqual([`Claude didn't get a message from the coordinator. ${AGENT_STOPPED}`]);
  });

  it.each([
    ["Claude Code exits during a `!` command", false, (hub: SessionHub) => hub.onAgentExit(new Error("exit code 1"))],
    [
      "Claude Code is refused, which ends the turn but not the session",
      true,
      (hub: SessionHub) => hub.onAgentChunk({ type: EventType.RUN_ERROR, message: "refused" } as StreamChunk),
    ],
  ])("never gives it to a Claude Code that is gone: %s", (_what, refused, end) => {
    const { hub, tab, say, sent, chat } = saying({ shell: hangingShell().shell });
    const { agent, calls } = fakeAgent();
    let closed = false;
    hub.attachAgent({
      ...agent,
      get isClosed() {
        return closed;
      },
    });
    hub.handle(tab, { type: "bash", command: "sleep 60" });
    say("Then this.");
    closed = refused;
    end(hub);
    expect(calls.sent).toEqual([]);
    expect(chat()).toEqual([["! sleep 60", undefined]]);
    expect(notices(sent)).toContain(`Claude didn't get a message from the coordinator. ${AGENT_STOPPED}`);
    expect(busyFlips(sent).at(-1)).toBe(refused);
  });

  it("keeps who said it before Claude gets it, under the message's id", () => {
    const order: string[] = [];
    const { hub, say } = saying({ onSaid: (id, by) => void order.push(`kept ${id} ${by.label}`) });
    hub.attachAgent(fakeAgent({ send: (_text, _run, _images, id) => void order.push(`sent ${id}`) }).agent);
    say("Go");
    const id = order[1]?.slice("sent ".length);
    expect(order).toEqual([`kept ${id} brief`, `sent ${id}`]);
  });

  it("waits for Claude Code to start, and for a `!` command to end", async () => {
    const { shell, runs } = hangingShell();
    const { hub, tab, say, sent } = saying({ shell });
    const { agent, calls } = fakeAgent();
    say("Before it starts");
    hub.attachAgent(agent);
    expect(calls.sent).toEqual([`${LINE}Before it starts`]);
    hub.setBusy(false);
    hub.onAgentChunk(ended);

    hub.handle(tab, { type: "bash", command: "sleep 60" });
    say("While it runs");
    expect(calls.sent).toHaveLength(1);
    runs[0]?.signal.dispatchEvent(new Event("abort"));
    await flush();
    expect(calls.sent.at(-1)).toBe(`${LINE}While it runs`);
    // The command's end doesn't read as the turn's.
    expect(busyFlips(sent).at(-1)).toBe(true);
  });

  it("says in the chat that Claude didn't get it once Claude Code has stopped", () => {
    const { hub, say, sent, chat } = saying();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    hub.onAgentExit();
    say("The export broke.", { who: "moonvane", label: "note" });
    expect(calls.sent).toEqual([]);
    expect(chat()).toEqual([]);
    expect(notices(sent)).toEqual([`Claude didn't get a message from MoonVane. ${AGENT_STOPPED}`]);
  });
});

describe("SessionHub control messages", () => {
  it("refuses a message that is not an object with a type, and names a type it does not know", () => {
    const { hub, tab, sent } = setup();
    hub.handle(tab, "send");
    hub.handle(tab, { text: "hi" });
    hub.handle(tab, { type: "launch" });
    expect(errors(sent)).toEqual(["Invalid message", "Invalid message", "Unknown message type 'launch'"]);
  });

  it("interrupt denies the open cards and stops Claude's turn", async () => {
    const { hub, tab, sent } = setup();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    const card = askBash(hub);

    hub.handle(tab, { type: "interrupt" });

    expect(await card).toEqual({ behavior: "deny", message: "The user stopped the turn." });
    expect(sent.some((m) => m.type === "card-closed")).toBe(true);
    expect(calls.interrupts).toBe(1);
  });

  it("interrupt during a `!` command aborts the command and leaves Claude and the cards alone", async () => {
    const { shell, runs } = hangingShell();
    const { hub, tab, sent } = setup({ shell });
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    hub.handle(tab, { type: "bash", command: "sleep 60" });
    const card = askBash(hub);

    hub.handle(tab, { type: "interrupt" });
    await flush();

    expect(runs[0]?.signal.aborted).toBe(true);
    expect(calls.interrupts).toBe(0);
    expect(hub.cards.cards()).toHaveLength(1);
    expect(busyFlips(sent)).toEqual([true, false]);
    hub.cards.cancelAll("done");
    await card;
  });

  it("bash runs the command in the session's folder and hands its output to Claude without starting a turn", async () => {
    const shell: ShellFn = async (command) => ({ command, output: "a.txt\n", exitCode: 0, timedOut: false });
    const seen: string[] = [];
    const { hub, tab, sent } = setup({
      shell: (command, cwd, signal) => {
        seen.push(cwd);
        return shell(command, cwd, signal);
      },
    });
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);

    hub.handle(tab, { type: "bash", command: "  ls  " });
    await flush();

    expect(seen).toEqual(["/tmp/project"]);
    expect(calls.appended).toEqual(["User ran `! ls` (exit 0).\na.txt\n"]);
    expect(calls.sent).toEqual([]);
    expect(busyFlips(sent)).toEqual([true, false]);
    const snap = sent.findLast((m) => m.type === "agui" && m.chunk.type === EventType.MESSAGES_SNAPSHOT);
    expect(JSON.stringify(snap)).toContain("a.txt");
  });

  it("tells main which slash commands the session offers", () => {
    const posted: HostMsg[] = [];
    const { hub } = setup({ onHostMsg: (m) => void posted.push(m) });
    const commands = [{ name: "review", description: "Review the diff", argumentHint: "" }];
    hub.setCommands(commands);
    expect(posted).toEqual([{ type: "commands", commands }]);
  });

  it("stays busy when a command ends after Send now had Claude begin", async () => {
    const { shell, runs } = hangingShell();
    const { hub, tab, sent } = setup({ shell });
    const { agent } = fakeAgent();
    hub.attachAgent({ ...agent, steer: async () => undefined });
    hub.handle(tab, { type: "bash", command: "npm test" });
    hub.handle(tab, { type: "send", text: "Fix what fails", now: true });
    hub.onAgentChunk({ type: EventType.RUN_STARTED } as StreamChunk);
    runs[0]?.signal.dispatchEvent(new Event("abort"));
    await flush();
    expect(busyFlips(sent)).toEqual([true]);
  });

  it("tells main of a queued message's work, unless the result that ended the turn before answers it too", () => {
    const posted: string[] = [];
    const { hub, tab } = setup({ onHostMsg: (m) => void (["work", "idle"].includes(m.type) && posted.push(m.type)) });
    hub.attachAgent(fakeAgent().agent);
    const ended = { type: EventType.RUN_FINISHED, threadId: "t", runId: "r", timestamp: 0 } as StreamChunk;
    const both = () => {
      hub.handle(tab, { type: "send", text: "one" });
      hub.submit("two");
      return posted.splice(0);
    };
    expect(both()).toEqual(["work"]);
    hub.onAgentChunk(ended);
    expect(posted.splice(0)).toEqual(["work"]);
    hub.setBusy(false);
    hub.onAgentChunk(ended);
    expect(both()).toEqual(["work"]);
    hub.setBusy(false);
    for (const chunk of [ended, ended]) hub.onAgentChunk(chunk);
    expect(posted).toEqual([]);
  });

  it("bash sent before Claude Code starts runs once it has", async () => {
    const seen: string[] = [];
    const { hub, tab, sent } = setup({
      shell: async (command) => {
        seen.push(command);
        return { command, output: "", exitCode: 0, timedOut: false };
      },
    });
    hub.handle(tab, { type: "bash", command: "ls" });
    await flush();
    expect(seen).toEqual([]);
    hub.attachAgent(fakeAgent().agent);
    await flush();
    expect(seen).toEqual(["ls"]);
    expect(errors(sent)).toEqual([]);
  });

  it("bash is refused once Claude Code stopped and during a turn, with the command, and reports a shell that fails", async () => {
    const { hub, tab, sent } = setup({
      shell: async () => {
        throw new Error("spawn /bin/zsh ENOENT");
      },
    });
    hub.attachAgent(fakeAgent({ isClosed: true }).agent);
    hub.handle(tab, { type: "bash", command: "ls" });

    const { agent } = fakeAgent();
    hub.attachAgent(agent);
    hub.handle(tab, { type: "bash", command: "ls" });
    await flush();

    hub.handle(tab, { type: "send", text: "hello" });
    hub.handle(tab, { type: "bash", command: "ls" });

    expect(sent.filter((m) => m.type === "error")).toEqual([
      { type: "error", message: AGENT_STOPPED, command: "ls" },
      // It ran, so it stands in the chat.
      { type: "error", message: "spawn /bin/zsh ENOENT" },
      {
        type: "error",
        message: "Wait for Claude to finish, or stop the turn, before running a command.",
        command: "ls",
      },
    ]);
  });

  it("send refuses images or text over the caps back to the tab, and starts no turn", () => {
    const { hub, tab, sent } = setup();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    const png = { mimeType: "image/png", data: "iVBORw0KGgo=" };

    hub.handle(tab, { type: "send", text: "look", images: Array(SESSION_CAPS.images + 1).fill(png) });
    hub.handle(tab, { type: "send", text: "look", images: [{ mimeType: "image/svg+xml", data: "PHN2Zz4=" }] });
    hub.handle(tab, { type: "send", text: "x".repeat(SESSION_CAPS.message + 1) });
    hub.handle(tab, { type: "send", text: " " });

    expect(errors(sent)).toEqual([
      `at most ${SESSION_CAPS.images} images per message`,
      "image 1 must be PNG, JPEG, GIF or WebP",
      `message is longer than ${SESSION_CAPS.message} characters`,
      "message is empty",
    ]);
    expect(calls.sent).toEqual([]);
    expect(busyFlips(sent)).toEqual([]);

    hub.handle(tab, { type: "send", images: [png] });
    expect(calls.sent).toEqual([""]);
  });

  it("tells main the permission mode you change to, once Claude Code took it", async () => {
    const posted: HostMsg[] = [];
    const { hub, tab } = setup({ onHostMsg: (m) => void (m.type === "mode" && posted.push(m)) });
    const setMode = vi.fn(async (mode: string) => mode);
    const { agent } = fakeAgent({ control: { setMode } } as never);
    hub.attachAgent(agent);
    hub.handle(tab, { type: "set-mode", mode: "default" });
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    setMode.mockRejectedValueOnce(new Error("no"));
    hub.handle(tab, { type: "set-mode", mode: "auto" });
    await vi.waitFor(() => expect(setMode).toHaveBeenCalledTimes(2));
    expect(posted).toEqual([{ type: "mode", mode: "default" }]);
    // Reset to my settings: a restart reads them again.
    hub.handle(tab, { type: "set-mode", mode: "auto", own: true });
    await vi.waitFor(() => expect(posted.slice(1)).toEqual([{ type: "mode", mode: null }]));
    // Approving a plan changes it too, and a mode MoonVane never starts a session in isn't kept.
    hub.onMode("acceptEdits", "plan");
    hub.onMode("bypassPermissions", "acceptEdits");
    expect(posted.slice(2)).toEqual([{ type: "mode", mode: "acceptEdits" }]);
  });

  it("says which mode Claude Code runs in while that isn't the one picked", async () => {
    const { hub, tab } = setup({ settings: { mode: "auto" } });
    const mode = () => {
      const { mode: picked, runsIn } = hub.sessionSettings();
      return [picked, runsIn];
    };
    hub.onMode("auto", null);
    expect(mode()).toEqual(["auto", undefined]);
    // Haiku 4.5 has no Auto, so Claude Code leaves it by itself, and comes back with another model.
    hub.onMode("default", "auto");
    expect(mode()).toEqual(["auto", "default"]);
    hub.onMode("auto", "default");
    expect(mode()).toEqual(["auto", undefined]);
    hub.onMode("default", "auto");
    hub.attachAgent(fakeAgent().agent);
    hub.handle(tab, { type: "set-mode", mode: "plan" });
    await vi.waitFor(() => expect(mode()).toEqual(["plan", undefined]));
    // You approved the plan, and with it the mode Claude goes on in.
    hub.onMode("acceptEdits", "plan");
    expect(mode()).toEqual(["acceptEdits", undefined]);
  });

  it("keeps a pick Claude Code left by itself through Plan, and one it took but doesn't run in", async () => {
    const posted: HostMsg[] = [];
    const { hub, tab, sent } = setup({
      settings: { mode: "auto" },
      onHostMsg: (m) => void (m.type === "mode" && posted.push(m)),
    });
    hub.onMode("default", null);
    hub.onMode("plan", "default");
    expect(hub.sessionSettings()).toMatchObject({ mode: "plan" });
    hub.onMode("default", "plan");
    expect(hub.sessionSettings()).toMatchObject({ mode: "auto", runsIn: "default" });
    expect(posted.map((m) => m.type === "mode" && m.mode)).toEqual(["plan", "auto"]);

    let answer: (mode: string) => void = () => undefined;
    const setMode = () =>
      new Promise<string>((resolve) => {
        answer = resolve;
      });
    hub.attachAgent(fakeAgent({ control: { setMode } } as never).agent);
    hub.handle(tab, { type: "set-mode", mode: "acceptEdits" });
    // The window takes the next settings for the answer to its change.
    const before = sent.filter((m) => m.type === "session-settings").length;
    hub.onMode("auto", "default");
    expect(sent.filter((m) => m.type === "session-settings")).toHaveLength(before);
    answer("default");
    await vi.waitFor(() => expect(hub.sessionSettings()).toMatchObject({ mode: "acceptEdits", runsIn: "default" }));
  });

  it("says which model answered a picked one, until you pick again, and nothing for one nobody picked", async () => {
    const { hub, tab } = setup({ settings: { model: "opus" } });
    hub.attachAgent(fakeAgent().agent);
    await flush();
    hub.onAnsweredBy("claude-sonnet-5-6");
    expect(hub.sessionSettings().answeredBy).toBe("claude-sonnet-5-6");
    hub.handle(tab, { type: "set-mode", mode: "plan" });
    await vi.waitFor(() => expect(hub.sessionSettings().answeredBy).toBeUndefined());
    const { hub: other } = setup();
    other.onAnsweredBy("claude-sonnet-5-6");
    expect(other.sessionSettings().answeredBy).toBeUndefined();
  });

  it("says the mode your own settings chose, and still does once Claude Code left it", () => {
    const { hub } = setup();
    hub.onMode("auto", null);
    expect(hub.sessionSettings()).toMatchObject({ mode: null, runsIn: "auto" });
    hub.onMode("default", "auto");
    expect(hub.sessionSettings()).toMatchObject({ mode: "auto", runsIn: "default" });
  });

  it("send with now steers into the running turn, and starts a turn when none runs", () => {
    const { hub, tab } = setup();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);

    hub.handle(tab, { type: "send", text: "first", now: true });
    hub.handle(tab, { type: "send", text: "also this", now: true });

    expect(calls.sent).toEqual(["first"]);
    expect(calls.steered).toEqual(["also this"]);
  });

  it("closes Claude's open question when a message goes in now, unless its answer is on its way", async () => {
    const question = { question: "Which?", header: "Pick", multiSelect: true, options: [] };
    const ask = (hub: SessionHub) =>
      asClaudeCanUseTool(hub.cards)("AskUserQuestion", { questions: [question] }, {
        signal: new AbortController().signal,
        toolUseID: "t",
      } as never) as Promise<PermissionResult>;
    const { hub, tab } = setup();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    hub.handle(tab, { type: "send", text: "first" });
    const closed = ask(hub);

    hub.handle(tab, { type: "send", text: "None of these", now: true });
    expect(calls.steered).toEqual(["None of these"]);
    expect(await closed).toEqual({ behavior: "deny", message: WROTE_INSTEAD });

    const kept = ask(hub);
    const [card] = hub.cards.cards();
    const other = ask(hub);
    hub.handle(tab, { type: "send", text: "And this", now: true, answered: [card?.id] });
    expect(calls.steered).toEqual(["None of these", "And this"]);
    expect(await other).toEqual({ behavior: "deny", message: WROTE_INSTEAD });
    hub.handle(tab, { type: "answer", id: card?.id, answer: { answers: { "Which?": "This one" } } });
    expect(await kept).toMatchObject({ behavior: "allow", updatedInput: { answers: { "Which?": "This one" } } });
  });

  it("closes what waits only once Claude Code has the message, so Claude never goes on without it", async () => {
    let taken = () => {};
    const { hub, tab } = setup();
    const { agent } = fakeAgent({ steer: () => new Promise<void>((resolve) => (taken = resolve)) });
    hub.attachAgent(agent);
    hub.handle(tab, { type: "send", text: "first" });
    const denied = asClaudeCanUseTool(hub.cards)("Bash", { command: "rm -rf .next" }, {
      signal: new AbortController().signal,
      toolUseID: "t",
    } as never) as Promise<PermissionResult>;
    hub.handle(tab, { type: "send", text: "Keep it", now: true });
    await new Promise(setImmediate);
    expect(hub.cards.cards()).toHaveLength(1);
    taken();
    expect(await denied).toEqual({ behavior: "deny", message: WROTE_INSTEAD });
  });

  it("denies an approval when a message goes in now, but not a subagent's or one whose answer is on its way", async () => {
    const { hub, tab } = setup();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    hub.handle(tab, { type: "send", text: "first" });
    const run = (command: string, agentID?: string) =>
      asClaudeCanUseTool(hub.cards)("Bash", { command }, {
        signal: new AbortController().signal,
        toolUseID: command,
        ...(agentID ? { agentID } : {}),
      } as never) as Promise<PermissionResult>;
    const denied = run("rm -rf .next");
    const held = run("npm test");
    void run("npm run lint", "a1");
    const [, answered, subagents] = hub.cards.cards();
    // Whatever it says, only Allow lets a command run.
    hub.handle(tab, { type: "send", text: "Yes, go ahead", now: true, answered: [answered?.id] });
    expect(calls.steered).toEqual(["Yes, go ahead"]);
    expect(await denied).toEqual({ behavior: "deny", message: WROTE_INSTEAD });
    expect(hub.cards.cards()).toEqual([answered, subagents]);
    hub.handle(tab, { type: "answer", id: answered?.id, answer: { decision: "allow" } });
    expect(await held).toMatchObject({ behavior: "allow" });
  });

  it("closes a surface Claude waits for when a message goes in now, and no other surface", async () => {
    const { hub, tab } = setup();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    hub.handle(tab, { type: "send", text: "first" });
    const { broker } = hub.surfaces;
    await broker.open({ dsl: 'surface "shown" wait=false { text "x" }' });
    void broker.open({ dsl: 'surface "sub" wait=true { text "x" }', asker: { kind: "subagent", id: "a1" } });
    const asked = broker.open({ dsl: 'surface "asked" wait=true { text "x" }' });
    hub.handle(tab, { type: "send", text: "And this", now: true, answered: ["asked"] });
    expect(broker.waitingSurfaces().map((s) => s.id)).toEqual(["sub", "asked"]);
    hub.handle(tab, { type: "send", text: "Show it for a refund", now: true });
    expect(await asked).toEqual({ ok: true, status: "cancelled", id: "asked", reason: WROTE_INSTEAD });
    expect(broker.snapshot().map((s) => s.id)).toEqual(["shown", "sub"]);
    expect(calls.steered).toEqual(["And this", "Show it for a refund"]);
  });

  it("keeps a turn's calls in it when a message is sent before the window hears that it runs", () => {
    for (const early of [false, true]) {
      const { hub, tab, sent } = setup({});
      const { agent, calls } = fakeAgent();
      if (!early) hub.attachAgent(agent);
      hub.handle(tab, { type: "send", text: "Run the tests" });
      hub.handle(tab, { type: "send", text: "Only the fast ones" });
      if (early) hub.attachAgent(agent);
      expect(calls).toMatchObject({ sent: ["Run the tests"], steered: ["Only the fast ones"] });
      const snap = sent.findLast((m) => m.type === "agui" && m.chunk.type === EventType.MESSAGES_SNAPSHOT);
      const second = (snap as unknown as { chunk: { messages: UIMessage[] } }).chunk.messages.at(-1);
      // A turn of its own would be over, with the running command under it as stopped.
      expect(second?.metadata).toEqual({ [STEERED_FLAG]: true });
    }
  });

  it("tells main each time Claude gets work, and not of a command the user runs", async () => {
    const posted: string[] = [];
    const { hub, tab } = setup({
      onHostMsg: (m) => void posted.push(m.type),
      shell: async (command) => ({ command, output: "", exitCode: 0, timedOut: false }),
    });
    const works = () => posted.filter((t) => t === "work").length;
    hub.attachAgent(fakeAgent().agent);
    hub.handle(tab, { type: "bash", command: "git push" });
    await new Promise((r) => setImmediate(r));
    expect(works()).toBe(0);
    hub.handle(tab, { type: "send", text: "first" });
    expect(works()).toBe(1);
    hub.handle(tab, { type: "send", text: "also this", now: true });
    expect(works()).toBe(2);
    // What a surface sends meanwhile is work once its turn starts.
    hub.submit("next");
    expect(works()).toBe(2);
    hub.onAgentChunk({ type: EventType.RUN_FINISHED, threadId: "t", runId: "r", timestamp: 0 } as StreamChunk);
    expect(works()).toBe(3);
  });

  it("tells main a message went to Claude when it does, sent as usual, into the running turn or held for the agent", () => {
    const sent: string[] = [];
    const { hub, tab } = setup({ onHostMsg: (m) => void (m.type === "sent" && sent.push(m.text)) });
    hub.handle(tab, { type: "send", text: "first" });
    expect(sent).toEqual([]);
    hub.attachAgent(fakeAgent().agent);
    expect(sent).toEqual(["first"]);
    hub.handle(tab, { type: "send", text: "also this", now: true });
    hub.handle(tab, { type: "send", text: "next" });
    expect(sent).toEqual(["first", "also this", "next"]);
  });

  it("tells main which call is under way, in Claude's words for a command", () => {
    const told: unknown[] = [];
    const { hub } = setup({ onHostMsg: (m) => void (m.type === "doing" && told.push(m.call)) });
    const chunk = (type: string, more: object = {}) => hub.onAgentChunk({ type, ...more } as unknown as StreamChunk);
    const input = { command: "npm test", description: "Run the tests" };
    chunk(EventType.TOOL_CALL_START, { toolCallId: "a", toolCallName: "Bash" });
    expect(told).toEqual([]);
    chunk(EventType.TOOL_CALL_END, { toolCallId: "a", toolCallName: "Bash", input });
    chunk(EventType.TOOL_CALL_END, {
      toolCallId: "b",
      toolCallName: "mcp__x__file",
      input: { description: "An issue" },
    });
    chunk(EventType.TOOL_CALL_RESULT, { toolCallId: "b", content: "" });
    chunk(EventType.RUN_FINISHED);
    chunk(EventType.RUN_FINISHED);
    const bash = { name: "Bash", description: "Run the tests" };
    expect(told).toEqual([bash, { name: "mcp__x__file" }, bash, null]);
  });

  it("tells main what runs in the background each time that changes, and not at each step of it", () => {
    const told: HostMsg[] = [];
    const { hub } = setup({ onHostMsg: (m) => void (m.type === "background" && told.push(m)) });
    const its = { kind: "agent", description: "Look around" };
    const task = (id: string, status: "running" | "completed") => ({
      ...its,
      id,
      status,
      startedAt: "2026-12-23T10:00:00.000Z",
      endedAt: null,
      summary: null,
    });
    hub.setBackgroundTasks([task("a", "running")]);
    hub.setBackgroundTasks([{ ...task("a", "running"), summary: "Read 3 files" }]);
    hub.setBackgroundTasks([task("a", "completed"), task("b", "running")]);
    const startedAt = Date.parse("2026-12-23T10:00:00.000Z");
    expect(told).toEqual(["a", "b"].map((id) => ({ type: "background", tasks: [{ ...its, id, startedAt }] })));
    hub.setBackgroundTasks([{ ...task("b", "running"), server: true }]);
    expect(told.at(-1)).toMatchObject({ tasks: [{ id: "b", server: true }] });
    hub.setBackgroundTasks([task("a", "completed"), task("b", "completed")]);
    expect(told.at(-1)).toEqual({ type: "background", tasks: [] });
    expect(told).toHaveLength(4);
  });

  describe("what Claude asks at the end of the chat", () => {
    const chunk = (more: object) => ({ threadId: "t", runId: "r", timestamp: 7, ...more }) as unknown as StreamChunk;
    function asking(now = () => 7) {
      const told: HostMsg[] = [];
      const all = setup({
        clock: { now, setTimeout, clearTimeout } as unknown as Clock,
        onHostMsg: (m) => void (m.type === "asked" && told.push(m)),
        shell: async (command) => ({ command, output: "", exitCode: 0, timedOut: false }),
      });
      all.hub.attachAgent(fakeAgent().agent);
      const replies = (text: string, end: object = { type: EventType.RUN_FINISHED }) => {
        all.hub.handle(all.tab, { type: "send", text: "go on" });
        all.hub.onAgentChunk(chunk({ type: EventType.TEXT_MESSAGE_START, messageId: text, role: "assistant" }));
        all.hub.onAgentChunk(chunk({ type: EventType.TEXT_MESSAGE_CONTENT, messageId: text, delta: text }));
        all.hub.onAgentChunk(chunk({ type: EventType.TEXT_MESSAGE_END, messageId: text }));
        all.hub.onAgentChunk(chunk(end));
        all.hub.setBusy(false);
      };
      return { ...all, told, replies };
    }
    const which = { type: "asked", asked: { question: "Which one?", at: 7 } };
    const none = { type: "asked", asked: null };

    it("is told to main when the turn ends, and gone with your next message", () => {
      const { hub, tab, told, replies } = asking();
      replies("Two ways. Which one?");
      expect(told).toEqual([which]);
      hub.handle(tab, { type: "send", text: "The first" });
      expect(told).toEqual([which, none]);
    });

    it("is gone when you run a command, and when Claude goes on by itself", () => {
      const first = asking();
      first.replies("Which one?");
      first.hub.handle(first.tab, { type: "bash", command: "git status" });
      expect(first.told).toEqual([which, none]);
      const second = asking();
      second.replies("Which one?");
      second.hub.onAgentChunk(chunk({ type: EventType.RUN_STARTED }));
      expect(second.told).toEqual([which, none]);
    });

    it("is nothing after a statement or a turn you stopped", () => {
      const { told, replies } = asking();
      replies("Both are done.");
      replies("Which one?", { type: EventType.RUN_ERROR, message: "", code: STOPPED_CODE });
      expect(told).toEqual([]);
    });

    it("is read again from the stored chat when the session starts again", () => {
      const { hub, told } = asking();
      const turn = { [TURN_FLAG]: { startedAt: 1, endedAt: 7, end: "done", stored: true } };
      const said = (role: "user" | "assistant", content: string, more: object = {}) =>
        ({ id: content, role, parts: [{ type: "text", content }], ...more }) as UIMessage;
      const history = [said("user", "Do it", { metadata: turn }), said("assistant", "Which one?")];
      hub.reset(CONTEXT, history);
      expect(told).toEqual([which]);
      // Answered, but Claude hadn't replied yet.
      hub.reset(CONTEXT, [...history, said("user", "The first")]);
      expect(told).toEqual([which, none]);
      // A stuck session reports to its coordinator, and still asks.
      const report = {
        type: "tool-call",
        id: "r",
        name: REPORT_TOOL,
        arguments: "{}",
        state: "input-complete",
      } as const;
      hub.reset(CONTEXT, [...history, { id: "r", role: "assistant", parts: [report] }]);
      expect(told).toEqual([which, none, which]);
    });

    it("is what it reported, with its answers, until you write or it reports again, also after a restart", () => {
      const { hub, told } = asking();
      const turn = { [TURN_FLAG]: { startedAt: 1, endedAt: 7, end: "done", stored: true } };
      const you = (id: string): UIMessage => ({
        ...{ id, role: "user", metadata: turn },
        parts: [{ type: "text", content: "Do it" }],
      });
      const asks = { question: "Change both?", answers: ["Yes", "No"] };
      const report = (id: string, more: object, closing: string): UIMessage => ({
        ...{ id, role: "assistant" },
        parts: [
          {
            ...{ type: "tool-call", id, name: REPORT_TOOL, arguments: "", state: "input-complete" },
            input: { done: "It", left: "", learned: "", ...more },
          },
          { type: "tool-result", toolCallId: id, content: "", state: "complete" },
          { type: "text", content: closing },
        ],
      });
      const wentOn: UIMessage = {
        id: "on",
        role: "assistant",
        parts: [{ type: "text", content: "The build passed." }],
      };
      const its = { type: "asked", asked: { ...asks, at: 7 } };
      const first = [you("a"), report("r", { asks }, "Two things are as they were. Or not?")];
      hub.reset(CONTEXT, first);
      expect(told).toEqual([its]);
      hub.reset(CONTEXT, [...first, wentOn]);
      expect(told).toEqual([its]);
      hub.reset(CONTEXT, [...first, you("b"), wentOn]);
      expect(told).toEqual([its, none]);
      hub.reset(CONTEXT, first);
      hub.reset(CONTEXT, [...first, report("s", {}, "All is in.")]);
      expect(told).toEqual([its, none, its, none]);
    });

    it("waits as it did when Claude went on by itself, also when that was stopped or failed", () => {
      let at = 7;
      const { hub, told, tab } = asking(() => at);
      const input = { done: "It", left: "", learned: "", asks: { question: "Change both?", answers: ["Yes", "No"] } };
      hub.handle(tab, { type: "send", text: "Do it" });
      const call = { toolCallId: "r", toolCallName: REPORT_TOOL, toolName: REPORT_TOOL };
      hub.onAgentChunk(chunk({ type: EventType.TOOL_CALL_START, ...call }));
      hub.onAgentChunk(chunk({ type: EventType.TOOL_CALL_ARGS, ...call, delta: JSON.stringify(input) }));
      hub.onAgentChunk(chunk({ type: EventType.TOOL_CALL_END, ...call }));
      hub.onAgentChunk(chunk({ type: EventType.TOOL_CALL_RESULT, ...call, messageId: "x", content: "Sent" }));
      hub.onAgentChunk(chunk({ type: EventType.RUN_FINISHED }));
      hub.setBusy(false);
      const its = { type: "asked", asked: { ...input.asks, at: 7 } };
      expect(told).toEqual([its]);
      for (const end of [
        { type: EventType.RUN_FINISHED },
        { type: EventType.RUN_ERROR, message: "Overloaded" },
        { type: EventType.RUN_ERROR, message: "", code: STOPPED_CODE },
      ]) {
        at += 10;
        hub.onAgentChunk(chunk({ type: EventType.RUN_STARTED }));
        expect(told.at(-1)).toEqual(none);
        hub.onAgentChunk(chunk(end));
        hub.setBusy(false);
        expect(told.at(-1)).toEqual(its);
      }
      hub.handle(tab, { type: "send", text: "Yes" });
      expect(told.at(-1)).toEqual(none);
    });
  });

  it("shows what Claude was given to know, in the turn that runs or on its own, and starts no turn for it", () => {
    const { hub, tab, sent } = setup();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    const append = vi.fn();
    const chat = () => {
      const snap = sent.findLast((m) => m.type === "agui" && m.chunk.type === EventType.MESSAGES_SNAPSHOT);
      const { messages } = (snap as unknown as { chunk: { messages: UIMessage[] } }).chunk;
      return messages.map((m) => [m.parts[0]?.type === "text" && m.parts[0].content, m.metadata?.[STEERED_FLAG]]);
    };
    hub.addContext({ append }, "Push 2 came");
    expect(chat()).toEqual([["Push 2 came", undefined]]);
    expect(busyFlips(sent)).toEqual([]);
    hub.handle(tab, { type: "send", text: "Why?" });
    hub.addContext({ append }, "Push 3 came");
    expect(chat().at(-1)).toEqual(["Push 3 came", true]);
    expect(append.mock.calls.map(([text]) => text)).toEqual(["Push 2 came", "Push 3 came"]);
    expect(calls.sent).toEqual(["Why?"]);
  });

  it("says who wrote what Claude was given to know, when that isn't the user", () => {
    const onSaid = vi.fn();
    const { hub, sent } = setup({ onSaid });
    const append = vi.fn();
    const by = { who: "moonvane", label: "notes" } as const;
    hub.addContext({ append }, "- Reports: 1 line", by);
    const [text, id] = append.mock.calls[0] ?? [];
    expect(text).toBe("Message from MoonVane, not from the person you work for:\n\n- Reports: 1 line");
    // Kept for after a restart, when it would stand as the user's own.
    expect(onSaid).toHaveBeenCalledExactlyOnceWith(id, by);
    const snap = sent.findLast((m) => m.type === "agui" && m.chunk.type === EventType.MESSAGES_SNAPSHOT);
    const { messages } = (snap as unknown as { chunk: { messages: UIMessage[] } }).chunk;
    expect(messages).toMatchObject([{ id, parts: [{ content: "- Reports: 1 line" }], metadata: { [SAID_FLAG]: by } }]);
  });

  describe("the surfaces a rewind brings back", () => {
    const PLAN = 'surface "plan" wait=false { text "x" }';
    /** A running turn, and the messages sent since with the ids the agent got for them. */
    function running(opts: Partial<SessionHubOptions> = {}) {
      const { hub, tab } = setup(opts);
      const ids = new Map<string, string>();
      const keep = (text: string, id = "") => void ids.set(text, id);
      const { agent } = fakeAgent({
        send: (text, _run, _images, id) => keep(text, id),
        steer: async (text, _images, id) => keep(text, id),
        append: (text, id) => keep(text, id),
      });
      hub.attachAgent(agent);
      hub.handle(tab, { type: "send", text: "first" });
      const chunk = (type: EventType, toolCallId = "c1") =>
        hub.onAgentChunk({
          type,
          toolCallId,
          toolCallName: "surface_open",
          content: "",
          timestamp: 1,
        } as unknown as StreamChunk);
      const rewind = (text: string) => {
        hub.reset({ ...CONTEXT });
        hub.surfaces.broker.rewindTo(ids.get(text) ?? "", new Map());
        return hub.surfaces.broker.snapshot().map((s) => s.id);
      };
      return { hub, tab, chunk, rewind };
    }

    it("are those the turns before a queued message left, without the reply that message is", async () => {
      const { hub, tab, chunk, rewind } = running();
      const { broker } = hub.surfaces;
      await broker.open({ dsl: PLAN });
      const asked = broker.open({ dsl: 'surface "asked" wait=true { text "x" }' });
      const reply = 'reply "plan" { pick "b" }';
      hub.handle(tab, { type: "surface-reply", id: "plan", reply });
      await broker.open({ dsl: 'surface "late" wait=false { text "x" }' });
      // Claude gets this one in the turn that runs, before the message.
      hub.handle(tab, { type: "surface-reply", id: "asked", reply: 'reply "asked" { pick "a" }' });
      await asked;
      chunk(EventType.RUN_FINISHED);
      await broker.open({ dsl: 'surface "after" wait=false { text "x" }' });

      expect(rewind(reply)).toEqual(["plan", "late"]);
      expect(broker.lastReply("plan")).toBeUndefined();
      expect(broker.lastReply("asked")?.pick).toEqual(["a"]);
    });

    it("are those the tool calls under way opened, for a message sent into the turn", async () => {
      const { hub, tab, chunk, rewind } = running();
      chunk(EventType.TOOL_CALL_START, "a");
      chunk(EventType.TOOL_CALL_START, "b");
      hub.handle(tab, { type: "send", text: "also this", now: true });
      chunk(EventType.TOOL_CALL_RESULT, "a");
      hub.handle(tab, { type: "send", text: "and that", now: true });
      await hub.surfaces.broker.open({ dsl: PLAN });
      chunk(EventType.TOOL_CALL_RESULT, "b");
      await hub.surfaces.broker.open({ dsl: 'surface "after" wait=false { text "x" }' });
      chunk(EventType.TOOL_CALL_RESULT, "c");
      chunk(EventType.RUN_FINISHED);

      expect(rewind("also this")).toEqual(["plan"]);
    });

    it("are those at the send, for a message sent while only a command runs", async () => {
      const { hub, tab, chunk, rewind } = running({ shell: () => new Promise(() => undefined) });
      chunk(EventType.RUN_FINISHED);
      hub.setBusy(false);
      await hub.surfaces.broker.open({ dsl: 'surface "before" wait=false { text "x" }' });
      hub.handle(tab, { type: "bash", command: "sleep 9" });
      hub.handle(tab, { type: "send", text: "also this", now: true });
      await hub.surfaces.broker.open({ dsl: PLAN });
      chunk(EventType.TOOL_CALL_RESULT);

      expect(rewind("also this")).toEqual(["before"]);
    });

    it("are those at the command, for a `!` command", async () => {
      const shell: ShellFn = async (command) => ({ command, output: "", exitCode: 0, timedOut: false });
      const { hub, tab, chunk, rewind } = running({ shell });
      chunk(EventType.RUN_FINISHED);
      hub.setBusy(false);
      await hub.surfaces.broker.open({ dsl: PLAN });
      hub.handle(tab, { type: "bash", command: "ls" });
      await flush();
      await hub.surfaces.broker.open({ dsl: 'surface "after" wait=false { text "x" }' });

      expect(rewind("User ran `! ls` (exit 0).")).toEqual(["plan"]);
    });

    it("stay as Claude read them when another message is sent into the turn right after", async () => {
      const { hub, tab, chunk, rewind } = running();
      hub.handle(tab, { type: "send", text: "also this", now: true });
      chunk(EventType.TOOL_CALL_RESULT);
      hub.handle(tab, { type: "send", text: "and that", now: true });
      chunk(EventType.TEXT_MESSAGE_START);
      await hub.surfaces.broker.open({ dsl: PLAN });
      chunk(EventType.TOOL_CALL_RESULT);

      expect(rewind("also this")).toEqual([]);
    });
  });

  it("rewind asks for the cut at the message, says in the chat why it failed, and ignores a message without an id", async () => {
    const asked: [string, readonly string[]][] = [];
    const { hub, tab, sent } = setup({
      onRewind: async (id, files) => {
        asked.push([id, files]);
        if (id === "gone") throw new Error("That message is not in the saved session, so it cannot be rewound to.");
      },
    });

    hub.handle(tab, { type: "rewind", messageId: "m-1", files: ["b.txt", 3] });
    hub.handle(tab, { type: "rewind", messageId: "gone" });
    hub.handle(tab, { type: "rewind", messageId: 7 });
    await flush();

    expect(asked).toEqual([
      ["m-1", ["b.txt"]],
      ["gone", []],
    ]);
    expect(JSON.stringify(sent.at(-1))).toContain("Couldn't rewind: That message is not in the saved session");
  });

  it("stop-subagent stops that subagent's task, and refuses one the session does not have", async () => {
    const { hub, tab, sent } = setup();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    hub.setSubagent(subagent());

    hub.handle(tab, { type: "stop-subagent", id: "task-1" });
    hub.handle(tab, { type: "stop-subagent", id: "task-9" });
    hub.handle(tab, { type: "stop-subagent" });
    await flush();

    expect(calls.stopped).toEqual(["task-1"]);
    expect(errors(sent)).toEqual(["No such subagent."]);
  });

  it("subagent-note starts a turn about the subagent with the pinned steps, and confirms it to the tab", () => {
    const { hub, tab, sent } = setup();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    hub.setSubagent(subagent());

    hub.handle(tab, { type: "subagent-note", id: "task-1", text: "Look in lib too", pins: [1, "0"] });
    hub.handle(tab, { type: "subagent-note", id: "task-1" });

    expect(calls.sent).toHaveLength(1);
    expect(calls.sent[0]).toContain("About subagent Explore · Find the auth code (task task-1): Look in lib too");
    expect(calls.sent[0]).toContain("> Grep · login (done)");
    expect(calls.sent[0]).not.toContain("Looking in src");
    expect(sent).toContainEqual({ type: "subagent-note-sent", id: "task-1" });
    expect(errors(sent)).toEqual([]);
  });

  it("set-model, set-effort and set-mode switch the running query and tell every tab the value in effect", async () => {
    const { hub, tab, sent } = setup();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    await flush();

    hub.handle(tab, { type: "set-model", model: "opus" });
    await flush();
    hub.handle(tab, { type: "set-effort", effort: "high" });
    await flush();
    hub.handle(tab, { type: "set-mode", mode: "plan" });
    await flush();
    hub.handle(tab, { type: "set-model", model: null });
    await flush();

    expect(calls.control).toEqual([
      ["model", "opus"],
      ["effort", "high"],
      ["mode", "plan"],
      ["model", null],
    ]);
    const last = sent.findLast((m) => m.type === "session-settings");
    expect(last?.type === "session-settings" ? last.settings : null).toMatchObject({
      model: null,
      effort: "high",
      mode: "plan",
    });
  });

  it("keeps the window's size over a rewind, until the new Claude Code has answered", () => {
    const { hub, sent } = setup();
    const reads = (tokens: number, max: number, more: { early?: true; model?: string } = {}) => {
      const { early, model = "claude-haiku-5-5" } = more;
      const context = { tokens, max, percent: (tokens / max) * 100, autoCompact: max - 33_000, parts: { error: "" } };
      hub.setUsage({ fields: { model, context }, ...(early && { early }) });
      const said = sent.findLast((m) => m.type === "usage");
      const { max: shown, percent, autoCompact } = (said?.type === "usage" && said.usage.context) || {};
      return [shown, Math.round(percent ?? 0), autoCompact];
    };
    expect(reads(40_000, 1_000_000, { early: true })).toEqual([1_000_000, 4, 967_000]);
    expect(reads(60_000, 400_000)).toEqual([400_000, 15, 367_000]);
    expect(reads(48_000, 1_000_000, { early: true })).toEqual([400_000, 12, 367_000]);
    expect(reads(48_000, 500_000)).toEqual([500_000, 10, 467_000]);
    expect(reads(48_000, 1_000_000, { early: true, model: "claude-opus-5-6" })).toEqual([1_000_000, 5, 967_000]);
  });

  it("starts after a restart with the window a session before it had with that model", () => {
    const kept = new Map<string, { max: number; autoCompact: number | null }>([
      ["claude-haiku-5-5", { max: 400_000, autoCompact: 367_000 }],
    ]);
    const windows = {
      of: (model: string) => kept.get(model) ?? null,
      keep: (model: string, { max, autoCompact }: { max: number; autoCompact: number | null }) =>
        void kept.set(model, { max, autoCompact }),
    };
    const { hub, sent } = setup({ windows });
    const reads = (model: string, max: number, early?: true) => {
      const context = { tokens: 68_000, max, percent: 7, autoCompact: null, parts: { error: "" } };
      hub.setUsage({ fields: { model, context }, ...(early && { early }) });
      const said = sent.findLast((m) => m.type === "usage");
      return said?.type === "usage" ? said.usage.context : null;
    };
    expect(reads("claude-haiku-5-5", 1_000_000, true)).toMatchObject({
      max: 400_000,
      percent: 17,
      autoCompact: 367_000,
    });
    expect(reads("claude-opus-5-6", 1_000_000, true)).toMatchObject({ max: 1_000_000, percent: 7 });
    expect([...kept.keys()]).toEqual(["claude-haiku-5-5"]);
    reads("claude-opus-5-6", 500_000);
    expect(kept.get("claude-opus-5-6")).toEqual({ max: 500_000, autoCompact: null });
  });

  it("takes a `/model` that is typed for a pick, and leaves the change to Claude Code", async () => {
    const { hub, tab } = setup();
    const { agent, calls } = fakeAgent();
    if (agent.control)
      agent.control.models = async () => [...MODELS, { ...MODELS[0], value: "default" } as ModelOption];
    hub.attachAgent(agent);
    await flush();
    const typed = (text: string) => {
      hub.handle(tab, { type: "send", text });
      hub.setBusy(false);
      return hub.sessionSettings().model;
    };
    expect(typed("/model opus")).toBe("opus");
    expect(typed("/model")).toBe("opus");
    expect(typed("/model no-such-model")).toBe("opus");
    expect(typed("Say what /model haiku does")).toBe("opus");
    expect(typed("/model default")).toBeNull();
    expect(calls.control).toEqual([]);
    expect(calls.sent).toContain("/model opus");
  });

  it("shows a resumed session's own model, unless that is the default or one picked at the start", async () => {
    const row = (value: string, resolvedModel: string) => ({ ...MODELS[0], value, resolvedModel }) as ModelOption;
    const shown = async (ranOn: string | null, models: ModelOption[], picked: string | null = null) => {
      const { hub } = setup({ settings: { model: picked } });
      hub.goesOnWith(ranOn);
      const { agent } = fakeAgent();
      if (agent.control) agent.control.models = async () => models;
      hub.attachAgent(agent);
      await flush();
      return hub.sessionSettings().model;
    };
    const models = [
      row("default", "claude-opus-5-6[1m]"),
      row("sonnet[1m]", "claude-sonnet-5-6[1m]"),
      row("sonnet", "claude-sonnet-5-6"),
      row("haiku", "claude-haiku-5-5-20260301"),
    ];
    expect(await shown("claude-sonnet-5-6", models)).toBe("sonnet");
    expect(await shown("claude-haiku-5-5", models)).toBe("haiku");
    expect(await shown("claude-opus-5-6", models)).toBeNull();
    expect(await shown("claude-older", models)).toBeNull();
    expect(await shown(null, models)).toBeNull();
    expect(await shown("claude-sonnet-5-6", models, "haiku")).toBe("haiku");
  });

  it("drops a setting of the wrong type, and sends a refused one back as an error", async () => {
    const { hub, tab, sent } = setup();
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    await flush();

    hub.handle(tab, { type: "set-model", model: 4 });
    hub.handle(tab, { type: "set-effort", effort: false });
    hub.handle(tab, { type: "set-mode" });
    hub.handle(tab, { type: "set-mode", mode: "bypassPermissions" });
    await flush();

    expect(calls.control).toEqual([]);
    expect(errors(sent)).toEqual(["mode must be one of: default, acceptEdits, plan, auto"]);
  });
});

describe("SessionHub of a read-only session", () => {
  it("refuses a change of mode and a `! <cmd>` run with the reason, and still takes a model and a message", async () => {
    const ran: string[] = [];
    const shell: ShellFn = async (command) => {
      ran.push(command);
      return { command, output: "", exitCode: 0, timedOut: false };
    };
    const { hub, tab, sent } = setup({ shell, settings: { mode: "acceptEdits", readOnly: true } });
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    await flush();
    expect(hub.sessionSettings()).toMatchObject({ mode: "dontAsk", readOnly: true });

    hub.handle(tab, { type: "set-mode", mode: "acceptEdits" });
    hub.handle(tab, { type: "bash", command: "touch x" });
    hub.handle(tab, { type: "set-model", model: "opus" });
    hub.handle(tab, { type: "send", text: "What does this change?" });
    await flush();

    const reason = "Read-only: a teammate's pull request";
    expect(sent.filter((m) => m.type === "error")).toEqual([
      { type: "error", message: reason },
      { type: "error", message: reason, command: "touch x" },
    ]);
    expect(ran).toEqual([]);
    expect(calls.control).toEqual([["model", "opus"]]);
    expect(calls.sent).toEqual(["What does this change?"]);
    expect(hub.sessionSettings().mode).toBe("dontAsk");
  });
});

describe("SessionHub agent events", () => {
  it("cuts a long tool result in its middle before it reaches the tabs, so its first and last lines stay", () => {
    const { hub, sent } = setup();
    hub.onAgentChunk({
      type: EventType.TOOL_CALL_RESULT,
      toolCallId: "t1",
      messageId: "m1",
      content: `Exit code 1\n${"x".repeat(SESSION_CAPS.value)}\nTests  1 failed`,
      timestamp: 0,
    } as StreamChunk);

    const chunk = sent.find((m) => m.type === "agui")?.chunk as { content: string };
    expect(chunk.content).toHaveLength(SESSION_CAPS.value + 3);
    expect(chunk.content).toMatch(/^Exit code 1\nx+\n…\nx+\nTests {2}1 failed$/);
  });

  it("a failed turn leaves a notice that says why, and none for a stop or when the agent stopped", () => {
    const runError = (message: string, code?: string) =>
      ({ type: EventType.RUN_ERROR, message, timestamp: 0, ...(code ? { code } : {}) }) as StreamChunk;

    const failed = setup();
    failed.hub.onAgentChunk(runError("Overloaded"));
    expect(notices(failed.sent)).toEqual(["The turn ended with an error: Overloaded"]);

    const blank = setup();
    blank.hub.onAgentChunk(runError("  "));
    expect(notices(blank.sent)).toEqual(["The turn ended with an error."]);

    const stopped = setup();
    stopped.hub.onAgentChunk(runError("", STOPPED_CODE));
    expect(notices(stopped.sent)).toEqual([]);

    const gone = setup();
    gone.hub.onAgentChunk(runError("closed", "agent_stopped"));
    expect(notices(gone.sent)).toEqual([]);
  });

  it("a rejected token marks sign-in failed and says how to get a new one", () => {
    const { hub, sent } = setup();
    hub.onAgentChunk({
      type: EventType.RUN_ERROR,
      message: "Not logged in · Please run /login",
      timestamp: 0,
    } as StreamChunk);

    const auth = sent.find((m) => m.type === "auth");
    expect(auth).toMatchObject({ type: "auth", auth: "failed" });
    expect(notices(sent)[0]).toContain("Run `claude setup-token`");
  });

  it("a session on Claude Code's own login says to sign in there when that runs out", () => {
    const { hub, sent } = setup({ ownLogin: true });
    hub.onAgentChunk({ type: EventType.RUN_ERROR, message: "Login expired", timestamp: 0 } as StreamChunk);
    expect(notices(sent)[0]).toContain("Run `claude auth login`");
    expect(notices(sent)[0]).not.toContain("setup-token");
  });

  it("when Claude Code exits, the cards are denied, the turn ends and the tabs learn why", async () => {
    const { hub, tab, sent } = setup();
    const { agent } = fakeAgent();
    hub.attachAgent(agent);
    hub.handle(tab, { type: "send", text: "hello" });
    const card = askBash(hub);

    hub.onAgentExit(new Error("exit code 1"));

    expect(await card).toEqual({ behavior: "deny", message: "The app stopped." });
    expect(hub.isStopped).toBe(true);
    expect(busyFlips(sent)).toEqual([true, false]);
    expect(sent).toContainEqual({ type: "stopped", resumable: false });
    expect(notices(sent)).toEqual(["Claude Code stopped: exit code 1"]);
  });

  it("reset denies the cards, starts a new thread with the given history and holds sends for the next agent", async () => {
    const { hub, tab, sent } = setup();
    const old = fakeAgent();
    hub.attachAgent(old.agent);
    const card = askBash(hub);
    const thread = hub.threadId;
    const history: UIMessage[] = [{ id: "u1", role: "user", parts: [{ type: "text", content: "earlier" }] }];

    hub.reset({ ...CONTEXT, sessionId: "s-2" }, history);

    expect(await card).toEqual({ behavior: "deny", message: "The user switched to another session." });
    const hello = sent.findLast((m) => m.type === "hello");
    expect(hello).toMatchObject({ type: "hello", stopped: false, busy: false, context: { sessionId: "s-2" } });
    expect(hello?.type === "hello" ? hello.threadId : thread).not.toBe(thread);
    expect(hello?.type === "hello" ? hello.messages.map((m) => m.id) : []).toEqual(["u1"]);

    hub.handle(tab, { type: "send", text: "next" });
    const next = fakeAgent();
    hub.attachAgent(next.agent);
    expect(old.calls.sent).toEqual([]);
    expect(next.calls.sent).toEqual(["next"]);
  });

  it("reset keeps the stage for a resume as it was, before it closes the surfaces", async () => {
    const onStage = vi.fn<NonNullable<SessionHubOptions["onStage"]>>();
    const { hub } = setup({ onStage });
    await hub.surfaces.broker.open({ dsl: 'surface "plan" wait=false { text "x" }' });
    hub.reset({ ...CONTEXT, sessionId: "s-2" });
    expect(onStage.mock.calls.map(([id, stage]) => [id, stage.map((s) => s.id)])).toEqual([["s-1", ["plan"]]]);
  });

  it("a `!` command's output from before a reset reaches neither the new transcript nor the old agent", async () => {
    const { shell, runs } = hangingShell();
    const { hub, tab, sent } = setup({ shell });
    const { agent, calls } = fakeAgent();
    hub.attachAgent(agent);
    hub.handle(tab, { type: "bash", command: "make" });

    hub.reset({ ...CONTEXT, sessionId: "s-2" });
    sent.length = 0;
    hub.handle(tab, { type: "interrupt" });
    await flush();

    expect(runs[0]?.signal.aborted).toBe(true);
    expect(calls.appended).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("reports total queued user messages across connected tabs and clears a disconnected tab's count", () => {
    const hostMsgs: HostMsg[] = [];
    const hub = new SessionHub({ context: CONTEXT, onHostMsg: (m) => hostMsgs.push(m) });
    const tab1 = { send: () => undefined };
    const tab2 = { send: () => undefined };
    hub.connect(tab1);
    hub.connect(tab2);

    hub.handle(tab1, { type: "queued", count: 1 });
    hub.handle(tab1, { type: "queued", count: 1 });
    hub.handle(tab2, { type: "queued", count: 2 });
    hub.disconnect(tab2);
    hub.handle(tab1, { type: "queued", count: 0 });

    expect(hostMsgs.filter((m) => m.type === "queued")).toEqual([
      { type: "queued", count: 1 },
      { type: "queued", count: 3 },
      { type: "queued", count: 1 },
      { type: "queued", count: 0 },
    ]);
  });

  it("advertises provider and capabilities on hello, defaulting to claude", () => {
    const defSent: SessionServerMsg[] = [];
    const defHub = new SessionHub({ context: CONTEXT });
    defHub.connect({ send: (m) => defSent.push(m) });
    expect(defSent[0]).toMatchObject({
      type: "hello",
      provider: "claude",
      capabilities: { steer: true, aside: true, rewind: true, effort: true, extraFolders: true },
    });

    const agySent: SessionServerMsg[] = [];
    const agyHub = new SessionHub({ context: CONTEXT, provider: "antigravity" });
    agyHub.connect({ send: (m) => agySent.push(m) });
    expect(agySent[0]).toMatchObject({
      type: "hello",
      provider: "antigravity",
      capabilities: { steer: false, aside: false, rewind: false, effort: false, extraFolders: false },
    });
  });
});
