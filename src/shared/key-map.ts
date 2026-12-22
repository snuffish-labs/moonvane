// The key map's shape and defaults (decision 0022), which main and the page both read. Main reads and checks the file:
// src/main/settings/key-map.ts.

import type { VimSettings } from "./settings.js";

/** The keys a key map rebinds: each is `Space` or one character, as `KeyboardEvent.key` gives it. */
export type KeyMap = { leader: string; hints: string; command: string };

/** What the main window's Vim-style keys read: Settings › Vim's settings and the key map. */
export type VimKeys = VimSettings & { keys: KeyMap };

export const DEFAULT_KEY_MAP: KeyMap = { leader: "Space", hints: "f", command: ":" };

/** Settings › Vim's rows that rebind a key, by the entry each changes. */
export const KEY_ROWS = { leaderKey: "leader", hintKey: "hints", commandKey: "command" } as const;
export type KeyRow = keyof typeof KEY_ROWS;
