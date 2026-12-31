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
  /** You asked for all of them at once. */
  private hurries = false;
  private stopped = false;

  constructor(private readonly deps: MovesDeps) {}

  /**
   * What a session does changed. One moves once it was idle for `settleMs`: its next turn may be about to begin. `id` is
   * the one that `settleMs` is for.
   */
  look(id?: string, settleMs = SETTLE_MS): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const left = this.stopped ? [] : this.deps.left().filter((id) => this.hurries || !this.deps.busy(id));
    for (const one of this.idle.keys()) if (!left.includes(one)) this.idle.delete(one);
    for (const one of left) {
      const at = Date.now() + (one === id ? settleMs : SETTLE_MS);
      if (one === id || !this.idle.has(one)) this.idle.set(one, Math.max(at, this.idle.get(one) ?? 0));
    }
    const [next] = [...this.idle].sort(([, a], [, b]) => a - b);
    if (!next || this.moving) return;
    this.timer = setTimeout(() => void this.move(next[0]), this.hurries ? 0 : Math.max(0, next[1] - Date.now()));
  }

  /** Moves all of them, also those that have something to do. */
  now(): void {
    this.hurries = true;
    this.look();
  }

  /** MoonVane quits: nothing starts any more. */
  stop(): void {
    this.stopped = true;
    this.look();
  }

  /** One at a time: each starts a Claude Code. */
  private async move(id: string): Promise<void> {
    this.moving = true;
    await this.deps.move(id, this.hurries).catch((err: unknown) => this.deps.onError(id, err));
    this.moving = false;
    this.look();
  }
}
