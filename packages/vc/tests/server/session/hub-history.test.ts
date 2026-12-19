import { describe, expect, it, vi } from "vitest";
import { type Client, Hub, type HubOptions } from "../../../src/server/session/hub.js";
import { SessionFiles } from "../../../src/server/session/session-files.js";
import type { ServerMsg } from "../../../src/shared/protocol.js";
import { FakeClock, tempDir } from "../helpers.js";

const ID = "11111111-2222-3333-4444-555555555555";
const ID2 = "66666666-7777-8888-9999-aaaaaaaaaaaa";

function setup(opts: Partial<HubOptions> = {}) {
  const hub = new Hub({
    files: new SessionFiles(tempDir(), "s1"),
    context: { cwd: "/w", forkOf: null, sessionId: ID },
    screenUrl: (id) => `/cap/c/${id}`,
    clock: new FakeClock(),
    ...opts,
  });
  const got: ServerMsg[] = [];
  const client: Client = { send: (m) => got.push(m) };
  hub.connect(client);
  got.length = 0;
  return { hub, client, got };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("server/hub.ts history", () => {
  it("answers list and preview, and errors for a bad id", async () => {
    const { hub, client, got } = setup({
      history: {
        list: async () => [{ sessionId: ID2, title: "t", cwd: "/b", lastModified: 1, gitBranch: null, screens: 0 }],
        preview: async () => ({ cwd: "/b", messages: [] }),
      },
    });
    hub.handle(client, { type: "list-sessions" });
    hub.handle(client, { type: "preview-session", sessionId: ID2 });
    hub.handle(client, { type: "preview-session", sessionId: "nope" });
    await flush();
    expect(got).toContainEqual({
      type: "sessions",
      sessions: [expect.objectContaining({ sessionId: ID2 })],
      current: ID,
    });
    expect(got).toContainEqual({ type: "session-preview", sessionId: ID2, cwd: "/b", messages: [] });
    expect(got).toContainEqual({ type: "error", message: "That is not a session id." });
  });

  it("answers a conversation search with the words it was for", async () => {
    const search = vi.fn(async () => [{ sessionId: ID2, snippet: "s" }]);
    const { hub, client, got } = setup({
      history: { list: async () => [], preview: async () => ({ cwd: "/", messages: [] }), search },
    });
    hub.handle(client, { type: "search-sessions", query: "rewind" });
    await flush();
    expect(search).toHaveBeenCalledWith("rewind");
    expect(got).toContainEqual({
      type: "session-matches",
      query: "rewind",
      matches: [{ sessionId: ID2, snippet: "s" }],
    });
  });

  it("passes switches to onSwitch, and still lists sessions after the agent stopped", async () => {
    const onSwitch = vi.fn(async () => {});
    const { hub, client, got } = setup({
      history: { list: async () => [], preview: async () => ({ cwd: "/", messages: [] }) },
      onSwitch,
    });
    hub.stop();
    hub.handle(client, { type: "switch-session", sessionId: ID2 });
    hub.handle(client, { type: "new-session" });
    hub.handle(client, { type: "list-sessions" });
    await flush();
    expect(onSwitch.mock.calls).toEqual([[{ kind: "fork", sessionId: ID2 }], [{ kind: "new" }]]);
    expect(got.some((m) => m.type === "sessions")).toBe(true);
  });

  it("reset sends a hello with a new thread id and the loaded history", () => {
    const { hub, got } = setup();
    const before = hub.threadId;
    hub.stop();
    hub.reset({ cwd: "/b", forkOf: ID2, sessionId: null }, [
      { id: "m1", role: "user", parts: [{ type: "text", content: "hi" }] },
    ]);
    const hello = got.findLast((m) => m.type === "hello");
    expect(hello).toMatchObject({ context: { cwd: "/b", forkOf: ID2 }, stopped: false, busy: false, auth: "starting" });
    expect(hello && hello.type === "hello" && hello.threadId).not.toBe(before);
    expect(hello && hello.type === "hello" && hello.messages).toHaveLength(1);
  });
});
