// The sessions that start on a schedule (decision 2434): kept in the profile, encrypted, so that a session can't give
// itself a run nobody asked for, and started here when their time comes. No Electron import.

import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { isObject } from "@moonvane/core/json-file";
import {
  nextOf,
  type Schedule,
  type ScheduleAsk,
  type Schedules,
  type Skipped,
  type When,
} from "../../shared/schedule.js";
import { modelOf, modeOf } from "../app/shell.js";
import { canSeal, readSealed, type SealedFile, writeSealed } from "../settings/sealed-file.js";

/** How often to look whether one is due. A look rather than a timer for each: a timer stops while the computer sleeps. */
export const LOOK_EVERY_MS = 20_000;

export type SchedulerDeps = SealedFile & {
  /**
   * Starts a session for it, and resolves with how many runs before it went to History. The session is listed by then, and
   * says itself why it doesn't run.
   */
  start: (schedule: Schedule) => Promise<number>;
  /** What the run before does while it isn't over; null once it is. */
  goes: (id: string) => "works" | "waits" | null;
  /** When the plan's usage limit resets, in ms since the epoch; null while it isn't full. */
  fullUntil: () => number | null;
  onChange: () => void;
  onError: (what: string, detail: string, err: unknown) => void;
};

const said = (err: unknown): string => (err instanceof Error ? err.message : String(err));

const isDay = (day: unknown) => Number.isInteger(day) && Number(day) >= 0 && Number(day) <= 6;

