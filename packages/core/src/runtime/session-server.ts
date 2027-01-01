// The session host's end of its socket: runs the pool for the one MoonVane that comes to it, and ends when that says so.
// One that leaves for a new build, or crashes, says no such thing: the host then keeps its sessions, and what they say,
// for the next that comes. On a server it stays: with nobody there, with no session, and after a restart (decision 2871).

import { accessSync, chmodSync, constants, existsSync, fstatSync, readFileSync, statSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { dirname } from "node:path";
import { followMsgOf, type HostMsg, type MainMsg, type PoolHostMsg, poolMainMsgOf, type SignIn } from "../protocol.js";
import {
  type AskedOf,
  type HostLine,
  type HostWord,
  hostLines,
  type ServerNews,
  SPEAKS,
  type Standing,
} from "./host-line.js";
import type { Kept, KeptSessions } from "./kept-sessions.js";
import { installStopHandlers } from "./lifecycle.js";
import { MainClock } from "./main-clock.js";
import { attachPoolPort, type HostPort, type PoolParentPort, type SessionRunOpts, type TabPort } from "./pool.js";
import type { ServerAsk } from "./server-control.js";
import { SoFar } from "./so-far.js";

/** MoonVane connects as soon as the socket is there, so one that hasn't by now is gone. */
const COMES_MS = 30_000;
/** How long the sessions wait for the next MoonVane: a new build may have to be built first. */
const AWAY_MS = 10 * 60_000;
/** How much a host that stays keeps of what is said while nobody hears it: days of it would fill its memory. */
const KEPT_MOST = 2_000;
/** How long one that hangs has to hear that another came. */
const TAKEN_MS = 1_000;
const PAUSED = "The server is paused, so nothing new starts. `moonvane --remote-control resume` goes on.";
/** How much may be on its way to a MoonVane that doesn't read it: one that hangs, as on a Mac that sleeps. */
const UNREAD_MOST = 64 * 1024 * 1024;

type TabEvents = { message?: (e: { data: unknown }) => void; close?: () => void };
type Served = { hear: Parameters<HostPort["on"]>[1]; tabs: Map<number, TabEvents>; soFar: SoFar };

/** The sessions as the server's own command reaches them, beside MoonVane. */
export type HostSessions = {
  all: () => { id: string; said: HostMsg[] }[];
  tell: (id: string, msg: MainMsg) => void;
  stop: (id: string) => void;
  /** Starts one under an id of its own, which it gives back. */
  start: (session: Omit<Kept, "type" | "id">) => string;
  /** A MoonVane is there that hears them. */
  isHeard: () => boolean;
  /** Says how they are to the MoonVane that is there, if one is. */
  news: (news: ServerNews) => void;
};

/** What the server's own command makes of its sessions, and does for MoonVane too. */
export type HostControl = {
  /** Session `id` said `msg` or, without one, ended. */
  heard: (id: string, msg?: HostMsg) => void;
  /** A MoonVane hears from now on. */
  comes: () => void;
  /** It is gone, and what it follows with it: the next one says anew what that is. */
  goes: () => void;
  /** MoonVane follows session `id`'s last turn, or no longer. */
  followed: (id: string, on: boolean) => void;
  asked: (ask: ServerAsk) => Promise<AskedOf>;
  /** The server itself stops: keep what is on disk for sessions that will come back, and finish any write in flight. */
  stops?: () => Promise<unknown>;
};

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
  stays?: {
    sessions: KeptSessions;
    signIn: SignIn;
    control?: (sessions: HostSessions) => HostControl;
  };
  keptMost?: number;
  unreadMost?: number;
};

/**
 * Throws when this user can open the socket that is open as `fd`, or can see to it that they can: a session could then
 * answer its own cards there. Only on Linux, where a server runs: Node doesn't say where such a socket is.
 */
