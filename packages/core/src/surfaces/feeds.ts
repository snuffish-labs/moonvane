// Live host data for open surfaces: reads each feed a surface names on a timer and pushes it into `$data`,
// with no turn for Claude ([decision 0045](../../../../docs/decisions/0045-surface-feeds.md)).

import type { FeedName, JsonValue } from "@moonvane/dsl";
import type { BackgroundTask } from "../agent/background-tasks.js";
import type { FeedMsg, MainFeed } from "../protocol.js";
import type { Clock } from "../runtime/lifecycle.js";
import { gitDiffStat, gitStatus } from "./git-feeds.js";

/** How long after one read of the feeds the next one starts. */
export const FEED_INTERVAL_MS = 3000;

export type ReadFeed = (name: FeedName) => Promise<JsonValue>;

/** How long main has to answer for a feed only it can read. */
export const MAIN_FEED_MS = 10_000;

/** Asks main for the feeds only it can read, and hands each answer to the read that asked. */
export class MainFeeds {
  private waiting = new Map<number, (value: JsonValue) => void>();
  private asks = 0;

  constructor(
    private ask: (ask: number, name: MainFeed) => void,
    private clock: Clock,
  ) {}

  read(name: MainFeed): Promise<JsonValue> {
    this.asks += 1;
    const id = this.asks;
    return new Promise((resolve, reject) => {
      const timer = this.clock.setTimeout(() => {
        this.waiting.delete(id);
        reject(new Error("MoonVane didn't answer in time"));
      }, MAIN_FEED_MS);
      this.waiting.set(id, (value) => {
        this.clock.clearTimeout(timer);
        this.waiting.delete(id);
        resolve(value);
      });
      this.ask(id, name);
    });
  }

  answer(msg: FeedMsg): void {
    // Main sends plain data over its port, so what it holds is JSON.
    this.waiting.get(msg.ask)?.(msg.value as JsonValue);
  }
}

/** Where the feeds read from: the session's folder, main, and what Claude Code says runs in the background. */
type FeedSources = { cwd: string; main: MainFeeds; tasks: readonly BackgroundTask[] };

const READERS: Record<FeedName, (from: FeedSources) => Promise<JsonValue>> = {
  "git.status": ({ cwd }) => gitStatus(cwd),
  "git.diffStat": ({ cwd }) => gitDiffStat(cwd),
  "azdo.prChecks": ({ main }) => main.read("azdo.prChecks"),
  "process.task": async ({ tasks }) => ({
    running: tasks.filter((t) => t.status === "running").length,
    tasks: [...tasks],
  }),
};

export function readFeed(name: FeedName, from: FeedSources): Promise<JsonValue> {
  return READERS[name](from);
}

export type SurfaceFeedsOptions = {
  read: ReadFeed;
  push: (id: string, name: FeedName, value: JsonValue) => void;
  clock: Clock;
};

/** One feed's reads: whether one runs now, whether to read again after it, and the timer for the next. */
type FeedLoop = { reading: boolean; again: boolean; timer: unknown };

/**
 * Reads only while a surface shows a feed, and each feed once however many surfaces show it. Each has its own timer,
 * so one that is slow to answer holds back no other.
 */
export class SurfaceFeeds {
  private watched = new Map<string, readonly FeedName[]>();
  private loops = new Map<FeedName, FeedLoop>();

  constructor(private opts: SurfaceFeedsOptions) {}

  /** Sets the feeds surface `id` shows; none stops them. */
  watch(id: string, names: readonly FeedName[]): void {
    const before = this.watched.get(id) ?? [];
    if (names.length === 0) this.watched.delete(id);
    else this.watched.set(id, names);
    for (const name of before) if (!this.shown(name)) this.clearTimer(name);
    for (const name of names) if (!before.includes(name)) void this.read(name);
  }

  /** Reads the feeds now, for a surface whose user asked; false when `id` shows none. */
  refresh(id: string): boolean {
    const names = this.watched.get(id);
    for (const name of names ?? []) void this.read(name);
    return names !== undefined;
  }

  private shown(name: FeedName): boolean {
    return [...this.watched.values()].some((names) => names.includes(name));
  }

  private loopOf(name: FeedName): FeedLoop {
    const loop = this.loops.get(name) ?? { reading: false, again: false, timer: null };
    this.loops.set(name, loop);
    return loop;
  }

  private clearTimer(name: FeedName): void {
    const loop = this.loopOf(name);
    if (loop.timer !== null) this.opts.clock.clearTimeout(loop.timer);
    loop.timer = null;
  }

  private async read(name: FeedName): Promise<void> {
    const loop = this.loopOf(name);
    if (loop.reading) {
      loop.again = true;
      return;
    }
    this.clearTimer(name);
    loop.reading = true;
    do {
      loop.again = false;
      const value = await this.opts.read(name).catch((err: unknown) => ({
        error: err instanceof Error ? err.message : String(err),
      }));
      for (const [id, names] of this.watched) if (names.includes(name)) this.opts.push(id, name, value);
    } while (loop.again && this.shown(name));
    loop.reading = false;
    if (this.shown(name)) loop.timer = this.opts.clock.setTimeout(() => void this.read(name), FEED_INTERVAL_MS);
  }
}
