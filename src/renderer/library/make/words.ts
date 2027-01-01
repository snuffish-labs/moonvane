// What a template's draft shows and what it asks for, in words read from its source (plan LB11): they are true of what is
// drawn now, also after you changed the source yourself.

import { type DslNode, type DslValue, type JsonObject, type JsonValue, parseAndValidateSurface } from "@moonvane/dsl";

const textOf = (value: DslValue | undefined): string | null =>
  value?.kind === "string" || value?.kind === "ident" ? value.value : null;

/** What holds other blocks and says nothing itself, so what is in it is named in its place. */
const HOLDS = new Set(["frame", "vstack", "hstack", "grid", "split", "bar", "card", "each", "when", "disclosure"]);
/** What isn't there to be read. */
const QUIET = new Set(["state", "tokens", "divider", "spacer", "icon"]);

const CHARTS: Record<string, string> = { bar: "Bars", line: "Lines", area: "An area" };
const KINDS: Record<string, string> = {
  text: "a line of text",
  list: "a list",
  table: "a table",
  diagram: "a diagram",
  drawing: "a drawing",
  sandbox: "a drawing with code",
  sparkline: "a small line",
  progress: "a progress bar",
  code: "code",
  diff: "a diff",
  options: "options to pick from",
  matrix: "a score table",
  recommend: "a recommendation",
  approval: "an approval",
  tabs: "tabs",
  badge: "a badge",
  button: "a button",
  input: "a field",
  select: "a choice",
  toggle: "a switch",
  slider: "a slider",
  popover: "a popover",
};

/** A block as it is named: its kind, and its own label where it has one. */
function named(node: DslNode): string {
  const chart = node.kind === "chart" ? CHARTS[textOf(node.props.kind) ?? ""] : undefined;
  const kind = chart ?? KINDS[node.kind] ?? (node.kind === "chart" ? "a chart" : `a ${node.kind}`);
  const label = textOf(node.props.label) ?? textOf(node.props.title);
  return label ? `${kind}, “${label}”` : kind;
}

const blocksIn = (nodes: readonly DslNode[]): string[] =>
  nodes
    .filter((n) => !QUIET.has(n.kind))
    .flatMap((n) => (HOLDS.has(n.kind) && n.children.length > 0 ? blocksIn(n.children) : [named(n)]));

/** What a template's file says it is for, in the lines it begins with; null when it doesn't. */
export function whenIn(source: string): string | null {
  const lines = source.split("\n");
  const starts = lines.findIndex((line) => !/^\s*($|#|\/\/)/.test(line));
  const head = starts < 0 ? lines : lines.slice(0, starts);
  return head.map((line) => /^\s*#\s*when:\s*(.*\S)/.exec(line)?.[1]).find((says) => says !== undefined) ?? null;
}

const MOST = 4;

/** What the surface `dsl` shows, block by block; null for one that isn't drawn or can't be read. */
export function showsWords(dsl: string): string | null {
  const { surface } = parseAndValidateSurface(dsl);
  const blocks = surface ? [...new Set(blocksIn(surface.children))] : [];
  if (blocks.length === 0) return null;
  const rest = blocks.length - MOST;
  const said = [...blocks.slice(0, MOST), ...(rest > 0 ? [`${rest} more`] : [])];
  const text = said.length === 1 ? said.join("") : `${said.slice(0, -1).join("; ")}; and ${said.at(-1)}`;
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** A part of the data a template is filled in with. */
export type Asked = { name: string; what: string };

function kindOf(value: JsonValue): string {
  if (Array.isArray(value)) {
    const [first] = value;
    if (first === undefined) return "a list";
    if (typeof first === "object" && first !== null && !Array.isArray(first))
      return `a list, each with ${listed(Object.keys(first))}`;
    return `a list, each ${kindOf(first)}`;
  }
  if (value === null) return "a value";
  if (typeof value === "object") return `an object with ${listed(Object.keys(value))}`;
  if (typeof value === "string") return "text";
  return typeof value === "number" ? "a number" : "yes or no";
}

const listed = (names: readonly string[]): string =>
  names.length < 2 ? (names[0] ?? "nothing") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** What a template that shows `data` is filled in with when it is used. */
export const asksFor = (data: JsonObject): Asked[] =>
  Object.entries(data).map(([name, value]) => ({ name, what: kindOf(value) }));

/** The same in a line; null for a template that asks for nothing. */
export function asksWords(data: JsonObject): string | null {
  const asks = asksFor(data);
  return asks.length === 0 ? null : asks.map(({ name, what }) => `${name}, ${what}`).join("; ");
}
