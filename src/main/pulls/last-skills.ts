// The review skill you started last in each repository, which stands first where you start one (decision 2680). Kept in
// the profile's `pull-skills.json`. No Electron import, so tests run it.

import { existsSync, readFileSync } from "node:fs";
import { isObject } from "@moonvane/core/json-file";
import { writeWhole } from "../coordinator/landed.js";

/** Its name, and when you started it, in ms since the epoch. */
type LastSkill = { name: string; at: number };

const isKept = (v: unknown): v is Record<string, LastSkill> =>
  isObject(v) &&
  Object.values(v).every((last) => isObject(last) && typeof last.name === "string" && typeof last.at === "number");

export class LastSkills {
  #file: string;
  /** By the repository's folder, as `repositoryIn` gives it. */
  #kept: ReadonlyMap<string, LastSkill> = new Map();

  constructor(file: string) {
    this.#file = file;
  }

  /** Throws when the file can't be read; the next start replaces it. */
  load(): void {
    if (!existsSync(this.#file)) return;
    const data: unknown = JSON.parse(readFileSync(this.#file, "utf8"));
    if (!isKept(data)) throw new Error(`${this.#file} doesn't say which review skills you used`);
    this.#kept = new Map(Object.entries(data));
  }

  in(repository: string): LastSkill | null {
    return this.#kept.get(repository) ?? null;
  }

  /** Throws when it can't be written, and counts until MoonVane quits all the same. */
  set(repository: string, last: LastSkill): void {
    this.#kept = new Map(this.#kept).set(repository, last);
    writeWhole(this.#file, Object.fromEntries(this.#kept));
  }
}
