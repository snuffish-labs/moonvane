// Klådler's own settings (plan M2, Settings): one settings.json in its profile. Claude Code's settings stay in Claude
// Code's files; this holds only what Klådler itself decides. No Electron import, so tests read and write real files.

import { readFile, rename, writeFile } from "node:fs/promises";

export const THEMES = ["system", "mocha", "latte"] as const;
export type Theme = (typeof THEMES)[number];

export type Settings = {
  /** System follows the OS; Mocha and Latte pin the whole app, vc's panes and screens included. */
  theme: Theme;
};

export const DEFAULT_SETTINGS: Settings = { theme: "system" };

/** The settings, with the default for any not set yet. Throws on a file that isn't Klådler's settings. */
export async function readSettings(file: string): Promise<Settings> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { ...DEFAULT_SETTINGS };
    throw err;
  }
  const data: unknown = JSON.parse(text);
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error(`${file} is not an object`);
  const { theme = DEFAULT_SETTINGS.theme } = data as Record<string, unknown>;
  return { theme: themeOf(theme) };
}

/** Replaces the file in one step, so a crash mid-write leaves the old settings, not half a file. */
export async function writeSettings(file: string, settings: Settings): Promise<void> {
  const tmp = `${file}.tmp`;
  await writeFile(tmp, `${JSON.stringify(settings, null, 2)}\n`);
  await rename(tmp, file);
}

/** One change from the Settings window, checked where it enters main. */
export function changeOf(key: unknown, value: unknown): Partial<Settings> {
  if (key === "theme") return { theme: themeOf(value) };
  throw new Error(`There is no setting "${String(key)}"`);
}

/** Electron's `nativeTheme.themeSource` for a theme: it sets `prefers-color-scheme` in every window and frame. */
export function themeSource(theme: Theme): "system" | "dark" | "light" {
  return theme === "mocha" ? "dark" : theme === "latte" ? "light" : "system";
}

function themeOf(value: unknown): Theme {
  const known = THEMES.find((t) => t === value);
  if (!known) throw new Error(`The theme must be one of ${THEMES.join(", ")}`);
  return known;
}
