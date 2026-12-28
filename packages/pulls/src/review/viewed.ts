// The files you marked viewed in each pull request, kept in pull-viewed.json in the profile with the version of the
// file you saw: one that changed since counts as not viewed. No Electron import, so tests use real files.

import { rename } from "node:fs/promises";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { type PullKey, pullKeyOf } from "../inbox/inbox.js";

/** A file marked viewed, with its git blob id then; null for a deleted file. */
export type ViewedFile = { path: string; blob: string | null };

export const viewedKey = (p: PullKey) => `${p.organization}/${p.repositoryId}/${p.id}`;

/** What the window asks to mark, checked where it enters main: the files, and whether they are viewed now. */
export function viewedMarkOf(value: unknown): { key: PullKey; files: ViewedFile[]; on: boolean } {
  const key = pullKeyOf(value);
  const { files, on } = value as Record<string, unknown>;
  if (!Array.isArray(files) || typeof on !== "boolean")
    throw new Error("Marking files viewed needs the files and whether they are viewed");
  return { key, files: files.map(viewedFileOf), on };
}

function viewedFileOf(value: unknown): ViewedFile {
  const { path, blob } = isObject(value) ? value : {};
  if (typeof path !== "string" || (typeof blob !== "string" && blob !== null))
    throw new Error("Marking a file viewed needs its path and its blob");
  return { path, blob };
}

function marksOf(file: string, data: unknown): Map<string, Map<string, string | null>> {
  if (!isObject(data)) throw new Error(`${file} is not an object`);
  const marks = new Map<string, Map<string, string | null>>();
  for (const [key, files] of Object.entries(data)) {
    if (!isObject(files)) throw new Error(`${file}: ${key} is not a list of files`);
    const viewed = new Map<string, string | null>();
    for (const [path, blob] of Object.entries(files)) {
      if (typeof blob !== "string" && blob !== null) throw new Error(`${file}: ${key} has a file without its version`);
      viewed.set(path, blob);
    }
    marks.set(key, viewed);
  }
  return marks;
}

export class ViewedFiles {
  readonly #file: string;
  #marks = new Map<string, Map<string, string | null>>();
  /** The file is there and couldn't be read, so it must not be written over before it is. */
  #unread = false;
  #written: Promise<void> = Promise.resolve();

  constructor(file: string) {
    this.#file = file;
  }

  /** Reads what is kept, under any marks made since. A broken file is set aside: rejects with why and where it went. */
  async load(): Promise<void> {
    this.#unread = true;
    try {
      const data = await readJsonFile(this.#file);
      const kept = data === undefined ? new Map<string, Map<string, string | null>>() : marksOf(this.#file, data);
      for (const [key, files] of this.#marks) kept.set(key, new Map([...(kept.get(key) ?? []), ...files]));
      this.#marks = kept;
      this.#unread = false;
    } catch (err) {
      // The disk's own error: the file itself may be fine.
      if (err instanceof Error && "code" in err) throw err;
      const aside = `${this.#file}.corrupt`;
      await rename(this.#file, aside);
      this.#unread = false;
      throw new Error(`${err instanceof Error ? err.message : String(err)}. It is set aside as ${aside}`);
    }
  }

  /** The files marked viewed in a pull request, each with the version you saw. */
  of(pull: PullKey): ViewedFile[] {
    return [...(this.#marks.get(viewedKey(pull)) ?? [])].map(([path, blob]) => ({ path, blob }));
  }

  /** Marks files viewed, or not any more. They count at once; rejects when they couldn't be kept for the next launch. */
  mark(pull: PullKey, marked: readonly ViewedFile[], on: boolean): Promise<void> {
    const key = viewedKey(pull);
    const files = this.#marks.get(key) ?? new Map<string, string | null>();
    for (const { path, blob } of marked) {
      if (on) files.set(path, blob);
      else files.delete(path);
    }
    if (files.size > 0) this.#marks.set(key, files);
    else this.#marks.delete(key);
    return this.#write();
  }

  /** Forgets the pull requests `isOpen` says no to, by `viewedKey`. */
  async keepOnly(isOpen: (key: string) => boolean): Promise<void> {
    const gone = [...this.#marks.keys()].filter((key) => !isOpen(key));
    for (const key of gone) this.#marks.delete(key);
    if (gone.length > 0) await this.#write();
  }

  /** One write at a time, each with everything marked by then. */
  #write(): Promise<void> {
    const write = this.#written.then(async () => {
      if (this.#unread) await this.load();
      const all = [...this.#marks].map(([key, files]) => [key, Object.fromEntries(files)] as const);
      await writeJsonAtomic(this.#file, Object.fromEntries(all));
    });
    this.#written = write.catch(() => undefined);
    return write;
  }
}
