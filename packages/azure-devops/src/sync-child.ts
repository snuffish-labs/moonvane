// The Azure DevOps sync process as main runs it (plan M3, R2; decision 0007): forked once signed in, asked for the
// pull requests, your work items, your discussions and your failed builds every few minutes, each on a timer of its own, and started again if it dies.
// No Electron import: main passes `utilityProcess.fork` in, and tests a fake process.

import type { Discussion, FailedBuild, Pull, SyncReply, SyncRequest, SyncStep, WorkItemRow } from "./protocol.js";

/** The part of Electron's `UtilityProcess` this uses. */
export type SyncChild = {
  postMessage(msg: SyncRequest): void;
  on(event: "message", fn: (data: unknown) => void): unknown;
  on(event: "exit", fn: (code: number) => void): unknown;
  kill(): boolean;
};

export type Synced = Extract<SyncReply, { type: "synced" }> & { at: Date };
/** `next` is when they are read again. */
export type Worked = Extract<SyncReply, { type: "worked" }> & { at: Date; next: Date };
export type Discussed = Extract<SyncReply, { type: "discussed" }> & { at: Date; next: Date };
export type Built = Extract<SyncReply, { type: "built" }> & { at: Date; next: Date };

/** What a request asks for: the pull requests, your work items, your discussions, or your failed builds. */
export type Asked = SyncRequest["type"];
const ALL: readonly Asked[] = ["sync", "work", "discussions", "builds"];

/** How often each is asked for, and how long a dead process waits before it starts again. */
export const SYNC_EVERY = 5 * 60_000;
const RESTART_AFTER = 10_000;
/** The soonest a failed read is tried again, however short a wait Azure DevOps asks for. */
const RETRY_AFTER = 30_000;

function progressOf({ found, all, read }: Record<string, unknown>): SyncReply {
  if (typeof found !== "number" || typeof read !== "number") throw new Error("The Azure DevOps sync sent no counts");
  return { type: "progress", found, all: all === true, read };
}

function readOf({ type, items, failures, answered, wait }: Record<string, unknown>): SyncReply | null {
  if (!Array.isArray(items) || !Array.isArray(failures) || typeof wait !== "number") return null;
  const read = { failures: failures as Worked["failures"], answered: answered === true, wait };
  if (type === "worked") return { type, items: items as WorkItemRow[], ...read };
  return type === "built"
    ? { type, items: items as FailedBuild[], ...read }
    : { type: "discussed", items: items as Discussion[], ...read };
}

