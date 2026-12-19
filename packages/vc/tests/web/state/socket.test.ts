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
      dispatchEvent(
        new MessageEvent("message", {
          data: { type: PORT_MESSAGE, port: port2 },
          source: window,
          origin: location.origin,
        }),
      );
    },
  };
  vi.stubGlobal("kladler", bridge);
  return sessions;
}

const nextMessage = (port: MessagePort) =>
  new Promise<unknown>((r) => (port.onmessage = (e) => r(JSON.parse(String(e.data)))));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("src/web/state/socket.ts in Klådler's window", () => {
  it("talks to the session over the port main hands the page", async () => {
    const sessions = kladler();
    const got: ServerMsg[] = [];
    const states: boolean[] = [];
    const c = new Connection(
      (m) => got.push(m),
      (ok) => states.push(ok),
    );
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
    const connect = vi.fn(() =>
      dispatchEvent(
        new MessageEvent("message", {
          data: { type: PORT_MESSAGE, port: null },
          source: window,
          origin: location.origin,
        }),
      ),
    );
    vi.stubGlobal("kladler", { connect });
    dialSession("2");
    dialSession();
    await vi.waitFor(() => expect(connect.mock.calls).toEqual([["2"], [undefined]]));
  });

  it("counts a refusal from main as a failed connect, and asks again", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const connect = vi.fn(() =>
      dispatchEvent(
        new MessageEvent("message", {
          data: { type: PORT_MESSAGE, port: null },
          source: window,
          origin: location.origin,
        }),
      ),
    );
    vi.stubGlobal("kladler", { connect });
    const states: [boolean, number][] = [];
    const c = new Connection(
      () => {},
      (ok, n) => states.push([ok, n]),
      () => {},
      () => 0.5,
    );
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
        deliver = () =>
          dispatchEvent(
            new MessageEvent("message", {
              data: { type: PORT_MESSAGE, port: port2 },
              source: window,
              origin: location.origin,
            }),
          );
      },
    });
    const close = vi.spyOn(port2, "close");
    const c = new Connection(
      () => {},
      () => {},
    );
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
    const c = new Connection(
      () => {},
      (ok) => states.push(ok),
    );
    c.open();
    await Promise.resolve();
    const { port2 } = new MessageChannel();
    dispatchEvent(
      new MessageEvent("message", {
        data: { type: PORT_MESSAGE, sessionId: "1", port: port2 },
        source: window,
        origin: "http://evil.example",
      }),
    );
    expect(states).toEqual([]);
    c.close();
    port2.close();
  });

  it("routes out-of-order concurrent SESSION_PORT responses to the matching sessionId", async () => {
    const requested: (string | undefined)[] = [];
    vi.stubGlobal("kladler", { connect: (id?: string) => requested.push(id) });

    const s1 = dialSession("1");
    const s2 = dialSession("2");
    const got1: unknown[] = [];
    const got2: unknown[] = [];
    s1.onmessage = (e) => got1.push(e.data);
    s2.onmessage = (e) => got2.push(e.data);
    await Promise.resolve();
    expect(requested).toEqual(["1", "2"]);

    const ch1 = new MessageChannel();
    const ch2 = new MessageChannel();
    // Main replies for session 2 before session 1.
    dispatchEvent(
      new MessageEvent("message", {
        data: { type: PORT_MESSAGE, sessionId: "2", port: ch2.port2 },
        source: window,
        origin: location.origin,
      }),
    );
    dispatchEvent(
      new MessageEvent("message", {
        data: { type: PORT_MESSAGE, sessionId: "1", port: ch1.port2 },
        source: window,
        origin: location.origin,
      }),
    );

    ch1.port1.postMessage("hello-from-1");
    ch2.port1.postMessage("hello-from-2");
    await vi.waitFor(() => {
      expect(got1).toEqual(["hello-from-1"]);
      expect(got2).toEqual(["hello-from-2"]);
    });

    s1.close();
    s2.close();
    ch1.port1.close();
    ch2.port1.close();
  });

  it("isolates a refusal for one sessionId without failing another concurrent dial, and closes unmatched ports", async () => {
    vi.stubGlobal("kladler", { connect: () => {} });
    const s1 = dialSession("1");
    const s2 = dialSession("2");
    let s1Closed = false;
    let s2Opened = false;
    s1.onclose = () => {
      s1Closed = true;
    };
    s2.onopen = () => {
      s2Opened = true;
    };
    await Promise.resolve();

    // Unmatched session 99 must not steal s1 or s2, and its port must be closed immediately.
    const stray = new MessageChannel();
    const strayClose = vi.spyOn(stray.port2, "close");
    dispatchEvent(
      new MessageEvent("message", {
        data: { type: PORT_MESSAGE, sessionId: "99", port: stray.port2 },
        source: window,
        origin: location.origin,
      }),
    );
    expect(strayClose).toHaveBeenCalled();
    expect(s1Closed).toBe(false);
    expect(s2Opened).toBe(false);

    // Refusal for session 1 closes only s1; session 2 still opens when its port arrives.
    dispatchEvent(
      new MessageEvent("message", {
        data: { type: PORT_MESSAGE, sessionId: "1", port: null },
        source: window,
        origin: location.origin,
      }),
    );
    expect(s1Closed).toBe(true);
    expect(s2Opened).toBe(false);

    const ch2 = new MessageChannel();
    dispatchEvent(
      new MessageEvent("message", {
        data: { type: PORT_MESSAGE, sessionId: "2", port: ch2.port2 },
        source: window,
        origin: location.origin,
      }),
    );
    expect(s2Opened).toBe(true);

    s2.close();
    ch2.port1.close();
    stray.port1.close();
  });

  it("delivers main's resolved first sessionId to dialSession() without stealing an explicit id waiter", async () => {
    vi.stubGlobal("kladler", { connect: () => {} });
    const sDefault = dialSession();
    const s2 = dialSession("2");
    const gotDefault: unknown[] = [];
    const got2: unknown[] = [];
    sDefault.onmessage = (e) => gotDefault.push(e.data);
    s2.onmessage = (e) => got2.push(e.data);
    await Promise.resolve();

    const ch1 = new MessageChannel();
    const ch2 = new MessageChannel();
    // Session 2 arrives first; must go to s2, not sDefault.
    dispatchEvent(
      new MessageEvent("message", {
        data: { type: PORT_MESSAGE, sessionId: "2", port: ch2.port2 },
        source: window,
        origin: location.origin,
      }),
    );
    // Main resolved default (`first`) to session 1; must go to sDefault.
    dispatchEvent(
      new MessageEvent("message", {
        data: { type: PORT_MESSAGE, sessionId: "1", port: ch1.port2 },
        source: window,
        origin: location.origin,
      }),
    );

    ch1.port1.postMessage("first-session");
    ch2.port1.postMessage("second-session");
    await vi.waitFor(() => {
      expect(gotDefault).toEqual(["first-session"]);
      expect(got2).toEqual(["second-session"]);
    });

    sDefault.close();
    s2.close();
    ch1.port1.close();
    ch2.port1.close();
  });

  it("skips bridge.connect when closed synchronously before the microtask and removes the window listener once settled", async () => {
    const connect = vi.fn();
    vi.stubGlobal("kladler", { connect });
    const removeSpy = vi.spyOn(window, "removeEventListener");

    const s = dialSession("7");
    s.close();
    await Promise.resolve();

    expect(connect).not.toHaveBeenCalled();
    expect(removeSpy).toHaveBeenCalledWith("message", expect.any(Function));
    removeSpy.mockRestore();
  });

  it("refuses to dial outside Klådler's window, where there is no bridge", () => {
    expect(() => dialSession()).toThrow(/runs only in Klådler's window/);
  });
});
