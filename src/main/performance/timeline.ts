// The record as the Performance view and the line at the sidebar's foot draw it (plan PM4): a few steps for each lane, not
// the thousands of readings of a week.

import type { Lane, SlowMoment, Span, Timeline, Used } from "../../shared/performance.js";
import type { RecordLine } from "./record.js";

const READING_MS = 30_000;
const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** As many as a lane shows apart. */
const STEPS = 160;

/** How far back a span goes from `now`. */
export function spanMs(span: Span, now: number): number {
  if (span === "10 minutes") return 10 * MINUTE;
  return span === "7 days" ? 7 * DAY : Math.max(now - new Date(now).setHours(0, 0, 0, 0), 10 * MINUTE);
}

const put = (lanes: Record<string, Lane>, name: string, step: number, steps: number, { cpu, mb }: Used) => {
  lanes[name] ??= new Array<Used | null>(steps).fill(null);
  const was = lanes[name][step];
  lanes[name][step] = { cpu: Math.max(cpu, was?.cpu ?? 0), mb: Math.max(mb, was?.mb ?? 0) };
};

/** The processes of one line by whose they are and their name: a test runner has many of one name. */
function byName(line: RecordLine): Map<string, Map<string, Used>> {
  const all = new Map<string, Map<string, Used>>();
  for (const { of, name, cpu, mb } of line.processes) {
    const its = all.get(of) ?? new Map<string, Used>();
    all.set(of, its);
    const was = its.get(name);
    its.set(name, { cpu: cpu + (was?.cpu ?? 0), mb: mb + (was?.mb ?? 0) });
  }
  return all;
}

/**
 * The steps that a line has: each whose middle it covers, so that readings a little over 30 seconds apart leave no step
 * empty between them, or else the one it ends in.
 */
function stepsOf(line: RecordLine, from: number, step: number, steps: number): number[] {
  const end = (Date.parse(line.at) - from) / step;
  const start = end - (line.seconds * 1000) / step;
  const first = Math.ceil(start - 0.5);
  const count = Math.floor(end - 0.5) - first + 1;
  const all = count > 0 ? Array.from({ length: count }, (_, i) => first + i) : [Math.floor(end)];
  return all.map((at) => Math.min(at, steps - 1)).filter((at) => at >= 0);
}

function putLine({ parts, sessions, processes, steps }: Timeline, line: RecordLine, at: number): void {
  for (const [part, used] of Object.entries(line.parts)) put(parts, part, at, steps, used);
  for (const [session, used] of Object.entries(line.sessions)) put(sessions, session, at, steps, used);
  for (const [of, names] of byName(line)) {
    processes[of] ??= {};
    for (const [name, used] of names) put(processes[of], name, at, steps, used);
  }
}

/**
 * `lines`, oldest first, over the last `ms` before `now`, or since the first of them. A step has the most that was used
 * in it, so that a short burst shows in a week too.
 */
export function timelineOf(lines: readonly RecordLine[], now: number, ms: number): Timeline {
  const first = lines[0] ? Date.parse(lines[0].at) - READING_MS : now;
  const from = Math.max(now - ms, Math.min(first, now - 10 * MINUTE));
  const step = Math.ceil(Math.max((now - from) / STEPS, READING_MS) / READING_MS) * READING_MS;
  const steps = Math.ceil((now - from) / step);
  const all: Timeline = { from, step, steps, parts: {}, sessions: {}, processes: {}, slow: [] };
  for (const line of lines) {
    const moments = line.slow.longest.map((moment): SlowMoment => ({ ...moment, at: Date.parse(moment.at) }));
    all.slow.push(...moments.filter(({ at }) => at >= from));
    const its = stepsOf(line, from, step, steps);
    if (its.length === 0) continue;
    // The next reading is on its way, and until then this one says what is used.
    if (line === lines.at(-1) && now - Date.parse(line.at) < 1.5 * READING_MS) its.push(steps - 1);
    for (const at of its) putLine(all, line, at);
  }
  all.slow.sort((a, b) => a.at - b.at);
  return all;
}
