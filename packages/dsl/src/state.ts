// MoonVane DSL state, patch, and Mix-and-Match AST reducers.

import type {
  Diagnostic,
  DslNode,
  DslValue,
  JsonObject,
  JsonPatchOp,
  JsonValue,
  PatchOp,
  SurfacePatch,
} from "./ast.js";
import { type EvalScope, resolveVarPath } from "./expr.js";
import { expandMacros, type MacroSet, NO_MACROS } from "./macros.js";
import { parseDsl } from "./parser.js";
import { BLOCKED_KEYS, explicitNodeId, PRIMITIVE_SPECS, sectionOwner, validateSurface, walkTree } from "./schema.js";

/** Converts a literal or list `DslValue` into a plain JSON value. */
export function dslValueToJson(val: DslValue): JsonValue {
  if (val.kind === "string" || val.kind === "ident") return val.value;
  if (val.kind === "number" || val.kind === "boolean") return val.value;
  if (val.kind === "null") return null;
  if (val.kind === "list") return val.items.map(dslValueToJson);
  if (val.kind === "pointer") return `/${val.segments.join("/")}`;
  if (val.kind === "var") return `$${val.root}.${val.path.join(".")}`;
  if (val.kind === "ref") return val.prop ? `@${val.target}.${val.prop}` : `@${val.target}`;
  return val.name;
}

/** Extracts initial `$ui` defaults declared in `state { ... }` blocks inside a surface. */
export function extractInitialUi(surface: DslNode): JsonObject {
  const out: JsonObject = {};
  const visit = (node: DslNode): void => {
    if (node.kind === "state") {
      for (const entry of node.children) {
        if (BLOCKED_KEYS.has(entry.kind)) continue;
        const val = entry.args[0];
        if (val) out[entry.kind] = dslValueToJson(val);
      }
      return;
    }
    for (const child of node.children) visit(child);
  };
  visit(surface);
  return out;
}

/** Extracts editable design tokens declared in `tokens { --accent "#89b4fa" }` blocks. */
export function extractTokens(surface: DslNode): Record<string, string> {
  const out: Record<string, string> = {};
  const visit = (node: DslNode): void => {
    if (node.kind === "tokens") {
      for (const entry of node.children) {
        if (BLOCKED_KEYS.has(entry.kind)) continue;
        const val = entry.args[0];
        if (val) out[entry.kind] = String(dslValueToJson(val));
      }
      return;
    }
    for (const child of node.children) visit(child);
  };
  visit(surface);
  return out;
}

function decodePointer(path: string): string[] | null {
  if (path === "") return [];
  if (!path.startsWith("/")) return null;
  const segs = path
    .slice(1)
    .split("/")
    .map((s) => s.replaceAll("~1", "/").replaceAll("~0", "~"));
  if (segs.some((s) => BLOCKED_KEYS.has(s))) return null;
  return segs;
}

function setInArray(
  arr: readonly JsonValue[],
  head: string,
  rest: readonly string[],
  value: JsonValue,
  mode: "add" | "replace",
): JsonValue {
  const next = [...arr];
  if (rest.length === 0) {
    if (head === "-" && mode === "add") {
      next.push(value);
      return next;
    }
    const idx = Number(head);
    if (!Number.isInteger(idx) || idx < 0 || idx > next.length) return next;
    if (mode === "add") next.splice(idx, 0, value);
    else if (idx < next.length) next[idx] = value;
    return next;
  }
  const idx = Number(head);
  if (!Number.isInteger(idx) || idx < 0 || idx >= next.length) return next;
  const child = next[idx];
  if (child !== undefined) next[idx] = setAtSegments(child, rest, value, mode);
  return next;
}