export function refusesOwn(fd: number): void {
  const inode = String(fstatSync(fd).ino);
  const row = readFileSync("/proc/net/unix", "utf8")
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .find((cells) => cells[6] === inode);
  const path = row?.slice(7).join(" ");
  // One with an @ is no file, so everybody on the server can open it.
  if (!path?.startsWith("/"))
    throw new Error("The server's socket isn't a file, so nothing keeps its sessions from it.");
  if (reaches(() => accessSync(path, constants.W_OK)) || ownsOneOf(path))
    throw new Error(
      `This user can open ${path}, so a session could answer its own cards there. Give it to another user.`,
    );
}

/** Throws when a session's command could get into this process, as a debugger does, and answer cards from in here. */
export function refusesPried(): void {
  // Linux gives this to root when the user may run the process's program but not read it, and then lets nobody in.
  if (statSync("/proc/self/mem").uid !== process.getuid?.()) return;
  const scope = "/proc/sys/kernel/yama/ptrace_scope";
  if (existsSync(scope) && readFileSync(scope, "utf8").trim() !== "0") return;
  throw new Error("A session could get into this process and answer its own cards. Set the server up again.");
}

/** Whether `look` gets there: false when this user may not. */
function reaches(look: () => void): boolean {
  try {
    look();
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EACCES") return false;
    throw err;
  }
}

/** Whether `path` or a folder it is in belongs to this user, who can then change who opens it. */
function ownsOneOf(path: string): boolean {
  const own = reaches(() => statSync(path)) && statSync(path).uid === process.getuid?.();
  return own || (dirname(path) !== path && ownsOneOf(dirname(path)));
}

