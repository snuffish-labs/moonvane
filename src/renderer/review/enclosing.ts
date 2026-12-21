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

// Says nothing of the code's shape either, wherever it is indented: a comment, a string running on over lines, or a
// preprocessor directive such as C#'s `#if DEBUG`, which sits at column 0 inside a method.
const DIRECTIVE = /^\s*#(if|else|elif|endif|region|endregion|pragma|define|undef|nullable|line|error|warning)\b/;
function aside(tokens: readonly Token[], text: string): boolean {
  if (DIRECTIVE.test(text)) return true;
  const said = tokens.filter((t) => t.text.trim());
  if (said.every((t) => t.role === "comment")) return true;
  // A string's last line can close it with a bracket or `;` after it.
  return said.some((t) => t.role === "string") && said.every((t) => t.role === "string" || t.role === "punct");
}

// C# scopes a call's name like a method's: a name after `.`, `=`, an open bracket, a comma or a word like `if`, `in`
// or `await` is called, not declared.
const CALLED =
  /(^|[.=(,!&|?:]|\b(await|return|new|yield|throw|if|while|for|foreach|switch|using|lock|catch|when|else|in))\s*$/;

/** The name a line declares, if it declares one: a statement ending in `;` and a call don't. */
function declaredBy(tokens: readonly Token[], text: string): string | null {
  if (/;\s*$/.test(text)) return null;
  const at = tokens.findIndex((t) => t.decl);
  const name = tokens[at]?.text.trim();
  if (!name) return null;
  const before = textOf(tokens.slice(0, at));
  return before.trim() && CALLED.test(before) ? null : name;
}

/** A declaration's line, short: what is after its opening bracket becomes `(…)`, and the rest of the line goes. */
function labelOf(text: string): string {
  const line = text.trim().replace(/\s*(\{|:|=>)\s*$/, "");
  const open = line.indexOf("(");
  if (open < 0) return line;
  const rest = line.slice(open + 1);
  // A parameter list wrapped onto the lines after it has no `)` here.
  const inside = rest.includes(")") ? rest.replace(/\).*$/, "") : "…";
  return `${line.slice(0, open)}(${inside.trim() ? "…" : ""})`;
}

/**
 * The declarations that enclose line `at` of `lines` (a file's lines as tokens), outermost first: each earlier line
 * indented less than everything after it, that gives a name in a declaration and isn't a statement or a call.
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
    if (bare(text) || aside(tokens, text) || indentOf(text) >= limit) continue;
    // A line that starts by closing a bracket, such as `): Promise<void> {` under a wrapped parameter list, ends a
    // declaration that starts at its own indentation, further up.
    limit = indentOf(text) + (/^\s*[)\]]/.test(text) ? 1 : 0);
    const name = declaredBy(tokens, text);
    if (name) found.unshift({ at: i, label: labelOf(text), name });
  }
  return found;
}