function setAtSegments(
  container: JsonValue,
  segs: readonly string[],
  value: JsonValue,
  mode: "add" | "replace",
): JsonValue {
  if (segs.length === 0) return value;
  const [head, ...rest] = segs;
  if (head === undefined) return value;
  if (Array.isArray(container)) return setInArray(container, head, rest, value, mode);

  const obj: JsonObject = container && typeof container === "object" ? { ...container } : {};
  if (rest.length === 0) {
    obj[head] = value;
    return obj;
  }
  const existing = Object.hasOwn(obj, head) ? obj[head] : {};
  obj[head] = setAtSegments(existing ?? {}, rest, value, mode);
  return obj;
}

function removeAtSegments(container: JsonValue, segs: readonly string[]): JsonValue {
  if (segs.length === 0 || container === null || typeof container !== "object") return container;
  const [head, ...rest] = segs;
  if (head === undefined) return container;

  if (Array.isArray(container)) {
    const idx = Number(head);
    if (!Number.isInteger(idx) || idx < 0 || idx >= container.length) return container;
    const next = [...container];
    if (rest.length === 0) {
      next.splice(idx, 1);
      return next;
    }
    const child = next[idx];
    if (child !== undefined) next[idx] = removeAtSegments(child, rest);
    return next;
  }

  if (!Object.hasOwn(container, head)) return container;
  const obj: JsonObject = { ...container };
  if (rest.length === 0) {
    delete obj[head];
    return obj;
  }
  const child = obj[head];
  if (child !== undefined) obj[head] = removeAtSegments(child, rest);
  return obj;
}

/** Applies RFC 6902 JSON Patch operations (`add`, `replace`, `remove`) immutably to `$data`. */
export function applyJsonPatch(data: JsonObject, ops: readonly JsonPatchOp[]): JsonObject {
  let cur: JsonValue = data;
  for (const op of ops) {
    const segs = decodePointer(op.path);
    if (!segs || segs.length === 0) continue;
    cur = op.op === "remove" ? removeAtSegments(cur, segs) : setAtSegments(cur, segs, op.value, op.op);
  }
  return cur && typeof cur === "object" && !Array.isArray(cur) ? cur : data;
}

function readUiPath(ui: JsonObject, path: readonly string[]): JsonValue | undefined {
  let cur: JsonValue | undefined = ui;
  for (const seg of path) {
    if (!cur || typeof cur !== "object" || Array.isArray(cur)) return undefined;
    cur = Object.hasOwn(cur, seg) ? cur[seg] : undefined;
  }
  return cur;
}

/**
 * Applies a local `$ui` mutation (`set` or `toggle` call value) immutably. A variable `set` is given is read where the
 * action stands, in `scope`; one that stands for nothing sets null.
 */
export function applyUiAction(
  ui: JsonObject,
  action: Extract<DslValue, { kind: "call" }>,
  scope: Omit<EvalScope, "ui"> = { data: {} },
): JsonObject {
  const target = action.args[0];
  if (!target || target.kind !== "var" || target.root !== "ui" || target.path.length === 0) return ui;
  if (target.path.some((s) => BLOCKED_KEYS.has(s))) return ui;

  const given = action.args[1];
  let value: JsonValue;
  if (action.name === "toggle") value = !readUiPath(ui, target.path);
  else if (action.name !== "set" || !given) return ui;
  else if (given.kind === "var") value = resolveVarPath({ ...scope, ui }, given.root, given.path) ?? null;
  else value = dslValueToJson(given);

  const next = setAtSegments(ui, target.path, value, "replace");
  return next && typeof next === "object" && !Array.isArray(next) ? next : ui;
}

function asPointerPath(v: DslValue | undefined): string | null {
  if (!v) return null;
  if (v.kind === "pointer") return `/${v.segments.join("/")}`;
  if (v.kind === "string" && v.value.startsWith("/")) return v.value;
  return null;
}

function patchError(diagnostics: Diagnostic[], node: DslNode, code: string, message: string): null {
  diagnostics.push({ severity: "error", code, message, line: node.span.line, col: node.span.col });
  return null;
}

