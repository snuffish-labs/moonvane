// Where each session's Review scopes start from, kept on disk by the session's link: without it, the folder as it is at
// the next launch would count as the session's start. No Electron import.

import type { Point } from "@moonvane/core/diff";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";

const NAMES = ["start", "turn", "changedTurn", "review", "looked", "counted"] as const;

/** The folder as it was when the session started, and at the later points it had. */
export type ReviewStarts = { start: Point } & Partial<Record<(typeof NAMES)[number], Point>>;

const isPoint = (v: unknown): v is Point =>
  isObject(v) &&
  typeof v.tree === "string" &&
  typeof v.at === "number" &&
  (v.head === undefined || typeof v.head === "string");

const isStarts = (v: unknown): v is ReviewStarts =>
  isObject(v) && isPoint(v.start) && NAMES.every((name) => v[name] === undefined || isPoint(v[name]));

export class ReviewPoints {
  private kept = new Map<string, ReviewStarts>();
  // One write at a time: an older one that ended last would bring back an earlier point.
  private writes: Promise<unknown> = Promise.resolve();
  private frozen = false;

  constructor(
    private file: string,
    private onError: (err: unknown) => void,
  ) {}

  /** Reads what the last run kept; throws naming the file when it holds anything else. */
  async load(): Promise<void> {
    const data = await readJsonFile(this.file);
    if (data === undefined) return;
    if (!isObject(data) || !Object.values(data).every(isStarts))
      throw new Error(`${this.file} doesn't say where reviews start from`);
    this.kept = new Map(Object.entries(data as Record<string, ReviewStarts>));
  }

  of(link: string): ReviewStarts | undefined {
    return this.kept.get(link);
  }

  /** Keeps session `link`'s points. What is kept for sessions other than `all`, the listed ones, goes. */
  keep(link: string, starts: ReviewStarts, all: ReadonlySet<string>): void {
    if (this.frozen) return;
    for (const other of this.kept.keys()) if (!all.has(other)) this.kept.delete(other);
    this.kept.set(link, starts);
    const data = Object.fromEntries(this.kept);
    this.writes = this.writes.then(() => writeJsonAtomic(this.file, data, 0o600)).catch(this.onError);
  }

  /** Quitting takes the sessions off the list one by one, and their points must stay. */
  freezeForQuit(): void {
    this.frozen = true;
  }

  /** Resolves once every write so far has settled. */
  flushed(): Promise<unknown> {
    return this.writes;
  }
}