function whenOf(value: unknown): When {
  const { at, days, time } = isObject(value) ? value : {};
  if (typeof at === "number" && Number.isFinite(at)) return { at };
  if (!Array.isArray(days) || days.length === 0 || !days.every(isDay))
    throw new Error("A schedule has a time, or days of the week.");
  if (typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    throw new Error("A schedule's time is one of the day's, such as 08:00.");
  return { days, time };
}

/** What the window asks for, or the file has, checked as it comes in. */
export function askOf(value: unknown): ScheduleAsk {
  const { message, folder, folders, mode, model, worktree, when } = isObject(value) ? value : {};
  if (typeof message !== "string" || message.trim() === "") throw new Error("A schedule needs a message for Claude.");
  if (typeof folder !== "string") throw new Error("A schedule needs a folder.");
  if (!Array.isArray(folders) || !folders.every((one) => typeof one === "string"))
    throw new Error("A schedule's other folders are a list.");
  if (typeof worktree !== "boolean") throw new Error("A schedule says whether it starts in a worktree.");
  return { message, folder, folders, mode: modeOf(mode), model: modelOf(model), worktree, when: whenOf(when) };
}

function skippedOf(value: unknown): Pick<Schedule, "skipped"> {
  if (value === undefined) return {};
  const { at, waited } = isObject(value) ? value : {};
  if (typeof at !== "number" || typeof waited !== "boolean") throw new Error("One of them skipped something else.");
  return { skipped: { at, waited } };
}

function earlierOf(value: unknown): Pick<Schedule, "earlier"> {
  if (value === undefined) return {};
  if (typeof value !== "number") throw new Error("One of them has something else for its earlier runs.");
  return { earlier: value };
}

function keptOf(value: unknown): Schedule {
  const ask = askOf(value);
  const { id, next, error, ...rest } = isObject(value) ? value : {};
  if (typeof id !== "string" || (next !== null && typeof next !== "number") || ask.mode === null)
    throw new Error("One of them isn't a schedule.");
  const skipped = skippedOf(rest.skipped);
  // One for a single time is taken off once it has started, so this one was cut off before that.
  const cut = next === null && !skipped.skipped ? "MoonVane closed while it was starting." : undefined;
  const why = typeof error === "string" ? error : cut;
  return {
    ...ask,
    mode: ask.mode,
    id,
    next,
    ...(why !== undefined && { error: why }),
    ...skipped,
    ...earlierOf(rest.earlier),
  };
}

export class Scheduler {
  #list: Schedule[] = [];
  /** Whether the file may be replaced: not where it isn't safe, nor when what it holds couldn't be read. */
  #keeps = false;
  #starting = new Set<string>();
  /** `limitOpens` as the window was told it last. */
  #told: number | null = null;
  /** One write at a time, so that the newest list is the one that stays. */
  #saving: Promise<void> = Promise.resolve();

  constructor(private readonly deps: SchedulerDeps) {}

  /** Reads what earlier runs kept. Nothing runs when that fails. */
  async load(): Promise<void> {
    try {
      if (!(await canSeal(this.deps))) {
        if (existsSync(this.deps.file)) throw new Error("The keychain didn't open. Open it, and start MoonVane again.");
        return;
      }
      const kept = (await readSealed(this.deps, "schedules")) ?? [];
      if (!Array.isArray(kept)) throw new Error("It isn't a list of schedules.");
      this.#list = kept.map(keptOf);
      this.#keeps = true;
    } catch (err) {
      this.deps.onError(
        "MoonVane can't read your scheduled sessions",
        `None of them runs. ${said(err)} To start over, delete ${this.deps.file}.`,
        err,
      );
    }
  }

  all(): Schedules {
    const limitOpens = this.deps.fullUntil();
    return {
      list: this.#list,
      ...(!this.#keeps && { untilQuit: true }),
      ...(limitOpens !== null && { limitOpens }),
    };
  }

  async add(ask: ScheduleAsk & { mode: Schedule["mode"] }): Promise<void> {
    const next = nextOf(ask.when, Date.now());
    if (next === null) throw new Error("That time has passed. Pick a later one.");
    await this.#set([...this.#list, { ...ask, id: randomUUID(), next }]);
  }

  async remove(id: string): Promise<void> {
    this.#find(id);
    await this.#set(this.#list.filter((one) => one.id !== id));
  }

  /** Starts it now, whenever it is due. */
  async run(id: string): Promise<void> {
    const schedule = this.#find(id);
    if (this.#isBusy(id)) throw new Error("Its last run isn't over: go on with that session, or archive it.");
    await this.#start(schedule);
  }

  /**
   * Starts each one whose time has come, once however often it was missed. A time that comes while the run before it works
   * or waits for the user is skipped (decision 2772), so that a no holds. While the usage limit is full
   * it stays due, and the run before counts once it opens: you may write in that one meanwhile.
   */
  async look(): Promise<void> {
    const now = Date.now();
    const limitOpens = this.deps.fullUntil();
    if (limitOpens !== this.#told) {
      this.#told = limitOpens;
      this.deps.onChange();
    }
    const due = this.#list.flatMap((one) => (one.next !== null && one.next <= now ? [{ one, at: one.next }] : []));
    await Promise.all(
      due.map(({ one, at }) => {
        if (this.#starting.has(one.id)) return undefined;
        if (limitOpens !== null) return undefined;
        const goes = this.deps.goes(one.id);
        return goes ? this.#skip(one, { at, waited: goes === "waits" }) : this.#start(one);
      }),
    );
  }

  /** Resolves once what changed is on disk. */
  flushed(): Promise<void> {
    return this.#saving;
  }

  #isBusy(id: string): boolean {
    return this.#starting.has(id) || this.deps.goes(id) !== null;
  }

  #skip(schedule: Schedule, skipped: Skipped): Promise<void> {
    return this.#change(schedule.id, { ...schedule, next: nextOf(schedule.when, Date.now()), skipped });
  }

  #find(id: string): Schedule {
    const found = this.#list.find((one) => one.id === id);
    if (!found) throw new Error("That isn't scheduled any more.");
    return found;
  }

  async #start(schedule: Schedule): Promise<void> {
    const { id, error: _, skipped: __, ...rest } = schedule;
    this.#starting.add(id);
    const next = nextOf(rest.when, Date.now());
    try {
      // Before it starts: should MoonVane crash meanwhile, a run that is lost is better than one that happens twice.
      await this.#change(id, { ...rest, id, next });
      const earlier = (rest.earlier ?? 0) + (await this.deps.start(schedule));
      if (next !== null && earlier > 0) await this.#change(id, { ...rest, id, next, earlier });
      if (next === null) await this.#set(this.#list.filter((one) => one.id !== id));
    } catch (err) {
      await this.#change(id, { ...rest, id, next, error: said(err) });
      this.deps.onError("A scheduled session couldn't start", said(err), err);
    } finally {
      this.#starting.delete(id);
    }
  }

  /** Changes one that is still there: the user can remove it while it starts. */
  #change(id: string, to: Schedule): Promise<void> {
    return this.#set(this.#list.map((one) => (one.id === id ? to : one)));
  }

  #set(list: Schedule[]): Promise<void> {
    this.#list = list;
    this.deps.onChange();
    if (this.#keeps) this.#saving = this.#saving.then(() => this.#write());
    return this.#saving;
  }

  async #write(): Promise<void> {
    try {
      await writeSealed(this.deps, "schedules", this.#list);
    } catch (err) {
      this.deps.onError(
        "MoonVane couldn't save your scheduled sessions",
        `They run until you quit MoonVane as they are now. ${said(err)}`,
        err,
      );
    }
  }
}
