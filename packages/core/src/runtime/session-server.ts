// The session host's end of its socket: runs the pool for the one MoonVane that comes to it, and ends when that says so.
// One that leaves for a new build, or crashes, says no such thing: the host then keeps its sessions, and what they say,
// for the next that comes.

import { chmodSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { type HostMsg, poolMainMsgOf } from "../protocol.js";
import { type HostLine, type HostWord, hostLines, SPEAKS, type Standing } from "./host-line.js";
import { installStopHandlers } from "./lifecycle.js";
import { MainClock } from "./main-clock.js";
import { attachPoolPort, type HostPort, type PoolParentPort, type SessionRunOpts, type TabPort } from "./pool.js";
import { SoFar } from "./so-far.js";

/** MoonVane connects as soon as the socket is there, so one that hasn't by now is gone. */
const COMES_MS = 30_000;
/** How long the sessions wait for the next MoonVane: a new build may have to be built first. */
const AWAY_MS = 10 * 60_000;

type TabEvents = { message?: (e: { data: unknown }) => void; close?: () => void };
type Served = { hear: Parameters<HostPort["on"]>[1]; tabs: Map<number, TabEvents>; soFar: SoFar };

export type SessionServerOpts = {
  /** Where to listen: in a folder that only this user can open. */
  socket: string;
  pageOrigin: string;
  runSession: (opts: SessionRunOpts) => Promise<void>;
  onEnd: (code: number) => void;
  comesMs?: number;
  awayMs?: number;
};

/** Serves sessions to one MoonVane at a time, and to another only once that one is gone. Returns what stops them all. */
export function serveSessions(opts: SessionServerOpts): (reason: string) => void {
  const { socket, pageOrigin, runSession, onEnd, comesMs = COMES_MS, awayMs = AWAY_MS } = opts;
  const sessions = new Map<string, Served>();
  const mainClock = new MainClock();
  let line: ((line: HostLine) => void) | null = null;
  /** What is said while no MoonVane hears it. */
  const kept: HostLine[] = [];
  /** The sessions as the last MoonVane left them: what they said since is in `kept`. */
  let left: Standing[] = [];
  const say = (said: HostLine) => {
    if (line) line(said);
    else kept.push(said);
  };
  let hearPool: Parameters<PoolParentPort["on"]>[1] = () => undefined;

  const drain = attachPoolPort(
    {
      postMessage: (msg) => {
        if (msg.type === "exit") sessions.delete(msg.id);
        say({ to: "pool", msg });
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
      hearPool({ data });
      return;
    }
    const served: Served = { hear: () => undefined, tabs: new Map(), soFar: new SoFar() };
    sessions.set(msg.id, served);
    hearPool({ data: msg, ports: [portOf(msg.id, served)] });
  };

  const closeTab = (served: Served, tab: number): void => {
    const closed = served.tabs.get(tab)?.close;
    served.tabs.delete(tab);
    closed?.();
  };

  /** MoonVane leaves, or is gone: from here on all that is said is for the next one. */
  const leaves = (): void => {
    for (const served of sessions.values()) for (const tab of [...served.tabs.keys()]) closeTab(served, tab);
    say({ to: "host", word: { type: "left" } });
    line = null;
    mainClock.leaves();
    left = [...sessions].map(([id, { soFar }]) => ({ id, said: soFar.said() }));
    for (const [id, { soFar, hear }] of sessions) {
      const { again, broken } = soFar.leaves();
      for (const msg of again) say({ to: "session", id, msg });
      for (const data of broken) hear({ data });
    }
    waitsForNext();
  };

  /** MoonVane is gone, and didn't say that it would be. */
  const breaks = (): void => {
    if (sessions.size === 0) end("MoonVane is gone");
    else if (line) leaves();
    // It never heard what is kept for it, so that is still as it was.
    else waitsForNext();
  };

  const hearsWord = (word: HostWord, app: (line: HostLine) => void): void => {
    if (word.type === "leave") leaves();
    if (word.type === "end") end("MoonVane is done with it");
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
    taken = false;
    waits(awayMs, "no MoonVane came back");
    listen();
  };
  const server = createServer((app: Socket) => {
    // Two can connect before the first is taken.
    if (taken) {
      app.destroy();
      return;
    }
    taken = true;
    clearTimeout(nobody);
    // It takes the socket's file with it, so nobody else gets to answer cards or start sessions.
    server.close();
    let went = false;
    const tell = hostLines(app, (said) => {
      if (said.to !== "host") return hear(said);
      went ||= said.word.type === "leave";
      hearsWord(said.word, tell);
    });
    app.on("error", (err) => process.stderr.write(`moonvane: the line to MoonVane broke: ${err.message}\n`));
    app.on("close", () => {
      if (!went && !ends) breaks();
    });
    tell({ to: "host", word: { type: "hello", speaks: SPEAKS, sessions: left } });
  });
  server.on("error", (err) => {
    process.stderr.write(`moonvane: the session host can't listen: ${err.message}\n`);
    onEnd(1);
  });
  const listen = () => server.listen(socket, () => chmodSync(socket, 0o600));
  waits(comesMs, "MoonVane didn't come");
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
