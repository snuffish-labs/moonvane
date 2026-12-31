// Moves each session that still runs in the build you left to this one, once it has nothing left to do there: no turn,
// nothing it started that ends by itself, nothing that waits for you. No Electron import.

import { SETTLE_MS } from "../app/quit-ask.js";

export type MovesDeps = {
  /** The sessions that still run in the build you left. */
  left(): readonly string[];
  /** Whether a session has something to do, or waits for you. */
  busy(id: string): boolean;
  /** Resolves once the session runs in this build. `now`: also one that has something to do, which stops. */
  move(id: string, now: boolean): Promise<void>;
  onError(id: string, err: unknown): void;
};

export class Moves {
  /** When each session that has nothing to do moves. */
  private readonly idle = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private moving = false;
  /** Those you asked for at once that have yet to be tried. */
  private readonly hurried = new Set<string>();
  /** Told once each of those was. */
  private tried: (() => void)[] = [];
  /** The one under way, if any. */
  private underWay: Promise<void> = Promise.resolve();
  private stopped = false;

  constructor(private readonly deps: MovesDeps) {}

  /**
   * What a session does changed. One moves once it was idle for `settleMs`: its next turn may be about to begin. `id` is
   * the one that `settleMs` is for.
   */
  look(id?: string, settleMs = SETTLE_MS): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const all = this.stopped ? [] : this.deps.left();
    this.hurry(all);
    const left = all.filter((id) => !this.deps.busy(id));
    for (const one of this.idle.keys()) if (!left.includes(one)) this.idle.delete(one);
    for (const one of left) {
      const at = Date.now() + (one === id ? settleMs : SETTLE_MS);
      if (one === id || !this.idle.has(one)) this.idle.set(one, Math.max(at, this.idle.get(one) ?? 0));
    }
    const [next] = [...[...this.hurried].map((one) => [one, 0] as const), ...this.idle].sort(([, a], [, b]) => a - b);
    if (!next || this.moving) return;
    this.timer = setTimeout(() => this.move(next[0]), Math.max(0, next[1] - Date.now()));
  }

  /** Tells those who asked for all at once when none of them is left to try. */
  private hurry(all: readonly string[]): void {
    for (const one of this.hurried) if (!all.includes(one)) this.hurried.delete(one);
    if (this.hurried.size === 0 && !this.moving) for (const tell of this.tried.splice(0)) tell();
  }

  /** Moves all of them, also those that have something to do. Resolves once each was tried. */
  now(): Promise<void> {
    for (const id of this.deps.left()) this.hurried.add(id);
    const tried = new Promise<void>((resolve) => this.tried.push(resolve));
    this.look();
    return tried;
  }

  /** MoonVane quits: nothing starts any more. Resolves once the one under way is over. */
  stop(): Promise<void> {
    this.stopped = true;
    this.look();
    return this.underWay;
  }

  /** One at a time: each starts a Claude Code. */
  private move(id: string): void {
    this.moving = true;
    // Tried once, so that one which has to stay isn't stopped over and over.
    const now = this.hurried.delete(id);
    this.idle.delete(id);
    this.underWay = this.deps
      .move(id, now)
      .catch((err: unknown) => this.deps.onError(id, err))
      .finally(() => {
        this.moving = false;
        this.look();
      });
  }
}