function parseDataPatchOp(node: DslNode, diagnostics: Diagnostic[]): PatchOp | null {
  const path = asPointerPath(node.args[0]);
  if (node.kind === "data-remove") {
    return path
      ? { op: "data-remove", path }
      : patchError(diagnostics, node, "invalid-patch-data-remove", "data-remove requires a JSON pointer");
  }
  const val = node.args[1];
  if (!path || !val) {
    return patchError(
      diagnostics,
      node,
      "invalid-patch-data",
      "data requires a JSON pointer and value (e.g. data /step = 3)",
    );
  }
  return { op: "data", path, value: dslValueToJson(val) };
}

function parseNodePatchOp(node: DslNode, diagnostics: Diagnostic[]): PatchOp | null {
  const ref = node.args[0];
  if (!ref || ref.kind !== "ref") {
    return patchError(diagnostics, node, `invalid-patch-${node.kind}`, `${node.kind} requires a @target reference`);
  }
  // The parser reads the last part of a dotted id (`@list.row-2`) as a prop, but only `set` takes one.
  const target = ref.prop ? `${ref.target}.${ref.prop}` : ref.target;
  if (node.kind === "remove") return { op: "remove", target };
  if (node.kind === "set") {
    const val = node.args[1];
    if (ref.prop === "id") {
      return patchError(
        diagnostics,
        node,
        "invalid-patch-set",
        "set can't change a node's id; replace the node instead",
      );
    }
    return ref.prop && val
      ? { op: "set", target: ref.target, prop: ref.prop, value: val, span: node.span }
      : patchError(diagnostics, node, "invalid-patch-set", "set requires @node.prop and a value");
  }
  if (node.kind === "append") {
    return node.children.length > 0
      ? { op: "append", target, nodes: node.children, span: node.span }
      : patchError(diagnostics, node, "invalid-patch-append", "append requires @target { ... }");
  }
  const replacement = node.children[0];
  return replacement
    ? { op: "replace", target, node: replacement }
    : patchError(diagnostics, node, "invalid-patch-replace", "replace requires @target { <node> }");
}

function parsePatchOpNode(node: DslNode, diagnostics: Diagnostic[]): PatchOp | null {
  if (node.kind === "data" || node.kind === "data-remove") return parseDataPatchOp(node, diagnostics);
  if (node.kind === "set" || node.kind === "append" || node.kind === "replace" || node.kind === "remove") {
    return parseNodePatchOp(node, diagnostics);
  }
  return patchError(diagnostics, node, "unknown-patch-op", `Unknown patch operation '${node.kind}'`);
}

/** Parses a `patch "<surface-id>" { ... }` DSL block into typed operations. */
export function parsePatch(src: string): { patch: SurfacePatch | null; diagnostics: Diagnostic[] } {
  const parsed = parseDsl(src, { streaming: false });
  const diagnostics = [...parsed.diagnostics];
  const root = parsed.nodes[0];
  if (root?.kind !== "patch") {
    diagnostics.push({
      severity: "error",
      code: "expected-patch",
      message: "Expected a top-level 'patch' block",
      line: root?.span.line ?? 1,
      col: root?.span.col ?? 1,
    });
    return { patch: null, diagnostics };
  }
  const idArg = root.args[0];
  const surfaceId = idArg && (idArg.kind === "string" || idArg.kind === "ident") ? idArg.value : null;
  if (!surfaceId) {
    diagnostics.push({
      severity: "error",
      code: "missing-patch-id",
      message: "patch block requires a target surface id",
      line: root.span.line,
      col: root.span.col,
    });
    return { patch: null, diagnostics };
  }
  const ops: PatchOp[] = [];
  for (const child of root.children) {
    const op = parsePatchOpNode(child, diagnostics);
    if (op) ops.push(op);
  }
  return { patch: { surfaceId, ops }, diagnostics };
}

