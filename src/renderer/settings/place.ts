import { SECTION_NAMES } from "./section-names.js";

const names = Object.entries(SECTION_NAMES);

/**
 * Where you are in Settings: the section at the page's top, by its id, and what you search every section for. `down` is
 * how far down that section the page has yet to go, in px; null once you scroll from there yourself.
 */
export type SettingsAt = { section: string; down: number | null; query: string };
export const SETTINGS_START: SettingsAt = { section: "general", down: 0, query: "" };

/** The top of a section, for a link to it. */
export const topOf = (section: string): SettingsAt => ({ section, down: 0, query: "" });

/**
 * Settings at what was asked for: a section by its name, as the shortcuts sheet's Keyboard settings button asks, else a
 * search for `find`, such as a row's label from ⌘K. Without one, where you were last.
 */
export function settingsAt(find = ""): Partial<SettingsAt> {
  const [section] = names.find(([, name]) => name.toLowerCase() === find.trim().toLowerCase()) ?? [];
  return section ? topOf(section) : { query: find };
}

/** What the title bar calls the part of Settings that shows. */
export const partOfSettings = ({ section, query }: SettingsAt): string =>
  query.trim() ? "Search" : (names.find(([id]) => id === section)?.[1] ?? "");
