// Keeps the record going (plan PM2), from launch to quit, whether anyone looks at it or not.

import type { Reading, SlowMoment } from "../../shared/performance.js";
import { lineOf, type PerformanceRecord, type RecordLine } from "./record.js";

const EVERY_MS = 30_000;

export class Recorder {
  private moments: SlowMoment[] = [];
  /** Why the last reading failed: the next that fails the same way isn't told again. */
  private failure: string | null = null;
  private running = false;

  constructor(
    private readonly deps: {
      read: () => Promise<Reading>;
      record: PerformanceRecord;
      build: () => Promise<string>;
      inFront: () => boolean;
      /** Hears each line. */
      recorded: (line: RecordLine) => void;
      /** Hears each raw reading with `seconds !== null`, for live runaway detection. */
      onReading?: (reading: Reading) => void;
      failed: (err: unknown) => void;
    },
    private readonly everyMs = EVERY_MS,
  ) {}

  start(): void {
    void this.look();
    setInterval(() => void this.look(), this.everyMs).unref();
  }

  slow(moment: SlowMoment): void {
    this.moments.push(moment);
  }

  private async look(): Promise<void> {
    // A computer that is busy enough can take longer than the time between two.
    if (this.running) return;
    this.running = true;
    try {
      const reading = await this.deps.read();
      const { seconds } = reading;
      // The first has nothing to count from.
      if (seconds !== null) {
        this.deps.onReading?.(reading);
        const moments = this.moments.splice(0);
        const line = lineOf({ ...reading, seconds }, moments, {
          build: await this.deps.build(),
          inFront: this.deps.inFront(),
        });
        // Once it is written, as the view then reads the record again. Also when it can't be, or the window would go on
        // showing the one before as now.
        await this.deps.record.add(line).finally(() => this.deps.recorded(line));
      }
      this.failure = null;
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      if (why !== this.failure) this.deps.failed(err);
      this.failure = why;
    } finally {
      this.running = false;
    }
  }
}
