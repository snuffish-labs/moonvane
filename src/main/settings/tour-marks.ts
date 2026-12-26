// What you have used and what the Tour has shown you (plan TR15), in the profile's `tour.json`: per feature id the day
// you first used it, and the ids the list held when you last closed the Tour. It never leaves this computer. No Electron
// import, so tests drive it.

import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { isObject } from "@moonvane/core/json-file";
import type { TourMarks } from "../../shared/tour-marks.js";
import { dayOf } from "../sessions/spend.js";

const NOTHING: TourMarks = { tried: {}, known: null };

/** An id is a name in the code, so nothing you wrote can pass for one. */
const isId = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9-]{1,60}$/.test(value);
const isDay = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isIds = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 1000 && value.every(isId);

const isMarks = (value: unknown): value is TourMarks =>
  isObject(value) &&
  isObject(value.tried) &&
  Object.entries(value.tried).every(([id, day]) => isId(id) && isDay(day)) &&
  (value.known === null || isIds(value.known));

type TourMarksDeps = {
  file: string;
  /** Settings › General has the marks on. */
  on: () => boolean;
  /** They read differently than they did; null once they are off. */
  changed: (marks: TourMarks | null) => void;
  /** The file couldn't be written, or removed after a change in Settings. */
  failed: (err: unknown) => void;
};

export class TourMarksFile {
  #deps: TourMarksDeps;
  #kept: TourMarks = NOTHING;
  #on = false;

  constructor(deps: TourMarksDeps) {
    this.#deps = deps;
  }

  /** Throws when the file can't be read; the next feature you use replaces it. */
  load(): void {
    this.#on = this.#deps.on();
    if (!this.#on || !existsSync(this.#deps.file)) return;
    const data: unknown = JSON.parse(readFileSync(this.#deps.file, "utf8"));
    if (!isMarks(data)) throw new Error(`${this.#deps.file} holds no features and days`);
    this.#kept = { tried: data.tried, known: data.known };
  }

  /** Null while they are off. */
  now(): TourMarks | null {
    return this.#on ? this.#kept : null;
  }

  /** You used a feature; only the first time is kept. */
  tried(id: unknown): void {
    if (!isId(id)) throw new Error("That is no feature's id.");
    if (!this.#on || Object.hasOwn(this.#kept.tried, id)) return;
    this.#keep({ ...this.#kept, tried: { ...this.#kept.tried, [id]: dayOf(Date.now()) } });
  }

  /** You closed the Tour, whose list held these. */
  closed(ids: unknown): void {
    if (!isIds(ids)) throw new Error("Those are no features' ids.");
    if (this.#on) this.#keep({ ...this.#kept, known: ids });
  }

  /** Forgets all of it, and the file with it. Throws when the file can't be removed. */
  forget(): void {
    this.#kept = NOTHING;
    this.#deps.changed(this.now());
    rmSync(this.#deps.file, { force: true });
  }

  /** After a change in Settings: off, nothing is kept. */
  look(): void {
    if (this.#deps.on() === this.#on) return;
    this.#on = !this.#on;
    try {
      this.forget();
    } catch (err) {
      this.#deps.failed(err);
    }
  }

  #keep(kept: TourMarks): void {
    this.#kept = kept;
    try {
      // In one rename, so a crash leaves the old file.
      const tmp = `${this.#deps.file}.tmp`;
      writeFileSync(tmp, `${JSON.stringify(kept, null, 2)}\n`);
      renameSync(tmp, this.#deps.file);
    } catch (err) {
      this.#deps.failed(err);
    }
    this.#deps.changed(kept);
  }
}
