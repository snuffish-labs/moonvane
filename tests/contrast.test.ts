import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The AA pairs from DESIGN.md ("Contrast"), checked against the values in tokens.css for both modes.
// Latte sits close to the thresholds, so a small change there is the usual way this fails.

type Mode = "latte" | "mocha";

const css = readFileSync(new URL("../src/ui/tokens.css", import.meta.url), "utf8");
const tokens = new Map<string, Record<Mode, string>>();
for (const m of css.matchAll(/--([\w-]+):\s*light-dark\((#[0-9a-f]{6}),\s*(#[0-9a-f]{6})\)/gi)) {
  const [, name, latte, mocha] = m;
  if (name && latte && mocha) tokens.set(name, { latte, mocha });
}

function value(name: string, mode: Mode): string {
  const t = tokens.get(name);
  if (!t) throw new Error(`--${name} is not a light-dark() hex token in tokens.css`);
  return t[mode];
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = 4.5;
const UI = 3;
const page = ["surface", "surface-raised"];
const states = ["waiting", "working", "done", "error", "info"];
// Settings' Accent: each colour stands in for --accent, --pick and --primary, so it meets the same pairs.
const accents = ["pink", "blue", "teal", "green", "peach", "red"].map((a) => `accent-${a}`);
const code = ["keyword", "tag", "component", "attr", "string", "number", "punct", "comment"].map((k) => `code-${k}`);

const pairs: (readonly [fg: string, bg: string, min: number])[] = [
  ...["fg", "fg-2", "fg-3", "accent", ...states].flatMap((fg) => page.map((bg) => [fg, bg, TEXT] as const)),
  ["fg", "surface-high", TEXT],
  ["fg-2", "surface-high", TEXT],
  ["on-primary", "primary", TEXT],
  ...accents.flatMap((a) => [...page.map((bg) => [a, bg, TEXT] as const), ["on-primary", a, TEXT] as const]),
  // Diff line numbers on added and removed rows.
  ["fg-2", "done-surface", TEXT],
  ["fg-2", "error-surface", TEXT],
  ...states.map((s) => [s, `${s}-surface`, TEXT] as const),
  ...["line-control", "focus"].flatMap((fg) => page.map((bg) => [fg, bg, UI] as const)),
  ...code.flatMap((fg) =>
    ["surface", "surface-raised", "done-surface", "error-surface"].map((bg) => [fg, bg, TEXT] as const),
  ),
];

describe("Mocka contrast", () => {
  for (const mode of ["mocha", "latte"] as const) {
    it.each(pairs)(`${mode}: --%s on --%s is at least %d:1`, (fg, bg, min) => {
      expect(contrast(value(fg, mode), value(bg, mode))).toBeGreaterThanOrEqual(min);
    });
  }

  it("measures the published Latte subtext0 as too faint for --fg-3, so the check has teeth", () => {
    expect(contrast("#6c6f85", value("surface", "latte"))).toBeLessThan(TEXT);
  });

  it("measures Latte --fg-3 on --surface-high as failing AA, so stylesheets must step up to --fg-2", () => {
    expect(contrast(value("fg-3", "latte"), value("surface-high", "latte"))).toBeLessThan(TEXT);
  });

  it("never pairs --fg-3 directly with --surface-high and steps hover/selected rows up to --fg-2", () => {
    const stylesheets = [
      ["src/renderer/window/window.css", "../src/renderer/window/window.css"],
      ["src/renderer/pulls/pulls.css", "../src/renderer/pulls/pulls.css"],
      ["packages/vc/src/web/styles/app.css", "../packages/vc/src/web/styles/app.css"],
    ] as const;
    const directViolations: string[] = [];
    for (const [label, rel] of stylesheets) {
      const text = readFileSync(new URL(rel, import.meta.url), "utf8");
      for (const match of text.matchAll(/([^{}]+)\{([^{}]+)\}/g)) {
        const selector = match[1]?.trim() ?? "";
        const body = match[2] ?? "";
        if (
          /background(?:-color)?:\s*var\(--surface-high\)/.test(body) &&
          /(?:^|;)\s*color:\s*var\(--fg-3\)/.test(body)
        ) {
          directViolations.push(`${label}: ${selector}`);
        }
      }
    }
    expect(directViolations).toEqual([]);

    const windowCss = readFileSync(new URL("../src/renderer/window/window.css", import.meta.url), "utf8");
    expect(windowCss).toMatch(/\.kd-titlebar-search:hover\s*\{[^}]*color:\s*var\(--fg-2\)/);

    const pullsCss = readFileSync(new URL("../src/renderer/pulls/pulls.css", import.meta.url), "utf8");
    expect(pullsCss).toMatch(/\.kd-pull-walk-row:hover\s+\.kd-pull-walk-n\s*\{[^}]*color:\s*var\(--fg-2\)/);

    const vcCss = readFileSync(new URL("../packages/vc/src/web/styles/app.css", import.meta.url), "utf8");
    expect(vcCss).toMatch(
      /\.history-item:is\(\.selected,\s*\[data-selected\]\)\s+:is\(\.history-time,\s*\.history-meta,\s*\.history-snippet\)\s*\{[^}]*color:\s*var\(--fg-2\)/,
    );
    expect(vcCss).toMatch(
      /\.bar-more-menu\s+\.bar-more-row\[data-highlighted\]\s+\.bar-more-val\s*\{[^}]*color:\s*var\(--fg-2\)/,
    );
  });
});
