import {
  type CustomHotkeys,
  defineAppHotkeys,
  formatForDisplay,
  type Hotkey,
  type PlatformHotkeys,
  resolvePlatformHotkey,
} from "@tanstack/react-hotkeys";
import { DOUBLE_ESC_MS } from "../../shared/frame-protocol";
import { PANE_KEYS } from "./pane-keys";

/**
 * Every app shortcut, declared up front so the cheat sheet lists them all and the user can rebind them.
 * `Mod` is Cmd on macOS and Ctrl elsewhere. The rail keys use physical codes: they sit next to each other
 * on every layout, whatever character they type.
 */
export const appHotkeys = defineAppHotkeys({
  "chat.focus": { hotkey: "Mod+L", meta: { name: "Focus the message box", group: "Chat" } },
  "chat.stop": { hotkey: "Mod+.", meta: { name: "Stop Claude", group: "Chat" } },
  "chat.top": {
    hotkey: ["G", "G"],
    meta: { name: "Scroll the chat to the top", group: "Chat" },
    options: { timeout: 800 },
  },
  "chat.end": {
    hotkey: ["G", "E"],
    meta: { name: "Scroll the chat to the end", group: "Chat" },
    options: { timeout: 800 },
  },
  "screen.send": { hotkey: "Mod+Shift+Enter", meta: { name: "Send the screen to Claude", group: "Screen" } },
  "screen.back": { hotkey: "Alt+[BracketLeft]", meta: { name: "Step back to the previous topic", group: "Screen" } },
  "screen.forward": { hotkey: "Alt+[BracketRight]", meta: { name: "Step forward to the next topic", group: "Screen" } },
  // Arrow pair for the same steps: Alt keeps them out of text fields, where Alt+Arrow moves by word.
  "screen.back.arrow": {
    hotkey: "Alt+ArrowLeft",
    meta: { name: "Step back to the previous topic (arrow)", group: "Screen" },
  },
  "screen.forward.arrow": {
    hotkey: "Alt+ArrowRight",
    meta: { name: "Step forward to the next topic (arrow)", group: "Screen" },
  },
  "layout.narrower": { hotkey: "Mod+Alt+[BracketLeft]", meta: { name: "Narrow the chat", group: "Layout" } },
  "layout.wider": { hotkey: "Mod+Alt+[BracketRight]", meta: { name: "Widen the chat", group: "Layout" } },
  "layout.maximize": {
    hotkey: "Z",
    meta: { name: "Maximize the screen (hide the chat), or restore", group: "Layout" },
  },
  // Escape keys reach text fields, so this works while typing; the screen frame does the same for its own fields.
  // preventDefault off: a prevented first Escape no longer closes ui-sdk popups (the composer's / menu).
  "field.leave": {
    hotkey: ["Escape", "Escape"],
    meta: { name: "Leave the text field (unfocus it)", group: "App" },
    options: { timeout: DOUBLE_ESC_MS, preventDefault: false },
  },
  "app.back": { hotkey: "Mod+Shift+E", meta: { name: "Back to CLI", group: "App" } },
});

declare module "@tanstack/react-hotkeys" {
  interface Register {
    appHotkeys: typeof appHotkeys;
  }
}

const STORE_KEY = "vc.hotkeys";

export function loadCustom(): CustomHotkeys<typeof appHotkeys> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORE_KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? (parsed as CustomHotkeys<typeof appHotkeys>) : {};
  } catch {
    return {};
  }
}

export function saveCustom(custom: CustomHotkeys<typeof appHotkeys>) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(custom));
  } catch {
    // Storage blocked: the rebinding lasts for this page only.
  }
}

/** Key names the Contact sheet chips draw as symbols on every platform: Ctrl⇧E, not Ctrl+Shift+E. */
const KEY_SYMBOLS: Record<string, string> = { Shift: "⇧" };

/**
 * The platform label for a hotkey, packed tight as the key chips show it: Ctrl⇧E and Alt← on
 * Windows and Linux, ⇧⌘E on macOS, and sequence steps apart (G G).
 */
export function keyLabel(hotkey: Hotkey | PlatformHotkeys<Hotkey>, format: typeof formatForDisplay): string {
  // A binding can differ per platform; show the one for this platform.
  const binding = resolvePlatformHotkey(hotkey);
  if (!binding) return "";
  const parts = format(binding, { parts: true }) as string[] | string[][];
  const chord = (keys: string[]) => keys.map((k) => KEY_SYMBOLS[k] ?? k).join("");
  return parts.length > 0 && Array.isArray(parts[0])
    ? (parts as string[][]).map(chord).join(" ")
    : chord(parts as string[]);
}

/** One row of Klådler's shortcuts sheet: a session key, as the user bound it. */
export interface SessionShortcut {
  group: string;
  name: string;
  keys: string;
}

/**
 * The session's keys for Klådler's `?` sheet (plan M2 S4), read outside React: the app hotkeys with the user's
 * rebindings (an unassigned one is left out), then the pane's fixed keys under "Pane".
 */
export function sessionShortcuts(): SessionShortcut[] {
  const custom: CustomHotkeys<typeof appHotkeys> = loadCustom();
  const ids = Object.keys(appHotkeys) as (keyof typeof appHotkeys)[];
  const rows = ids.flatMap((id) => {
    const bound = id in custom ? custom[id] : appHotkeys[id].hotkey;
    const meta: { name?: string; group?: string } | undefined = appHotkeys[id].meta;
    const row = {
      group: meta?.group ?? "Other",
      name: meta?.name ?? id,
      keys: bound ? keyLabel(bound, formatForDisplay) : "",
    };
    return bound ? [row] : [];
  });
  return [
    ...rows,
    ...PANE_KEYS.map(({ key, name }) => ({ group: "Pane", name, keys: keyLabel(key, formatForDisplay) })),
  ];
}
