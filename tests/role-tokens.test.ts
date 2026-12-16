import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// AGENTS.md rule 7: rules use role tokens, so colour literals and Catppuccin names live in tokens.css only.

const src = fileURLToPath(new URL("../src", import.meta.url));
const allowed = join(src, "ui", "tokens.css");
// vc's panes wear the same tokens (plan step 3), so its stylesheet is held to the same rule.
const vcStyles = fileURLToPath(new URL("../packages/vc/src/web/styles/app.css", import.meta.url));
// So does the frame of the screens Claude makes; the screens' own CSS is Claude's and stays free.
const frameStyles = fileURLToPath(new URL("../packages/vc/src/runtime/frame.css", import.meta.url));

const literal = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(|--ctp-/gi;

function colourLiterals(text: string): string[] {
  return [...text.matchAll(literal)].map((m) => m[0]);
}

describe("role tokens only", () => {
  it("finds hex, colour functions and Catppuccin variables, and leaves role tokens alone", () => {
    expect(colourLiterals("color: #cba6f7; background: rgb(0 0 0 / 0.4); fill: var(--ctp-mauve);")).toEqual([
      "#cba6f7",
      "rgb(",
      "--ctp-",
    ]);
    expect(colourLiterals("color: var(--fg-2); background: var(--surface-raised);")).toEqual([]);
  });

  it("keeps colour literals out of every source file but tokens.css", () => {
    const offenders = readdirSync(src, { recursive: true, encoding: "utf8" })
      .map((f) => join(src, f))
      .filter((f) => /\.(css|tsx?)$/.test(f) && f !== allowed)
      .flatMap((f) => colourLiterals(readFileSync(f, "utf8")).map((hit) => `${relative(src, f)}: ${hit}`));
    expect(offenders).toEqual([]);
  });

  it("keeps colour literals out of vc's pane styles and the screen frame", () => {
    expect(colourLiterals(readFileSync(vcStyles, "utf8"))).toEqual([]);
    expect(colourLiterals(readFileSync(frameStyles, "utf8"))).toEqual([]);
  });
});
