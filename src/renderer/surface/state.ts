// Surface interaction state: pure reducers, reply builder, AST diff helper, and React hook for SurfaceRenderer.

import {
  applyUiAction,
  type DslNode,
  type DslValue,
  dslValueToJson,
  evalBoolExpr,
  extractInitialUi,
  extractTokens,
  type JsonObject,
  type JsonValue,
  resolveVarPath,
  type SurfaceReply,
} from "@moonvane/dsl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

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

export type SurfaceDraft = {
  ui: JsonObject;
  picks: string[];
  mix: Record<string, string>;
  showCombined: boolean;
  scores: Record<string, Record<string, number>>;
  edits: Record<string, { before: string; after: string }>;
  comments: Record<string, string>;
  tokens: Record<string, string>;
  mode: SurfaceMode;
  note: string;
  viewport: ViewportPreset;
  frameTheme: FrameThemeOverride;
  showDiff: boolean;
  revView: RevisionView;
  activeCommentTarget: string | null;
};

/** A value as the node shows it: a `$data` binding resolved against `data`, anything else as written. */
function shownValue(val: DslValue, data: JsonObject): JsonValue {
  if (val.kind === "var" && val.root === "data") return resolveVarPath({ data, ui: {} }, "data", val.path) ?? null;
  return dslValueToJson(val);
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
 * args and props with `$data` bindings resolved, whether a `when` shows, and the data of the `each` loops around it, so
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
    if (val) props[key] = shownValue(val, data);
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
    if (prev === undefined) {
      marks.set(print.id, "added");
      added += 1;
    } else if (prev.own !== print.own) {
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
  return (target) => {
    const id = target.split(":")[0] ?? target;
    const key = matchKey(id, previous.id);
    const was = id === previous.id ? previousRoot : before.get(key)?.subtree;
    if (was === undefined) return null;
    const now = id === previous.id ? currentRoot : after.get(key)?.subtree;
    if (now === undefined) return "removed";
    return was === now ? "unchanged" : "changed";
  };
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
    tokens: { ...tokens },
    mode: "interact",
    note: "",
    viewport: "fit",
    frameTheme: "auto",
    showDiff: false,
    revView: "current",
    activeCommentTarget: null,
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
  runUiCall: (action: Extract<DslValue, { kind: "call" }>) => void;
  togglePick: (optionId: string, multi: boolean) => void;
  setPick: (optionId: string) => void;
  setMixPart: (partName: string, optionId: string) => void;
  toggleCombined: () => void;
  setScore: (choiceId: string, criterion: string, score: number) => void;
  setEdit: (nodeId: string, before: string, after: string) => void;
  setComment: (nodeId: string, note: string) => void;
  setActiveCommentTarget: (nodeId: string | null) => void;
  setToken: (name: string, value: string) => void;
  resetTokens: () => void;
  setMode: (mode: SurfaceMode) => void;
  setNote: (note: string) => void;
  setViewport: (vp: ViewportPreset) => void;
  setFrameTheme: (theme: FrameThemeOverride) => void;
  setRevView: (view: RevisionView) => void;
  toggleDiff: () => void;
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
 * user's reply to the revision this one replaces, the draft starts with the token changes that still apply.
 */
export function useSurfaceState(surface: DslNode | null, previousReply: SurfaceReply | null = null): SurfaceStateApi {
  const surfaceId = surface?.id ?? null;
  const initialUi = useMemo(() => (surface ? extractInitialUi(surface) : {}), [surface]);
  const initialTokens = useMemo(() => (surface ? extractTokens(surface) : {}), [surface]);
  const carriedTokens = useMemo(() => carriedTokensOf(previousReply, initialTokens), [previousReply, initialTokens]);
  const [draft, setDraft] = useState<SurfaceDraft>(() =>
    makeInitialDraft(initialUi, { ...initialTokens, ...carriedTokens }),
  );
  const prevRef = useRef<{ id: string | null; ui: JsonObject; tokens: Record<string, string> }>({
    id: surfaceId,
    ui: initialUi,
    tokens: initialTokens,
  });

  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = { id: surfaceId, ui: initialUi, tokens: initialTokens };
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

  const setUiKey = useCallback((path: readonly string[], value: JsonValue) => {
    const key = path[0];
    if (!key) return;
    setDraft((prev) => ({ ...prev, ui: { ...prev.ui, [key]: value } }));
  }, []);

  const runUiCall = useCallback((action: Extract<DslValue, { kind: "call" }>) => {
    setDraft((prev) => ({ ...prev, ui: applyUiAction(prev.ui, action) }));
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

  const setScore = useCallback((choiceId: string, criterion: string, score: number) => {
    setDraft((prev) => ({
      ...prev,
      scores: { ...prev.scores, [choiceId]: { ...(prev.scores[choiceId] ?? {}), [criterion]: score } },
    }));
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
    setDraft((prev) => ({ ...prev, activeCommentTarget: nodeId }));
  }, []);

  const setToken = useCallback((name: string, value: string) => {
    setDraft((prev) => ({ ...prev, tokens: { ...prev.tokens, [name]: value } }));
  }, []);

  const resetTokens = useCallback(() => {
    setDraft((prev) => ({ ...prev, tokens: { ...initialTokens } }));
  }, [initialTokens]);

  const setMode = useCallback((mode: SurfaceMode) => {
    setDraft((prev) => ({ ...prev, mode: prev.mode === mode ? "interact" : mode, activeCommentTarget: null }));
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
    setToken,
    resetTokens,
    setMode,
    setNote,
    setViewport,
    setFrameTheme,
    setRevView,
    toggleDiff,
  };
}
