// The sessions a coordinator started beyond the number you let run at a time (decision 0087): real sessions, worktrees,
// words and open-sessions.json, with the process each session runs in faked.

import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { MainMsg } from "@moonvane/core/protocol";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Coordinators } from "../../../src/main/coordinator/coordinator.js";
import { Landings } from "../../../src/main/coordinator/landing.js";
import { landingPulls } from "../../../src/main/coordinator/landing-pulls.js";
import { Notes } from "../../../src/main/coordinator/notes.js";
import { WAKE_MS, Wakes } from "../../../src/main/coordinator/wakes.js";
import { Words } from "../../../src/main/coordinator/words.js";
import { Worktrees } from "../../../src/main/coordinator/worktrees.js";
import { type SessionInfo, type SessionProcess, Sessions } from "../../../src/main/sessions/sessions.js";
import { WorkspaceStore } from "../../../src/main/windows/workspace-store.js";

class FakeProcess extends EventEmitter implements SessionProcess {
  stdout = null;
  stderr = null;
  posted: MainMsg[] = [];
  constructor() {
    super();
    queueMicrotask(() => this.emit("message", { type: "ready" }));
  }
  postMessage(msg: MainMsg): void {
    this.posted.push(msg);
  }
  kill(): boolean {
    queueMicrotask(() => this.emit("exit", 0));
    return true;
  }
}

vi.setConfig({ testTimeout: 30_000 });

let root: string;
let web: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-queue-")));
  web = join(root, "shop-web");
  mkdirSync(web);
  git("init", "-q", "-b", "main");
  writeFileSync(join(web, "README.md"), "# shop-web\n");
  git("add", ".");
  git("commit", "-q", "-m", "First");
});
/** Ends what a launch still does in `root`. */
const quits: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(quits.splice(0).map((quit) => quit()));
  rmSync(root, { recursive: true, force: true });
});

const git = (...args: string[]) =>
  String(execFileSync("git", ["-C", web, "-c", "user.name=T", "-c", "user.email=t@example.com", ...args]));

const wanted = (name: string) => ({ name, brief: `Do ${name}.`, branch: `lanes/${name}`, owns: `src/${name}` });

/** Git makes several worktrees in a row, on a machine that may be busy. */
const SLOW = { timeout: 10_000 };

/** MoonVane as one launch has it, with what the last one kept in `root`. */
async function launch() {
  const limits = { sessions: 3 };
  const processes = new Map<string, FakeProcess>();
  /** Folders no process starts in. */
  const broken = new Set<string>();
  const failed = vi.fn();
  const words = new Words(join(root, "coordinators.json"), failed, () => undefined);
  words.load();
  const store = new WorkspaceStore({
    ...{ file: join(root, "open-sessions.json"), onChange: () => undefined, onSaveError: failed },
  });
  const sessions: Sessions = new Sessions(
    (cwd, _start, id) => {
      if (broken.has(basename(cwd))) throw new Error("Session host is not built");
      const p = new FakeProcess();
      processes.set(id, p);
      return p;
    },
    {
      forked: () => undefined,
      changed: (list) => {
        coordinators.follow(list);
        store.syncSessions(sessions);
      },
      died: () => undefined,
      message: (id, msg) => wakes.heard(id, msg),
      exited: (id) => coordinators.drop(id),
    },
    {
      ...{ isTeammates: () => false, mayRead: () => true, reviewContext: () => null },
      ...{ branchOf: () => null, branchNews: async () => null },
    },
  );
  const about = {
    ...{ sessions: () => sessions, cardWaits: () => false, conversation: async () => [], words, failed },
    nameOf: (id: string) => sessions.list().find((s) => s.id === id)?.title ?? "untitled",
  };
  const worktrees = new Worktrees(join(root, "worktrees"));
  const coordinators: Coordinators = new Coordinators({
    ...{ ...about, worktrees, limits: () => limits, notes: new Notes(join(root, "notes"), () => undefined) },
    tookBack: () => undefined,
    leftQueue: (id, error) => wakes.leftQueue(id, error),
  });
  quits.push(async () => {
    await worktrees.stop();
    await store.flushed();
  });
  const workLeft = async () => ({ commits: 0, files: 0 });
  const wakes: Wakes = new Wakes({ ...about, checked: async () => null, workLeft });
  const { first, failures } = await store.restore(sessions, { dir: null, baseDir: root });
  expect(await failures).toEqual([]);
  const id = first ?? (await coordinators.start(web, { mode: "auto", model: "opus" }));

  const heard = () => processes.get(id)?.posted ?? [];
  const card = () =>
    heard()
      .flatMap((m) => (m.type === "proposed" ? [m.card] : []))
      .at(-1);
  let asks = 0;
  /** Has the coordinator call a tool; gives what it gets back, once it does. */
  const call = async (what: Parameters<Coordinators["answer"]>[2]) => {
    asks += 1;
    const ask = asks;
    await coordinators.answer(id, ask, what);
    return () => heard().find((m) => m.type === "coordinated" && m.ask === ask);
  };
  /** Has it propose sessions, and presses Start; resolves with what the coordinator is told. */
  const start = async (...names: string[]) => {
    const answer = await call({
      ...{ tool: "start_sessions", sessions: names.map((name) => ({ ...wanted(name), folder: web })) },
    });
    coordinators.startProposal(
      id,
      card()?.id ?? "",
      card()?.sessions.map((s) => s.brief),
    );
    return vi.waitFor(() => {
      const said = answer() ?? (card()?.problem === undefined ? undefined : { error: card()?.problem });
      if (!said) throw new Error("not yet");
      return said;
    }, SLOW);
  };
  /** The sessions it started: each one's name and state, and `done` for one that is. */
  const its = () =>
    sessions
      .list()
      .flatMap((s) => (s.startedBy === id ? [`${s.title} ${s.done ? "done" : s.state}${s.error ? "!" : ""}`] : []));
  const named = (name: string): SessionInfo => {
    const session = sessions.list().find((s) => s.title === name);
    if (!session) throw new Error(`No session ${name}`);
    return session;
  };
  const settles = (states: string[]) => vi.waitFor(() => expect(its()).toEqual(states), SLOW);
  return {
    ...{ id, limits, broken, failed, store, sessions, coordinators, worktrees, wakes, processes },
    ...{ heard, card, call, start, its, named, settles },
  };
}

