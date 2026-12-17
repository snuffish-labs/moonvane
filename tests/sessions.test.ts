import { spawn, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { handoffMarkdown } from "@kladler/core";
import { describe, expect, it, vi } from "vitest";
import { startFromHandoff } from "../src/handoffs.js";
import { KILL_MS, READY_MS, type SessionInfo, type SessionProcess, Sessions } from "../src/sessions.js";

/**
 * A session's utilityProcess: what crosses the process boundary is faked, nothing else. It has no pid, so nothing
 * here can signal a real process that happens to have one.
 */
class FakeProcess extends EventEmitter implements SessionProcess {
  pid = undefined;
  stdout = new PassThrough();
  stderr = new PassThrough();
  killed = false;
  postMessage(): void {}
  ready(): void {
    this.emit("message", { type: "ready" });
  }
  exit(code: number): void {
    this.emit("exit", code);
  }
  kill(): boolean {
    this.killed = true;
    queueMicrotask(() => this.exit(0));
    return true;
  }
}

function setup() {
  const forked: FakeProcess[] = [];
  const starts: { resume: string | null; mode: string | null; from: string | null }[] = [];
  const lists: SessionInfo[][] = [];
  const died: SessionInfo[] = [];
  const sessions = new Sessions(
    (_cwd, start) => {
      starts.push(start);
      const p = new FakeProcess();
      forked.push(p);
      return p;
    },
    { forked: () => {}, changed: (list) => lists.push(list), died: (info) => died.push(info), killed: () => {} },
  );
  return { sessions, forked, starts, lists, died, last: () => forked.at(-1) as FakeProcess };
}

/**
 * A real Node process standing in for vc's host: ready at once, and, with `ignoreTerm`, deaf to SIGTERM as a hung
 * host is. Signals cross a real process boundary, so this is what tells SIGTERM from SIGKILL.
 */
class RealHost extends EventEmitter implements SessionProcess {
  private child;
  /** The signal that ended it, once it has. */
  signal: Promise<NodeJS.Signals | null>;
  /** The pid of the process it started, as Claude Code stands in for, once it has said it. */
  started: Promise<number>;
  constructor(ignoreTerm: boolean) {
    super();
    // It starts a child of its own that never exits, as vc starts Claude Code, and prints its pid.
    const child = `const c = require("node:child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }); console.log(c.pid);`;
    const script = `${ignoreTerm ? 'process.on("SIGTERM", () => {});' : ""} ${child} process.send({ type: "ready" }); setInterval(() => {}, 1000);`;
    this.child = spawn(process.execPath, ["-e", script], { stdio: ["ignore", "pipe", "pipe", "ipc"] });
    // Sessions listens as soon as it forks, before the child can have sent anything.
    this.child.on("message", (m) => this.emit("message", m));
    const out = this.child.stdout;
    if (!out) throw new Error("spawned with stdout piped, so it has one");
    this.started = new Promise((resolve) => out.once("data", (d: Buffer) => resolve(Number(d.toString()))));
    this.signal = new Promise((resolve) =>
      this.child.on("exit", (code, sig) => {
        this.emit("exit", code ?? 128);
        resolve(sig);
      }),
    );
  }
  /** As a utilityProcess's: gone once the process has exited. */
  get pid() {
    return this.child.exitCode === null && this.child.signalCode === null ? this.child.pid : undefined;
  }
  get stdout() {
    return this.child.stdout;
  }
  get stderr() {
    return this.child.stderr;
  }
  postMessage(): void {}
  kill(): boolean {
    return this.child.kill("SIGTERM");
  }
}

/** Whether a process still runs: one that has exited but isn't reaped yet (Z, left to whatever adopted it) doesn't. */
function alive(pid: number): boolean {
  const stat = spawnSync("ps", ["-o", "stat=", "-p", String(pid)])
    .stdout.toString()
    .trim();
  return stat !== "" && !stat.startsWith("Z");
}

describe("ending a session's process", () => {
  const withHost = (ignoreTerm: boolean) => {
    const host = new RealHost(ignoreTerm);
    const killed: [string, number, number[] | Error][] = [];
    const sessions = new Sessions(() => host, {
      forked: () => {},
      changed: () => {},
      died: () => {},
      killed: (id, pid, also) => killed.push([id, pid, also]),
    });
    return { host, killed, sessions };
  };

  it(
    "sends SIGKILL to one that ignores SIGTERM for KILL_MS and to the process it started, and says so once, however often it is stopped",
    async () => {
      const { host, killed, sessions } = withHost(true);
      await sessions.start("/work/a", null);
      const pid = host.pid;
      const child = await host.started;
      const started = Date.now();
      await Promise.all([sessions.stop("1"), sessions.stop("1")]);
      expect(Date.now() - started).toBeGreaterThanOrEqual(KILL_MS - 50);
      expect(await host.signal).toBe("SIGKILL");
      expect(killed).toEqual([["1", pid, [child]]]);
      await expect.poll(() => alive(child)).toBe(false);
      expect(sessions.list()).toMatchObject([{ state: "stopped" }]);
    },
    KILL_MS + 5_000,
  );

  it(
    "sends no SIGKILL to one that exits on SIGTERM",
    async () => {
      const { host, killed, sessions } = withHost(false);
      await sessions.start("/work/a", null);
      await sessions.archive("1");
      expect(await host.signal).toBe("SIGTERM");
      await new Promise((r) => setTimeout(r, KILL_MS + 200));
      expect(killed).toEqual([]);
      // vc's shutdown would have ended it; this stand-in host has none.
      process.kill(await host.started, "SIGKILL");
    },
    KILL_MS + 5_000,
  );
});

describe("Sessions", () => {
  it("starts a session in its own process and resolves once that is ready", async () => {
    const { sessions, last, lists } = setup();
    const started = sessions.start("/work/a", null);
    expect(sessions.list()).toMatchObject([{ id: "1", cwd: "/work/a", state: "starting" }]);
    expect(sessions.process("1")).toBeUndefined();
    last().ready();
    expect(await started).toBe("1");
    expect(sessions.process("1")).toBe(last());
    expect(lists.at(-1)).toMatchObject([{ state: "running" }]);
  });

  it("runs several sessions side by side", async () => {
    const { sessions, forked } = setup();
    const a = sessions.start("/work/a", null);
    const b = sessions.start("/work/b", null);
    for (const p of forked) p.ready();
    expect([await a, await b]).toEqual(["1", "2"]);
    expect(sessions.process("1")).not.toBe(sessions.process("2"));
    expect(sessions.list().map((s) => s.cwd)).toEqual(["/work/a", "/work/b"]);
  });

  it("fails start with the process's stderr when it ends before it is ready", async () => {
    const { sessions, last, died } = setup();
    const started = sessions.start("/work/a", null);
    last().stderr.write("no token\n");
    await new Promise((r) => setImmediate(r));
    last().exit(1);
    await expect(started).rejects.toThrow("no token");
    expect(sessions.list()).toMatchObject([{ state: "stopped", exitCode: 1, error: "no token" }]);
    expect(died).toEqual([]);
  });

  it("fails start when the process can't be forked", async () => {
    const sessions = new Sessions(
      () => {
        throw new Error("vc is not built");
      },
      { forked: () => {}, changed: () => {}, died: () => {}, killed: () => {} },
    );
    await expect(sessions.start("/work/a", null)).rejects.toThrow("vc is not built");
    expect(sessions.list()).toMatchObject([{ state: "stopped", error: "vc is not built" }]);
  });

  it("keeps a stopped session in the list, without an error", async () => {
    const { sessions, last, died } = setup();
    const started = sessions.start("/work/a", null);
    last().ready();
    await started;
    await sessions.stop("1");
    expect(last().killed).toBe(true);
    expect(sessions.list()).toEqual([
      { id: "1", cwd: "/work/a", state: "stopped", startedAt: expect.any(Number), exitCode: 0 },
    ]);
    expect(sessions.process("1")).toBeUndefined();
    expect(died).toEqual([]);
  });

  it("restarts a session in the same folder under the same id", async () => {
    const { sessions, forked } = setup();
    const started = sessions.start("/work/a", null);
    forked[0]?.ready();
    await started;
    const restarted = sessions.restart("1");
    await new Promise((r) => setImmediate(r));
    expect(forked).toHaveLength(2);
    forked[1]?.ready();
    await restarted;
    expect(forked[0]?.killed).toBe(true);
    expect(sessions.list()).toMatchObject([{ id: "1", cwd: "/work/a", state: "running" }]);
    expect(sessions.process("1")).toBe(forked[1]);
  });

  it("reports a running session whose process dies", async () => {
    const { sessions, last, died } = setup();
    const started = sessions.start("/work/a", null);
    last().ready();
    await started;
    last().stderr.write("out of memory\n");
    await new Promise((r) => setImmediate(r));
    last().exit(134);
    expect(died).toMatchObject([{ id: "1", state: "stopped", exitCode: 134, error: "out of memory" }]);
  });

  it("restarts a session that died with its conversation where it was, in the mode it started with and on the user's own model", async () => {
    const { sessions, last, starts } = setup();
    const started = sessions.start("/work/a", "plan", null, null, "sonnet");
    last().ready();
    await started;
    last().emit("message", { type: "session", id: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b" });
    last().exit(134);
    const restarted = sessions.restart("1");
    await new Promise((r) => setImmediate(r));
    last().ready();
    await restarted;
    expect(starts).toEqual([
      { resume: null, mode: "plan", model: "sonnet", from: null },
      { resume: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b", mode: "plan", model: null, from: null },
    ]);
    expect(sessions.list()).toMatchObject([{ id: "1", state: "running" }]);
    expect(sessions.open()).toMatchObject([{ mode: "plan", model: null }]);
  });

  it("lists the open sessions with the Claude Code session each goes on with, and says when that changes", async () => {
    const { sessions, forked, lists } = setup();
    const a = sessions.start("/work/a", "plan");
    const b = sessions.start("/work/b", null, "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b");
    for (const p of forked) p.ready();
    await Promise.all([a, b]);
    const seen = lists.length;
    forked[0]?.emit("message", { type: "session", id: "1a2b3c4d-1d2a-4e5f-8a6b-7c8d9e0f1a2b" });
    expect(lists.length).toBe(seen + 1);
    await sessions.stop("2");
    expect(sessions.open()).toEqual([
      {
        cwd: "/work/a",
        resume: "1a2b3c4d-1d2a-4e5f-8a6b-7c8d9e0f1a2b",
        mode: "plan",
        model: null,
        title: null,
        handoff: null,
        done: false,
      },
    ]);
  });

  it("says which Claude Code session a session goes on with, once it has one", async () => {
    const { sessions, last } = setup();
    const started = sessions.start("/work/a", null);
    last().ready();
    await started;
    expect(sessions.claudeSession("1")).toBeNull();
    last().emit("message", { type: "session", id: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b" });
    expect(sessions.claudeSession("1")).toBe("0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b");
  });

  it("starts a session that goes on with a Claude Code session", async () => {
    const { sessions, last, starts } = setup();
    const started = sessions.start("/work/a", null, "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b");
    last().ready();
    await started;
    expect(starts).toEqual([{ resume: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b", mode: null, model: null, from: null }]);
  });

  it("reopens a Claude Code session in the session already going on with it, starting that again if it stopped", async () => {
    const { sessions, forked, last, starts } = setup();
    const claude = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
    const first = sessions.reopen("/work/a", claude);
    last().ready();
    expect(await first).toBe("1");
    // Open already: the same session, no new process.
    expect(await sessions.reopen("/work/a", claude)).toBe("1");
    expect(forked).toHaveLength(1);
    await sessions.stop("1");
    const again = sessions.reopen("/work/a", claude);
    await new Promise((r) => setImmediate(r));
    last().ready();
    expect(await again).toBe("1");
    expect(starts).toEqual([
      { resume: claude, mode: null, model: null, from: null },
      { resume: claude, mode: null, model: null, from: null },
    ]);
    expect(sessions.list()).toMatchObject([{ id: "1", state: "running" }]);
  });

  it("continues from a past session in a new one, and restarts that one as itself once it has its own", async () => {
    const { sessions, last, starts } = setup();
    const past = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
    const own = "1a2b3c4d-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
    const started = sessions.continueFrom("/work/a", past);
    last().ready();
    expect(await started).toBe("1");
    last().emit("message", { type: "session", id: own });
    const restarted = sessions.restart("1");
    await new Promise((r) => setImmediate(r));
    last().ready();
    await restarted;
    expect(starts).toEqual([
      { resume: null, mode: null, model: null, from: past },
      { resume: own, mode: null, model: null, from: null },
    ]);
  });

  it("names a session, keeps the name across restarts and launches, and gives the folder's back for a blank one", async () => {
    const { sessions, last, lists } = setup();
    const started = sessions.start("/work/a", null, null, "Fix the login");
    last().ready();
    await started;
    expect(sessions.list()).toMatchObject([{ id: "1", title: "Fix the login" }]);
    sessions.rename("1", "  Payments  ");
    expect(lists.at(-1)).toMatchObject([{ title: "Payments" }]);
    const restarted = sessions.restart("1");
    await new Promise((r) => setImmediate(r));
    last().ready();
    await restarted;
    expect(sessions.list()).toMatchObject([{ state: "running", title: "Payments" }]);
    expect(sessions.open()).toEqual([
      { cwd: "/work/a", resume: null, mode: null, model: null, title: "Payments", handoff: null, done: false },
    ]);
    sessions.rename("1", " ");
    expect(sessions.list()[0]).not.toHaveProperty("title");
    expect(sessions.open()).toMatchObject([{ title: null }]);
  });

  it("marks a session done and not done, keeping the mark across restarts and launches", async () => {
    const { sessions, last, lists } = setup();
    const started = sessions.start("/work/a", null);
    last().ready();
    await started;
    expect(sessions.list()[0]).not.toHaveProperty("done");
    sessions.markDone("1", true);
    expect(lists.at(-1)).toMatchObject([{ done: true }]);
    const restarted = sessions.restart("1");
    await new Promise((r) => setImmediate(r));
    last().ready();
    await restarted;
    expect(sessions.list()).toMatchObject([{ state: "running", done: true }]);
    const saved = sessions.open();
    expect(saved).toMatchObject([{ done: true }]);
    // The next launch, from what this one saved.
    const next = setup();
    const [back] = next.sessions.bringBack(saved);
    next.last().ready();
    await back?.ready;
    expect(next.sessions.list()).toMatchObject([{ state: "running", done: true }]);
    next.sessions.markDone("1", false);
    expect(next.sessions.list()[0]).not.toHaveProperty("done");
    expect(next.sessions.open()).toMatchObject([{ done: false }]);
    expect(() => sessions.markDone("9", true)).toThrow("No session 9");
  });

  it("says what a session is about once Claude Code names it, telling the window only of a new name", async () => {
    const { sessions, last, lists } = setup();
    const started = sessions.start("/work/a", null);
    last().ready();
    await started;
    const before = lists.length;
    sessions.describe("1", "Fix sheet height");
    sessions.describe("1", "Fix sheet height");
    sessions.describe("9", "gone");
    expect(lists.length).toBe(before + 1);
    expect(lists.at(-1)).toMatchObject([{ id: "1", task: "Fix sheet height" }]);
    const restarted = sessions.restart("1");
    await new Promise((r) => setImmediate(r));
    expect(sessions.list()).toMatchObject([{ state: "starting", task: "Fix sheet height" }]);
    last().ready();
    await restarted;
  });

  it("archives a session: its process ends and it leaves the list and the sessions a launch brings back", async () => {
    const { sessions, forked, died, lists } = setup();
    const a = sessions.start("/work/a", null);
    const b = sessions.start("/work/b", null);
    for (const p of forked) p.ready();
    await Promise.all([a, b]);
    await sessions.archive("1");
    expect(forked[0]?.killed).toBe(true);
    expect(died).toEqual([]);
    expect(lists.at(-1)).toMatchObject([{ id: "2" }]);
    expect(sessions.list()).toHaveLength(1);
    expect(sessions.open()).toMatchObject([{ cwd: "/work/b" }]);
  });

  it("names the sessions a launch brings back by id, in the same order, leaving out a stopped one", async () => {
    const { sessions, forked } = setup();
    const started = ["/work/a", "/work/b", "/work/c"].map((cwd) => sessions.start(cwd, null));
    for (const p of forked) p.ready();
    await Promise.all(started);
    await sessions.stop("2");
    expect(sessions.open().map((s) => s.cwd)).toEqual(["/work/a", "/work/c"]);
    expect(sessions.openIds()).toEqual(["1", "3"]);
  });

  it("archives a session while it restarts or starts, leaving no process behind and saying why the start ended", async () => {
    const { sessions, forked, last } = setup();
    const a = sessions.start("/work/a", null);
    forked[0]?.ready();
    await a;
    const restarted = sessions.restart("1");
    const archived = sessions.archive("1");
    await archived;
    // Whichever of the two goes on first after the exit, the restart ends and its process with it.
    await expect(restarted).rejects.toThrow(/Session 1 was (archived|stopped before it was ready)/);
    expect(forked.every((p) => p.killed)).toBe(true);
    const b = sessions.start("/work/b", null);
    await sessions.archive("2");
    await expect(b).rejects.toThrow("Session 2 was stopped before it was ready");
    expect(last().killed).toBe(true);
    expect(sessions.list()).toEqual([]);
  });

  it("stops a session that doesn't say it is ready in time, and fails its start saying so", async () => {
    vi.useFakeTimers();
    try {
      const { sessions, last, died } = setup();
      const started = sessions.start("/work/a", null);
      const failed = expect(started).rejects.toThrow("vc didn't say it was ready within 60 s");
      await vi.advanceTimersByTimeAsync(READY_MS);
      await failed;
      expect(last().killed).toBe(true);
      // A ready that comes too late doesn't bring it back.
      last().ready();
      await vi.advanceTimersByTimeAsync(0);
      expect(sessions.list()).toMatchObject([{ state: "stopped", error: expect.stringContaining("ready within") }]);
      expect(sessions.open()).toEqual([]);
      expect(died).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("brings back the last launch's sessions without waiting for them, each ready or failing on its own", async () => {
    const { sessions, forked } = setup();
    const saved = ["/work/a", "/work/b", "/work/c"].map((cwd) => ({
      cwd,
      resume: `claude-${cwd}`,
      mode: null,
      model: null,
      title: null,
      handoff: null,
      done: false,
    }));
    const back = sessions.bringBack(saved);
    // At once, while none is ready yet: the window shows them starting.
    expect(back.map((s) => [s.id, s.cwd])).toEqual([
      ["1", "/work/a"],
      ["2", "/work/b"],
      ["3", "/work/c"],
    ]);
    expect(sessions.list().map((s) => s.state)).toEqual(["starting", "starting", "starting"]);
    forked[0]?.ready();
    forked[2]?.exit(1);
    expect(await back[0]?.ready).toBe("1");
    await expect(back[2]?.ready).rejects.toThrow("vc exited (1) before it was ready");
    expect(sessions.list().map((s) => s.state)).toEqual(["running", "starting", "stopped"]);
  });

  it("errors on a session it doesn't know", async () => {
    const { sessions } = setup();
    expect(() => sessions.stop("9")).toThrow("No session 9");
    await expect(sessions.restart("9")).rejects.toThrow("No session 9");
    expect(() => sessions.rename("9", "x")).toThrow("No session 9");
    await expect(sessions.archive("9")).rejects.toThrow("No session 9");
  });
});

describe("starting from a handoff", () => {
  const OLD = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
  /** A handoff from phase 2, written where HO1a writes it. */
  function handoffFile(cwd: string): string {
    const file = join(cwd, "2-to-3.md");
    const outline = {
      goal: "Rewrite checkout.",
      done: "The payment service.",
      decisions: [],
      didntWork: [],
      next: ["Cart summary component"],
      readFirst: ["src/payments/gateway.ts", "src/payments/errors.ts"],
      questions: [],
    };
    const checks = {
      branch: "checkout/payments",
      commit: "a41c9e2",
      uncommitted: 0,
      tokens: 612_000,
      tests: null,
      pull: null,
    };
    writeFileSync(file, handoffMarkdown({ title: "Checkout rewrite", from: 2, to: 3, outline, checks }));
    return file;
  }

  it("starts a fresh session in the same folder whose first message names the handoff and what to read first", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "kladler-from-handoff-"));
    const file = handoffFile(cwd);
    const { sessions, forked, starts } = setup();
    const old = sessions.start(cwd, null, OLD);
    forked[0]?.ready();
    await old;
    const started = startFromHandoff(sessions, file, { cwd, from: OLD }, "acceptEdits", "opus");
    await vi.waitFor(() => expect(forked).toHaveLength(2));
    forked[1]?.ready();
    const { id, message } = await started;
    expect(starts[1]).toEqual({ resume: null, mode: "acceptEdits", model: "opus", from: null });
    expect(message).toBe(
      "Go on from the handoff the last phase wrote: read 2-to-3.md first. Then read the files it names:\n\n" +
        "- src/payments/gateway.ts\n- src/payments/errors.ts",
    );
    expect(sessions.list().find((s) => s.id === id)?.handoff).toMatchObject({ file, phase: 2, from: OLD });
    // The session that wrote it goes on as it was.
    expect(sessions.list()[0]).toMatchObject({ id: "1", state: "running" });
    expect(sessions.claudeSession("1")).toBe(OLD);
  });

  it("keeps the link across a restart and in what the next launch brings back", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "kladler-from-handoff-"));
    const file = handoffFile(cwd);
    const { sessions, forked, last, starts } = setup();
    const started = startFromHandoff(sessions, file, { cwd, from: OLD }, null, null);
    await vi.waitFor(() => expect(forked).toHaveLength(1));
    last().ready();
    const { id } = await started;
    const link = sessions.list()[0]?.handoff;
    last().emit("message", { type: "session", id: "1a2b3c4d-1d2a-4e5f-8a6b-7c8d9e0f1a2b" });
    const restarted = sessions.restart(id);
    await new Promise((r) => setImmediate(r));
    last().ready();
    await restarted;
    expect(starts.at(-1)?.resume).toBe("1a2b3c4d-1d2a-4e5f-8a6b-7c8d9e0f1a2b");
    expect(sessions.list()[0]?.handoff).toEqual(link);
    expect(sessions.open()).toMatchObject([{ resume: "1a2b3c4d-1d2a-4e5f-8a6b-7c8d9e0f1a2b", handoff: link }]);
  });
});