/** Serves sessions to one MoonVane at a time, and to another only once that one is gone. Returns what stops them all. */
export function serveSessions(opts: SessionServerOpts): (reason: string) => void {
  const { socket, pageOrigin, runSession, onEnd, comesMs = COMES_MS, awayMs = AWAY_MS } = opts;
  const { stays, keptMost = KEPT_MOST, unreadMost = UNREAD_MOST } = opts;
  if (typeof socket !== "string") refusesOwn(socket.fd);
  const sessions = new Map<string, Served>();
  const mainClock = new MainClock();
  let line: ((line: HostLine) => void) | null = null;
  /** What is said while no MoonVane hears it. */
  const kept: HostLine[] = [];
  /** The sessions as the last MoonVane left them: what they said since is in `kept`. */
  let left: Standing[] = [];
  /** A MoonVane is there that doesn't hear yet. */
  let greeted = false;
  let letsGo = (): void => undefined;
  let isTaken = (): void => undefined;
  let unread = () => 0;
  const say = (said: HostLine) => {
    if (line) {
      line(said);
      if (stays && unread() > unreadMost) letsGo();
      return;
    }
    kept.push(said);
    // One that was greeted starts from what it was told then, so all since is still for it.
    if (stays && !greeted && kept.length > keptMost) keepsWhatHolds();
  };
  /** The server's own log has it all, so nothing of it is kept for MoonVane. */
  const logs = (msg: Extract<PoolHostMsg, { type: "log" }>) => {
    process.stderr.write(`[session ${msg.id}] ${msg.text}`);
    line?.({ to: "pool", msg });
  };
  let ends = false;
  let flushed: Promise<unknown> | undefined;
  let hearPool: Parameters<PoolParentPort["on"]>[1] = () => undefined;

  const drain = attachPoolPort(
    {
      postMessage: (msg) => {
        if (msg.type === "exit") {
          sessions.delete(msg.id);
          // One that stops with the server comes back with it.
          if (!ends) {
            stays?.sessions.ended(msg.id);
            control?.heard(msg.id);
          }
        }
        if (!stays || msg.type === "exit") say({ to: "pool", msg });
        else logs(msg);
      },
      on: (_event, fn) => (hearPool = fn),
    },
    {
      pageOrigin,
      liveKey: "",
      runSession,
      mainClock,
      onDrainExit: (code = 0) => {
        if (flushed !== undefined)
          void flushed
            .catch((err: unknown) =>
              process.stderr.write(`moonvane: ${err instanceof Error ? err.message : String(err)}\n`),
            )
            .then(() => onEnd(code));
        else onEnd(code);
      },
    },
  );

  const end = (reason: string): void => {
    if (ends) return;
    ends = true;
    flushed = control?.stops?.();
    drain(reason);
  };

  const control = stays?.control?.({
    all: () => [...sessions].map(([id, { soFar }]) => ({ id, said: soFar.said() })),
    tell: (id, msg) => hear({ to: "session", id, msg }),
    stop: (id) => hearsPool({ type: "stop", id }),
    start: (session) => {
      // Never one of MoonVane's, which are plain numbers that it counts itself.
      const own = [...sessions.keys()].filter((one) => one.startsWith("s")).map((one) => Number(one.slice(1)));
      const id = `s${Math.max(0, ...own) + 1}`;
      starts({ ...session, type: "spawn", id });
      if (!line) left.push({ id, said: [] });
      return id;
    },
    isHeard: () => line !== null,
    news: (news) => line?.({ to: "host", word: { type: "server", ...news } }),
  });

  const portOf = (id: string, served: Served): HostPort => ({
    postMessage: (msg: HostMsg) => {
      served.soFar.heard(msg);
      stays?.sessions.heard(id, msg);
      // Nobody can do it for Claude, which would wait for the answer until somebody comes.
      const { broken } = stays && !line ? served.soFar.leaves() : { broken: [] };
      for (const data of broken) served.hear({ data });
      if (broken.length === 0) say({ to: "session", id, msg });
      control?.heard(id, msg);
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
      hearPool({ data });
      return;
    }
    if (stays?.sessions.paused) {
      logs({ type: "log", id: msg.id, stream: "stderr", text: `${PAUSED}\n` });
      say({ to: "pool", msg: { type: "exit", id: msg.id, code: 1 } });
      return;
    }
    starts(msg);
  };

  const starts = (msg: Kept): void => {
    const served: Served = { hear: () => undefined, tabs: new Map(), soFar: new SoFar() };
    sessions.set(msg.id, served);
    stays?.sessions.started(msg);
    const { first: _, stops: __, ...spawn } = msg;
    hearPool({ data: stays ? { ...spawn, signIn: stays.signIn } : spawn, ports: [portOf(msg.id, served)] });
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
    mainClock.leaves();
    control?.goes();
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
    if (word.type === "ask")
      void control
        ?.asked(word.ask)
        .then((answer) => app({ to: "host", word: { type: "answer", nth: word.nth, answer } }));
    if (word.type !== "here") return;
    line = app;
    greeted = false;
    left = [];
    mainClock.comes();
    for (const said of kept.splice(0)) app(said);
    control?.comes();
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
      stays?.sessions.told(said.id, said.msg);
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
  const server = createServer((app: Socket) => {
    // The one before may hang, as on a Mac that sleeps, and nothing says so for a long time.
    if (stays) isTaken();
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
      if (went) return;
      went = true;
      greeted = false;
      if (!ends) breaks();
    };
    letsGo = () => {
      app.destroy();
      goes();
    };
    isTaken = () => {
      if (went) return;
      // It reads this last, and nothing more is heard from it.
      app.pause();
      tell({ to: "host", word: { type: "taken" } });
      app.end();
      setTimeout(() => app.destroy(), TAKEN_MS).unref();
      goes();
    };
    const tell = hostLines(app, (said) => {
      const follows = control && said.to === "session" ? followMsgOf(said.msg) : null;
      if (control && follows && said.to === "session") return control.followed(said.id, follows.on);
      if (said.to !== "host") return hear(said);
      went ||= said.word.type === "leave";
      hearsWord(said.word, tell);
    });
    app.on("error", (err) => process.stderr.write(`moonvane: the line to MoonVane broke: ${err.message}\n`));
    app.on("close", goes);
    greeted = true;
    unread = () => app.writableLength;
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
    for (const spawn of again) starts(spawn);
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
