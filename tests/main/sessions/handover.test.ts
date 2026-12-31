// A MoonVane that leaves its sessions to the next one, over a real host's socket. The host listens in this process.
import { type ChildProcess, spawn } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { END, type HostLine, hostLines, SPEAKS } from "@moonvane/core/host-line";
import { alive } from "@moonvane/core/process";
import type { HostMsg, MainMsg } from "@moonvane/core/protocol";
import { afterEach, expect, it, vi } from "vitest";
import type { SessionRunOpts } from "../../../packages/core/src/runtime/pool.js";
import { serveSessions } from "../../../packages/core/src/runtime/session-server.js";
import { EarlyStarts } from "../../../src/main/sessions/early-start.js";
import { goOnWith, HostProcess, sessionChannel } from "../../../src/main/sessions/host-process.js";
import { LeftHosts } from "../../../src/main/sessions/left-hosts.js";
import { type LeftWith, SessionPool } from "../../../src/main/sessions/session-pool.js";
import { type OpenSession, Sessions } from "../../../src/main/sessions/sessions.js";

const folders: string[] = [];
const processes: ChildProcess[] = [];
afterEach(() => {
  for (const child of processes.splice(0)) child.kill("SIGKILL");
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function folderOf(): string {
  const folder = mkdtempSync(join(tmpdir(), "moonvane-handover-"));
  folders.push(folder);
  return folder;
}

/** A process of this test's own, since a stuck host's is killed. */
function someProcess(script = "setInterval(() => {}, 1000)"): ChildProcess & { pid: number } {
  const child = spawn(process.execPath, ["-e", script], { stdio: ["ignore", "pipe", "inherit"] });
  processes.push(child);
  if (child.pid === undefined) throw new Error("It didn't start.");
  return child as ChildProcess & { pid: number };
}

/** A session in the host: what it says, and what it was told. */
type Run = { say: (msg: HostMsg) => void; told: unknown[]; argv: readonly string[]; stopped: boolean };

/** A MoonVane that has `host` crashes, as the host sees it. */
const crashes = (host: HostProcess | undefined) => (host as unknown as { line: Socket }).line.destroy();

/** A host of its own socket, and how its sessions run there by their folder. */
function hostIn(folder: string) {
  const socket = join(folder, "s");
  const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
  const runs = new Map<string, Run[]>();
  const runSession = async ({ cwd, argv, host, onStopReady, onExit }: SessionRunOpts) => {
    const run: Run = { say: (msg) => host.postMessage(msg), told: [], argv, stopped: false };
    runs.set(cwd, [...(runs.get(cwd) ?? []), run]);
    host.on("message", ({ data, ports }) => {
      run.told.push(data);
      ports?.[0]?.on("message", (e) => {
        run.told.push(e.data);
        ports[0]?.postMessage(`heard ${e.data}`);
      });
    });
    onStopReady?.(() => {
      run.stopped = true;
      onExit(0);
    });
    host.postMessage({ type: "cards", cards: [] });
    host.postMessage({ type: "ready" });
  };
  const ends: number[] = [];
  const onEnd = (code: number) => {
    ends.push(code);
    child.emit("exit", code);
  };
  let host: HostProcess | undefined;
  const start = () => {
    serveSessions({ socket, pageOrigin: "app://kladler", runSession, onEnd });
    host = new HostProcess(socket, someProcess().pid, child as unknown as ChildProcess);
    return host;
  };
  const runIn = (cwd: string): Run => {
    const run = runs.get(cwd)?.at(-1);
    if (!run) throw new Error(`Nothing runs in ${cwd}`);
    return run;
  };
  return { start, runs, runIn, ends, loses: () => crashes(host) };
}

const failed = (err: unknown) => {
  throw err;
};

/** The sessions of one MoonVane, which starts them in `host`. */
function moonvane(host: { start: () => HostProcess }) {
  const pool = new SessionPool({ fork: host.start, makeChannel: sessionChannel });
  const heard: [string, HostMsg][] = [];
  const repeated: string[] = [];
  /** The folders in which no session can start. */
  const broken = new Set<string>();
  const all: Sessions = new Sessions(
    (cwd, start, id) => {
      const goesOn = pool.goOn(all.linkOf(id), id);
      if (goesOn) return goesOn;
      if (broken.has(cwd)) throw new Error("It can't start.");
      return pool.spawn(id, cwd, start.effort ? ["--effort", start.effort] : [], "{}");
    },
    {
      forked: () => {},
      message: (id, msg) => {
        heard.push([id, msg]);
        if (all.repeating) repeated.push(msg.type);
      },
      changed: () => {},
      died: () => {},
    },
    {
      isTeammates: () => false,
      mayRead: () => true,
      reviewContext: () => null,
      branchOf: () => null,
      branchNews: async () => null,
    },
  );
  const quits = async () => {
    const saved = all.open();
    const stuck: unknown[] = [];
    const left = await pool.leave(
      (id) => all.linkOf(id),
      (_pid, err) => stuck.push(err),
    );
    return { saved, left, stuck };
  };
  const opens = async (saved: OpenSession[], left: LeftWith[]) => {
    for (const one of left) {
      const found = await goOnWith(one);
      if (found) pool.adopt(found.host, found.sessions, one.sessions);
    }
    return comeBack(saved, "quit");
  };
  const comeBack = (saved: OpenSession[], closed: "quit" | "crash") => {
    const back = all.bringBack(saved, closed);
    pool.hearAdopted();
    return Promise.all(back.map(({ ready }) => ready));
  };
  /** Starts after a crash, with the hosts that `kept` finds. */
  const opensAgain = async (saved: OpenSession[], kept: LeftHosts) => {
    const found: HostProcess[] = [];
    const adopt: Parameters<LeftHosts["come"]>[0] = ({ host, sessions }, runs) => {
      found.push(host);
      pool.adopt(host, sessions, runs);
    };
    await kept.come(adopt, failed);
    kept.keep(pool.standing(() => null));
    await comeBack(saved, "crash");
    kept.keep(pool.standing((id) => all.linkOf(id)));
    return found;
  };
  return { pool, all, heard, repeated, broken, quits, opens, opensAgain };
}

/** The window's end of a tab. */
class Tab extends EventEmitter {
  got: string[] = [];
  postMessage(text: string) {
    this.got.push(text);
  }
  start() {}
  close() {}
}

const CARD = { id: "c1", kind: "approval" as const, tool: "Bash", detail: "npm test", rule: null };

it("goes on with what a session does, as if MoonVane had been there", async () => {
  const [a, b] = [folderOf(), folderOf()];
  const old = hostIn(folderOf());
  const before = moonvane(old);
  const id = await before.all.start(a, null);
  await before.all.start(b, null);
  const { say } = old.runIn(a);
  for (const msg of [{ type: "turn" }, { type: "work" }, { type: "session", id: "claude-a" }] as const) say(msg);
  say({ type: "card", card: CARD });
  await vi.waitFor(() => expect(before.heard).toContainEqual([id, { type: "card", card: CARD }]));
  const { saved, left } = await before.quits();
  expect(saved[0]?.cut).toBe(true);

  // Nobody hears this until the next one comes.
  say({ type: "card-closed", id: "c1", outcome: { answer: { decision: "allow" } } });
  say({ type: "spent", usd: 1, tokens: 500 });

  const own = hostIn(folderOf());
  const after = moonvane(own);
  await after.opens(saved, left);
  await vi.waitFor(() => expect(after.heard).toContainEqual([id, { type: "spent", usd: 1, tokens: 500 }]));
  const its = after.heard.filter(([of]) => of === id).map(([, msg]) => msg.type);
  // The card as it was when MoonVane left, then that it closed.
  expect(after.heard).toContainEqual([id, { type: "cards", cards: [CARD] }]);
  expect(its.indexOf("card-closed")).toBeGreaterThan(its.indexOf("cards"));
  expect(after.repeated).toContain("cards");
  expect(after.repeated).not.toContain("card-closed");
  const [went, idle] = after.all.list();
  expect(went).toMatchObject({ state: "running", turns: 1, tokens: 500 });
  expect(went?.cut).toBeUndefined();
  expect(after.all.working(id)).toBe(true);
  expect(idle).toMatchObject({ state: "running" });
  expect(old.runs.get(a)).toHaveLength(1);
  expect(own.runs.size).toBe(0);

  // Both ways, and the window's tabs too.
  const told: MainMsg = { type: "stop-turn" };
  after.all.send(id, told);
  const tab = new Tab();
  after.all.connectTab(id, tab);
  tab.emit("message", { data: "hi" });
  await vi.waitFor(() => expect(tab.got).toEqual(["heard hi"]));
  expect(old.runIn(a).told).toContainEqual(told);
  say({ type: "idle" });
  await vi.waitFor(() => expect(after.all.working(id)).toBe(false));
});

it("starts new sessions in a host of its own, and ends the one it came to once that is empty", async () => {
  const [a, b] = [folderOf(), folderOf()];
  const old = hostIn(folderOf());
  const before = moonvane(old);
  const id = await before.all.start(a, null);
  const { saved, left } = await before.quits();
  const own = hostIn(folderOf());
  const after = moonvane(own);
  await after.opens(saved, left);
  await after.all.start(b, null);
  expect([[...old.runs.keys()], [...own.runs.keys()]]).toEqual([[a], [b]]);
  expect(old.ends).toEqual([]);
  await after.all.restart(id);
  expect([...own.runs.keys()]).toEqual([b, a]);
  await vi.waitFor(() => expect(old.ends).toEqual([0]));
  expect(own.ends).toEqual([]);
});

it("moves a session to the new build, with what you wrote meanwhile and word of the server that stopped", async () => {
  const a = folderOf();
  const old = hostIn(folderOf());
  const before = moonvane(old);
  const id = await before.all.start(a, null);
  const server = { id: "t1", kind: "shell", description: "npm run dev", startedAt: 1, server: true as const };
  old.runIn(a).say({ type: "session", id: "claude-a" });
  old.runIn(a).say({ type: "background", tasks: [server] });
  await vi.waitFor(() => expect(before.all.list()[0]?.background).toEqual([server]));
  const { saved, left } = await before.quits();
  const own = hostIn(folderOf());
  const after = moonvane(own);
  await after.opens(saved, left);
  expect(after.all.list()[0]?.oldBuild).toBe(true);
  const tab = new Tab();
  after.all.connectTab(id, tab);
  tab.emit("message", { data: "one" });
  await vi.waitFor(() => expect(tab.got).toEqual(["heard one"]));

  // It turned out to be at work: what you wrote reaches it where it is.
  const stays = after.all.move(id, () => true);
  tab.emit("message", { data: "two" });
  await stays;
  await vi.waitFor(() => expect(old.runIn(a).told).toContain("two"));
  expect(own.runs.size).toBe(0);

  const moves = after.all.move(id, () => false);
  tab.emit("message", { data: "three" });
  await moves;
  await vi.waitFor(() => expect(own.runIn(a).told).toContain("three"));
  expect(own.runIn(a).told).toContainEqual(
    expect.objectContaining({ type: "context", text: expect.stringContaining('"npm run dev"') }),
  );
  expect(old.runIn(a).told).not.toContain("three");
  expect(own.runIn(a).told.filter((told) => told === "three")).toHaveLength(1);
  expect(after.all.list()).toMatchObject([{ id, state: "running" }]);
  expect(after.all.list()[0]?.oldBuild).toBeUndefined();
  await vi.waitFor(() => expect(old.ends).toEqual([0]));
});

it("leaves a session where it is when MoonVane quits as it is about to move", async () => {
  const a = folderOf();
  const old = hostIn(folderOf());
  const before = moonvane(old);
  const id = await before.all.start(a, null);
  const { saved, left } = await before.quits();
  const own = hostIn(folderOf());
  const after = moonvane(own);
  await after.opens(saved, left);
  const tab = new Tab();
  after.all.connectTab(id, tab);

  const moves = after.all.move(id, () => false);
  tab.emit("message", { data: "one" });
  after.all.stayPut();
  await moves;
  await vi.waitFor(() => expect(old.runIn(a).told).toContain("one"));
  expect(own.runs.size).toBe(0);
  expect(after.all.list()[0]).toMatchObject({ state: "running", oldBuild: true });
});

it("keeps the effort of a session that moves, and what you wrote meanwhile for when it can start", async () => {
  const a = folderOf();
  const old = hostIn(folderOf());
  const before = moonvane(old);
  const id = await before.all.start(a, null);
  old.runIn(a).say({ type: "session", id: "claude-a" });
  old.runIn(a).say({ type: "effort", effort: "high" });
  await vi.waitFor(() => expect(before.heard).toContainEqual([id, { type: "effort", effort: "high" }]));
  const { saved, left } = await before.quits();
  const own = hostIn(folderOf());
  const after = moonvane(own);
  await after.opens(saved, left);
  const tab = new Tab();
  after.all.connectTab(id, tab);
  after.broken.add(a);
  const moves = after.all.move(id, () => false);
  tab.emit("message", { data: "hi" });
  await expect(moves).rejects.toThrow("It can't start.");
  expect(after.all.list()).toMatchObject([{ id, state: "stopped", error: "It can't start." }]);
  after.broken.clear();
  await after.all.restart(id);
  await vi.waitFor(() => expect(own.runIn(a).told).toContain("hi"));
  expect(own.runIn(a).argv).toEqual(["--effort", "high"]);
});

it("leaves the other hosts when one is stuck", async () => {
  const folder = folderOf();
  const socket = join(folder, "s");
  const stuck = someProcess(
    `require("net").createServer((line) => line.write('{"to":"host","word":{"type":"hello","speaks":${SPEAKS},"sessions":[]}}\\n')).listen(${JSON.stringify(socket)}, () => console.log("up"))`,
  );
  if (stuck.stdout) await once(stuck.stdout, "data");
  const own = hostIn(folderOf());
  const one = moonvane(own);
  const found = await goOnWith({ socket, pid: stuck.pid });
  if (!found) throw new Error("It didn't say hello.");
  one.pool.adopt(found.host, [{ id: "1", said: [] }], []);
  await one.all.start(folder, null);
  const { left, stuck: said } = await one.quits();
  expect(left).toMatchObject([{ sessions: [{ run: "2" }] }]);
  expect(said).toHaveLength(1);
});

it("stops a session that doesn't come back, such as one whose folder is gone", async () => {
  const old = hostIn(folderOf());
  const before = moonvane(old);
  await before.all.start(folderOf(), null);
  const { left } = await before.quits();
  const after = moonvane(hostIn(folderOf()));
  await after.opens([], left);
  await vi.waitFor(() => expect(old.ends).toEqual([0]));
});

it("doesn't leave the Claude Code that started before you sent, and its host ends it", async () => {
  const [a, b] = [folderOf(), folderOf()];
  const old = hostIn(folderOf());
  const one = moonvane(old);
  await one.all.start(a, null);
  const early = new EarlyStarts({
    fork: (cwd, _start, id) => one.pool.spawn(id, cwd, [], "{}"),
    keyOf: (cwd) => cwd,
    started: () => {},
    changed: () => {},
  });
  early.begin(b, {
    ...{ resume: null, from: null, mode: null, model: null },
    ...{ readOnly: false, coordinator: false, startedByCoordinator: false },
  });
  await vi.waitFor(() => expect(old.runs.has(b)).toBe(true));
  void early.end();
  const { left } = await one.quits();
  expect(left).toMatchObject([{ sessions: [{ run: "1" }] }]);
  expect(left[0]?.sessions).toHaveLength(1);
  await vi.waitFor(() => expect(old.runIn(b).stopped).toBe(true));
  expect(old.runIn(a).stopped).toBe(false);
});

it("leaves sessions once more, also those of the build before", async () => {
  const [a, b] = [folderOf(), folderOf()];
  const [first, second] = [hostIn(folderOf()), hostIn(folderOf())];
  const one = moonvane(first);
  await one.all.start(a, null);
  const atOne = await one.quits();
  const two = moonvane(second);
  await two.opens(atOne.saved, atOne.left);
  await two.all.start(b, null);
  const atTwo = await two.quits();
  const three = moonvane(hostIn(folderOf()));
  await three.opens(atTwo.saved, atTwo.left);
  expect(three.all.list().map(({ state, cwd }) => [state, cwd])).toEqual([
    ["running", a],
    ["running", b],
  ]);
  expect([first.runs.get(a)?.length, second.runs.get(b)?.length]).toEqual([1, 1]);
});

it("doesn't go on with a host that speaks otherwise, which then ends its sessions", async () => {
  const socket = join(folderOf(), "s");
  const heard: HostLine[] = [];
  const closed = new Promise((resolve) => {
    const server = createServer((line) => {
      server.close();
      const say = hostLines(line, (said) => heard.push(said));
      say({ to: "host", word: { type: "hello", speaks: 0, sessions: [] } });
      line.on("close", resolve);
    }).listen(socket);
  });
  await vi.waitFor(() => expect(existsSync(socket)).toBe(true));
  expect(await goOnWith({ socket, pid: someProcess().pid })).toBeNull();
  await closed;
  expect(heard).toEqual([END]);
});

it("comes to the hosts it reads of once, passes one that ended, and ends one that is stuck", async () => {
  const folder = folderOf();
  const file = join(folder, "left-hosts.json");
  const socket = join(folder, "s");
  const stuck = someProcess(
    `require("net").createServer(() => {}).listen(${JSON.stringify(socket)}, () => console.log("up"))`,
  );
  if (stuck.stdout) await once(stuck.stdout, "data");
  const gone = { socket: join(folder, "gone"), pid: someProcess().pid, sessions: [] };
  await new LeftHosts(file, () => undefined).leave([
    { socket, pid: stuck.pid, sessions: [{ link: "abc", run: "1" }] },
    gone,
  ]);
  expect(JSON.parse(readFileSync(file, "utf8"))).toHaveLength(2);
  const [adopts, onStuck] = [vi.fn(), vi.fn()];
  await new LeftHosts(file, () => undefined).come(adopts, onStuck);
  expect(adopts).not.toHaveBeenCalled();
  expect(onStuck.mock.calls).toEqual([[{ socket, pid: stuck.pid }, expect.any(Error)]]);
  await vi.waitFor(() => expect(alive(stuck.pid)).toBe(false));
  expect(alive(gone.pid)).toBe(true);
  expect(existsSync(file)).toBe(false);
}, 10_000);

it("goes on after a crash with what a session does, but not when MoonVane crashes again at once", async () => {
  const a = folderOf();
  const file = join(folderOf(), "left-hosts.json");
  const host = hostIn(folderOf());
  const first = moonvane(host);
  const id = await first.all.start(a, null);
  for (const type of ["turn", "work"] as const) host.runIn(a).say({ type });
  await vi.waitFor(() => expect(first.all.working(id)).toBe(true));
  const kept = new LeftHosts(file, failed);
  await kept.come(failed, failed);
  kept.keep(first.pool.standing((one) => first.all.linkOf(one)));
  await kept.flushed();
  const saved = first.all.open();
  host.loses();
  // What it says once it sees that MoonVane is gone, which the next one may come before.
  setTimeout(() => host.runIn(a).say({ type: "spent", usd: 1, tokens: 500 }), 100);

  const second = moonvane(hostIn(folderOf()));
  const settled = new LeftHosts(file, failed, 1_000);
  const [found] = await second.opensAgain(saved, settled);
  await vi.waitFor(() => expect(second.heard).toContainEqual([id, { type: "spent", usd: 1, tokens: 500 }]));
  expect(second.all.list()).toMatchObject([{ id, state: "running", oldBuild: true }]);
  expect(second.all.list()[0]?.cut).toBeUndefined();
  expect(second.all.working(id)).toBe(true);
  expect(existsSync(file)).toBe(false);
  // It ran for a while, so the next one may come too.
  await vi.waitFor(() => expect(existsSync(file)).toBe(true), 5_000);
  crashes(found);

  const third = moonvane(hostIn(folderOf()));
  expect(await third.opensAgain(saved, new LeftHosts(file, failed))).toHaveLength(1);
  expect(third.all.working(id)).toBe(true);
  expect(host.ends).toEqual([]);
  // The one after a crash right now finds none.
  const adopts = vi.fn();
  await new LeftHosts(file, failed).come(adopts, failed);
  expect(adopts).not.toHaveBeenCalled();
});

it("says nothing of its hosts to the next MoonVane once it quits", async () => {
  const file = join(folderOf(), "left-hosts.json");
  const kept = new LeftHosts(file, failed);
  await kept.come(failed, failed);
  const hosts = [{ socket: "/host/s", pid: someProcess().pid, sessions: [] }];
  kept.keep(hosts);
  await kept.flushed();
  expect(existsSync(file)).toBe(true);
  // One that quits before it has read of them leaves them for the next.
  const early = new LeftHosts(file, failed);
  early.forget();
  await early.come(failed, failed);
  await early.flushed();
  expect(existsSync(file)).toBe(true);
  kept.forget();
  kept.keep(hosts);
  await kept.flushed();
  expect(existsSync(file)).toBe(false);
});
