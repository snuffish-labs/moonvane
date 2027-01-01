import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { gunzipSync } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import type { HostMsg } from "../../src/protocol.js";
import { END, type HostLine, type HostWord, hostLines, SPEAKS } from "../../src/runtime/host-line.js";
import { KeptSessions } from "../../src/runtime/kept-sessions.js";
import type { SessionRunOpts, TabPort } from "../../src/runtime/pool.js";
import { type ControlOpts, type ServerAsk, ServerControl } from "../../src/runtime/server-control.js";
import { type HostSessions, serveSessions } from "../../src/runtime/session-server.js";

const folders: string[] = [];
const lines: Socket[] = [];
const hosts: ReturnType<typeof serveSessions>[] = [];

afterEach(() => {
  for (const end of hosts.splice(0)) end("the test is over");
  for (const line of lines.splice(0)) line.destroy();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** A session that says what it hears and repeats what a tab writes; it ends when it is told to stop. */
async function repeats({ host, onStopReady, onExit }: SessionRunOpts): Promise<void> {
  host.on("message", ({ data, ports }) => {
    const tab = ports?.[0];
    if (!tab) {
      host.postMessage({ type: "failed", error: JSON.stringify(data), gone: false, tries: 1 });
      return;
    }
    tab.on("message", (e) =>
      e.data === "close" ? (tab as TabPort & { close(): void }).close() : tab.postMessage(`${e.data}`),
    );
    tab.on("close", () => host.postMessage({ type: "turn" }));
    tab.start();
    tab.postMessage("hello");
  });
  onStopReady?.(() => onExit(0));
  host.postMessage({ type: "ready" });
}

function serve(comesMs?: number, awayMs?: number, runSession = repeats) {
  const folder = mkdtempSync(join(tmpdir(), "moonvane-host-"));
  folders.push(folder);
  const socket = join(folder, "s");
  const ends: number[] = [];
  const onEnd = (code: number) => void ends.push(code);
  const waits = { ...(comesMs && { comesMs }), ...(awayMs && { awayMs }) };
  hosts.push(serveSessions({ socket, pageOrigin: "app://kladler", runSession, onEnd, ...waits }));
  return { socket, ends };
}

async function come(socket: string, hearsAtOnce = true) {
  await vi.waitFor(() => expect(existsSync(socket)).toBe(true));
  const line = connect(socket);
  lines.push(line);
  const heard: HostLine[] = [];
  const waiters = new Set<() => void>();
  const say = hostLines(line, (said) => {
    heard.push(said);
    for (const wake of waiters) wake();
  });
  await once(line, "connect");
  if (hearsAtOnce) say({ to: "host", word: { type: "here" } });
  const hears = (said: HostLine) =>
    new Promise<void>((resolve, reject) => {
      let last: unknown;
      const check = () => {
        try {
          expect(heard).toContainEqual(said);
          done();
          resolve();
          return true;
        } catch (err) {
          last = err;
          return false;
        }
      };
      // Yield a poll tick after timeout so a synchronous fsync stall in KeptSessions cannot beat an already-sent line.
      let settle: ReturnType<typeof setImmediate> | undefined;
      const timer = setTimeout(() => {
        settle = setImmediate(() => {
          if (!check()) {
            done();
            reject(last);
          }
        });
      }, 4_000).unref();
      const done = () => {
        waiters.delete(check);
        clearTimeout(timer);
        if (settle) clearImmediate(settle);
      };
      if (!check()) waiters.add(check);
    });
  const starts = async (id: string) => {
    say({ to: "pool", msg: { type: "spawn", id, cwd: "/repo", args: [], trusted: "{}" } });
    await hears({ to: "session", id, msg: { type: "ready" } });
  };
  return { line, heard, say, hears, starts };
}

it("runs the sessions it is asked for, each with its own messages and tabs", async () => {
  const { socket } = serve();
  const { heard, say, hears, starts } = await come(socket);
  await starts("1");
  await starts("2");
  say({ to: "session", id: "2", msg: { type: "stop-turn" } });
  await hears({
    to: "session",
    id: "2",
    msg: { type: "failed", error: '{"type":"stop-turn"}', gone: false, tries: 1 },
  });

  say({ to: "tab-opens", id: "1", tab: 7 });
  await hears({ to: "tab", id: "1", tab: 7, text: "hello" });
  // Line ends of other kinds, and more than one read of the socket holds.
  const text = `a\u2028b\u2029c\r\nå${"x".repeat(300_000)}`;
  say({ to: "tab", id: "1", tab: 7, text });
  await hears({ to: "tab", id: "1", tab: 7, text });
  say({ to: "tab-closes", id: "1", tab: 7 });
  await hears({ to: "session", id: "1", msg: { type: "turn" } });
  say({ to: "tab-opens", id: "1", tab: 8 });
  say({ to: "tab", id: "1", tab: 8, text: "close" });
  await hears({ to: "tab-closes", id: "1", tab: 8 });

  say({ to: "pool", msg: { type: "stop", id: "1" } });
  await hears({ to: "pool", msg: { type: "exit", id: "1", code: 0 } });
  expect(heard).not.toContainEqual({ to: "pool", msg: { type: "exit", id: "2", code: 0 } });
});

it("listens where only this user can come, to the first and nobody after", async () => {
  const { socket } = serve();
  await vi.waitFor(() => expect(statSync(socket).mode & 0o777).toBe(0o600));
  const { starts } = await come(socket);
  await starts("1");
  expect(existsSync(socket)).toBe(false);
  const late = connect(socket);
  const [err] = (await once(late, "error")) as [NodeJS.ErrnoException];
  expect(err.code).toBe("ENOENT");
});

it("stops its sessions and ends when MoonVane says so, or crashes with no session open", async () => {
  const { socket, ends } = serve();
  const { say, starts } = await come(socket);
  await starts("1");
  expect(ends).toEqual([]);
  say(END);
  await vi.waitFor(() => expect(ends).toEqual([0]));

  const empty = serve();
  const { line } = await come(empty.socket);
  line.destroy();
  await vi.waitFor(() => expect(empty.ends).toEqual([0]));
});

it("keeps its sessions for the next one when MoonVane crashes, also as it comes back", async () => {
  const { socket, ends } = serve();
  const first = await come(socket);
  await first.starts("1");
  first.say({ to: "tab-opens", id: "1", tab: 1 });
  await first.hears({ to: "tab", id: "1", tab: 1, text: "hello" });
  first.line.destroy();

  const said = [{ type: "cards", cards: [] }, { type: "surfaces", surfaces: [] }, { type: "ready" }, { type: "turn" }];
  const hello = { to: "host", word: { type: "hello", speaks: SPEAKS, sessions: [{ id: "1", said }] } } as HostLine;
  const second = await come(socket, false);
  await second.hears(hello);
  second.say({ to: "session", id: "1", msg: "early" });
  // It heard nothing of what the host kept for it.
  second.line.destroy();

  const third = await come(socket);
  await third.hears(hello);
  await third.hears({ to: "session", id: "1", msg: { type: "failed", error: '"early"', gone: false, tries: 1 } });
  expect(ends).toEqual([]);
});

it("keeps its sessions for the next one when MoonVane leaves for it, and what they say meanwhile", async () => {
  const { socket, ends } = serve();
  const first = await come(socket);
  await first.starts("1");
  first.say({ to: "tab-opens", id: "1", tab: 1 });
  await first.hears({ to: "tab", id: "1", tab: 1, text: "hello" });
  first.say({ to: "host", word: { type: "leave" } });
  await first.hears({ to: "host", word: { type: "left" } });
  // The window's tab closed with it, which the session said before MoonVane had left.
  expect(first.heard.slice(-2)).toEqual([
    { to: "session", id: "1", msg: { type: "turn" } },
    { to: "host", word: { type: "left" } },
  ]);
  first.say({ to: "session", id: "1", msg: "late" });
  first.line.end();

  const next = await come(socket, false);
  const said = [{ type: "cards", cards: [] }, { type: "surfaces", surfaces: [] }, { type: "ready" }, { type: "turn" }];
  await next.hears({ to: "host", word: { type: "hello", speaks: SPEAKS, sessions: [{ id: "1", said }] } as HostWord });
  expect(next.heard).toHaveLength(1);
  next.say({ to: "host", word: { type: "here" } });
  await next.hears({ to: "session", id: "1", msg: { type: "failed", error: '"late"', gone: false, tries: 1 } });
  expect(ends).toEqual([]);
  next.say(END);
  await vi.waitFor(() => expect(ends).toEqual([0]));
});

it("has the next one answer what the first left open, in as much time as if it had just been asked", async () => {
  const [asked, app]: HostMsg[] = [
    { type: "phase-done", ask: 1 },
    { type: "app", ask: "a", call: { tool: "look_at_app", show: [] } },
  ];
  const expired = vi.fn();
  const heard: unknown[] = [];
  const asks = async ({ host, mainClock, onStopReady, onExit }: SessionRunOpts) => {
    host.on("message", ({ data }) => heard.push(data));
    onStopReady?.(() => onExit(0));
    for (const msg of [{ type: "ready" } as const, asked, app]) if (msg) host.postMessage(msg);
    mainClock?.setTimeout(expired, 150);
  };
  const { socket } = serve(undefined, undefined, asks);
  const first = await come(socket);
  await first.starts("1");
  first.say({ to: "host", word: { type: "leave" } });
  await vi.waitFor(() =>
    expect(heard).toEqual([{ type: "app-answered", ask: "a", error: expect.stringContaining("MoonVane closed") }]),
  );
  first.line.end();
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(expired).not.toHaveBeenCalled();
  const next = await come(socket);
  await next.hears({ to: "session", id: "1", msg: asked });
  expect(next.heard).not.toContainEqual({ to: "session", id: "1", msg: app });
  await vi.waitFor(() => expect(expired).toHaveBeenCalledOnce());
});

it.each(["left", "crashed"])("stops its sessions when no MoonVane comes back after one that %s", async (how) => {
  const { socket, ends } = serve(undefined, 50);
  const { say, line, starts } = await come(socket);
  await starts("1");
  if (how === "left") say({ to: "host", word: { type: "leave" } });
  line.end();
  await vi.waitFor(() => expect(ends).toEqual([0]));
});

it("lets no MoonVane go on with sessions that stop, as nobody came back in time", async () => {
  let stopped = () => {};
  const { socket, ends } = serve(undefined, 50, async ({ host, onStopReady, onExit }) => {
    onStopReady?.(() => (stopped = () => onExit(0)));
    host.postMessage({ type: "ready" });
  });
  const { say, line, starts } = await come(socket);
  await starts("1");
  say({ to: "host", word: { type: "leave" } });
  line.end();
  await vi.waitFor(() => expect(existsSync(socket)).toBe(true));
  await vi.waitFor(() => expect(existsSync(socket)).toBe(false));
  await expect(once(connect(socket), "connect")).rejects.toThrow("ENOENT");
  stopped();
  await vi.waitFor(() => expect(ends).toEqual([0]));
});

it("ends when MoonVane never comes", async () => {
  const { ends } = serve(20);
  await vi.waitFor(() => expect(ends).toEqual([0]));
});

it("hears what comes after a message that fails", async () => {
  const stream = new PassThrough();
  const heard: HostLine[] = [];
  const failed = new Promise((resolve) => {
    // As main and the host do with an error that nothing caught.
    const others = process.listeners("uncaughtException");
    process.removeAllListeners("uncaughtException");
    process.once("uncaughtException", (err) => {
      for (const other of others) process.on("uncaughtException", other);
      resolve(err.message);
    });
  });
  hostLines(stream, (line) => {
    if (line.to === "pool" && line.msg === "bad") throw new Error("this one fails");
    heard.push(line);
  });
  stream.write('{"to":"pool","msg":"bad"}\n{"to":"pool","msg":1}\n{"to":"po');
  stream.write('ol","msg":2}\n');
  expect(await failed).toBe("this one fails");
  await vi.waitFor(() =>
    expect(heard).toEqual([
      { to: "pool", msg: 1 },
      { to: "pool", msg: 2 },
    ]),
  );
});

it("lets go of a MoonVane that says what it can't read", async () => {
  const said = vi.spyOn(process.stderr, "write").mockReturnValue(true);
  const { socket, ends } = serve();
  const { line, starts, hears } = await come(socket);
  await starts("1");
  line.write('{"to":"nobody"}\n');
  await vi.waitFor(() => expect(ends).toEqual([0]));
  await hears(END);
  expect(said.mock.calls.join()).toContain("Not a message between MoonVane and its session host");
  said.mockRestore();
});

/** A host on a server: `restart` stops it as the server does, and starts it again. */
/** What the server's command finds out about a folder, a repository or an account. */
type Asked = Omit<ControlOpts, "kept">;
const controlled = (kept: KeptSessions, asked: Asked) => (sessions: HostSessions) =>
  new ServerControl(sessions, { kept, ...asked });

function serveStaying(
  runSession: (opts: SessionRunOpts) => Promise<void> = repeats,
  limits: { keptMost?: number; unreadMost?: number } = {},
  asked?: Asked,
) {
  const folder = mkdtempSync(join(tmpdir(), "moonvane-host-"));
  folders.push(folder);
  const runs: SessionRunOpts[] = [];
  const ends: number[] = [];
  let kept: KeptSessions | undefined;
  const start = (to: string) => {
    kept = new KeptSessions(join(folder, "sessions.json"));
    return serveSessions({
      socket: join(folder, to),
      pageOrigin: "app://kladler",
      runSession: (opts) => {
        runs.push(opts);
        return runSession(opts);
      },
      onEnd: (code) => void ends.push(code),
      comesMs: 10,
      awayMs: 10,
      stays: { sessions: kept, signIn: { noProfiles: "/none" }, ...(asked && { control: controlled(kept, asked) }) },
      ...limits,
    });
  };
  let end = start("s");
  hosts.push((why) => end(why));
  const restart = async () => {
    end("the server restarts");
    await vi.waitFor(() => expect(ends).toHaveLength(1));
    // Its own name, since the one before still listens in this process.
    end = start("again");
    return join(folder, "again");
  };
  return { socket: join(folder, "s"), ends, runs, restart, kept: kept as KeptSessions };
}

const waits = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it("stays on a server with nobody there, whether MoonVane leaves, crashes or says it is done", async () => {
  const { socket, ends } = serveStaying();
  await waits(30);
  const first = await come(socket);
  await first.starts("1");
  first.say(END);
  first.line.end();
  await waits(30);
  const second = await come(socket);
  await second.hears({
    to: "host",
    word: expect.objectContaining({ sessions: [{ id: "1", said: expect.any(Array) }] }),
  });
  second.say({ to: "pool", msg: { type: "stop", id: "1" } });
  await second.hears({ to: "pool", msg: { type: "exit", id: "1", code: 0 } });
  second.line.destroy();
  await waits(30);
  await (await come(socket)).starts("2");
  expect(ends).toEqual([]);
});

it("has the next one on a server take over from one that hangs, and hears no more of that", async () => {
  const { socket } = serveStaying();
  const hangs = await come(socket);
  await hangs.starts("1");
  hangs.line.pause();
  const next = await come(socket);
  await next.hears({ to: "host", word: expect.objectContaining({ sessions: [{ id: "1", said: expect.any(Array) }] }) });
  next.say({ to: "tab-opens", id: "1", tab: 1 });
  await next.hears({ to: "tab", id: "1", tab: 1, text: "hello" });
  expect(hangs.heard).not.toContainEqual({ to: "tab", id: "1", tab: 1, text: "hello" });
});

it("goes on with its sessions when the server starts again, as they were by then, but for those you stopped", async () => {
  const session = "11111111-2222-3333-4444-555555555555";
  const { socket, runs, restart } = serveStaying();
  const { say, starts, hears } = await come(socket);
  await starts("1");
  await starts("2");
  runs[0]?.host.postMessage({ type: "session", id: session });
  runs[0]?.host.postMessage({ type: "mode", mode: "plan" });
  say({ to: "pool", msg: { type: "stop", id: "2" } });
  await hears({ to: "pool", msg: { type: "exit", id: "2", code: 0 } });

  const next = await come(await restart());
  await next.hears({ to: "host", word: { type: "hello", speaks: SPEAKS, sessions: [{ id: "1", said: [] }] } });
  await next.hears({ to: "session", id: "1", msg: { type: "ready" } });
  expect(runs).toHaveLength(3);
  expect(runs[2]).toMatchObject({
    cwd: "/repo",
    argv: ["--resume", session, "--permission-mode", "plan"],
    signIn: { noProfiles: "/none" },
  });
});

it("keeps on a server what holds, and not all that was said in days with nobody there", async () => {
  const { socket, runs } = serveStaying(repeats, { keptMost: 5 });
  const first = await come(socket);
  await first.starts("1");
  first.line.destroy();
  await first.hears({ to: "session", id: "1", msg: { type: "ready" } });
  await waits(20);
  for (let count = 1; count <= 100; count += 1) runs[0]?.host.postMessage({ type: "queued", count });
  const next = await come(socket);
  await waits(20);
  expect(next.heard.length).toBeLessThan(8);
  const [hello, ...since] = next.heard;
  expect(JSON.stringify([hello, ...since])).toContain('"count":100');
});

it("keeps on a server all that is said to one that was greeted and doesn't hear yet", async () => {
  const { socket, runs } = serveStaying(repeats, { keptMost: 5 });
  await (await come(socket)).starts("1");
  const next = await come(socket, false);
  await next.hears({ to: "host", word: expect.objectContaining({ type: "hello", sessions: [expect.anything()] }) });
  for (let count = 1; count <= 10; count += 1) runs[0]?.host.postMessage({ type: "queued", count });
  next.say({ to: "host", word: { type: "here" } });
  for (let count = 1; count <= 10; count += 1)
    await next.hears({ to: "session", id: "1", msg: { type: "queued", count } });
});

it("lets go on a server of one that hangs once too much waits for it", async () => {
  const { socket, runs } = serveStaying(repeats, { unreadMost: 1_000_000 });
  const hangs = await come(socket);
  await hangs.starts("1");
  hangs.line.pause();
  const text = "x".repeat(500_000);
  for (let i = 0; i < 10; i += 1) runs[0]?.host.postMessage({ type: "sent", text });
  hangs.line.resume();
  await once(hangs.line, "close");
});

/** A server whose sessions are all in one repository. */
function inCart(): Asked {
  const unasked = () => Promise.reject(new Error("nobody asks for that here"));
  return {
    onlyHere: async () => ({ commits: 2, files: 0, remote: true }),
    placeFor: async () => ({ cwd: "/repo", repository: "acme/cart" }),
    placeOf: (folder) => ({ id: folder, name: "acme/cart" }),
    ...{ accounts: unasked, clone: unasked, remove: unasked, about: unasked, signOut: unasked, pack: unasked },
    repositories: () => [{ name: "acme/cart", place: "github.com/acme/cart" }],
    titleOf: async () => "Fix the cart",
    reviews: { heard: () => undefined, asks: unasked },
    phones: () => ({ heard: () => undefined, are: () => undefined, asks: unasked }),
  };
}

it("tells the one that comes to a server how its sessions are, and again once that changes", async () => {
  const { socket, runs } = serveStaying(repeats, {}, inCart());
  const { starts, heard } = await come(socket);
  const states = () =>
    heard.flatMap((said) => (said.to === "host" && said.word.type === "server" ? [said.word.sessions] : []));
  await starts("1");
  const its = { id: "1", folder: "/repo", place: { id: "/repo", name: "acme/cart" } };
  await vi.waitFor(() => expect(states().at(-1)).toMatchObject([{ ...its, state: "idle" }]));
  runs[0]?.host.postMessage({ type: "turn" });
  await vi.waitFor(() => expect(states().at(-1)).toMatchObject([{ ...its, state: "working" }]));
  runs[0]?.onExit(0);
  await vi.waitFor(() => expect(states().at(-1)).toEqual([]));
});

it("hands a session of a server to the one that comes for it, and ends it only once that has it", async () => {
  let isInTheWay = true;
  const pack = async (folder: string) => {
    if (isInTheWay) throw new Error("A merge is under way");
    return { branch: "cart", folder };
  };
  const { socket, runs } = serveStaying(repeats, {}, { ...inCart(), pack });
  const { starts, say, heard } = await come(socket);
  await starts("1");
  const run = runs[0];
  const told: unknown[] = [];
  run?.host.on("message", ({ data }) => {
    told.push(data);
    const { type } = data as { type: string };
    if (type === "write") run.host.postMessage({ type: "turn" });
    if (type === "stop-turn" || type === "write") run.host.postMessage({ type: "idle" });
  });
  let nth = 0;
  const asks = async (ask: ServerAsk) => {
    nth += 1;
    say({ to: "host", word: { type: "ask", nth, ask } });
    return vi.waitFor(() => {
      const [said] = heard.flatMap((one) =>
        one.to === "host" && one.word.type === "answer" && one.word.nth === nth ? [one.word.answer] : [],
      );
      if (!said) throw new Error("no answer yet");
      return said;
    }, 3_000);
  };
  run?.host.postMessage({ type: "turn" });
  expect(await asks({ word: "home", session: "1", at: 0 })).toEqual({ error: "A merge is under way" });
  // It was stopped for nothing.
  await vi.waitFor(() => expect(told.at(-1)).toMatchObject({ type: "write" }));
  isInTheWay = false;
  const said = (await asks({ word: "home", session: "1", at: 0 })) as { home: { part: string } };
  const sent = JSON.parse(gunzipSync(Buffer.from(said.home.part, "base64")).toString());
  expect(sent).toMatchObject({ branch: "cart", folder: "/repo", stopped: false });
  expect(await asks({ word: "stays" })).toEqual({ started: null });
  expect(await asks({ word: "left", session: "1" })).toMatchObject({ error: expect.stringContaining("Try this one") });
  await asks({ word: "home", session: "1", at: 0 });
  expect(await asks({ word: "left", session: "1" })).toEqual({ started: null });
  const last = heard.findLast((one) => one.to === "host" && one.word.type === "server");
  expect(last).toMatchObject({ word: { sessions: [] } });
});

it("tells the one on a server that another took its place, and hears nothing more from it", async () => {
  const { socket, runs } = serveStaying(repeats);
  const first = await come(socket);
  await first.starts("1");
  const closed = once(first.line, "close");
  const next = await come(socket);
  await first.hears({ to: "host", word: { type: "taken" } });
  first.say({ to: "session", id: "1", msg: { type: "stop-turn" } });
  await closed;
  runs[0]?.host.postMessage({ type: "queued", count: 1 });
  await next.hears({ to: "session", id: "1", msg: { type: "queued", count: 1 } });
  expect(JSON.stringify(first.heard)).not.toContain('"count":1');
});

it("doesn't bring back a session that crashed before the server started again", async () => {
  const { socket, runs, restart } = serveStaying();
  const { starts, hears } = await come(socket);
  await starts("1");
  runs[0]?.onExit(1);
  await hears({ to: "pool", msg: { type: "exit", id: "1", code: 1 } });
  const next = await come(await restart());
  await next.hears({ to: "host", word: { type: "hello", speaks: SPEAKS, sessions: [] } });
});

it("waits on a server for a MoonVane that checks a plan's phase", async () => {
  const ask: HostMsg = { type: "phase-done", ask: 1 };
  const expired = vi.fn();
  const { socket, runs } = serveStaying();
  const first = await come(socket);
  await first.starts("1");
  first.line.destroy();
  await waits(20);
  runs[0]?.host.postMessage(ask);
  runs[0]?.mainClock?.setTimeout(expired, 10);
  await waits(40);
  expect(expired).not.toHaveBeenCalled();
  await (await come(socket)).hears({ to: "session", id: "1", msg: ask });
});

it("answers a call that needs MoonVane at once when none is there on a server", async () => {
  const { socket, runs } = serveStaying();
  const first = await come(socket);
  await first.starts("1");
  first.line.destroy();
  await waits(20);
  const call: HostMsg = { type: "app", ask: "a", call: { tool: "look_at_app", show: [] } };
  runs[0]?.host.postMessage(call);
  const next = await come(socket);
  await next.hears({
    to: "session",
    id: "1",
    msg: expect.objectContaining({ error: expect.stringContaining('"ask":"a"') }),
  });
  expect(next.heard).not.toContainEqual({ to: "session", id: "1", msg: call });
});

it.runIf(process.platform === "linux")(
  "doesn't listen on a server's socket that its own sessions can open",
  async () => {
    const folder = mkdtempSync(join(tmpdir(), "moonvane-host-"));
    folders.push(folder);
    const theirs = createServer().listen(join(folder, "s"));
    await once(theirs, "listening");
    const { fd } = (theirs as unknown as { _handle: { fd: number } })._handle;
    const serves = () =>
      serveSessions({ socket: { fd }, pageOrigin: "x", runSession: repeats, onEnd: () => undefined });
    expect(serves).toThrow(`This user can open ${join(folder, "s")}`);
    theirs.close();
  },
);

it("starts nothing new on a server that is paused, and says why", async () => {
  const { socket, runs, kept } = serveStaying();
  kept.pause([]);
  const { say, hears } = await come(socket);
  say({ to: "pool", msg: { type: "spawn", id: "1", cwd: "/repo", args: [], trusted: "{}" } });
  await hears({ to: "pool", msg: { type: "exit", id: "1", code: 1 } });
  await hears({ to: "pool", msg: expect.objectContaining({ text: expect.stringContaining("paused") }) });
  expect(runs).toEqual([]);
});

it("keeps a session's reviews and waits for them to finish writing when the server stops", async () => {
  const seen: [string, unknown][] = [];
  let finish = (): void => undefined;
  const writing = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const base = inCart();
  const { socket, ends, restart } = serveStaying(
    repeats,
    {},
    {
      ...base,
      reviews: {
        ...base.reviews,
        heard: (id, its) => void seen.push([id, its]),
        stops: () => writing,
      },
    },
  );
  const { starts } = await come(socket);
  await starts("1");
  const restarting = restart();
  await waits(20);
  // The server doesn't end until the write in flight has settled, and never tells reviews that the session ended.
  expect(ends).toEqual([]);
  expect(seen.filter(([, its]) => its === null)).toEqual([]);
  finish();
  const next = await come(await restarting);
  expect(ends).toEqual([0]);
  expect(seen.filter(([, its]) => its === null)).toEqual([]);
  await next.hears({
    to: "host",
    word: expect.objectContaining({ sessions: [expect.objectContaining({ id: "1" })] }),
  });
});
