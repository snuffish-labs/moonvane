// MoonVane's end of its session host: a process of its own that MoonVane reaches over a private socket. To `SessionPool`
// it is what Electron's utilityProcess was. A `MessagePort` can't cross a socket, so a tab's messages pass here.

import { type ChildProcess, spawn } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { mkdtempSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Duplex, PassThrough } from "node:stream";
import type { Asked } from "@moonvane/core/host-line";
import {
  type AskedOf,
  END,
  type HostLine,
  type HostWord,
  hostLines,
  SPEAKS,
  type Standing,
} from "@moonvane/core/host-line";
import type { PoolMainMsg } from "@moonvane/core/protocol";
import type { ServerAsk } from "@moonvane/core/server-control";
import type { LeftHost, PoolPort, PoolProcess } from "./session-pool.js";
import type { Held } from "./sessions.js";

/** How often to look for the host's socket while it starts. */
const LOOK_MS = 15;
/** How long a host that an earlier MoonVane left may take to answer before it counts as stuck. */
const ANSWERS_MS = 3_000;
/** How long one may take to let MoonVane go: less than quitting waits, or the others wouldn't be found again. */
const LETS_GO_MS = 1_500;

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

/** The line to a server went before it answered, so it may have done what it was asked. */
export class LineCut extends Error {}

/** `held`: what the window wrote since the session is on its way to another host, and from which tab. */
type Shown = { port: LocalPort; tabs: Map<number, TabPort>; held: { tab: number; text: string }[] | null };

export class HostProcess extends EventEmitter implements PoolProcess {
  readonly stdout: NodeJS.ReadableStream | null = null;
  readonly stderr = new PassThrough();
  private line: Duplex | null = null;
  private say: ((line: HostLine) => void) | null = null;
  /** What was said before the host listened. */
  private early: HostLine[] = [];
  private readonly sessions = new Map<string, Shown>();
  private tabs = 0;
  private asked = 0;
  private code: number | null = null;
  private killed = false;
  private left = false;

  /** `child` is null for a host that an earlier MoonVane left: nothing tells that it ended but its line. */
  constructor(
    readonly socket: string,
    readonly pid: number | undefined,
    child: ChildProcess | null,
  ) {
    super();
    if (!child) return;
    this.stdout = child.stdout;
    child.stderr?.on("data", (said: Buffer) => this.stderr.write(said));
    child.once("error", (err) => {
      this.stderr.write(`moonvane: the session host didn't start: ${err.message}\n`);
      this.ended(1);
    });
    child.once("exit", (code) => this.ended(code ?? 1));
    this.connect();
  }

  postMessage(msg: PoolMainMsg, [port]: unknown[] = []): void {
    if (msg.type === "spawn" && port instanceof LocalPort) this.opens(msg.id, port);
    this.tell({ to: "pool", msg });
  }

  /** Lets go of the host, which then stops what it runs and ends. */
  kill(): boolean {
    if (this.killed || this.code !== null) return false;
    this.killed = true;
    this.tell(END);
    this.line?.end();
    return true;
  }

  /** Main goes on with session `id` over `port`, which the host runs already. */
  takes(id: string, port: unknown): void {
    if (port instanceof LocalPort) this.opens(id, port);
  }

  holds(id: string): Held {
    const held: NonNullable<Shown["held"]> = [];
    const shown = this.sessions.get(id);
    if (shown) shown.held = held;
    return {
      texts: () => held.map(({ text }) => text),
      letGo: () => {
        if (shown) shown.held = null;
        for (const { tab, text } of held.splice(0)) this.tell({ to: "tab", id, tab, text });
      },
    };
  }

  /** Main hears from now on: what the sessions said since the MoonVane before this one left comes first. */
  hears(): void {
    this.tell({ to: "host", word: { type: "here" } });
  }

  /** Lets go of the host for the next MoonVane. Resolves once it keeps what its sessions say for that one. */
  async leave(): Promise<LeftHost> {
    const { socket, pid } = this;
    if (pid === undefined) throw new Error("The session host didn't start.");
    const left = this.word("left", AbortSignal.timeout(LETS_GO_MS));
    this.tell({ to: "host", word: { type: "leave" } });
    await left;
    this.left = true;
    this.line?.end();
    return { socket, pid };
  }

  /** The sessions that a host an earlier MoonVane left says it runs; null when it speaks otherwise. */
  async greets(line: Duplex, answersMs = ANSWERS_MS): Promise<Standing[] | null> {
    const hello = this.word("hello", AbortSignal.timeout(answersMs));
    this.joins(line);
    const said = await Promise.race([hello, once(line, "close").then(() => null)]);
    if (said?.speaks === SPEAKS) return said.sessions;
    this.tell(END);
    line.end();
    return null;
  }

