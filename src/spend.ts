// What sessions spent each day (plan M2 "Cost and usage" U3b), in dollars at API prices: each session's host reports
// what a turn cost, and main adds it to the day's total in spend.json in the profile, so it outlives the sessions and
// the app. No Electron import, so tests use real files.

import { readFile, rename, writeFile } from "node:fs/promises";

/** One day's spend; `day` is the local date, "2026-12-16". */
export type DaySpend = { day: string; usd: number };

/** How many days the file keeps, and the popover shows. */
const DAYS = 7;

/** The local date of `ms`, as "2026-12-16". */
export function dayOf(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The days with spend from a week before `now` on, newest first. The dates sort as text. */
function lastWeek(totals: Record<string, number>, now: number): DaySpend[] {
  const first = dayOf(now - (DAYS - 1) * 86_400_000);
  return Object.entries(totals)
    .filter(([day]) => day >= first)
    .map(([day, usd]) => ({ day, usd }))
    .sort((a, b) => (a.day < b.day ? 1 : -1));
}

async function readTotals(file: string): Promise<Record<string, number>> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw err;
  }
  const data: unknown = JSON.parse(text);
  const ok =
    typeof data === "object" &&
    data !== null &&
    !Array.isArray(data) &&
    Object.values(data).every((v) => typeof v === "number" && Number.isFinite(v));
  if (!ok) throw new Error(`${file} is not a map of day to dollars`);
  return data as Record<string, number>;
}

/**
 * The spend file: `add` and `days` run one at a time, so two sessions finishing turns together both count. Writes
 * replace the file in one step and keep only the last week.
 */
export function spendFile(file: string) {
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(job: () => Promise<T>): Promise<T> => {
    const run = last.then(job, job);
    last = run.catch(() => undefined);
    return run;
  };
  return {
    add: (usd: number, now: number) =>
      inTurn(async () => {
        const totals = await readTotals(file);
        const day = dayOf(now);
        totals[day] = (totals[day] ?? 0) + usd;
        const kept = Object.fromEntries(lastWeek(totals, now).map((d) => [d.day, d.usd]));
        const tmp = `${file}.tmp`;
        await writeFile(tmp, `${JSON.stringify(kept, null, 2)}\n`);
        await rename(tmp, file);
      }),
    days: (now: number) => inTurn(async () => lastWeek(await readTotals(file), now)),
  };
}
