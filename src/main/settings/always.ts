// What the user pressed Always for on an approval card, by repository (decision 2301): kept in the profile, encrypted, so
// that a session can't write itself a permission. No Electron import: main passes `safeStorage` in, and tests a fake.

import { isObject } from "@moonvane/core/json-file";
import { type AlwaysMsg, type Kind, kindsIn } from "@moonvane/core/protocol";
import type { AllowedIn } from "./allowed-in.js";
import { canSeal, readSealed, type SealedFile, writeSealed } from "./sealed-file.js";

export type AlwaysDeps = SealedFile & {
  onChange: () => void;
  onError: (what: string, detail: string, err: unknown) => void;
};

const said = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export class Always {
  #allowed = new Map<string, Kind[]>();
  /** Whether the file may be replaced: not where it isn't safe, nor when what it holds couldn't be read. */
  #keeps = false;
  #unsaved = false;
  /** One change at a time, so that no save misses another. */
  #queue: Promise<void> = Promise.resolve();

  constructor(private readonly deps: AlwaysDeps) {}

  /** Reads what earlier runs kept, before a session starts. Nothing is allowed when that fails. */
  async load(): Promise<void> {
    try {
      if (!(await canSeal(this.deps))) return;
      this.#allowed = await this.#read();
      this.#keeps = true;
    } catch (err) {
      this.deps.onError(
        "MoonVane can't read what you always allow",
        `It asks again for each. Delete ${this.deps.file} to start over. ${said(err)}`,
        err,
      );
    }
  }

  /** What to tell a session there. */
  msgFor({ place, inFolder }: AllowedIn): AlwaysMsg {
    const kinds = this.#allowed.get(place) ?? [];
    return { type: "always", kinds, ...(inFolder && { inFolder }), ...(!this.#keeps && { untilQuit: true }) };
  }

  /** All that is allowed, by repository. */
  all(): Record<string, Kind[]> {
    return Object.fromEntries(this.#allowed);
  }

  /** Allows `kinds` in `repository`: for good, or until MoonVane quits where they can't be kept. */
  async add(repository: string, kinds: Kind[]): Promise<void> {
    const all = new Map([...(this.#allowed.get(repository) ?? []), ...kinds].map((kind) => [kind.key, kind]));
    try {
      await this.#set(repository, [...all.values()]);
    } catch (err) {
      this.deps.onError(
        "MoonVane couldn't keep what you always allow",
        `It counts until you quit MoonVane, and then asks again. ${said(err)}`,
        err,
      );
    }
  }

  /** Allows the kind `put` in `repository`, in place of the one with the key `was` when it names one. */
  async put(repository: string, put: Kind, was?: string): Promise<void> {
    const kinds = this.#allowed.get(repository) ?? [];
    const at = was === undefined ? kinds.length : kinds.findIndex((kind) => kind.key === was);
    // Removed meanwhile, in which case saving the edit would allow it again.
    if (at < 0) throw new Error("That isn't allowed any more.");
    const others = (from: number, to?: number) => kinds.slice(from, to).filter((kind) => kind.key !== put.key);
    try {
      await this.#set(repository, [...others(0, at), put, ...others(at + 1)]);
    } catch (err) {
      throw new Error(`It counts until you quit MoonVane, which couldn't save it. ${said(err)}`);
    }
  }

  /** Asks again for the kind with `key` in `repository`, from the next call on. */
  async remove(repository: string, key: string): Promise<void> {
    const kinds = this.#allowed.get(repository) ?? [];
    const left = kinds.filter((kind) => kind.key !== key);
    if (left.length === kinds.length) throw new Error("That isn't allowed any more.");
    try {
      await this.#set(repository, left);
    } catch (err) {
      throw new Error(`It asks again now, but MoonVane couldn't save that. It tries again when you quit. ${said(err)}`);
    }
  }

  /** Resolves once what changed is on disk. What couldn't be saved is tried once more. */
  async flushed(): Promise<void> {
    await this.#queue;
    if (this.#unsaved) await this.#save();
  }

  #set(repository: string, kinds: Kind[]): Promise<void> {
    if (kinds.length > 0) this.#allowed.set(repository, kinds);
    else this.#allowed.delete(repository);
    const saved = this.#save();
    this.deps.onChange();
    return saved;
  }

  #save(): Promise<void> {
    const written = this.#queue.then(() => this.#write());
    this.#queue = written.then(
      () => {
        this.#unsaved = false;
      },
      () => {
        this.#unsaved = true;
      },
    );
    return written;
  }

  async #read(): Promise<Map<string, Kind[]>> {
    const kept = await readSealed(this.deps, "always");
    if (kept === undefined) return new Map();
    if (!isObject(kept)) throw new Error("It isn't a file of MoonVane's.");
    return new Map(
      Object.entries(kept).map(([repository, value]) => {
        const kinds = kindsIn(value);
        if (kinds === null) throw new Error(`What it says of ${repository} isn't clear.`);
        return [repository, kinds];
      }),
    );
  }

  async #write(): Promise<void> {
    if (!this.#keeps) return;
    await writeSealed(this.deps, "always", Object.fromEntries(this.#allowed));
  }
}
