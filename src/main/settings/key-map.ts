// Your key map (decisions 0022 and 1997): `keys.json` in the profile has the key of each shortcut you changed, by the
// shortcut's id. No Electron import, so tests read real files.

import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { DEFAULT_KEYS, type ShortcutId } from "../../shared/default-keys.js";
import { editsText, fitsMenu, isSign, type KeyMap, keyText } from "../../shared/key-map.js";
import { holderOf } from "../../shared/shortcut-list.js";
import { watchFile } from "../app/watch-file.js";

/** What `keys.json` says, each value as it stands there. */
export type KeysFile = Record<string, unknown>;

/** The keys a file comes to, and what is wrong with each entry that couldn't be used, by its id. */
export type ReadKeys = { keys: KeyMap; wrong: ReadonlyMap<string, string> };

const HAS_CTRL = /^(\w+\+)*ctrl\+/i;

const isId = (id: string): id is ShortcutId => Object.hasOwn(DEFAULT_KEYS, id);

/**
 * What a key map couldn't have while MoonVane checked it against a short list of its own. A file from then may start
 * hints with a key that only some views have, such as T, and goes on working.
 */
const ALWAYS_REFUSED = "?/[]123456789GHIJKLORSUVZ";
const VIM: readonly string[] = ["leader", "hints", "command"] satisfies ShortcutId[];

/** What these act on is a text field you write in, so their keys come from inside one. */
const WHILE_TYPING: readonly ShortcutId[] = [
  ...(["handoff.save", "plan.save", "review.suggest", "write.markdown", "library.save"] as const),
];

/**
 * Shortcuts that came, or whose own key changed, after a file could have their key, and the key each has instead while
 * another one in the file has it, or else the first of the F keys that is free: a key you chose goes on working.
 * History's is the key it had before ⌘H.
 */
const CAME_LATER = {
  "window.history": "Mod+Y",
  "window.sessionBelow": "Mod+Alt+Shift+J",
  "window.sessionAbove": "Mod+Alt+Shift+K",
  "window.pipelines": "Mod+Alt+Shift+I",
  "window.library": "Mod+Alt+Shift+Y",
  "library.view": "Shift+V",
  "library.find": "Mod+Alt+F",
  "library.rename": "Mod+Alt+R",
  "library.delete": "Mod+Shift+Backspace",
  "library.edit": "Mod+Alt+E",
  "library.save": "Mod+Alt+S",
} as const satisfies Partial<KeyMap>;
const F_KEYS = [2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `F${n}`);

/** Keys that mean one thing in every app, and those that go ahead: no shortcut can have them. */
const NEVER = /(^|\+)(Enter|Tab|Escape|Arrow\w+|Home|End|Page\w+|ContextMenu)$/;

/** Keys of the application menu's own items (`appMenuTemplate`), which come before the window's. */
const MENU: Record<string, string> = {
  "Mod+C": "Copy",
  "Mod+V": "Paste",
  "Mod+Shift+V": "Paste and match style",
  "Mod+X": "Cut",
  "Mod+A": "Select all",
  "Mod+Z": "Undo",
  "Mod+Shift+Z": "Redo",
  "Mod+Q": "Quit",
  "Mod+W": "Close window",
  "Mod+M": "Minimize",
};
// Hide MoonVane is in the menu without a key: ⌘H shows History (decision 2824).
const MAC_MENU: Record<string, string> = {
  "Mod+Alt+H": "Hide others",
  "Mod+Alt+I": "Developer tools",
  "Mod+Ctrl+F": "Full screen",
};
const OTHER_MENU: Record<string, string> = { "Mod+Shift+I": "Developer tools", F11: "Full screen" };

/** A key as you may write it, as `DEFAULT_KEYS` does: `f` is F, and the modifiers stand in any order. Null for no key. */
function keyFrom(value: unknown, mac: boolean): string | null {
  if (typeof value !== "string") return null;
  const [, before = "", last = ""] = /^((?:(?:mod|ctrl|alt|shift)\+)*)(.+)$/i.exec(value.trim()) ?? [];
  const has = (mod: string) => before.toLowerCase().includes(`${mod}+`);
  if (has("ctrl") && !mac) return null;
  const isLetter = /^\p{L}$/u.test(last);
  const isNamed = /^(\d|Space|Backspace|Delete|Insert|F([1-9]|1\d|2[0-4]))$/.test(last) || NEVER.test(last);
  if (!isLetter && !isSign(last) && !isNamed) return null;
  // ⇧ with a digit types a sign, and a sign says by itself that ⇧ is down.
  if (has("shift") && /^\d$/.test(last)) return null;
  const mods = [
    has("mod") && "Mod+",
    has("ctrl") && "Ctrl+",
    has("alt") && "Alt+",
    has("shift") && !isSign(last) && "Shift+",
  ];
  return mods.filter(Boolean).join("") + (isLetter ? last.toUpperCase() : last);
}

/** Why `id` can't have `key`, whatever the other shortcuts have; null when it can. */
function unfit(id: ShortcutId, key: string, mac: boolean): string | null {
  if (NEVER.test(key)) return "it means the same in every app";
  if (key === "Space" && !VIM.includes(id)) return "it presses what has the focus";
  // Which one goes by the layout, so the key as it is written here would never come.
  if (mac && /(^|\+)Alt\+(Shift\+)?[^A-Z\d]$/u.test(key)) return "⌥ makes another sign or letter of it";
  const item = MENU[key] ?? (mac ? MAC_MENU : OTHER_MENU)[key];
  if (item) return `it is ${item} in the menu`;
  if (WHILE_TYPING.includes(id) && editsText(key))
    return `you press it while you type, and ${keyText(key, mac)} changes the text`;
  if (id === "window.nextCardAnywhere" && !fitsMenu(key))
    return `it works in every app, so it must be an F key, or one of A to Z or a digit with ${mac ? "⌘, ⌃ or ⌥" : "Ctrl or Alt"}`;
  return null;
}

