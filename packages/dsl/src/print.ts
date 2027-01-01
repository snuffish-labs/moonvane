// MoonVane DSL printer: a surface AST back to source, so a surface that patches changed can be copied as it is now.

import type { DslNode, DslValue, JsonObject } from "./ast.js";
import { explicitNodeId, feedPointer, surfaceFeeds } from "./schema.js";
import { applyJsonPatch } from "./state.js";

export function quoteString(value: string): string {
  const escaped = value
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r")
    .replaceAll("\t", "\\t");
  return `"${escaped}"`;
}

/** Code and mockups stay readable in a `"""` block, unless the text holds what would end the block early. */
function printString(value: string): string {
  const block = value.includes("\n") && !value.includes('"""') && !value.endsWith('"');
  return block ? `"""\n${value}"""` : quoteString(value);
}

function printValue(val: DslValue): string {
  switch (val.kind) {
    case "string":
      return printString(val.value);
    case "number":
    case "boolean":
      return String(val.value);
    case "null":
      return "null";
    case "ident":
      return val.value;
    case "var":
      return `$${[val.root, ...val.path].join(".")}`;
    case "ref":
      return val.prop ? `@${val.target}.${val.prop}` : `@${val.target}`;
    case "pointer":
      return `/${val.segments.join("/")}`;
    case "call":
      return `${val.name}(${val.args.map(printValue).join(", ")})`;
    case "list":
      return `[${val.items.map(printValue).join(", ")}]`;
  }
}

/**
 * The id a patch's `replace` carried over to a node that names none, or null: other nodes and `$data` may still use it.
 * An automatic id is its parent's, the kind and a number, and comes back by itself.
 */
function carriedId(node: DslNode, parentId: string): string | null {
  if (!node.id || explicitNodeId(node) !== null) return null;
  const auto = parentId ? `${parentId}.${node.kind}-` : `${node.kind}-`;
  if (node.id.startsWith(auto) && /^\d+$/.test(node.id.slice(auto.length))) return null;
  // Reading the source puts the option's id before a part's again.
  const scope = `${parentId}.`;
  return node.kind === "part" && node.id.startsWith(scope) ? node.id.slice(scope.length) : node.id;
}

function printNode(node: DslNode, indent: string, parentId: string): string {
  const props = Object.entries(node.props).map(([key, val]) => `${key}=${printValue(val)}`);
  const id = carriedId(node, parentId);
  if (id) props.unshift(`id=${quoteString(id)}`);
  const header = `${indent}${[node.kind, ...node.args.map(printValue), ...props].join(" ")}`;
  if (node.children.length === 0) return `${header}\n`;
  return `${header} {\n${node.children.map((child) => printNode(child, `${indent}  `, node.id ?? "")).join("")}${indent}}\n`;
}

/** The surface's own `$data`: MoonVane fills in its feeds again wherever it is shown, with what is true there. */
function ownData(surface: DslNode, data: JsonObject): JsonObject {
  const paths = surfaceFeeds(surface).map(feedPointer);
  const own = applyJsonPatch(
    data,
    paths.map((path) => ({ op: "remove", path })),
  );
  const parents = new Set(paths.map((path) => path.split("/")[1]));
  return Object.fromEntries(
    Object.entries(own).filter(([key, val]) => !(parents.has(key) && JSON.stringify(val) === "{}")),
  );
}

/**
 * A surface as DSL source to use again somewhere else. It starts with a comment holding the `$data` it showed, but for
 * its live feeds, since the DSL has no block for data. It leaves out `replaces`, which names a surface only its own session has.
 */
export function printSurface(surface: DslNode, data: JsonObject): string {
  const { replaces: _, ...props } = surface.props;
  const own = ownData(surface, data);
  const shown = Object.keys(own).length > 0 ? `# $data: ${JSON.stringify(own)}\n` : "";
  return shown + printNode({ ...surface, props }, "", "");
}

/**
 * The `$data` that a source printed by `printSurface` shows, from the comment lines it begins with: none when it has
 * no such line. Throws for a line that doesn't hold a JSON object, so a file changed by hand says what is wrong.
 */
export function printedData(source: string): JsonObject {
  for (const raw of source.split("\n")) {
    const line = raw.trim();
    if (line === "") continue;
    if (!line.startsWith("#") && !line.startsWith("//")) break;
    const text = /^#\s*\$data:\s*(.*)$/.exec(line)?.[1];
    if (text === undefined) continue;
    const data: unknown = JSON.parse(text);
    if (typeof data !== "object" || data === null || Array.isArray(data))
      throw new Error("The `# $data:` line holds no JSON object");
    return data as JsonObject;
  }
  return {};
}
