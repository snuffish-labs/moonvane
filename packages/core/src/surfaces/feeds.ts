// Live host data for open surfaces: reads each feed a surface names on a timer and pushes it into `$data`,
// with no turn for Claude ([decision 0045](../../../../docs/decisions/0045-surface-feeds.md)).

import type { FeedName, JsonValue } from "@moonvane/dsl";
import type { Clock } from "../lifecycle.js";
import { gitDiffStat, gitStatus } from "./git-feeds.js";

/** How long after one read of the feeds the next one starts. */
export const FEED_INTERVAL_MS = 3000;

export type ReadFeed = (name: FeedName) => Promise<JsonValue>;

const READERS: Record<FeedName, (cwd: string) => Promise<JsonValue>> = {
  "git.status": gitStatus,
  "git.diffStat": gitDiffStat,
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
  private watched = new Map<string, readonly FeedName[]>();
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
    this.watched.set(id, names);
    if (names.some((name) => !before?.includes(name))) void this.readAll();
  }

  /** Reads the feeds now, for a surface whose user asked; false when `id` shows none. */
  refresh(id: string): boolean {
    if (!this.watched.has(id)) return false;
    void this.readAll();
    return true;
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
      const names = new Set([...this.watched.values()].flat());
      await Promise.all([...names].map((name) => this.readOne(name)));
    } while (this.readAgain);
    this.reading = false;
    if (this.watched.size > 0) this.timer = this.opts.clock.setTimeout(() => void this.readAll(), FEED_INTERVAL_MS);
  }

  private async readOne(name: FeedName): Promise<void> {
    const value = await this.opts.read(name).catch((err: unknown) => ({
      error: err instanceof Error ? err.message : String(err),
    }));
    for (const [id, names] of this.watched) if (names.includes(name)) this.opts.push(id, name, value);
  }
}
