// The sessions that start on a schedule (decision 2434): kept in the profile, encrypted, so that a session can't give
// itself a run nobody asked for, and started here when their time comes. No Electron import.

import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { isObject } from "@moonvane/core/json-file";
import { capabilitiesFor, isProviderId, type ProviderId } from "@moonvane/core/protocol";
import { repositoryOfTrust } from "../../shared/pull-trust.js";
import {
  nextOf,
  type RunGoes,
  type Schedule,
  type ScheduleAsk,
  type Schedules,
  type Skipped,
  type When,
} from "../../shared/schedule.js";
import { modelOf, modeOf } from "../app/shell.js";
import { onDisk, repositoryIn } from "../sessions/repository.js";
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
  goes: (id: string) => RunGoes | null;
  /** When the plan's usage limit resets, in ms since the epoch; null while it isn't full. */
  fullUntil: () => number | null;
  /** Settings › Accounts' Default provider; absent defaults to Claude. */
  defaultProvider?: () => ProviderId;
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
  const { message, folder, folders, mode, model, provider, worktree, trusted, when } = isObject(value) ? value : {};
  if (typeof message !== "string" || message.trim() === "") throw new Error("A schedule needs a message.");
  if (typeof folder !== "string") throw new Error("A schedule needs a folder.");
  if (!Array.isArray(folders) || !folders.every((one) => typeof one === "string"))
    throw new Error("A schedule's other folders are a list.");
  if (provider !== undefined && !isProviderId(provider))
    throw new Error("A schedule's provider must be claude or antigravity.");
  if (typeof worktree !== "boolean") throw new Error("A schedule says whether it starts in a worktree.");
  if (trusted !== undefined && trusted !== false && typeof trusted !== "string")
    throw new Error("A schedule's trust is a fingerprint or none.");
  const start = {
    message,
    folder,
    folders,
    mode: modeOf(mode),
    model: modelOf(model),
    ...(provider !== undefined && { provider }),
    worktree,
  };
  return { ...start, ...(trusted !== undefined && { trusted }), when: whenOf(when) };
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
  /** `goes` as the window was told it last. */
  #toldGoes = "{}";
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
      this.#tell();
    } catch (err) {
      this.deps.onError(
        "MoonVane can't read your scheduled sessions",
        `None of them runs. ${said(err)} To start over, delete ${this.deps.file}.`,
        err,
      );
    }
  }

  /** Whether `one` runs on a provider subject to Claude's subscription usage limit. */
  #usesRateLimits(one: Schedule): boolean {
    return capabilitiesFor(one.provider ?? this.deps.defaultProvider?.() ?? "claude").rateLimits;
  }

  all(): Schedules {
    const limitOpens = this.#list.some((one) => this.#usesRateLimits(one)) ? this.deps.fullUntil() : null;
    const goes = this.#goes();
    return {
      list: this.#list,
      ...(!this.#keeps && { untilQuit: true }),
      ...(limitOpens !== null && { limitOpens }),
      ...(Object.keys(goes).length > 0 && { goes }),
    };
  }

  /** Tells the window when a run began, ended or came to wait for the user, for Run now in the row's menu. */
  followRuns(): void {
    if (JSON.stringify(this.#goes()) !== this.#toldGoes) this.#tell();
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

  /** Runs no longer go by the trust you gave where `key` says, which you forgot: a key of `trustedFolders`. They ask. */
  async forgetTrust(key: string): Promise<void> {
    const place = onDisk(repositoryOfTrust(key));
    const goesBy = ({ trusted, folder }: Schedule) =>
      typeof trusted === "string" && [onDisk(folder), repositoryIn(folder)].includes(place);
    if (!this.#list.some(goesBy)) return;
    await this.#set(
      this.#list.map((one) => {
        const { trusted: _, ...rest } = one;
        return goesBy(one) ? rest : one;
      }),
    );
  }

  /** Starts it now, whenever it is due. */
  async run(id: string): Promise<void> {
    const schedule = this.#find(id);
    if (this.#goesOf(id)) throw new Error("Its last run isn't over: go on with that session, or archive it.");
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
    const shownLimit = this.#list.some((one) => this.#usesRateLimits(one)) ? limitOpens : null;
    if (shownLimit !== this.#told) {
      this.#told = shownLimit;
      this.#tell();
    }
    const due = this.#list.flatMap((one) => (one.next !== null && one.next <= now ? [{ one, at: one.next }] : []));
    await Promise.all(
      due.map(({ one, at }) => {
        if (this.#starting.has(one.id)) return undefined;
        if (limitOpens !== null && this.#usesRateLimits(one)) return undefined;
        const goes = this.deps.goes(one.id);
        return goes ? this.#skip(one, { at, waited: goes === "waits" }) : this.#start(one);
      }),
    );
  }

  /** Resolves once what changed is on disk. */
  flushed(): Promise<void> {
    return this.#saving;
  }

  #goesOf(id: string): RunGoes | null {
    return this.#starting.has(id) ? "works" : this.deps.goes(id);
  }

  #goes(): Record<string, RunGoes> {
    return Object.fromEntries(
      this.#list.flatMap(({ id }) => {
        const goes = this.#goesOf(id);
        return goes ? [[id, goes]] : [];
      }),
    );
  }

  #tell(): void {
    this.#toldGoes = JSON.stringify(this.#goes());
    this.deps.onChange();
  }

  #skip(schedule: Schedule, skipped: Skipped): Promise<void> {
    return this.#change(schedule.id, (one) => ({ ...one, next: nextOf(one.when, Date.now()), skipped }));
  }

  #find(id: string): Schedule {
    const found = this.#list.find((one) => one.id === id);
    if (!found) throw new Error("That isn't scheduled any more.");
    return found;
  }

  async #start(schedule: Schedule): Promise<void> {
    const { id, when } = schedule;
    this.#starting.add(id);
    // Run now on one for a single time is its one run, also before that time.
    const next = "at" in when ? null : nextOf(when, Date.now());
    try {
      // Before it starts: should MoonVane crash meanwhile, a run that is lost is better than one that happens twice.
      await this.#change(id, ({ error: _, skipped: __, ...one }) => ({ ...one, next }));
      const gone = await this.deps.start(schedule);
      if (next !== null && gone > 0) await this.#change(id, (one) => ({ ...one, earlier: (one.earlier ?? 0) + gone }));
      if (next === null) await this.#set(this.#list.filter((one) => one.id !== id));
    } catch (err) {
      await this.#change(id, (one) => ({ ...one, next: nextOf(when, Date.now()), error: said(err) }));
      this.deps.onError("A scheduled session couldn't start", said(err), err);
    } finally {
      this.#starting.delete(id);
      this.followRuns();
    }
  }

  /** Changes one as it is now, if it is still there: the user can remove it, or forget its folder, while it starts. */
  #change(id: string, to: (one: Schedule) => Schedule): Promise<void> {
    return this.#set(this.#list.map((one) => (one.id === id ? to(one) : one)));
  }

  #set(list: Schedule[]): Promise<void> {
    this.#list = list;
    this.#tell();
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