/** A reply from the sync process, checked where it enters main. Only shapes are checked: the process is ours. */
export function syncReplyOf(data: unknown): SyncReply {
  if (typeof data === "object" && data !== null) {
    const msg = data as Record<string, unknown>;
    if (msg.type === "ready") return { type: "ready" };
    if (msg.type === "progress") return progressOf(msg);
    if (
      msg.type === "synced" &&
      Array.isArray(msg.pulls) &&
      Array.isArray(msg.failures) &&
      Array.isArray(msg.trace) &&
      typeof msg.wait === "number"
    ) {
      return {
        type: "synced",
        pulls: msg.pulls as Pull[],
        answered: msg.answered === true,
        failures: msg.failures as Synced["failures"],
        trace: msg.trace as string[],
        wait: msg.wait,
      };
    }
    if (msg.type === "worked" || msg.type === "discussed" || msg.type === "built") {
      const read = readOf(msg);
      if (read) return read;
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
  /** Azure DevOps asked to be left alone until then, as a time in milliseconds. */
  private heldUntil = 0;
  /** Asked for while it was on its way: that answer may have been read too early to show what was just sent. */
  private readonly again = new Set<Asked>();

  /**
   * `ask` makes each request afresh (a new CLI token, the organizations now) and throws when it can't; `synced`,
   * `worked`, `discussed` and `built` get the answers, and `failed` why a request or the process itself failed, with what it was to read
   * and when it is read again: null when it isn't. `progress` hears how far a
   * sync of the pull requests is.
   */
  constructor(
    private readonly fork: () => SyncChild,
    private readonly ask: (what: Asked) => Promise<SyncRequest>,
    private readonly events: {
      synced(result: Synced): void;
      worked(result: Worked): void;
      discussed(result: Discussed): void;
      built(result: Built): void;
      progress(step: SyncStep): void;
      failed(error: string, what: readonly Asked[], next: Date | null): void;
    },
  ) {}

  get running(): boolean {
    return this.child !== null;
  }

  /** Forks the process; it is asked for everything as soon as it is ready. Starting it again does nothing. */
  start(): void {
    if (this.child) return;
    // Another sign-in, or your Try again: the wait asked of the reads before isn't theirs.
    this.heldUntil = 0;
    this.open();
  }

  private open(): void {
    if (this.child) return;
    let child: SyncChild;
    try {
      child = this.fork();
    } catch (err) {
      // Not built, or no process to be had: said once, not tried again until the next start.
      this.events.failed(err instanceof Error ? err.message : String(err), ALL, null);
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
        this.events.failed(err instanceof Error ? err.message : String(err), ALL, null);
        child.kill();
        return;
      }
      if (reply.type === "ready") {
        for (const what of ALL) this.due(what);
        return;
      }
      this.tell(reply);
    });
    child.on("exit", (code) => {
      if (this.child !== child) return;
      this.reset();
      this.events.failed(
        `The Azure DevOps sync stopped (exit code ${code}); it starts again in a few seconds.`,
        ALL,
        new Date(Math.max(Date.now() + RESTART_AFTER, this.heldUntil)),
      );
      this.restart = setTimeout(() => this.open(), RESTART_AFTER);
    });
  }

  /** Passes an answer on, and asks for its kind again later. */
  private tell(reply: Exclude<SyncReply, { type: "ready" }>): void {
    if (reply.type === "progress") {
      const { found, all, read } = reply;
      this.events.progress({ found, all, read });
      return;
    }
    const at = new Date();
    this.hold(reply.wait);
    if (reply.type === "synced") {
      this.answered("sync", !reply.answered);
      this.events.synced({ ...reply, at });
    } else if (reply.type === "worked") {
      const next = this.answered("work", !reply.answered);
      this.events.worked({ ...reply, at, next });
    } else if (reply.type === "built") {
      const next = this.answered("builds", !reply.answered);
      this.events.built({ ...reply, at, next });
    } else {
      const next = this.answered("discussions", !reply.answered);
      this.events.discussed({ ...reply, at, next });
    }
  }

  /** Azure DevOps asked to be left alone for `ms`: nothing is asked for on a timer until then. */
  hold(ms: number): void {
    if (ms > 0) this.heldUntil = Math.max(this.heldUntil, Date.now() + ms);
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
      const next = this.answered(what, true);
      // It is asked for again already, as for someone else: that one says whether it can be read.
      if (this.asking.has(what)) return;
      this.events.failed(err instanceof Error ? err.message : String(err), [what], next);
    }
  }

  /** The same for everything but `reading`. */
  syncAll(reading: Asked | null): void {
    for (const what of ALL) if (what !== reading) void this.sync(what);
  }

  /** Stops the process for good, as at Sign out or quit. */
  stop(): void {
    const child = this.child;
    this.reset();
    child?.kill();
  }

  /**
   * The answer, or why there is none, came: it is asked for again in a few minutes, or once Azure DevOps takes requests
   * again. When nothing could be read, that is even if it is sooner, and at once if it was asked for meanwhile. Returns
   * when.
   */
  private answered(what: Asked, failed: boolean): Date {
    this.asking.delete(what);
    const held = this.heldUntil - Date.now();
    if (this.again.delete(what)) {
      if (held > 0) return this.later(what, held);
      void this.sync(what);
      return new Date();
    }
    return this.later(what, failed && held > 0 ? Math.max(RETRY_AFTER, held) : Math.max(SYNC_EVERY, held));
  }

  private later(what: Asked, ms: number): Date {
    clearTimeout(this.timers[what]);
    this.timers[what] = setTimeout(() => this.due(what), ms);
    return new Date(Date.now() + ms);
  }

  /** It is time to ask for it, unless Azure DevOps has asked for a wait meanwhile, of the other kind or before a restart. */
  private due(what: Asked): void {
    const held = this.heldUntil - Date.now();
    if (held > 0) this.later(what, held);
    else void this.sync(what);
  }

  private reset(): void {
    this.child = null;
    this.asking.clear();
    this.again.clear();
    clearTimeout(this.restart);
    for (const what of ALL) clearTimeout(this.timers[what]);
  }
}
