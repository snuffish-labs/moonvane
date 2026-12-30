// Claude Code's model list, kept in the profile. Only a Claude Code can say it, and starting one for that alone at every
// launch costs its start and its hooks. The list changes with Claude Code, with who pays and now and then by itself.

import { existsSync, realpathSync, statSync } from "node:fs";
import { rm } from "node:fs/promises";
import { delimiter, isAbsolute, join } from "node:path";
import type { ModelInfo } from "@moonvane/core/default-model";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";

/** How long a list counts: an alias such as `opus` comes to mean a newer model without a new Claude Code. */
const KEEP_MS = 24 * 60 * 60_000;

type Kept = { at: number; claude: string; models: ModelInfo[] };

function keptOf(data: unknown): Kept | null {
  if (!isObject(data) || typeof data.at !== "number" || typeof data.claude !== "string") return null;
  const { models } = data;
  if (!Array.isArray(models) || !models.every((m) => isObject(m) && typeof m.value === "string")) return null;
  return data as Kept;
}

/** Which install `claude` is, by its file and when that was written: another one after each update. Null when it isn't found. */
export function installOf(claude: string, path = process.env.PATH ?? ""): string | null {
  const places = isAbsolute(claude) ? [claude] : path.split(delimiter).map((folder) => join(folder, claude));
  const found = places.find((place) => existsSync(place));
  if (!found) return null;
  const file = realpathSync(found);
  return `${file} ${statSync(file).mtimeMs}`;
}

/**
 * The model list in `file`, or from `ask`, which starts a Claude Code, when there is none for this install from today.
 * While `install` says null, a list counts for this launch only.
 */
export function keptModels(deps: {
  file: string;
  install: () => string | null;
  ask: () => Promise<ModelInfo[]>;
  warn: (text: string) => void;
  now?: () => number;
}): { get: () => Promise<ModelInfo[]>; forget: () => void } {
  const { file, install, ask, warn, now = Date.now } = deps;
  const why = (err: unknown) => (err instanceof Error ? err.message : String(err));
  let asked: { until: number; models: Promise<ModelInfo[]> } | null = null;
  let written: Promise<unknown> = Promise.resolve();

  const read = async (claude: string): Promise<Kept | null> => {
    try {
      await written;
      const kept = keptOf(await readJsonFile(file));
      return kept && kept.claude === claude && now() - kept.at < KEEP_MS ? kept : null;
    } catch (err) {
      warn(`couldn't read the kept model list: ${why(err)}`);
      return null;
    }
  };
  const write = (change: () => Promise<void>) => {
    written = written.then(change).catch((err: unknown) => warn(`couldn't keep the model list: ${why(err)}`));
  };

  return {
    get() {
      if (asked && now() < asked.until) return asked.models;
      const entry = { until: now() + KEEP_MS, models: Promise.resolve<ModelInfo[]>([]) };
      const find = async () => {
        const claude = install();
        const kept = claude === null ? null : await read(claude);
        if (kept) {
          entry.until = kept.at + KEEP_MS;
          return kept.models;
        }
        const at = now();
        const models = await ask();
        // Forgotten meanwhile: it is another account's.
        if (claude !== null && asked === entry) write(() => writeJsonAtomic(file, { at, claude, models }));
        return models;
      };
      asked = entry;
      entry.models = find().catch((err: unknown) => {
        if (asked === entry) asked = null;
        throw err;
      });
      return entry.models;
    },
    forget() {
      asked = null;
      write(() => rm(file, { force: true }));
    },
  };
}
