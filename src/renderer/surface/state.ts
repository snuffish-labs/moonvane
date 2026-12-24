// Surface interaction state: pure reducers, reply builder, AST diff helper, and React hook for SurfaceRenderer.

import {
  applyJsonPatch,
  applyUiAction,
  type DslNode,
  type DslValue,
  dslValueToJson,
  type EvalScope,
  evalBoolExpr,
  extractInitialUi,
  extractSurfaceSummary,
  extractTokens,
  feedPointer,
  type JsonObject,
  type JsonPatchOp,
  type JsonValue,
  resolveVarPath,
  type SurfaceReply,
  surfaceFeeds,
} from "@moonvane/dsl";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

export type SurfaceMode = "interact" | "comment" | "edit";
export type ViewportPreset = "fit" | 360 | 768 | 1280;
export type FrameThemeOverride = "auto" | "light" | "dark";
export type DiffMark = "added" | "changed";
export type RevisionView = "current" | "previous" | "diff";

export type DiffSummary = {
  marks: Map<string, DiffMark>;
  added: number;
  changed: number;
  removed: { id: string; kind: string }[];
};

/** A note on a spot in a frame; `x` and `y` are percentages from its top left. Its number is its place in the list. */
export type DraftPin = { id: number; target: string; x: number; y: number; note: string };

export type SurfaceDraft = {
  ui: JsonObject;
  picks: string[];
  mix: Record<string, string>;
  showCombined: boolean;
  scores: Record<string, Record<string, number>>;
  edits: Record<string, { before: string; after: string }>;
  comments: Record<string, string>;
  pins: DraftPin[];
  /**
   * Comments and pins on an item inside `each` that a change to `$data` took away; listed, not sent. A list, since two patches
   * can each detach a comment from the same target. `id` is unique in the list, so Discard drops that entry alone.
   */
  detached: { id: number; target: string; note: string }[];
  /** Copy edits on an item inside `each` that a change to `$data` took away; listed, not sent. */
  detachedEdits: { id: number; target: string; before: string; after: string }[];
  tokens: Record<string, string>;
  mode: SurfaceMode;
  note: string;
  viewport: ViewportPreset;
  frameTheme: FrameThemeOverride;
  showDiff: boolean;
  revView: RevisionView;
  activeCommentTarget: string | null;
  /** The pin whose note is open; never set together with `activeCommentTarget`. */
  activePin: number | null;
  /** What the last reply held, moved along with its items; null before one. The surface may stay open after it. */
  sent: SurfaceDraft | null;
};

/** A value as the node shows it: a `$data` binding resolved against `data`, anything else as written. */
function shownValue(val: DslValue, data: JsonObject): JsonValue {
  if (val.kind === "var" && val.root === "data") return resolveVarPath({ data, ui: {} }, "data", val.path) ?? null;
  return dslValueToJson(val);
}

/** What you wrote, picked, scored, mixed and set on a surface; `ui` and `tokens` hold only what you changed. */
type Unsent = Pick<
  SurfaceDraft,
  "comments" | "pins" | "edits" | "detached" | "detachedEdits" | "note" | "picks" | "scores" | "mix" | "ui" | "tokens"
>;

/** What you haven't sent, with the surface it is about, so it can follow what changed while another was in front. */
export type KeptDraft = { unsent: Unsent; surface: DslNode; data: JsonObject };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What `draft` holds that no reply has taken with it; `start` is the `$ui` and the tokens a draft on its surface starts with. */
function unsentIn(draft: SurfaceDraft, start: { ui: JsonObject; tokens: Record<string, string> }): Unsent {
  const { comments, pins, edits, detached, detachedEdits, note, picks, scores, mix, sent } = draft;
  const ui = changedUiOf(draft.ui, start.ui);
  const tokens = changedTokensOf(draft.tokens, start.tokens);
  if (!sent) return { comments, pins, edits, detached, detachedEdits, note, picks, scores, mix, ui, tokens };
  const others = <T>(mine: Record<string, T>, gone: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(mine).filter(([target, value]) => !same(value, gone[target])));
  // An `id` counts within its own list, so a detached one is known by what it says.
  const left = <T extends { id: number }>(mine: T[], gone: T[]) =>
    mine.filter((m) => !gone.some((g) => same({ ...g, id: 0 }, { ...m, id: 0 })));
  return {
    comments: others(comments, sent.comments),
    pins: left(pins, sent.pins),
    edits: others(edits, sent.edits),
    detached: left(detached, sent.detached),
    detachedEdits: left(detachedEdits, sent.detachedEdits),
    note: note === sent.note ? "" : note,
    // The picks are one answer: changed since, they all count.
    picks: same(picks, sent.picks) ? [] : picks,
    scores: Object.fromEntries(
      Object.entries(scores)
        .map(([option, row]) => [option, others(row, sent.scores[option] ?? {})] as const)
        .filter(([, row]) => Object.keys(row).length > 0),
    ),
    mix: others(mix, sent.mix),
    ui: others(ui, sent.ui),
    tokens: others(tokens, sent.tokens),
  };
}

