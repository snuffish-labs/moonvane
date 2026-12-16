// Klådler's window keys in one place (plan M2 S4): what the window answers to, and what the `?` sheet lists.

/** One row of the shortcuts sheet. */
export interface Shortcut {
  keys: string;
  name: string;
}

/** A column of the shortcuts sheet: where its keys work. */
export interface ShortcutGroup {
  title: string;
  rows: Shortcut[];
}

/** A session key from vc's view, as `sessionShortcuts()` gives it. */
export interface SessionKey extends Shortcut {
  group: string;
}

/** The key pressed with ⌘ on a Mac, or Ctrl elsewhere, "⇧" first with Shift ("⇧r"); null for anything else. */
export function windowKey(e: KeyboardEvent, mac: boolean): string | null {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  return mod && !e.altKey ? `${e.shiftKey ? "⇧" : ""}${e.key.toLowerCase()}` : null;
}

/** Inputs that take no text: a key pressed on one is still a shortcut. */
const PICKS = /^(radio|checkbox|button|submit|reset)$/;

/** Whether a key went into a text field, where single keys are text, not shortcuts. */
export function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return !PICKS.test(target.type);
  return target.isContentEditable || /^(TEXTAREA|SELECT)$/.test(target.tagName);
}

/** `?` with no ⌘, Ctrl or Alt, and not typed into a text field: single keys never act while typing. */
export function opensShortcuts(e: KeyboardEvent): boolean {
  if (e.key !== "?" || e.metaKey || e.ctrlKey || e.altKey) return false;
  return !typing(e.target);
}

/** What Space still does itself: it checks a box, picks a radio or flips a switch. */
const TOGGLES = 'input[type="checkbox"], input[type="radio"], [role="switch"], [role="checkbox"], [role="radio"]';

/**
 * Space with no ⌘, Ctrl, Alt or Shift, in normal mode (decision 0016): the leader. Never in a text field, a sheet or
 * popover, or on a toggle, where Space keeps its own meaning.
 */
export function opensLeader(e: KeyboardEvent): boolean {
  if (e.key !== " " || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || e.defaultPrevented) return false;
  if (typing(e.target)) return false;
  return !(e.target instanceof Element && e.target.closest(`${TOGGLES}, [role="dialog"]`));
}

/** One key after Space on the leader panel, with the ⌘ key that does the same, if there is one. */
export interface LeaderKey {
  key: string;
  name: string;
  chip?: string;
}

/** A column of the leader panel. */
export interface LeaderGroup {
  title: string;
  keys: LeaderKey[];
}

/** The keys that can follow Space (plan M2 K3, board K-leader), by column. */
export function leaderGroups(mac: boolean): LeaderGroup[] {
  return [
    {
      title: "Go to",
      keys: [
        { key: "n", name: "Needs you", chip: modKey(mac, "0") },
        { key: "j", name: "Next card that waits", chip: modKey(mac, "J") },
        { key: "p", name: "Pull requests", chip: modKey(mac, "P", true) },
        { key: "y", name: "History", chip: modKey(mac, "Y") },
        { key: "o", name: "Home", chip: modKey(mac, "N", true) },
        { key: "1–9", name: "Session 1 to 9", chip: modKey(mac, "1–9") },
      ],
    },
    {
      title: "Session",
      keys: [
        { key: "s", name: "Start a session", chip: modKey(mac, "N") },
        { key: "r", name: "Review or the session", chip: modKey(mac, "R", true) },
        { key: "m", name: "Message box" },
      ],
    },
    {
      title: "Window",
      keys: [
        { key: "h", name: "Focus the pane on the left" },
        { key: "l", name: "Focus the pane on the right" },
        { key: "t", name: "Light or dark" },
        { key: ",", name: "Settings", chip: modKey(mac, ",") },
      ],
    },
    {
      title: "More",
      keys: [
        { key: "k", name: "The palette", chip: modKey(mac, "K") },
        { key: "?", name: "Every key" },
      ],
    },
  ];
}

