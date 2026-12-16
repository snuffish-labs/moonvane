// The palette's items (plan M2 P1): what ⌘K can jump to or run, and the search over them.

import type { Waiting } from "../../needs-you.js";
import { modKey } from "../keys.js";
import { summaryOf } from "../needs-you/NeedsYou.js";
import { SECTIONS } from "../settings/SettingsView.js";
import { HISTORY, NEEDS_YOU, type SessionEntry } from "../window/Window.js";

/** The palette's groups, in the order it lists them (docs/design/README.md, "Palette"). */
export const PALETTE_GROUPS = ["Needs you", "Sessions", "Commands", "Settings"] as const;
export type PaletteGroup = (typeof PALETTE_GROUPS)[number];

/** One thing the palette can jump to or run. */
export interface PaletteItem {
  /** Unique across the palette. */
  id: string;
  group: PaletteGroup;
  label: string;
  /** A second, quieter line: the session a card is in, a session's state and folder, a setting's section. */
  detail?: string;
  /** The item's own key chip, when it has one. */
  keys?: string;
  run: () => void;
}

/** The items whose label or detail holds every word of `query` (any case), in group order. */
export function findItems(items: readonly PaletteItem[], query: string): PaletteItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = items.filter((item) => {
    const text = `${item.label} ${item.detail ?? ""}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  return PALETTE_GROUPS.flatMap((g) => found.filter((item) => item.group === g));
}

/** What the window gives the palette to list and do. */
export interface PaletteContext {
  mac: boolean;
  queue: readonly Waiting[];
  sessions: readonly SessionEntry[];
  /** The selected session's id, for its Review tab; null with none selected. */
  session: string | null;
  sessionName(id: string): string;
  openCard(item: Waiting): void;
  select(id: string): void;
  newSession(): void;
  next(): void;
  review(): void;
  shortcuts(): void;
  /** Opens Settings; with `find`, searching for it. */
  settings(find?: string): void;
}

/**
 * Every item the palette lists: the cards that wait, the sessions, the window's commands with their keys, then every
 * Settings row, which opens Settings searching for that row.
 */
export function paletteItems(c: PaletteContext): PaletteItem[] {
  const cards = c.queue.map((w) => ({
    id: `card-${w.card.id}`,
    group: "Needs you" as const,
    label: summaryOf(w.card),
    detail: c.sessionName(w.sessionId),
    run: () => c.openCard(w),
  }));
  const sessions = c.sessions.map((s, i) => ({
    id: `session-${s.id}`,
    group: "Sessions" as const,
    label: s.name,
    detail: `${s.status} · ${s.path}`,
    ...(i < 9 ? { keys: modKey(c.mac, String(i + 1)) } : {}),
    run: () => c.select(s.id),
  }));
  const command = (id: string, label: string, keys: string, run: () => void): PaletteItem => ({
    id: `command-${id}`,
    group: "Commands",
    label,
    keys,
    run,
  });
  const review = c.session ? [command("review", "Show the Review tab", modKey(c.mac, "R", true), c.review)] : [];
  return [
    ...cards,
    ...sessions,
    command("new", "Start a session", modKey(c.mac, "N"), c.newSession),
    command("needs-you", "Show Needs you", modKey(c.mac, "0"), () => c.select(NEEDS_YOU)),
    command("next", "Go to the next card that waits", modKey(c.mac, "J"), c.next),
    command("history", "Show History", modKey(c.mac, "Y"), () => c.select(HISTORY)),
    ...review,
    command("shortcuts", "Show keyboard shortcuts", "?", c.shortcuts),
    command("settings", "Open Settings", modKey(c.mac, ","), () => c.settings()),
    ...SECTIONS.flatMap((s) =>
      s.groups.flatMap((g) =>
        g.rows.map((r) => ({
          id: `setting-${r.key}`,
          group: "Settings" as const,
          label: r.label,
          detail: s.title,
          run: () => c.settings(r.label),
        })),
      ),
    ),
  ];
}