/**
 * The tokens a draft gets back from `kept`, on top of what its surface `carried` over: only those the surface still has,
 * and one you reset is at the surface's own value, also when a patch changed that meanwhile.
 */
function keptTokensOf(
  kept: KeptDraft,
  carried: Readonly<Record<string, string>>,
  initial: Record<string, string>,
): Record<string, string> {
  const tokens = Object.entries({ ...carried, ...kept.unsent.tokens }).filter(([name]) => name in initial);
  // `initial` first, so the tokens keep their order in the list.
  return { ...initial, ...mergeDefaults(Object.fromEntries(tokens), extractTokens(kept.surface), initial) };
}

type NodePrint = { id: string; kind: string; own: string; subtree: string };

/**
 * The key that matches a node across revisions: its id, but an id-less node's automatic id starts with the surface id,
 * which a revision may change, so that prefix is dropped and the node is matched by its place in the tree.
 */
function matchKey(id: string, surfaceId: string | undefined): string {
  return surfaceId !== undefined && id.startsWith(`${surfaceId}.`) ? id.slice(surfaceId.length) : id;
}

/** Whether a `when` block shows its children with this data; null for any other node. */
function shownWhen(node: DslNode, data: JsonObject): boolean | null {
  if (node.kind !== "when") return null;
  const expr = node.args[0] ?? node.props.expr;
  return expr?.kind === "string" ? evalBoolExpr(expr.value, { data, ui: {} }).value : null;
}

/**
 * Fingerprints each node with an id for revision diffs, by itself (`own`) and with all inside it (`subtree`): its kind,
 * args and props (but `source`) with `$data` bindings resolved, whether a `when` shows, and the data of the `each` loops around it, so
 * a node whose shown data changed between revisions counts as changed. Keys `out` by `matchKey` with the surface's id.
 * Returns the root's subtree print.
 */
function printNodes(
  node: DslNode,
  data: JsonObject,
  loops: readonly JsonValue[],
  out: Map<string, NodePrint>,
  surfaceId: string | undefined,
): string {
  const props: Record<string, JsonValue> = {};
  for (const key of Object.keys(node.props).sort()) {
    const val = node.props[key];
    // A `source` line moves as the code does; the mockup it links is the same.
    if (val && key !== "source") props[key] = shownValue(val, data);
  }
  const args = node.args.map((arg) => shownValue(arg, data));
  const own = JSON.stringify([node.kind, args, props, shownWhen(node, data), loops]);
  const print: NodePrint = { id: node.id ?? "", kind: node.kind, own, subtree: own };
  // Set before the children so the map keeps document order.
  if (node.id) out.set(matchKey(node.id, surfaceId), print);
  const source = node.props.in ?? node.props.from ?? node.args[0];
  const inner = node.kind === "each" && source ? [...loops, shownValue(source, data)] : loops;
  // Joined, not stringified again: escaping each level's prints anew would grow them exponentially with depth.
  const children = node.children.map((child) => printNodes(child, data, inner, out, surfaceId));
  print.subtree = `(${own}${children.join("")})`;
  return print.subtree;
}

/**
 * `previousData` with the current value of each feed `current` shows, for comparing two revisions: what a feed reads
 * changes on its own, so it isn't something the revision did.
 */
export function withCurrentFeeds(previousData: JsonObject, current: DslNode, data: JsonObject): JsonObject {
  const ops = surfaceFeeds(current).map((name): JsonPatchOp => {
    const value = resolveVarPath({ data, ui: {} }, "data", name.split(".")) ?? null;
    return { op: "add", path: feedPointer(name), value };
  });
  return ops.length > 0 ? applyJsonPatch(previousData, ops) : previousData;
}

/**
 * Computes added, modified, and removed node IDs between a previous surface version and the current one, each with
 * the `$data` it showed.
 */
export function diffSurfaceSummary(
  previous: DslNode | null | undefined,
  current: DslNode,
  previousData: JsonObject,
  data: JsonObject,
): DiffSummary {
  const marks = new Map<string, DiffMark>();
  if (!previous) return { marks, added: 0, changed: 0, removed: [] };
  const before = new Map<string, NodePrint>();
  printNodes(previous, previousData, [], before, previous.id);
  const after = new Map<string, NodePrint>();
  printNodes(current, data, [], after, current.id);

  let added = 0;
  let changed = 0;
  for (const [key, print] of after) {
    const prev = before.get(key);
    // The root is the surface itself, whose id a revision may change; it isn't something the revision added.
    if (prev === undefined && print.kind !== "surface") {
      marks.set(print.id, "added");
      added += 1;
    } else if (prev !== undefined && prev.own !== print.own) {
      marks.set(print.id, "changed");
      changed += 1;
    }
  }
  const removed: { id: string; kind: string }[] = [];
  for (const [key, { id, kind }] of before) {
    if (!after.has(key) && kind !== "surface") removed.push({ id, kind });
  }
  return { marks, added, changed, removed };
}

export type Revised = "changed" | "removed" | "unchanged";

