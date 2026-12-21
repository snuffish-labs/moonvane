// @vitest-environment jsdom
import { EventEmitter } from "node:events";
import { connectHostPort, SessionHub } from "@kladler/core";
import type { HostPort, TabPort } from "@kladler/core/pool";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionClient, type SessionSocket } from "../src/renderer/session/session-client.js";

interface FakeSocket extends SessionSocket {
  sent: string[];
  setState(next: number): void;
  openNow(): void;
  receive(msg: unknown): void;
  drop(): void;
}

function makeSocket(initialState = 0): FakeSocket {
  let state = initialState;
  const sent: string[] = [];
  const sock: FakeSocket = {
    sent,
    get readyState() {
      return state;
    },
    setState(next: number) {
      state = next;
    },
    send(text: string) {
      sent.push(text);
    },
    close() {
      if (state === 3) return;
      state = 3;
      sock.onclose?.();
    },
    openNow() {
      state = 1;
      sock.onopen?.();
    },
    receive(msg: unknown) {
      sock.onmessage?.({ data: JSON.stringify(msg) });
    },
    drop() {
      state = 3;
      sock.onclose?.();
    },
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  return sock;
}

function hello(threadId: string, extra: Record<string, unknown> = {}) {
  return {
    type: "hello",
    threadId,
    auth: "subscription",
    busy: false,
    stopped: false,
    cards: [],
    messages: [],
    ...extra,
  };
}

function makeHostPort() {
  const emitter = new EventEmitter();
  const port: HostPort = {
    postMessage: () => undefined,
    on: (event, fn) => emitter.on(event, fn),
    start: () => undefined,
  };
  return { port, emitter };
}

/** Connects a real SessionClient to a real SessionHub with an async port-delivery delay, as dialSessionPort does. */
function pairWithHub(hub: SessionHub): { client: SessionClient; deliverPort: () => void } {
  const host = makeHostPort();
  connectHostPort(hub, host.port, () => undefined);
  let sock: FakeSocket | null = null;
  const client = new SessionClient(() => {
    sock = makeSocket(0);
    return sock;
  });
  const deliverPort = () => {
    if (!sock) throw new Error("client.open() must be called before deliverPort()");
    const active = sock;
    const tabEmitter = new EventEmitter();
    const tabPort: TabPort = {
      postMessage: (text) => active.onmessage?.({ data: text }),
      on: (event, fn) => tabEmitter.on(event, fn),
      start: () => undefined,
    };
    active.send = (text: string) => {
      active.sent.push(text);
      tabEmitter.emit("message", { data: text });
    };
    active.openNow();
    host.emitter.emit("message", { data: { type: "tab" }, ports: [tabPort] });
  };
  return { client, deliverPort };
}

function fakeAgent() {
  const sent: string[] = [];
  const steered: string[] = [];
  return {
    sent,
    steered,
    agent: {
      isClosed: false,
      sessionId: null,
      send: (text: string) => {
        sent.push(text);
      },
      steer: (text: string) => {
        steered.push(text);
      },
      interrupt: async () => undefined,
      close: () => undefined,
      supportedModels: async () => [],
      setModel: async () => undefined,
      setEffort: async () => undefined,
      setMode: async () => undefined,
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("SessionClient outbound queue and reconnect", () => {
  it("queues prompts sent before the port opens or hello arrives, then flushes them in order on hello", () => {
    const sock = makeSocket(0);
    const client = new SessionClient(() => sock);

    client.open();
    // Sent right after start() resolves, before dialSessionPort finishes transferring the MessagePort.
    client.send({ type: "send", text: "first prompt" });
    expect(sock.sent).toEqual([]);

    // Port opens, still waiting for server hello.
    sock.openNow();
    client.send({ type: "set-mode", mode: "plan" });
    expect(sock.sent).toEqual([]);

    // Hello arrives -> both queued messages flush in order.
    sock.receive(hello("t1"));
    expect(sock.sent.map((s) => JSON.parse(s))).toEqual([
      { type: "send", text: "first prompt" },
      { type: "set-mode", mode: "plan" },
    ]);

    // Subsequent sends go out immediately.
    client.send({ type: "send", text: "follow up" });
    expect(sock.sent.map((s) => JSON.parse(s))).toHaveLength(3);
  });

  it("keeps queued messages across close() + open() when a session transitions to running", () => {
    const sockets: FakeSocket[] = [];
    const client = new SessionClient(() => {
      const s = makeSocket(0);
      sockets.push(s);
      return s;
    });

    client.send({ type: "send", text: "queued before open" });
    client.close();
    client.open();
    const active = sockets.at(-1);
    expect(active).toBeDefined();
    active?.openNow();
    active?.receive(hello("t1"));
    expect(active?.sent.map((s) => JSON.parse(s))).toEqual([{ type: "send", text: "queued before open" }]);
  });

  it("drops stale offline messages with a visible error when hello reports a different threadId", () => {
    const sockets: FakeSocket[] = [];
    const client = new SessionClient(() => {
      const s = makeSocket(0);
      sockets.push(s);
      return s;
    });

    client.open();
    sockets[0]?.openNow();
    sockets[0]?.receive(hello("thread-a"));

    // Disconnect, type a message while offline for thread-a, then reconnect to a different thread-b.
    client.close();
    client.send({ type: "send", text: "stale prompt" });
    client.open();
    sockets[1]?.openNow();
    sockets[1]?.receive(hello("thread-b"));

    expect(sockets[1]?.sent).toEqual([]);
    expect(client.getSnapshot().state.error).toMatch(/session changed/i);
  });

  it("surfaces an error instead of dropping silently when the offline outbox is full", () => {
    const sock = makeSocket(0);
    const client = new SessionClient(() => sock);
    client.open();
    for (let i = 0; i < 100; i += 1) client.send({ type: "send", text: `m-${i}` });
    expect(client.getSnapshot().state.error).toBeNull();

    client.send({ type: "send", text: "overflow" });
    expect(client.getSnapshot().state.error).toMatch(/could not be queued/i);
  });

  it("reconnects with backoff after an unexpected close, flushes queued prompts, and stops on explicit close", () => {
    vi.useFakeTimers();
    const sockets: FakeSocket[] = [];
    const client = new SessionClient(() => {
      const s = makeSocket(0);
      sockets.push(s);
      return s;
    });

    client.open();
    client.send({ type: "send", text: "survives transient drop" });
    sockets[0]?.drop();
    expect(sockets).toHaveLength(1);

    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(2);
    sockets[1]?.openNow();
    sockets[1]?.receive(hello("t1"));
    expect(sockets[1]?.sent.map((s) => JSON.parse(s))).toEqual([{ type: "send", text: "survives transient drop" }]);

    // Explicit close stops further reconnects.
    client.close();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(2);
  });
});

describe("SessionClient against real SessionHub", () => {
  it("delivers the first prompt sent before the port connects to an attached agent and renders it in chat", () => {
    const hub = new SessionHub({ context: { cwd: "/tmp/project", sessionId: null, forkOf: null } });
    const { sent, agent } = fakeAgent();
    hub.attachAgent(agent);

    const { client, deliverPort } = pairWithHub(hub);
    client.open();
    // Exact race when creating a new session: send() runs before dialSessionPort delivers the MessagePort.
    client.send({ type: "send", text: "Fix the top toolbar" });
    expect(sent).toEqual([]);

    deliverPort();
    expect(sent).toEqual(["Fix the top toolbar"]);
    const userTexts = client
      .getSnapshot()
      .messages.filter((m) => m.role === "user")
      .flatMap((m) => m.parts.filter((p) => p.type === "text").map((p) => p.content));
    expect(userTexts).toEqual(["Fix the top toolbar"]);
  });

  it("Send now takes a queued message out of the queue and into the running turn", () => {
    const hub = new SessionHub({ context: { cwd: "/tmp/project", sessionId: null, forkOf: null } });
    const { sent, steered, agent } = fakeAgent();
    hub.attachAgent(agent);
    const { client, deliverPort } = pairWithHub(hub);
    client.open();
    deliverPort();

    client.sendChat("Fix the top toolbar");
    client.handleInbound({ type: "agui", chunk: { type: "RUN_STARTED" } });
    client.sendChat("Also the sidebar");
    const queued = client.getSnapshot().queue;
    expect(queued.map((q) => q.text)).toEqual(["Also the sidebar"]);

    client.sendQueuedNow(queued[0]?.id ?? "");
    expect(client.getSnapshot().queue).toEqual([]);
    expect(sent).toEqual(["Fix the top toolbar"]);
    expect(steered).toEqual(["Also the sidebar"]);
    const userTexts = client
      .getSnapshot()
      .messages.filter((m) => m.role === "user")
      .flatMap((m) => m.parts.filter((p) => p.type === "text").map((p) => p.content));
    expect(userTexts).toEqual(["Fix the top toolbar", "Also the sidebar"]);
  });

  it("holds the first prompt until the agent attaches (e.g. after folder trust) and submits it once attached", () => {
    const hub = new SessionHub({ context: { cwd: "/tmp/project", sessionId: null, forkOf: null } });
    const { sent, agent } = fakeAgent();

    const { client, deliverPort } = pairWithHub(hub);
    client.open();
    client.send({ type: "send", text: "First prompt waiting on trust" });
    deliverPort();

    // Hub holds the prompt while waiting for folder trust / agent startup.
    expect(sent).toEqual([]);
    hub.attachAgent(agent);
    expect(sent).toEqual(["First prompt waiting on trust"]);
    const userTexts = client
      .getSnapshot()
      .messages.filter((m) => m.role === "user")
      .flatMap((m) => m.parts.filter((p) => p.type === "text").map((p) => p.content));
    expect(userTexts).toEqual(["First prompt waiting on trust"]);
  });
});
