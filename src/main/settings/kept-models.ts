// Claude Code's model list, kept in the profile. Only a Claude Code can say it, and starting one for that alone at every
// launch costs its start and its hooks. The list changes with Claude Code, with who pays and now and then by itself.

import { existsSync, realpathSync, statSync } from "node:fs";
import { rm } from "node:fs/promises";
import { delimiter, isAbsolute, join } from "node:path";
import type { ModelInfo } from "@moonvane/core/default-model";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { isProviderId, type ProviderId } from "@moonvane/core/protocol";

/** How long a list counts: an alias such as `opus` comes to mean a newer model without a new Claude Code. */
const KEEP_MS = 24 * 60 * 60_000;

type Kept = { at: number; provider: ProviderId; install: string; models: ModelInfo[] };

function keptOf(data: unknown): Kept | null {
  if (!isObject(data) || typeof data.at !== "number") return null;
  const { models } = data;
  if (!Array.isArray(models) || !models.every((m) => isObject(m) && typeof m.value === "string")) return null;
  if (isProviderId(data.provider) && typeof data.install === "string") {
    return { at: data.at, provider: data.provider, install: data.install, models: models as ModelInfo[] };
  }
  // Cache files written before multi-provider support stored Claude's install fingerprint under `claude`.
  if (typeof data.claude === "string") {
    return { at: data.at, provider: "claude", install: data.claude, models: models as ModelInfo[] };
  }
  return null;
}

/** Which install `cli` is, by its file and when that was written: another one after each update. Null when it isn't found. */
export function installOf(cli: string, path = process.env.PATH ?? ""): string | null {
  const places = isAbsolute(cli) ? [cli] : path.split(delimiter).map((folder) => join(folder, cli));
  const found = places.find((place) => existsSync(place));
  if (!found) return null;
  const file = realpathSync(found);
  return `${file} ${statSync(file).mtimeMs}`;
}

/**
 * The model list in `file`, or from `ask`, when there is none for this provider and install from today.
 * While `install` says null, a list counts for this launch only.
 */
export function keptModels(deps: {
  file: string;
  provider?: ProviderId;
  install: () => string | null;
  ask: () => Promise<ModelInfo[]>;
  warn: (text: string) => void;
  now?: () => number;
}): { get: () => Promise<ModelInfo[]>; forget: () => void } {
  const { file, provider = "claude", install, ask, warn, now = Date.now } = deps;
  const why = (err: unknown) => (err instanceof Error ? err.message : String(err));
  let asked: { until: number; models: Promise<ModelInfo[]> } | null = null;
  let written: Promise<unknown> = Promise.resolve();

  const read = async (tag: string): Promise<Kept | null> => {
    try {
      await written;
      const kept = keptOf(await readJsonFile(file));
      return kept && kept.provider === provider && kept.install === tag && now() - kept.at < KEEP_MS ? kept : null;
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
        const tag = install();
        const kept = tag === null ? null : await read(tag);
        if (kept) {
          entry.until = kept.at + KEEP_MS;
          return kept.models;
        }
        const at = now();
        const models = await ask();
        // Forgotten meanwhile: it is another account's.
        if (tag !== null && asked === entry) write(() => writeJsonAtomic(file, { at, provider, install: tag, models }));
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