/** What has the key of `id` already, in a sentence's end; null when it is free. */
function takenBy(id: ShortcutId, keys: KeyMap): string | null {
  const holder = holderOf(id, keys[id], keys);
  return holder && `“${holder.name}” in ${holder.tab} has it`;
}

/** Whether an older MoonVane took this key for the leader, hints or the command line, so a file may still have it. */
const isFromBefore = (id: ShortcutId, key: string, keys: KeyMap) =>
  VIM.includes(id) &&
  key.length === 1 &&
  !ALWAYS_REFUSED.includes(key) &&
  VIM.every((other) => other === id || keys[other as ShortcutId] !== key);

/** The key one entry of the file asks for, or what is wrong with it by itself. */
function entryOf(id: string, value: unknown, mac: boolean): { key: string } | { wrong: string } {
  if (!isId(id)) return { wrong: `there is no shortcut "${id}"` };
  const key = keyFrom(value, mac);
  if (!key && !mac && typeof value === "string" && HAS_CTRL.test(value))
    return { wrong: `"${id}" can't be "${value}": only a Mac has Ctrl beside Mod, so write Mod for Ctrl` };
  if (!key) return { wrong: `"${id}" must be a key, such as F2, R or Mod+Shift+R, not ${JSON.stringify(value)}` };
  const why = unfit(id, key, mac);
  return why ? { wrong: `"${id}" can't be ${keyText(key, mac)}: ${why}` } : { key };
}

/**
 * The keys that `file` comes to. An entry that can't be used leaves its shortcut on its own key, and of two that ask
 * for the same one the first gets it.
 */
export function keysIn(file: KeysFile, mac: boolean): ReadKeys {
  const keys: KeyMap = { ...DEFAULT_KEYS };
  const wrong = new Map<string, string>();
  const asked: ShortcutId[] = [];
  for (const [id, value] of Object.entries(file)) {
    const entry = entryOf(id, value, mac);
    if ("wrong" in entry) wrong.set(id, entry.wrong);
    else if (isId(id)) {
      keys[id] = entry.key;
      asked.unshift(id);
    }
  }
  for (const id of Object.keys(CAME_LATER) as (keyof typeof CAME_LATER)[])
    if (!asked.includes(id) && takenBy(id, keys))
      keys[id] = [CAME_LATER[id], ...F_KEYS].find((key) => !holderOf(id, key, keys)) ?? DEFAULT_KEYS[id];
  const clash = () =>
    asked.find((id) => keys[id] !== DEFAULT_KEYS[id] && takenBy(id, keys) && !isFromBefore(id, keys[id], keys));
  // One that goes back to its own key may have it taken by another that asked for it, which then goes back too.
  for (let id = clash(); id; id = clash()) {
    wrong.set(id, `"${id}" can't be ${keyText(keys[id], mac)}: ${takenBy(id, keys)}`);
    keys[id] = DEFAULT_KEYS[id];
  }
  return { keys, wrong };
}

/** What the file says; nothing when there is none. Throws when it can't be read as an object. */
export async function readKeysFile(file: string): Promise<KeysFile> {
  const data = await readJsonFile(file);
  if (data === undefined) return {};
  if (!isObject(data)) throw new Error(`${file} is not an object`);
  return data;
}

/**
 * `file` with `id` on the key `value`, or on its own key again with null, as Settings changes it. The other entries stay
 * as they are, also one that can't be used. Throws when `id` can't have the key, naming what has it.
 */
export function withKey(file: KeysFile, id: string, value: unknown, mac: boolean): KeysFile {
  if (!isId(id)) throw new Error(`there is no shortcut "${id}"`);
  const key = value === null ? DEFAULT_KEYS[id] : keyFrom(value, mac);
  if (!key) throw new Error(`${JSON.stringify(value)} is no key a shortcut can have`);
  const why = unfit(id, key, mac);
  if (why) throw new Error(`${keyText(key, mac)} can't be used: ${why}`);
  const taken = takenBy(id, { ...keysIn(file, mac).keys, [id]: key });
  if (taken) throw new Error(`${keyText(key, mac)} is taken: ${taken}`);
  const { [id]: _before, ...rest } = file;
  return key === DEFAULT_KEYS[id] ? rest : { ...rest, [id]: key };
}

/** Replaces the key map in one rename. */
export async function writeKeysFile(file: string, data: KeysFile): Promise<void> {
  await writeJsonAtomic(file, data);
}

/** How long the key map must stay unchanged before it counts as saved: an editor may write it in several steps. */
const SETTLE_MS = 200;

/**
 * Calls `saved` once `file` has been written and left alone for a moment. Throws when its folder can't be watched.
 * Returns how to stop.
 */
export function watchKeyMap(file: string, saved: () => void, onError: (err: Error) => void): () => void {
  let settle: NodeJS.Timeout | undefined;
  const changed = () => {
    clearTimeout(settle);
    settle = setTimeout(saved, SETTLE_MS);
  };
  const stop = watchFile(file, changed, onError);
  return () => {
    clearTimeout(settle);
    stop();
  };
}
