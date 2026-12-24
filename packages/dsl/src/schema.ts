// MoonVane DSL schema: v1 primitive catalog, AST validator, deterministic ID assignment, and surface summary.

import type { Confidence, Diagnostic, DslNode, DslValue, SurfaceSlot, SurfaceSummary } from "./ast.js";
import { parseDrawing } from "./drawing.js";
import { parseFlowchart } from "./flowchart.js";
import { iconNamed } from "./icons.js";

const SPACING = ["none", "xs", "sm", "md", "lg"] as const;
const TONES = ["neutral", "accent", "ok", "warn", "danger"] as const;
const SURFACES = ["base", "raised", "sunken"] as const;
const DENSITIES = ["compact", "normal", "airy"] as const;
const ALIGNS = ["start", "center", "end", "stretch"] as const;

export const ACTION_VERBS = ["set", "toggle", "emit", "open-file", "open-review", "copy", "refresh"] as const;
export type ActionVerb = (typeof ACTION_VERBS)[number];

/** The live host data a surface may ask for in `feeds=[...]`; `git.status` fills `$data.git.status`. */
export const FEED_NAMES = ["git.status", "git.diffStat", "azdo.prChecks", "process.task"] as const;
export type FeedName = (typeof FEED_NAMES)[number];

const ACTION_VERB_SET: ReadonlySet<string> = new Set(ACTION_VERBS);

type PropType = "string" | "number" | "boolean" | "var" | "list" | "action" | "scalar" | "any";

type PropRule = {
  type: PropType;
  enum?: readonly string[];
};

export type PrimitiveSpec = {
  /** Allowed primitive-specific props beyond universal layout/style modifiers. */
  props: Record<string, PropRule>;
  /** True when the node may not contain child blocks. */
  leaf?: boolean;
  /** True for `state` / `tokens` blocks whose children are arbitrary key/value entries. */
  freeform?: boolean;
};

const UNIVERSAL_PROPS: Record<string, PropRule> = {
  id: { type: "string" },
  gap: { type: "string", enum: SPACING },
  pad: { type: "string", enum: SPACING },
  tone: { type: "string", enum: TONES },
  surface: { type: "string", enum: SURFACES },
  density: { type: "string", enum: DENSITIES },
  align: { type: "string", enum: ALIGNS },
  editable: { type: "boolean" },
};

