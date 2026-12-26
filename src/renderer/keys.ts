// MoonVane's window keys in one place (plan M2 S4): what the window answers to. What the `?` sheet lists is
// in `shortcuts/shortcut-groups.ts`, which loads with it.

/** A view's scope, which the `?` sheet opens on; Space is a tab of its own that no view opens on. */
export type ShortcutScope =
  "Everywhere" | "Needs you" | "PRs" | "Session" | "Coordinator" | "Surface" | "Review" | "DevOps";

/** The key pressed with ⌘ on a Mac, or Ctrl elsewhere, "⇧" first with Shift ("⇧r"); null for anything else. */
export function windowKey(e: KeyboardEvent, mac: boolean): string | null {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  return mod && !e.altKey ? `${e.shiftKey ? "⇧" : ""}${e.key.toLowerCase()}` : null;
}

/** Whether a key press is `key` from the key map: Space, or that character, a letter in either case. */
export function pressed(e: KeyboardEvent, key: string): boolean {
  return key === "Space" ? e.key === " " : e.key.toLowerCase() === key.toLowerCase();
}

/** A key map key as the window's key chips write it: Space, or a letter in capitals as on the keycap. */
export const keyLabel = (key: string) => (key === "Space" ? "Space" : key.toUpperCase());

/** Inputs that take no text: a key pressed on one is still a shortcut. */
const PICKS = /^(radio|checkbox|button|submit|reset)$/;

/** Whether a key went into a text field, where single keys are text, not shortcuts. A review's code takes no text. */
export function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return !PICKS.test(target.type);
  return (
    (target.isContentEditable && !target.closest('[aria-readonly="true"]')) ||
    /^(TEXTAREA|SELECT)$/.test(target.tagName)
  );
}

/**
 * `?` with no ⌘ or Ctrl, and not typed into a text field: single keys never act while typing. Option may be down, as
 * some Mac layouts (Swerty) type punctuation with it.
 */
export function opensShortcuts(e: KeyboardEvent): boolean {
  if (e.key !== "?" || e.metaKey || e.ctrlKey) return false;
  return !typing(e.target);
}

/** Whether this window runs on macOS, where shortcuts use ⌘ instead of Ctrl. */
export const isMac = () => typeof navigator !== "undefined" && (navigator.userAgent?.includes("Macintosh") ?? false);

/** The chip for a ⌘ (Ctrl) key: ⌘N and ⇧⌘R on a Mac, CtrlN and Ctrl⇧R elsewhere. */
export function modKey(mac: boolean, key: string, shift = false): string {
  if (mac) return `${shift ? "⇧" : ""}⌘${key}`;
  return `Ctrl${shift ? "⇧" : ""}${key}`;
}

/** The chip for an ⌥ (Alt) key: ⌥↵ on a Mac, Alt↵ elsewhere. */
export const altKey = (mac: boolean, key: string) => `${mac ? "⌥" : "Alt"}${key}`;

/** The chip for ⌥⌘N, which starts a session in the shown session's folder: CtrlAltN off a Mac, as ⌥⌘J's is. */
export const startsHereKey = (mac: boolean) => (mac ? "⌥⌘N" : "CtrlAltN");

/** Whether a key press is ⌥⌘N (Ctrl+Alt+N off a Mac); `code`, since Option+N types a dead key on a Mac. */
export function startsHere(e: KeyboardEvent, mac: boolean): boolean {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  // Windows sends AltGr as Ctrl+Alt, so without this AltGr+N (ń on a Polish layout) would start a session.
  return mod && e.altKey && !e.shiftKey && !e.getModifierState("AltGraph") && e.code === "KeyN";
}

/** One key the panel lists: the key after Space, what it does, and the ⌘ key that does the same, if any. */
export interface LeaderRow {
  key: string;
  name: string;
  also: string;
  /** Acts on the shown session, so it does nothing while none is shown. */
  off: boolean;
}

export interface LeaderGroup {
  title: string;
  rows: LeaderRow[];
}

/**
 * The Space leader's keys (plan M2 K3, decision 0016): the which-key panel's columns, in the board's order. `review`:
 * a teammate's pull request is open, for zen mode.
 */
export function leaderGroups(
  mac: boolean,
  session: boolean,
  panes: boolean,
  review: boolean,
  message = session,
): LeaderGroup[] {
  const row = (key: string, name: string, also = "", off = false): LeaderRow => ({ key, name, also, off });
  return [
    {
      title: "Go to",
      rows: [
        row("n", "Needs you", modKey(mac, "0")),
        row("j", "Next card that waits", modKey(mac, "J")),
        row("p", "Pull requests", modKey(mac, "P", true)),
        row("d", "DevOps", modKey(mac, "D", true)),
        row("y", "History", modKey(mac, "Y")),
        row("o", "Home", modKey(mac, "N", true)),
        row("1–9", "Workspace 1 to 9", modKey(mac, "1–9")),
      ],
    },
    {
      title: "Session",
      rows: [
        row("s", "Start a session", modKey(mac, "N")),
        row("r", "Review or the session", modKey(mac, "R", true), !session),
        row("a", "Subagents", modKey(mac, "A", true), !session),
        row("m", "Message box", modKey(mac, "L"), !message),
      ],
    },
    {
      title: "Window",
      rows: [
        row("h", "Focus the pane on the left"),
        row("l", "Focus the pane on the right"),
        row("w", "Pane keys", "", !panes),
        row("z", "Zen mode", "⇧Z", !review),
        row("b", "Fold or unfold the sidebar", modKey(mac, "B", true)),
        row("t", "Light or dark"),
        row(",", "Settings", modKey(mac, ",")),
      ],
    },
    {
      title: "More",
      rows: [
        row(":", "Command line"),
        row("e", "Earlier messages"),
        row("f", "Send feedback", modKey(mac, "F", true)),
        row("?", "Every key"),
      ],
    },
  ];
}

/**
 * The panel after Space w (plan M8 WS5, board *Workspace · A*): keys for the shown session's workspace. After Space w
 * m, the panes it can go into.
 */
export function paneGroups(typed: "w" | "wm"): LeaderGroup[] {
  const row = (key: string, name: string): LeaderRow => ({ key, name, also: "", off: false });
  if (typed === "wm") {
    return [
      {
        title: "Into the pane",
        rows: [row("h", "On the left"), row("j", "Below"), row("k", "Above"), row("l", "On the right")],
      },
    ];
  }
  return [
    {
      title: "Focus",
      rows: [
        row("h", "The pane on the left"),
        row("j", "The pane below"),
        row("k", "The pane above"),
        row("l", "The pane on the right"),
      ],
    },
    {
      title: "Move to the side",
      rows: [
        row("H", "Left of the layout"),
        row("J", "Foot of the layout"),
        row("K", "Top of the layout"),
        row("L", "Right of the layout"),
      ],
    },
    {
      title: "Split",
      rows: [row("v", "Its tab out to the right"), row("s", "Its tab out below"), row("m", "Into a pane, as a tab")],
    },
    {
      title: "Pane",
      rows: [
        row("x", "To a row of its own"),
        row("=", "Even out the sizes"),
        row("z", "Maximize or restore it"),
        row("f", "Maximize the stage or the plan"),
      ],
    },
  ];
}
