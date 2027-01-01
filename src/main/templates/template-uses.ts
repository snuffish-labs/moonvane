// When you last used each surface template (plan LB6), in the profile's `template-uses.json`: by the path of the
// template's file, the time in ms. It is not in the template's own file, so using a project's template changes nothing
// in its repository. No Electron import, so tests drive it.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { isObject } from "@moonvane/core/json-file";
import { keptBy, usesKeptBy } from "./kept-by.js";

const isUses = (value: unknown): value is Record<string, number> =>
  isObject(value) && Object.values(value).every((ms) => typeof ms === "number");

export class TemplateUses {
  #file: string;
  #kept: Readonly<Record<string, number>> = {};

  constructor(file: string) {
    this.#file = file;
  }

  /** Throws when the file can't be read; the next template you use replaces it. */
  load(): void {
    if (!existsSync(this.#file)) return;
    const data: unknown = JSON.parse(readFileSync(this.#file, "utf8"));
    if (!isUses(data)) throw new Error(`${this.#file} holds no templates and times`);
    this.#kept = data;
  }

  /** By each used template's real path, when it was last used, in ms. */
  now(): Readonly<Record<string, number>> {
    return usesKeptBy(this.#kept);
  }

  /** The template at `path` was used now. Throws when the file can't be written. */
  used(path: string): void {
    this.#keep({ ...this.now(), [keptBy(path)]: Date.now() });
  }

  /** The template at `was` is at `to` now, or with null is gone: its last use goes along, or goes too. */
  moved(was: string, to: string | null): void {
    const { [keptBy(was)]: at, ...rest } = this.now();
    if (at !== undefined) this.#keep(to === null ? rest : { ...rest, [keptBy(to)]: at });
  }

  #keep(kept: Record<string, number>): void {
    // In one rename, so a crash leaves the old file.
    const tmp = `${this.#file}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(kept, null, 2)}\n`);
    renameSync(tmp, this.#file);
    this.#kept = kept;
  }
}
