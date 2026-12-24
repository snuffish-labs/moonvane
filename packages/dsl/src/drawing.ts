// The `drawing` primitive's body: a checked part of SVG with role tokens for colours (decision 0094).

/** One element of a checked drawing. Strings among its children are the words of a `text`, `tspan`, `title` or `desc`. */
export type DrawingEl = { tag: string; attrs: Record<string, string>; children: (DrawingEl | string)[] };
/** A checked drawing, and how wide it was drawn, in its own units. */
export type Drawing = { svg: DrawingEl; width: number };
export type DrawingProblem = { line: number; message: string };

/** The colours a drawing may use: role tokens, so it follows Mocha and Latte by itself. */
export const DRAWING_COLOURS = [
  "fg",
  "fg-2",
  "fg-3",
  "line",
  "line-control",
  "accent",
  "on-primary",
  "surface",
  "surface-raised",
  "surface-high",
  "surface-sunken",
  "pick-surface",
  "done",
  "done-surface",
  "waiting",
  "waiting-surface",
  "working",
  "working-surface",
  "error",
  "error-surface",
  "info",
  "series-1",
  "series-2",
  "series-3",
] as const;

const WORDS = ["text", "tspan", "title", "desc"];
const ELEMENTS = [
  ...["svg", "g", "defs", "use", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon"],
  ...["linearGradient", "radialGradient", "stop", "marker", "clipPath"],
  ...WORDS,
];

/** What an attribute's value has to match, and how to say so to Claude. */
type Rule = { ok: RegExp; is: string };

const NUM = String.raw`-?(?:\d+(?:\.\d*)?|\.\d+)(?:e-?\d+)?`;
const listOf = (item: string) => String.raw`\s*${item}(?:[\s,]+${item})*\s*`;
const whole = (pattern: string) => new RegExp(`^(?:${pattern})$`);
const oneOf = (...values: string[]): Rule => ({ ok: whole(values.join("|")), is: `one of ${values.join(", ")}` });

const MOVE = String.raw`(?:translate|scale|rotate|skewX|skewY|matrix)\(${listOf(NUM)}\)`;

const NUMBER: Rule = { ok: whole(`${NUM}(?:px|%)?`), is: 'a number, as in "12"' };
const NUMBERS: Rule = { ok: whole(listOf(NUM)), is: 'numbers, as in "4 2"' };
const REF: Rule = { ok: /^url\(#[\w-]+\)$/, is: "the id of something in this drawing, as in url(#id)" };
const TRANSFORM: Rule = {
  ok: whole(String.raw`\s*${MOVE}(?:[\s,]*${MOVE})*\s*`),
  is: 'moves such as "translate(10 20) rotate(45)", with plain numbers',
};
const COLOUR: Rule = {
  ok: whole(`${DRAWING_COLOURS.join("|")}|none|currentColor|${REF.ok.source.slice(1, -1)}`),
  is: `a role token (${DRAWING_COLOURS.join(", ")}), none, currentColor or url(#id), so it follows the theme`,
};
const ASPECT: Rule = {
  ok: /^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?: (?:meet|slice))?)$/,
  is: "none, or as in xMidYMid meet",
};

const named = (rule: Rule, ...names: string[]) => names.map((name) => [name, rule] as const);

/** Every attribute a drawing takes. A map, so a name such as `constructor` finds nothing. */
const ATTRIBUTES: ReadonlyMap<string, Rule> = new Map([
  ...named(NUMBER, "x", "y", "width", "height", "rx", "ry", "cx", "cy", "r", "x1", "y1", "x2", "y2", "dx", "dy"),
  ...named(NUMBER, "fx", "fy", "offset", "markerWidth", "markerHeight", "refX", "refY", "font-size", "letter-spacing"),
  ...named(NUMBER, "opacity", "fill-opacity", "stroke-opacity", "stop-opacity", "stroke-width", "stroke-dashoffset"),
  ...named(NUMBERS, "points", "viewBox"),
  ...named({ ok: whole(`none|${listOf(NUM)}`), is: 'numbers, as in "4 2", or none' }, "stroke-dasharray"),
  ...named(COLOUR, "fill", "stroke", "stop-color"),
  ...named(REF, "clip-path", "marker-start", "marker-end"),
  ...named(TRANSFORM, "transform", "gradientTransform"),
  ...named({ ok: /^\s*[Mm][\s\d.,eE+\-MmLlHhVvCcSsQqTtAaZz]*$/, is: "a path that starts with M" }, "d"),
  ...named({ ok: /^[A-Za-z][\w-]*$/, is: "a name of letters, digits, - and _" }, "id"),
  ...named({ ok: /^#[\w-]+$/, is: 'something in this drawing, as in href="#id"' }, "href"),
  ...named({ ok: whole(`auto|auto-start-reverse|${NUM}`), is: "auto, auto-start-reverse or an angle" }, "orient"),
  ...named(ASPECT, "preserveAspectRatio"),
  ...named(oneOf("butt", "round", "square"), "stroke-linecap"),
  ...named(oneOf("miter", "round", "bevel"), "stroke-linejoin"),
  ...named(oneOf("nonzero", "evenodd"), "fill-rule", "clip-rule"),
  ...named(oneOf("start", "middle", "end"), "text-anchor"),
  ...named(oneOf("auto", "middle", "central", "hanging"), "dominant-baseline"),
  ...named(oneOf("400", "500", "600", "700", "normal", "bold"), "font-weight"),
  ...named(oneOf("normal", "italic"), "font-style"),
  ...named(oneOf("sans", "mono"), "font-family"),
  ...named(oneOf("userSpaceOnUse", "objectBoundingBox"), "gradientUnits", "clipPathUnits"),
  ...named(oneOf("userSpaceOnUse", "strokeWidth"), "markerUnits"),
  ...named(oneOf("pad", "reflect", "repeat"), "spreadMethod"),
]);

/** What Claude is likely to reach for, and what a drawing has instead. */
const INSTEAD: ReadonlyMap<string, string> = new Map([
  ["style", "write each look as its own attribute, such as fill"],
  ["class", "write each look as its own attribute, such as fill"],
  ["xlink:href", "write href"],
  ["role", 'say what the drawing shows in alt="…" on the drawing node'],
  ["aria-label", 'say what the drawing shows in alt="…" on the drawing node'],
]);

const MAX_LENGTH = 100_000;
const MAX_ELEMENTS = 2000;
const MAX_DEPTH = 40;
/** Enough for Claude to fix a drawing in one go, without filling its context. */
const MAX_PROBLEMS = 8;

const ATTRIBUTE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
/** A comment, a closing tag, an opening tag with quoted attributes, words between tags, or a `<` that is none of them. */
const PIECE =
  /<!--[\s\S]*?-->|<\/(?<close>[\w:-]+)\s*>|<(?<open>[\w:-]+)(?<attrs>(?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(?<empty>\/?)>|(?<words>[^<]+)|</g;

const ENTITIES: ReadonlyMap<string, string> = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
]);

function unescaped(text: string): string {
  return text.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w+));/gi, (written, hex, decimal, name) => {
    if (name) return ENTITIES.get(name) ?? written;
    const code = hex ? Number.parseInt(hex, 16) : Number(decimal);
    return code <= 0x10ffff ? String.fromCodePoint(code) : written;
  });
}

