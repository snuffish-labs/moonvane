// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import type { ChatColumn } from "../../../src/renderer/chat/ChatColumn.js";

// SessionClient dials a host over a port and mounts the session view; the fake records what the store does
// with them.
const made = vi.hoisted(() => new Map<string, { open: number; close: number }>());
const sent = vi.hoisted(() => [] as unknown[]);
/** The sessions that are in the middle of a turn. */
const busy = vi.hoisted(() => new Set<string>());
/** The sessions that have their process on the line. */
const online = vi.hoisted(() => new Set<string>());
/** How the fake session answers a settings change: with the settings it then reports, or not at all. */
const reply = vi.hoisted(() => ({
  settings: (_m: Record<string, unknown>, s: Record<string, unknown>): Record<string, unknown> | null => s,
}));
const mounts = vi.hoisted(() => ({
  chats: new Map<
    string,
    (props: object) => { props: Pick<ComponentProps<typeof ChatColumn>, "onReview" | "empty" | "placeholder"> }
  >(),
  /** Each view's way to its Review tab, by session: a mockup's Review changes gives the file. */
  reviews: new Map<string, (path?: string) => void>(),
  folders: new Map<string, string>(),
  reopens: new Map<string, (message: string) => Promise<void>>(),
  live: [] as string[],
  log: [] as string[],
  visible: new Map<string, boolean>(),
  showCalls: [] as { id: string; visible: boolean }[],
  /** Each view's Back to CLI asks, by session. */
}));