/**
 * Compares two revisions, each with the `$data` it showed, and returns what the later one did to an element a reply
 * named by `@id` (a code comment adds `:start-end`): changed it, the data it shows or anything inside it, removed it, or
 * left it as it was. The surface's own id changes between revisions, so it compares the roots. Null when the previous
 * revision had no such element.
 */
export function revisedAsOf(
  previous: DslNode,
  previousData: JsonObject,
  current: DslNode,
  data: JsonObject,
): (target: string) => Revised | null {
  const before = new Map<string, NodePrint>();
  const previousRoot = printNodes(previous, previousData, [], before, previous.id);
  const after = new Map<string, NodePrint>();
  const currentRoot = printNodes(current, data, [], after, current.id);
  const revisedNode = (id: string): Revised | null => {
    const key = matchKey(id, previous.id);
    const was = id === previous.id ? previousRoot : before.get(key)?.subtree;
    if (was === undefined) return null;
    const now = id === previous.id ? currentRoot : after.get(key)?.subtree;
    if (now === undefined) return "removed";
    return was === now ? "unchanged" : "changed";
  };
  return (target) => {
    const item = parseItemTarget(target);
    if (!item) return revisedNode(target.split(":")[0] ?? target);
    const revised = revisedItem(item, { surface: previous, data: previousData }, { surface: current, data });
    return revised === undefined ? revisedNode(item.id) : revised;
  };
}

/**
 * What a revision did to one item inside `each` that a comment named (`row[1]`): its node gone, or the item's data or
 * the node's own args, props and children changed. The item is followed as a draft comment is, and one that can't be
 * found counts as changed while the new list has an item at its index, else as removed. Undefined when the item path
 * can't be read, so the caller compares the whole node.
 */
function revisedItem(item: { id: string; indices: number[] }, before: Shown, after: Shown): Revised | null | undefined {
  const key = matchKey(item.id, before.surface.id);
  const afterId = key === item.id ? item.id : `${after.surface.id}${key}`;
  const was = findInLoops(before.surface, item.id)?.node;
  if (!was) return null;
  const now = findInLoops(after.surface, afterId)?.node;
  if (!now) return "removed";
  const followed = followItem({ before: item.id, after: afterId }, item.indices, before, after);
  if (!followed) return undefined;
  if (!followed.found) return followed.atSameIndex ? "changed" : "removed";
  const shape = (node: DslNode, shown: Shown) => printNodes(node, shown.data, [], new Map(), shown.surface.id);
  return sameJson(followed.was, followed.now) && shape(was, before) === shape(now, after) ? "unchanged" : "changed";
}

/** The node with this id and the `each` loops around it, outermost first; null when the surface has no such node. */
function findInLoops(
  node: DslNode,
  id: string,
  outer: readonly DslNode[] = [],
): { node: DslNode; loops: DslNode[] } | null {
  if (node.id === id) return { node, loops: [...outer] };
  const inner = node.kind === "each" ? [...outer, node] : outer;
  for (const child of node.children) {
    const found = findInLoops(child, id, inner);
    if (found) return found;
  }
  return null;
}

function loopItems(loop: DslNode, scope: EvalScope): JsonValue[] {
  const source = loop.props.in ?? loop.props.from ?? loop.args[0];
  if (!source) return [];
  const value = source.kind === "var" ? resolveVarPath(scope, source.root, source.path) : dslValueToJson(source);
  return Array.isArray(value) ? value : [];
}

const sameJson = (a: JsonValue | undefined, b: JsonValue | undefined): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

function idFieldOf(item: JsonValue | undefined): JsonValue | undefined {
  return item !== null && typeof item === "object" && !Array.isArray(item) ? item.id : undefined;
}

/** How an item was found in the new list, weakest last: at its own index, as the one equal item, by its `id` field. */
type MatchRule = 0 | 1 | 2;

/** Where an item is in the new list: the same index if it's still there, else the one equal item, else the one with its `id` field. */
function matchItem(
  item: JsonValue,
  index: number,
  items: readonly JsonValue[],
): { at: number; rule: MatchRule } | null {
  if (sameJson(items[index], item)) return { at: index, rule: 0 };
  const only = (match: (x: JsonValue) => boolean): number | undefined => {
    const hits = items.flatMap((x, i) => (match(x) ? [i] : []));
    return hits.length === 1 ? hits[0] : undefined;
  };
  const equal = only((x) => sameJson(x, item));
  if (equal !== undefined) return { at: equal, rule: 1 };
  const id = idFieldOf(item);
  const byId = id === undefined ? undefined : only((x) => sameJson(idFieldOf(x), id));
  return byId === undefined ? null : { at: byId, rule: 2 };
}

