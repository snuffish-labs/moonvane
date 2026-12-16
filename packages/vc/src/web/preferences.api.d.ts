// The types Klådler sees for `visual-companion/preferences`; preferences.ts must keep matching it.

/** How a screen's options sit: one per row, or side by side, reflowed or shrunk. */
export declare type OptionsLayoutName = "rows" | "columns" | "scaled";
export declare function savedOptionsLayout(): OptionsLayoutName;
export declare function saveOptionsLayout(layout: OptionsLayoutName): void;

/** Which theme a screen opens in: the app's own, or always light or dark. */
export declare type ScreenTheme = "app" | "light" | "dark";
export declare function savedScreenTheme(): ScreenTheme;
export declare function saveScreenTheme(theme: ScreenTheme): void;
