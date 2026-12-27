// Picks a name's definition among the lines main found (plan RX18, decision 0049): the grammars say which of them
// declare the name, as they do for the symbols a diff adds (RX8).

import type { FoundFile } from "@moonvane/azure-devops/protocol";
import { colourLines, languageOf, type Token } from "../code/highlight.js";
import { declaredOn } from "./symbols.js";

/** A line that declares a name, or may, with its whole file as tokens. */
export type Definition = { path: string; line: number; lines: Token[][] };

/** The languages whose colours tell a declaration from a call; in the others, such as Go, both look the same. */
const TELLS_CALLS = new Set(["typescript", "tsx", "javascript", "jsx", "python", "csharp"]);

/** The roles of a name a grammar marks. */
const NAMING = new Set<Token["role"]>(["function", "type", "tag"]);

/** What a line's grammar says it does with `name`: nothing for a constant, a field or a property, nor without one. */
function saysOf(line: readonly Token[], name: string, lang: string): "declares" | "uses" | null {
  if (declaredOn(line, lang).some((d) => d.name === name)) return "declares";
  return TELLS_CALLS.has(lang) && line.some((t) => NAMING.has(t.role) && t.text.trim() === name) ? "uses" : null;
}

/**
 * The lines of `files` that declare the name looked up. One `marked` as a function or a type where it was read is
 * declared where a grammar says so. Any other can be a constant or a property, of which a grammar says nothing, and so
 * can every line of a language that doesn't tell: then all lines but those that only use the name.
 */
export async function definitionsOf(
  { name, marked }: { name: string; marked: boolean },
  files: readonly FoundFile[],
): Promise<Definition[]> {
  const found = await Promise.all(
    files.map(async (f) => {
      const lang = languageOf(f.path);
      const lines = lang ? await colourLines(f.lines.join("\n"), lang) : f.lines.map((text) => [{ text }]);
      return f.at.map((line) => ({
        at: { path: f.path, line, lines },
        says: lang && saysOf(lines[line - 1] ?? [], name, lang),
      }));
    }),
  );
  const all = found.flat();
  const sure = marked ? all.filter((d) => d.says === "declares") : [];
  return (sure.length > 0 ? sure : all.filter((d) => d.says !== "uses")).map((d) => d.at);
}
