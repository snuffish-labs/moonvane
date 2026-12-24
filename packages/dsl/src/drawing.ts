// The `drawing` primitive's body: a checked part of SVG with role tokens for colours (decision 0094).

import type { DslValue } from "./ast.js";
import { evalBoolExpr } from "./expr.js";
import { parseDsl } from "./parser.js";

/** One element of a checked drawing. Strings among its children are the words of a `text`, `tspan`, `title` or `desc`. */
export type DrawingEl = {
  tag: string;
  attrs: Record<string, string>;
  children: (DrawingEl | string)[];
  line: number;
  /** Drawn only while this holds. */
  show?: string;
  /** A button, and what a press on it does. */
  press?: { action: DslValue; label: string };
};
/** A checked drawing, how wide it was drawn in its own units, and for how many seconds it moves, if it does. */
export type Drawing = { svg: DrawingEl; width: number; moves: number | null; presses: DslValue[] };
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
/** What moves the element it stands in. */
export const DRAWING_MOTION = ["animate", "animateTransform", "animateMotion", "set"];
const ELEMENTS = [
  ...["svg", "g", "defs", "use", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon"],
  ...["linearGradient", "radialGradient", "stop", "marker", "clipPath"],
  ...WORDS,
  ...DRAWING_MOTION,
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
const PATH: Rule = { ok: /^\s*[Mm][\s\d.,eE+\-MmLlHhVvCcSsQqTtAaZz]*$/, is: "a path that starts with M" };
const ASPECT: Rule = {
  ok: /^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?: (?:meet|slice))?)$/,
  is: "none, or as in xMidYMid meet",
};

const named = (rule: Rule, ...names: string[]) => names.map((name) => [name, rule] as const);

/** Read by MoonVane, and never an attribute of the element: a condition, an action and the words for a button. */
const OWN: Rule = { ok: /\S/, is: "written out" };

/** Every attribute a drawing takes. A map, so a name such as `constructor` finds nothing. */
export const ATTRIBUTES: ReadonlyMap<string, Rule> = new Map([
  ...named(NUMBER, "x", "y", "width", "height", "rx", "ry", "cx", "cy", "r", "x1", "y1", "x2", "y2", "dx", "dy"),
  ...named(NUMBER, "fx", "fy", "offset", "markerWidth", "markerHeight", "refX", "refY", "font-size", "letter-spacing"),
  ...named(NUMBER, "opacity", "fill-opacity", "stroke-opacity", "stop-opacity", "stroke-width", "stroke-dashoffset"),
  ...named(NUMBERS, "points", "viewBox"),
  ...named({ ok: whole(`none|${listOf(NUM)}`), is: 'numbers, as in "4 2", or none' }, "stroke-dasharray"),
  ...named(COLOUR, "fill", "stroke", "stop-color"),
  ...named(REF, "clip-path", "marker-start", "marker-end"),
  ...named(TRANSFORM, "transform", "gradientTransform"),
  ...named(PATH, "d"),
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
  ...named(oneOf("visible", "hidden"), "visibility"),
  ...named(OWN, "show", "on-click", "label"),
  ...named(oneOf("sans", "mono"), "font-family"),
  ...named(oneOf("userSpaceOnUse", "objectBoundingBox"), "gradientUnits", "clipPathUnits"),
  ...named(oneOf("userSpaceOnUse", "strokeWidth"), "markerUnits"),
  ...named(oneOf("pad", "reflect", "repeat"), "spreadMethod"),
]);

/** A whole value from the surface's state, put in and checked as the drawing is drawn (`bindDrawing`). */
export const BOUND = /^\{(\$(?:data|ui|item|index)(?:\.[\w-]+)*)\}$/;
/** What a drawing is checked by when it opens, so it can't change afterwards. */
const FIXED = ["id", "href", "viewBox", "clip-path", "marker-start", "marker-end", "show", "on-click", "label"];
const takesState = (name: string): boolean => ATTRIBUTES.has(name) && !FIXED.includes(name);

