// Starts Claude Code for the session you are about to start (decision 2711): from your first key on New session, so its
// own start is over, or nearly, once you send. The session that Send starts takes it over; one nobody takes is ended.

import { EventEmitter } from "node:events";
import { type HostMsg, hostMsgOf, type MainMsg } from "@moonvane/core/protocol";
import type { EarlyStart } from "../../shared/early-start.js";
import type { SessionProcess, SessionStart } from "./sessions.js";

/** A process of the pool, whose logs name the session it is for. */
export type NamedProcess = SessionProcess & { sessionId: string };

/** What the pool's logs name it by until a session has it. */
const EARLY = "early";

/** The mode and model it runs with, which can change until it is taken. */
type Picks = Pick<SessionStart, "mode" | "model">;

/** A process that keeps what it says until a session takes it over, which then hears all of it. */
class Early extends EventEmitter implements SessionProcess {
  private kept: unknown[] | null = [];

  constructor(
    readonly child: NamedProcess,
    readonly key: string,
    private picks: Picks,
    hears: (data: unknown) => void,
  ) {
    super();
    child.on("message", (data) => {
      if (!this.kept) return void this.emit("message", data);
      this.kept.push(data);
      hears(data);
    });
    child.on("exit", (code) => this.emit("exit", code));
  }

  get pid() {
    return this.child.pid;
  }

  get stdout() {
    return this.child.stdout;
  }

  get stderr() {
    return this.child.stderr;
  }

  postMessage(msg: MainMsg, transfer?: unknown[]): void {
    this.child.postMessage(msg, transfer);
  }

  kill(): boolean {
    return this.child.kill();
  }

  /** Sets the picks on it; false when it can't, since only a new start knows what your own default is. */
  runWith({ mode, model }: Picks): boolean {
    const { picks } = this;
    if ((mode === null && picks.mode !== null) || (model === null && picks.model !== null)) return false;
    if (mode === picks.mode && model === picks.model) return true;
    this.picks = { mode, model };
    // Both, also when one is as before: a mode the model before didn't have may be one this model has.
    this.child.postMessage({ type: "starts-with", ...(mode !== null && { mode }), ...(model !== null && { model }) });
    return true;
  }

  /** Hands it to session `id`, which listens once this turn of the event loop is over. */
  handTo(id: string): void {
    this.child.sessionId = id;
    queueMicrotask(() => {
      const said = this.kept ?? [];
      this.kept = null;
      for (const data of said) this.emit("message", data);
    });
  }
}

/** What a message of the process changes in what the window says of it; null for nothing. */
function newsIn(msg: HostMsg | null): Partial<EarlyStart> | null {
  if (msg?.type === "started" && msg.claude) return {};
  if (msg?.type === "up" && msg.ok) return { ready: true };
  return msg?.type === "commands" ? { commands: msg.commands } : null;
}

export class EarlyStarts {
  private now: Early | null = null;
  /** The ends of those that were stopped and still run. */
  private ending = new Set<Promise<void>>();

  constructor(
    private deps: {
      fork(cwd: string, start: SessionStart, id: string): NamedProcess;
      /** All that session `id` starts with in `cwd` but its mode and model: one that began with something else isn't used. */
      keyOf(cwd: string, start: SessionStart, id: string): string;
      /** It started a process, which a crash of MoonVane would leave running. */
      started(pid: number): void;
      /** What the window says of it; null while no Claude Code starts or runs. */
      changed(now: EarlyStart | null): void;
    },
  ) {}

  /**
   * Has one start for a session in `cwd`, or go on when that is what already starts. The window hears of it by `asked`,
   * the folder as it named it, which can be a link to `cwd`.
   */
  begin(cwd: string, start: SessionStart, asked = cwd): void {
    const key = this.deps.keyOf(cwd, start, EARLY);
    if (this.now?.key === key && this.now.runWith(start)) return;
    void this.end();
    let known: EarlyStart = { cwd: asked, since: Date.now(), ready: false, commands: null };
    const early: Early = new Early(this.deps.fork(cwd, start, EARLY), key, start, (data) => {
      if (this.now !== early) return;
      const msg = hostMsgOf(data);
      if (msg?.type === "started" && msg.claude) this.deps.started(msg.pid);
      const more = newsIn(msg);
      if (more) {
        known = { ...known, ...more };
        this.deps.changed(known);
      }
      // The question belongs to the session, and so does why Claude Code couldn't start: Send's own start says them.
      const asks = msg?.type === "card" && msg.card.kind === "trust";
      const gone = (msg?.type === "up" && !msg.ok) || (msg?.type === "failed" && msg.gone);
      if (asks || gone) void this.end();
    });
    early.on("exit", () => this.now === early && this.leave());
    this.now = early;
  }

  /** The process that already starts for a session in `cwd`, now session `id`'s; null when there is none like it. */
  take(cwd: string, start: SessionStart, id: string): SessionProcess | null {
    const { now } = this;
    if (!now || now.key !== this.deps.keyOf(cwd, start, id) || !now.runWith(start)) return null;
    this.leave();
    now.handTo(id);
    return now;
  }

  /** Ends the one that nobody took. Resolves once no process that was ended runs any more. */
  async end(): Promise<void> {
    const { now } = this;
    if (now) {
      this.leave();
      const exited = new Promise<void>((resolve) => now.on("exit", () => resolve()));
      this.ending.add(exited);
      void exited.then(() => this.ending.delete(exited));
      now.kill();
    }
    await Promise.all(this.ending);
  }

  private leave(): void {
    this.now = null;
    this.deps.changed(null);
  }
}
