// The Azure DevOps sync process as main runs it (plan M3, R2; decision 0007): forked once signed in, asked for the
// pull requests and for your work items every few minutes, each on a timer of its own, and started again if it dies.
// No Electron import: main passes `utilityProcess.fork` in, and tests a fake process.

import type { Pull, SyncReply, SyncRequest, WorkItemRow } from "./protocol.js";

/** The part of Electron's `UtilityProcess` this uses. */
export type SyncChild = {
  postMessage(msg: SyncRequest): void;
  on(event: "message", fn: (data: unknown) => void): unknown;
  on(event: "exit", fn: (code: number) => void): unknown;
  kill(): boolean;
};

export type Synced = Extract<SyncReply, { type: "synced" }> & { at: Date };
export type Worked = Extract<SyncReply, { type: "worked" }> & { at: Date };

/** What a request asks for: the pull requests, or your work items. */
export type Asked = SyncRequest["type"];
const ALL: readonly Asked[] = ["sync", "work"];

/** How often each is asked for, and how long a dead process waits before it starts again. */
export const SYNC_EVERY = 5 * 60_000;
const RESTART_AFTER = 10_000;

/** A reply from the sync process, checked where it enters main. Only shapes are checked: the process is ours. */
export function syncReplyOf(data: unknown): SyncReply {
  if (typeof data === "object" && data !== null) {
    const msg = data as Record<string, unknown>;
    if (msg.type === "ready") return { type: "ready" };
    if (msg.type === "synced" && Array.isArray(msg.pulls) && Array.isArray(msg.failures) && Array.isArray(msg.trace)) {
      return {
        type: "synced",
        pulls: msg.pulls as Pull[],
        failures: msg.failures as Synced["failures"],
        trace: msg.trace as string[],
      };
    }
    if (msg.type === "worked" && Array.isArray(msg.items) && Array.isArray(msg.failures)) {
      return {
        type: "worked",
        items: msg.items as WorkItemRow[],
        failures: msg.failures as Worked["failures"],
        answered: msg.answered === true,
      };
    }
  }
  throw new Error(`The Azure DevOps sync sent ${JSON.stringify(data)}`);
}

export class DevOpsSync {
  private child: SyncChild | null = null;
  private restart: ReturnType<typeof setTimeout> | undefined;
  private readonly timers: Partial<Record<Asked, ReturnType<typeof setTimeout>>> = {};
  /** What was asked and not answered yet. */
  private readonly asking = new Set<Asked>();
  /** Asked for while it was on its way: that answer may have been read too early to show what was just sent. */
  private readonly again = new Set<Asked>();

  /**
   * `ask` makes each request afresh (a new CLI token, the organizations now) and throws when it can't; `synced` and
   * `worked` get the answers, and `failed` why a request or the process itself failed, with what it was to read.
   */
  constructor(
    private readonly fork: () => SyncChild,
    private readonly ask: (what: Asked) => Promise<SyncRequest>,
    private readonly events: {
      synced(result: Synced): void;
      worked(result: Worked): void;
      failed(error: string, what: readonly Asked[]): void;
    },
  ) {}

  get running(): boolean {
    return this.child !== null;
  }

  /** Forks the process; it is asked for everything as soon as it is ready. Starting it again does nothing. */
  start(): void {
    if (this.child) return;
    let child: SyncChild;
    try {
      child = this.fork();
    } catch (err) {
      // Not built, or no process to be had: said once, not tried again until the next start.
      this.events.failed(err instanceof Error ? err.message : String(err), ALL);
      return;
    }
    this.child = child;
    child.on("message", (data) => {
      // A process that was stopped may still answer; its pulls belong to no one now.
      if (this.child !== child) return;
      let reply: SyncReply;
      try {
        reply = syncReplyOf(data);
      } catch (err) {
        // Ours, so this is a bug: said, and the process starts again from its exit.
        this.events.failed(err instanceof Error ? err.message : String(err), ALL);
        child.kill();
        return;
      }
      if (reply.type === "ready") {
        for (const what of ALL) void this.sync(what);
        return;
      }
      const at = new Date();
      if (reply.type === "synced") {
        this.answered("sync");
        this.events.synced({ ...reply, at });
      } else {
        this.answered("work");
        this.events.worked({ ...reply, at });
      }
    });
    child.on("exit", (code) => {
      if (this.child !== child) return;
      this.reset();
      this.events.failed(`The Azure DevOps sync stopped (exit code ${code}); it starts again in a few seconds.`, ALL);
      this.restart = setTimeout(() => this.start(), RESTART_AFTER);
    });
  }

  /** Asks for it now, or once more after the answer on its way. */
  async sync(what: Asked): Promise<void> {
    const child = this.child;
    if (!child) return;
    if (this.asking.has(what)) return void this.again.add(what);
    this.asking.add(what);
    clearTimeout(this.timers[what]);
    try {
      const req = await this.ask(what);
      if (this.child === child) child.postMessage(req);
    } catch (err) {
      // Stopped meanwhile (Sign out): its failure is no one's concern now.
      if (this.child !== child) return;
      this.answered(what);
      this.events.failed(err instanceof Error ? err.message : String(err), [what]);
    }
  }

  /** Stops the process for good, as at Sign out or quit. */
  stop(): void {
    const child = this.child;
    this.reset();
    child?.kill();
  }

  /** The answer, or why there is none, came: it is asked for again in a few minutes, or now if that was asked. */
  private answered(what: Asked): void {
    this.asking.delete(what);
    clearTimeout(this.timers[what]);
    if (this.again.delete(what)) void this.sync(what);
    else this.timers[what] = setTimeout(() => void this.sync(what), SYNC_EVERY);
  }

  private reset(): void {
    this.child = null;
    this.asking.clear();
    this.again.clear();
    clearTimeout(this.restart);
    for (const what of ALL) clearTimeout(this.timers[what]);
  }
}
