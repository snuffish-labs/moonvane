import { EventEmitter } from "node:events";
import { connectTab, SessionHub } from "@moonvane/core";
import type { Card, ProviderId } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { act } from "@testing-library/react";
import { vi } from "vitest";
import { SessionClient } from "../../src/renderer/session/session-client.js";

/** A session's real client on a real hub, with what it said before; only its agent is a fake. */
export function running(before: UIMessage[] = [], provider?: ProviderId) {
  const hub = new SessionHub({
    context: { cwd: "/tmp/clone", sessionId: null, forkOf: null },
    ...(provider ? { provider } : {}),
  });
  if (before.length > 0) hub.reset({ cwd: "/tmp/clone", sessionId: "s", forkOf: null }, before);
  const agent = {
    isClosed: false,
    sessionId: null,
    send: vi.fn(),
    steer: vi.fn(),
    interrupt: vi.fn(async () => undefined),
    stopTask: vi.fn(async () => undefined),
    close: () => undefined,
  };
  hub.setAuth("subscription");
  hub.attachAgent(agent);
  const tab = new EventEmitter();
  const socket: ReturnType<ConstructorParameters<typeof SessionClient>[0] & object> = {
    readyState: 1,
    send: (text) => void tab.emit("message", { data: text }),
    close: () => undefined,
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  const claude = new SessionClient(() => socket);
  claude.open();
  socket.onopen?.();
  connectTab(hub, {
    postMessage: (data) => socket.onmessage?.({ data }),
    on: (event, fn) => tab.on(event, fn),
    start: () => undefined,
  });
  const card = (which: "approval" | Card) =>
    act(() =>
      hub.broadcast({
        type: "card",
        card:
          which === "approval" ? { id: "c1", kind: "approval", tool: "Bash", detail: "npm test", rule: null } : which,
      }),
    );
  const say = (...chunks: Record<string, unknown>[]) =>
    act(() => {
      for (const c of chunks) hub.onAgentChunk({ threadId: "t", runId: "r", ...c } as never);
    });
  let n = 0;
  return {
    claude,
    agent,
    say,
    card,
    /** Main tells the session of something, as of a push. */
    told: (text: string) => act(() => hub.addContext({ append: vi.fn() }, text)),
    /** MoonVane writes it a note of its own. */
    noted: (text: string) =>
      act(() => hub.addContext({ append: vi.fn() }, text, { who: "moonvane", label: "your source" })),
    /** What a restart would bring back. */
    kept: () => [...claude.getSnapshot().messages],
    starts: () => say({ type: "RUN_STARTED" }),
    writes: (delta: string) => {
      const messageId = `a${++n}`;
      say(
        { type: "TEXT_MESSAGE_START", messageId, role: "assistant" },
        { type: "TEXT_MESSAGE_CONTENT", messageId, delta },
      );
    },
    ends: () => {
      say({ type: "TEXT_MESSAGE_END", messageId: `a${n}` }, { type: "RUN_FINISHED" });
      act(() => hub.setBusy(false));
    },
  };
}
