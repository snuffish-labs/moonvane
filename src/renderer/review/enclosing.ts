// Sticky scroll (plan step RX14): the declarations that enclose a line, found by indentation, so a brace language
// and Python work alike.

import type { Token } from "./highlight-lang.js";

/** A declaration around a line: where it is in the lines, how the sticky line shows it, and the name it gives. */
export type Enclosing = { at: number; label: string; name: string };

const textOf = (tokens: readonly Token[]) => tokens.map((t) => t.text).join("");

/** How far a line is indented, a tab running to the next 8-column stop. */
function indentOf(text: string): number {
  let col = 0;
  for (const c of text) {
    if (c === " ") col++;
    else if (c === "\t") col = col - (col % 8) + 8;
    else break;
  }
  return col;
}

// A line of only brackets and separators, such as a `{` on its own line, opens or closes a block but says nothing.
const bare = (text: string) => /^[\s{}()[\];,]*$/.test(text);

/** A declaration's line, short: what is after its opening bracket becomes `(…)`, and the rest of the line goes. */
function labelOf(text: string): string {
  const line = text.trim().replace(/\s*(\{|:|=>)\s*$/, "");
  const open = line.indexOf("(");
  if (open < 0) return line;
  const inside = line.slice(open + 1).replace(/\).*$/, "");
  return `${line.slice(0, open)}(${inside.trim() ? "…" : ""})`;
}

/**
 * The declarations that enclose line `at` of `lines` (a file's lines as tokens), outermost first: each earlier line
 * indented less than everything after it, that gives a name in a declaration and isn't a statement ending in `;`.
 * None at the top level, and none for a file with no grammar, whose tokens mark nothing.
 */
export function enclosingAt(lines: readonly (readonly Token[])[], at: number): Enclosing[] {
  // A blank line belongs to the code after it.
  let from = at;
  while (from < lines.length && bare(textOf(lines[from] ?? []))) from++;
  let limit = from < lines.length ? indentOf(textOf(lines[from] ?? [])) : 0;
  const found: Enclosing[] = [];
  for (let i = Math.min(at, from) - 1; i >= 0 && limit > 0; i--) {
    const tokens = lines[i] ?? [];
    const text = textOf(tokens);
    if (bare(text) || indentOf(text) >= limit) continue;
    limit = indentOf(text);
    const name = tokens.find((t) => t.decl)?.text.trim();
    if (name && !/;\s*$/.test(text)) found.unshift({ at: i, label: labelOf(text), name });
  }
  return found;
}
