// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";

// SessionClient dials a host over a port; the fake records what the store does with it.
const TESTS = { id: "b1", kind: "shell", description: "Run the tests", startedAt: 5 };
const SERVER = { ...TESTS, id: "b2", description: "Start the dev server", server: true as const };

const made = vi.hoisted(() => new Map<string, { open: number; close: number }>());
const sent = vi.hoisted(() => [] as unknown[]);
/** The sessions that are in the middle of a turn. */
const busy = vi.hoisted(() => new Set<string>());
/** The sessions with a subagent that works on beside their turns. */
const helped = vi.hoisted(() => new Set<string>());
/** What each session has on its checklist. */
const lists = vi.hoisted(() => new Map<string, unknown[]>());
/** Has a session report what it has now. */
const report = vi.hoisted(() => new Map<string, () => void>());
/** The sessions that have their process on the line. */
const online = vi.hoisted(() => new Set<string>());
/** The sessions that haven't read their folder's settings yet, and whether they ask you to trust them. */
const unsettled = vi.hoisted(() => new Map<string, { asks: boolean }>());
/** How the fake session answers a settings change: with the settings it then reports, or not at all. */
const reply = vi.hoisted(() => ({
  settings: (_m: Record<string, unknown>, s: Record<string, unknown>): Record<string, unknown> | null => s,
}));
vi.mock("../../../src/renderer/session/session-client.js", async (original) => ({
  ...(await original<typeof import("../../../src/renderer/session/session-client.js")>()),
  createSession(id: string) {
    const calls = { open: 0, close: 0 };
    made.set(id, calls);
    const listeners = new Set<() => void>();
    report.set(id, () => {
      for (const fn of [...listeners]) fn();
    });
    let state = {
      threadId: online.has(id) ? "t1" : "",
      connected: online.has(id),
      unreachable: false,
      busy: busy.has(id),
      stopped: false,
      started: true,
      auth: "subscription",
      cards: [],
      subagents: [
        { id: "done", status: "completed" },
        ...(helped.has(id) ? [{ id: "s", status: "running", startedAt: 5 }] : []),
      ],
      waitingSurfaces: 0,
      context: null,
      mcp: { servers: null, said: null },
      settings: { model: "sonnet", effort: "high", mode: "plan", models: [] } as Record<string, unknown>,
    };
    return {
      id,
      get settled() {
        return !unsettled.has(id);
      },
      open: () => calls.open++,
      close: () => calls.close++,
      showPast: (past: Record<string, unknown>) => sent.push({ id, type: "past", ...past }),
      sendChat: (text: string, images: unknown[] = [], behind = false) =>
        sent.push({ id, type: "chat", text, ...(images.length > 0 && { images }), ...(behind && { behind }) }),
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
      cutOff: () => undefined,
      getSnapshot: () => ({
        state: {
          ...state,
          checklist: lists.get(id) ?? [],
          cards: unsettled.get(id)?.asks ? [{ id: "c", kind: "trust" }] : state.cards,
        },
        ...{ cut: null, queue: [], unsent: [], taken: null },
      }),
    };
  },
}));

const { SessionViews } = await import("../../../src/renderer/session/session-views.js");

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
});