function updateNodeInTree(
  node: DslNode,
  target: string,
  fn: (hit: DslNode) => DslNode | null,
): { node: DslNode | null; matched: boolean } {
  if (node.id === target) {
    return { node: fn(node), matched: true };
  }
  let matched = false;
  const nextChildren: DslNode[] = [];
  for (const child of node.children) {
    const res = updateNodeInTree(child, target, fn);
    if (res.matched) matched = true;
    if (res.node) nextChildren.push(res.node);
  }
  return matched ? { node: { ...node, children: nextChildren }, matched: true } : { node, matched: false };
}

export type ApplyPatchResult = {
  surface: DslNode;
  data: JsonObject;
  applied: number;
  missing: string[];
  /** Why the patch would break the surface. When there are any, nothing was applied. */
  diagnostics: Diagnostic[];
  /** The ids patches have dropped from the surface so far, to pass to the surface's next patch. */
  retiredIds: ReadonlySet<string>;
};

type NodeOp = Exclude<PatchOp, { op: "data" | "data-remove" }>;

/** `set` and `append` give the node their own span, so a diagnostic about it points into the patch Claude just wrote. */
function applyNodeOp(hit: DslNode, op: NodeOp): DslNode | null {
  if (op.op === "set") return { ...hit, props: { ...hit.props, [op.prop]: op.value }, span: op.span };
  if (op.op === "append") return { ...hit, children: [...hit.children, ...op.nodes], span: op.span };
  if (op.op === "replace") {
    // Without an id of its own the new node takes over the old one's, so what names that node still reaches it.
    return explicitNodeId(op.node) === null && hit.id !== undefined ? { ...op.node, id: hit.id } : op.node;
  }
  return null;
}

/** Expands the macro calls that `op` puts in `hit`, or in its place. */
function expandOp(
  op: NodeOp,
  hit: DslNode,
  macros: MacroSet,
  surface: DslNode,
  retired: ReadonlySet<string>,
): { op: NodeOp; diagnostics: Diagnostic[] } {
  // What goes in a `state` or `tokens` block is names and values, which may be called what a macro is.
  if (op.op === "append" && !PRIMITIVE_SPECS[hit.kind]?.freeform) {
    const { nodes, diagnostics } = expandMacros(op.nodes, macros, [...idsIn(surface), ...retired]);
    return { op: { ...op, nodes }, diagnostics };
  }
  if (op.op === "replace") {
    // The ids in the old node are free again, so the same call gets the same ids inside it.
    const old = idsIn(hit);
    const others = [...idsIn(surface)].filter((id) => !old.has(id));
    const { nodes, diagnostics } = expandMacros([op.node], macros, [...others, ...retired], hit.id);
    return { op: { ...op, node: nodes[0] ?? op.node }, diagnostics };
  }
  return { op, diagnostics: [] };
}

function idsIn(surface: DslNode): Set<string> {
  const ids = new Set<string>();
  walkTree(surface, (n) => {
    if (n.id) ids.add(n.id);
  });
  return ids;
}

function droppedIds(before: DslNode, after: DslNode): string[] {
  const kept = idsIn(after);
  return [...idsIn(before)].filter((id) => !kept.has(id));
}

/** Whether `target` is in a section of `owner`, is the section itself, or is elsewhere; null when it isn't there. */
function placeOf(
  node: DslNode,
  target: string,
  owner: string,
  inside = false,
): "inside" | "section" | "outside" | null {
  const isSection = sectionOwner(node) === owner;
  if (node.id === target) return isSection ? "section" : inside ? "inside" : "outside";
  for (const child of node.children) {
    const place = placeOf(child, target, owner, inside || isSection);
    if (place) return place;
  }
  return null;
}

/** Why the worker `owner` may not make `op`, or null when it stays in its own section and `$data`. */
function whyOutside(surface: DslNode, op: PatchOp, owner: string): string | null {
  if (op.op === "data" || op.op === "data-remove") {
    return decodePointer(op.path)?.[0] === owner
      ? null
      : `'${owner}' may only change $data under /${owner}, not ${op.path}`;
  }
  const place = placeOf(surface, op.target, owner);
  if (place === "outside") return `@${op.target} isn't in the section of '${owner}'`;
  if (place !== "section") return null;
  if (op.op === "replace" || op.op === "remove") {
    return `'${owner}' can't ${op.op} its whole section @${op.target}: change what is inside it`;
  }
  return op.op === "set" && op.prop === "owner" ? `'${owner}' can't give its section @${op.target} away` : null;
}