const ITEM_TARGET = /^([^[:]+)((?:\[\d+\])+)(:.*)?$/;

/** A target on an item inside `each` (`row[1]`, `row[1]:4-6`) split into its id, its indexes and the rest. */
function parseItemTarget(target: string): { id: string; indices: number[]; rest: string } | null {
  const parsed = ITEM_TARGET.exec(target);
  if (!parsed) return null;
  const [, id = "", path = "", rest = ""] = parsed;
  return { id, indices: [...path.matchAll(/\d+/g)].map((m) => Number(m[0])), rest };
}

type Shown = { surface: DslNode; data: JsonObject };

type Followed =
  | { found: true; at: number[]; rule: MatchRule; was: JsonValue; now: JsonValue }
  | { found: false; atSameIndex: boolean };

/**
 * Follows the item an item path named in `before` into `after`, loop by loop: found at its new indexes, with the
 * weakest rule any loop matched it by and its data then and now, or not found (and whether `after` has an item at that
 * index). Undefined when the path can't be read: either surface lacks the node or its loops, or the index was past the
 * end of `before`'s list.
 */
function followItem(
  ids: { before: string; after: string },
  indices: readonly number[],
  before: Shown,
  after: Shown,
): Followed | undefined {
  const loopsBefore = findInLoops(before.surface, ids.before)?.loops;
  const loopsAfter = findInLoops(after.surface, ids.after)?.loops;
  if (loopsBefore?.length !== indices.length || loopsAfter?.length !== indices.length) return undefined;
  let scopeBefore: EvalScope = { data: before.data, ui: {} };
  let scopeAfter: EvalScope = { data: after.data, ui: {} };
  const at: number[] = [];
  let rule: MatchRule = 0;
  let was: JsonValue = null;
  let now: JsonValue = null;
  for (const [level, index] of indices.entries()) {
    const loopBefore = loopsBefore[level];
    const loopAfter = loopsAfter[level];
    const item = loopBefore && loopItems(loopBefore, scopeBefore)[index];
    if (!loopAfter || item === undefined) return undefined;
    const items = loopItems(loopAfter, scopeAfter);
    const match = matchItem(item, index, items);
    if (match === null) return { found: false, atSameIndex: items[index] !== undefined };
    const i = match.at;
    at.push(i);
    if (match.rule > rule) rule = match.rule;
    was = item;
    now = items[i] ?? null;
    scopeBefore = { ...scopeBefore, item: was, index };
    scopeAfter = { ...scopeAfter, item: now, index: i };
  }
  return { found: true, at, rule, was, now };
}

/**
 * Where a comment or copy edit target on an item inside `each` points after `$data` changed: the same item at its new
 * index and the rule it was found by, or null when the item is gone or can't be told apart from another. Any other
 * target, or one whose node or loops the surface no longer has, comes back as it was.
 */
function remapItemTarget(target: string, before: Shown, after: Shown): Remapped {
  const item = parseItemTarget(target);
  if (!item) return { target, rule: 0 };
  const followed = followItem({ before: item.id, after: item.id }, item.indices, before, after);
  if (!followed) return { target, rule: 0 };
  if (!followed.found) return null;
  return { target: `${item.id}${followed.at.map((i) => `[${i}]`).join("")}${item.rest}`, rule: followed.rule };
}

type Remapped = { target: string; rule: MatchRule } | null;

/**
 * Where each target's entry goes: its new target, or null to detach it. When two land on one target, the one found by
 * the stronger rule keeps it and the other is detached; on a tie both are, since neither is surely that item.
 */
function placeTargets(targets: readonly string[], remap: (target: string) => Remapped): Record<string, string | null> {
  const remapped = targets.map((target) => ({ target, next: remap(target) }));
  const strongest = new Map<string, { rule: MatchRule; count: number }>();
  for (const { next } of remapped) {
    if (!next) continue;
    const best = strongest.get(next.target);
    if (!best || next.rule < best.rule) strongest.set(next.target, { rule: next.rule, count: 1 });
    else if (next.rule === best.rule) best.count += 1;
  }
  const placed: Record<string, string | null> = {};
  for (const { target, next } of remapped) {
    const best = next && strongest.get(next.target);
    placed[target] = next && best?.rule === next.rule && best.count === 1 ? next.target : null;
  }
  return placed;
}

/** Moves each entry keyed by a target onto where its item is now, or returns it in `gone`, as `placeTargets` says. */
function remapTargets<T>(
  entries: Readonly<Record<string, T>>,
  remap: (target: string) => Remapped,
): {
  kept: Record<string, T>;
  gone: { target: string; value: T }[];
  placed: Record<string, string | null>;
  moved: boolean;
} {
  const placed = placeTargets(Object.keys(entries), remap);
  const kept: Record<string, T> = {};
  const gone: { target: string; value: T }[] = [];
  let moved = false;
  for (const [target, value] of Object.entries(entries)) {
    const next = placed[target] ?? null;
    if (next !== target) moved = true;
    if (next === null) gone.push({ target, value });
    else kept[next] = value;
  }
  return { kept, gone, placed, moved };
}

/** Appends `gone` to `list`, each with an id after the highest one there. */
function appendDetached<E extends { id: number }, T>(
  list: readonly E[],
  gone: readonly { target: string; value: T }[],
  entry: (id: number, target: string, value: T) => E,
): E[] {
  const after = list.reduce((max, e) => Math.max(max, e.id), 0);
  return [...list, ...gone.map(({ target, value }, i) => entry(after + i + 1, target, value))];
}

/** Keeps each draft comment, pin and copy edit on an item inside `each` on that item after `$data` changed, or detaches it. */
function remapItemDrafts(draft: SurfaceDraft, before: Shown, after: Shown): SurfaceDraft {
  const remap = (target: string) => remapItemTarget(target, before, after);
  const comments = remapTargets(draft.comments, remap);
  const edits = remapTargets(draft.edits, remap);
  const frames = placeTargets([...new Set(draft.pins.map((p) => p.target))], remap);
  const pinsMoved = Object.entries(frames).some(([target, next]) => next !== target);
  const pins = draft.pins.flatMap((p) => {
    const target = frames[p.target];
    return target ? [{ ...p, target }] : [];
  });
  const pinsGone = draft.pins
    .filter((p) => !frames[p.target] && p.note.trim() !== "")
    .map((p) => ({ target: p.target, value: p.note }));
  const open = draft.activeCommentTarget;
  // An open comment follows its own draft, so it closes rather than show the comment that kept its target.
  const active = open && (open in comments.placed ? comments.placed[open] : remap(open)?.target);
  // The same draft when nothing moved, so React skips the render.
  if (active === open && !comments.moved && !edits.moved && !pinsMoved) return draft;
  return {
    ...draft,
    comments: comments.kept,
    pins,
    detached: appendDetached(draft.detached, [...comments.gone, ...pinsGone], (id, target, note) => ({
      id,
      target,
      note,
    })),
    edits: edits.kept,
    detachedEdits: appendDetached(draft.detachedEdits, edits.gone, (id, target, edit) => ({ id, target, ...edit })),
    activeCommentTarget: active ?? null,
    activePin: pins.some((p) => p.id === draft.activePin) ? draft.activePin : null,
  };
}

/** Whether the surface still draws the node a target names: the node itself, and an item at each index of its loops. */
function isDrawn(target: string, { surface, data }: Shown): boolean {
  const { id, indices } = parseItemTarget(target) ?? { id: target, indices: [] };
  const loops = findInLoops(surface, id)?.loops;
  if (loops?.length !== indices.length) return false;
  let scope: EvalScope = { data, ui: {} };
  for (const [level, loop] of loops.entries()) {
    const source = loop.props.in ?? loop.props.from ?? loop.args[0];
    // A list the user's own `$ui` holds isn't known here, so its items count as there.
    if (source?.kind === "var" && source.root === "ui") return true;
    const index = indices[level] ?? 0;
    const item = loopItems(loop, scope)[index];
    if (item === undefined) return false;
    scope = { ...scope, item, index };
  }
  return true;
}

/** Detaches the pins on a frame a patch took away, since they no longer show anywhere. */
function detachLostPins(draft: SurfaceDraft, after: Shown): SurfaceDraft {
  const isLost = (p: DraftPin) => !isDrawn(p.target, after);
  const lost = draft.pins.filter(isLost);
  if (lost.length === 0) return draft;
  const pins = draft.pins.filter((p) => !isLost(p));
  const gone = lost.filter((p) => p.note.trim() !== "").map((p) => ({ target: p.target, value: p.note }));
  return {
    ...draft,
    pins,
    detached: appendDetached(draft.detached, gone, (id, target, note) => ({ id, target, note })),
    activePin: pins.some((p) => p.id === draft.activePin) ? draft.activePin : null,
  };
}

/** Drops the picks, scores and mixed parts of an option a patch took away: they would go with the reply unseen. */
function dropLostAnswers(draft: SurfaceDraft, { surface }: Shown): SurfaceDraft {
  const options = new Set(extractSurfaceSummary(surface).choices.map((c) => c.id));
  const picks = draft.picks.filter((id) => options.has(id));
  const scores = Object.fromEntries(Object.entries(draft.scores).filter(([id]) => options.has(id)));
  const mix = Object.fromEntries(Object.entries(draft.mix).filter(([, id]) => options.has(id)));
  const next = { ...draft, picks, scores, mix };
  // The same draft when nothing went, so React skips the render.
  return same(next, draft) ? draft : next;
}

/** Opens a comment's or a pin's note, or closes both with null, and drops a pin left without a note. */
function openNote(draft: SurfaceDraft, open: { comment: string } | { pin: number } | null): SurfaceDraft {
  const activePin = open && "pin" in open ? open.pin : null;
  return {
    ...draft,
    pins: draft.pins.filter((p) => p.id === activePin || p.note.trim() !== ""),
    activePin,
    activeCommentTarget: open && "comment" in open ? open.comment : null,
  };
}

/** A place in a frame as a percentage of its side, to one decimal; the middle when the frame has no size. */
export function pinPercent(offset: number, size: number): number {
  if (size <= 0) return 50;
  return Math.round(Math.min(100, Math.max(0, (offset / size) * 100)) * 10) / 10;
}

function changedTokensOf(
  current: Readonly<Record<string, string>>,
  initial: Readonly<Record<string, string>>,
): Record<string, string> {
  const changed: Record<string, string> = {};
  for (const [key, val] of Object.entries(current)) {
    if (initial[key] !== val) changed[key] = val;
  }
  return changed;
}

function changedUiOf(current: JsonObject, initial: JsonObject): JsonObject {
  const changed: JsonObject = {};
  for (const [key, val] of Object.entries(current)) {
    if (JSON.stringify(initial[key]) !== JSON.stringify(val)) changed[key] = val;
  }
  return changed;
}

/** Builds a compact, agent-ready `SurfaceReply` containing only the user's actual picks and changes. */
export function buildSurfaceReply(
  surfaceId: string,
  draft: SurfaceDraft,
  initialUi: JsonObject,
  initialTokens: Readonly<Record<string, string>>,
  explicitAction?: { name: string; input?: string },
): SurfaceReply {
  const reply: SurfaceReply = { surfaceId };
  if (draft.picks.length > 0) reply.pick = [...draft.picks];
  if (explicitAction) reply.action = explicitAction;
  if (Object.keys(draft.mix).length > 0) reply.mix = { ...draft.mix };
  if (Object.keys(draft.scores).length > 0) reply.scores = draft.scores;

  const edits = Object.entries(draft.edits)
    .filter(([, e]) => e.before !== e.after)
    .map(([target, e]) => ({ target, before: e.before, after: e.after }));
  if (edits.length > 0) reply.edits = edits;

  const comments = Object.entries(draft.comments)
    .filter(([, note]) => note.trim().length > 0)
    .map(([target, note]) => ({ target, note: note.trim() }));
  if (comments.length > 0) reply.comments = comments;

  const pins = draft.pins
    .filter(({ note }) => note.trim().length > 0)
    .map(({ target, x, y, note }) => ({ target, x, y, note: note.trim() }));
  if (pins.length > 0) reply.pins = pins;

  const tokens = changedTokensOf(draft.tokens, initialTokens);
  if (Object.keys(tokens).length > 0) reply.tokens = tokens;

  const ui = changedUiOf(draft.ui, initialUi);
  if (Object.keys(ui).length > 0) reply.ui = ui;

  if (draft.note.trim().length > 0) reply.note = draft.note.trim();
  return reply;
}

function makeInitialDraft(ui: JsonObject, tokens: Record<string, string>): SurfaceDraft {
  return {
    ui: { ...ui },
    picks: [],
    mix: {},
    showCombined: false,
    scores: {},
    edits: {},
    comments: {},
    pins: [],
    detached: [],
    detachedEdits: [],
    tokens: { ...tokens },
    mode: "interact",
    note: "",
    viewport: "fit",
    frameTheme: "auto",
    showDiff: false,
    revView: "current",
    activeCommentTarget: null,
    activePin: null,
    sent: null,
  };
}

/** The user's token changes from the reply to the previous revision that still apply: tokens this one keeps, at another value. */
function carriedTokensOf(
  previousReply: SurfaceReply | null,
  initial: Readonly<Record<string, string>>,
): Record<string, string> {
  const carried: Record<string, string> = {};
  for (const [name, value] of Object.entries(previousReply?.tokens ?? {})) {
    if (name in initial && initial[name] !== value) carried[name] = value;
  }
  return carried;
}

export type SurfaceStateApi = {
  draft: SurfaceDraft;
  initialUi: JsonObject;
  initialTokens: Record<string, string>;
  /** Token changes carried over from the reply to the previous revision, which the draft starts with. */
  carriedTokens: Record<string, string>;
  setUiKey: (path: readonly string[], value: JsonValue) => void;
  /** Runs a `set` or `toggle`; `scope` is where its button stands, such as a row of an `each`. */
  runUiCall: (action: Extract<DslValue, { kind: "call" }>, scope: EvalScope) => void;
  togglePick: (optionId: string, multi: boolean) => void;
  setPick: (optionId: string) => void;
  setMixPart: (partName: string, optionId: string) => void;
  toggleCombined: () => void;
  /** Sets the user's score for a cell; null drops it, so the cell shows Claude's score again and the reply leaves it out. */
  setScore: (choiceId: string, criterion: string, score: number | null) => void;
  setEdit: (nodeId: string, before: string, after: string) => void;
  setComment: (nodeId: string, note: string) => void;
  setActiveCommentTarget: (nodeId: string | null) => void;
  /** Drops a pin on a frame and opens its note. */
  addPin: (target: string, x: number, y: number) => void;
  updatePin: (id: number, change: Partial<Pick<DraftPin, "x" | "y" | "note">>) => void;
  removePin: (id: number) => void;
  setActivePin: (id: number | null) => void;
  /** Drops the entry with this `id` from `detached` or `detachedEdits`. */
  discardDetached: (kind: "comment" | "edit", id: number) => void;
  setToken: (name: string, value: string) => void;
  resetTokens: () => void;
  setMode: (mode: SurfaceMode) => void;
  setNote: (note: string) => void;
  setViewport: (vp: ViewportPreset) => void;
  setFrameTheme: (theme: FrameThemeOverride) => void;
  setRevView: (view: RevisionView) => void;
  toggleDiff: () => void;
  /** The reply went out: what it held isn't kept for later. */
  markSent: () => void;
};

function mergeDefaults<T extends Record<string, unknown>>(current: T, prevInitial: T, nextInitial: T): T {
  const merged: Record<string, unknown> = { ...current };
  for (const [key, nextVal] of Object.entries(nextInitial)) {
    const curVal = merged[key];
    const prevVal = prevInitial[key];
    if (curVal === undefined || JSON.stringify(curVal) === JSON.stringify(prevVal)) {
      merged[key] = nextVal;
    }
  }
  return merged as T;
}

/**
 * Manages all interactive `$ui` and draft reply state for a single rendered DSL surface. With `previousReply`, the
 * user's reply to the revision this one replaces, the draft starts with the token changes that still apply. When
 * the surface or its `data` changes under the same surface id, a draft comment, pin or copy edit on an item inside
 * `each` follows its item, and a pick, score or mixed part of an option that is gone goes too. With `drafts`, which
 * the host holds, what the user wrote, picked and set outlives this view of the surface, until it is sent.
 */
export function useSurfaceState(
  surface: DslNode | null,
  previousReply: SurfaceReply | null,
  data: JsonObject,
  drafts?: Map<string, KeptDraft>,
): SurfaceStateApi {
  const surfaceId = surface?.id ?? null;
  const initialUi = useMemo(() => (surface ? extractInitialUi(surface) : {}), [surface]);
  const initialTokens = useMemo(() => (surface ? extractTokens(surface) : {}), [surface]);
  const carriedTokens = useMemo(() => carriedTokensOf(previousReply, initialTokens), [previousReply, initialTokens]);
  const [kept] = useState(() => (surfaceId === null ? undefined : drafts?.get(surfaceId)));
  const [draft, setDraft] = useState<SurfaceDraft>(() => ({
    ...makeInitialDraft(initialUi, { ...initialTokens, ...carriedTokens }),
    ...kept?.unsent,
    ui: { ...initialUi, ...kept?.unsent.ui },
    tokens: kept ? keptTokensOf(kept, carriedTokens, initialTokens) : { ...initialTokens, ...carriedTokens },
  }));
  const prevRef = useRef({ id: surfaceId, ui: initialUi, tokens: initialTokens, carried: carriedTokens });

  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = { id: surfaceId, ui: initialUi, tokens: initialTokens, carried: carriedTokens };
    if (prev.id !== null && surfaceId !== null && prev.id === surfaceId) {
      setDraft((cur) => ({
        ...cur,
        ui: mergeDefaults(cur.ui, prev.ui, initialUi),
        tokens: mergeDefaults(cur.tokens, prev.tokens, initialTokens),
      }));
      return;
    }
    setDraft(makeInitialDraft(initialUi, { ...initialTokens, ...carriedTokens }));
  }, [surfaceId, initialUi, initialTokens, carriedTokens]);

  // What the draft's targets are on: at first the surface a kept one was written on, which the effect then moves on.
  const shownRef = useRef({ surface: kept?.surface ?? surface, data: kept?.data ?? data });
  useEffect(() => {
    const { surface: shown, data: shownData } = shownRef.current;
    shownRef.current = { surface, data };
    if (!shown || !surface || shown.id !== surface.id || (shown === surface && shownData === data)) return;
    const after = { surface, data };
    const moved = (d: SurfaceDraft) =>
      dropLostAnswers(detachLostPins(remapItemDrafts(d, { surface: shown, data: shownData }, after), after), after);
    setDraft((cur) => {
      const next = moved(cur);
      const sent = cur.sent && moved(cur.sent);
      return sent === cur.sent ? next : { ...next, sent };
    });
  }, [surface, data]);

  // In the commit itself: later, the surface could have closed and its draft would be put back.
  useLayoutEffect(() => {
    const on = shownRef.current;
    // `prevRef` has the defaults this draft was made with; a patch's newer ones aren't in it until the effect above ran.
    const { ui, tokens, carried } = prevRef.current;
    const unsent = unsentIn(draft, { ui, tokens: { ...tokens, ...carried } });
    if (on.surface?.id) drafts?.set(on.surface.id, { unsent, surface: on.surface, data: on.data });
  }, [drafts, draft]);
  // A reply leaves out what was detached, so that isn't sent.
  const markSent = useCallback(() => {
    setDraft((prev) => ({ ...prev, sent: { ...prev, sent: null, detached: [], detachedEdits: [] } }));
  }, []);

  const setUiKey = useCallback((path: readonly string[], value: JsonValue) => {
    if (path.length === 0) return;
    const op = { op: "replace", path: `/${path.join("/")}`, value } as const;
    setDraft((prev) => ({ ...prev, ui: applyJsonPatch(prev.ui, [op]) }));
  }, []);

  const runUiCall = useCallback((action: Extract<DslValue, { kind: "call" }>, scope: EvalScope) => {
    setDraft((prev) => ({ ...prev, ui: applyUiAction(prev.ui, action, scope) }));
  }, []);

  const togglePick = useCallback((optionId: string, multi: boolean) => {
    setDraft((prev) => {
      if (!multi) return { ...prev, picks: [optionId] };
      const has = prev.picks.includes(optionId);
      return { ...prev, picks: has ? prev.picks.filter((p) => p !== optionId) : [...prev.picks, optionId] };
    });
  }, []);

  const setPick = useCallback((optionId: string) => {
    setDraft((prev) => ({ ...prev, picks: [optionId] }));
  }, []);

  const setMixPart = useCallback((partName: string, optionId: string) => {
    setDraft((prev) => ({ ...prev, mix: { ...prev.mix, [partName]: optionId } }));
  }, []);

  const toggleCombined = useCallback(() => {
    setDraft((prev) => ({ ...prev, showCombined: !prev.showCombined }));
  }, []);

  const setScore = useCallback((choiceId: string, criterion: string, score: number | null) => {
    setDraft((prev) => {
      const { [choiceId]: row = {}, ...others } = prev.scores;
      const { [criterion]: _, ...rest } = row;
      const next = score === null ? rest : { ...rest, [criterion]: score };
      return { ...prev, scores: Object.keys(next).length > 0 ? { ...others, [choiceId]: next } : others };
    });
  }, []);

  const setEdit = useCallback((nodeId: string, before: string, after: string) => {
    setDraft((prev) => ({ ...prev, edits: { ...prev.edits, [nodeId]: { before, after } } }));
  }, []);

  const setComment = useCallback((nodeId: string, note: string) => {
    setDraft((prev) => {
      const next = { ...prev.comments };
      if (note.trim().length === 0) delete next[nodeId];
      else next[nodeId] = note;
      return { ...prev, comments: next };
    });
  }, []);

  const setActiveCommentTarget = useCallback((nodeId: string | null) => {
    setDraft((prev) => openNote(prev, nodeId === null ? null : { comment: nodeId }));
  }, []);

  const addPin = useCallback((target: string, x: number, y: number) => {
    setDraft((prev) => {
      const id = prev.pins.reduce((max, p) => Math.max(max, p.id), 0) + 1;
      return openNote({ ...prev, pins: [...prev.pins, { id, target, x, y, note: "" }] }, { pin: id });
    });
  }, []);

  const updatePin = useCallback((id: number, change: Partial<Pick<DraftPin, "x" | "y" | "note">>) => {
    setDraft((prev) => ({ ...prev, pins: prev.pins.map((p) => (p.id === id ? { ...p, ...change } : p)) }));
  }, []);

  const removePin = useCallback((id: number) => {
    setDraft((prev) => openNote({ ...prev, pins: prev.pins.filter((p) => p.id !== id) }, null));
  }, []);

  const setActivePin = useCallback((id: number | null) => {
    setDraft((prev) => openNote(prev, id === null ? null : { pin: id }));
  }, []);

  const discardDetached = useCallback((kind: "comment" | "edit", id: number) => {
    setDraft((prev) =>
      kind === "edit"
        ? { ...prev, detachedEdits: prev.detachedEdits.filter((e) => e.id !== id) }
        : { ...prev, detached: prev.detached.filter((e) => e.id !== id) },
    );
  }, []);

  const setToken = useCallback((name: string, value: string) => {
    setDraft((prev) => ({ ...prev, tokens: { ...prev.tokens, [name]: value } }));
  }, []);

  const resetTokens = useCallback(() => {
    setDraft((prev) => ({ ...prev, tokens: { ...initialTokens } }));
  }, [initialTokens]);

  const setMode = useCallback((mode: SurfaceMode) => {
    setDraft((prev) => ({ ...openNote(prev, null), mode: prev.mode === mode ? "interact" : mode }));
  }, []);

  const setNote = useCallback((note: string) => setDraft((prev) => ({ ...prev, note })), []);
  const setViewport = useCallback((viewport: ViewportPreset) => setDraft((prev) => ({ ...prev, viewport })), []);
  const setFrameTheme = useCallback(
    (frameTheme: FrameThemeOverride) => setDraft((prev) => ({ ...prev, frameTheme })),
    [],
  );
  const setRevView = useCallback((revView: RevisionView) => {
    setDraft((prev) => ({ ...prev, revView, showDiff: revView === "diff" }));
  }, []);
  const toggleDiff = useCallback(() => {
    setDraft((prev) => {
      const next: RevisionView = prev.revView === "diff" ? "current" : "diff";
      return { ...prev, revView: next, showDiff: next === "diff" };
    });
  }, []);

  return {
    draft,
    initialUi,
    initialTokens,
    carriedTokens,
    setUiKey,
    runUiCall,
    togglePick,
    setPick,
    setMixPart,
    toggleCombined,
    setScore,
    setEdit,
    setComment,
    setActiveCommentTarget,
    addPin,
    updatePin,
    removePin,
    setActivePin,
    discardDetached,
    setToken,
    resetTokens,
    setMode,
    setNote,
    setViewport,
    setFrameTheme,
    setRevView,
    toggleDiff,
    markSent,
  };
}
