// MoonVane DSL surface reader: source to a checked surface AST, with the project's macros expanded.

import type { Diagnostic } from "./ast.js";
import { expandMacros, type MacroSet, NO_MACROS } from "./macros.js";
import { parseDsl } from "./parser.js";
import { explicitNodeId, type ValidateResult, validateSurface } from "./schema.js";

/** Parses a complete surface DSL string in strict mode, expands the project's macros in it, and validates it. */
export function parseAndValidateSurface(src: string, macros: MacroSet = NO_MACROS): ValidateResult {
  const parsed = parseDsl(src, { streaming: false });
  if (parsed.nodes.length === 0) {
    const diagnostics: Diagnostic[] = [
      ...parsed.diagnostics,
      ...(parsed.diagnostics.length === 0
        ? [{ severity: "error" as const, code: "empty-surface", message: "Empty DSL surface", line: 1, col: 1 }]
        : []),
    ];
    return { surface: null, summary: null, diagnostics, valid: false };
  }
  const root = parsed.nodes[0];
  if (!root) {
    return { surface: null, summary: null, diagnostics: parsed.diagnostics, valid: false };
  }
  const expanded = expandMacros(root.children, macros, [explicitNodeId(root) ?? ""]);
  const res = validateSurface({ ...root, children: expanded.nodes });
  const diagnostics = [...parsed.diagnostics, ...expanded.diagnostics, ...res.diagnostics];
  if (parsed.nodes.length > 1) {
    const extra = parsed.nodes[1];
    if (extra) {
      diagnostics.push({
        severity: "error",
        code: "multiple-roots",
        message: "A surface document may contain only one top-level surface block",
        line: extra.span.line,
        col: extra.span.col,
      });
    }
  }
  return { surface: res.surface, summary: res.summary, diagnostics, valid: diagnostics.length === 0 };
}