function outOfSection(surface: DslNode, op: PatchOp, owner: string | null): Diagnostic | null {
  const message = owner === null ? null : whyOutside(surface, op, owner);
  if (message === null) return null;
  const { line, col } = "span" in op ? op.span : { line: 1, col: 1 };
  return { severity: "error", code: "not-your-section", message, line, col };
}

/** These set the `$ui`, the tokens or the recommendation of the whole surface, wherever they stand in it. */
const SURFACE_WIDE: ReadonlySet<string> = new Set(["state", "tokens", "recommend"]);

/** What a worker's `op` would put in its section that reaches past it. */
function surfaceWideNodes(op: NodeOp, hit: DslNode, owner: string | null): Diagnostic[] {
  if (owner === null || PRIMITIVE_SPECS[hit.kind]?.freeform) return [];
  const found: Diagnostic[] = [];
  for (const added of op.op === "append" ? op.nodes : op.op === "replace" ? [op.node] : []) {
    walkTree(added, (n) => {
      if (!SURFACE_WIDE.has(n.kind)) return;
      const message = `'${owner}' can't add <${n.kind}>: it applies to the whole surface`;
      found.push({ severity: "error", code: "not-your-section", message, line: n.span.line, col: n.span.col });
    });
  }
  return found;
}

function dataOpOf(op: Exclude<PatchOp, NodeOp>): JsonPatchOp {
  return op.op === "data" ? { op: "replace", path: op.path, value: op.value } : { op: "remove", path: op.path };
}

/** Checks a patched surface as an opened one, and that it is still the same surface: replies and patches name its id. */
function validatePatched(
  patched: DslNode,
  id: string | undefined,
  retiredIds: ReadonlySet<string>,
): { surface: DslNode; diagnostics: Diagnostic[] } {
  const { surface, diagnostics } = validateSurface(patched, retiredIds);
  if (surface && surface.id !== id) {
    const message = `A patch can't change the surface's id from '${id}' to '${surface.id}'`;
    const { line, col } = patched.span;
    diagnostics.push({ severity: "error", code: "changed-surface-id", message, line, col });
  }
  return { surface: surface ?? patched, diagnostics };
}

/**
 * Applies a `SurfacePatch` immutably to both the surface AST and `$data` store. Each op must leave a valid surface; if
 * one doesn't, nothing is applied and `diagnostics` says why. No new node gets an automatic id from `retiredIds`: a
 * draft comment on the removed node would move to it. With an `owner`, ops may only reach that worker's sections and
 * its own key in `$data`.
 */
export function applySurfacePatch(
  surface: DslNode,
  data: JsonObject,
  patch: SurfacePatch,
  retiredIds: ReadonlySet<string> = new Set(),
  macros: MacroSet = NO_MACROS,
  owner: string | null = null,
): ApplyPatchResult {
  const retired = new Set(retiredIds);
  let nextSurface = surface;
  let nextData = data;
  let applied = 0;
  const missing: string[] = [];
  const diagnostics: Diagnostic[] = [];

  for (const op of patch.ops) {
    const refused = outOfSection(nextSurface, op, owner);
    if (refused) {
      diagnostics.push(refused);
      continue;
    }
    if (op.op === "data" || op.op === "data-remove") {
      nextData = applyJsonPatch(nextData, [dataOpOf(op)]);
      applied += 1;
      continue;
    }
    const opErrors: Diagnostic[] = [];
    const before = nextSurface;
    const res = updateNodeInTree(before, op.target, (hit) => {
      const expanded = expandOp(op, hit, macros, before, retired);
      opErrors.push(...expanded.diagnostics, ...surfaceWideNodes(expanded.op, hit, owner));
      return applyNodeOp(hit, expanded.op);
    });
    if (!res.matched || !res.node) {
      missing.push(op.target);
      continue;
    }
    const checked = validatePatched(res.node, surface.id, retired);
    checked.diagnostics.unshift(...opErrors);
    if (checked.diagnostics.length > 0) {
      // Go on from the surface before this op, so Claude hears what is wrong with every op at once.
      diagnostics.push(...checked.diagnostics);
      continue;
    }
    for (const id of droppedIds(nextSurface, checked.surface)) retired.add(id);
    nextSurface = checked.surface;
    applied += 1;
  }

  if (diagnostics.length > 0) return { surface, data, applied: 0, missing: [], diagnostics, retiredIds };
  return { surface: nextSurface, data: nextData, applied, missing, diagnostics, retiredIds: retired };
}

