// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServerMsg } from "../../../src/shared/protocol";
import { Connection } from "../../../src/web/state/connection";
import { dialSession, PORT_MESSAGE } from "../../../src/web/state/socket";

/** Klådler's preload: on connect, main's end of a fresh channel stays here and the page gets the other end. */
function kladler() {
  const sessions: MessagePort[] = [];
  const bridge = {
    connect: () => {
      const { port1, port2 } = new MessageChannel();
      sessions.push(port1);
      dispatchEvent(new MessageEvent("message", { data: { type: PORT_MESSAGE, port: port2 }, source: window, origin: location.origin }));
    },
  };
  vi.stubGlobal("kladler", bridge);
  return sessions;
}

const nextMessage = (port: MessagePort) => new Promise<unknown>((r) => (port.onmessage = (e) => r(JSON.parse(String(e.data)))));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("src/web/state/socket.ts in Klådler's window", () => {
  it("talks to the session over the port main hands the page", async () => {
    const sessions = kladler();
    const got: ServerMsg[] = [];
    const states: boolean[] = [];
    const c = new Connection((m) => got.push(m), (ok) => states.push(ok));
    c.open();
    await vi.waitFor(() => expect(states).toEqual([true]));
    const session = sessions[0];
    if (!session) throw new Error("no port");
    const sent = nextMessage(session);
    session.postMessage(JSON.stringify({ type: "hello", threadId: "t1" }));
    await vi.waitFor(() => expect(got).toMatchObject([{ type: "hello", threadId: "t1" }]));
    c.send({ type: "send", text: "hi" });
    expect(await sent).toEqual({ type: "send", text: "hi" });
    c.close();
  });

  it("asks main for the session it was dialled for", async () => {
    const connect = vi.fn(() => dispatchEvent(new MessageEvent("message", { data: { type: PORT_MESSAGE, port: null }, source: window, origin: location.origin })));
    vi.stubGlobal("kladler", { connect });
    dialSession("2");
    dialSession();
    await vi.waitFor(() => expect(connect.mock.calls).toEqual([["2"], [undefined]]));
  });

  it("counts a refusal from main as a failed connect, and asks again", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const connect = vi.fn(() => dispatchEvent(new MessageEvent("message", { data: { type: PORT_MESSAGE, port: null }, source: window, origin: location.origin })));
    vi.stubGlobal("kladler", { connect });
    const states: [boolean, number][] = [];
    const c = new Connection(() => {}, (ok, n) => states.push([ok, n]), () => {}, () => 0.5);
    c.open();
    await vi.waitFor(() => expect(states).toEqual([[false, 1]]));
    vi.advanceTimersByTime(1000);
    await vi.waitFor(() => expect(connect).toHaveBeenCalledTimes(2));
    c.close();
    vi.useRealTimers();
  });

  it("closes a port that arrives after its socket closed, so the session drops that tab", async () => {
    let deliver = () => {};
    const { port1, port2 } = new MessageChannel();
    vi.stubGlobal("kladler", {
      connect: () => {
        deliver = () => dispatchEvent(new MessageEvent("message", { data: { type: PORT_MESSAGE, port: port2 }, source: window, origin: location.origin }));
      },
    });
    const close = vi.spyOn(port2, "close");
    const c = new Connection(() => {}, () => {});
    c.open();
    await Promise.resolve();
    c.close();
    deliver();
    expect(close).toHaveBeenCalled();
    port1.close();
  });
  it("ignores a port message posted from another origin", async () => {
    vi.stubGlobal("kladler", { connect: () => {} });
    const states: boolean[] = [];
    new Connection(() => {}, (ok) => states.push(ok)).open();
    await Promise.resolve();
    const { port2 } = new MessageChannel();
    dispatchEvent(new MessageEvent("message", { data: { type: PORT_MESSAGE, port: port2 }, source: window, origin: "http://evil.example" }));
    expect(states).toEqual([]);
    port2.close();
  });
  it("refuses to dial outside Klådler's window, where there is no bridge", () => {
    expect(() => dialSession()).toThrow(/runs only in Klådler's window/);
  });
});
