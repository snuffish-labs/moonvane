import { SECTIONS } from "./sections.js";

/** Where you are in Settings: the section picked, by its id, and what you search every section for. */
export type SettingsAt = { section: string; query: string };
export const SETTINGS_START: SettingsAt = { section: "general", query: "" };

/**
 * Settings at what was asked for: a section by its name, as the shortcuts sheet's Keyboard settings button asks, else a
 * search for `find`, such as a row's label from ⌘K. Without one, the section you were in last.
 */
export function settingsAt(find = ""): Partial<SettingsAt> {
  const named = SECTIONS.find((s) => s.title.toLowerCase() === find.trim().toLowerCase());
  return named ? { section: named.id, query: "" } : { query: find };
}

/** What the title bar calls the part of Settings that shows. */
export const partOfSettings = ({ section, query }: SettingsAt): string =>
  query.trim() ? "Search" : (SECTIONS.find((s) => s.id === section)?.title ?? "");
