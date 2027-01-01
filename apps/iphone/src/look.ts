// The roles of src/ui/tokens.css that these screens use, in Latte and Mocha: a stylesheet can't be read here.
// tests/ui/iphone-look.test.ts holds them to that file.
export const LATTE = {
  surface: "#e6e9ef",
  "surface-raised": "#eff1f5",
  "surface-high": "#dce0e8",
  line: "#dce0e8",
  "line-control": "#828496",
  "line-disabled": "#ccd0da",
  fg: "#4c4f69",
  "fg-2": "#5c5f77",
  "fg-disabled": "#9ca0b0",
  accent: "#8737ed",
  waiting: "#9f5200",
  "waiting-surface": "#ede3d7",
  error: "#c3002d",
  primary: "#8839ef",
  "primary-active": "#6c00cc",
  "primary-disabled": "#ccd0da",
  "on-primary": "#eff1f5",
};

export const MOCHA: typeof LATTE = {
  surface: "#181825",
  "surface-raised": "#1e1e2e",
  "surface-high": "#313244",
  line: "#313244",
  "line-control": "#6c7086",
  "line-disabled": "#313244",
  fg: "#cdd6f4",
  "fg-2": "#bac2de",
  "fg-disabled": "#6c7086",
  accent: "#cba6f7",
  waiting: "#fab387",
  "waiting-surface": "#41363c",
  error: "#f38ba8",
  primary: "#cba6f7",
  "primary-active": "#a581cf",
  "primary-disabled": "#313244",
  "on-primary": "#11111b",
};

/** The type scale at 16px, as on the phone's page (DESIGN.md, "On a phone"). iOS wants a font by its own name. */
export const TYPE = {
  title: { fontFamily: "Figtree-Bold", fontSize: 25.8, lineHeight: 29.7 },
  name: { fontFamily: "Figtree-SemiBold", fontSize: 16, lineHeight: 24 },
  line: { fontFamily: "Figtree-Regular", fontSize: 14.8, lineHeight: 20.7 },
  count: { fontFamily: "Figtree-SemiBold", fontSize: 14.8, lineHeight: 20.7 },
} as const;

/** `--space-1` to `--space-4` under a finger. */
export const SPACE = { 1: 5, 2: 10, 3: 15, 4: 20 } as const;
