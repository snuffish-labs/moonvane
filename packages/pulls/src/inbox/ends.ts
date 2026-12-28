// How the pull requests you reviewed ended, asked of their host once one has left the inbox and kept in a file in the
// profile, so History still says it later. No Electron import, so tests use real files.

import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import type { PullKey } from "./inbox.js";

/** How a pull request ended, or `left`: it is still open, and no longer asks you for a review. */
export type PullEnd = "completed" | "abandoned" | "left";

/** An end that is kept: one that only left can come back. */
export type Ended = Exclude<PullEnd, "left">;

export const isEnded = (v: unknown): v is Ended => v === "completed" || v === "abandoned";

export const endKey = (p: PullKey) => `${p.organization}/${p.repositoryId}/${p.id}`;

export class KeptEnds {
  #ends: Record<string, Ended> = {};
  #written: Promise<void> = Promise.resolve();

  constructor(private readonly file: string) {}

  async load(): Promise<void> {
    const data = await readJsonFile(this.file);
    if (data === undefined) return;
    if (!isObject(data)) throw new Error(`${this.file} is not an object`);
    this.#ends = Object.fromEntries(Object.entries(data).filter((e): e is [string, Ended] => isEnded(e[1])));
  }

  of(key: PullKey): Ended | null {
    return this.#ends[endKey(key)] ?? null;
  }

  /** Keeps how a pull request ended, or forgets it: one write at a time, since they share a file. */
  keep(key: PullKey, end: Ended | null): Promise<void> {
    const kept = this.#written.then(async () => {
      if (this.of(key) === end) return;
      const { [endKey(key)]: _, ...rest } = this.#ends;
      const ends = end ? { ...rest, [endKey(key)]: end } : rest;
      await writeJsonAtomic(this.file, ends);
      this.#ends = ends;
    });
    this.#written = kept.catch(() => undefined);
    return kept;
  }
}