describe("SessionViews", () => {
  it("asks before it archives a session in the middle of a turn, and not a second time once it goes later", () => {
    busy.add("a").add("r");
    const views = new SessionViews();
    const pull = { id: 7 } as NonNullable<SessionInfo["pull"]>;
    views.sync([info("a", "running"), info("b", "running"), { ...info("r", "running"), pull }]);
    busy.clear();
    unsettled.clear();
    const drawn = vi.fn();
    views.subscribe(drawn);
    expect(["b", "r", "gone"].map((id) => views.asksToArchive(id, "archive"))).toEqual([false, false, false]);
    expect(drawn).not.toHaveBeenCalled();
    expect(views.asksToArchive("a", "archive")).toBe(true);
    expect(views.archivingOf("a")).toEqual({ when: "asks", to: "archive" });
    expect(drawn).toHaveBeenCalledOnce();
    views.setArchiving("a", { when: "later", to: "archive" });
    expect(views.asksToArchive("a", "archive")).toBe(false);
    // On in a terminal is another question.
    expect(views.asksToArchive("a", "terminal")).toBe(true);
    expect(views.archivingOf("a")).toEqual({ when: "asks", to: "terminal" });
    views.setArchiving("a");
    expect(views.archivingOf("a")).toBeUndefined();
    expect(views.asksToArchive("a", "archive")).toBe(true);
  });

  it("asks before it archives a session in which only a subagent works, while its process runs", () => {
    helped.add("a").add("stopped");
    const views = new SessionViews();
    views.sync([info("a", "running"), info("b", "running"), info("stopped", "stopped")]);
    helped.clear();
    expect(["a", "b", "stopped"].map((id) => views.asksToArchive(id, "archive"))).toEqual([true, false, false]);
    expect(views.archivingOf("a")).toEqual({ when: "asks", to: "archive" });
  });

  it("says what a session started that still runs since that started, and asks before it archives that", () => {
    online.add("a").add("b");
    const views = new SessionViews();
    const [a, b] = [info("a", "running"), info("b", "running")];
    views.sync([
      { ...a, background: [SERVER, TESTS] },
      { ...b, background: [SERVER] },
    ]);
    const [tests, server] = views.getSnapshot();
    expect(tests).toMatchObject({ ring: "working", status: "Run the tests", since: 5 });
    expect(server).toMatchObject({ ring: "idle", status: "Idle · server runs" });
    expect(["a", "b"].map((id) => views.asksToArchive(id, "archive"))).toEqual([true, false]);
    views.sync([a, b]);
    expect(views.getSnapshot().map((s) => s.status)).toEqual(["Idle", "Idle"]);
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

  it("hangs up while your own server can't be reached, sends nothing then, and dials again once it can", () => {
    busy.add("1");
    const views = new SessionViews();
    const there = { ...info("1", "running"), server: { name: "north" } };
    views.sync([there]);
    views.sync([{ ...there, server: { name: "north", lostAt: 5 } }]);
    expect(made.get("1")).toEqual({ open: 1, close: 2 });
    expect(views.getSnapshot()[0]).toMatchObject({ ring: "idle", status: "Can't reach north" });
    // It may be over by the time it can be reached, so nothing here waits for its turn.
    expect(views.isBusy("1")).toBe(false);
    expect(() => views.sendChat("1", "Go on")).toThrow("Can't reach north");
    expect(sent).toEqual([]);
    views.sync([there]);
    expect(made.get("1")?.open).toBe(2);
    busy.clear();
  });

  it("says that a session works while only a subagent does, since that one started", () => {
    online.add("a");
    helped.add("a");
    const views = new SessionViews();
    views.sync([info("a", "running")]);
    expect(views.getSnapshot()[0]).toMatchObject({ ring: "working", status: "1 subagent works", since: 5 });
    helped.clear();
  });

  it("says how far the checklist is while an item on it is under way, and again as soon as it changes", () => {
    const item = (status: string) => ({ text: status, status });
    const under = (...items: string[]) => ({ message: "m", items: items.map(item), choices: [] });
    const older = under("doing", "waiting");
    lists.set("works", [older, under("done", "doing", "waiting"), { message: "n", choices: [{ chose: "A" }] }]);
    // Its last list is from an earlier turn, whose end left nothing under way.
    lists.set("asked something else", [older, under("done", "waiting")]);
    const views = new SessionViews();
    views.sync(["works", "asked something else", "no list"].map((id) => info(id, "running")));
    const steps = () => views.getSnapshot().map((s) => s.steps);
    expect(steps()).toEqual(["1 of 3", undefined, undefined]);
    lists.set("works", [under("done", "done", "doing")]);
    report.get("works")?.();
    expect(steps()).toEqual(["2 of 3", undefined, undefined]);
    lists.clear();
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
      { id: "1", type: "chat", text: "Fix the login" },
      { id: "1", type: "chat", text: "And the logout", behind: true },
    ]);
    await views.sendFirst("1", "Thanks");
    expect(sent).toHaveLength(3);
  });

  it("shows the conversation of a session that can't start because its folder is gone, once, and why not", async () => {
    const said = { messages: [{ id: "u", role: "user", parts: [] }], checklist: [], problem: null };
    const conversationOf = vi.fn(async (_id: string) => said);
    vi.stubGlobal("moonvane", { conversationOf });
    const views = new SessionViews();
    const gone = { ...info("1", "stopped"), folderGone: {} };
    views.sync([gone]);
    views.sync([{ ...gone, folderGone: { lost: null } }]);
    await vi.waitFor(() => expect(sent).toEqual([{ id: "1", type: "past", ...said }]));
    expect(conversationOf).toHaveBeenCalledExactlyOnceWith("1");
    // This one's process told it all before it was stopped.
    online.add("2");
    views.sync([gone, { ...info("2", "stopped"), folderGone: {} }]);
    expect(conversationOf).toHaveBeenCalledTimes(1);
    conversationOf.mockRejectedValueOnce(new Error("EACCES"));
    views.sync([gone, { ...info("3", "stopped"), folderGone: {} }]);
    await vi.waitFor(() =>
      expect(sent.at(-1)).toMatchObject({ id: "3", messages: [], problem: "Couldn't read what was said here: EACCES" }),
    );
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
    expect(sent).toEqual([{ id: "1", type: "chat", text: "Go on" }]);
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
      { id: "1", type: "chat", text: "Like this", images: [image] },
      { id: "2", type: "bash", command: "npm test" },
      { id: "3", type: "chat", text: "! this", images: [image] },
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
      { id: "1", type: "chat", text: "Fix the login" },
      { id: "1", type: "chat", text: "And the logout" },
    ]);
  });

  it("keeps a first message until its session has read its folder's settings, or asks about them", async () => {
    for (const id of ["1", "2", "3"]) unsettled.set(id, { asks: false });
    const views = new SessionViews();
    views.sync([info("1", "running"), info("2", "running"), info("3", "running")]);
    const all = [
      views.sendFirst("1", "Fix the login"),
      views.sendWhenRunning("2", "And the logout"),
      views.sendFirst("3", "! npm test"),
    ];
    expect(sent).toEqual([]);
    expect(views.firstsOf("1")).toEqual([{ text: "Fix the login", images: [], goes: true }]);
    // A command isn't a message, so the build it waits for doesn't get it as one.
    expect(views.firstsOf("3")).toEqual([{ text: "! npm test", images: [] }]);
    const heard = vi.fn();
    views.subscribe(heard);
    unsettled.delete("1");
    for (const id of ["2", "3"]) unsettled.set(id, { asks: true });
    for (const id of ["1", "2", "3"]) report.get(id)?.();
    expect(sent).toEqual([
      { id: "1", type: "chat", text: "Fix the login" },
      // It waits in the chat for your answer, where a quit makes it a draft; a command isn't a message.
      { id: "2", type: "chat", text: "And the logout", behind: true },
    ]);
    // What is kept for the next launch is looked at again.
    expect(heard).toHaveBeenCalled();
    expect(views.firstsOf("1")).toEqual([]);
    unsettled.delete("3");
    report.get("3")?.();
    await Promise.all(all);
    expect(sent.at(-1)).toEqual({ id: "3", type: "bash", command: "npm test" });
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
});
