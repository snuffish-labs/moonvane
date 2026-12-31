import type { ChildProcess } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, expect, it, vi } from "vitest";
import type { SessionRunOpts } from "../../../packages/core/src/runtime/pool.js";
import { serveSessions } from "../../../packages/core/src/runtime/session-server.js";
import { HostProcess, sessionChannel, startSessionHost } from "../../../src/main/sessions/host-process.js";
import { SessionPool } from "../../../src/main/sessions/session-pool.js";
import type { SessionProcess } from "../../../src/main/sessions/sessions.js";

const folders: string[] = [];
const folderOf = () => {
  const folder = mkdtempSync(join(tmpdir(), "moonvane-host-"));
  folders.push(folder);
  return folder;
};

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** The window's end of a tab, as Electron gives it. */
class Tab extends EventEmitter {
  got: string[] = [];
  closed = false;
  postMessage(text: string): void {
    this.got.push(text);
  }
  start(): void {}
  close(): void {
    this.closed = true;
  }
}

/** A pool on a real host that listens in this process, which a real one has to itself. */
function pool(runSession: (opts: SessionRunOpts) => Promise<void>) {
  const socket = join(folderOf(), "s");
  const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
  const process = new HostProcess(child as unknown as ChildProcess, socket);
  // It takes a while to start.
  setTimeout(
    () => serveSessions({ socket, pageOrigin: "app://kladler", runSession, onEnd: (code) => child.emit("exit", code) }),
    50,
  );
  const sessions = new SessionPool({ fork: () => process, makeChannel: sessionChannel });
  return { child, process, sessions };
}

const exitOf = (session: SessionProcess) => new Promise<number>((resolve) => session.on("exit", resolve));
const startOf = (session: SessionProcess) => new Promise((resolve) => session.stderr?.once("data", resolve));

/** Answers what it hears, to main and to a tab; it ends when it is told to stop. */
async function answers({ cwd, host, stderr, onStopReady, onExit }: SessionRunOpts): Promise<void> {
  host.on("message", ({ data, ports }) => {
    const tab = ports?.[0];
    if (!tab)
      return host.postMessage({ type: "failed", error: `${cwd} ${JSON.stringify(data)}`, gone: false, tries: 1 });
    tab.on("message", (e) => tab.postMessage(`${cwd} heard ${e.data}`));
    tab.on("close", () => host.postMessage({ type: "turn" }));
    tab.start();
  });
  onStopReady?.(() => onExit(3));
  stderr?.("starting\n");
}

it("carries what main, the window and each session say to each other", async () => {
  const { sessions } = pool(answers);
  const [a, b] = [sessions.spawn("a", "/a", [], "{}"), sessions.spawn("b", "/b", [], "{}")];
  const [saidA, saidB, logA]: [unknown[], unknown[], string[]] = [[], [], []];
  a.on("message", (msg) => saidA.push(msg));
  b.on("message", (msg) => saidB.push(msg));
  a.stderr?.on("data", (text) => logA.push(String(text)));
  // Before the host is up.
  a.postMessage({ type: "stop-turn" });
  const tab = new Tab();
  a.postMessage({ type: "tab" }, [tab]);
  tab.emit("message", { data: "hi" });
  await vi.waitFor(() => expect(tab.got).toEqual(["/a heard hi"]));
  expect(saidA).toEqual([{ type: "failed", error: '/a {"type":"stop-turn"}', gone: false, tries: 1 }]);
  expect(saidB).toEqual([]);
  expect(logA.join("")).toBe("starting\n");
  tab.emit("close");
  await vi.waitFor(() => expect(saidA).toContainEqual({ type: "turn" }));

  const shown = new Tab();
  a.postMessage({ type: "tab" }, [shown]);
  const [left, stays] = [exitOf(a), vi.fn()];
  b.on("exit", stays);
  a.kill();
  expect(await left).toBe(3);
  expect(shown.closed).toBe(true);
  expect(stays).not.toHaveBeenCalled();
});

it("ends each session when the host dies", async () => {
  const socket = join(folderOf(), "s");
  const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
  const host = new HostProcess(child as unknown as ChildProcess, socket);
  const sessions = new SessionPool({ fork: () => host, makeChannel: sessionChannel });
  const server = createServer((line) => {
    server.close();
    child.emit("exit", null);
    line.destroy();
  }).listen(socket);
  expect(await exitOf(sessions.spawn("a", "/a", [], "{}"))).toBe(1);
});

it("ends the host when it lets go of it", async () => {
  const { process, sessions } = pool(answers);
  const a = sessions.spawn("a", "/a", [], "{}");
  await startOf(a);
  const ended = once(process, "exit");
  await sessions.dispose();
  expect(await ended).toEqual([0]);
});

it("starts the host in a folder that only this user can open, and that goes with it", async () => {
  const folder = join(folderOf(), "session-hosts");
  let own = "";
  const waits = "process.stderr.write('up'); process.stdin.resume(); setTimeout(() => {}, 60_000)";
  const host = startSessionHost(folder, (socket) => {
    own = dirname(socket);
    return { file: process.execPath, args: ["-e", waits] };
  });
  expect(String((await once(host.stderr, "data"))[0])).toBe("up");
  expect([folder, own].map((path) => statSync(path).mode & 0o777)).toEqual([0o700, 0o700]);
  const ended = once(host, "exit");
  if (host.pid === undefined) throw new Error("The host has no process.");
  process.kill(host.pid, "SIGKILL");
  expect(await ended).toEqual([1]);
  expect(existsSync(own)).toBe(false);
});

it("says why a host couldn't start", async () => {
  const host = startSessionHost(folderOf(), () => ({ file: "/nowhere/moonvane", args: [] }));
  const [ended, said] = [once(host, "exit"), once(host.stderr, "data")];
  expect(await ended).toEqual([1]);
  expect(String((await said)[0])).toMatch(/the session host didn't start: .*ENOENT/);
});