type Reader = {
  problems: DrawingProblem[];
  line: number;
  open: DrawingEl[];
  roots: DrawingEl[];
  /** The line of each element, for what is only known once the whole drawing is read. */
  lines: Map<DrawingEl, number>;
};

function refuse(r: Reader, message: string, line = r.line): void {
  r.problems.push({ line, message });
}

function readAttributes(r: Reader, tag: string, written: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const [, name = "", double, single] of written.matchAll(ATTRIBUTE)) {
    if (name === "xmlns" || name.startsWith("xmlns:")) continue;
    const value = unescaped(double ?? single ?? "");
    const rule = ATTRIBUTES.get(name);
    if (rule?.ok.test(value)) attrs[name] = value;
    else if (rule) refuse(r, `<${tag}> ${name}="${value.slice(0, 40)}" has to be ${rule.is}`);
    else if (name.startsWith("on")) refuse(r, `<${tag}> can't have '${name}': a drawing runs no scripts`);
    else refuse(r, `<${tag}> can't have '${name}'${INSTEAD.has(name) ? `: ${INSTEAD.get(name)}` : ""}`);
  }
  return attrs;
}

function openElement(r: Reader, tag: string, written: string, empty: boolean): void {
  if (!ELEMENTS.includes(tag)) refuse(r, `<${tag}> can't be drawn. A drawing has ${ELEMENTS.join(", ")}`);
  const parent = r.open.at(-1);
  if (tag === "svg" && parent) refuse(r, "an <svg> can't hold another one: use <g> with a transform");
  const el: DrawingEl = { tag, attrs: ELEMENTS.includes(tag) ? readAttributes(r, tag, written) : {}, children: [] };
  r.lines.set(el, r.line);
  (parent ? parent.children : r.roots).push(el);
  if (!empty) r.open.push(el);
  if (r.open.length === MAX_DEPTH + 1) refuse(r, `elements can be ${MAX_DEPTH} deep at most`);
}

function readWords(r: Reader, words: string): void {
  const parent = r.open.at(-1);
  if (parent && WORDS.includes(parent.tag)) parent.children.push(unescaped(words));
  else if (words.trim()) refuse(r, `"${words.trim().slice(0, 40)}" stands outside a <text>`);
}

/** Whether the closing tag ends the element that is open. */
function closeElement(r: Reader, tag: string): boolean {
  const last = r.open.pop();
  if (last?.tag === tag) return true;
  refuse(r, last ? `</${tag}> comes before </${last.tag}>` : `</${tag}> closes nothing`);
  return false;
}

