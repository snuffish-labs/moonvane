import type { McpServerStatus, Query } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { McpServers } from "../../src/agent/mcp.js";
import type { McpServerInfo } from "../../src/protocol.js";
import { SessionHub, type SessionServerMsg } from "../../src/session/hub.js";
import type { SessionAgent } from "../../src/session/hub-core.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const docs: McpServerStatus = { name: "docs", status: "connected", source: "project", tools: [{ name: "find" }] };

/** The servers of a session whose Claude Code answers with `now`, which a test changes, and a window on its hub. */
function session(now: McpServerStatus[], over: Record<string, unknown> = {}) {
  const claude = { now, asked: 0, fails: false, calls: [] as unknown[][] };
  const query = {
    mcpServerStatus: async () => {
      claude.asked++;
      if (claude.fails) throw new Error("no answer");
      return claude.now;
    },
    reconnectMcpServer: async (name: string) => void claude.calls.push(["reconnect", name]),
    toggleMcpServer: async (name: string, on: boolean) => void claude.calls.push(["toggle", name, on]),
    ...over,
  } as unknown as Query;
  const hub = new SessionHub({ context: { cwd: "/w", sessionId: null, forkOf: null } });
  const mcp = new McpServers(
    () => query,
    (servers) => hub.setMcpServers(servers),
  );
  hub.attachAgent({ mcp, send: () => {}, interrupt: async () => {}, close: () => {}, sessionId: null } as SessionAgent);
  const got: SessionServerMsg[] = [];
  const client = { send: (m: SessionServerMsg) => void got.push(m) };
  hub.connect(client);
  const seen = () => got.flatMap((m) => (m.type === "mcp-servers" ? [m.servers] : []));
  const say = async (msg: unknown) => {
    hub.handle(client, msg);
    await vi.advanceTimersByTimeAsync(0);
  };
  return { claude, mcp, hub, got, seen, say, last: () => seen().at(-1) as McpServerInfo[] };
}

it("sends each server with its tools, and nothing of its address, headers or arguments", async () => {
  const { mcp, last, got } = session([
    {
      name: "tracker",
      status: "connected",
      source: "user",
      config: { type: "http", url: "https://x.test/?key=s3cret", headers: { Authorization: "s3cret" } },
      tools: [
        { name: "list", description: "s3cret", annotations: { readOnly: true } },
        { name: "drop", annotations: { destructive: true } },
        { name: "other" },
      ],
    },
  ]);
  await mcp.refresh();
  expect(last()).toEqual([
    {
      ...{ name: "tracker", status: "connected", from: "user" },
      tools: [{ name: "list", does: "reads" }, { name: "drop", does: "changes" }, { name: "other" }],
    },
  ]);
  expect(JSON.stringify(got)).not.toContain("s3cret");
});

it("leaves out MoonVane's own servers by where they come from, not by their name", async () => {
  const { mcp, last } = session([
    { name: "kladler_ui", status: "connected", source: "sdk" },
    { name: "kladler-phase", status: "connected", source: "project" },
  ]);
  await mcp.refresh();
  expect(last().map((s) => s.name)).toEqual(["kladler-phase"]);
});

it("asks again until no server is starting, and says only what changed", async () => {
  const { claude, mcp, seen } = session([{ name: "docs", status: "pending" }]);
  await mcp.refresh();
  await vi.advanceTimersByTimeAsync(3000);
  expect(claude.asked).toBe(4);
  expect(seen()).toHaveLength(1);
  claude.now = [{ name: "docs", status: "failed", error: "Connection closed" }];
  await vi.advanceTimersByTimeAsync(10_000);
  expect(claude.asked).toBe(5);
  expect(seen().at(-1)).toMatchObject([{ status: "failed", error: "Connection closed" }]);
});

it("tells a window that opens later", async () => {
  const { mcp, hub } = session([docs]);
  await mcp.refresh();
  const got: SessionServerMsg[] = [];
  hub.connect({ send: (m) => void got.push(m) });
  expect(got.find((m) => m.type === "hello")).toMatchObject({ mcpServers: [{ name: "docs" }] });
});