export const PRIMITIVE_SPECS: Record<string, PrimitiveSpec> = {
  // Layout & mockup chrome
  frame: {
    props: {
      kit: { type: "string", enum: ["kladler", "wireframe", "minimal"] },
      width: { type: "scalar" },
      theme: { type: "string", enum: ["auto", "light", "dark"] },
      source: { type: "string" },
    },
  },
  vstack: { props: {} },
  hstack: { props: { wrap: { type: "boolean" } } },
  grid: { props: { cols: { type: "number" } } },
  split: { props: { ratio: { type: "number" } } },
  bar: { props: { pos: { type: "string", enum: ["top", "bottom"] } } },
  card: { props: { title: { type: "string" }, subtitle: { type: "string" }, owner: { type: "string" } } },
  tabs: { props: { bind: { type: "var" }, items: { type: "list" } }, leaf: true },
  popover: { props: { open: { type: "any" }, align: { type: "string", enum: ALIGNS } } },
  divider: { props: {}, leaf: true },
  spacer: { props: {}, leaf: true },

  // Content & interactive controls
  text: {
    props: {
      role: { type: "string", enum: ["title", "heading", "body", "muted", "mono"] },
      value: { type: "any" },
    },
    leaf: true,
  },
  badge: { props: { label: { type: "string" }, value: { type: "any" } }, leaf: true },
  icon: { props: { name: { type: "string" } }, leaf: true },
  button: {
    props: {
      label: { type: "string" },
      icon: { type: "string" },
      variant: { type: "string", enum: ["primary", "outline", "ghost", "danger"] },
      kbd: { type: "string" },
      tooltip: { type: "string" },
      disabled: { type: "any" },
      "on-click": { type: "action" },
      href: { type: "string" },
    },
    leaf: true,
  },
  input: {
    props: {
      bind: { type: "var" },
      label: { type: "string" },
      placeholder: { type: "string" },
      multiline: { type: "boolean" },
    },
    leaf: true,
  },
  toggle: { props: { bind: { type: "var" }, label: { type: "string" } }, leaf: true },
  select: { props: { bind: { type: "var" }, label: { type: "string" }, options: { type: "list" } }, leaf: true },
  slider: {
    props: {
      bind: { type: "var" },
      label: { type: "string" },
      min: { type: "number" },
      max: { type: "number" },
      step: { type: "number" },
    },
    leaf: true,
  },
  progress: {
    props: { value: { type: "any" }, max: { type: "any" }, label: { type: "string" } },
    leaf: true,
  },
  list: { props: { empty: { type: "string" } } },
  row: {
    props: {
      title: { type: "string" },
      subtitle: { type: "string" },
      icon: { type: "string" },
      badge: { type: "string" },
      kbd: { type: "string" },
      recommend: { type: "string" },
      "on-click": { type: "action" },
      href: { type: "string" },
    },
  },
  code: {
    props: { lang: { type: "string" }, file: { type: "string" }, lines: { type: "boolean" }, value: { type: "any" } },
    leaf: true,
  },
  diff: {
    props: { file: { type: "string" }, lang: { type: "string" }, lines: { type: "boolean" }, value: { type: "any" } },
    leaf: true,
  },
  table: {
    props: {
      from: { type: "any" },
      cols: { type: "list" },
      sort: { type: "var" },
      filter: { type: "var" },
      empty: { type: "string" },
      limit: { type: "number" },
      link: { type: "string" },
    },
    leaf: true,
  },
  disclosure: {
    props: {
      title: { type: "string" },
      open: { type: "any" },
    },
  },
  diagram: { props: { value: { type: "any" }, label: { type: "string" }, bind: { type: "var" } }, leaf: true },
  drawing: { props: { value: { type: "any" }, label: { type: "string" }, alt: { type: "string" } }, leaf: true },
  sandbox: { props: { value: { type: "any" }, label: { type: "string" } }, leaf: true },
  chart: {
    props: {
      kind: { type: "string", enum: ["bar", "line", "area"] },
      from: { type: "var" },
      x: { type: "string" },
      y: { type: "string" },
      series: { type: "list" },
      label: { type: "string" },
    },
    leaf: true,
  },
  sparkline: {
    props: {
      values: { type: "any" },
      label: { type: "string" },
      min: { type: "number" },
      max: { type: "number" },
      kind: { type: "string", enum: ["line", "bar"] },
    },
    leaf: true,
  },

  // MoonVane workflow & reactivity
  surface: {
    props: {
      title: { type: "string" },
      slot: { type: "string", enum: ["stage", "inline", "pane"] },
      wait: { type: "boolean" },
      replaces: { type: "string" },
      feeds: { type: "list" },
    },
  },
  state: { props: {}, freeform: true },
  tokens: { props: {}, freeform: true },
  when: { props: { expr: { type: "string" } } },
  each: {
    props: {
      in: { type: "any" },
      from: { type: "any" },
      empty: { type: "string" },
      limit: { type: "number" },
    },
  },
  recommend: {
    props: {
      choice: { type: "string" },
      confidence: { type: "string", enum: ["high", "medium", "low"] },
      why: { type: "string" },
      cost: { type: "string" },
    },
    leaf: true,
  },
  options: {
    props: {
      layout: { type: "string", enum: ["rows", "columns"] },
      mixable: { type: "boolean" },
      multi: { type: "boolean" },
    },
  },
  option: {
    props: {
      title: { type: "string" },
      recommended: { type: "boolean" },
      pros: { type: "list" },
      cons: { type: "list" },
    },
  },
  part: { props: { name: { type: "string" }, source: { type: "string" }, owner: { type: "string" } } },
  matrix: {
    props: { criteria: { type: "list" }, scale: { type: "number" }, scores: { type: "var" } },
    leaf: true,
  },
  approval: { props: { tool: { type: "string" }, risk: { type: "string", enum: ["low", "medium", "high"] } } },
};

