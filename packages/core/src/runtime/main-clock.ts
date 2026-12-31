// The time MoonVane's main process has to answer a session: it stands still while no MoonVane is there to answer.

import type { Clock } from "./lifecycle.js";
import { realClock } from "./lifecycle.js";

type Wait = { fn: () => void; ms: number; timer: unknown };

export class MainClock implements Clock {
  private readonly waits = new Set<Wait>();
  private away = false;

  constructor(private readonly clock: Clock = realClock) {}

  now(): number {
    return this.clock.now();
  }

  setTimeout(fn: () => void, ms: number): Wait {
    const wait: Wait = { fn, ms, timer: null };
    this.waits.add(wait);
    if (!this.away) this.runs(wait);
    return wait;
  }

  clearTimeout(handle: unknown): void {
    const wait = handle as Wait;
    this.waits.delete(wait);
    this.clock.clearTimeout(wait.timer);
  }

  /** MoonVane left for a new build. */
  leaves(): void {
    this.away = true;
    for (const { timer } of this.waits) this.clock.clearTimeout(timer);
  }

  /** The new build is here, and has the whole time for each. */
  comes(): void {
    if (!this.away) return;
    this.away = false;
    for (const wait of this.waits) this.runs(wait);
  }

  private runs(wait: Wait): void {
    wait.timer = this.clock.setTimeout(() => {
      this.waits.delete(wait);
      wait.fn();
    }, wait.ms);
  }
}
