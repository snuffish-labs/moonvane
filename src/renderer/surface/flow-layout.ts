// Places a flowchart in layers: nodes in rows by their longest path from a start, links bent around the rows between.

import type { Flowchart, FlowEdge, FlowNode } from "@moonvane/dsl";

type XY = { x: number; y: number };
export type PlacedNode = FlowNode & XY & { width: number; height: number };
export type PlacedEdge = FlowEdge & { id: number; points: XY[]; labelAt: XY };
export type FlowLayout = { width: number; height: number; nodes: PlacedNode[]; edges: PlacedEdge[] };

/** Between nodes in a layer, between layers, and around the whole, in px. */
const GAP = 28;
const LAYER_GAP = 48;
const MARGIN = 12;
/** What a label character and line take at `--text-sm`; a little wide, so a label never outgrows its node. */
const CHAR = 7;
const LINE = 18;
const MAX_CHARS = 26;
const LABEL_CHAR = 6.5;
/** Characters about twice as wide as a Latin one, which a line can also break between. */
const WIDE =
  "[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}\\u3000-\\u303f\\uff00-\\uffef\\p{Extended_Pictographic}]";
const WORDS = new RegExp(`${WIDE}|(?:(?!${WIDE})\\S)+|\\s+`, "gu");
const WIDE_CHAR = new RegExp(WIDE, "gu");

/** A node, a link's label, or a bend that carries a link past a layer. `across` is its place along the layer, `size` its extent there. */
type Cell = { id: string; layer: number; size: number; depth: number; across: number };

/** A text's width in Latin characters. */
function charsOf(text: string): number {
  return text.length + (text.match(WIDE_CHAR)?.length ?? 0);
}

/** The width of each line the label takes once it wraps, in Latin characters. */
function wrappedLines(label: string): number[] {
  return label.split("\n").flatMap((text) => {
    const lines = [0];
    for (const word of text.match(WORDS) ?? []) {
      const [last, size] = [lines.at(-1) ?? 0, charsOf(word)];
      if (last > 0 && last + size > MAX_CHARS) lines.push(word.trim() ? size : 0);
      else lines[lines.length - 1] = last + size;
    }
    return lines;
  });
}

function sizeOf(node: FlowNode): { width: number; height: number } {
  const lines = wrappedLines(node.label);
  const width = Math.max(48, Math.max(...lines) * CHAR + 28);
  const height = lines.length * LINE + 18;
  if (node.shape === "circle") return { width: Math.max(width, height), height: Math.max(width, height) };
  // A diamond's label sits in its middle half.
  if (node.shape === "diamond") return { width: width * 1.5, height: height * 1.7 };
  return { width, height };
}

/** The indexes of the links that close a loop, found by walking each path until it meets itself. */
function loopLinks({ nodes, edges }: Flowchart): Set<number> {
  const out = new Map<string, number[]>(nodes.map((n) => [n.id, []]));
  edges.forEach((e, i) => {
    out.get(e.from)?.push(i);
  });
  const state = new Map<string, "open" | "done">();
  const loops = new Set<number>();
  // An explicit stack: a long chain would overflow the call stack.
  const stack: { id: string; next: number }[] = [];
  const enter = (id: string): void => {
    if (state.has(id)) return;
    state.set(id, "open");
    stack.push({ id, next: 0 });
  };
  for (const root of nodes) {
    enter(root.id);
    for (let top = stack.at(-1); top; top = stack.at(-1)) {
      const i = out.get(top.id)?.[top.next++];
      const to = i === undefined ? undefined : edges[i]?.to;
      if (i === undefined || to === undefined) {
        state.set(top.id, "done");
        stack.pop();
      } else if (state.get(to) === "open") loops.add(i);
      else enter(to);
    }
  }
  return loops;
}

/** The links with those that close a loop turned round, so every one goes from a lower layer to a higher one. */
function forwardLinks(chart: Flowchart): { from: string; to: string }[] {
  const loops = loopLinks(chart);
  return chart.edges.map((e, i) => (loops.has(i) ? { from: e.to, to: e.from } : { from: e.from, to: e.to }));
}

/** Each node's layer: one past the furthest node that links to it. */
function layersOf(nodes: readonly FlowNode[], links: readonly { from: string; to: string }[]): Map<string, number> {
  const real = links.filter((l) => l.from !== l.to);
  const waiting = new Map(nodes.map((n) => [n.id, real.filter((l) => l.to === n.id).length]));
  const layer = new Map(nodes.map((n) => [n.id, 0]));
  const ready = nodes.filter((n) => waiting.get(n.id) === 0).map((n) => n.id);
  for (let id = ready.shift(); id !== undefined; id = ready.shift()) {
    for (const { to } of real.filter((l) => l.from === id)) {
      layer.set(to, Math.max(layer.get(to) ?? 0, (layer.get(id) ?? 0) + 1));
      const left = (waiting.get(to) ?? 0) - 1;
      waiting.set(to, left);
      if (left === 0) ready.push(to);
    }
  }
  return layer;
}

