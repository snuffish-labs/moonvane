import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type HostMsg, hostMsgOf, type MainMsg } from "@moonvane/core/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Coordinators } from "../../../src/main/coordinator/coordinator.js";
import { Words } from "../../../src/main/coordinator/words.js";
import { Worktrees } from "../../../src/main/coordinator/worktrees.js";
import { LOOKED_MS, Looked } from "../../../src/main/sessions/looked.js";
import { type SessionProcess, Sessions } from "../../../src/main/sessions/sessions.js";
import { WorkspaceStore } from "../../../src/main/windows/workspace-store.js";

/** A session's host process, which is ready at once: what crosses the process boundary is faked, nothing else. */
class FakeProcess extends EventEmitter implements SessionProcess {
  stdout = null;
  stderr = null;
  posted: MainMsg[] = [];
  constructor() {
    super();
    queueMicrotask(() => this.emit("message", { type: "ready" }));
  }
  tell(msg: HostMsg): void {
    this.emit("message", msg);
  }
  postMessage(msg: MainMsg): void {
    this.posted.push(msg);
  }
  kill(): boolean {
    queueMicrotask(() => this.emit("exit", 0));
    return true;
  }
}

const ORDER = "#4211 goes first if two collide";

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-decided-")));
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 24, 11, 0) });
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

const wait = (ms: number) => vi.setSystemTime(Date.now() + ms);

/** What `main.ts` wires for the quiet row, on the profile in `root`; again on the same files is a relaunch. */
async function launch() {
  const processes = new Map<string, FakeProcess>();
  const failed = vi.fn();
  const words = new Words(join(root, "coordinators.json"), failed, () => queueMicrotask(count));
  words.load();
  const store = new WorkspaceStore({
    ...{ file: join(root, "open-sessions.json"), onChange: () => undefined, onSaveError: failed },
  });
  const count = () => sessions.countDecided((coordinator, at) => words.decidedSince(coordinator, at));
  const sessions: Sessions = new Sessions(
    (_cwd, _start, id) => {
      const p = new FakeProcess();
      processes.set(id, p);
      return p;
    },
    {
      forked: () => undefined,
      changed: (list) => {
        coordinators.follow(list);
        looked.track(list);
        store.syncSessions(sessions);
        count();
      },
      died: () => undefined,
      message: (id, msg) => {
        if (msg.type === "coordinate") void coordinators.answer(id, msg.ask, msg.call).then(count);
        coordinators.heard(id, msg);
      },
    },
    {
      ...{ isTeammates: () => false, mayRead: () => true, reviewContext: () => null },
      ...{ branchOf: () => null, branchNews: async () => null },
    },
  );
  const coordinators: Coordinators = new Coordinators({
    ...{ sessions: () => sessions, nameOf: (id) => id, cardWaits: () => false, conversation: async () => [] },
    ...{ worktrees: new Worktrees(join(root, "worktrees")), words },
  });
  const looked = new Looked({
    ...{ sessions: () => sessions.list(), onScreenWith: (id) => [id], keep: async () => undefined },
    ...{ count: async () => ({ added: 0, removed: 0 }), note: () => undefined, failed, now: Date.now },
    saw: (id, at) => sessions.noteLookedAt(id, at),
  });
  const { failures } = await store.restore(sessions, { dir: null, baseDir: root });
  expect(await failures).toEqual([]);

  let asks = 0;
  /** Has the coordinator call one of its tools; resolves with what it gets back. */
  const call = async (by: string, what: object): Promise<Record<string, unknown>> => {
    asks += 1;
    const ask = asks;
    const process = processes.get(by);
    const msg = hostMsgOf({ type: "coordinate", ask, call: what });
    if (!process || !msg) throw new Error("nothing can answer that call");
    process.tell(msg);
    return vi.waitFor(() => {
      const answer = process.posted.find((m) => m.type === "coordinated" && m.ask === ask);
      if (answer?.type !== "coordinated") throw new Error("not answered yet");
      return "error" in answer ? { error: answer.error } : answer.value;
    });
  };
  return {
    ...{ sessions, coordinators, looked, processes, call },
    /** What the quiet row says of session `id`. */
    decided: (id: string) => sessions.list().find((s) => s.id === id)?.decided,
    look: (id: string | null) => looked.look(id),
    /** Quits as main does: what is shown counts, and no save comes after that. */
    quit: async () => {
      looked.quit();
      store.freezeForQuit();
      await Promise.all(sessions.list().map((s) => sessions.stop(s.id)));
      await store.flushed();
    },
  };
}

function repo(name: string): string {
  const cwd = join(root, name);
  mkdirSync(cwd);
  execFileSync("git", ["-C", cwd, "init", "-q"]);
  return cwd;
}

/** A coordinator with a session at work, and how it tells that session something under your word. */
async function atWork() {
  const app = await launch();
  const cwd = repo("shop-web");
  const by = await app.coordinators.start(cwd, { mode: null, model: null });
  const report = await app.sessions.startFor(by, cwd, "#4215 Report export", "Add a PDF export.");
  app.processes.get(by)?.tell({ type: "sent", text: `Do #4211 and #4215. ${ORDER}.` });
  const { word } = await app.call(by, { tool: "note_word", quote: ORDER });
  const link = app.sessions.linkOf(report);
  const decide = (text = "Build on #4211's branch.") =>
    app.call(by, { tool: "message_session", session: link, text, word, summary: "Told #4215 to wait." });
  return { ...app, by, report, decide };
}

describe("what a coordinator decided since you looked at its conversation", () => {
  it("is counted with the time of the last one, on the coordinator alone", async () => {
    const { by, report, decide, decided } = await atWork();
    expect(decided(by)).toBeUndefined();
    await decide();
    wait(5 * 60_000);
    const last = Date.now();
    await decide();
    await vi.waitFor(() => expect(decided(by)).toEqual({ count: 2, at: last }));
    expect(decided(report)).toBeUndefined();
  });

  it("isn't counted when nothing was sent", async () => {
    const { by, report, sessions, decide, decided } = await atWork();
    await sessions.stop(report);
    expect((await decide()).error).toContain("isn't running");
    expect(decided(by)).toBeUndefined();
  });

  it("starts over once you have looked at the conversation, and not when you only passed it", async () => {
    const { by, report, decide, decided, look } = await atWork();
    await decide();
    await vi.waitFor(() => expect(decided(by)?.count).toBe(1));
    look(by);
    wait(LOOKED_MS - 1);
    look(report);
    wait(LOOKED_MS);
    look(null);
    expect(decided(by)?.count).toBe(1);
    look(by);
    wait(LOOKED_MS);
    look(null);
    expect(decided(by)).toBeUndefined();
    wait(1000);
    const last = Date.now();
    await decide();
    await vi.waitFor(() => expect(decided(by)).toEqual({ count: 1, at: last }));
  });

  it("is the same after a quit and a relaunch", async () => {
    const { by, decide, look, quit } = await atWork();
    await decide();
    look(by);
    wait(LOOKED_MS);
    look(null);
    wait(1000);
    const last = Date.now();
    await decide();
    await quit();
    const again = await launch();
    const [coordinator] = again.sessions.list();
    expect(coordinator?.decided).toEqual({ count: 1, at: last });
  });

  it("has been seen when MoonVane quits on the conversation", async () => {
    const { by, decide, look, quit } = await atWork();
    await decide();
    look(by);
    wait(LOOKED_MS);
    await quit();
    const again = await launch();
    expect(again.sessions.list().map((s) => s.decided)).toEqual([undefined, undefined]);
  });
});
