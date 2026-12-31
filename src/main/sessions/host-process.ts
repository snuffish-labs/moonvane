// MoonVane's end of its session host: a process of its own that MoonVane reaches over a private socket. To `SessionPool`
// it is what Electron's utilityProcess was. A `MessagePort` can't cross a socket, so a tab's messages pass here.

import { type ChildProcess, spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { type HostLine, hostLines } from "@moonvane/core/host-line";
import type { PoolMainMsg } from "@moonvane/core/protocol";
import type { PoolPort, PoolProcess } from "./session-pool.js";

/** How often to look for the host's socket while it starts. */
const LOOK_MS = 15;

/** The window's end of a tab: Electron's `MessagePortMain`. */
type TabPort = {
  postMessage(text: string): void;
  on(event: "message", fn: (e: { data: unknown }) => void): unknown;
  on(event: "close", fn: () => void): unknown;
  start(): void;
  close(): void;
};
type Event = { data: unknown; ports: unknown[] };

/** One end of a channel within this process, which keeps what comes until it is started, as a `MessagePort` does. */
class LocalPort extends EventEmitter implements PoolPort {
  other: LocalPort | null = null;
  private early: Event[] | null = [];

  postMessage(data: unknown, ports: unknown[] = []): void {
    this.other?.take({ data, ports });
  }

  start(): void {
    const { early } = this;
    this.early = null;
    for (const event of early ?? []) this.emit("message", event);
  }

  close(): void {
    if (this.other) this.other.other = null;
    this.other = null;
  }

  private take(event: Event): void {
    if (this.early) this.early.push(event);
    else this.emit("message", event);
  }
}

/** A session's channel between `SessionPool` and its host. */
export function sessionChannel(): { port1: LocalPort; port2: LocalPort } {
  const [port1, port2] = [new LocalPort(), new LocalPort()];
  port1.other = port2;
  port2.other = port1;
  return { port1, port2 };
}

type Shown = { port: LocalPort; tabs: Map<number, TabPort> };

export class HostProcess extends EventEmitter implements PoolProcess {
  readonly stdout: NodeJS.ReadableStream | null;
  readonly stderr = new PassThrough();
  private line: Socket | null = null;
  private say: ((line: HostLine) => void) | null = null;
  /** What was said before the host listened. */
  private early: HostLine[] = [];
  private readonly sessions = new Map<string, Shown>();
  private tabs = 0;
  private code: number | null = null;
  private killed = false;

  constructor(
    private readonly child: ChildProcess,
    private readonly socket: string,
  ) {
    super();
    this.stdout = child.stdout;
    child.stderr?.on("data", (said: Buffer) => this.stderr.write(said));
    child.once("error", (err) => {
      this.stderr.write(`moonvane: the session host didn't start: ${err.message}\n`);
      this.ended(1);
    });
    child.once("exit", (code) => this.ended(code ?? 1));
    this.connect();
  }

  get pid(): number | undefined {
    return this.child.pid;
  }

  postMessage(msg: PoolMainMsg, [port]: unknown[] = []): void {
    if (msg.type === "spawn" && port instanceof LocalPort) this.opens(msg.id, port);
    this.tell({ to: "pool", msg });
  }

  /** Lets go of the host, which then stops what it runs and ends. */
  kill(): boolean {
    if (this.killed || this.code !== null) return false;
    this.killed = true;
    this.line?.end();
    return true;
  }

  private tell(line: HostLine): void {
    if (this.say) this.say(line);
    else this.early.push(line);
  }

  private opens(id: string, port: LocalPort): void {
    const shown: Shown = { port, tabs: new Map() };
    this.sessions.set(id, shown);
    port.on("message", ({ data, ports: [tab] }: Event) => {
      if (tab) this.opensTab(id, shown, tab as TabPort);
      else this.tell({ to: "session", id, msg: data });
    });
    port.start();
  }

  private opensTab(id: string, { tabs }: Shown, port: TabPort): void {
    const tab = ++this.tabs;
    tabs.set(tab, port);
    this.tell({ to: "tab-opens", id, tab });
    port.on("message", ({ data }) => this.tell({ to: "tab", id, tab, text: String(data) }));
    port.on("close", () => {
      if (tabs.delete(tab)) this.tell({ to: "tab-closes", id, tab });
    });
    port.start();
  }

  private readonly hear = (line: HostLine): void => {
    if (line.to === "pool") {
      this.emit("message", line.msg);
      const { type, id } = (line.msg ?? {}) as { type?: unknown; id?: unknown };
      if (type === "exit" && typeof id === "string") this.closes(id);
      return;
    }
    const shown = this.sessions.get(line.id);
    if (!shown) return;
    if (line.to === "session") shown.port.postMessage(line.msg);
    else if (line.to === "tab") shown.tabs.get(line.tab)?.postMessage(line.text);
    else if (line.to === "tab-closes") {
      const port = shown.tabs.get(line.tab);
      shown.tabs.delete(line.tab);
      port?.close();
    }
  };

  /** A session ended: so do the tabs that show it. */
  private closes(id: string): void {
    const shown = this.sessions.get(id);
    this.sessions.delete(id);
    for (const port of shown?.tabs.values() ?? []) port.close();
  }

  private connect(): void {
    if (this.code !== null) return;
    const line = connect(this.socket);
    line.once("connect", () => {
      this.line = line;
      this.say = hostLines(line, this.hear);
      for (const said of this.early.splice(0)) this.say(said);
      if (this.killed) line.end();
    });
    line.on("error", (err: NodeJS.ErrnoException) => {
      // It isn't up yet.
      if (this.line === null) setTimeout(() => this.connect(), LOOK_MS);
      else this.stderr.write(`moonvane: the line to the session host broke: ${err.message}\n`);
    });
    line.on("close", () => {
      if (this.line !== null && this.code !== null) this.gone();
      this.line = null;
    });
  }

  private ended(code: number): void {
    if (this.code !== null) return;
    this.code = code;
    // What it said last may still be on its way.
    if (this.line === null) this.gone();
  }

  private gone(): void {
    for (const id of [...this.sessions.keys()]) this.closes(id);
    this.emit("exit", this.code);
  }
}

/** Starts a session host in a folder of its own under `folder`, which goes with it. `command` says what to run. */
export function startSessionHost(
  folder: string,
  command: (socket: string) => { file: string; args: string[] },
): HostProcess {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  // Only this user can open it, and so the socket in it.
  const own = mkdtempSync(join(folder, "h-"));
  const socket = join(own, "s");
  const { file, args } = command(socket);
  const child = spawn(file, args, {
    // Its own group, so Ctrl+C in the terminal that MoonVane runs in reaches it through MoonVane.
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.once("exit", () => rmSync(own, { recursive: true, force: true }));
  return new HostProcess(child, socket);
}
