// MoonVane DSL macros: a project's own `define "name" params=[...] { ... }` blocks, and their expansion into primitives.

import type { Diagnostic, DslNode, DslValue, Span } from "./ast.js";
import { parseDsl } from "./parser.js";
import {
  asTextValue,
  explicitNodeId,
  FEED_NAMES,
  isParam,
  PRIMITIVE_SPECS,
  validateSurface,
  walkTree,
} from "./schema.js";

export type Macro = { name: string; params: string[]; body: DslNode };
export type MacroSet = ReadonlyMap<string, Macro>;

export const NO_MACROS: MacroSet = new Map();

/** Macros can call macros, so a short file could otherwise grow into a surface no window can draw. */
const MAX_EXPANDED_NODES = 2000;
const NAME = /^[A-Za-z][\w-]*$/;

function report(diagnostics: Diagnostic[], code: string, message: string, span: Span): void {
  diagnostics.push({ severity: "error", code, message, line: span.line, col: span.col });
}

type ExpandCtx = {
  macros: MacroSet;
  diagnostics: Diagnostic[];
  /** Ids no call may get by itself. */
  taken: Set<string>;
  nodes: number;
};

type MacroArgs = ReadonlyMap<string, DslValue>;

function fillValue(ctx: ExpandCtx, val: DslValue, args: MacroArgs, span: Span): DslValue {
  if (val.kind === "list") return { ...val, items: val.items.map((v) => fillValue(ctx, v, args, span)) };
  if (val.kind === "call") return { ...val, args: val.args.map((v) => fillValue(ctx, v, args, span)) };
  if (val.kind !== "var" || val.root !== "param") return val;
  const [name = "", ...path] = val.path;
  const arg = args.get(name);
  if (!arg) return val;
  if (path.length === 0) return arg;
  if (arg.kind === "var") return { ...arg, path: [...arg.path, ...path] };
  const wanted = `$param.${val.path.join(".")}`;
  report(ctx.diagnostics, "invalid-macro-param", `'${name}' must be a binding like $data.x: ${wanted} reads it`, span);
  return { kind: "null" };
}

/** The macro's body with the call's values in it, and its ids under the call's, so two calls never share one. */
function fillNode(ctx: ExpandCtx, node: DslNode, args: MacroArgs, id: string, span: Span | null): DslNode {
  ctx.nodes += 1;
  const at = span ?? node.span;
  const props = Object.fromEntries(
    Object.entries(node.props).map(([key, val]) => [key, fillValue(ctx, val, args, at)]),
  );
  const own = asTextValue(props.id);
  if (own) props.id = { kind: "string", value: `${id}.${own}` };
  return {
    ...node,
    args: node.args.map((val) => fillValue(ctx, val, args, at)),
    props,
    children: node.children.map((child) => fillNode(ctx, child, args, id, span)),
    span: at,
  };
}

/** Whether the call can be expanded; says everything that is wrong with it. */
function checkCall(ctx: ExpandCtx, call: DslNode, macro: Macro, stack: readonly string[]): boolean {
  const before = ctx.diagnostics.length;
  const fail = (code: string, message: string): void => report(ctx.diagnostics, code, message, call.span);
  const takes = macro.params.length > 0 ? `takes ${macro.params.join(", ")}` : "takes no params";
  if (stack.includes(macro.name)) fail("macro-cycle", `Macro ${[...stack, macro.name].join(" > ")} calls itself`);
  if (call.args.length > 0) fail("macro-args", `Name each value on '${macro.name}', as in key=value: it ${takes}`);
  if (call.children.length > 0) fail("macro-children", `Macro '${macro.name}' cannot have child blocks`);
  if (call.props.id && !asTextValue(call.props.id) && !isParam(call.props.id))
    fail("invalid-prop-type", `The id of '${macro.name}' must be text`);
  for (const name of macro.params) {
    if (!Object.hasOwn(call.props, name)) fail("missing-macro-param", `Macro '${macro.name}' needs ${name}=`);
  }
  for (const key of Object.keys(call.props)) {
    if (key !== "id" && !macro.params.includes(key)) {
      fail("unknown-macro-param", `Macro '${macro.name}' has no param '${key}': it ${takes}`);
    }
  }
  return ctx.diagnostics.length === before;
}

/** Stands in for a call that can't be expanded, so the surface's check doesn't also call it an unknown primitive. */
const failed = (call: DslNode): DslNode => ({ kind: "vstack", args: [], props: {}, children: [], span: call.span });

function openCall(
  ctx: ExpandCtx,
  call: DslNode,
  macro: Macro,
  scope: string,
  stack: readonly string[],
  span: Span | null,
): DslNode {
  if (!checkCall(ctx, call, macro, stack) || ctx.nodes > MAX_EXPANDED_NODES) return failed(call);
  const given = asTextValue(call.props.id);
  let id = given ?? "";
  for (let n = 1; !id; n += 1) {
    const auto = `${scope ? `${scope}.` : ""}${macro.name}-${n}`;
    if (!ctx.taken.has(auto)) id = auto;
  }
  ctx.taken.add(id);
  const root = fillNode(ctx, macro.body, new Map(Object.entries(call.props)), id, span);
  if (ctx.nodes > MAX_EXPANDED_NODES) {
    report(ctx.diagnostics, "macro-too-large", `Macros make more than ${MAX_EXPANDED_NODES} nodes here`, call.span);
    return failed(call);
  }
  // An option or a part keeps the name the body gives it: picks, mixes and `recommend` use it.
  if (given || (!ctx.macros.has(root.kind) && explicitNodeId(root) === null)) {
    root.props.id = { kind: "string", value: id };
  }
  return expandNode(ctx, root, id, [...stack, macro.name]);
}

