import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import type { HostPort, TabPort } from "../src/pool.js";
import type { HostMsg } from "../src/protocol.js";
import { connectHostPort } from "../src/session/host-port.js";
import { SessionHub } from "../src/session/hub.js";
import { SURFACE_EVENT } from "../src/surfaces/agui-events.js";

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
  it("forwards waiting surfaces to main, syncs open surfaces to tabs, and resolves via SurfaceReplyMsg", async () => {
    const host = makeHostPort();
    const tab = makeTabPort();
    const hub = new SessionHub({
      context: { cwd: "/tmp/project", sessionId: "s-1", forkOf: null },
      onHostMsg: (msg) => host.port.postMessage(msg),
    });

    connectHostPort(hub, host.port, () => undefined);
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
