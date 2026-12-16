// The palette's items (plan M2 P1): what ⌘K can jump to or run, and the search over them.

import type { Waiting } from "../../needs-you.js";
import { fuzzyScore } from "../fuzzy.js";
import { modKey } from "../keys.js";
import { summaryOf } from "../needs-you/NeedsYou.js";
import { SECTIONS } from "../settings/SettingsView.js";
import { OPEN_MESSAGES } from "../window/messages.js";
import { HISTORY, NEEDS_YOU, type SessionEntry } from "../window/Window.js";
import type { PastRecord } from "./records.js";

/** The palette's groups, in the order it lists them (docs/design/README.md, "Palette"). */
export const PALETTE_GROUPS = ["Needs you", "Sessions", "Screens and decisions", "Commands", "Settings"] as const;
export type PaletteGroup = (typeof PALETTE_GROUPS)[number];

/** One thing the palette can jump to or run. */
export interface PaletteItem {
  /** Unique across the palette. */
  id: string;
  group: PaletteGroup;
  label: string;
  /** A second, quieter line: the session a card is in, a session's state and folder, a setting's section. */
  detail?: string;
  /** Other words that find the item, not shown. */
  keywords?: string;
  /** The item's own key chip, when it has one. */
  keys?: string;
  run: () => void;
}

/**
 * The items whose label, keywords or detail fuzzy-match `query` (see fuzzyScore), best first: each group ranked by
 * score, and the groups by their best match. Ties keep the items' and the groups' own order, so an empty query lists
 * everything in group order.
 */
export function findItems(items: readonly PaletteItem[], query: string): PaletteItem[] {
  const scored = items.flatMap((item) => {
    const score = fuzzyScore(query, [`${item.label} ${item.keywords ?? ""}`, item.detail ?? ""]);
    return score === null ? [] : [{ item, score }];
  });
  const groups = PALETTE_GROUPS.map((g) => scored.filter((s) => s.item.group === g).sort((a, b) => b.score - a.score));
  // Array sort is stable, so groups that match as well keep the palette's order.
  groups.sort((a, b) => (b[0]?.score ?? 0) - (a[0]?.score ?? 0));
  return groups.flatMap((g) => g.map((s) => s.item));
}

/** The palette's tabs: everything, or one group. Tab and ⇧Tab step through them. */
const PALETTE_TABS = ["All", ...PALETTE_GROUPS] as const;
export type PaletteTab = (typeof PALETTE_TABS)[number];

/**
 * The tabs the palette offers for `found` (already searched): every tab until something is typed, then All and each
 * group with a match, with how many matches each lists.
 */
export function paletteTabs(found: readonly PaletteItem[], query: string): { tab: PaletteTab; count: number | null }[] {
  if (!query.trim()) return PALETTE_TABS.map((tab) => ({ tab, count: null }));
  const groups = PALETTE_GROUPS.map((tab) => ({ tab, count: found.filter((item) => item.group === tab).length }));
  return [{ tab: "All", count: found.length }, ...groups.filter((g) => g.count > 0)];
}

/** The tab after `tab` in `tabs`, or before it with `back`, wrapping round. */
export function nextTab(tabs: readonly PaletteTab[], tab: PaletteTab, back: boolean): PaletteTab {
  const at = tabs.indexOf(tab) + (back ? -1 : 1);
  return tabs[(at + tabs.length) % tabs.length] ?? "All";
}

/** How many of each group All lists before anything is typed: the newest, so the list stays short. */
export const RECENT = 5;

/**
 * What a tab lists of `found` (already searched, in group order): one group's items, or under All every group, cut
 * to its first RECENT items until something is typed. `more` counts what All left out of each group.
 */