function optionIdOf(node: DslNode): string | null {
  if (node.id) return node.id;
  const first = node.args[0];
  return first && (first.kind === "string" || first.kind === "ident") ? first.value : null;
}

function partNameOf(node: DslNode): string | null {
  const first = node.args[0];
  if (first && (first.kind === "string" || first.kind === "ident")) return first.value;
  const prop = node.props.name;
  return prop && (prop.kind === "string" || prop.kind === "ident") ? prop.value : null;
}

export function collectOptions(surface: DslNode): Map<string, DslNode> {
  const options = new Map<string, DslNode>();
  const visit = (n: DslNode): void => {
    if (n.kind === "option") {
      const id = optionIdOf(n);
      if (id) options.set(id, n);
      return;
    }
    for (const c of n.children) visit(c);
  };
  visit(surface);
  return options;
}

export function findPartInOption(option: DslNode, name: string): DslNode | null {
  if (option.kind === "part" && partNameOf(option) === name) return option;
  for (const child of option.children) {
    const hit = findPartInOption(child, name);
    if (hit) return hit;
  }
  return null;
}

function cloneValue(val: DslValue): DslValue {
  if (val.kind === "list") return { kind: "list", items: val.items.map(cloneValue) };
  if (val.kind === "call") return { kind: "call", name: val.name, args: val.args.map(cloneValue) };
  if (val.kind === "var") return { kind: "var", root: val.root, path: [...val.path] };
  if (val.kind === "pointer") return { kind: "pointer", segments: [...val.segments] };
  return { ...val };
}

function cloneNode(node: DslNode): DslNode {
  const props: Record<string, DslValue> = {};
  for (const [k, v] of Object.entries(node.props)) props[k] = cloneValue(v);
  return {
    ...node,
    args: node.args.map(cloneValue),
    props,
    children: node.children.map(cloneNode),
    span: { ...node.span },
  };
}

function spliceParts(node: DslNode, replacements: ReadonlyMap<string, DslNode>): DslNode {
  if (node.kind === "part") {
    const name = partNameOf(node);
    const swap = name ? replacements.get(name) : undefined;
    if (swap) return cloneNode(swap);
  }
  return { ...node, children: node.children.map((c) => spliceParts(c, replacements)) };
}

/**
 * Combines a base `option` with `part` subtrees chosen from other options in the same surface.
 * Returns null if `baseOptionId` does not exist in `surface`.
 */
export function combineMixedOptions(
  surface: DslNode,
  baseOptionId: string,
  mix: Readonly<Record<string, string>>,
): DslNode | null {
  const options = collectOptions(surface);
  const base = options.get(baseOptionId);
  if (!base) return null;

  const replacements = new Map<string, DslNode>();
  for (const [partName, sourceOptionId] of Object.entries(mix)) {
    const sourceOpt = options.get(sourceOptionId);
    if (!sourceOpt) continue;
    const partNode = findPartInOption(sourceOpt, partName);
    if (partNode) replacements.set(partName, partNode);
  }

  return spliceParts(base, replacements);
}
