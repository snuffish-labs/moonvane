// Whether this is a new computer (plan GS): the profile's `setup.json` says if the guided start is over. A profile that
// was there before the guided start has other files and none of these, and never gets it. No Electron import, so tests
// drive it.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isObject } from "@moonvane/core/json-file";

/** What MoonVane writes once someone has used it: with any of these, the user isn't new. */
const USED = ["settings.json", "open-sessions.json", "tour.json", "claude-token.json", "devops.json", "plans.json"];

export class FirstRun {
  readonly #profile: string;
  readonly #file: string;
  #welcome = false;

  constructor(profile: string, file: string) {
    this.#profile = profile;
    this.#file = file;
  }

  /** Before anything else writes in the profile. Throws when the file can't be read or written; no welcome then. */
  load(): void {
    if (existsSync(this.#file)) {
      const data: unknown = JSON.parse(readFileSync(this.#file, "utf8"));
      if (!isObject(data) || typeof data.done !== "boolean")
        throw new Error(`${this.#file} doesn't say whether setup is done`);
      this.#welcome = !data.done;
      return;
    }
    const used = USED.some((name) => existsSync(join(this.#profile, name)));
    // Kept from the first launch on, so a quit halfway brings the welcome back.
    this.#keep(used);
    this.#welcome = !used;
  }

  /** Whether the window opens on the guided start. */
  welcome(): boolean {
    return this.#welcome;
  }

  /** The user went through it, or skipped it. */
  done(): void {
    this.#welcome = false;
    this.#keep(true);
  }

  #keep(done: boolean): void {
    // In one rename, so a crash leaves the old file.
    const tmp = `${this.#file}.tmp`;
    writeFileSync(tmp, `${JSON.stringify({ done })}\n`);
    renameSync(tmp, this.#file);
  }
}
