import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const src = resolve(import.meta.dirname, "..", "..", "src");

/** What a review, a chat or a stage is in, so what can hold tens of thousands of elements. */
const HOLDS_ALL =
  /\.kd-(?:window|window-(?:main|body|stage|session|review)|session-(?:view|split)|review|pull-review|review-(?:body|main|ruled|diffs))(?![\w-])[^\s,>+~{}]*?:has\(/g;

/** The `:has()` of `css` on such an element that style something else by it: what stands after their closing bracket. */
function reaches(css: string): string[] {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
  return [...plain.matchAll(HOLDS_ALL)].flatMap(({ index, 0: start }) => {
    let at = index + start.length;
    for (let open = 1; open > 0 && at < plain.length; at++) open += { "(": 1, ")": -1 }[plain[at] ?? ""] ?? 0;
    const end = plain.slice(at).search(/[,{]/);
    const after = plain.slice(at, at + end).replace(/^(?:[:.[][^\s>+~]*)*/, "");
    return after.trim() ? [plain.slice(index, at + end).trim()] : [];
  });
}

it("finds a rule that styles one part of the window by what another part holds", () => {
  expect(reaches(".kd-window:has(> .kd-window-main > :is(.a, .b)) > .kd-sidebar { display: none; }")).toHaveLength(1);
  expect(reaches(".kd-session-split[data-x]:has(.a) .kd-find { right: 0; }")).toHaveLength(1);
  expect(reaches(".kd-window:has(.a) { --sidebar-shown: none; } .kd-window-footer:has(.b) > .c { top: 0; }")).toEqual(
    [],
  );
});

// Chromium would restyle every element in it at each change (decision 2129): set a property on it instead, or an
// attribute from React.
it("styles nothing in the window by a :has() on what holds all of it", () => {
  const files = globSync("**/*.css", { cwd: src });
  expect(files.length).toBeGreaterThan(20);
  const found = files.flatMap((f) => reaches(readFileSync(resolve(src, f), "utf8")).map((rule) => `${f}: ${rule}`));
  expect(found).toEqual([]);
});