it("starts as many as may run at a time, and queues the rest with their briefs and no worktree", async () => {
  const c = await launch();
  const said = await c.start("a", "b", "c", "d");
  expect(c.card()).toMatchObject({ atATime: 3 });
  expect(c.its()).toEqual(["a running", "b running", "c running", "d queued"]);
  expect(said).toMatchObject({
    value: {
      sessions: [
        { name: "a", folder: expect.stringContaining("lanes-a") },
        { name: "b" },
        { name: "c" },
        {
          name: "d",
          branch: "lanes/d",
          id: c.named("d").link,
          queued: expect.stringContaining("one of your sessions is done"),
        },
      ],
    },
  });
  expect(c.named("d")).toMatchObject({
    ...{ cwd: web, branch: { name: "lanes/d", pushed: false } },
    brief: expect.stringMatching(/^Do d\.\n\nYou own src\/d/),
  });
  expect(git("branch", "--list", "lanes/*")).not.toContain("lanes/d");
  expect(c.processes.size).toBe(4);
});

it("starts a queued one, the oldest first, when one is done or archived, in a worktree and with its brief", async () => {
  const c = await launch();
  await c.start("a", "b", "c", "d", "e");
  c.sessions.markDone(c.named("a").id, true);
  await c.settles(["a done", "b running", "c running", "d running", "e queued"]);
  const d = c.named("d");
  expect(d.cwd).toBe(join(root, "worktrees", basename(join(d.cwd, "..")), "lanes-d"));
  expect(d.brief).toBeUndefined();
  expect(c.processes.get(d.id)?.posted).toMatchObject([
    { type: "say", text: expect.stringMatching(/^Do d\./), by: { who: "coordinator", label: "brief" } },
  ]);
  expect(c.sessions.open().find((s) => s.title === "d")).toMatchObject({ mode: "auto", model: "opus", queued: null });
  await c.sessions.archive(c.named("b").id);
  await c.settles(["a done", "c running", "d running", "e running"]);
});

it("starts as many more as Settings lets run once that number goes up, and stops none when it goes down", async () => {
  const c = await launch();
  await c.start("a", "b", "c", "d", "e");
  c.limits.sessions = 4;
  c.coordinators.startWaiting();
  // A second change while the first one's worktree is made starts no second.
  c.coordinators.startWaiting();
  await c.settles(["a running", "b running", "c running", "d running", "e queued"]);
  c.limits.sessions = 1;
  c.coordinators.startWaiting();
  c.sessions.markDone(c.named("a").id, true);
  c.sessions.markDone(c.named("b").id, true);
  await c.worktrees.make([], () => undefined);
  expect(c.its()).toEqual(["a done", "b done", "c running", "d running", "e queued"]);
});

