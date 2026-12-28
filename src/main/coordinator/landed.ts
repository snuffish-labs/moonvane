// What MoonVane pushed and opened for each coordinator (decision 0088), kept in the profile's `landed.json` by links, which name a
// session across launches: git knows what a remote has, but neither when it got there nor that you had it pushed.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { isObject } from "@moonvane/core/json-file";
import type { PullKey } from "@moonvane/pulls";

/** The branch's pull request, and when MoonVane opened it, null when you had; `ended` once completed or abandoned. */
export type LandedPull = PullKey & {
  at: number | null;
  /** MoonVane opened it as one, which a sync can know better. */
  draft?: true;
  ended?: true;
};

/** The commit that is on the branch at the address `to`, and when MoonVane pushed it; null when that was you. */
export type Landed = { tip: string; to: string; at: number | null; pull?: LandedPull };

type Kept = Record<string, Record<string, Landed>>;

const isTime = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isPull = (v: unknown): v is LandedPull =>
  isObject(v) &&
  typeof v.organization === "string" &&
  typeof v.repositoryId === "string" &&
  Number.isSafeInteger(v.id) &&
  (v.at === null || isTime(v.at)) &&
  (v.draft === undefined || v.draft === true) &&
  (v.ended === undefined || v.ended === true);
const isLanded = (v: unknown): v is Landed =>
  isObject(v) &&
  typeof v.tip === "string" &&
  typeof v.to === "string" &&
  (v.at === null || isTime(v.at)) &&
  (v.pull === undefined || isPull(v.pull));
const isKept = (v: unknown): v is Kept =>
  isObject(v) && Object.values(v).every((of) => isObject(of) && Object.values(of).every(isLanded));

/** Writes `data` as JSON in one rename, so a crash leaves the old file. */
export function writeWhole(file: string, data: unknown): void {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
  renameSync(tmp, file);
}

export class LandedFile {
  #file: string;
  /** By the coordinator's link, then the session's. */
  #kept: Kept = {};

  constructor(file: string) {
    this.#file = file;
  }

  /** Throws when the file can't be read; the next push replaces it. */
  load(): void {
    if (!existsSync(this.#file)) return;
    const data: unknown = JSON.parse(readFileSync(this.#file, "utf8"));
    if (!isKept(data)) throw new Error(`${this.#file} doesn't say what was pushed`);
    this.#kept = data;
  }

  /** What is there of `session` of `coordinator`, both by their links. */
  of(coordinator: string | undefined, session: string | undefined): Landed | null {
    return (coordinator !== undefined && session !== undefined && this.#kept[coordinator]?.[session]) || null;
  }

  /** Keeps that, and forgets those of coordinators that aren't in `open` any more. */
  note(coordinator: string, session: string, landed: Landed, open: ReadonlySet<string>): void {
    const others = Object.entries(this.#kept).filter(([of]) => of !== coordinator && open.has(of));
    const its = { ...this.#kept[coordinator], [session]: landed };
    this.#kept = Object.fromEntries([...others, [coordinator, its]]);
    writeWhole(this.#file, this.#kept);
  }
}
