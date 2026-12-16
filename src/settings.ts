// Klådler's own settings (plan M2, Settings): one settings.json in its profile. Claude Code's settings stay in Claude
// Code's files; this holds only what Klådler itself decides. No Electron import, so tests read and write real files.

import { readFile, rename, writeFile } from "node:fs/promises";

export const THEMES = ["system", "mocha", "latte"] as const;
export type Theme = (typeof THEMES)[number];

/** The usage percentages the footer's meters can warn at; the Settings row offers these and Off. */
export const USAGE_WARNINGS = [50, 80, 90] as const;

export type Settings = {
  /** System follows the OS; Mocha and Latte pin the whole app, vc's panes and screens included. */
  theme: Theme;
  /**
   * Folders whose project settings the user trusted for good, by the fingerprint of those settings then (core's
   * `trustFingerprint`); a session asks again once they change. Written from the trust card, never from the window.
   */
  trustedFolders: Record<string, string>;
  /** Whether ⌥⌘J (Ctrl+Alt+J) brings Klådler forward on the next waiting card from any app. */
  systemJump: boolean;
  /** The use of a plan window, in percent, at which its meter turns amber; null warns only when the plan does. */
  usageWarning: number | null;
};

export const DEFAULT_SETTINGS: Settings = { theme: "system", trustedFolders: {}, systemJump: true, usageWarning: 80 };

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
  const {
    theme = DEFAULT_SETTINGS.theme,
    trustedFolders = {},
    systemJump = DEFAULT_SETTINGS.systemJump,
    usageWarning = DEFAULT_SETTINGS.usageWarning,
  } = data as Record<string, unknown>;
  if (typeof systemJump !== "boolean") throw new Error(`${file}: "systemJump" is not true or false`);
  return {
    theme: themeOf(theme),
    trustedFolders: trustedFoldersOf(trustedFolders, file),
    systemJump,
    usageWarning: usageWarningOf(usageWarning),
  };
}

/** Replaces the file in one step, so a crash mid-write leaves the old settings, not half a file. */
export async function writeSettings(file: string, settings: Settings): Promise<void> {
  const tmp = `${file}.tmp`;
  await writeFile(tmp, `${JSON.stringify(settings, null, 2)}\n`);
  await rename(tmp, file);
}

/**
 * One change from the Settings window, checked where it enters main against the settings now. The window can forget
 * a trusted folder but never add one.
 */
export function changeOf(key: unknown, value: unknown, now: Settings): Partial<Settings> {
  if (key === "theme") return { theme: themeOf(value) };
  // The window's rows pick strings; the file keeps a boolean.
  if (key === "systemJump") {
    if (value !== "on" && value !== "off") throw new Error(`systemJump must be on or off, not ${String(value)}`);
    return { systemJump: value === "on" };
  }
  // The Settings row's values are text, "off" or a percentage.
  if (key === "usageWarning") return { usageWarning: usageWarningOf(value === "off" ? null : Number(value)) };
  if (key === "forgetFolder") {
    if (typeof value !== "string" || !(value in now.trustedFolders)) {
      throw new Error(`${String(value)} is not a remembered folder`);
    }
    const { [value]: _forgotten, ...rest } = now.trustedFolders;
    return { trustedFolders: rest };
  }
  throw new Error(`There is no setting "${String(key)}"`);
}

/** Electron's `nativeTheme.themeSource` for a theme: it sets `prefers-color-scheme` in every window and frame. */
export function themeSource(theme: Theme): "system" | "dark" | "light" {
  return theme === "mocha" ? "dark" : theme === "latte" ? "light" : "system";
}

function trustedFoldersOf(value: unknown, file: string): Record<string, string> {
  const ok =
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((v) => typeof v === "string");
  if (!ok) throw new Error(`${file}: "trustedFolders" is not a map of folder to fingerprint`);
  return value as Record<string, string>;
}

function themeOf(value: unknown): Theme {
  const known = THEMES.find((t) => t === value);
  if (!known) throw new Error(`The theme must be one of ${THEMES.join(", ")}`);
  return known;
}

function usageWarningOf(value: unknown): number | null {
  if (value === null) return null;
  const known = USAGE_WARNINGS.find((n) => n === value);
  if (known === undefined) throw new Error(`The usage warning must be off or one of ${USAGE_WARNINGS.join(", ")}%`);
  return known;
}