it("holds the number whatever the coordinator calls, and no call changes it", async () => {
  const c = await launch();
  await c.start("a", "b", "c", "d");
  const session = c.named("d").link ?? "";
  const calls = [
    { tool: "list_sessions" },
    { tool: "read_session", id: session },
    { tool: "message_session", session, text: "Start now.", word: "w1", summary: "Told it to start." },
    { tool: "pass_on", session, question: "Start?", why: "It waits", rule: "" },
    { tool: "note_word", quote: "run four at a time" },
    { tool: "list_words" },
    { tool: "write_note", subject: "Limits", line: "Four run at a time.", session },
    { tool: "read_notes" },
  ] as const;
  for (const what of calls) await c.call(what);
  await c.start("e");
  await c.worktrees.make([], () => undefined);
  expect(c.limits).toEqual({ sessions: 3 });
  expect(c.its()).toEqual(["a running", "b running", "c running", "d queued", "e queued"]);
  const listed = (await c.call({ tool: "list_sessions" }))();
  expect(listed).toMatchObject({
    value: { sessions: [{}, {}, {}, { name: "d", state: "queued", branch: "lanes/d", left: null }, {}] },
  });
});

it("keeps the queue across a quit, and goes on with it at the next launch", async () => {
  const before = await launch();
  await before.start("a", "b", "c", "d");
  await before.store.flushed();
  before.store.freezeForQuit();

  const c = await launch();
  await c.settles(["a running", "b running", "c running", "d queued"]);
  expect(c.named("d")).toMatchObject({ brief: expect.stringContaining("Do d."), branch: { name: "lanes/d" } });
  c.sessions.markDone(c.named("c").id, true);
  await c.settles(["a running", "b running", "c done", "d running"]);
});

it("says on its row and to the coordinator why one couldn't start, starts the next, and tries again when you ask", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], shouldAdvanceTime: true });
  const c = await launch();
  await c.start("a", "b", "c", "d", "e");
  git("branch", "lanes/d");
  c.sessions.markDone(c.named("a").id, true);
  await c.settles(["a done", "b running", "c running", "d queued!", "e running"]);
  expect(c.named("d").error).toContain("There is already a branch lanes/d");
  expect((await c.call({ tool: "list_sessions" }))()).toMatchObject({
    value: {
      sessions: [
        {},
        {},
        {},
        { state: "queued", cantStart: expect.stringMatching(/already a branch.*Only the person/) },
        {},
      ],
    },
  });
  await vi.advanceTimersByTimeAsync(WAKE_MS);
  const wake = c.heard().find((m) => m.type === "say");
  expect(wake).toMatchObject({ by: { label: "wake", wake: { headline: "d couldn't start", more: 1 } } });
  expect(wake).toMatchObject({
    text: expect.stringMatching(
      /\[d\]\(session:\w+\) couldn't start when a place came free: “.*already a branch.*\[e\]\(session:\w+\) started/s,
    ),
  });

  git("branch", "-D", "lanes/d");
  await c.sessions.restart(c.named("d").id);
  // There is no place for it now, so it waits again.
  expect(c.its()).toEqual(["a done", "b running", "c running", "d queued", "e running"]);
  await expect(c.sessions.restart(c.named("d").id)).rejects.toThrow("MoonVane starts it at its turn");
  c.sessions.markDone(c.named("b").id, true);
  await c.settles(["a done", "b done", "c running", "d running", "e running"]);
});

it("leaves one whose process doesn't start stopped in its worktree, where Restart gives it its brief", async () => {
  const c = await launch();
  await c.start("a", "b", "c", "d");
  c.broken.add("lanes-d");
  c.sessions.markDone(c.named("a").id, true);
  await c.settles(["a done", "b running", "c running", "d stopped!"]);
  c.broken.clear();
  await c.sessions.restart(c.named("d").id);
  expect(c.processes.get(c.named("d").id)?.posted).toMatchObject([
    { type: "say", text: expect.stringMatching(/^Do d\./) },
  ]);
});

it("lets one go when it is archived, also while its worktree is made, and all of them with their coordinator", async () => {
  const c = await launch();
  await c.start("a", "b", "c", "d", "e", "f");
  c.sessions.markDone(c.named("a").id, true);
  await c.sessions.archive(c.named("d").id);
  await c.settles(["a done", "b running", "c running", "e running", "f queued"]);
  expect(git("branch", "--list", "lanes/*")).not.toContain("lanes/d");
  await c.sessions.archive(c.id);
  expect(c.sessions.list().map((s) => s.title)).toEqual(["a", "b", "c", "e"]);
});

