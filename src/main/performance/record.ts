// The record of what MoonVane used (plan PM2): a line for each reading, in a file per day in the profile, so that a slow
// afternoon can be looked at the day after. Its fields are described in docs/reference/profile.md. No Electron import.

import { appendFile, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import type { Reading, SlowMoment, Use, Used, UsedBy } from "../../shared/performance.js";
import { dayOf } from "../sessions/spend.js";

const DAYS = 7;
/** A day takes about 3 MB, and 10 at most. */
const MOST_BYTES = 30_000_000;
/** Of the processes only those that use something to speak of, the busiest first. */
const MOST_PROCESSES = 15;
const SOME_CPU = 0.05;
const SOME_MB = 100;
/** Of the slow moments between two readings, the longest. */
const MOST_MOMENTS = 5;

/** Its sessions are by their links. */
export interface RecordLine extends UsedBy {
  at: string;
  /** MoonVane's version, and its commit where that is known. */
  build: string;
  /** How long the line covers, without the time the computer slept. */
  seconds: number;
  /** Whether a window of MoonVane was in front when it was read: some work goes on only then. */
  inFront: boolean;
  slow: { times: number; longest: (Omit<SlowMoment, "at"> & { at: string })[] };
}

const used = ({ cpu, memory }: Pick<Use, "cpu" | "memory">): Used => ({
  cpu: Math.round((cpu ?? 0) * 1000) / 1000,
  mb: Math.round(memory / 1_000_000),
});

/** Every part, session and process of `reading`, the busiest process first. */
export function usedBy(reading: Reading, isStoppable?: (session: string, pid: number) => boolean): UsedBy {
  const all = [
    ...reading.parts.map((its) => ({ of: its.part as string, isSession: false, processes: its.processes })),
    ...reading.sessions.map((its) => ({ of: its.session, isSession: true, processes: its.processes })),
  ].flatMap(({ of, isSession, processes }) =>
    processes.map((process) => ({
      of,
      name: process.name,
      ...(isStoppable && process.pid > 0 ? { pid: process.pid } : {}),
      ...(isStoppable && isSession && isStoppable(of, process.pid) ? { stoppable: true as const } : {}),
      ...used(process),
    })),
  );
  return {
    parts: Object.fromEntries(reading.parts.map((its) => [its.part, used(its)])),
    sessions: Object.fromEntries(reading.sessions.map((its) => [its.session, used(its)])),
    processes: all.sort((a, b) => b.cpu - a.cpu || b.mb - a.mb),
  };
}

/** The line for `reading`, with the slow moments since the one before. */
export function lineOf(
  reading: Reading & { seconds: number },
  moments: readonly SlowMoment[],
  { build, inFront }: Pick<RecordLine, "build" | "inFront">,
): RecordLine {
  const { processes, ...rest } = usedBy(reading);
  return {
    at: new Date(reading.at).toISOString(),
    build,
    seconds: Math.round(reading.seconds),
    inFront,
    ...rest,
    processes: processes.filter(({ cpu, mb }) => cpu >= SOME_CPU || mb >= SOME_MB).slice(0, MOST_PROCESSES),
    slow: {
      times: moments.length,
      longest: moments
        .toSorted((a, b) => b.ms - a.ms)
        .slice(0, MOST_MOMENTS)
        .map((moment) => ({ ...moment, at: new Date(moment.at).toISOString() })),
    },
  };
}

/** The readings taken out for a session, as many as are kept: a session reads its file when it starts. */
const MOST_OUT = 3;
const LINES_AT_ONCE = 500;
const LINE_BREAK = 10;
function noFile(err: NodeJS.ErrnoException): Buffer {
  if (err.code === "ENOENT") return Buffer.alloc(0);
  throw err;
}

/** Null for a line that a crash cut short, and for the end of a file. */
function lineIn(text: string): RecordLine | null {
  try {
    return JSON.parse(text) as RecordLine;
  } catch {
    return null;
  }
}

export class PerformanceRecord {
  private today = "";

  constructor(readonly folder: string) {}

  async add(line: RecordLine): Promise<void> {
    const day = dayOf(Date.parse(line.at));
    if (day !== this.today) {
      await mkdir(this.folder, { recursive: true });
      await this.clear(day);
      // A crash can have cut the last line short, and this one would go on where it ends.
      const { length, [length - 1]: last } = await readFile(join(this.folder, `${day}.jsonl`)).catch(noFile);
      if (length > 0 && last !== LINE_BREAK) await appendFile(join(this.folder, `${day}.jsonl`), "\n");
      this.today = day;
    }
    await appendFile(join(this.folder, `${day}.jsonl`), `${JSON.stringify(line)}\n`);
  }

  /** The lines of the last `ms` before `now`, oldest first. */
  async since(ms: number, now: number): Promise<RecordLine[]> {
    const from = now - ms;
    const texts = await Promise.all(
      (await this.days())
        .filter((day) => day >= dayOf(from))
        .map((day) => readFile(join(this.folder, `${day}.jsonl`), "utf8")),
    );
    const lines: RecordLine[] = [];
    for (const [i, text] of texts.flatMap((day) => day.split("\n")).entries()) {
      // A week takes a quarter of a second, and main has the window to answer meanwhile.
      if (i % LINES_AT_ONCE === LINES_AT_ONCE - 1) await setImmediate();
      const line = lineIn(text);
      if (line && Date.parse(line.at) >= from) lines.push(line);
    }
    return lines;
  }

  /** Writes the lines between two times to a file of their own beside the record, for a session to read. */
  async takeOut(from: number, to: number, now: number): Promise<string> {
    const lines = (await this.since(now - from, now)).filter(({ at }) => Date.parse(at) <= to);
    if (lines.length === 0) throw new Error("There are no readings of that time.");
    const file = join(this.folder, `readings-${new Date(now).toISOString().replace(/\W/g, "")}.jsonl`);
    await writeFile(file, lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
    const out = (await readdir(this.folder)).filter((one) => one.startsWith("readings-")).sort();
    await Promise.all(out.slice(0, -MOST_OUT).map((one) => rm(join(this.folder, one), { force: true })));
    return file;
  }

  /** The days there is a file for, oldest first. */
  private async days(): Promise<string[]> {
    const files = await readdir(this.folder).catch((err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") return [];
      throw err;
    });
    return files
      .filter((file) => /^\d{4}-\d\d-\d\d\.jsonl$/.test(file))
      .map((file) => file.slice(0, 10))
      .sort();
  }

  /** Before a new day: drops the days past the week, and the oldest while all are too big. */
  private async clear(day: string): Promise<void> {
    const first = dayOf(Date.parse(`${day}T12:00`) - (DAYS - 1) * 86_400_000);
    let bytes = 0;
    for (const kept of (await this.days()).reverse()) {
      const file = join(this.folder, `${kept}.jsonl`);
      bytes += (await stat(file)).size;
      if (kept < first || bytes > MOST_BYTES) await rm(file);
    }
  }
}
