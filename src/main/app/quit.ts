// Quit durability and read-only host tracking: keeps active `askHost` utilityProcesses in one registry so app exit
// never orphans Claude CLI children, and coordinates Electron's `before-quit`/`will-quit` sequence so held answers,
// session pool drain, open-sessions.json/settings persistence and session logs finish within bounded timeouts.

import type { HostProcess } from "@moonvane/core/host-ask";

/**
 * Tracks every live `askHost` utilityProcess (handoffs, Ask phase N, PR reads and PR questions) so quitting terminates
 * them all instead of leaving orphaned Claude CLI children behind.
 */
export class HostRegistry {
  private active = new Set<HostProcess>();
  private disposed = false;

  /** Registers `child` until it exits, or kills it at once if the app is already quitting. */
  track<T extends HostProcess>(child: T): T {
    if (this.disposed) {
      child.kill();
      return child;
    }
    this.active.add(child);
    child.once("exit", () => {
      this.active.delete(child);
    });
    return child;
  }

  /** Number of tracked processes that have not exited yet. */
  get size(): number {
    return this.active.size;
  }

  /** Kills every still-running tracked process and rejects any late forks; returns how many were signalled. */
  dispose(): number {
    this.disposed = true;
    const live = [...this.active];
    this.active.clear();
    let killed = 0;
    for (const child of live) {
      if (child.kill()) killed += 1;
    }
    return killed;
  }
}

export type QuitDeps = {
  /** Whether Needs you has held answers waiting to send or an in-flight flush still settling. */
  hasPendingAnswers(): boolean;
  /** Flushes held answers and any settings write they trigger, before stopping sessions. */
  flushAnswers(): Promise<void>;
  /** Marks quitting, freezes open-sessions persistence, clears alerts, stops devOps and kills tracked askHost children. */
  beginShutdown(): void;
  /** Sends stop to every active session and resolves once they have exited. */
  drainSessions(): Promise<void>;
  /** Terminates the shared session pool process once sessions have drained or timed out. */
  disposePool(): void;
  /** Resolves once queued open-sessions.json and settings writes have settled on disk. */
  flushStores(): Promise<void>;
  /** Resolves once session log files have written their final lines. */
  flushLogs(): Promise<void>;
  /** Re-invokes Electron's `app.quit()` on the next turn once an async phase finishes. */
  retriggerQuit(): void;
  /** Unregisters global shortcuts when `will-quit` runs. */
  unregisterShortcuts(): void;
  /** Bound for waiting on graceful session drain before force-disposing the pool. */
  drainTimeoutMs: number;
  /** Bound for waiting on open-sessions.json and settings writes to land. */
  storeTimeoutMs: number;
  /** Bound for waiting on session log flushes after pool disposal. */
  logTimeoutMs: number;
};

type QuitState = "idle" | "flushing" | "draining" | "done";

/** Invokes `work` immediately, catching synchronous throws into a rejected promise. */
function settle(work: () => Promise<unknown>): Promise<unknown> {
  try {
    return work();
  } catch (err) {
    return Promise.reject(err);
  }
}

/** Resolves once `work` settles or `ms` elapses, clearing its timer when `work` finishes first. */
function bounded(work: () => Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, ms);
    void settle(work).then(done, done);
  });
}

/** The question closing the window asks when quitting would stop `busy` sessions in their work; its first button quits. */
export function quitQuestion(busy: number) {
  return {
    type: "question" as const,
    message: busy === 1 ? "Quit while a session is busy?" : `Quit while ${busy} sessions are busy?`,
    detail: `${busy === 1 ? "It is" : "They are"} working or waiting for your answer. Quitting stops ${busy === 1 ? "it" : "them"}, and what is open comes back the next time you start MoonVane.`,
    buttons: ["Quit", "Cancel"],
    defaultId: 0,
    cancelId: 1,
  };
}

/** Quits for a closed window: at once when no session is busy, otherwise only when `ask` comes back with Quit. */
export async function quitFromClose(deps: {
  busySessions: () => number;
  ask: (question: ReturnType<typeof quitQuestion>) => Promise<{ response: number }>;
  quit: () => void;
}): Promise<void> {
  const busy = deps.busySessions();
  if (busy > 0 && (await deps.ask(quitQuestion(busy))).response !== 0) return;
  deps.quit();
}

/**
 * Coordinates Electron's `before-quit` and `will-quit` handlers so double-⌘Q never bypasses an in-flight outbox flush,
 * active sessions drain cleanly before the pool is killed, and pending workspace/settings/log writes land within
 * bounded timeouts.
 */
export class QuitSequence {
  private state: QuitState = "idle";
  private willQuitWaiting = false;

  constructor(private readonly deps: QuitDeps) {}

  onBeforeQuit(event: { preventDefault(): void }): void {
    if (this.state === "done") return;
    if (this.state === "flushing" || this.state === "draining") {
      event.preventDefault();
      return;
    }
    if (this.deps.hasPendingAnswers()) {
      event.preventDefault();
      this.state = "flushing";
      const finish = () => {
        this.state = "idle";
        this.deps.retriggerQuit();
      };
      void settle(() => this.deps.flushAnswers()).then(finish, finish);
      return;
    }
    this.startDrain();
  }

  onWillQuit(event: { preventDefault(): void }): void {
    this.deps.unregisterShortcuts();
    if (this.state === "done") return;
    event.preventDefault();
    this.willQuitWaiting = true;
    if (this.state === "idle") this.startDrain();
  }

  private startDrain(): void {
    this.state = "draining";
    this.deps.beginShutdown();
    void this.runDrain();
  }

  private async runDrain(): Promise<void> {
    // Store writes were frozen by beginShutdown(), so they can finish in parallel while sessions drain.
    const storeFlush = bounded(() => this.deps.flushStores(), this.deps.storeTimeoutMs);
    await bounded(() => this.deps.drainSessions(), this.deps.drainTimeoutMs);
    this.deps.disposePool();
    await storeFlush;
    await bounded(() => this.deps.flushLogs(), this.deps.logTimeoutMs);
    this.state = "done";
    if (this.willQuitWaiting) {
      this.willQuitWaiting = false;
      this.deps.retriggerQuit();
    }
  }
}