export const PRIMITIVE_NAMES: readonly string[] = Object.keys(PRIMITIVE_SPECS);

export type ValidateResult = {
  surface: DslNode | null;
  summary: SurfaceSummary | null;
  diagnostics: Diagnostic[];
  valid: boolean;
};

type ValidateCtx = {
  diagnostics: Diagnostic[];
  /** Every id in use: those the tree came with, then each one assigned. */
  seenIds: Set<string>;
  /** Ids of nodes a patch removed, which no automatic id may take. */
  retiredIds: ReadonlySet<string>;
  /** Whether the surface has feeds for `refresh()` to read. */
  hasFeeds: boolean;
};

function addDiag(ctx: ValidateCtx, code: string, message: string, node: DslNode): void {
  ctx.diagnostics.push({ severity: "error", code, message, line: node.span.line, col: node.span.col });
}

export function asTextValue(v: DslValue | undefined): string | null {
  if (!v) return null;
  if (v.kind === "string" || v.kind === "ident") return v.value;
  return null;
}

/** A macro's own param, while its definition is checked: what a call puts there is checked with the call. */
export const isParam = (val: DslValue | undefined): boolean => val?.kind === "var" && val.root === "param";

function validateActionCall(ctx: ValidateCtx, val: DslValue, node: DslNode): void {
  if (val.kind !== "call") {
    addDiag(ctx, "invalid-action", 'Action prop must be a call like toggle($ui.x) or emit("name")', node);
    return;
  }
  if (!ACTION_VERB_SET.has(val.name)) {
    addDiag(ctx, "unknown-action", `Unknown action verb '${val.name}'`, node);
    return;
  }
  if (val.name === "refresh" && !ctx.hasFeeds) {
    addDiag(ctx, "refresh-without-feeds", "refresh() reads the surface's feeds again, and it has none", node);
  }
  if (val.name === "set" || val.name === "toggle") {
    const target = val.args[0];
    if (!isParam(target) && (target?.kind !== "var" || target.root !== "ui")) {
      addDiag(ctx, "invalid-action-target", `${val.name}() may only mutate $ui.* state`, node);
    }
    if (val.name === "set" && val.args.length < 2) {
      addDiag(ctx, "missing-action-arg", "set($ui.key, value) requires two arguments", node);
    }
  }
}

function matchesPropType(val: DslValue, type: PropType): boolean {
  if (type === "any") return true;
  if (type === "var") return val.kind === "var";
  if (type === "list") return val.kind === "list" || val.kind === "var";
  if (type === "action") return val.kind === "call";
  if (val.kind === "var") return true;
  if (type === "string") return val.kind === "string" || val.kind === "ident";
  if (type === "number") return val.kind === "number";
  if (type === "boolean") return val.kind === "boolean";
  return val.kind === "string" || val.kind === "ident" || val.kind === "number" || val.kind === "boolean";
}

function validateProp(ctx: ValidateCtx, node: DslNode, key: string, val: DslValue, spec: PrimitiveSpec): void {
  const rule = spec.props[key] ?? UNIVERSAL_PROPS[key];
  if (!rule) {
    addDiag(ctx, "unknown-prop", `Unknown prop '${key}' on <${node.kind}>`, node);
    return;
  }
  if (isParam(val)) return;
  if (rule.type === "action") {
    validateActionCall(ctx, val, node);
    return;
  }
  if (!matchesPropType(val, rule.type)) {
    addDiag(ctx, "invalid-prop-type", `Prop '${key}' on <${node.kind}> expects ${rule.type}, got ${val.kind}`, node);
    return;
  }
  if (rule.enum && val.kind !== "var") {
    const str = asTextValue(val);
    if (!str || !rule.enum.includes(str)) {
      addDiag(ctx, "invalid-enum", `Prop '${key}' on <${node.kind}> must be one of: ${rule.enum.join(", ")}`, node);
    }
  }
}