  /** What a server says to `ask`. Rejects with why it doesn't do it. */
  asks(ask: ServerAsk): Promise<Asked> {
    const nth = ++this.asked;
    return new Promise((resolve, reject) => {
      // Nothing would come back, and nothing says a second time that it is cut.
      if (!this.line) return reject(new Error("The line to it is cut."));
      const over = () => this.off("answer", hear).off("exit", cut);
      const hear = (word: { nth: number; answer: AskedOf }) => {
        if (word.nth !== nth) return;
        over();
        if ("error" in word.answer) reject(new Error(word.answer.error));
        else resolve(word.answer);
      };
      const cut = () => {
        over();
        reject(new LineCut("The line to it was cut before it answered, so it may have done it."));
      };
      this.on("answer", hear).on("exit", cut);
      this.tell({ to: "host", word: { type: "ask", nth, ask } });
    });
  }

  private async word<T extends HostWord["type"]>(type: T, signal?: AbortSignal) {
    const [word] = await once(this, type, signal && { signal });
    return word as Extract<HostWord, { type: T }>;
  }

  private tell(line: HostLine): void {
    if (this.say) this.say(line);
    else this.early.push(line);
  }

  private opens(id: string, port: LocalPort): void {
    const shown: Shown = { port, tabs: new Map(), held: null };
    this.sessions.set(id, shown);
    port.on("message", ({ data, ports: [tab] }: Event) => {
      if (tab) this.opensTab(id, shown, tab as TabPort);
      else this.tell({ to: "session", id, msg: data });
    });
    port.start();
  }

  private opensTab(id: string, shown: Shown, port: TabPort): void {
    const { tabs } = shown;
    const tab = ++this.tabs;
    tabs.set(tab, port);
    this.tell({ to: "tab-opens", id, tab });
    port.on("message", ({ data }) => {
      const text = String(data);
      if (shown.held) shown.held.push({ tab, text });
      else this.tell({ to: "tab", id, tab, text });
    });
    port.on("close", () => {
      if (tabs.delete(tab)) this.tell({ to: "tab-closes", id, tab });
    });
    port.start();
  }

  private readonly hear = (line: HostLine): void => {
    if (line.to === "host") {
      this.emit(line.word.type, line.word);
      return;
    }
    if (line.to === "pool") {
      this.emit("message", line.msg);
      const { type, id } = (line.msg ?? {}) as { type?: unknown; id?: unknown };
      if (type === "exit" && typeof id === "string") this.closes(id);
      return;
    }
    // One that the server's own command started: whoever follows a server takes it.
    if (line.to === "session" && !this.sessions.has(line.id)) this.emit("starts", line.id);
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
      this.joins(line);
      this.hears();
      const said = this.early.splice(0);
      for (const one of said) this.tell(one);
      if (this.killed) line.end();
    });
    // It isn't up yet.
    line.on("error", () => {
      if (this.line === null) setTimeout(() => this.connect(), LOOK_MS);
    });
  }

  private joins(line: Duplex): void {
    this.line = line;
    this.say = hostLines(line, this.hear);
    line.on("error", (err) => this.stderr.write(`moonvane: the line to the session host broke: ${err.message}\n`));
    line.on("close", () => {
      this.line = null;
      if (this.left) return;
      // Of a host that MoonVane didn't start, this is all that says so.
      if (this.stdout === null) this.code ??= this.sessions.size > 0 ? 1 : 0;
      if (this.code !== null) this.gone();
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

/** Starts a session host: `file` with the arguments that `args` gives for its socket. */
export function startSessionHost(file: string, args: (socket: string) => string[]): HostProcess {
  // Only this user can open it, and so the socket in it. Not in the profile, whose path may be too long for a socket.
  const socket = join(mkdtempSync(join(tmpdir(), "moonvane-host-")), "s");
  const child = spawn(file, args(socket), {
    // Its own group, so Ctrl+C in the terminal that MoonVane runs in reaches it through MoonVane.
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return new HostProcess(socket, child.pid, child);
}

/**
 * Comes to a host that an earlier MoonVane left, with the sessions it still runs. Null when it has ended, or speaks
 * otherwise than this build: it then stops them. Rejects when it is there and doesn't answer.
 */
export async function goOnWith({ socket, pid }: LeftHost): Promise<{ host: HostProcess; sessions: Standing[] } | null> {
  const line = connect(socket);
  try {
    await once(line, "connect");
  } catch {
    // It waited its time and ended, or something ended it.
    return null;
  }
  const host = new HostProcess(socket, pid, null);
  try {
    const sessions = await host.greets(line);
    return sessions && { host, sessions };
  } catch (err) {
    line.destroy();
    throw err;
  }
}