/** The chip for a ⌘ (Ctrl) key: ⌘N and ⇧⌘R on a Mac, CtrlN and Ctrl⇧R elsewhere. */
export function modKey(mac: boolean, key: string, shift = false): string {
  if (mac) return `${shift ? "⇧" : ""}⌘${key}`;
  return `Ctrl${shift ? "⇧" : ""}${key}`;
}

/** vc's groups by the sheet's column: the chat and layout keys act on the session, the screen and pane keys on screens. */
const SESSION_GROUPS = ["Chat", "Layout", "App"];
const SCREEN_GROUPS = ["Screen", "Pane"];

/** Every key the window has, by where it works, with the session view's keys (vc's, as the user bound them). */
export function shortcutGroups(mac: boolean, session: readonly SessionKey[]): ShortcutGroup[] {
  const of = (groups: string[]) =>
    session.filter((k) => groups.includes(k.group)).map(({ keys, name }) => ({ keys, name }));
  return [
    {
      title: "Everywhere",
      rows: [
        { keys: modKey(mac, "K"), name: "Jump with the palette" },
        { keys: modKey(mac, "N"), name: "Start a session" },
        { keys: modKey(mac, "N", true), name: "Show home: what should Claude work on?" },
        { keys: modKey(mac, "0"), name: "Show Needs you" },
        { keys: modKey(mac, "P", true), name: "Show pull requests" },
        { keys: modKey(mac, "J"), name: "Go to the next card that waits" },
        { keys: mac ? "⌥⌘J" : "CtrlAltJ", name: "Go to the next card that waits, from any app" },
        { keys: modKey(mac, "Y"), name: "Show History" },
        { keys: modKey(mac, "1–9"), name: "Show session 1 to 9" },
        { keys: modKey(mac, ","), name: "Open Settings" },
        { keys: "?", name: "Show keyboard shortcuts" },
        { keys: "Esc", name: "Leave the text field" },
        { keys: "J / K", name: "Move through the list: the sidebar, History, pull requests" },
        { keys: "gg / G", name: "Go to the list's first or last row" },
      ],
    },
    {
      title: "After Space",
      rows: [
        { keys: "Space", name: "Show the keys that can follow, at the view's foot" },
        ...leaderGroups(mac).flatMap((g) =>
          g.keys.map(({ key, name }) => ({ keys: `Space ${key.toUpperCase()}`, name })),
        ),
      ],
    },
    {
      title: "Needs you",
      rows: [
        { keys: modKey(mac, "↵"), name: "Answer the open card: allow, trust and load, or send" },
        { keys: "↵", name: "Deny, from the note" },
        { keys: "J / K", name: "Open the next or previous card" },
        { keys: "S", name: "Skip to the next card" },
        { keys: "1–9", name: "Pick a question's option" },
        { keys: "⇧R", name: "Pick the recommended option" },
        { keys: "U", name: "Undo the last answer while it waits to send" },
        { keys: "/", name: "Go to the filters" },
      ],
    },
    {
      title: "Session",
      rows: [
        { keys: modKey(mac, "R", true), name: "Show the Review tab, or the session" },
        { keys: modKey(mac, "R"), name: "Rename the session" },
        { keys: modKey(mac, "A", true), name: "Show the subagents" },
        { keys: modKey(mac, "."), name: "Stop every running subagent, in the subagents panel" },
        { keys: modKey(mac, "⌫"), name: "Archive the session" },
        { keys: "↵", name: "Send the message" },
        { keys: "↑ ↓", name: "Step through messages you sent" },
        ...of(SESSION_GROUPS),
      ],
    },
    {
      title: "Screen and changes",
      rows: [
        ...of(SCREEN_GROUPS),
        { keys: "V", name: "Mark the file viewed" },
        { keys: modKey(mac, "↵"), name: "Approve the changes" },
        { keys: modKey(mac, "↵", true), name: "Request changes" },
      ],
    },
  ];
}

/** The groups with only the rows whose name or keys hold `query` (any case); a group left empty goes. */
export function findShortcuts(groups: readonly ShortcutGroup[], query: string): ShortcutGroup[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...groups];
  return groups
    .map((g) => ({ ...g, rows: g.rows.filter((r) => `${r.name} ${r.keys}`.toLowerCase().includes(q)) }))
    .filter((g) => g.rows.length > 0);
}