/** The id a node is written with: its `id=`, or the name of a `surface`, `option` or `part`. */
export function explicitNodeId(node: DslNode): string | null {
  const propId = asTextValue(node.props.id);
  if (propId) return propId;
  if (node.kind === "surface" || node.kind === "option" || node.kind === "part") {
    return asTextValue(node.args[0]);
  }
  return null;
}

function assignId(ctx: ValidateCtx, node: DslNode, parentId: string, index: number): string {
  // A patched surface's older nodes keep their ids wherever they move: comments, edits and later patches name them.
  if (node.id) return node.id;
  const explicit = explicitNodeId(node);
  if (explicit) {
    // Scope `part` names to their parent option so multiple options can share `part "top"`.
    const full = node.kind === "part" && parentId ? `${parentId}.${explicit}` : explicit;
    if (ctx.seenIds.has(full)) {
      addDiag(ctx, "duplicate-id", `Duplicate node id '${full}'`, node);
    }
    ctx.seenIds.add(full);
    return full;
  }
  const place = parentId ? `${parentId}.${node.kind}` : node.kind;
  let n = index;
  while (ctx.seenIds.has(`${place}-${n}`) || ctx.retiredIds.has(`${place}-${n}`)) n += 1;
  const auto = `${place}-${n}`;
  ctx.seenIds.add(auto);
  return auto;
}

/** A `source` is a path written out: the reply names it without the data or loop item a binding would need. */
function validateSource(ctx: ValidateCtx, node: DslNode, spec: PrimitiveSpec): void {
  const source = node.props.source;
  if (!spec.props.source || !source || isParam(source)) return;
  if (source.kind === "var" || asTextValue(source)?.trim() === "") {
    addDiag(ctx, "invalid-source", `Prop 'source' on <${node.kind}> must be a path like "src/App.tsx:12"`, node);
  }
}

