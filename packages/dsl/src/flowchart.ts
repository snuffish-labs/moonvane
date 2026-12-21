// Parser for the `diagram` primitive's body: the flowchart part of Mermaid's syntax, without subgraphs or styling.

export type FlowShape = "box" | "round" | "pill" | "circle" | "diamond" | "store";
export type FlowNode = { id: string; label: string; shape: FlowShape };
export type FlowEdge = { from: string; to: string; label?: string; line: "solid" | "dotted" | "thick"; arrow: boolean };
export type Flowchart = { direction: "TB" | "BT" | "LR" | "RL"; nodes: FlowNode[]; edges: FlowEdge[] };

const HEADER = /^(?:flowchart|graph)(?:\s+(TB|TD|BT|LR|RL))?$/;
const NODE_ID = /^[\p{L}\p{N}_]+(?:[-.][\p{L}\p{N}_]+)*/u;
/** Opening and closing marks of each shape, longest first, so `([` isn't read as `(`. */
const SHAPES: readonly (readonly [open: string, close: string, shape: FlowShape])[] = [
  ["([", "])", "pill"],
  ["[(", ")]", "store"],
  ["((", "))", "circle"],
  ["[", "]", "box"],
  ["(", ")", "round"],
  ["{", "}", "diamond"],
];
/** `-->`, `---`, `-.->`, `==>`, each with an optional label as `-->|text|` or `-- text -->`. */
const LINK =
  /^(?:(?:--|-\.|==)\s*(?<inline>[^|\s>=.-][^|]*?)\s*)?(?<mark>--+[->]|-?\.+->?|==+[=>])(?:\s*\|(?<piped>[^|]*)\|)?/;

class FlowError extends Error {}

type Reader = { text: string; nodes: Map<string, FlowNode> };

function skipSpace(r: Reader): void {
  r.text = r.text.trimStart();
}

function cleanLabel(raw: string): string {
  const text = raw.trim();
  const inner = text.length > 1 && text.startsWith('"') && text.endsWith('"') ? text.slice(1, -1) : text;
  return inner.replace(/<br\s*\/?>/g, "\n");
}

/** Reads `[Label]` or `["A label with ] in it"]` after a node's id; null when the id stands alone. */
function readShape(r: Reader): { label: string; shape: FlowShape } | null {
  const shape = SHAPES.find(([open]) => r.text.startsWith(open));
  if (!shape) return null;
  const [open, close, name] = shape;
  const quoted = /^\s*"[^"]*"\s*/.exec(r.text.slice(open.length))?.[0];
  const end = r.text.indexOf(close, open.length + (quoted?.length ?? 0));
  if (end === -1) throw new FlowError(`'${open}' has no closing '${close}'`);
  const label = cleanLabel(r.text.slice(open.length, end));
  r.text = r.text.slice(end + close.length);
  return { label, shape: name };
}

function readNode(r: Reader): string {
  skipSpace(r);
  const id = NODE_ID.exec(r.text)?.[0];
  if (id === undefined) throw new FlowError(`expected a node at '${r.text.slice(0, 20)}'`);
  r.text = r.text.slice(id.length);
  const shape = readShape(r);
  // A later mention without a shape keeps the label the node already has.
  if (shape) r.nodes.set(id, { id, ...shape });
  else if (!r.nodes.has(id)) r.nodes.set(id, { id, label: id, shape: "box" });
  skipSpace(r);
  return id;
}

/** One or more nodes joined with `&`. */
function readGroup(r: Reader): string[] {
  const ids = [readNode(r)];
  while (r.text.startsWith("&")) {
    r.text = r.text.slice(1);
    ids.push(readNode(r));
  }
  return ids;
}

function readLink(r: Reader): Pick<FlowEdge, "label" | "line" | "arrow"> {
  const found = LINK.exec(r.text);
  const mark = found?.groups?.mark;
  if (!found || !mark) throw new FlowError(`expected a link such as --> at '${r.text.slice(0, 20)}'`);
  r.text = r.text.slice(found[0].length);
  const label = cleanLabel(found.groups?.piped ?? found.groups?.inline ?? "");
  return {
    ...(label ? { label } : {}),
    line: mark.startsWith("=") ? "thick" : mark.includes(".") ? "dotted" : "solid",
    arrow: mark.endsWith(">"),
  };
}

function readStatement(r: Reader, edges: FlowEdge[]): void {
  let from = readGroup(r);
  while (r.text) {
    const link = readLink(r);
    const to = readGroup(r);
    for (const a of from) for (const b of to) edges.push({ from: a, to: b, ...link });
    from = to;
  }
}

/** Parses a flowchart, or says which line it can't draw and why. */
export function parseFlowchart(src: string): { chart: Flowchart } | { error: string } {
  const lines = src.split("\n").map((text, i) => ({ text: text.trim().replace(/;$/, ""), line: i + 1 }));
  const [header, ...body] = lines.filter(({ text }) => text && !text.startsWith("%%"));
  const head = HEADER.exec(header?.text ?? "");
  if (!head) return { error: "a diagram starts with 'flowchart TD' or 'flowchart LR'" };
  const nodes = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];
  for (const { text, line } of body) {
    const keyword = /^(?:subgraph|end|direction|classDef|class|style|linkStyle|click)(?=\s+[^\s\-=.&]|$)/.exec(
      text,
    )?.[0];
    if (keyword) return { error: `line ${line}: '${keyword}' isn't supported` };
    try {
      readStatement({ text, nodes }, edges);
    } catch (e) {
      if (!(e instanceof FlowError)) throw e;
      return { error: `line ${line}: ${e.message}` };
    }
  }
  if (nodes.size === 0) return { error: "the diagram has no nodes" };
  const direction = head[1] === "TD" || head[1] === undefined ? "TB" : (head[1] as Flowchart["direction"]);
  return { chart: { direction, nodes: [...nodes.values()], edges } };
}