const PRESSED = ["g", "use", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text"];

const COUNT = String.raw`\d+(?:\.\d*)?`;
const TIME = `${COUNT}(?:ms|s)`;
/** The browser drops an animation that takes no time. */
const NOT_ZERO = String.raw`(?!0+(?:\.0*)?(?:ms|s|$))`;
const SHARE = String.raw`(?:0(?:\.\d*)?|\.\d+|1(?:\.0*)?)`;
const steps = (item: string) => whole(String.raw`\s*${item}(?:\s*;\s*${item})*(?:\s*;)?\s*`);
const SHARES: Rule = { ok: steps(SHARE), is: 'numbers from 0 to 1, as in "0;0.5;1"' };
const TIMES: Rule = { ok: whole(`-?${TIME}(?:;-?${TIME})*`), is: 'a time after the drawing starts, as in "1.5s"' };
/** What an animation can change. Never a colour: an animation can't read a token, so it would suit only one theme. */
const CHANGES = [
  ...[...ATTRIBUTES].filter(([, rule]) => rule === NUMBER).map(([name]) => name),
  ...["d", "points", "stroke-dasharray", "visibility", "transform", "gradientTransform"],
];
/** Checked with the attribute they change, once the whole tag is read. */
const VALUES: Rule = { ok: /^/, is: "" };

/** Every attribute of `animate`, `animateTransform`, `animateMotion` and `set`. None of them can name another element. */
const MOTION_ATTRIBUTES: ReadonlyMap<string, Rule> = new Map([
  ...named(
    {
      ok: whole(CHANGES.join("|")),
      is: "a number, d, points, transform or visibility. Colours can't move: move the opacity of two shapes",
    },
    "attributeName",
  ),
  ...named(VALUES, "values", "from", "to", "by"),
  ...named(OWN, "show"),
  ...named(SHARES, "keyTimes", "keyPoints"),
  ...named(
    { ok: steps(`${SHARE}(?:[\\s,]+${SHARE}){3}`), is: 'four numbers from 0 to 1 for each, as in "0.4 0 0.2 1"' },
    "keySplines",
  ),
  ...named({ ok: whole(NOT_ZERO + TIME), is: 'a time, as in "1.5s"' }, "dur"),
  ...named(TIMES, "begin", "end"),
  ...named({ ok: whole(`${NOT_ZERO}${COUNT}|indefinite`), is: "a number or indefinite" }, "repeatCount"),
  ...named(oneOf("freeze", "remove"), "fill"),
  ...named(oneOf("translate", "scale", "rotate", "skewX", "skewY"), "type"),
  ...named(oneOf("discrete", "linear", "paced", "spline"), "calcMode"),
  ...named(oneOf("replace", "sum"), "additive"),
  ...named(oneOf("none", "sum"), "accumulate"),
  ...named(PATH, "path"),
  ...named({ ok: whole(`auto|auto-reverse|${NUM}`), is: "auto, auto-reverse or an angle" }, "rotate"),
]);

/** Without these the browser leaves an animation out, and says nothing. */
const NEEDED: ReadonlyMap<string, readonly string[]> = new Map([
  ["animate", ["attributeName", "dur"]],
  ["animateTransform", ["attributeName", "type", "dur"]],
  ["animateMotion", ["path", "dur"]],
  ["set", ["attributeName", "to"]],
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
/** How deep a drawing may be with each copy put in its place. */
const MAX_DRAWN_DEPTH = 200;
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
  /** The rest is still being written, so what is left open or names nothing isn't wrong yet. */
  partial: boolean;
  problems: DrawingProblem[];
  line: number;
  open: DrawingEl[];
  roots: DrawingEl[];
  /** Each button and all it stands in. */
  pressed: Set<DrawingEl>;
};

function refuse(r: Reader, message: string, line = r.line): void {
  r.problems.push({ line, message });
}

function insteadOf(name: string): string {
  if (name.startsWith("on")) return ": a drawing runs no scripts. What a press does is on-click";
  return INSTEAD.has(name) ? `: ${INSTEAD.get(name)}` : "";
}

function readAttributes(r: Reader, tag: string, written: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const rules = DRAWING_MOTION.includes(tag) ? MOTION_ATTRIBUTES : ATTRIBUTES;
  for (const [, name = "", double, single] of written.matchAll(ATTRIBUTE)) {
    if (name === "xmlns" || name.startsWith("xmlns:")) continue;
    const value = unescaped(double ?? single ?? "");
    const rule = rules.get(name);
    const bound = rules === ATTRIBUTES && takesState(name) && BOUND.test(value);
    if (bound || rule?.ok.test(value)) attrs[name] = value;
    else if (rule) refuse(r, `<${tag}> ${name}="${value.slice(0, 40)}" has to be ${rule.is}`);
    else refuse(r, `<${tag}> can't have '${name}'${insteadOf(name)}`);
  }
  return attrs;
}

const partsOf = (list: string): string[] =>
  list
    .replace(/;\s*$/, "")
    .split(";")
    .map((part) => part.trim());

/** What an animation's attributes have to be together. The browser drops one that doesn't add up, and says nothing. */
function checkMotion(r: Reader, tag: string, attrs: Record<string, string>): void {
  for (const name of NEEDED.get(tag) ?? []) if (!(name in attrs)) refuse(r, `<${tag}> needs ${name}`);
  if (tag.startsWith("animate") && !(attrs.values || attrs.to || attrs.by || attrs.path)) {
    refuse(r, `<${tag}> needs values, to or by`);
  }
  const { attributeName = "" } = attrs;
  const turns = attributeName === "transform" || attributeName === "gradientTransform";
  if (attributeName && turns !== (tag === "animateTransform")) {
    refuse(r, `<${tag}> can't change ${attributeName}: ${turns ? "write <animateTransform>" : "write <animate>"}`);
    return;
  }
  checkValues(r, tag, attrs, (turns ? undefined : ATTRIBUTES.get(attributeName)) ?? NUMBERS);
  checkTimes(r, tag, attrs);
}

function checkValues(r: Reader, tag: string, attrs: Record<string, string>, rule: Rule): void {
  for (const name of ["values", "from", "to", "by"]) {
    const parts = name === "values" ? partsOf(attrs[name] ?? "") : [attrs[name] ?? ""];
    const wrong = name in attrs && parts.find((part) => !rule.ok.test(part));
    if (typeof wrong === "string") refuse(r, `<${tag}> ${name}="${wrong.slice(0, 40)}" has to be ${rule.is}`);
  }
}

function checkTimes(r: Reader, tag: string, attrs: Record<string, string>): void {
  const { values, keyTimes, keySplines, keyPoints, calcMode } = attrs;
  const steps = keyPoints ?? values;
  const count = steps ? partsOf(steps).length : 2;
  const times = keyTimes ? partsOf(keyTimes).map(Number) : null;
  const rises = times?.every((time, i) => (i === 0 ? time === 0 : time >= (times[i - 1] ?? 0)));
  const wrong: [unknown, string][] = [
    [keyPoints && !(times && calcMode), 'needs keyTimes and calcMode="linear" with its keyPoints'],
    [times && times.length !== count, `needs one of its keyTimes for each ${keyPoints ? "of its keyPoints" : "value"}`],
    [times && !(rises && (calcMode === "discrete" || times.at(-1) === 1)), "needs keyTimes that rise from 0 to 1"],
    [Boolean(keySplines) !== (calcMode === "spline"), 'needs keySplines and calcMode="spline" together'],
    [
      keySplines && partsOf(keySplines).length !== count - 1,
      `needs ${count - 1} keySplines, one between each two values`,
    ],
  ];
  const first = wrong.find(([is]) => is);
  if (first) refuse(r, `<${tag}> ${first[1]}`);
}

/** The one action a press runs, in the words a `button` has for it. */
function actionOf(written: string): DslValue | null {
  const { nodes, diagnostics } = parseDsl(`button on-click=${written}`);
  const [button, more] = nodes;
  const action = button?.props["on-click"];
  const alone = !more && button?.args.length === 0 && Object.keys(button.props).length === 1;
  return alone && diagnostics.length === 0 && action?.kind === "call" ? action : null;
}

/** Takes MoonVane's own attributes off an element, and says what they do with it. */
function readOwn(r: Reader, el: DrawingEl): void {
  const { show, "on-click": click, label, ...attrs } = el.attrs;
  el.attrs = attrs;
  if ((show || click) && el.tag === "svg")
    refuse(r, "the <svg> can't have 'show' or 'on-click': put it on a <g> inside");
  if (show) {
    const { error } = evalBoolExpr(show, { data: {}, ui: {} });
    if (error) refuse(r, `<${el.tag}> show="${show.slice(0, 40)}" can't be read: ${error}`);
    el.show = show;
  }
  if (click) readPress(r, el, click, label);
  else if (label) refuse(r, `<${el.tag}> has a label and no on-click: a label is what a button is called`);
}

function readPress(r: Reader, el: DrawingEl, click: string, label: string | undefined): void {
  const action = actionOf(click);
  if (!PRESSED.includes(el.tag)) refuse(r, `<${el.tag}> can't have 'on-click': put it on a <g> or a shape`);
  if (r.open.some((outer) => outer.press)) refuse(r, `<${el.tag}> is a button inside another one`);
  if (!action) refuse(r, `<${el.tag}> on-click="${click.slice(0, 40)}" has to be an action, as in set($ui.step, 2)`);
  if (!label) refuse(r, `<${el.tag}> needs label="…" with its on-click: what the button is called`);
  if (!action || !label) return;
  el.press = { action, label };
  for (const holder of [...r.open, el]) r.pressed.add(holder);
}

function openElement(r: Reader, tag: string, written: string, empty: boolean): void {
  if (!ELEMENTS.includes(tag)) refuse(r, `<${tag}> can't be drawn. A drawing has ${ELEMENTS.join(", ")}`);
  const parent = r.open.at(-1);
  if (tag === "svg" && parent) refuse(r, "an <svg> can't hold another one: use <g> with a transform");
  if (DRAWING_MOTION.includes(tag) && r.open.length === 1) {
    // It would move the whole picture out of its tile, and over what stands beside it.
    refuse(r, `<${tag}> can't move the whole <svg>: put it in the <g> or shape that moves`);
  }
  const problems = r.problems.length;
  const el: DrawingEl = {
    tag,
    attrs: ELEMENTS.includes(tag) ? readAttributes(r, tag, written) : {},
    children: [],
    line: r.line,
  };
  readOwn(r, el);
  if (DRAWING_MOTION.includes(tag) && r.problems.length === problems) checkMotion(r, tag, el.attrs);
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
    if (r.partial) return false;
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
  if (!r.partial) for (const el of r.open) refuse(r, `<${el.tag}> is never closed`, el.line);
}

function everyElement(el: DrawingEl, visit: (el: DrawingEl) => unknown): void {
  visit(el);
  for (const child of el.children) if (typeof child !== "string") everyElement(child, visit);
}

/** The ids an element names. It is drawn with a copy of what it names, except the gradient that paints it. */
const idsNamedBy = (el: DrawingEl): { id: string; copied: boolean }[] =>
  Object.entries(el.attrs).flatMap(([name, value]) => {
    if (name === "href") return [{ id: value.slice(1), copied: true }];
    if (!value.startsWith("url(#")) return [];
    return [{ id: value.slice(5, -1), copied: name !== "fill" && name !== "stroke" }];
  });

type Drawn = { size: number; depth: number };
const INSIDE_ITSELF: Drawn = { size: Number.POSITIVE_INFINITY, depth: 0 };
const TOO_DEEP: Drawn = { size: 0, depth: Number.POSITIVE_INFINITY };

/**
 * How many elements the browser draws for `el` and how deep, with every copy counted: a few `use` of each other can
 * copy themselves into millions. `above` stops a long chain of them before it fills the stack.
 */
function drawnBy(el: DrawingEl, byId: ReadonlyMap<string, DrawingEl>, known: Map<DrawingEl, Drawn>, above = 0): Drawn {
  const before = known.get(el);
  if (before) return before;
  if (above === MAX_DRAWN_DEPTH) return TOO_DEEP;
  known.set(el, INSIDE_ITSELF);
  const named = idsNamedBy(el).flatMap(({ id, copied }) => (copied ? (byId.get(id) ?? []) : []));
  const held = el.children.filter((child) => typeof child !== "string");
  const drawn = { size: 1, depth: 1 };
  for (const part of [...held, ...named]) {
    const { size, depth } = drawnBy(part, byId, known, above + 1);
    drawn.size += size;
    drawn.depth = Math.max(drawn.depth, depth + 1);
  }
  known.set(el, drawn);
  return drawn;
}

function checkWhole(r: Reader, svg: DrawingEl): void {
  const byId = new Map<string, DrawingEl>();
  everyElement(svg, (el) => {
    const { id } = el.attrs;
    if (id && byId.has(id)) refuse(r, `two elements have the id "${id}"`, el.line);
    if (id) byId.set(id, el);
  });
  everyElement(svg, (el) => {
    for (const { id, copied } of idsNamedBy(el)) {
      const target = byId.get(id);
      if (copied && target && r.pressed.has(target)) {
        refuse(r, `<${el.tag}> copies a button, and a copy can't be pressed: put on-click on the <use>`, el.line);
      }
      if (!target && !r.partial) refuse(r, `<${el.tag}> names #${id}, which isn't in this drawing`, el.line);
    }
  });
  const { size, depth } = drawnBy(svg, byId, new Map());
  if (size === Number.POSITIVE_INFINITY) refuse(r, "something in this drawing is drawn inside itself", 1);
  else if (depth > MAX_DRAWN_DEPTH) refuse(r, `copies of copies can be ${MAX_DRAWN_DEPTH} deep at most`, 1);
  else if (size > MAX_ELEMENTS) {
    refuse(r, `a drawing has at most ${MAX_ELEMENTS} elements, with each copy counted; this one has ${size}`, 1);
  }
}

const secondsOf = (time: string): number => Number.parseFloat(time) / (time.endsWith("ms") ? 1000 : 1);

/** How long the last animation goes on: Infinity for one that goes round for as long as the drawing is there. */
export function movesFor(svg: DrawingEl): number | null {
  let seconds: number | null = null;
  everyElement(svg, ({ tag, attrs: { begin = "0s", dur = "0s", repeatCount = "1" } }) => {
    if (!DRAWING_MOTION.includes(tag)) return;
    const times = repeatCount === "indefinite" ? Number.POSITIVE_INFINITY : Number(repeatCount);
    seconds = Math.max(seconds ?? 0, Math.max(...begin.split(";").map(secondsOf)) + secondsOf(dur) * times);
  });
  return seconds;
}

function widthOf(r: Reader, svg: DrawingEl): number {
  const [, , width = 0, height = 0, ...more] = (svg.attrs.viewBox ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (width > 0 && height > 0 && more.length === 0) return width;
  refuse(r, 'the <svg> needs viewBox="0 0 width height"', svg.line);
  return 0;
}

/**
 * Reads a drawing, or says what in it can't be drawn and on which line. What it returns isn't markup: the renderer
 * makes each element itself, so no script, style sheet, address or colour of its own gets through. A `partial` one is
 * still being written, and is what can be drawn of it so far.
 */
export function parseDrawing(src: string, partial = false): { drawing: Drawing } | { problems: DrawingProblem[] } {
  if (src.length > MAX_LENGTH) {
    return {
      problems: [{ line: 1, message: `a drawing is at most ${MAX_LENGTH} characters; this has ${src.length}` }],
    };
  }
  const r: Reader = { partial, problems: [], line: 1, open: [], roots: [], pressed: new Set() };
  readElements(r, src);
  const [svg, second] = r.roots;
  if (r.problems.length === 0) {
    if (svg?.tag !== "svg") refuse(r, 'a drawing starts with <svg viewBox="0 0 width height">', 1);
    else if (second) refuse(r, "a drawing is one <svg>, and nothing beside it", second.line);
  }
  const width = svg?.tag === "svg" ? widthOf(r, svg) : 0;
  // On the outermost element the browser moves the whole picture, out of its tile and over what stands beside it.
  if (svg?.attrs.transform) refuse(r, "the <svg> can't have 'transform': put it on a <g> inside", svg.line);
  if (svg && r.problems.length === 0) checkWhole(r, svg);
  if (!svg || r.problems.length > 0) return { problems: r.problems.slice(0, MAX_PROBLEMS) };
  const presses: DslValue[] = [];
  everyElement(svg, ({ press }) => press && presses.push(press.action));
  return { drawing: { svg, width, moves: movesFor(svg), presses } };
}
