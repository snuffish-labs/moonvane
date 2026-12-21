// Live host data for open surfaces: reads each feed a surface names on a timer and pushes what changed into `$data`,
// with no turn for Claude ([decision 0045](../../../../docs/decisions/0045-surface-feeds.md)).

import type { FeedName, JsonValue } from "@moonvane/dsl";
import type { Clock } from "../lifecycle.js";
import { gitStatus } from "./git-status.js";

/** How long after one read of the feeds the next one starts. */
export const FEED_INTERVAL_MS = 3000;

export type ReadFeed = (name: FeedName) => Promise<JsonValue>;

const READERS: Record<FeedName, (cwd: string) => Promise<JsonValue>> = {
  "git.status": gitStatus,
};

export function readFeed(name: FeedName, cwd: string): Promise<JsonValue> {
  return READERS[name](cwd);
}

export type SurfaceFeedsOptions = {
  read: ReadFeed;
  push: (id: string, name: FeedName, value: JsonValue) => void;
  clock: Clock;
};

/** Reads only while a surface shows a feed, and each feed once however many surfaces show it. */
export class SurfaceFeeds {
  /** Per surface, each feed it shows with the JSON it last got, or null before the first. */
  private watched = new Map<string, Map<FeedName, string | null>>();
  private timer: unknown = null;
  private reading = false;
  private readAgain = false;

  constructor(private opts: SurfaceFeedsOptions) {}

  /** Sets the feeds surface `id` shows; none stops them. */
  watch(id: string, names: readonly FeedName[]): void {
    const before = this.watched.get(id);
    if (names.length === 0) {
      this.watched.delete(id);
      if (this.watched.size === 0) this.clearTimer();
      return;
    }
    this.watched.set(id, new Map(names.map((name) => [name, before?.get(name) ?? null])));
    if (names.some((name) => !before?.has(name))) void this.readAll();
  }

  private clearTimer(): void {
    if (this.timer !== null) this.opts.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  private async readAll(): Promise<void> {
    if (this.reading) {
      this.readAgain = true;
      return;
    }
    this.clearTimer();
    this.reading = true;
    do {
      this.readAgain = false;
      const names = new Set([...this.watched.values()].flatMap((feeds) => [...feeds.keys()]));
      await Promise.all([...names].map((name) => this.readOne(name)));
    } while (this.readAgain);
    this.reading = false;
    if (this.watched.size > 0) this.timer = this.opts.clock.setTimeout(() => void this.readAll(), FEED_INTERVAL_MS);
  }

  private async readOne(name: FeedName): Promise<void> {
    const value = await this.opts.read(name).catch((err: unknown) => ({
      error: err instanceof Error ? err.message : String(err),
    }));
    const json = JSON.stringify(value);
    for (const [id, feeds] of this.watched) {
      if (!feeds.has(name) || feeds.get(name) === json) continue;
      feeds.set(name, json);
      this.opts.push(id, name, value);
    }
  }
}
