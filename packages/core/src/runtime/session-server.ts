// The session host's end of its socket: runs the pool for the one MoonVane that comes to it, and ends when that goes.

import { chmodSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { type HostMsg, poolMainMsgOf } from "../protocol.js";
import { type HostLine, hostLines } from "./host-line.js";
import { installStopHandlers } from "./lifecycle.js";
import { attachPoolPort, type HostPort, type PoolParentPort, type SessionRunOpts, type TabPort } from "./pool.js";

/** MoonVane connects as soon as the socket is there, so one that hasn't by now is gone. */
const COMES_MS = 30_000;

type TabEvents = { message?: (e: { data: unknown }) => void; close?: () => void };
type Served = { hear: Parameters<HostPort["on"]>[1]; tabs: Map<number, TabEvents> };

export type SessionServerOpts = {
  /** Where to listen: in a folder that only this user can open. */
  socket: string;
  pageOrigin: string;
  runSession: (opts: SessionRunOpts) => Promise<void>;
  onEnd: (code: number) => void;
  comesMs?: number;
};

/** Serves sessions to the first that connects, and to no other. Returns what stops them all. */
export function serveSessions(opts: SessionServerOpts): (reason: string) => void {
  const { socket, pageOrigin, runSession, onEnd, comesMs = COMES_MS } = opts;
  const sessions = new Map<string, Served>();
  let say: (line: HostLine) => void = () => undefined;
  let hearPool: Parameters<PoolParentPort["on"]>[1] = () => undefined;

  const drain = attachPoolPort(
    {
      postMessage: (msg) => {
        if (msg.type === "exit") sessions.delete(msg.id);
        say({ to: "pool", msg });
      },
      on: (_event, fn) => (hearPool = fn),
    },
    { pageOrigin, liveKey: "", runSession, onDrainExit: (code = 0) => onEnd(code) },
  );

  const portOf = (id: string, served: Served): HostPort => ({
    postMessage: (msg: HostMsg) => say({ to: "session", id, msg }),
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
    const served: Served = { hear: () => undefined, tabs: new Map() };
    sessions.set(msg.id, served);
    hearPool({ data: msg, ports: [portOf(msg.id, served)] });
  };

  const hear = (line: HostLine): void => {
    if (line.to === "pool") {
      hearsPool(line.msg);
      return;
    }
    const served = sessions.get(line.id);
    // One that ended a moment ago may still be written to.
    if (!served) return;
    if (line.to === "session") served.hear({ data: line.msg });
    else if (line.to === "tab") served.tabs.get(line.tab)?.message?.({ data: line.text });
    else if (line.to === "tab-opens") {
      served.hear({ data: { type: "tab" }, ports: [tabOf(line.id, line.tab, served)] });
    } else {
      const closed = served.tabs.get(line.tab)?.close;
      served.tabs.delete(line.tab);
      closed?.();
    }
  };

  const nobody = setTimeout(() => drain("MoonVane didn't come"), comesMs);
  const server = createServer((app: Socket) => {
    clearTimeout(nobody);
    // It takes the socket's file with it, so nobody else gets to answer cards or start sessions.
    server.close();
    say = hostLines(app, hear);
    app.on("error", (err) => process.stderr.write(`moonvane: the line to MoonVane broke: ${err.message}\n`));
    app.on("close", () => drain("MoonVane is gone"));
  });
  // Two can connect before the first is taken.
  server.maxConnections = 1;
  server.on("error", (err) => {
    process.stderr.write(`moonvane: the session host can't listen: ${err.message}\n`);
    onEnd(1);
  });
  server.listen(socket, () => chmodSync(socket, 0o600));
  return drain;
}

/** `serveSessions` as this whole process. */
export function runSessionServer(opts: Omit<SessionServerOpts, "onEnd">): void {
  // MoonVane reads what is written here, and may go first: writing to nobody is no crash.
  for (const out of [process.stdout, process.stderr]) out.on("error", () => undefined);
  const drain = serveSessions({ ...opts, onEnd: (code) => process.exit(process.exitCode ?? code) });
  installStopHandlers(process, drain);
}
