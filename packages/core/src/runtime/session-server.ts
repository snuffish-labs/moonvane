// The session host's end of its socket: runs the pool for the one MoonVane that comes to it, and ends when that says so.
// One that leaves for a new build, or crashes, says no such thing: the host then keeps its sessions, and what they say,
// for the next that comes. On a server it stays: with nobody there, with no session, and after a restart (decision 2871).

import { accessSync, chmodSync, constants, fstatSync, readFileSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { type HostMsg, type PoolHostMsg, poolMainMsgOf, type SignIn } from "../protocol.js";
import { type HostLine, type HostWord, hostLines, SPEAKS, type Standing } from "./host-line.js";
import type { KeptSessions } from "./kept-sessions.js";
import { installStopHandlers } from "./lifecycle.js";
import { MainClock } from "./main-clock.js";
import { attachPoolPort, type HostPort, type PoolParentPort, type SessionRunOpts, type TabPort } from "./pool.js";
import { SoFar } from "./so-far.js";

/** MoonVane connects as soon as the socket is there, so one that hasn't by now is gone. */
const COMES_MS = 30_000;
/** How long the sessions wait for the next MoonVane: a new build may have to be built first. */
const AWAY_MS = 10 * 60_000;
/** How much a host that stays keeps of what is said while nobody hears it: days of it would fill its memory. */
const KEPT_MOST = 2_000;

type TabEvents = { message?: (e: { data: unknown }) => void; close?: () => void };
type Served = { hear: Parameters<HostPort["on"]>[1]; tabs: Map<number, TabEvents>; soFar: SoFar };

export type SessionServerOpts = {
  /**
   * Where to listen: in a folder that only this user can open, or on a socket that is open already and that this user
   * can't open. A host that stays listens all the time, and a session's own commands run as the same user.
   */
  socket: string | { fd: number };
  pageOrigin: string;
  runSession: (opts: SessionRunOpts) => Promise<void>;
  onEnd: (code: number) => void;
  comesMs?: number;
  awayMs?: number;
  /** On a server: it stays when MoonVane goes, and goes on with `sessions`, all signed in as the server is. */
  stays?: { sessions: KeptSessions; signIn: SignIn };
  keptMost?: number;
};

/**
 * Throws when this user can open the socket that is open as `fd`: a session could then answer its own cards there. Only
 * on Linux, where a server runs: Node doesn't say where such a socket is.
 */
function refusesOwn(fd: number): void {
  const inode = String(fstatSync(fd).ino);
  const row = readFileSync("/proc/net/unix", "utf8")
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .find((cells) => cells[6] === inode);
  const path = row?.slice(7).join(" ");
  // One with an @ is no file, so everybody on the server can open it.
  if (!path?.startsWith("/"))
    throw new Error("The server's socket isn't a file, so nothing keeps its sessions from it.");
  try {
    accessSync(path, constants.W_OK);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EACCES") return;
    throw err;
  }
  throw new Error(
    `This user can open ${path}, so a session could answer its own cards there. Give it to another user.`,
  );
}

/** Serves sessions to one MoonVane at a time, and to another only once that one is gone. Returns what stops them all. */
export function serveSessions(opts: SessionServerOpts): (reason: string) => void {
  const { socket, pageOrigin, runSession, onEnd, comesMs = COMES_MS, awayMs = AWAY_MS } = opts;
  const { stays, keptMost = KEPT_MOST } = opts;
  if (typeof socket !== "string") refusesOwn(socket.fd);
  const sessions = new Map<string, Served>();
  const mainClock = new MainClock();
  let line: ((line: HostLine) => void) | null = null;
  /** What is said while no MoonVane hears it. */
  const kept: HostLine[] = [];
  /** The sessions as the last MoonVane left them: what they said since is in `kept`. */
  let left: Standing[] = [];
  const say = (said: HostLine) => {
    if (line) {
      line(said);
      return;
    }
    kept.push(said);
    if (stays && kept.length > keptMost) keepsWhatHolds();
  };
  /** The server's own log has it all, so nothing of it is kept for MoonVane. */
  const logs = (msg: Extract<PoolHostMsg, { type: "log" }>) => {
    process.stderr.write(`[session ${msg.id}] ${msg.text}`);
    line?.({ to: "pool", msg });
  };
  let hearPool: Parameters<PoolParentPort["on"]>[1] = () => undefined;

  const drain = attachPoolPort(
    {
      postMessage: (msg) => {
        if (msg.type === "exit") sessions.delete(msg.id);
        if (!stays || msg.type === "exit") say({ to: "pool", msg });
        else logs(msg);
      },
      on: (_event, fn) => (hearPool = fn),
    },
    { pageOrigin, liveKey: "", runSession, mainClock, onDrainExit: (code = 0) => onEnd(code) },
  );

  let ends = false;
  const end = (reason: string): void => {
    ends = true;
    drain(reason);
  };

  const portOf = (id: string, served: Served): HostPort => ({
    postMessage: (msg: HostMsg) => {
      served.soFar.heard(msg);
      stays?.sessions.heard(id, msg);
      // Nobody can do it for Claude, which would wait for the answer until somebody comes.
      if (stays && !line && msg.type === "app") {
        for (const data of served.soFar.leaves().broken) served.hear({ data });
        return;
      }
      say({ to: "session", id, msg });
    },
    on: (_event, fn) => (served.hear = fn),
  });

  const tabOf = (id: string, tab: number, { tabs }: Served): TabPort & { close: () => void } => {
    const events: TabEvents = {};
    tabs.set(tab, events);
    return {
      postMessage: (text) => say({ to: "tab", id, tab, text }),
      on: (event: "message" | "close", fn: (e: { data: unknown }) => void) => (events[event] = fn as () => void),
      start: () => undefined,
      close: () => {
        if (tabs.delete(tab)) say({ to: "tab-closes", id, tab });
      },
    };
  };

  const hearsPool = (data: unknown): void => {
    const msg = poolMainMsgOf(data);
    if (msg?.type !== "spawn") {
      // Only you end one for good: one that crashes, or stops with the server, comes back when that starts again.
      if (msg) stays?.sessions.ended(msg.id);
      hearPool({ data });
      return;
    }
    const served: Served = { hear: () => undefined, tabs: new Map(), soFar: new SoFar() };
    sessions.set(msg.id, served);
    stays?.sessions.started(msg);
    hearPool({ data: stays ? { ...msg, signIn: stays.signIn } : msg, ports: [portOf(msg.id, served)] });
  };

  const closeTab = (served: Served, tab: number): void => {
    const closed = served.tabs.get(tab)?.close;
    served.tabs.delete(tab);
    closed?.();
  };

  /** The next one starts from the sessions as they are now, and is asked again what has no answer yet. */
  const keepsWhatHolds = (): void => {
    left = [...sessions].map(([id, { soFar }]) => ({ id, said: soFar.said() }));
    kept.length = 0;
    for (const [id, { soFar, hear }] of sessions) {
      const { again, broken } = soFar.leaves();
      for (const msg of again) say({ to: "session", id, msg });
      for (const data of broken) hear({ data });
    }
  };

  /** MoonVane leaves, or is gone: from here on all that is said is for the next one. */
  const leaves = (): void => {
    for (const served of sessions.values()) for (const tab of [...served.tabs.keys()]) closeTab(served, tab);
    say({ to: "host", word: { type: "left" } });
    line = null;
    // Sessions that work on for days with nobody there get no answer in time, rather than wait for one.
    if (!stays) mainClock.leaves();
    keepsWhatHolds();
    waitsForNext();
  };

  /** MoonVane is gone, and didn't say that it would be. */
  const breaks = (): void => {
    if (sessions.size === 0 && !stays) end("MoonVane is gone");
    else if (line) leaves();
    // It never heard what is kept for it, so that is still as it was.
    else waitsForNext();
  };

  const hearsWord = (word: HostWord, app: (line: HostLine) => void): void => {
    if (word.type === "leave") leaves();
    // A server's sessions go on: the line closes after this word, and that lets go of them.
    if (word.type === "end" && !stays) end("MoonVane is done with it");
    if (word.type !== "here") return;
    line = app;
    left = [];
    mainClock.comes();
    for (const said of kept.splice(0)) app(said);
  };

  const hear = (said: Exclude<HostLine, { to: "host" }>): void => {
    if (said.to === "pool") {
      hearsPool(said.msg);
      return;
    }
    const served = sessions.get(said.id);
    // One that ended a moment ago may still be written to.
    if (!served) return;
    if (said.to === "session") {
      served.soFar.told(said.msg);
      served.hear({ data: said.msg });
    } else if (said.to === "tab") served.tabs.get(said.tab)?.message?.({ data: said.text });
    else if (said.to === "tab-opens") {
      served.hear({ data: { type: "tab" }, ports: [tabOf(said.id, said.tab, served)] });
    } else closeTab(served, said.tab);
  };

  let nobody: ReturnType<typeof setTimeout>;
  let taken = false;
  const waits = (ms: number, why: string) => {
    nobody = setTimeout(() => {
      // One that came now would go on with sessions that are about to stop.
      taken = true;
      server.close();
      end(why);
    }, ms);
  };
  const waitsForNext = () => {
    if (stays) return;
    taken = false;
    waits(awayMs, "no MoonVane came back");
    listen();
  };
  let letsGo = (): void => undefined;
  const server = createServer((app: Socket) => {
    // The one before may hang, as on a Mac that sleeps, and nothing says so for a long time.
    if (stays) letsGo();
    // Two can connect before the first is taken.
    else if (taken) {
      app.destroy();
      return;
    }
    taken = true;
    clearTimeout(nobody);
    // It takes the socket's file with it, so nobody else gets to answer cards or start sessions.
    if (!stays) server.close();
    let went = false;
    const goes = () => {
      if (!went && !ends) breaks();
      went = true;
    };
    letsGo = () => {
      app.destroy();
      goes();
    };
    const tell = hostLines(app, (said) => {
      if (said.to !== "host") return hear(said);
      went ||= said.word.type === "leave";
      hearsWord(said.word, tell);
    });
    app.on("error", (err) => process.stderr.write(`moonvane: the line to MoonVane broke: ${err.message}\n`));
    app.on("close", goes);
    tell({ to: "host", word: { type: "hello", speaks: SPEAKS, sessions: left } });
  });
  server.on("error", (err) => {
    process.stderr.write(`moonvane: the session host can't listen: ${err.message}\n`);
    onEnd(1);
  });
  /** After a restart of the server: the sessions it ran go on. */
  const goesOn = ({ sessions: before }: NonNullable<typeof stays>) => {
    const again = before.all();
    left = again.map(({ id }) => ({ id, said: [] }));
    for (const spawn of again) hearsPool(spawn);
  };
  const listen = () =>
    server.listen(socket, () => {
      if (typeof socket === "string") chmodSync(socket, 0o600);
      if (stays) goesOn(stays);
    });
  if (!stays) waits(comesMs, "MoonVane didn't come");
  listen();
  return end;
}

/** `serveSessions` as this whole process. */
export function runSessionServer(opts: Omit<SessionServerOpts, "onEnd">): void {
  // MoonVane reads what is written here, and may go first: writing to nobody is no crash.
  for (const out of [process.stdout, process.stderr]) out.on("error", () => undefined);
  const drain = serveSessions({ ...opts, onEnd: (code) => process.exit(process.exitCode ?? code) });
  installStopHandlers(process, drain);
}
