import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The AA pairs from DESIGN.md ("Contrast"), checked against the values in tokens.css for both modes.
// Latte sits close to the thresholds, so a small change there is the usual way this fails.

type Mode = "latte" | "mocha";

const css = readFileSync(new URL("../../src/ui/tokens.css", import.meta.url), "utf8");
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
const roles = [
  ...["keyword", "function", "type", "attr", "string", "number", "operator", "property", "parameter", "tag"],
  ...["punct", "comment", "doc"],
];
const code = roles.map((k) => `code-${k}`);

const tinted = [
  ...["pick-surface", ...accents.map((a) => a.replace("accent", "pick-surface"))],
  ...["surface-high", "waiting-surface", "done-surface", "error-surface"],
];

const pairs: (readonly [fg: string, bg: string, min: number])[] = [
  ...["fg", "fg-2", "fg-3", "accent", ...states].flatMap((fg) => page.map((bg) => [fg, bg, TEXT] as const)),
  ["fg", "surface-high", TEXT],
  ["fg-2", "surface-high", TEXT],
  ["on-primary", "primary", TEXT],
  ...accents.flatMap((a) => [...page.map((bg) => [a, bg, TEXT] as const), ["on-primary", a, TEXT] as const]),
  // Your side of the chat, with every accent; its lesser text is --fg too, since Latte's --fg-2 is 4.37:1 on red.
  ...["pick-surface", ...accents.map((a) => a.replace("accent", "pick-surface"))].map(
    (bg) => ["fg", bg, TEXT] as const,
  ),
  // The band over the message box: what waits on you.
  ["fg", "waiting-surface", TEXT],
  ["fg-2", "waiting-surface", TEXT],
  ["error", "waiting-surface", TEXT],
  // Phase done in that band, with a check that failed.
  ["fg", "done-surface", TEXT],
  ["error", "done-surface", TEXT],
  // Code in the chat: its text, header and links.
  ...["fg", "fg-2", "accent", ...accents, ...code].map((fg) => [fg, "surface-sunken", TEXT] as const),
  // What a strip or a band says beside its state.
  ["fg-2", "done-surface", TEXT],
  ["fg-2", "error-surface", TEXT],
  // Diff lines: the code, the line numbers and the signs on added and removed rows.
  ...["fg", "fg-2"].flatMap((fg) => ["added-surface", "removed-surface"].map((bg) => [fg, bg, TEXT] as const)),
  ...page.map((bg) => ["line-number", bg, TEXT] as const),
  ["done", "added-surface", TEXT],
  ["error", "removed-surface", TEXT],
  // Code on a stronger ground: the diff's changed words, the line a peek opens at, a surface's line with a comment.
  ...["fg", ...roles.map((k) => `word-${k}`)].flatMap((fg) =>
    [
      ...["added-word-surface", "removed-word-surface", "surface-high", "pick-surface"],
      ...accents.map((a) => a.replace("accent", "pick-surface")),
    ].map((bg) => [fg, bg, TEXT] as const),
  ),
  ...states.map((s) => [s, `${s}-surface`, TEXT] as const),
  ...["line-control", "focus", "series-1", "series-2", "series-3"].flatMap((fg) =>
    page.map((bg) => [fg, bg, UI] as const),
  ),
  // A scrollbar's thumb on a tinted ground, where --line-control is too faint, and one that has the pointer.
  ...tinted.map((bg) => ["fg-3", bg, UI] as const),
  ...code.flatMap((fg) =>
    ["surface", "surface-raised", "added-surface", "removed-surface"].map((bg) => [fg, bg, TEXT] as const),
  ),
];

/** `ground` with a band of --fg over it, whose share its token gives. */
function banded(ground: string, band: string, mode: Mode): string {
  const share = Number(css.match(new RegExp(`--${band}: color-mix\\(in oklab, var\\(--fg\\) (\\d+)%`))?.[1]) / 100;
  const [under, over] = [value(ground, mode), value("fg", mode)];
  const mixed = [1, 3, 5].map((i) => {
    const [a, b] = [under, over].map((hex) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number];
    return Math.round(a * (1 - share) + b * share);
  });
  return `#${mixed.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

describe("Mocka contrast", () => {
  for (const mode of ["mocha", "latte"] as const) {
    it.each(pairs)(`${mode}: --%s on --%s is at least %d:1`, (fg, bg, min) => {
      expect(contrast(value(fg, mode), value(bg, mode))).toBeGreaterThanOrEqual(min);
    });
  }

  it.each(["mocha", "latte"] as const)(
    "%s: code keeps its contrast on the line under the pointer or with the cursor",
    (mode) => {
      for (const ground of ["surface-raised", "added-surface", "removed-surface"])
        for (const band of ["line-hover", "line-cursor"])
          for (const role of roles) {
            const ratio = contrast(value(`word-${role}`, mode), banded(ground, band, mode));
            expect(ratio, `--word-${role} on --${ground} under --${band}`).toBeGreaterThanOrEqual(TEXT);
          }
    },
  );

  it("measures the published Latte subtext0 as too faint for --fg-3, so the check has teeth", () => {
    expect(contrast("#6c6f85", value("surface", "latte"))).toBeLessThan(TEXT);
  });

  it("measures Latte --fg-3 on --surface-high as failing AA, so stylesheets must step up to --fg-2", () => {
    expect(contrast(value("fg-3", "latte"), value("surface-high", "latte"))).toBeLessThan(TEXT);
  });

  it("never pairs --fg-3 directly with --surface-high and steps hover/selected rows up to --fg-2", () => {
    const stylesheets = [
      ["src/renderer/window/window.css", "../../src/renderer/window/window.css"],
      ["src/renderer/pulls/pulls.css", "../../src/renderer/pulls/pulls.css"],
      ["src/renderer/surface/surface.css", "../../src/renderer/surface/surface.css"],
      ["src/renderer/session/surface-stage.css", "../../src/renderer/session/surface-stage.css"],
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

    const windowCss = readFileSync(new URL("../../src/renderer/window/window.css", import.meta.url), "utf8");
    expect(windowCss).toMatch(/\.kd-titlebar-search:hover\s*\{[^}]*color:\s*var\(--fg-2\)/);
  });
});
