// vc's screen preferences, kept in the page's localStorage. Klådler's Settings window shares the window's app://
// origin, so it reads and changes the same keys (`visual-companion/preferences`), and vc stays their one owner.
import { OPTIONS_LAYOUTS, type OptionsLayoutName } from "../shared/frame-protocol";

const LAYOUT_KEY = "vc.optionsLayout";
const THEME_KEY = "vc.screenTheme";

export const isOptionsLayout = (v: unknown): v is OptionsLayoutName =>
  (OPTIONS_LAYOUTS as readonly unknown[]).includes(v);

/** The layout the user last picked, for screens that ask for none; Rows when none is saved. */
export function savedOptionsLayout(): OptionsLayoutName {
  try {
    const v = localStorage.getItem(LAYOUT_KEY);
    return isOptionsLayout(v) ? v : "rows";
  } catch {
    return "rows";
  }
}

export function saveOptionsLayout(layout: OptionsLayoutName): void {
  try {
    localStorage.setItem(LAYOUT_KEY, layout);
  } catch {
    // Storage blocked: the layout lasts for this page only.
  }
}

/** Which theme a screen opens in: the app's own, or always light or dark. */
export type ScreenTheme = "app" | "light" | "dark";

/** The theme screens open in; the app's own when none is saved. */
export function savedScreenTheme(): ScreenTheme {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : "app";
  } catch {
    return "app";
  }
}

export function saveScreenTheme(theme: ScreenTheme): void {
  try {
    if (theme === "app") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Storage blocked: screens follow the app's theme.
  }
}

/** Calls `fn` with what another window of the same origin (Klådler's Settings) changed. */
export function onPreferences(fn: (changed: "layout" | "theme") => void): () => void {
  const changed = (e: StorageEvent) => {
    if (e.key === LAYOUT_KEY) fn("layout");
    if (e.key === THEME_KEY) fn("theme");
  };
  window.addEventListener("storage", changed);
  return () => window.removeEventListener("storage", changed);
}
