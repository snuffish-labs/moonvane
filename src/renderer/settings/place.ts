import { SECTION_NAMES } from "./section-names.js";

const names = Object.entries(SECTION_NAMES);

/** Where you are in Settings: the section picked, by its id, and what you search every section for. */
export type SettingsAt = { section: string; query: string };
export const SETTINGS_START: SettingsAt = { section: "general", query: "" };

/**
 * Settings at what was asked for: a section by its name, as the shortcuts sheet's Keyboard settings button asks, else a
 * search for `find`, such as a row's label from ⌘K. Without one, the section you were in last.
 */
export function settingsAt(find = ""): Partial<SettingsAt> {
  const [section] = names.find(([, name]) => name.toLowerCase() === find.trim().toLowerCase()) ?? [];
  return section ? { section, query: "" } : { query: find };
}

/** What the title bar calls the part of Settings that shows. */
export const partOfSettings = ({ section, query }: SettingsAt): string =>
  query.trim() ? "Search" : (names.find(([id]) => id === section)?.[1] ?? "");