/** Reads one piece, and says whether what comes after it can still be told apart. */
function readPiece(r: Reader, piece: RegExpExecArray): boolean {
  const { close, open, attrs = "", empty, words } = piece.groups ?? {};
  if (close !== undefined) return closeElement(r, close);
  if (open !== undefined) openElement(r, open, attrs, empty === "/");
  else if (words !== undefined) readWords(r, words);
  else if (piece[0] === "<") {
    const start = piece.input.slice(piece.index, piece.index + 40).replace(/\s+/g, " ");
    refuse(r, `"${start}" isn't an element: every attribute needs a quoted value, and a < in words is &lt;`);
    return false;
  }
  return true;
}

function readElements(r: Reader, src: string): void {
  for (const piece of src.matchAll(PIECE)) {
    if (!readPiece(r, piece)) return;
    r.line += piece[0].split("\n").length - 1;
  }
  for (const el of r.open) refuse(r, `<${el.tag}> is never closed`, r.lines.get(el));
}

function everyElement(el: DrawingEl, visit: (el: DrawingEl) => void): void {
  visit(el);
  for (const child of el.children) if (typeof child !== "string") everyElement(child, visit);
}

/** The ids an element names: what it copies, clips with, ends its line with or is painted by. */
const idsNamedBy = (el: DrawingEl): string[] =>
  Object.entries(el.attrs).flatMap(([name, value]) =>
    name === "href" ? [value.slice(1)] : value.startsWith("url(#") ? [value.slice(5, -1)] : [],
  );

/**
 * How many elements the browser draws for `el`, with everything it names counted out: a few `use` of each other can
 * copy themselves into millions. Infinity when one is drawn inside itself.
 */
function drawnSize(el: DrawingEl, byId: ReadonlyMap<string, DrawingEl>, sizes: Map<DrawingEl, number>): number {
  const known = sizes.get(el);
  if (known !== undefined) return known;
  sizes.set(el, Number.POSITIVE_INFINITY);
  const named = idsNamedBy(el).flatMap((id) => byId.get(id) ?? []);
  const held = el.children.filter((child) => typeof child !== "string");
  const size = [...held, ...named].reduce((sum, part) => sum + drawnSize(part, byId, sizes), 1);
  sizes.set(el, size);
  return size;
}

function checkWhole(r: Reader, svg: DrawingEl): void {
  const byId = new Map<string, DrawingEl>();
  everyElement(svg, (el) => {
    const { id } = el.attrs;
    if (id && byId.has(id)) refuse(r, `two elements have the id "${id}"`, r.lines.get(el));
    if (id) byId.set(id, el);
  });
  everyElement(svg, (el) => {
    for (const id of idsNamedBy(el)) {
      if (!byId.has(id)) refuse(r, `<${el.tag}> names #${id}, which isn't in this drawing`, r.lines.get(el));
    }
  });
  const size = drawnSize(svg, byId, new Map());
  if (size === Number.POSITIVE_INFINITY) refuse(r, "something in this drawing is drawn inside itself", 1);
  else if (size > MAX_ELEMENTS) {
    refuse(r, `a drawing has at most ${MAX_ELEMENTS} elements, with each copy counted; this one has ${size}`, 1);
  }
}

function widthOf(r: Reader, svg: DrawingEl): number {
  const [, , width = 0, height = 0, ...more] = (svg.attrs.viewBox ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (width > 0 && height > 0 && more.length === 0) return width;
  refuse(r, 'the <svg> needs viewBox="0 0 width height"', r.lines.get(svg));
  return 0;
}

/**
 * Reads a drawing, or says what in it can't be drawn and on which line. What it returns isn't markup: the renderer
 * makes each element itself, so no script, style sheet, address or colour of its own gets through.
 */
export function parseDrawing(src: string): { drawing: Drawing } | { problems: DrawingProblem[] } {
  if (src.length > MAX_LENGTH) {
    return {
      problems: [{ line: 1, message: `a drawing is at most ${MAX_LENGTH} characters; this has ${src.length}` }],
    };
  }
  const r: Reader = { problems: [], line: 1, open: [], roots: [], lines: new Map() };
  readElements(r, src);
  const [svg, second] = r.roots;
  if (r.problems.length === 0) {
    if (svg?.tag !== "svg") refuse(r, 'a drawing starts with <svg viewBox="0 0 width height">', 1);
    else if (second) refuse(r, "a drawing is one <svg>, and nothing beside it", r.lines.get(second));
  }
  const width = svg?.tag === "svg" ? widthOf(r, svg) : 0;
  if (svg && r.problems.length === 0) checkWhole(r, svg);
  if (!svg || r.problems.length > 0) return { problems: r.problems.slice(0, MAX_PROBLEMS) };
  return { drawing: { svg, width } };
}
