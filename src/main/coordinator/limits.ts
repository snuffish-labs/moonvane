// What a coordinator's sessions are held to (decision 0087): the numbers in Settings, how full the plan's 5-hour window
// is and what each coordinator spent today, as sessions' hosts report it, and your raise for today. All but the numbers
// is kept in the profile's `coordinator-limits.json`, so a relaunch goes on where the last one was. No Electron import,
// so tests drive it.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { isObject } from "@moonvane/core/json-file";
import { isRateLimit, type RateLimit } from "@moonvane/core/protocol";
import { canRaise, type Limits } from "../../shared/limits.js";
import { planReading, usedOf } from "../../shared/plan-window.js";
import { dayOf } from "../sessions/spend.js";

const WINDOW = "five_hour";
/** How often the clock is looked at while a reset or midnight changes something: a timer that long stands still in sleep. */
const LOOK_MS = 60_000;

type Kept = {
  reading: RateLimit | null;
  raisedAt: number | null;
  /** What each coordinator spent with its sessions on `day`, in dollars at API prices, by its link. */
  spent: { day: string; by: Record<string, number> };
};

const NOTHING: Kept = { reading: null, raisedAt: null, spent: { day: "", by: {} } };

function isSpent(value: unknown): value is Kept["spent"] {
  if (!isObject(value) || typeof value.day !== "string" || !isObject(value.by)) return false;
  return Object.values(value.by).every((usd) => typeof usd === "number" && Number.isFinite(usd));
}

type LimitsDeps = {
  file: string;
  /** The numbers as Settings has them now. */
  settings: () => Pick<Limits, "sessions" | "turns" | "dollars" | "share">;
  /** They read differently than they did. */
  changed: (now: Limits, before: Limits) => void;
  /** The file couldn't be written. */
  failed: (err: unknown) => void;
};

export class CoordinatorLimits {
  #deps: LimitsDeps;
  #kept: Kept = NOTHING;
  /** As they were told last; null until the file was read. */
  #told: Limits | null = null;
  #timer: NodeJS.Timeout | undefined;
  #forgotAt = 0;

  constructor(deps: LimitsDeps) {
    this.#deps = deps;
  }

  /** Throws when the file can't be read; the next reading, turn's cost or raise replaces it. */
  load(): void {
    this.#told = this.now();
    if (!existsSync(this.#deps.file)) return;
    const data: unknown = JSON.parse(readFileSync(this.#deps.file, "utf8"));
    // One written before the dollars were counted has none.
    const { reading, raisedAt, spent = NOTHING.spent } = isObject(data) ? data : {};
    if (
      (reading !== null && !isRateLimit(reading)) ||
      (raisedAt !== null && typeof raisedAt !== "number") ||
      !isSpent(spent)
    )
      throw new Error(`${this.#deps.file} holds no reading, raise and dollars`);
    this.#kept = { reading, raisedAt, spent };
    // What was so at the last launch is no news.
    this.#told = this.now();
    this.#watch(this.#told);
  }

  now(): Limits {
    const { dollars, share, ...counts } = this.#deps.settings();
    const { reading: kept, raisedAt, spent } = this.#kept;
    const at = Date.now();
    const reading = planReading([{ rateLimits: kept ? [kept] : [] }], WINDOW, at);
    const used = reading ? usedOf(reading) : 0;
    // One that doesn't say when it resets would hold them back for good.
    const window = reading?.resetsAt != null && used >= share ? { used, resetsAt: reading.resetsAt * 1000 } : null;
    const today = raisedAt !== null && dayOf(raisedAt) === dayOf(at);
    const up = Object.entries(spent.day === dayOf(at) ? spent.by : {}).filter(([, usd]) => usd >= dollars);
    // In whole dollars, so that not each turn is a change to tell the window of.
    const spentUp = Object.fromEntries(up.map(([link, usd]) => [link, Math.floor(usd)]));
    return { ...counts, dollars, spentUp, share, raisedAt: today ? raisedAt : null, window };
  }

  /** The readings the host of a session reports whose process started at `startedAt`. */
  heard(rateLimits: readonly RateLimit[], startedAt: number): void {
    // It goes on with the account from before you signed in to another.
    if (startedAt < this.#forgotAt) return;
    const { reading } = this.#kept;
    const latest = planReading([{ rateLimits: [...(reading ? [reading] : []), ...rateLimits] }], WINDOW, Date.now());
    if (latest === null || latest === reading) return;
    this.#keep({ ...this.#kept, reading: latest });
  }

  /** A turn of the coordinator with this `link`, or of a session of its, cost `usd`. */
  spent(link: string, usd: number): void {
    const day = dayOf(Date.now());
    const by = this.#kept.spent.day === day ? this.#kept.spent.by : {};
    this.#keep({ ...this.#kept, spent: { day, by: { ...by, [link]: (by[link] ?? 0) + usd } } });
  }

  /** You signed in to Claude with another account, whose windows are its own. */
  forget(): void {
    this.#forgotAt = Date.now();
    this.#keep({ ...this.#kept, reading: null });
  }

  /** You let new sessions start up to `RAISED_SHARE` until midnight. Throws when that lets none start. */
  raise(): void {
    if (!canRaise(this.now())) throw new Error("There is nothing to raise now.");
    this.#keep({ ...this.#kept, raisedAt: Date.now() });
  }

  /** Tells when they read differently: after a change in Settings, a reading or a raise, and as time goes by. */
  look(): void {
    const [now, before] = [this.now(), this.#told];
    this.#told = now;
    this.#watch(now);
    if (before && JSON.stringify(now) !== JSON.stringify(before)) this.#deps.changed(now, before);
  }

  #keep(kept: Kept): void {
    this.#kept = kept;
    try {
      // In one rename, so a crash leaves the old file.
      const tmp = `${this.#deps.file}.tmp`;
      writeFileSync(tmp, `${JSON.stringify(kept, null, 2)}\n`);
      renameSync(tmp, this.#deps.file);
    } catch (err) {
      this.#deps.failed(err);
    }
    this.look();
  }

  #watch({ window, raisedAt, spentUp }: Limits): void {
    clearTimeout(this.#timer);
    if (window === null && raisedAt === null && Object.keys(spentUp).length === 0) return;
    const left = window === null ? LOOK_MS : window.resetsAt - Date.now();
    this.#timer = setTimeout(() => this.look(), Math.min(Math.max(left, 0), LOOK_MS));
  }
}
