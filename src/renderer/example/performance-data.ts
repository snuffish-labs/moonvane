// A day of four sessions and MoonVane itself for the boards of Performance (PM-lanes, PM-foot), and the last hour of it.
// The day began at 07:35 and it is 14:31: the first session runs its tests, and at 14:02 the window stood still.

import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { Lane, Timeline, UsedBy } from "../../shared/performance.js";

const MINUTE = 60_000;
const STEPS = 140;

/** By turns a little over and under, so that a lane looks as one does. The same each time. */
const wobble = (i: number) => 1 + 0.12 * Math.sin(i * 1.7) * Math.cos(i * 0.6);

/** Bursts of `cpu` from one share of the time to another, over a quiet level. */
function lane(
  quiet: number,
  mb: number,
  ...bursts: (readonly [from: number, to: number, cpu: number, mb?: number])[]
): Lane {
  return Array.from({ length: STEPS }, (_, i) => {
    const share = i / (STEPS - 1);
    const burst = bursts.find(([from, to]) => share >= from && share <= to);
    return { cpu: (burst?.[2] ?? quiet) * wobble(i), mb: burst?.[3] ?? mb };
  });
}

const SLOW = 0.93;

export function performanceDay(now: number): {
  day: Timeline;
  hour: Timeline;
  usedNow: UsedBy;
  sessions: SessionInfo[];
} {
  const step = 3 * MINUTE;
  const from = now - STEPS * step;
  const slowAt = from + Math.round(SLOW * (STEPS - 1)) * step + MINUTE;
  const window = lane(0.04, 268, [SLOW - 0.004, SLOW + 0.004, 0.88, 301]);
  const day: Timeline = {
    ...{ from, step, steps: STEPS },
    sessions: {
      cart: lane(0.22, 431, [0.18, 0.24, 1.5, 1600], [0.5, 0.58, 1.3, 1500], [0.965, 1, 1.87, 1900]),
      search: lane(0.03, 404, [0.53, 0.62, 1.1], [0.7, 0.78, 0.4]),
      sheet: lane(0.008, 398, [0.3, 0.38, 0.45]),
      docs: lane(0.004, 377, [0.05, 0.12, 0.7]),
    },
    parts: {
      window,
      main: lane(0.02, 168, [0.56, 0.57, 0.6]),
      sessions: lane(0.02, 121),
      graphics: lane(0.01, 96, [SLOW - 0.004, SLOW + 0.004, 0.12, 99]),
    },
    processes: {
      cart: {
        "Claude Code": lane(0.12, 412),
        vitest: lane(0, 0, [0.18, 0.24, 1.4, 1190], [0.5, 0.58, 1.2, 1090], [0.965, 1, 1.78, 1490]).map((its) =>
          its?.cpu ? its : null,
        ),
      },
      search: { "Claude Code": lane(0.03, 404, [0.53, 0.62, 1.1], [0.7, 0.78, 0.4]) },
    },
    slow: [
      { at: from + 0.567 * STEPS * step, where: "main", ms: 310, busyMs: 290, doing: "history:search" },
      {
        ...{ at: slowAt, where: "window", ms: 640, busyMs: 590 },
        doing: "view session, after a key or a press, style and layout 210 ms",
      },
    ],
  };
  const last = (lanes: Record<string, Lane>) =>
    Object.fromEntries(Object.entries(lanes).flatMap(([name, its]) => (its.at(-1) ? [[name, its.at(-1)]] : [])));
  const usedNow = {
    ...{ parts: last(day.parts), sessions: last(day.sessions) },
    processes: Object.entries(day.processes).flatMap(([of, names]) =>
      Object.entries(last(names)).map(([name, its]) => ({ of, name, ...its })),
    ),
  } as UsedBy;
  // The day's last twenty steps are its last hour.
  const steps = 20;
  const tail = (lanes: Record<string, Lane>) =>
    Object.fromEntries(Object.entries(lanes).map(([name, its]) => [name, its.slice(-steps)]));
  const hour: Timeline = {
    ...{ ...day, steps, from: now - steps * step, parts: tail(day.parts), sessions: tail(day.sessions) },
    ...{ processes: {}, slow: day.slow.slice(-1) },
  };
  const sessions = (
    [
      ["cart", "Cart total rounding", "/Users/me/work/shop-web"],
      ["sheet", "Fix sheet height", "/Users/me/Projects/visual-companion"],
      ["search", "Search filters", "/Users/me/work/shop-web"],
      ["docs", "Docs screenshots", "/Users/me/Projects/moonvane"],
    ] as const
  ).map(
    ([link, title, cwd], i): SessionInfo => ({
      ...{ id: String(i + 1), link, title, cwd, state: "running", startedAt: from },
    }),
  );
  return { day, hour, usedNow, sessions };
}
