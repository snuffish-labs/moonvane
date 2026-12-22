// The Azure DevOps sync process as main runs it (plan M3, R2; decision 0007): forked once signed in, asked for a sync
// every few minutes, and started again if it dies. No Electron import: main passes `utilityProcess.fork` in, and
// tests a fake process.

import type { Pull, SyncReply, SyncRequest } from "./protocol.js";

/** The part of Electron's `UtilityProcess` this uses. */
export type SyncChild = {
  postMessage(msg: SyncRequest): void;
  on(event: "message", fn: (data: unknown) => void): unknown;
  on(event: "exit", fn: (code: number) => void): unknown;
  kill(): boolean;
};

export type Synced = Extract<SyncReply, { type: "synced" }> & { at: Date };

/** How often a sync runs, and how long a dead process waits before it starts again. */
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
  }
  throw new Error(`The Azure DevOps sync sent ${JSON.stringify(data)}`);
}

export class DevOpsSync {
  private child: SyncChild | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private asking = false;
  /** Asked for while one was on its way, which may have read too early to show what was just sent. */
  private again = false;

  /**
   * `ask` makes each request afresh (a new CLI token, the organizations now) and throws when it can't; `synced` gets
   * each answer, and `failed` why a sync or the process itself failed.
   */
  constructor(
    private readonly fork: () => SyncChild,
    private readonly ask: () => Promise<SyncRequest>,
    private readonly events: { synced(result: Synced): void; failed(error: string): void },
  ) {}

  get running(): boolean {
    return this.child !== null;
  }

  /** Forks the process; it syncs as soon as it is ready. Starting it again does nothing. */
  start(): void {
    if (this.child) return;
    let child: SyncChild;
    try {
      child = this.fork();
    } catch (err) {
      // Not built, or no process to be had: said once, not tried again until the next start.
      this.events.failed(err instanceof Error ? err.message : String(err));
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
        this.events.failed(err instanceof Error ? err.message : String(err));
        child.kill();
        return;
      }
      if (reply.type === "ready") void this.sync();
      else {
        this.asking = false;
        this.events.synced({ ...reply, at: new Date() });
        if (this.again) void this.sync();
        else this.later(() => void this.sync(), SYNC_EVERY);
      }
    });
    child.on("exit", (code) => {
      if (this.child !== child) return;
      this.child = null;
      this.asking = false;
      this.events.failed(`The Azure DevOps sync stopped (exit code ${code}); it starts again in a few seconds.`);
      this.later(() => this.start(), RESTART_AFTER);
    });
  }

  /** Syncs now, or once more after the one on its way. */
  async sync(): Promise<void> {
    const child = this.child;
    if (!child) return;
    this.again = this.asking;
    if (this.asking) return;
    this.asking = true;
    if (this.timer) clearTimeout(this.timer);
    try {
      const req = await this.ask();
      if (this.child === child) child.postMessage(req);
    } catch (err) {
      // Stopped meanwhile (Sign out): its failure is no one's concern now.
      if (this.child !== child) return;
      this.asking = false;
      this.events.failed(err instanceof Error ? err.message : String(err));
      this.later(() => void this.sync(), SYNC_EVERY);
    }
  }

  /** Stops the process for good, as at Sign out or quit. */
  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const child = this.child;
    this.child = null;
    this.asking = false;
    child?.kill();
  }

  private later(fn: () => void, ms: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(fn, ms);
  }
}
