// The session hosts that MoonVane left as it quit for a new build: where the next one finds them, with their sessions.
// No Electron import, so tests come to real hosts.

import { rm } from "node:fs/promises";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { processStart } from "@moonvane/core/process";
import { goOnWith } from "./host-process.js";
import { killProcessTree, type LeftHost, type LeftSession } from "./session-pool.js";

/** `start` tells its process from a later one that got its pid. */
type Left = LeftHost & { start: string; sessions: LeftSession[] };

const isSession = (v: unknown): v is LeftSession =>
  isObject(v) && typeof v.link === "string" && typeof v.run === "string";

const isLeft = (v: unknown): v is Left =>
  isObject(v) &&
  typeof v.socket === "string" &&
  Number.isInteger(v.pid) &&
  Number(v.pid) > 1 &&
  typeof v.start === "string" &&
  Array.isArray(v.sessions) &&
  v.sessions.every(isSession);

/** Says where the next MoonVane finds `hosts`. */
export async function sayLeft(file: string, hosts: (LeftHost & { sessions: LeftSession[] })[]): Promise<void> {
  const left = hosts.flatMap((host): Left[] => {
    const start = processStart(host.pid);
    // It has ended meanwhile.
    return start === null ? [] : [{ ...host, start }];
  });
  await writeJsonAtomic(file, left, 0o600);
}

/**
 * Comes to each host that the last MoonVane left. A stuck one is ended with all it runs, and said with `onStuck`; its
 * sessions come back as those of one that ended by itself: cut off.
 */
export async function comeToLeft(file: string, onStuck: (host: LeftHost, err: unknown) => void) {
  const data = await readJsonFile(file);
  if (data === undefined) return [];
  // Before anything can fail: the next launch must not come to them again.
  await rm(file);
  if (!Array.isArray(data) || !data.every(isLeft)) throw new Error(`${file} is not a list of session hosts`);
  const come = data.map(async ({ start, sessions: runs, ...left }) => {
    try {
      const found = await goOnWith(left);
      return found ? [{ ...found, runs }] : [];
    } catch (err) {
      onStuck(left, err);
      if (processStart(left.pid) === start) await killProcessTree(left.pid, () => processStart(left.pid) !== start);
      return [];
    }
  });
  return (await Promise.all(come)).flat();
}
