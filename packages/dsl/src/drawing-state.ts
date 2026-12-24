// Puts a surface's state into a checked drawing: what is shown, the values it binds and the words that hold one.

import { ATTRIBUTES, BOUND, type DrawingEl, type DrawingProblem, movesFor } from "./drawing.js";
import { type EvalScope, evalBoolExpr, evalExpr } from "./expr.js";

const IN_WORDS = /\{(\$(?:data|ui|item|index)(?:\.[\w-]+)*)\}/g;

/** A drawing as the state has it now. */
export type BoundDrawing = {
  svg: DrawingEl;
  /** Which of its conditions hold, to tell when another part comes into view. */
  shown: string;
  /** For how many seconds what is shown moves, or null when nothing in it does. */
  moves: number | null;
  problems: DrawingProblem[];
};

/**
 * A value from the state goes through the check a written one does, and is left out when it fails: `$data` may hold
 * anything. What isn't shown leaves an empty word in its place, so the elements after it keep theirs.
 */
export function bindDrawing(root: DrawingEl, scope: EvalScope): BoundDrawing {
  const problems: DrawingProblem[] = [];
  let shown = "";
  const stateAt = (expr: string): string => {
    const { value } = evalExpr(expr, scope);
    return value === undefined || value === null ? "" : String(value);
  };
  const wordOf = (el: DrawingEl, expr: string): string => {
    const value = evalExpr(expr, scope).value;
    if (value === null || typeof value !== "object") return stateAt(expr);
    problems.push({
      line: el.line,
      message: `<${el.tag}>: ${expr} is a list or an object, and has to be words or a number`,
    });
    return "";
  };
  const attrOf = (el: DrawingEl, name: string, written: string): [string, string][] => {
    const expr = BOUND.exec(written)?.[1];
    if (!expr) return [[name, written]];
    const value = stateAt(expr);
    const rule = ATTRIBUTES.get(name);
    if (rule?.ok.test(value)) return [[name, value]];
    const said = value ? `"${value.slice(0, 40)}"` : "empty";
    problems.push({ line: el.line, message: `<${el.tag}> ${name}: ${expr} is ${said}, and has to be ${rule?.is}` });
    return [];
  };
  const bind = (el: DrawingEl): DrawingEl => ({
    ...el,
    attrs: Object.fromEntries(Object.entries(el.attrs).flatMap(([name, value]) => attrOf(el, name, value))),
    children: el.children.map((child) => {
      if (typeof child === "string") return child.replace(IN_WORDS, (_, expr: string) => wordOf(el, expr));
      const shows = child.show === undefined || evalBoolExpr(child.show, scope).value;
      if (child.show !== undefined) shown += shows ? "1" : "0";
      return shows ? bind(child) : "";
    }),
  });
  const svg = bind(root);
  return { svg, shown, moves: movesFor(svg), problems };
}
