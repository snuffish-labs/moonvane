// MoonVane's window keys in one place (plan M2 S4): what the window answers to, and what the `?` sheet lists.

import type { KeyMap } from "../shared/key-map.js";
import { fuzzyScore } from "./fuzzy.js";

/** One row of the shortcuts sheet. */
export interface Shortcut {
  keys: string;
  name: string;
}

/** A tab of the shortcuts sheet: where its keys work. */
export interface ShortcutGroup {
  title: ShortcutScope | "Space";
  rows: Shortcut[];
}

/** A view's scope, which the `?` sheet opens on; Space is a tab of its own that no view opens on. */
export type ShortcutScope = "Everywhere" | "Needs you" | "PRs" | "Session" | "Screen" | "PR review" | "DevOps";

/** A session key from vc's view, as `sessionShortcuts()` gives it. */
export interface SessionKey extends Shortcut {
  group: string;
}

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

/** Whether a key went into a text field, where single keys are text, not shortcuts. */
export function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return !PICKS.test(target.type);
  return target.isContentEditable || /^(TEXTAREA|SELECT)$/.test(target.tagName);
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

/** The chip for ⌥⌘N, which starts a session in the shown session's folder: CtrlAltN off a Mac, as ⌥⌘J's is. */
export const startsHereKey = (mac: boolean) => (mac ? "⌥⌘N" : "CtrlAltN");

/** Whether a key press is ⌥⌘N (Ctrl+Alt+N off a Mac); `code`, since Option+N types a dead key on a Mac. */
export function startsHere(e: KeyboardEvent, mac: boolean): boolean {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  // Windows sends AltGr as Ctrl+Alt, so without this AltGr+N (ń on a Polish layout) would start a session.
  return mod && e.altKey && !e.shiftKey && !e.getModifierState("AltGraph") && e.code === "KeyN";
}

/** Session shortcut groups by the sheet's column: chat/layout/app keys act on the session, surface/screen/pane keys on surfaces. */
const SESSION_GROUPS = ["Chat", "Layout", "App"];
const SCREEN_GROUPS = ["Surface", "Screen", "Pane"];

/**
 * Every key the window has, by where it works, with the session view's native surface keys and the leader, hint and
 * command line keys as the key map binds them.
 */
