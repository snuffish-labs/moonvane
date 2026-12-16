// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "../src/sessions.js";

// vc's Session dials a process over a port and its view is a whole React app; the fake records what the store does
// with them.
const made = vi.hoisted(() => new Map<string, { open: number; close: number }>());
const sent = vi.hoisted(() => [] as unknown[]);
const mounts = vi.hoisted(() => ({ live: [] as string[], log: [] as string[] }));

vi.mock("visual-companion/session-view", () => ({
  createSession(id: string) {
    const calls = { open: 0, close: 0 };
    made.set(id, calls);
    return {
      id,
      open: () => calls.open++,
      close: () => calls.close++,
      send: (m: unknown) => sent.push({ id, ...(m as object) }),
      subscribe: () => () => undefined,
      getSnapshot: () => ({
        state: {
          connected: false,
          unreachable: false,
          busy: false,
          stopped: false,
          cards: [],
          inbox: [],
          context: null,
        },
      }),
    };
  },
  mountSessionView(_el: HTMLElement, session: { id: string }) {
    mounts.live.push(session.id);
    mounts.log.push(`mount ${session.id}`);
    return () => {
      mounts.live = mounts.live.filter((id) => id !== session.id);
      mounts.log.push(`unmount ${session.id}`);
    };
  },
}));

const { SessionViews } = await import("../src/renderer/session-views.js");

const info = (id: string, state: SessionInfo["state"]): SessionInfo => ({ id, cwd: `/p/${id}`, state, startedAt: 1 });

beforeEach(() => {
  made.clear();
  sent.length = 0;
  mounts.live = [];
  mounts.log = [];
});

describe("SessionViews", () => {
  it("mounts only the shown session's view", () => {
    const views = new SessionViews();
    views.sync([info("1", "running"), info("2", "running")]);
    views.attach(document.createElement("main"));
    views.show("1");
    views.show("2");
    expect(mounts.live).toEqual(["2"]);
    expect(mounts.log).toEqual(["mount 1", "unmount 1", "mount 2"]);
    views.show(null);
    expect(mounts.live).toEqual([]);
  });

  it("unmounts the shown view when its session leaves the list", () => {
    const views = new SessionViews();
    views.attach(document.createElement("main"));
    views.sync([info("1", "running")]);
    views.show("1");
    views.sync([]);
    expect(mounts.live).toEqual([]);
    expect(made.get("1")?.close).toBeGreaterThan(0);
  });

  it("dials a session only once main reports it running, and again after a restart", () => {
    const views = new SessionViews();
    views.sync([info("1", "starting")]);
    expect(made.get("1")?.open).toBe(0);
    views.sync([info("1", "running")]);
    expect(made.get("1")?.open).toBe(1);
    views.sync([{ ...info("1", "running"), startedAt: 2 }]);
    expect(made.get("1")?.open).toBe(1);
    views.sync([info("1", "starting")]);
    views.sync([info("1", "running")]);
    expect(made.get("1")?.open).toBe(2);
  });

  it("sends a message to a running session, and refuses one that isn't running", () => {
    const views = new SessionViews();
    views.sync([info("1", "running"), info("2", "stopped")]);
    views.send("1", "Looks good");
    expect(sent).toEqual([{ id: "1", type: "send", text: "Looks good" }]);
    expect(() => views.send("2", "Hello")).toThrow("isn't running");
  });
});
