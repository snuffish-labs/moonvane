import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { HostMsg, MainMsg } from "@moonvane/core/protocol";
import { describe, expect, it } from "vitest";
import { sessionArgs } from "../../../src/main/app/shell.js";
import { EarlyStarts, type NamedProcess } from "../../../src/main/sessions/early-start.js";
import { type SessionProcess, type SessionStart, Sessions } from "../../../src/main/sessions/sessions.js";
import type { EarlyStart } from "../../../src/shared/early-start.js";

/** A session's host process: what crosses the process boundary is faked, nothing else. */
class FakeProcess extends EventEmitter implements NamedProcess {
  stdout = new PassThrough();
  stderr = new PassThrough();
  killed = false;
  posted: MainMsg[] = [];
  constructor(public sessionId: string) {
    super();
  }
  says(...msgs: HostMsg[]): void {
    for (const msg of msgs) this.emit("message", msg);
  }
  postMessage(msg: MainMsg): void {
    this.posted.push(msg);
  }
  kill(): boolean {
    this.killed = true;
    queueMicrotask(() => this.emit("exit", 0));
    return true;
  }
}

const SHOP = "/work/shop-web";
const PLAIN: SessionStart = {
  ...{ resume: null, from: null, mode: null, model: null },
  ...{ readOnly: false, coordinator: false, startedByCoordinator: false },
};
const RUNS: HostMsg = { type: "started", pid: 41, claude: true };
const UP: HostMsg = { type: "up", ok: true };

function setup() {
  const forked: FakeProcess[] = [];
  const fork = (id: string) => {
    const child = new FakeProcess(id);
    forked.push(child);
    return child;
  };
  const shown: (EarlyStart | null)[] = [];
  const pids: number[] = [];
  /** What the folder's settings are now. */
  const settings = { now: "as they were" };
  const early = new EarlyStarts({
    fork: (_cwd, _start, id) => fork(id),
    keyOf: (cwd, start) =>
      JSON.stringify([cwd, sessionArgs([], { ...start, mode: null, model: null }, null), settings.now]),
    started: (pid) => pids.push(pid),
    changed: (now) => shown.push(now),
  });
  const messages: [string, HostMsg][] = [];
  const sessions = new Sessions(
    (cwd, start, id): SessionProcess => early.take(cwd, start, id) ?? fork(id),
    {
      forked: () => undefined,
      message: (id, msg) => messages.push([id, msg]),
      changed: () => undefined,
      died: () => undefined,
    },
    {
      isTeammates: () => false,
      mayRead: () => true,
      reviewContext: () => null,
      branchOf: () => null,
      branchNews: async () => null,
    },
  );
  const process = (at: number) => forked[at] as FakeProcess;
  return { early, sessions, forked, process, shown, pids, settings, messages };
}

