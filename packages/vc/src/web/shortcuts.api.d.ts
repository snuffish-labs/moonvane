// The types Klådler sees for `visual-companion/shortcuts`.

/** One of the session's keys, as the user bound it: "Back to CLI", group "App", keys "⇧⌘E". */
export declare interface SessionShortcut {
  group: string;
  name: string;
  keys: string;
}

/** The session view's keys (its app hotkeys with the user's rebindings, then the pane's under "Pane"). */
export declare function sessionShortcuts(): SessionShortcut[];
