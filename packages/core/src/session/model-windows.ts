// How large each model's context window is, as Claude Code last said after an answer. Before a Claude Code's first
// answer it can name a larger one (2.1.358 does for Haiku), so a session that goes on after a restart reads it here.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isObject } from "../json-file.js";

export type ModelWindow = { max: number; autoCompact: number | null };

/** The windows by the model's name, which the caller can read and keep. */
export type ModelWindows = { of(model: string): ModelWindow | null; keep(model: string, window: ModelWindow): void };

const fileOf = () => join(homedir(), ".moonvane", "model-windows.json");

const isWindow = (v: unknown): v is ModelWindow =>
  isObject(v) &&
  typeof v.max === "number" &&
  v.max > 0 &&
  (v.autoCompact === null || typeof v.autoCompact === "number");

/** Throws when the file can't be read. */
function kept(): Map<string, ModelWindow> {
  let json: string;
  try {
    json = readFileSync(fileOf(), "utf8");
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return new Map();
    throw err;
  }
  const read: unknown = JSON.parse(json);
  if (!isObject(read)) throw new Error(`${fileOf()} isn't a list of windows`);
  return new Map(Object.entries(read).filter((entry): entry is [string, ModelWindow] => isWindow(entry[1])));
}

/** Each failure goes to `onError`: the meter then shows what Claude Code says, right from the first answer on. */
export function modelWindows(onError: (err: unknown) => void): ModelWindows {
  return {
    of(model) {
      try {
        return kept().get(model) ?? null;
      } catch (err) {
        onError(err);
        return null;
      }
    },
    keep(model, { max, autoCompact }) {
      try {
        const all = kept();
        const was = all.get(model);
        if (was?.max === max && was.autoCompact === autoCompact) return;
        const file = fileOf();
        mkdirSync(join(file, ".."), { recursive: true });
        // Each session has a process of its own, so each writes beside it under its own name.
        const tmp = `${file}.${process.pid}.tmp`;
        writeFileSync(tmp, JSON.stringify(Object.fromEntries(all.set(model, { max, autoCompact })), null, 2));
        renameSync(tmp, file);
      } catch (err) {
        onError(err);
      }
    },
  };
}
