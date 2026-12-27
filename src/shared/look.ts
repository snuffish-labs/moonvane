// MoonVane: how a window looks, of what Settings holds, and the style and zoom that give it that.

export const THEMES = ["system", "mocha", "latte"] as const;
export type Theme = (typeof THEMES)[number];

export const TEXT_SIZES = ["small", "default", "large"] as const;
/** A named size, or a custom one as a whole percent of the default (Settings' Custom box). */
export type TextSize = (typeof TEXT_SIZES)[number] | number;
export const TEXT_PERCENT = { min: 75, max: 150 } as const;

/** System follows the OS; On reduces motion in every window, whatever the OS says. Chromium has no way to force it off. */
export const REDUCE_MOTIONS = ["system", "on"] as const;
export type ReduceMotion = (typeof REDUCE_MOTIONS)[number];
export const DENSITIES = ["comfortable", "compact"] as const;
export type Density = (typeof DENSITIES)[number];
/** JetBrains Mono, bundled; or the system's own monospace font. */
export const CODE_FONTS = ["jetbrains-mono", "system"] as const;
export type CodeFont = (typeof CODE_FONTS)[number];
/** Catppuccin's, as the board draws them; mauve is the stylesheet's own. */
export const ACCENTS = ["mauve", "pink", "blue", "teal", "green", "peach", "red"] as const;
export type Accent = (typeof ACCENTS)[number];

/** Electron's `nativeTheme.themeSource` for a theme: it sets `prefers-color-scheme` in every window and frame. */
export function themeSource(theme: Theme): "system" | "dark" | "light" {
  return theme === "mocha" ? "dark" : theme === "latte" ? "light" : "system";
}

/**
 * The style main puts into every window for Settings' Density, Code font, Accent and Text size, or null for the stylesheet's
 * own. Each takes tokens: Compact `--density-compact` (fine pointers only, so touch targets don't shrink), System
 * `--font-mono-system`, an accent its `--accent-<name>` set (one colour for links, picks and the primary fill).
 * `--zoom` is the window's zoom, for what must keep its size on screen: the room for macOS's own traffic lights.
 */
export function lookCss(look: {
  density: Density;
  codeFont: CodeFont;
  accent: Accent;
  textSize: TextSize;
}): string | null {
  const a = look.accent;
  const zoom = zoomFactor(look.textSize);
  const rules = [
    zoom === 1 ? "" : `html:root { --zoom: ${zoom}; }`,
    a === "mauve"
      ? ""
      : `html:root { --accent: var(--accent-${a}); --pick: var(--accent-${a}); --primary: var(--accent-${a}); ` +
        `--primary-hover: var(--primary-${a}-hover); --primary-active: var(--primary-${a}-active); ` +
        `--pick-surface: var(--pick-surface-${a}); }`,
    look.density === "compact" ? "@media (pointer: fine) { html:root { --density: var(--density-compact); } }" : "",
    look.codeFont === "system" ? "html:root { --font-mono: var(--font-mono-system); }" : "",
  ].filter(Boolean);
  return rules.length > 0 ? rules.join("\n") : null;
}

/** The zoom factor Electron's `webContents.setZoomFactor` takes for a text size. */
export function zoomFactor(size: TextSize): number {
  if (typeof size === "number") return size / 100;
  return size === "small" ? 0.9 : size === "large" ? 1.15 : 1;
}