it("has nothing to mark done, write to or show in Landing before it starts", async () => {
  const c = await launch();
  await c.start("a", "b", "c", "d");
  const { id } = c.named("d");
  expect(() => c.sessions.markDone(id, true)).toThrow("It hasn't started");
  await expect(c.sessions.ensureRunning(id)).rejects.toThrow("waits in the queue");
  expect(c.sessions.send(id, { type: "say", text: "Hi", by: { who: "moonvane", label: "wake" } })).toBe(false);
  // Without a remote, nothing is asked of it.
  const devOps = (): never => expect.unreachable("Azure DevOps was asked");
  const landings = new Landings({
    ...{ sessions: () => c.sessions, file: join(root, "landing.json"), landed: join(root, "landed.json") },
    ...{ changed: () => undefined, failed: c.failed, pushed: () => undefined, pullOpen: () => undefined },
    ...{ nameOf: (id) => id, cardWaits: () => false, pulls: landingPulls(devOps), brief: async () => "" },
  });
  expect((await landings.of(c.id)).rows.map((r) => r.session)).toEqual(["a", "b", "c"].map((name) => c.named(name).id));
  expect(c.failed).not.toHaveBeenCalled();
});

it("says on the card when a queued one could never have its branch, and then starts and queues none", async () => {
  const c = await launch();
  git("branch", "lanes/d");
  expect(await c.start("a", "b", "c", "d")).toEqual({ error: "d: There is already a branch lanes/d." });
  expect(c.its()).toEqual([]);
  c.coordinators.drop(c.id, c.card()?.id);
  await c.start("a", "b", "c", "e");
  expect(await c.start("e")).toEqual({ error: "e: e waits to start on the branch lanes/e." });
  c.coordinators.drop(c.id, c.card()?.id);
  // Git has neither yet, and could keep only one of them.
  expect(await c.start("e/more")).toEqual({
    error: "e/more: e waits to start on the branch lanes/e, which clashes with lanes/e/more.",
  });
  expect(c.its()).toEqual(["a running", "b running", "c running", "e queued"]);
});

it("lets another repository have a branch of the name that a queued one waits for", async () => {
  const c = await launch();
  await c.start("a", "b", "c", "d");
  const api = join(root, "shop-api");
  execFileSync("git", ["clone", "-q", web, api]);
  const other = await c.coordinators.start(api, { mode: "auto", model: "opus" });
  await c.coordinators.answer(other, 1, { tool: "start_sessions", sessions: [{ ...wanted("d"), folder: api }] });
  const card = c.processes.get(other)?.posted.flatMap((m) => (m.type === "proposed" ? [m.card] : []))[0];
  c.coordinators.startProposal(
    other,
    card?.id ?? "",
    card?.sessions.map((s) => s.brief),
  );
  const started = () => c.sessions.list().filter((s) => s.startedBy === other);
  await vi.waitFor(() => expect(started()).toMatchObject([{ title: "d", state: "running" }]), SLOW);
  expect(c.named("d").state).toBe("queued");
});

it("keeps a place taken while a session it was handed to goes on in its worktree", async () => {
  const c = await launch();
  c.limits.sessions = 1;
  await c.start("a", "b");
  const { id, cwd } = c.named("a");
  const handoff = { file: "2-to-3.md", phase: 2, tokens: 1, from: "a", at: Date.now() };
  const next = await c.sessions.start(cwd, null, null, "a, phase 2", null, handoff);
  c.sessions.markDone(id, true);
  await c.worktrees.make([], () => undefined);
  expect(c.its()).toEqual(["a done", "b queued"]);
  c.sessions.markDone(next, true);
  await c.settles(["a done", "b running"]);
});

it("brings the other sessions back when a coordinator that you stopped leaves its queue behind", async () => {
  const before = await launch();
  await before.start("a", "b", "c", "d");
  before.sessions.stop(before.id);
  await vi.waitFor(() => expect(before.named("Coordinator · shop-web").state).toBe("stopped"), SLOW);
  await before.store.flushed();
  before.store.freezeForQuit();
  const c = await launch();
  expect(c.sessions.list().map((s) => s.title)).toEqual(["a", "b", "c"]);
});