/** Orders each layer by where its neighbours are, a few times both ways, which untangles most crossings. */
function untangle(layers: Cell[][], links: readonly (readonly [Cell, Cell])[]): void {
  const near = new Map<Cell, { up: Cell[]; down: Cell[] }>(layers.flat().map((c) => [c, { up: [], down: [] }]));
  for (const [a, b] of links) {
    near.get(a)?.down.push(b);
    near.get(b)?.up.push(a);
  }
  for (let pass = 0; pass < 8; pass++) {
    const side = pass % 2 === 0 ? "up" : "down";
    const place = new Map(layers.flatMap((cells) => cells.map((c, i) => [c, i / cells.length] as const)));
    for (const cells of side === "up" ? layers : [...layers].reverse()) {
      const pull = (c: Cell): number => {
        const around = near.get(c)?.[side] ?? [];
        return around.length === 0
          ? (place.get(c) ?? 0)
          : around.reduce((sum, n) => sum + (place.get(n) ?? 0), 0) / around.length;
      };
      const wanted = new Map(cells.map((c) => [c, pull(c)]));
      cells.sort((a, b) => (wanted.get(a) ?? 0) - (wanted.get(b) ?? 0));
      cells.forEach((c, i) => {
        place.set(c, i / cells.length);
      });
    }
  }
  settle(layers, near);
}

/** Slides cells toward the middle of their neighbours without changing their order or closing the gaps. */
function settle(layers: Cell[][], near: ReadonlyMap<Cell, { up: Cell[]; down: Cell[] }>): void {
  for (const cells of layers) {
    let at = 0;
    for (const c of cells) {
      c.across = at + c.size / 2;
      at += c.size + GAP;
    }
    for (const c of cells) c.across -= (at - GAP) / 2;
  }
  for (let pass = 0; pass < 6; pass++) {
    const side = pass % 2 === 0 ? "up" : "down";
    for (const cells of side === "up" ? layers : [...layers].reverse()) {
      const wanted = cells.map((c) => {
        const around = near.get(c)?.[side] ?? [];
        return around.length === 0 ? c.across : around.reduce((sum, n) => sum + n.across, 0) / around.length;
      });
      // Placed from both ends and averaged, so a crowded layer spreads evenly around where it wants to be.
      const right = spread(cells, wanted);
      const mirrored = spread([...cells].reverse(), wanted.map((w) => -w).reverse()).reverse();
      cells.forEach((c, i) => {
        c.across = ((right[i] ?? 0) - (mirrored[i] ?? 0)) / 2;
      });
    }
  }
}

function spread(cells: readonly Cell[], wanted: readonly number[]): number[] {
  let edge = Number.NEGATIVE_INFINITY;
  return cells.map((c, i) => {
    const at = Math.max(wanted[i] ?? 0, edge + c.size / 2);
    edge = at + c.size / 2 + GAP;
    return at;
  });
}

type Grid = { layers: Cell[][]; cellOf: Map<string, Cell>; routes: Cell[][]; layerGap: number };

const labelWidth = (label: string | undefined): number => (label ? charsOf(label) * LABEL_CHAR + 8 : 0);

/** The cells of every layer in order, and the ones each link passes, from its start to its end; none for a loop on one node. */
function gridOf(chart: Flowchart, sideways: boolean): Grid {
  const links = forwardLinks(chart);
  // A layer between each two of nodes holds the links' labels, so they get room like nodes do. It also parts two links
  // that join the same nodes.
  const pairs = new Set(links.map((l) => `${l.from}>${l.to}`));
  const between = chart.edges.some((e) => e.label) || pairs.size < links.length ? 2 : 1;
  const layerOf = new Map([...layersOf(chart.nodes, links)].map(([id, layer]) => [id, layer * between]));
  const layers: Cell[][] = Array.from({ length: Math.max(...layerOf.values()) + 1 }, () => []);
  const addCell = (id: string, layer: number, size: number, depth: number): Cell => {
    const cell = { id, layer, size, depth, across: 0 };
    layers[layer]?.push(cell);
    return cell;
  };
  const cellOf = new Map(
    chart.nodes.map((node) => {
      const { width, height } = sizeOf(node);
      const [size, depth] = sideways ? [height, width] : [width, height];
      return [node.id, addCell(node.id, layerOf.get(node.id) ?? 0, size, depth)] as const;
    }),
  );
  const steps: (readonly [Cell, Cell])[] = [];
  const routes = links.map((link, i) => {
    const [a, b] = [cellOf.get(link.from), cellOf.get(link.to)];
    if (!a || !b || a === b) return [];
    const label = chart.edges[i]?.label;
    const bends = Array.from({ length: b.layer - a.layer - 1 }, (_, k) => {
      const [wide, high] = label && k === 0 ? [labelWidth(label), LINE] : [0, 0];
      return addCell(`${i}`, a.layer + 1 + k, sideways ? high : wide, sideways ? wide : high);
    });
    const route = [a, ...bends, b];
    for (let k = 1; k < route.length; k++) steps.push([route[k - 1] as Cell, route[k] as Cell]);
    return link.from === chart.edges[i]?.from ? route : route.reverse();
  });
  untangle(layers, steps);
  return { layers, cellOf, routes, layerGap: LAYER_GAP / between };
}