it("shows a failed server as starting while it is tried again, and then why it failed", async () => {
  const failed: McpServerStatus = { name: "db", status: "failed", error: "ECONNREFUSED" };
  let fail: (e: Error) => void = () => {};
  const { mcp, say, last, got } = session([failed], {
    reconnectMcpServer: () => new Promise((_, no) => (fail = no)),
  });
  await mcp.refresh();
  await say({ type: "mcp-retry", name: "db" });
  expect(last()).toEqual([{ name: "db", status: "pending", from: null, tools: [] }]);
  fail(new Error("ECONNREFUSED"));
  await vi.advanceTimersByTimeAsync(0);
  expect(last()).toMatchObject([{ status: "failed", error: "ECONNREFUSED" }]);
  // The server's row says it, so the session shows no error beside it.
  expect(got.filter((m) => m.type === "error")).toEqual([]);
});

it("turns a server off and shows it", async () => {
  const s = session([docs], {
    toggleMcpServer: async (name: string, on: boolean) => {
      s.claude.calls.push([name, on]);
      s.claude.now = [{ name: "docs", status: "disabled" }];
    },
  });
  await s.mcp.refresh();
  await s.say({ type: "mcp-turn", name: "docs", on: false });
  expect(s.claude.calls).toEqual([["docs", false]]);
  expect(s.last()).toMatchObject([{ status: "disabled", tools: [] }]);
});

it("refuses a server the session doesn't have, and says when Claude Code can't answer", async () => {
  const { claude, mcp, say, got } = session([docs]);
  await mcp.refresh();
  await say({ type: "mcp-retry", name: "other" });
  await say({ type: "mcp-turn", name: "kladler_ui", on: false });
  expect(claude.calls).toEqual([]);
  expect(got.filter((m) => m.type === "error")).toHaveLength(2);

  const old = session([], { mcpServerStatus: async () => Promise.reject(new Error("no such request")) });
  await old.say({ type: "mcp-refresh" });
  expect(old.got.at(-1)).toEqual({ type: "error", message: "no such request" });
});

it("gives the page to sign in on, and sees when the user has signed in", async () => {
  const url = "https://login.test/authorize?state=1";
  const { claude, mcp, say, got, last } = session([{ name: "docs", status: "needs-auth" }], {
    mcpAuthenticate: async () => ({ authUrl: url }),
  });
  await mcp.refresh();
  await say({ type: "mcp-sign-in", name: "docs" });
  expect(got).toContainEqual({ type: "mcp-sign-in-page", name: "docs", url });
  await vi.advanceTimersByTimeAsync(30_000);
  claude.now = [docs];
  await vi.advanceTimersByTimeAsync(1000);
  expect(last()).toMatchObject([{ status: "connected" }]);
  const { asked } = claude;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(claude.asked).toBe(asked);
});

it("stops waiting for a sign-in the user left", async () => {
  const { claude, mcp } = session([{ name: "docs", status: "needs-auth" }], {
    mcpAuthenticate: async () => ({ authUrl: "http://localhost:4000/authorize" }),
  });
  await mcp.signIn("docs");
  await vi.advanceTimersByTimeAsync(6 * 60_000);
  const { asked } = claude;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(claude.asked).toBe(asked);
});

it.each(["file:///etc/passwd", "javascript:alert(1)", "http://login.test/", "vscode://x", "nonsense", undefined])(
  "opens no sign-in page at %s",
  async (authUrl) => {
    const { mcp } = session([], { mcpAuthenticate: async () => ({ authUrl }) });
    await expect(mcp.signIn("docs")).rejects.toThrow("no page to sign in on");
  },
);

it("says how to sign in when the SDK can't", async () => {
  await expect(session([]).mcp.signIn("docs")).rejects.toThrow("Use /mcp in a terminal");
});

