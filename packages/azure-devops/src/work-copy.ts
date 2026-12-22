// The copy of your work items in the profile (plan DO5), so a launch without network still shows them, with the time
// they were read. No Electron import, so tests use real files.

import { rename, rm } from "node:fs/promises";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import type { SyncFailure, WorkItemRow } from "./protocol.js";

export type WorkCopy = {
  /** The id of the account they were read as, so nobody else is shown them. */
  account: string;
  /** When they were read, ISO. */
  at: string;
  items: WorkItemRow[];
  /** Organizations whose items are missing, with why. */
  failures: SyncFailure[];
};

const TEXTS = ["organization", "project", "type", "title", "state", "sprint", "changed", "url"];
const CATEGORIES: unknown[] = ["proposed", "inProgress", "resolved"];

const isRow = (v: unknown): v is WorkItemRow =>
  isObject(v) &&
  typeof v.id === "number" &&
  CATEGORIES.includes(v.category) &&
  TEXTS.every((k) => typeof v[k] === "string");

const isFailure = (v: unknown): v is SyncFailure =>
  isObject(v) && typeof v.organization === "string" && typeof v.error === "string" && typeof v.partial === "boolean";

function copyOf(data: unknown): WorkCopy {
  if (isObject(data)) {
    const { account, at, items, failures } = data;
    const dated = typeof at === "string" && !Number.isNaN(Date.parse(at));
    if (typeof account === "string" && dated && Array.isArray(items) && Array.isArray(failures)) {
      if (items.every(isRow) && failures.every(isFailure)) return { account, at, items, failures };
    }
  }
  throw new Error("it isn't a copy of work items");
}

/** The copy kept in `file`: one read, write or delete at a time, in the order they were asked for. */
export function workCopyFile(file: string) {
  const broken = file.replace(/\.json$/, ".broken.json");
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const done = last.then(run);
    last = done.catch(() => undefined);
    return done;
  };
  return {
    /** The copy, or null when there is none. One that can't be read is set aside, and the error says where. */
    read: (): Promise<WorkCopy | null> =>
      inTurn(async () => {
        try {
          const data = await readJsonFile(file);
          return data === undefined ? null : copyOf(data);
        } catch (err) {
          await rename(file, broken);
          const why = err instanceof Error ? err.message : String(err);
          throw new Error(`MoonVane couldn't read its copy of your work and set it aside as ${broken}: ${why}`);
        }
      }),
    // Readable by this user only: it holds the items' text in the clear (decision 0059).
    write: (copy: WorkCopy): Promise<void> => inTurn(() => writeJsonAtomic(file, copy, 0o600)),
    /** Deletes the copy, and one that was set aside. */
    clear: (): Promise<void> =>
      inTurn(async () => {
        await rm(file, { force: true });
        await rm(broken, { force: true });
        // What writeJsonAtomic leaves when MoonVane is killed in the middle of a write.
        await rm(`${file}.moonvane.tmp`, { force: true });
      }),
  };
}