function expandNode(ctx: ExpandCtx, node: DslNode, scope: string, stack: readonly string[]): DslNode {
  const macro = ctx.macros.get(node.kind);
  if (macro) return openCall(ctx, node, macro, scope, stack, node.span);
  // The children of `state` and `tokens` are names and values, which may be called what a macro is.
  if (PRIMITIVE_SPECS[node.kind]?.freeform) return node;
  return { ...node, children: node.children.map((child) => expandNode(ctx, child, scope, stack)) };
}

/**
 * Replaces each macro call in `nodes` with the macro's body. What comes out has the call's place in the source, so an
 * error in it points at what Claude wrote. A call without an id gets one that is not in `takenIds`.
 */
export function expandMacros(
  nodes: readonly DslNode[],
  macros: MacroSet,
  takenIds: Iterable<string> = [],
): { nodes: DslNode[]; diagnostics: Diagnostic[] } {
  if (macros.size === 0) return { nodes: [...nodes], diagnostics: [] };
  const ctx: ExpandCtx = { macros, diagnostics: [], taken: new Set(takenIds), nodes: 0 };
  for (const node of nodes) {
    walkTree(node, (n) => {
      const id = explicitNodeId(n);
      if (id) ctx.taken.add(id);
    });
  }
  return { nodes: nodes.map((node) => expandNode(ctx, node, "", [])), diagnostics: ctx.diagnostics };
}

function valuesIn(val: DslValue): DslValue[] {
  if (val.kind === "list") return [val, ...val.items.flatMap(valuesIn)];
  if (val.kind === "call") return [val, ...val.args.flatMap(valuesIn)];
  return [val];
}

function checkParamUse(body: DslNode, params: readonly string[], diagnostics: Diagnostic[]): void {
  walkTree(body, (node) => {
    for (const val of [...node.args, ...Object.values(node.props)].flatMap(valuesIn)) {
      if (val.kind === "string" && /\$param\b/.test(val.value)) {
        report(
          diagnostics,
          "invalid-macro-param",
          "$param.x can't stand inside a string, only as a whole value",
          node.span,
        );
      }
      if (val.kind === "var" && val.root === "param" && !params.includes(val.path[0] ?? "")) {
        const name = ["$param", ...val.path].join(".");
        report(diagnostics, "invalid-macro-param", `${name} is not in params=[${params.join(", ")}]`, node.span);
      }
    }
  });
}

function readParams(node: DslNode): string[] | null {
  const list = node.props.params;
  if (!list) return [];
  if (list.kind !== "list") return null;
  const names = list.items.map((item) => asTextValue(item) ?? "");
  const fine = names.every((name) => NAME.test(name) && name !== "id") && new Set(names).size === names.length;
  return fine ? names : null;
}

function readMacro(node: DslNode, macros: MacroSet, diagnostics: Diagnostic[]): Macro | null {
  const fail = (message: string): null => {
    report(diagnostics, "invalid-macro", message, node.span);
    return null;
  };
  if (node.kind !== "define") return fail(`Expected define "<name>" params=[...] { ... }, found '${node.kind}'`);
  const name = asTextValue(node.args[0]) ?? "";
  if (!NAME.test(name) || node.args.length > 1) return fail("A macro has one name, of letters, digits, - and _");
  if (Object.hasOwn(PRIMITIVE_SPECS, name)) return fail(`'${name}' is already a primitive`);
  if (macros.has(name)) return fail(`Macro '${name}' is defined twice`);
  const other = Object.keys(node.props).find((key) => key !== "params");
  if (other) return fail(`define takes only params=[...], not '${other}'`);
  const params = readParams(node);
  if (!params) return fail(`params of '${name}' must be a list of different names, and 'id' is always there`);
  const [body, second] = node.children;
  if (!body || second) return fail(`Macro '${name}' needs one node in its block: put several in a vstack or hstack`);
  if (body.props.id) return fail(`The outer node of '${name}' gets its id from the call, so it can't have one`);
  checkParamUse(body, params, diagnostics);
  return { name, params, body };
}

/** Opens a macro with its own params still in it, and checks the result as part of a surface. */
function checkMacro(macro: Macro, macros: MacroSet, diagnostics: Diagnostic[]): void {
  const ctx: ExpandCtx = { macros, diagnostics, taken: new Set(), nodes: 0 };
  const { span } = macro.body;
  const props = Object.fromEntries(
    macro.params.map((name): [string, DslValue] => [name, { kind: "var", root: "param", path: [name] }]),
  );
  const call: DslNode = { kind: macro.name, args: [], props, children: [], span };
  const opened = openCall(ctx, call, macro, "", [], null);
  // Which feeds there are is up to the surface that calls it, so a refresh() is fine here.
  const feeds: DslValue = { kind: "list", items: FEED_NAMES.map((value) => ({ kind: "string", value })) };
  const surface: DslNode = { kind: "surface", args: [], props: { feeds }, children: [opened], span };
  diagnostics.push(...validateSurface(surface).diagnostics);
}

/** Reads a file of `define` blocks. With any error in it, the macros are not safe to use. */
export function parseMacros(src: string): { macros: MacroSet; diagnostics: Diagnostic[] } {
  const { nodes, diagnostics } = parseDsl(src);
  const macros = new Map<string, Macro>();
  for (const node of nodes) {
    const macro = readMacro(node, macros, diagnostics);
    if (macro) macros.set(macro.name, macro);
  }
  if (diagnostics.length === 0) for (const macro of macros.values()) checkMacro(macro, macros, diagnostics);
  return { macros, diagnostics };
}