export function tabItems(
  found: readonly PaletteItem[],
  tab: PaletteTab,
  query: string,
): { shown: PaletteItem[]; more: Map<PaletteGroup, number> } {
  const more = new Map<PaletteGroup, number>();
  if (tab !== "All") return { shown: found.filter((item) => item.group === tab), more };
  if (query.trim()) return { shown: [...found], more };
  const shown = PALETTE_GROUPS.flatMap((g) => {
    const rows = found.filter((item) => item.group === g);
    if (rows.length > RECENT) more.set(g, rows.length - RECENT);
    return rows.slice(0, RECENT);
  });
  return { shown, more };
}

/** What the window gives the palette to list and do. */
export interface PaletteContext {
  mac: boolean;
  queue: readonly Waiting[];
  sessions: readonly SessionEntry[];
  /** Session ids in the order they were shown, most recent first; the one shown now comes first. */
  visited: readonly string[];
  /** The selected session's id, for its Review tab; null with none selected. */
  session: string | null;
  sessionName(id: string): string;
  /** Past sessions' screens and decision records. */
  records: readonly PastRecord[];
  /** Goes on with a past session, as History's Reopen does. */
  reopen(sessionId: string): void;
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
 * The sessions to jump to, the one shown before this one first: the others shown most recent first, then those never
 * shown in sidebar order, and the one shown now last, since jumping to it goes nowhere.
 */
function recentFirst(sessions: readonly SessionEntry[], visited: readonly string[]): SessionEntry[] {
  const [now, ...before] = visited;
  const rank = (s: SessionEntry) => {
    if (s.id === now) return Number.MAX_SAFE_INTEGER;
    const at = before.indexOf(s.id);
    return at === -1 ? before.length : at;
  };
  // Array sort is stable, so sessions of the same rank keep the sidebar's order.
  return [...sessions].sort((a, b) => rank(a) - rank(b));
}

/**
 * Every item the palette lists: the cards that wait, the sessions, past sessions' screens and decision records (each
 * reopening its session), the window's commands with their keys, then every Settings row, which opens Settings
 * searching for that row.
 */
export function paletteItems(c: PaletteContext): PaletteItem[] {
  const cards = c.queue.map((w) => ({
    id: `card-${w.card.id}`,
    group: "Needs you" as const,
    label: summaryOf(w.card),
    detail: c.sessionName(w.sessionId),
    run: () => c.openCard(w),
  }));
  const sessions = recentFirst(c.sessions, c.visited).map((s) => {
    // ⌘1–9 follow the sidebar's order, whatever order the palette lists them in.
    const i = c.sessions.indexOf(s);
    return {
      id: `session-${s.id}`,
      group: "Sessions" as const,
      label: s.name,
      detail: `${s.status} · ${s.path}`,
      ...(i < 9 ? { keys: modKey(c.mac, String(i + 1)) } : {}),
      run: () => c.select(s.id),
    };
  });
  const records = c.records.map((r) => ({
    id: r.id,
    group: "Screens and decisions" as const,
    label: r.label,
    detail: r.detail,
    run: () => c.reopen(r.sessionId),
  }));
  const command = (id: string, label: string, keys: string, run: () => void, keywords?: string): PaletteItem => ({
    id: `command-${id}`,
    group: "Commands",
    label,
    ...(keywords ? { keywords } : {}),
    keys,
    run,
  });
  const review = c.session ? [command("review", "Show the Review tab", modKey(c.mac, "R", true), c.review)] : [];
  return [
    ...cards,
    ...sessions,
    ...records,
    // "new" is how docs/design/README.md says to start a session from the palette.
    command("new", "Start a session", modKey(c.mac, "N"), c.newSession, "new session"),
    command("needs-you", "Show Needs you", modKey(c.mac, "0"), () => c.select(NEEDS_YOU)),
    command("next", "Go to the next card that waits", modKey(c.mac, "J"), c.next),
    command("history", "Show History", modKey(c.mac, "Y"), () => c.select(HISTORY)),
    ...review,
    command(
      "messages",
      "Show earlier messages",
      "Space E",
      () => window.dispatchEvent(new Event(OPEN_MESSAGES)),
      "status bar log",
    ),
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
