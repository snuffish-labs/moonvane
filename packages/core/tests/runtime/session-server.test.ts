import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, expect, it, vi } from "vitest";
import type { HostMsg } from "../../src/protocol.js";
import { END, type HostLine, type HostWord, hostLines, SPEAKS } from "../../src/runtime/host-line.js";
import type { SessionRunOpts, TabPort } from "../../src/runtime/pool.js";
import { serveSessions } from "../../src/runtime/session-server.js";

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
  const say = hostLines(line, (said) => heard.push(said));
  await once(line, "connect");
  if (hearsAtOnce) say({ to: "host", word: { type: "here" } });
  const hears = (said: HostLine) => vi.waitFor(() => expect(heard).toContainEqual(said));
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