/** `value` as the address of a web page a surface may link to, or null: only `https`, whoever wrote it. */
export function webAddress(value: unknown): string | null {
  return typeof value === "string" && /^https:\/\/[^\s/?#\\][^\s\\]*$/i.test(value) ? value : null;
}

/** A click does one thing: it opens the page, runs the action or edits the label. */
function validateLink(ctx: ValidateCtx, node: DslNode, spec: PrimitiveSpec): void {
  const { href, editable } = node.props;
  if (!spec.props.href || !href) return;
  const written = asTextValue(href);
  if (written !== null && webAddress(written) === null) {
    addDiag(ctx, "invalid-link", `Prop 'href' on <${node.kind}> must be a full https:// address`, node);
  }
  if (node.props["on-click"] || (editable?.kind === "boolean" && editable.value)) {
    addDiag(ctx, "invalid-link", `<${node.kind}> can't have both 'href' and 'on-click' or 'editable'`, node);
  }
}

function isQuestion({ kind, props }: DslNode): boolean {
  const icon = asTextValue(props.icon);
  return (
    kind === "row" && icon !== null && iconNamed(icon) === "circle-question-mark" && !props["on-click"] && !props.href
  );
}

/** Whether a list asks the user something: every row in it has a question icon and does nothing of its own. */
export const asksQuestions = (list: DslNode): boolean =>
  list.kind === "list" && list.children.length > 0 && list.children.every(isQuestion);

/** A recommended answer shows only on a question that takes one: anywhere else it would be lost without a word. */
function validateRecommends(ctx: ValidateCtx, node: DslNode, inQuestions: boolean, isData: boolean): void {
  if (node.kind === "row" && node.props.recommend && !inQuestions) {
    addDiag(
      ctx,
      "recommend-without-question",
      "Prop 'recommend' needs a <list> whose rows all have icon=\"help-circle\" and no on-click or href, outside <each> and <frame>",
      node,
    );
  }
  const holdsData = isData || node.kind === "each" || node.kind === "frame";
  for (const child of node.children) validateRecommends(ctx, child, !holdsData && asksQuestions(node), holdsData);
}

function isFeedName(name: string | null): name is FeedName {
  return FEED_NAMES.some((f) => f === name);
}

/** The feeds a surface asks for, each once. */
export function surfaceFeeds(surface: DslNode): FeedName[] {
  const feeds = surface.props.feeds;
  if (feeds?.kind !== "list") return [];
  return [...new Set(feeds.items.map(asTextValue).filter(isFeedName))];
}

/** Where in `$data` a feed's value goes: its own name, so `git.status` is `/git/status`. */
export function feedPointer(name: FeedName): string {
  return `/${name.replaceAll(".", "/")}`;
}

/** Feeds are a fixed list written out, so a surface can never name a command or a feed that isn't there. */
function validateFeeds(ctx: ValidateCtx, node: DslNode): void {
  const feeds = node.kind === "surface" ? node.props.feeds : undefined;
  if (!feeds) return;
  if (feeds.kind === "list" && feeds.items.every((f) => isFeedName(asTextValue(f)))) return;
  addDiag(ctx, "invalid-feed", `Prop 'feeds' must be a list of: ${FEED_NAMES.join(", ")}`, node);
}

/** The worker a `card` or `part` belongs to, by the `name` its Agent call gave it; null for any other node. */
export const sectionOwner = (node: DslNode): string | null => asTextValue(node.props.owner);

/** The workers a surface has sections for, each once. */
export function sectionOwners(surface: DslNode): string[] {
  const owners = new Set<string>();
  walkTree(surface, (n) => {
    const owner = sectionOwner(n);
    if (owner !== null) owners.add(owner);
  });
  return [...owners];
}

/** Keys no `$data` or `$ui` path may hold. */
export const BLOCKED_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

/** An owner is also the key of its worker's `$data`, so it has to work in `$data.<owner>` and not be a feed's. */
const OWNER_NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const RESERVED_OWNERS: ReadonlySet<string> = new Set([...FEED_NAMES.map((f) => f.split(".")[0] ?? f), ...BLOCKED_KEYS]);

/** Each section has one owner written out, so what a worker may patch never depends on data or on a loop's item. */
function validateOwners(ctx: ValidateCtx, node: DslNode, outer: string | null, inEach: boolean): void {
  let owner = outer;
  if (node.props.owner && !isParam(node.props.owner)) {
    owner = sectionOwner(node);
    if (outer !== null) {
      addDiag(ctx, "nested-owner", `A section of '${outer}' can't hold another owner's section`, node);
    } else if (inEach) {
      addDiag(ctx, "invalid-owner", "Prop 'owner' can't be used inside <each>", node);
    } else if (owner === null || !OWNER_NAME.test(owner) || RESERVED_OWNERS.has(owner)) {
      const taken = [...RESERVED_OWNERS].join(", ");
      addDiag(
        ctx,
        "invalid-owner",
        `Prop 'owner' must be a subagent's name written out, of letters, digits, - and _, and not ${taken}`,
        node,
      );
    }
  }
  for (const child of node.children) validateOwners(ctx, child, owner, inEach || node.kind === "each");
}

/** A token name can't hold a space: in `card gap "8px"` the name is `card`, and `gap` would become its value. */
function validateToken(ctx: ValidateCtx, entry: DslNode): void {
  if (entry.args.length === 1) return;
  addDiag(
    ctx,
    "invalid-token",
    `Token '${entry.kind}' needs one value, as in --gap "8px": a name has no spaces, and a value with spaces or units is quoted`,
    entry,
  );
}

function validateCondition(ctx: ValidateCtx, node: DslNode): void {
  if (node.kind !== "when") return;
  const exprs = [node.args[0], node.props.expr];
  if (exprs.some((expr) => asTextValue(expr) || isParam(expr))) return;
  addDiag(ctx, "missing-expr", "<when> requires a condition expression", node);
}

/** A drawing written into the surface is checked when it opens. One from `$data` is checked when it is drawn. */
function validateDrawing(ctx: ValidateCtx, node: DslNode): void {
  if (node.kind !== "drawing") return;
  if (!node.props.alt || asTextValue(node.props.alt)?.trim() === "") {
    addDiag(ctx, "missing-alt", '<drawing> needs alt="…": what it shows, for someone who can\'t see it', node);
  }
  const body = node.args[0] ?? node.props.value;
  if (!body) addDiag(ctx, "invalid-drawing", "<drawing> needs its <svg>, or value=$data.*", node);
  if (body?.kind !== "string") return;
  const read = parseDrawing(body.value);
  if ("drawing" in read) {
    for (const action of read.drawing.presses) validateActionCall(ctx, action, node);
    return;
  }
  for (const { line, message } of read.problems) {
    addDiag(ctx, "invalid-drawing", `Line ${line} of this drawing: ${message}`, node);
  }
}

/** What a page of Claude's can hold, which is far more than one writes: it travels to its frame in an address. */
const MAX_SANDBOX = 100_000;

function validateSandbox(ctx: ValidateCtx, node: DslNode): void {
  if (node.kind !== "sandbox") return;
  if (!node.props.label || asTextValue(node.props.label)?.trim() === "") {
    addDiag(ctx, "missing-label", '<sandbox> needs label="…": its title, which also names it aloud', node);
  }
  const body = node.args[0] ?? node.props.value;
  if (body?.kind !== "string") {
    // Only Claude writes code: `$data` can hold what others wrote.
    addDiag(ctx, "invalid-sandbox", '<sandbox> needs its page written out: sandbox label="…" """…"""', node);
  } else if (body.value.length > MAX_SANDBOX) {
    addDiag(ctx, "invalid-sandbox", `A page in a <sandbox> has at most ${MAX_SANDBOX} characters`, node);
  }
}

function validateNode(ctx: ValidateCtx, node: DslNode, parentId: string, index: number): DslNode {
  const spec = PRIMITIVE_SPECS[node.kind];
  if (!spec) {
    addDiag(ctx, "unknown-primitive", `Unknown primitive '${node.kind}'`, node);
    return { ...node, id: assignId(ctx, node, parentId, index) };
  }

  const id = assignId(ctx, node, parentId, index);
  for (const [key, val] of Object.entries(node.props)) {
    validateProp(ctx, node, key, val, spec);
  }
  validateSource(ctx, node, spec);
  validateLink(ctx, node, spec);
  validateFeeds(ctx, node);

  if (spec.leaf && node.children.length > 0) {
    addDiag(ctx, "unexpected-children", `<${node.kind}> cannot have child blocks`, node);
  }

  validateCondition(ctx, node);

  const diagram = node.kind === "diagram" ? (node.args[0] ?? node.props.value) : undefined;
  if (diagram?.kind === "string") {
    const parsed = parseFlowchart(diagram.value);
    if ("error" in parsed) addDiag(ctx, "invalid-diagram", `Can't draw this diagram: ${parsed.error}`, node);
  }

  validateDrawing(ctx, node);
  validateSandbox(ctx, node);

  if (node.kind === "tokens") {
    for (const entry of node.children) validateToken(ctx, entry);
  }

  const children = spec.freeform
    ? node.children.map((c) => ({ ...c }))
    : node.children.map((c, i) => validateNode(ctx, c, id, i));

  return { ...node, id, children };
}

export function walkTree(node: DslNode, visit: (n: DslNode) => void): void {
  visit(node);
  for (const child of node.children) walkTree(child, visit);
}

type SummaryAcc = {
  confidence: Confidence | null;
  recommended: string | null;
  hasApproval: boolean;
  choices: SurfaceSummary["choices"];
  /** The options that stand in `options multi=true`. */
  multi: Set<DslNode>;
  parts: Set<string>;
};

function collectRecommend(acc: SummaryAcc, n: DslNode): void {
  const c = asTextValue(n.props.confidence);
  if (c === "high" || c === "medium" || c === "low") acc.confidence = c;
  acc.recommended = asTextValue(n.args[0]) ?? asTextValue(n.props.choice) ?? acc.recommended;
}

function collectOption(acc: SummaryAcc, n: DslNode): void {
  const optId = n.id ?? asTextValue(n.args[0]) ?? "option";
  const optTitle = asTextValue(n.props.title) ?? optId;
  const isRec = n.props.recommended?.kind === "boolean" && n.props.recommended.value;
  if (isRec && !acc.recommended) acc.recommended = optId;
  acc.choices.push({ id: optId, title: optTitle, recommended: isRec, multi: acc.multi.has(n) });
}

function collectSummaryNode(acc: SummaryAcc, n: DslNode): void {
  if (n.kind === "recommend") {
    collectRecommend(acc, n);
  } else if (n.kind === "options") {
    if (n.props.multi?.kind === "boolean" && n.props.multi.value) for (const c of n.children) acc.multi.add(c);
  } else if (n.kind === "option") {
    collectOption(acc, n);
  } else if (n.kind === "part") {
    const name = asTextValue(n.args[0]) ?? asTextValue(n.props.name);
    if (name) acc.parts.add(name);
  } else if (n.kind === "approval") {
    acc.hasApproval = true;
  }
}

/** Extracts Needs-you and header metadata directly from a validated surface AST. */
export function extractSurfaceSummary(surface: DslNode): SurfaceSummary {
  const id = surface.id ?? asTextValue(surface.args[0]) ?? "surface";
  const title = asTextValue(surface.props.title) ?? id;
  const rawSlot = asTextValue(surface.props.slot);
  const slot: SurfaceSlot = rawSlot === "inline" || rawSlot === "pane" ? rawSlot : "stage";
  const replaces = asTextValue(surface.props.replaces) ?? undefined;

  const acc: SummaryAcc = {
    confidence: null,
    recommended: null,
    hasApproval: false,
    choices: [],
    multi: new Set(),
    parts: new Set(),
  };
  walkTree(surface, (n) => collectSummaryNode(acc, n));

  // Explicit `wait=` always wins; otherwise high-confidence recommendations default non-blocking.
  const explicitWait = surface.props.wait?.kind === "boolean" ? surface.props.wait.value : null;
  const wait =
    explicitWait !== null ? explicitWait : acc.hasApproval || acc.confidence === "medium" || acc.confidence === "low";

  return {
    id,
    title,
    slot,
    wait,
    ...(replaces ? { replaces } : {}),
    confidence: acc.confidence,
    recommended: acc.recommended,
    choices: acc.choices,
    parts: [...acc.parts],
  };
}

/**
 * Validates a surface AST against the v1 primitive catalog and gives each node without an id a deterministic one.
 * Nodes that have ids, as in a patched surface, keep them, and no new one gets an automatic id from `retiredIds`.
 */
export function validateSurface(root: DslNode, retiredIds: ReadonlySet<string> = new Set()): ValidateResult {
  const ctx: ValidateCtx = { diagnostics: [], seenIds: new Set(), retiredIds, hasFeeds: surfaceFeeds(root).length > 0 };
  if (root.kind !== "surface") {
    addDiag(ctx, "expected-surface", `Root node must be 'surface', found '${root.kind}'`, root);
    return { surface: null, summary: null, diagnostics: ctx.diagnostics, valid: false };
  }
  walkTree(root, (n) => {
    if (n.id) ctx.seenIds.add(n.id);
  });
  const surface = validateNode(ctx, root, "", 0);
  validateOwners(ctx, surface, null, false);
  validateRecommends(ctx, surface, false, false);
  const summary = extractSurfaceSummary(surface);
  return { surface, summary, diagnostics: ctx.diagnostics, valid: ctx.diagnostics.length === 0 };
}