export function shortcutGroups(mac: boolean, session: readonly SessionKey[], keys: KeyMap): ShortcutGroup[] {
  const of = (groups: string[]) =>
    session.filter((k) => groups.includes(k.group)).map(({ keys, name }) => ({ keys, name }));
  return [
    {
      title: "Everywhere",
      rows: [
        { keys: modKey(mac, "K"), name: "Jump with the palette" },
        { keys: modKey(mac, "N"), name: "Start a session" },
        { keys: modKey(mac, "N", true), name: "Show home, where a session starts" },
        { keys: startsHereKey(mac), name: "Start a session in the shown session's folder" },
        { keys: modKey(mac, "0"), name: "Show Needs you" },
        { keys: modKey(mac, "P", true), name: "Show pull requests" },
        { keys: modKey(mac, "D", true), name: "Show your work in DevOps" },
        { keys: modKey(mac, "J"), name: "Go to the next card that waits" },
        { keys: mac ? "⌥⌘J" : "CtrlAltJ", name: "Go to the next card that waits, from any app" },
        { keys: modKey(mac, "Y"), name: "Show History" },
        { keys: modKey(mac, "1–9"), name: "Show workspace 1 to 9" },
        { keys: modKey(mac, ","), name: "Open Settings" },
        { keys: "?", name: "Show keyboard shortcuts" },
        {
          keys: "⇥ / ⇧⇥",
          name: "Step through the tabs: the palette, the shortcuts sheet, DevOps, the pull requests and a pull request's review",
        },
        { keys: "⇧F10 / Menu", name: "Open the right-click menu for the focused row" },
        { keys: "Esc", name: "Leave the text field" },
        { keys: "J / K", name: "Move through the list: the sidebar, History, pull requests, DevOps" },
        { keys: "gg / G", name: "Go to the list's first or last row" },
        { keys: "L / H", name: "Step into a workspace's sessions in the sidebar, or back out" },
        { keys: "V / S / T", name: "Place the sidebar's session beside, below or as a tab of the shown one" },
        { keys: "D", name: "Show the diff since you looked, on a sidebar row that counts one" },
        { keys: "W", name: "Wrap the code block the focus is in" },
        { keys: "↵", name: "Open the code block the focus is in, large" },
        { keys: keyLabel(keys.leader), name: "Show the keys that can follow, at the view's foot" },
        { keys: keyLabel(keys.hints), name: "Label what you can click; type a label to click it" },
        { keys: keyLabel(keys.command), name: "Open the command line at the status bar" },
      ],
    },
    {
      title: "Needs you",
      rows: [
        {
          keys: modKey(mac, "↵"),
          name: "Answer the open card: allow, trust and load, send, or fix a failed build in a session",
        },
        { keys: "↵", name: "Deny, from the note" },
        { keys: "J / K", name: "Open the next or previous card" },
        { keys: "S", name: "Skip to the next card" },
        { keys: "O", name: "Open the log of the open failed build" },
        { keys: "1–9", name: "Pick a question's option" },
        { keys: "⇧R", name: "Pick the recommended option" },
        { keys: "U", name: "Undo the last answer while it waits to send" },
        { keys: "X", name: "Not now, to a mention" },
        { keys: "/", name: "Go to the filters" },
      ],
    },
    {
      title: "PRs",
      rows: [
        { keys: "↵", name: "Start the review, or work through the comments on your own" },
        { keys: "A", name: "Review the whole pull request, where ↵ shows only what was pushed since your review" },
        { keys: "N", name: "Go to the next one to review" },
        { keys: "V", name: "Open View: group, sort, and what to leave out; ⌫ in it has everything back" },
        { keys: "/", name: "Find a pull request; ↑ and ↓ move among them, ↵ opens one, Esc clears" },
        {
          keys: "R",
          name: "Sync with Azure DevOps now; have Claude read again, on an open pull request whose read failed",
        },
        {
          keys: "S",
          name: "Have Claude start on what is in the way of your own: a conflict, a failed build or comments",
        },
        { keys: "M", name: "Merge your own that is ready, once you confirm it" },
        { keys: "L / H", name: "Open the row or folded group, or close the row, then fold its group" },
      ],
    },
    {
      title: "Session",
      rows: [
        { keys: modKey(mac, "R", true), name: "Show the Review tab, or the session" },
        { keys: modKey(mac, "R"), name: "Rename the session" },
        { keys: modKey(mac, "D"), name: "Mark the session done, or not done" },
        { keys: modKey(mac, "A", true), name: "Show the subagents" },
        { keys: modKey(mac, "H", true), name: "Hand off to a new session" },
        { keys: modKey(mac, "E", true), name: "Go on with the session in a terminal" },
        { keys: modKey(mac, "S"), name: "Save the handoff, in the handoff sheet" },
        { keys: modKey(mac, "↵"), name: "Start the next session, in the handoff sheet" },
        { keys: modKey(mac, "."), name: "Stop every running subagent, in the subagents panel" },
        { keys: modKey(mac, "⌫"), name: "Archive the session" },
        { keys: "↵", name: "Send the message" },
        { keys: "↑ ↓", name: "Step through messages you sent" },
        { keys: modKey(mac, "L"), name: "Focus the message box" },
        { keys: modKey(mac, "."), name: "Stop Claude" },
        ...of(SESSION_GROUPS),
      ],
    },
    {
      title: "Screen",
      rows: [
        ...of(SCREEN_GROUPS),
        { keys: "V", name: "Mark the file viewed" },
        { keys: "C", name: "Comment on the code selected in the diff, or the lines picked from a line's +" },
        { keys: "⇧↑ / ⇧↓", name: "Pick more lines to comment on, from a line's +" },
        { keys: modKey(mac, "G"), name: "Suggest a change to the new lines, in a comment box" },
        { keys: "W", name: "Wrap the file's diff lines, or unwrap them" },
        { keys: modKey(mac, "↵"), name: "Approve the changes" },
        { keys: modKey(mac, "↵", true), name: "Request changes" },
      ],
    },
    {
      // A teammate's pull request (board V-PR): the foot lists the keys for what has the focus, this lists them all.
      title: "PR review",
      rows: [
        { keys: "V", name: "Mark the file viewed: the one the focus is in, else the next not viewed" },
        { keys: "N", name: "Go to Claude's next suggestion" },
        { keys: "A", name: "Add the suggestion to your review" },
        { keys: "E", name: "Edit the suggestion before you add it" },
        { keys: "X", name: "Discard the suggestion; in Threads, resolve the thread" },
        {
          keys: "C",
          name: "Comment on the code selected in the diff or the lines picked from a line's +, or on Overview's step",
        },
        { keys: "⇧↑ / ⇧↓", name: "Pick more lines to comment on, from a line's +" },
        { keys: modKey(mac, "G"), name: "Suggest a change to the new lines, in a comment box" },
        { keys: "↵", name: "Comment on the line, from its +; open the file, from the walkthrough" },
        {
          keys: modKey(mac, "P"),
          name: "Go to a file of the pull request, a symbol it adds or changes (@), or a line of the open file (:)",
        },
        {
          keys: modKey(mac, "L"),
          name: "Ask Claude about the lines picked in the diff, in a box under them, or with none about the pull request; in that box, ask more",
        },
        { keys: "C", name: "Turn Claude's answer in that box into your comment on the lines" },
        { keys: modKey(mac, "B"), name: "Hide or show the file tree" },
        { keys: modKey(mac, "\\"), name: "Hide or show the context rail" },
        {
          keys: modKey(mac, "↵", true),
          name: `Finish review: your drafts, your vote and Post (${modKey(mac, "↵")} too)`,
        },
        { keys: "Esc", name: "Back to the pull requests; in zen mode, out of it first" },
        { keys: "⇧C", name: "Show the chapters, or the files" },
        { keys: "]] / [[", name: "Next or previous chapter, in Chapters" },
        { keys: "]c / [c", name: "Next or previous change, across the files" },
        { keys: "]t / [t", name: "Next or previous thread" },
        { keys: "]s / [s", name: "Next or previous suggestion of Claude's" },
        { keys: "]f / [f", name: "Next or previous file" },
        { keys: "gg / G", name: "Top or bottom of the file the focus is in" },
        { keys: "gd", name: "Peek at the definition of a name in the diff; again, of the next name on the line" },
        { keys: "↵ / ⇧↵", name: "In a peek, go to the definition, or list the name's uses in the pull request" },
        { keys: "zc / zo", name: "Fold or open the change the focus is in" },
        { keys: "⇧Z", name: "Zen mode: hide the sidebar, the file tree and the context rail, or show them again" },
        { keys: "[ / ]", name: "Step through the filters, in Threads" },
        { keys: "↵", name: "In Chapters, read the chapter; in Overview, open the step or the file in Files" },
        {
          keys: "J / K",
          name: "Move through the threads, the pushes in Iterations, or the steps or files in Overview",
        },
        { keys: "N", name: "Show only what was pushed since you looked, in Overview" },
        { keys: "S", name: "Start with the riskiest file, or go on where you left off, in Overview" },
        {
          keys: "R",
          name: "Reply to the thread, in Threads; have Claude read again, in Overview after its read failed",
        },
        { keys: "↵", name: "Show the thread in Files, in Threads; open the pushes in Files, in Iterations" },
        { keys: "F / T", name: "Pick the pushes to compare from and to, in Iterations" },
        { keys: "A", name: "Show every change again, in Iterations" },
      ],
    },
    {
      title: "DevOps",
      rows: [
        { keys: "↵", name: "Open the work item" },
        {
          keys: "S",
          name: "Start a session from the work item in the list, fix its failed build, or go to the session that is open",
        },
        { keys: "R", name: "Write in the discussion, on a work item's page and in Threads" },
        { keys: "M", name: "Move the work item to another state or sprint, from its page or the board" },
        { keys: "D", name: "Have Claude draft a reply, in Threads" },
        { keys: "P", name: "Show or hide the earlier messages of a long discussion, in Threads" },
        { keys: "E", name: "Edit Claude's draft, on a work item's page and in Threads" },
        { keys: "I", name: "Edit the text of the work item, on its page" },
        { keys: "⇥ / ⇧⇥", name: "Step between My work, Sprint, Threads and All items" },
        { keys: "N", name: "Go to the next discussion that waits for you, in Threads" },
        { keys: "X", name: "Say Not now to the discussion that waits for you, or take that back, in Threads" },
        { keys: "PgUp / PgDn", name: "Scroll the picked discussion, in Threads" },
        { keys: "Esc", name: "Leave the work item for what it was opened from" },
        { keys: "C", name: "Have Claude check a work item's acceptance criteria against its pull request" },
        { keys: "D", name: "Show or hide a work item's details, in a narrow window" },
        { keys: "H", name: "Show or hide a work item's history, on its page" },
        { keys: "U", name: "Write your stand-up, in My work" },
        { keys: "O", name: "Open the log of the failed build, in My work" },
        { keys: "L / H", name: "Open an item in place, or close it, in Sprint and My work" },
        { keys: "Y", name: "Keep the open item that nobody has touched for over a month, in My work" },
        { keys: "B / X", name: "Move that item to the backlog, or close it, on a sheet you send" },
        { keys: "T", name: "Have Claude suggest the tasks of an item that has none, in Sprint" },
        { keys: "B", name: "Show the sprint as a board, or as items, in Sprint" },
        { keys: "H / L", name: "Go to the column on the left or right, on the board" },
        { keys: "[ / ]", name: "Go to the sprint before or after, in Sprint" },
        { keys: "V", name: "Group the sprint and pick what it shows, in Sprint" },
        { keys: "/", name: "Go to the find field, in All items or from a sprint without items" },
        { keys: "V", name: "Pick the order and whether done items show, in All items" },
        {
          keys: modKey(mac, "R"),
          name: "Read your work, the sprint, your discussions, all items or the open work item from Azure DevOps again",
        },
      ],
    },
    {
      title: "Space",
      rows: [
        ...leaderGroups(mac, true, true, true).flatMap((g) =>
          g.rows.map((r) => ({ keys: r.key.toUpperCase(), name: r.name })),
        ),
        { keys: "W H / J / K / L", name: "Focus the pane that way" },
        { keys: "W ⇧H / ⇧J / ⇧K / ⇧L", name: "Move the session to that side of the layout" },
        { keys: "W M H / J / K / L", name: "Move the session into the pane that way, as a tab" },
        { keys: "W V / S", name: "Split the pane's tab out to the right, or below" },
        { keys: "W X", name: "Move the session to a row of its own" },
        { keys: "W =", name: "Even out the pane sizes" },
        { keys: "W Z", name: "Maximize the pane, or restore it" },
        { keys: "W F", name: "Maximize the stage or the plan beside the chat, or restore it" },
      ],
    },
  ];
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
export function leaderGroups(mac: boolean, session: boolean, panes: boolean, review: boolean): LeaderGroup[] {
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
        row("m", "Message box", modKey(mac, "L"), !session),
      ],
    },
    {
      title: "Window",
      rows: [
        row("h", "Focus the pane on the left"),
        row("l", "Focus the pane on the right"),
        row("w", "Pane keys", "", !panes),
        row("z", "Zen mode", "⇧Z", !review),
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

/**
 * The groups with only the rows whose name or keys fuzzy-match `query` (see fuzzyScore), best first in each group; a
 * group left empty goes.
 */
export function findShortcuts(groups: readonly ShortcutGroup[], query: string): ShortcutGroup[] {
  if (!query.trim()) return [...groups];
  return groups
    .map((g) => ({
      ...g,
      rows: g.rows
        .flatMap((r) => {
          const score = fuzzyScore(query, [r.name, r.keys]);
          return score === null ? [] : [{ r, score }];
        })
        .sort((a, b) => b.score - a.score)
        .map(({ r }) => r),
    }))
    .filter((g) => g.rows.length > 0);
}
