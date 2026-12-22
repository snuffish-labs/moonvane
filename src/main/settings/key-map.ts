// Your key map (Settings › Vim, decision 0022): `keys.json` in the profile rebinds the window's three Vim keys, the
// leader, the hint key and the command line key. No Electron import, so tests read real files.

import { watch } from "node:fs";
import { basename, dirname } from "node:path";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import type { VimSettings } from "../../shared/settings.js";

/** The keys a key map rebinds: each is `Space` or one character, as `KeyboardEvent.key` gives it. */
export type KeyMap = { leader: string; hints: string; command: string };

/** What the main window's Vim-style keys read: Settings › Vim's settings and the key map. */
export type VimKeys = VimSettings & { keys: KeyMap };

export const DEFAULT_KEY_MAP: KeyMap = { leader: "Space", hints: "f", command: ":" };

/** What each key map entry starts, as the file's errors and Settings › Vim name it. */
const NAMES: Record<keyof KeyMap, string> = { leader: "the leader", hints: "hints", command: "the command line" };

/**
 * Single keys the window or vc already answers to where keys act, and what holds each; a key map can't take them.
 * Letters are compared in lower case, as the window reads them.
 */
const HELD: Record<string, string> = {
  j: "J / K, which move through lists and cards",
  k: "J / K, which move through lists and cards",
  g: "gg / G and vc's G G, G E and G S",
  h: "h and l between panes",
  l: "h and l between panes, and vc's L (the Live pane)",
  "?": "? (keyboard shortcuts)",
  s: "Needs you's S (skip) and vc's S (the screen sheet)",
  u: "Needs you's U (undo)",
  "/": "Needs you's / (the filters)",
  r: "⇧R (the recommended option)",
  v: "Review's V (viewed)",
  "[": "Review's [ ] (files)",
  "]": "Review's [ ] (files)",
  z: "vc's Z (maximize the screen)",
  i: "vc's I (the inbox list)",
  ...Object.fromEntries([..."123456789"].map((d) => [d, "1–9 (a question's option)"])),
};

const WHICH = Object.keys(NAMES) as (keyof KeyMap)[];

/** What holds `key` already, for `which` in `map`: a key of the window or vc, or another entry; null when free. */
function heldBy(key: string, which: keyof KeyMap, map: KeyMap): string | null {
  const low = key.toLowerCase();
  const other = WHICH.find((k) => k !== which && map[k].toLowerCase() === low);
  return HELD[low] ?? (other ? NAMES[other] : null);
}

/** One entry's shape: `Space` or a single character other than a space. */
function keyOf(value: unknown, which: string, at: string): string {
  if (typeof value === "string" && (value === "Space" || ([...value].length === 1 && value.trim() !== ""))) {
    return value;
  }
  throw new Error(`${at}"${which}" must be Space or one key, not ${JSON.stringify(value)}`);
}

/** The entries of `data` over `base`, each checked; an error starts with `at`, the file it came from, if any. */
function keyMapOf(data: Record<string, unknown>, base: KeyMap, at: string): KeyMap {
  const unknown = Object.keys(data).find((k) => !WHICH.some((w) => w === k));
  if (unknown !== undefined) throw new Error(`${at}there is no key "${unknown}" to rebind`);
  const { leader = base.leader, hints = base.hints, command = base.command } = data;
  const map = {
    leader: keyOf(leader, "leader", at),
    hints: keyOf(hints, "hints", at),
    command: keyOf(command, "command", at),
  };
  for (const which of WHICH) {
    const held = heldBy(map[which], which, map);
    if (held) throw new Error(`${at}${map[which]} can't start ${NAMES[which]}: ${held} has it`);
  }
  return map;
}

/**
 * The key map, with the default for any key not set. Throws on a file that isn't a key map, or that gives a key
 * something else holds, naming what holds it.
 */
export async function readKeyMap(file: string): Promise<KeyMap> {
  const data = await readJsonFile(file);
  if (data === undefined) return { ...DEFAULT_KEY_MAP };
  if (!isObject(data)) throw new Error(`${file} is not an object`);
  return keyMapOf(data, DEFAULT_KEY_MAP, `${file}: `);
}

/** Settings › Vim's rows that rebind a key, by the entry each changes. */
export const KEY_ROWS = { leaderKey: "leader", hintKey: "hints", commandKey: "command" } as const;
export type KeyRow = keyof typeof KEY_ROWS;

/** `map` with the row's key bound to `key`, as Settings › Vim's Change sends it; throws when something holds it. */
export function rebind(map: KeyMap, row: KeyRow, key: unknown): KeyMap {
  return keyMapOf({ [KEY_ROWS[row]]: key }, map, "");
}

/** Replaces the key map in one rename. */
export async function writeKeyMap(file: string, map: KeyMap): Promise<void> {
  await writeJsonAtomic(file, map);
}

/** How long the key map must stay unchanged before it counts as saved: an editor may write it in several steps. */
const SETTLE_MS = 200;

/**
 * Calls `saved` once `file` has been written and left alone for a moment. Watches its folder, not the file: an editor
 * that saves by renaming a new file over it would end a watch on the file. Throws when the folder can't be watched.
 * Returns how to stop.
 */
export function watchKeyMap(file: string, saved: () => void, onError: (err: Error) => void): () => void {
  let settle: NodeJS.Timeout | undefined;
  const watcher = watch(dirname(file), (_event, name) => {
    if (name !== basename(file)) return;
    clearTimeout(settle);
    settle = setTimeout(saved, SETTLE_MS);
  }).on("error", onError);
  return () => {
    clearTimeout(settle);
    watcher.close();
  };
}