type Place = { toXY: (across: number, main: number) => XY; mainOf: (c: Cell) => number; depths: readonly number[] };

/** A link from a node to itself: a small loop out of its side. */
function loopOn(cell: Cell, { toXY, mainOf }: Place): { points: XY[]; labelAt: XY } {
  const [out, up, main] = [cell.across + cell.size / 2, cell.depth / 4, mainOf(cell)];
  const points = [
    toXY(out, main - up),
    toXY(out + GAP / 2, main - up),
    toXY(out + GAP / 2, main + up),
    toXY(out, main + up),
  ];
  return { points, labelAt: toXY(out + GAP / 2, main) };
}

/** Two points a cell: where the link enters its layer and where it leaves, or the node's own edge at either end. */
function linkAlong(route: readonly Cell[], { toXY, mainOf, depths }: Place): { points: XY[]; labelAt: XY } {
  const [first, last] = [route[0] as Cell, route.at(-1) as Cell];
  const turn = first.layer < last.layer ? 1 : -1;
  const points = route.flatMap((c) => {
    const [half, own] = [(turn * (depths[c.layer] ?? 0)) / 2, (turn * c.depth) / 2];
    const enter = c === first ? own : -half;
    const leave = c === last ? -own : half;
    return [toXY(c.across, mainOf(c) + enter), toXY(c.across, mainOf(c) + leave)];
  });
  // The label sits in the layer after the link's lower end; a link that runs back meets it last.
  const holder = (turn === 1 ? route[1] : route.at(-2)) ?? first;
  return { points, labelAt: toXY(holder.across, mainOf(holder)) };
}

export function layoutFlowchart(chart: Flowchart): FlowLayout {
  const sideways = chart.direction === "LR" || chart.direction === "RL";
  const flipped = chart.direction === "BT" || chart.direction === "RL";
  const { layers, cellOf, routes, layerGap } = gridOf(chart, sideways);
  const depths = layers.map((cells) => Math.max(...cells.map((c) => c.depth)));
  const starts: number[] = [];
  let along = 0;
  for (const depth of depths) {
    starts.push(along + depth / 2);
    along += depth + layerGap;
  }
  const length = along - layerGap;
  const all = layers.flat();
  const low = Math.min(...all.map((c) => c.across - c.size / 2));
  const breadth = Math.max(...all.map((c) => c.across + c.size / 2)) - low;
  // A link from a node to itself loops out past the last cell.
  const loops = Math.max(0, ...chart.edges.map((e) => (e.from === e.to ? GAP + labelWidth(e.label) / 2 : 0)));

  const toXY = (across: number, main: number): XY => {
    const forward = (flipped ? length - main : main) + MARGIN;
    const side = across - low + MARGIN;
    return sideways ? { x: forward, y: side } : { x: side, y: forward };
  };
  const mainOf = (c: Cell): number => starts[c.layer] ?? 0;
  const place = { toXY, mainOf, depths };

  const nodes = chart.nodes.map((n) => {
    const cell = cellOf.get(n.id) as Cell;
    return { ...n, ...sizeOf(n), ...toXY(cell.across, mainOf(cell)) };
  });
  const edges = chart.edges.map((edge, i) => {
    const route = routes[i] ?? [];
    const drawn = route.length > 0 ? linkAlong(route, place) : loopOn(cellOf.get(edge.from) as Cell, place);
    return { ...edge, id: i, ...drawn };
  });

  const [across, main] = [breadth + 2 * MARGIN + loops, length + 2 * MARGIN];
  return { width: sideways ? main : across, height: sideways ? across : main, nodes, edges };
}

/**
 * The flowchart as it is written, or running down when it runs sideways, is wider than `room` px and gets narrower that
 * way: a page scrolls down, not across. A `room` of 0 isn't known yet, as in a closed disclosure.
 */
export function fitFlowchart(chart: Flowchart, room: number): { layout: FlowLayout; sideways: boolean } {
  const sideways = chart.direction === "LR" || chart.direction === "RL";
  const layout = layoutFlowchart(chart);
  if (!sideways || room === 0 || layout.width <= room) return { layout, sideways };
  const down = layoutFlowchart({ ...chart, direction: "TB" });
  return down.width < layout.width ? { layout: down, sideways: false } : { layout, sideways };
}