it("says that a session has no servers, once Claude Code has said so", async () => {
  const { mcp, hub, seen } = session([]);
  const hello = () => {
    const got: SessionServerMsg[] = [];
    hub.connect({ send: (m) => void got.push(m) });
    return got.flatMap((m) => (m.type === "hello" ? [m.mcpServers] : []))[0];
  };
  expect(hello()).toBeNull();
  await mcp.refresh();
  expect(seen()).toEqual([[]]);
  expect(hello()).toEqual([]);
});

it("names the server that refused, for its row", async () => {
  const { mcp, say, got } = session([docs]);
  await mcp.refresh();
  await say({ type: "mcp-sign-in", name: "docs" });
  const message = "This Claude Code can't sign in from here. Use /mcp in a terminal.";
  expect(got.at(-1)).toEqual({ type: "mcp-refused", name: "docs", message });
});

it("leaves out MoonVane's own servers when an older Claude Code doesn't say where one is from", async () => {
  const own = {
    name: "kladler_ui",
    status: "connected",
    config: { type: "sdk", name: "kladler_ui" },
  } as McpServerStatus;
  const { mcp, last } = session([own, docs]);
  await mcp.refresh();
  expect(last().map((s) => s.name)).toEqual(["docs"]);
});

it("goes on asking after an answer that didn't come, until the session closes", async () => {
  const { claude, mcp, last } = session([{ name: "docs", status: "pending" }]);
  await mcp.refresh();
  claude.fails = true;
  await vi.advanceTimersByTimeAsync(1000);
  claude.fails = false;
  claude.now = [docs];
  await vi.advanceTimersByTimeAsync(1000);
  expect(last()).toMatchObject([{ status: "connected" }]);
  claude.now = [{ name: "docs", status: "pending" }];
  await mcp.refresh();
  mcp.close();
  const { asked } = claude;
  await vi.advanceTimersByTimeAsync(5000);
  expect(claude.asked).toBe(asked);
});

it("opens no page for a sign-in that needs none, and sees the server work", async () => {
  const { claude, mcp, say, got, last } = session([{ name: "docs", status: "needs-auth" }], {
    mcpAuthenticate: async () => ({ requiresUserAction: false }),
  });
  await mcp.refresh();
  await say({ type: "mcp-sign-in", name: "docs" });
  claude.now = [docs];
  await vi.advanceTimersByTimeAsync(1000);
  expect(last()).toMatchObject([{ status: "connected" }]);
  expect(got.filter((m) => m.type === "mcp-refused" || m.type === "mcp-sign-in-page")).toEqual([]);
});

it("starts a server that was just added once Claude Code finds it, though the session has none by that name", async () => {
  let asked = 0;
  const s = session([docs], {
    reconnectMcpServer: async () => {
      asked += 1;
      if (asked < 3) throw new Error("Server not found: linear");
      s.claude.now = [docs, { name: "linear", status: "needs-auth" }];
    },
  });
  await s.mcp.refresh();
  await s.say({ type: "mcp-start", name: "linear" });
  await vi.advanceTimersByTimeAsync(1000);
  expect(asked).toBe(3);
  expect(s.last()).toMatchObject([{ name: "docs" }, { name: "linear", status: "needs-auth" }]);
});

it("says so when a server that was added isn't found, and leaves a failure to the server's row", async () => {
  const lost = session([docs], { reconnectMcpServer: async () => Promise.reject(new Error("Server not found: a")) });
  await lost.say({ type: "mcp-start", name: "a" });
  await vi.advanceTimersByTimeAsync(5000);
  expect(lost.got.at(-1)).toEqual({
    type: "mcp-refused",
    name: "a",
    message: "It is added, but this session doesn't load it. Start a new session.",
  });
  const bad = session([{ name: "b", status: "failed", error: "Executable not found" }], {
    reconnectMcpServer: async () => Promise.reject(new Error("Executable not found")),
  });
  await bad.say({ type: "mcp-start", name: "b" });
  await vi.advanceTimersByTimeAsync(0);
  expect(bad.last()).toMatchObject([{ name: "b", status: "failed" }]);
  expect(bad.got.filter((m) => m.type === "mcp-refused")).toEqual([]);
});