vi.mock("../../../src/renderer/session/session-client.js", async (original) => ({
  ...(await original<typeof import("../../../src/renderer/session/session-client.js")>()),
  createSession(id: string) {
    const calls = { open: 0, close: 0 };
    made.set(id, calls);
    const listeners = new Set<() => void>();
    let state = {
      connected: online.has(id),
      unreachable: false,
      busy: busy.has(id),
      stopped: false,
      cards: [],
      waitingSurfaces: 0,
      context: null,
      settings: { model: "sonnet", effort: "high", mode: "plan", models: [] } as Record<string, unknown>,
    };
    return {
      id,
      open: () => calls.open++,
      close: () => calls.close++,
      sendChat: (text: string, _images: unknown[] = [], behind = false) =>
        sent.push({ id, type: "chat", text, ...(behind ? { behind } : {}) }),
      send: (m: Record<string, unknown>) => {
        sent.push({ id, ...m });
        if (m.type === "send" || m.type === "bash") return;
        const next = reply.settings(m, { ...state.settings });
        if (next === null) return;
        state = { ...state, settings: next };
        for (const fn of [...listeners]) fn();
      },
      subscribe: (fn: () => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      getSnapshot: () => ({ state }),
    };
  },
}));

vi.mock("../../../src/renderer/session/mount-session-view.js", () => ({
  mountSessionView(
    _el: HTMLElement,
    session: { id: string },
    chat: (props: object) => { props: Pick<ComponentProps<typeof ChatColumn>, "onReview" | "empty" | "placeholder"> },
    _starting: unknown,
    onReview: (path?: string) => void,
    cwd: string,
    onReopenSurface: (message: string) => Promise<void>,
  ) {
    mounts.reviews.set(session.id, onReview);
    mounts.folders.set(session.id, cwd);
    mounts.reopens.set(session.id, onReopenSurface);
    mounts.chats.set(session.id, chat);
    mounts.live.push(session.id);
    mounts.log.push(`mount ${session.id}`);
    mounts.visible.set(session.id, true);
    return {
      show: (visible: boolean) => {
        mounts.visible.set(session.id, visible);
        mounts.showCalls.push({ id: session.id, visible });
      },
      unmount: () => {
        mounts.live = mounts.live.filter((id) => id !== session.id);
        mounts.log.push(`unmount ${session.id}`);
      },
    };
  },
}));

const { SessionViews } = await import("../../../src/renderer/session/session-views.js");
const flush = async () => {
  await Promise.all([
    import("../../../src/renderer/session/mount-session-view.js"),
    import("../../../src/renderer/session/SessionChat.js"),
    import("../../../src/renderer/window/Starting.js"),
    import("../../../src/renderer/coordinator/Queued.js"),
    import("../../../src/renderer/coordinator/CoordinatorChat.js"),
    import("../../../src/renderer/coordinator/Overview.js"),
  ]);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
};

const info = (id: string, state: SessionInfo["state"]): SessionInfo => ({ id, cwd: `/p/${id}`, state, startedAt: 1 });

beforeEach(() => {
  // Takes every change, as vc does when the agent accepts it.
  reply.settings = (m, settings) => {
    const field = String(m.type).slice(4);
    return { ...settings, [field]: m[field] };
  };
  made.clear();
  online.clear();
  sent.length = 0;
  mounts.live = [];
  mounts.log = [];
  mounts.visible.clear();
  mounts.showCalls = [];
});

describe("SessionViews", () => {
  it("brings the open views along when the window is drawn anew, as after an error in it", async () => {
    const views = new SessionViews();
    views.sync([info("1", "running")]);
    const before = document.createElement("main");
    views.attach(before);
    views.show("1");
    await flush();
    const [box] = before.children;
    expect(box).toBeDefined();
    const after = document.createElement("main");
    views.attach(after);
    expect([...after.children]).toEqual([box]);
  });

  it("mounts a session's view the first time it is shown, then keeps it hidden behind the shown one", async () => {
    const views = new SessionViews();
    views.sync([info("1", "running"), info("2", "running"), info("3", "running")]);
    const main = document.createElement("main");
    views.attach(main);
    views.show("1");
    await flush();
    views.show("2");
    views.show("1");
    expect(mounts.log).toEqual(["mount 1", "mount 2"]);
    expect([...mounts.visible]).toEqual([
      ["1", true],
      ["2", false],
    ]);
    expect([...main.children].map((el) => (el as HTMLElement).hidden)).toEqual([false, true]);
    views.show(null);
    expect(mounts.live).toEqual(["1", "2"]);
    expect([...mounts.visible.values()]).toEqual([false, false]);
  });

  it("draws every pane's view in its place, with keys only for the shown one, and goes back to one alone", async () => {
    const views = new SessionViews();
    views.sync([info("1", "running"), info("2", "running"), info("3", "running")]);
    const main = document.createElement("main");
    views.attach(main);
    views.show("2", [
      { session: "1", x: 0, y: 0, w: 0.25, h: 1 },
      { session: "2", x: 0.25, y: 0, w: 0.75, h: 1 },
    ]);
    await flush();
    const els = () => [...main.children] as HTMLElement[];
    const drawn = () =>
      els().map((el) => [
        el.dataset.session,
        el.hidden,
        el.hasAttribute("data-quiet"),
        el.style.getPropertyValue("--pane-x"),
        el.style.getPropertyValue("--pane-w"),
      ]);
    expect(main.hasAttribute("data-split")).toBe(true);
    expect(drawn()).toEqual([
      ["1", false, true, "0", "0.25"],
      ["2", false, false, "0.25", "0.75"],
    ]);
    expect([...mounts.visible]).toEqual([
      ["1", false],
      ["2", true],
    ]);
    views.show("3");
    expect(main.hasAttribute("data-split")).toBe(false);
    expect(drawn()).toEqual([
      ["1", true, false, "", ""],
      ["2", true, false, "", ""],
      ["3", false, false, "", ""],
    ]);
  });

  it("asks you to write to the coordinator in a coordinator's message box, and to Claude in any other", async () => {
    const views = new SessionViews();
    views.sync([{ ...info("1", "running"), coordinator: { mode: null, model: null } }, info("2", "running")]);
    views.attach(document.createElement("main"));
    views.show("1");
    await flush();
    views.show("2");
    await flush();
    const words = (id: string) => mounts.chats.get(id)?.({}).props.placeholder;
    expect([words("1"), words("2")]).toEqual(["Write to the coordinator", undefined]);
  });

  it("unmounts a session's view when the session leaves the list", async () => {
    const views = new SessionViews();
    const main = document.createElement("main");
    views.attach(main);
    views.sync([info("1", "running")]);
    views.show("1");
    await flush();
    views.sync([]);
    expect(mounts.live).toEqual([]);
    expect(main.childElementCount).toBe(0);
    expect(made.get("1")?.close).toBeGreaterThan(0);
  });

  it("draws a session's view again once it left the queue and has a folder of its own", async () => {
    const views = new SessionViews();
    const main = document.createElement("main");
    views.attach(main);
    views.sync([{ ...info("1", "queued"), cwd: "/p/shop-web" }]);
    views.show("1");
    await flush();
    expect(mounts.folders.get("1")).toBe("/p/shop-web");
    views.sync([info("1", "starting")]);
    views.sync([info("1", "running")]);
    expect(mounts.folders.get("1")).toBe("/p/1");
    expect(mounts.log).toEqual(["mount 1", "unmount 1", "mount 1"]);
    expect(main.childElementCount).toBe(1);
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

  it("says a session has been idle since its last turn, which may be before the window opened", () => {
    const views = new SessionViews();
    const at = Date.now() - 3_600_000;
    for (const id of ["1", "2"]) online.add(id);
    views.sync([{ ...info("1", "running"), activeAt: at }, info("2", "running")]);
    const [first, second] = views.getSnapshot();
    expect([first?.status, first?.since]).toEqual(["Idle", at]);
    expect(second?.since).toBeGreaterThan(at);
  });

  it("sends a message to a running session, and refuses one that isn't running", () => {
    const views = new SessionViews();
    views.sync([info("1", "running"), info("2", "stopped")]);
    views.send("1", "Looks good");
    expect(sent).toEqual([{ id: "1", type: "send", text: "Looks good" }]);
    expect(() => views.send("2", "Hello")).toThrow("isn't running");
    // As the message box sends, so a running turn queues it.
    views.sendChat("1", "Show this");
    expect(sent.at(-1)).toEqual({ id: "1", type: "chat", text: "Show this" });
    expect(() => views.sendChat("2", "Hello")).toThrow("isn't running");
  });

  it("sends a started session its first message once the list shows it running, though main's start answered first", async () => {
    const views = new SessionViews();
    // Main's answer to a start can reach the window before the list that shows the session running.
    const unlisted = views.sendFirst("1", "Fix the login");
    views.sync([info("1", "starting")]);
    const starting = views.sendFirst("1", "And the logout");
    expect(sent).toEqual([]);
    views.sync([info("1", "running")]);
    await Promise.all([unlisted, starting]);
    expect(sent).toEqual([
      { id: "1", type: "send", text: "Fix the login" },
      { id: "1", type: "chat", text: "And the logout", behind: true },
    ]);
    await views.sendFirst("1", "Thanks");
    expect(sent).toHaveLength(3);
  });

  it("starts a session that stopped again, and sends what you wrote to it once it runs", async () => {
    const restart = vi.fn(async () => undefined);
    vi.stubGlobal("moonvane", { restart });
    const views = new SessionViews();
    views.sync([info("1", "stopped")]);
    await views.startAgain("1");
    // Main lists it as starting before it answers.
    views.sync([info("1", "starting")]);
    const wrote = views.startAgain("1", { text: "Go on", images: [] });
    await vi.waitFor(() => expect(restart).toHaveBeenCalledTimes(2));
    views.sync([info("1", "running")]);
    await wrote;
    expect(restart).toHaveBeenCalledWith("1");
    expect(sent).toEqual([{ id: "1", type: "send", text: "Go on" }]);
    restart.mockRejectedValueOnce(new Error("Session 1 is still starting"));
    await expect(views.startAgain("1", { text: "Hello", images: [] })).rejects.toThrow("still starting");
    expect(sent).toHaveLength(1);
  });

  it("sends a first message behind the turn a session is in the middle of", async () => {
    busy.add("1");
    const views = new SessionViews();
    views.sync([info("1", "running")]);
    await views.sendFirst("1", "Do #4211 too");
    busy.clear();
    expect(sent).toEqual([{ id: "1", type: "chat", text: "Do #4211 too", behind: true }]);
  });

  it("sends a first message's images, and runs a first ! line in the shell", async () => {
    const views = new SessionViews();
    const image = { mimeType: "image/png", data: "AAAA" };
    views.sync([info("1", "running"), info("2", "running"), info("3", "running")]);
    await views.sendFirst("1", "Like this", [image]);
    await views.sendFirst("2", "! npm test");
    // With an image it goes to Claude, `!` or not.
    await views.sendFirst("3", "! this", [image]);
    expect(sent).toEqual([
      { id: "1", type: "send", text: "Like this", images: [image] },
      { id: "2", type: "bash", command: "npm test" },
      { id: "3", type: "send", text: "! this", images: [image] },
    ]);
  });

  it("sends to a starting session once it runs, and to a running one behind its turn", async () => {
    const views = new SessionViews();
    views.sync([info("1", "starting")]);
    const first = views.sendWhenRunning("1", "Fix the login");
    views.sync([info("1", "running")]);
    await first;
    await views.sendWhenRunning("1", "And the logout");
    expect(sent).toEqual([
      { id: "1", type: "send", text: "Fix the login" },
      { id: "1", type: "chat", text: "And the logout" },
    ]);
  });

  it("fails a first message when its session stops or leaves the list before it runs", async () => {
    const views = new SessionViews();
    views.sync([info("1", "starting"), info("2", "starting")]);
    const stopped = views.sendFirst("1", "Hello");
    const archived = views.sendFirst("2", "Hello");
    views.sync([info("1", "stopped")]);
    await expect(stopped).rejects.toThrow("The session isn't running");
    await expect(archived).rejects.toThrow("The session was archived");
    await expect(views.sendFirst("1", "Hello")).rejects.toThrow("The session isn't running");
    // Its list and its removal both came before main's answer to the start.
    await expect(views.sendFirst("2", "Hello")).rejects.toThrow("The session was archived");
    expect(sent).toEqual([]);
  });

  it("makes several changes in turn, and stops at the first the session doesn't take", async () => {
    const views = new SessionViews();
    views.sync([info("1", "running")]);
    const reset = [
      { type: "set-model", model: null },
      { type: "set-effort", effort: null },
      { type: "set-mode", mode: "default" },
    ] as const;
    await views.configureInTurn("1", reset);
    expect(sent.map((m) => (m as { type: string }).type)).toEqual(["set-model", "set-effort", "set-mode"]);
    sent.length = 0;
    // vc reports its settings after a refusal too, unchanged.
    reply.settings = (_m, settings) => settings;
    const pick = [{ type: "set-model", model: "opus" }, ...reset.slice(1)] as const;
    await expect(views.configureInTurn("1", pick)).rejects.toThrow("The session kept its model");
    expect(sent).toHaveLength(1);
    reply.settings = () => null;
    await expect(views.configureInTurn("1", reset, 10)).rejects.toThrow("didn't answer");
  });

  it("changes a running session's settings, and refuses one that isn't running", () => {
    const views = new SessionViews();
    views.sync([info("1", "running"), info("2", "stopped")]);
    views.configure("1", { type: "set-mode", mode: "plan" });
    expect(sent).toEqual([{ id: "1", type: "set-mode", mode: "plan" }]);
    expect(() => views.configure("2", { type: "set-model", model: null })).toThrow("isn't running");
  });

  it("tells its listeners which session's chat asked for the Review tab", async () => {
    const views = new SessionViews();
    views.attach(document.createElement("main"));
    views.sync([info("1", "running"), info("2", "running")]);
    const asked: unknown[][] = [];
    views.onReview((id, ask) => asked.push([id, ask]));
    views.show("2");
    await flush();
    const chat = mounts.chats.get("2")?.({}).props;
    chat?.onReview();
    chat?.empty.onReview();
    mounts.reviews.get("2")?.("src/a.ts");
    // Save as template sends main this folder, which main knows the session by.
    expect(mounts.folders.get("2")).toBe(info("2", "running").cwd);
    expect(asked).toEqual([
      ["2", "turn"],
      ["2", "uncommitted"],
      ["2", { path: "src/a.ts" }],
    ]);
  });

  it("passes on an empty session's Continue, and why it couldn't", async () => {
    const views = new SessionViews();
    views.attach(document.createElement("main"));
    views.sync([info("1", "running")]);
    views.show("1");
    await flush();
    const empty = mounts.chats.get("1")?.({}).props.empty;
    const go = vi.fn(async () => {});
    views.onContinue(go);
    await empty?.onContinue("past");
    expect(go).toHaveBeenCalledWith("past");
    go.mockRejectedValueOnce(new Error("The folder is gone"));
    await expect(empty?.onContinue("past")).rejects.toThrow("The folder is gone");
  });

  it("passes on a stage's surface to open in a new session, with the session's folder", async () => {
    const views = new SessionViews();
    views.attach(document.createElement("main"));
    const session = info("1", "running");
    views.sync([session]);
    const asked: string[][] = [];
    views.onReopenSurface(async (cwd, message) => void asked.push([cwd, message]));
    views.show("1");
    await flush();
    await mounts.reopens.get("1")?.("Show this");
    expect(asked).toEqual([[session.cwd, "Show this"]]);
  });

  it("only calls show() on views whose visibility changed when switching across many mounted sessions", async () => {
    const views = new SessionViews();
    views.attach(document.createElement("main"));
    views.sync(["1", "2", "3", "4", "5"].map((id) => info(id, "running")));
    views.show("1");
    await flush();
    for (const id of ["2", "3", "4", "5"]) views.show(id);
    mounts.showCalls = [];
    views.show("1");
    expect(mounts.showCalls).toEqual([
      { id: "1", visible: true },
      { id: "5", visible: false },
    ]);
    // Identical places do not re-render either.
    mounts.showCalls = [];
    views.show("1", [{ session: "1", x: 0, y: 0, w: 1, h: 1 }]);
    mounts.showCalls = [];
    views.show("1", [{ session: "1", x: 0, y: 0, w: 1, h: 1 }]);
    expect(mounts.showCalls).toEqual([]);
  });

  it("does not load session-view until a session is first shown", async () => {
    const views = new SessionViews();
    const main = document.createElement("main");
    views.attach(main);
    views.sync([info("1", "running")]);
    await flush();
    expect(mounts.live).toEqual([]);
    expect(main.childElementCount).toBe(0);
  });

  it("does not mount a session that leaves the list while the session-view chunk is loading", async () => {
    const views = new SessionViews();
    const main = document.createElement("main");
    views.attach(main);
    views.sync([info("1", "running")]);
    views.show("1");
    views.sync([]);
    await flush();
    expect(mounts.live).toEqual([]);
    expect(main.childElementCount).toBe(0);
  });
});