describe("Claude Code that starts before you send", () => {
  it("is the one the session you send runs on, which hears all it said", async () => {
    const t = setup();
    t.early.begin(SHOP, PLAIN);
    t.process(0).says({ type: "ready" }, RUNS, UP);
    expect(t.sessions.list()).toEqual([]);
    expect(t.pids).toEqual([41]);
    const id = await t.sessions.start(SHOP, null, null, null, null, null, null, null, ["/work/docs"]);
    expect(t.forked).toHaveLength(1);
    expect(t.process(0).sessionId).toBe(id);
    expect(t.messages).toEqual([{ type: "ready" }, RUNS, UP].map((msg) => [id, msg]));
    expect(t.process(0).posted).toEqual([{ type: "folders", folders: ["/work/docs"] }]);
    // From then on it is the session's: nothing here ends it.
    await t.early.end();
    expect(t.process(0).killed).toBe(false);
    t.process(0).says({ type: "turn" });
    expect(t.messages.at(-1)).toEqual([id, { type: "turn" }]);
  });

  it("goes on starting under a session that is sent before it is ready", async () => {
    const t = setup();
    t.early.begin(SHOP, PLAIN);
    const started = t.sessions.start(SHOP, null);
    await Promise.resolve();
    expect(t.sessions.list()).toMatchObject([{ state: "starting" }]);
    t.process(0).says({ type: "ready" });
    await started;
    expect(t.forked).toHaveLength(1);
  });

  it("says that it starts once Claude Code does, then that it is ready", () => {
    const t = setup();
    t.early.begin(SHOP, PLAIN);
    t.process(0).says({ type: "ready" });
    expect(t.shown).toEqual([]);
    t.process(0).says(RUNS);
    expect(t.shown).toEqual([{ cwd: SHOP, since: expect.any(Number), ready: false, commands: null }]);
    t.process(0).says(UP);
    expect(t.shown.at(-1)).toMatchObject({ cwd: SHOP, ready: true });
  });

  it("is told of by the name the window has for the folder, which can be a link", () => {
    const t = setup();
    t.early.begin(SHOP, PLAIN, "/home/me/shop");
    t.process(0).says(RUNS);
    expect(t.shown.at(-1)).toMatchObject({ cwd: "/home/me/shop" });
  });

  it("says which commands it offers, before it is ready or after", () => {
    const t = setup();
    const commands = [{ name: "review", description: "Review the diff", argumentHint: "" }];
    t.early.begin(SHOP, PLAIN);
    t.process(0).says(RUNS, { type: "commands", commands });
    expect(t.shown.at(-1)).toMatchObject({ ready: false, commands });
    t.process(0).says(UP);
    expect(t.shown.at(-1)).toMatchObject({ ready: true, commands });
  });

  it("ends where the folder's settings ask for trust, and the session you send asks itself", async () => {
    const t = setup();
    t.early.begin(SHOP, PLAIN);
    const card = { id: "c1", kind: "trust", cwd: SHOP, files: [], fingerprint: "f" } as never;
    t.process(0).says({ type: "ready" }, { type: "card", card });
    expect(t.process(0).killed).toBe(true);
    expect(t.shown).toEqual([null]);
    void t.sessions.start(SHOP, null);
    expect(t.forked).toHaveLength(2);
  });

  it("ends when Claude Code can't start, so the session you send says why", () => {
    const t = setup();
    t.early.begin(SHOP, PLAIN);
    t.process(0).says(RUNS, { type: "up", ok: false });
    expect(t.process(0).killed).toBe(true);
    expect(t.shown.at(-1)).toBeNull();
  });

  it("ends when Claude Code stops after it was ready, so your message goes to one that runs", () => {
    const t = setup();
    t.early.begin(SHOP, PLAIN);
    t.process(0).says(RUNS, UP, { type: "failed", error: "It stopped.", tries: 0, gone: true });
    expect(t.process(0).killed).toBe(true);
    expect(t.shown.at(-1)).toBeNull();
    void t.sessions.start(SHOP, null);
    expect(t.forked).toHaveLength(2);
  });

  it("is waited for when you quit while it ends", async () => {
    const t = setup();
    t.early.begin(SHOP, PLAIN);
    let exited = false;
    t.process(0).kill = () => {
      setTimeout(() => {
        exited = true;
        t.process(0).emit("exit", 0);
      }, 20);
      return true;
    };
    void t.early.end();
    await t.early.end();
    expect(exited).toBe(true);
  });

  it("isn't used once its process ended by itself", () => {
    const t = setup();
    t.early.begin(SHOP, PLAIN);
    t.process(0).emit("exit", 1);
    void t.sessions.start(SHOP, null);
    expect(t.forked).toHaveLength(2);
  });

  it("ends when you pick another folder, and begins anew there", () => {
    const t = setup();
    t.early.begin(SHOP, PLAIN);
    t.early.begin("/work/checkout-api", PLAIN);
    expect(t.process(0).killed).toBe(true);
    void t.sessions.start("/work/checkout-api", null);
    expect(t.forked).toHaveLength(2);
  });

  it("gets another mode and model you pick while it runs", async () => {
    const t = setup();
    t.early.begin(SHOP, PLAIN);
    t.early.begin(SHOP, { ...PLAIN, mode: "plan" });
    t.early.begin(SHOP, { ...PLAIN, mode: "plan", model: "opus" });
    t.process(0).says({ type: "ready" });
    await t.sessions.start(SHOP, "plan", null, null, "opus");
    expect(t.forked).toHaveLength(1);
    expect(t.process(0).posted).toEqual([
      { type: "starts-with", mode: "plan" },
      { type: "starts-with", mode: "plan", model: "opus" },
    ]);
  });

  it("starts again for a pick you take back, since only a new start has your own default", () => {
    const t = setup();
    t.early.begin(SHOP, { ...PLAIN, mode: "acceptEdits" });
    t.early.begin(SHOP, PLAIN);
    expect(t.process(0).killed).toBe(true);
    expect(t.forked).toHaveLength(2);
  });

  it("isn't used when the folder's settings changed since, nor for a session that starts another way", () => {
    const t = setup();
    t.early.begin(SHOP, PLAIN);
    void t.sessions.start(SHOP, null, "a past session");
    expect(t.forked).toHaveLength(2);
    t.settings.now = "changed";
    void t.sessions.start(SHOP, null);
    expect(t.forked).toHaveLength(3);
  });
});
