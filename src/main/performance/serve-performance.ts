// What the window asks of the readings and the record (plan PM4). main.ts gives it Electron's side of it.

import { dirname } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import {
  type ImproveStart,
  type Reading,
  SPANS,
  type Span,
  type Timeline,
  type UsedBy,
} from "../../shared/performance.js";
import { type PerformanceRecord, type RecordLine, usedBy } from "./record.js";
import { HOUR, spanMs, timelineOf } from "./timeline.js";

/** Whose code a session that improves MoonVane works in. */
export const MOONVANE = "snuffish-labs/moonvane";
/** A view that is open asks every other second. After longer it was closed meanwhile, and that isn't "now". */
const STALE_SECONDS = 10;

const isTime = (time: unknown): time is number => typeof time === "number" && Number.isFinite(time);
const isSpan = (span: unknown): span is Span => SPANS.some((one) => one === span);

export function servePerformance(deps: {
  handle: (channel: string, answer: (...args: unknown[]) => unknown) => void;
  /** Sends the last hour to the window. */
  changed: (hour: Timeline) => void;
  read: () => Promise<Reading>;
  record: Pick<PerformanceRecord, "since" | "takeOut">;
  /** The user's checkout of MoonVane among the folders they worked in, which a session can then start in. */
  checkout: () => Promise<string | null>;
}): { recorded: (line: RecordLine) => void } {
  const { handle, changed, read, record, checkout } = deps;
  /** Kept, so that the file of the day isn't read again for each reading. */
  let lastHour: Promise<RecordLine[]> | null = null;
  let asked = false;
  const hour = () => {
    lastHour ??= record.since(HOUR, Date.now());
    // One that failed is read again when it is asked for next.
    lastHour.catch(() => (lastHour = null));
    return lastHour;
  };
  const hourNow = async () => timelineOf(await hour(), Date.now(), HOUR);

  handle("performance:hour", () => {
    asked = true;
    return hourNow();
  });
  handle("performance:timeline", async (span) => {
    if (!isSpan(span)) throw new Error("No such span");
    const now = Date.now();
    const ms = spanMs(span, now);
    return timelineOf(await record.since(ms, now), now, ms);
  });
  handle("performance:now", async (): Promise<UsedBy> => {
    const reading = await read();
    if (reading.seconds !== null && reading.seconds < STALE_SECONDS) return usedBy(reading);
    await wait(1000);
    return usedBy(await read());
  });
  handle("performance:improve", async (from, to): Promise<ImproveStart> => {
    if (!isTime(from) || !isTime(to)) throw new Error("Readings are taken between two times");
    const found = await checkout();
    if (!found)
      throw new Error(
        `None of the folders you have worked in is a checkout of ${MOONVANE}. Clone it, start a session in it once and try again.`,
      );
    const readings = await record.takeOut(from, to, Date.now());
    return { checkout: found, readings, folder: dirname(readings) };
  });

  return {
    recorded: (line) => {
      // Nobody asked yet, and who asks first reads it from the file.
      if (!asked) return;
      const from = Date.now() - HOUR;
      // One read again after a failure may have this line already.
      lastHour = hour().then((lines) => [...lines.filter(({ at }) => at !== line.at && Date.parse(at) >= from), line]);
      hourNow().then(changed, () => (lastHour = null));
    },
  };
}
