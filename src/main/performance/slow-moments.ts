// Notices when main stood still (plan PM2): everything of MoonVane then waits, its windows too. No Electron import.

import type { SlowMoment } from "../../shared/performance.js";

/** How often it looks. A moment is told up to this much too short, since it began somewhere between two looks. */
const EVERY_MS = 100;
/** Shorter than this nobody feels as standing still. */
export const FELT_MS = 250;
/** A call this short can't be what main stood still for. */
const LONG_CALL_MS = 50;

export class MainWatch {
  private last = performance.now();
  private used = process.threadCpuUsage();
  private longest: { name: string; ms: number } | null = null;
  private asleep = false;

  constructor(
    private readonly deps: {
      onSlow: (moment: SlowMoment) => void;
      /** Whether a window of MoonVane's has the keyboard. */
      inFront: () => boolean;
    },
  ) {}

  /** What the launch itself takes isn't told: MoonVane isn't in use yet. */
  start(): void {
    this.begin();
    setInterval(() => this.look(), EVERY_MS).unref();
  }

  /** Runs what a page asked of main. If main stands still for it, that says what it was. */
  during<T>(name: string, run: () => T): T {
    const from = performance.now();
    try {
      return run();
    } finally {
      const ms = performance.now() - from;
      if (ms >= LONG_CALL_MS && ms > (this.longest?.ms ?? 0)) this.longest = { name, ms };
    }
  }

  /** A Mac's clock runs on while it sleeps, so the time until it woke up looks like one long moment. */
  sleeps(asleep: boolean): void {
    this.asleep = asleep;
    this.begin();
  }

  private look(): void {
    if (this.asleep) return;
    const now = performance.now();
    const used = process.threadCpuUsage(this.used);
    const ms = now - this.last - EVERY_MS;
    const busyMs = (used.user + used.system) / 1000;
    // A system that saves power lets an app in the background wait for its turn, and then nothing stood still. On a busy
    // computer main gets far less than a whole core for its work.
    if (ms >= FELT_MS && (busyMs >= ms / 5 || this.deps.inFront())) {
      this.deps.onSlow({
        ...{ at: Date.now() - ms, where: "main", ms: Math.round(ms), busyMs: Math.round(busyMs) },
        doing: this.longest?.name ?? null,
      });
    }
    this.begin();
  }

  private begin(): void {
    this.last = performance.now();
    this.used = process.threadCpuUsage();
    this.longest = null;
  }
}

/** What the window said of a slow moment of its own; null when it isn't that. */
export function slowMomentOf(ms: unknown, busyMs: unknown, doing: unknown): SlowMoment | null {
  const isTime = (value: unknown): value is number => typeof value === "number" && value >= 0 && value < 86_400_000;
  if (!isTime(ms) || !isTime(busyMs) || !(doing === null || typeof doing === "string")) return null;
  return {
    ...{ at: Date.now() - ms, where: "window", ms: Math.round(ms), busyMs: Math.round(busyMs) },
    doing: doing?.slice(0, 200) ?? null,
  };
}
