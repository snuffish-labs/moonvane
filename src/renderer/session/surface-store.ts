// AG-UI surface state store: tracks committed surfaces, RFC-6902 $data updates,
// and progressive DSL previews while `surface_open` tool arguments stream in.

import type { SurfaceCloseStatus, SurfaceSnapshotItem } from "@moonvane/core";
import { applyJsonPatch, type JsonObject, type JsonPatchOp } from "@moonvane/dsl";
import type { StreamChunk } from "@tanstack/ai";
import type { KeptDraft } from "../surface/state.js";

export const SURFACE_EVENTS = {
  OPEN: "moonvane.surface.open",
  PATCH: "moonvane.surface.patch",
  CLOSE: "moonvane.surface.close",
  SNAPSHOT: "moonvane.surface.snapshot",
} as const;

export const STREAMING_TAB_ID = "__streaming__";

export type StreamingSurfacePreview = {
  toolCallId: string;
  dsl: string;
  data: JsonObject;
  surfaceId: string | null;
  title: string | null;
  slot: "stage" | "inline" | "pane";
  /** True after TOOL_CALL_END while waiting for the MCP tool to emit `moonvane.surface.open`. */
  committing: boolean;
};

export type ClosedSurfaceRecord = {
  id: string;
  title: string;
  slot: "stage" | "inline" | "pane";
  status: SurfaceCloseStatus;
  picks: string[];
  action?: string;
  surface: SurfaceSnapshotItem["surface"];
  data: JsonObject;
  closedAt: number;
};

export type SurfaceStoreSnapshot = {
  /** All currently open surfaces, ordered by confidence (low -> medium -> unmarked -> high) then oldest first. */
  open: readonly SurfaceSnapshotItem[];
  /** Open primary stage surfaces (non-inline, not pinned). */
  stage: readonly SurfaceSnapshotItem[];
  /** Open pinned surfaces (`slot === "pane"` by default, plus user-pinned stage surfaces). */
  pinned: readonly SurfaceSnapshotItem[];
  /** Currently selected pinned surface id when one or more pinned surfaces are open. */
  activePinnedId: string | null;
  /** Set of currently open surface ids docked in the pinned pane. */
  pinnedIds: ReadonlySet<string>;
  /** Open inline surfaces rendered inside the chat flow (slot === "inline"). */
  inline: readonly SurfaceSnapshotItem[];
  /** Closed inline surfaces shown as collapsible answered pills in the chat flow, oldest first. */
  inlineHistory: readonly ClosedSurfaceRecord[];
  /** Currently selected stage surface id, `STREAMING_TAB_ID`, or null when none is open. */
  activeId: string | null;
  /** Live progressive DSL preview while a `surface_open` tool call is streaming or committing. */
  streaming: StreamingSurfacePreview | null;
  /** Surface ids currently receiving an in-flight `surface_patch` tool call. */
  patchingIds: ReadonlySet<string>;
  /** Surface ids currently running a live `emit(...)` action turn (`surfaceId -> actionName`). */
  pendingActions: ReadonlyMap<string, string>;
  /** Recent closed surfaces in this session, newest first. */
  history: readonly ClosedSurfaceRecord[];
  /** Number of open blocking surfaces waiting on the user. */
  waitingCount: number;
  /** Those of them that Claude itself waits for, not a subagent. */
  waitingOwn: readonly string[];
  /** Which those are, by id. */
  waiting: readonly string[];
};

const CONFIDENCE_RANK: Record<string, number> = { low: 0, medium: 1, high: 3 };
const MAX_HISTORY = 24;

function confidenceRank(item: SurfaceSnapshotItem): number {
  const c = item.summary.confidence;
  return c ? (CONFIDENCE_RANK[c] ?? 2) : 2;
}

export function sortSurfaces(items: readonly SurfaceSnapshotItem[]): SurfaceSnapshotItem[] {
  return [...items].sort((a, b) => confidenceRank(a) - confidenceRank(b) || a.openedAt - b.openedAt);
}

/** Whether a tool call name refers to MoonVane's `surface_open` MCP tool. */
export function isSurfaceOpenToolName(name: string): boolean {
  return name === "surface_open" || name.endsWith("__surface_open");
}

/** Whether a tool call name refers to MoonVane's `surface_patch` MCP tool. */
export function isSurfacePatchToolName(name: string): boolean {
  return name === "surface_patch" || name.endsWith("__surface_patch");
}

/** Extracts the target surface id from a partial `patch "<id>"` DSL block. */
export function extractStreamingPatchTarget(dsl: string): string | null {
  const header = dsl.split("{", 1)[0] ?? "";
  const match = /\bpatch\s+"([^"]+)"/.exec(header);
  return match?.[1] ?? null;
}

function decodeEscape(raw: string, pos: number): { char: string; next: number } | null {
  if (pos >= raw.length) return null;
  const ch = raw[pos];
  if (ch === "n") return { char: "\n", next: pos + 1 };
  if (ch === "r") return { char: "\r", next: pos + 1 };
  if (ch === "t") return { char: "\t", next: pos + 1 };
  if (ch === '"' || ch === "\\" || ch === "/") return { char: ch, next: pos + 1 };
  if (ch === "u") {
    const hex = raw.slice(pos + 1, pos + 5);
    if (hex.length < 4 || !/^[0-9a-fA-F]{4}$/.test(hex)) return null;
    return { char: String.fromCodePoint(Number.parseInt(hex, 16)), next: pos + 5 };
  }
  return { char: ch ?? "", next: pos + 1 };
}

/**
 * Extracts a partial string value for `"dsl"` from a streaming (possibly incomplete) JSON object.
 * Returns null until `"dsl": "` has started arriving.
 */
export function extractPartialDslArg(rawJson: string): string | null {
  const match = /"dsl"\s*:\s*"/.exec(rawJson);
  if (!match) return null;
  let i = match.index + match[0].length;
  let out = "";
  while (i < rawJson.length) {
    const ch = rawJson[i];
    if (ch === '"') return out;
    if (ch === "\\") {
      const decoded = decodeEscape(rawJson, i + 1);
      if (!decoded) return out;
      out += decoded.char;
      i = decoded.next;
      continue;
    }
    out += ch ?? "";
    i += 1;
  }
  return out;
}

type JsonScanState = { inStr: boolean; escaped: boolean };

function advanceJsonString(state: JsonScanState, ch: string | undefined): boolean {
  if (!state.inStr) {
    if (ch === '"') {
      state.inStr = true;
      return true;
    }
    return false;
  }
  if (state.escaped) state.escaped = false;
  else if (ch === "\\") state.escaped = true;
  else if (ch === '"') state.inStr = false;
  return true;
}

function scanJsonObjectSlice(rawJson: string, start: number): { slice: string; closed: boolean } {
  const str: JsonScanState = { inStr: false, escaped: false };
  let depth = 0;
  for (let i = start; i < rawJson.length; i += 1) {
    const ch = rawJson[i];
    if (advanceJsonString(str, ch)) continue;
    if (ch === "{" || ch === "[") depth += 1;
    else if (ch === "}" || ch === "]") {
      depth -= 1;
      if (depth === 0) return { slice: rawJson.slice(start, i + 1), closed: true };
    }
  }
  return { slice: rawJson.slice(start), closed: false };
}

function lastTopLevelBoundary(fragment: string): number {
  const str: JsonScanState = { inStr: false, escaped: false };
  let depth = 0;
  let lastValidEnd = 0;
  for (let i = 0; i < fragment.length; i += 1) {
    const ch = fragment[i];
    if (advanceJsonString(str, ch)) continue;
    if (ch === "{" || ch === "[") depth += 1;
    else if (ch === "}" || ch === "]") {
      depth -= 1;
      if (depth >= 1) lastValidEnd = i + 1;
    } else if (ch === "," && depth === 1) {
      lastValidEnd = i;
    }
  }
  return lastValidEnd;
}

function repairPartialJsonObject(fragment: string): JsonObject {
  const end = lastTopLevelBoundary(fragment);
  if (end <= 1) return {};
  try {
    const parsed: unknown = JSON.parse(`${fragment.slice(0, end)}}`);
    return isObject(parsed) ? (parsed as JsonObject) : {};
  } catch {
    return {};
  }
}

/** Best-effort extraction of `"data": { ... }` from streaming (possibly incomplete) `surface_open` JSON args. */
export function extractPartialDataArg(rawJson: string): JsonObject {
  const match = /"data"\s*:\s*\{/.exec(rawJson);
  if (!match) return {};
  const start = match.index + match[0].length - 1;
  const { slice, closed } = scanJsonObjectSlice(rawJson, start);
  if (closed) {
    try {
      const parsed: unknown = JSON.parse(slice);
      return isObject(parsed) ? (parsed as JsonObject) : {};
    } catch {
      return {};
    }
  }
  return repairPartialJsonObject(slice);
}

/** Extracts surface id, title, and slot from a partial DSL `surface "..."` header line. */
export function extractStreamingHeader(dsl: string): {
  surfaceId: string | null;
  title: string | null;
  slot: "stage" | "inline" | "pane";
} {
  const header = dsl.split("{", 1)[0] ?? "";
  const idMatch = /\bsurface\s+"([^"]+)"/.exec(header);
  const titleMatch = /\btitle\s*=\s*"([^"]+)"/.exec(header);
  const slotMatch = /\bslot\s*=\s*"?(inline|stage|pane)"?/.exec(header);
  const slot = slotMatch?.[1] === "inline" || slotMatch?.[1] === "pane" ? slotMatch[1] : "stage";
  return {
    surfaceId: idMatch?.[1] ?? null,
    title: titleMatch?.[1] ?? null,
    slot,
  };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isSnapshotItem(v: unknown): v is SurfaceSnapshotItem {
  return isObject(v) && typeof v.id === "string" && isObject(v.surface) && isObject(v.summary);
}

function isSurfacePinned(
  item: SurfaceSnapshotItem,
  userPinned: ReadonlySet<string>,
  userUnpinned: ReadonlySet<string>,
): boolean {
  if (item.summary.slot === "inline") return false;
  if (userPinned.has(item.id)) return true;
  if (userUnpinned.has(item.id)) return false;
  return item.summary.slot === "pane";
}

function partitionOpenSurfaces(
  ordered: readonly SurfaceSnapshotItem[],
  userPinned: ReadonlySet<string>,
  userUnpinned: ReadonlySet<string>,
) {
  const inline: SurfaceSnapshotItem[] = [];
  const pinned: SurfaceSnapshotItem[] = [];
  const stage: SurfaceSnapshotItem[] = [];
  const pinnedIds = new Set<string>();
  for (const s of ordered) {
    if (s.summary.slot === "inline") {
      inline.push(s);
    } else if (isSurfacePinned(s, userPinned, userUnpinned)) {
      pinned.push(s);
      pinnedIds.add(s.id);
    } else {
      stage.push(s);
    }
  }
  return { inline, pinned, stage, pinnedIds };
}

function buildSnapshot(
  open: SurfaceSnapshotItem[],
  activeId: string | null,
  activePinnedId: string | null,
  streaming: StreamingSurfacePreview | null,
  patchingIds: ReadonlySet<string>,
  pendingActions: ReadonlyMap<string, string>,
  userPinned: ReadonlySet<string>,
  userUnpinned: ReadonlySet<string>,
  history: ClosedSurfaceRecord[],
): SurfaceStoreSnapshot {
  const ordered = sortSurfaces(open);
  const { inline, pinned, stage, pinnedIds } = partitionOpenSurfaces(ordered, userPinned, userUnpinned);
  const waiting = ordered.filter((s) => s.summary.wait).map((s) => s.id);
  const hasStreamingStage = streaming !== null && streaming.slot !== "inline";
  const resolvedActive =
    activeId === STREAMING_TAB_ID && hasStreamingStage
      ? STREAMING_TAB_ID
      : activeId && stage.some((s) => s.id === activeId)
        ? activeId
        : (stage[0]?.id ?? (hasStreamingStage ? STREAMING_TAB_ID : null));
  const resolvedPinned =
    activePinnedId && pinned.some((s) => s.id === activePinnedId) ? activePinnedId : (pinned[0]?.id ?? null);
  return {
    open: ordered,
    stage,
    pinned,
    activePinnedId: resolvedPinned,
    pinnedIds,
    inline,
    inlineHistory: history.filter((h) => h.slot === "inline").reverse(),
    activeId: resolvedActive,
    streaming,
    patchingIds,
    pendingActions,
    history,
    waitingCount: waiting.length,
    waitingOwn: ordered.filter((s) => s.summary.wait && s.asker.kind === "main").map((s) => s.id),
    waiting,
  };
}

export type SurfaceStoreOptions = {
  /** Minimum interval (ms) between consecutive `TOOL_CALL_ARGS` preview commits; 0 commits every delta immediately. */
  streamCoalesceMs?: number;
};

type PatchingCall = { raw: string; targetId: string | null };

function extractFinalInputDsl(
  chunk: Record<string, unknown>,
  fallbackRaw: string,
): { dsl: string | null; data: JsonObject } {
  const input = isObject(chunk.input) ? chunk.input : null;
  if (input && typeof input.dsl === "string") {
    return { dsl: input.dsl, data: isObject(input.data) ? (input.data as JsonObject) : {} };
  }
  return { dsl: extractPartialDslArg(fallbackRaw), data: extractPartialDataArg(fallbackRaw) };
}

/**
 * External store for one session's DSL surfaces, compatible with `useSyncExternalStore`.
 * Consumes AG-UI `StreamChunk`s directly (surface CUSTOM events, STATE_DELTA, and streaming TOOL_CALL_ARGS).
 */
export class SurfaceStore {
  /** What the user wrote, picked and set on each open surface and hasn't sent, by its id: the stage shows one surface at a time. */
  readonly drafts = new Map<string, KeptDraft>();
  private snap: SurfaceStoreSnapshot = buildSnapshot(
    [],
    null,
    null,
    null,
    new Set(),
    new Map(),
    new Set(),
    new Set(),
    [],
  );
  private listeners = new Set<() => void>();
  private streamingCalls = new Map<string, string>();
  private patchingCalls = new Map<string, PatchingCall>();
  private pendingActionMap = new Map<string, string>();
  private userPinnedIds = new Set<string>();
  private userUnpinnedIds = new Set<string>();
  private coalesceMs: number;
  private pendingStreaming: StreamingSurfacePreview | null = null;
  private coalesceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(opts: SurfaceStoreOptions = {}) {
    this.coalesceMs = opts.streamCoalesceMs ?? 0;
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): SurfaceStoreSnapshot => this.snap;

  /** Marks a live `emit(...)` action in flight for `id` until a patch/open/close/run-end clears it. */
  markActionPending(id: string, action: string): void {
    if (!id || !action) return;
    this.pendingActionMap.set(id, action);
    this.commit(
      [...this.snap.open],
      this.snap.activeId,
      this.snap.activePinnedId,
      this.snap.streaming,
      this.snap.patchingIds,
      [...this.snap.history],
    );
  }

  /** Clears pending live action indicators for `id` (or all surfaces when omitted). */
  clearPendingActions(id?: string): void {
    const changed = id ? this.pendingActionMap.delete(id) : this.pendingActionMap.size > 0;
    if (!id) this.pendingActionMap.clear();
    if (!changed) return;
    this.commit(
      [...this.snap.open],
      this.snap.activeId,
      this.snap.activePinnedId,
      this.snap.streaming,
      this.snap.patchingIds,
      [...this.snap.history],
    );
  }

  /** Selects which open stage (or pinned) surface is focused. */
  select(id: string | null): void {
    if (id && this.snap.pinnedIds.has(id)) {
      this.selectPinned(id);
      return;
    }
    if (id === this.snap.activeId) return;
    this.commit([...this.snap.open], id, this.snap.activePinnedId, this.snap.streaming, this.snap.patchingIds, [
      ...this.snap.history,
    ]);
  }

  /** Selects which open pinned dock surface is focused. */
  selectPinned(id: string | null): void {
    if (id === this.snap.activePinnedId) return;
    this.commit([...this.snap.open], this.snap.activeId, id, this.snap.streaming, this.snap.patchingIds, [
      ...this.snap.history,
    ]);
  }

  /** Pins an open non-inline surface into the persistent pinned dock. */
  pin(id: string): void {
    const item = this.snap.open.find((s) => s.id === id);
    if (!item || item.summary.slot === "inline") return;
    this.userUnpinnedIds.delete(id);
    this.userPinnedIds.add(id);
    const nextActive = this.snap.activeId === id ? null : this.snap.activeId;
    this.commit([...this.snap.open], nextActive, id, this.snap.streaming, this.snap.patchingIds, [
      ...this.snap.history,
    ]);
  }

  /** Unpins a docked surface back into the primary stage tabs. */
  unpin(id: string): void {
    const item = this.snap.open.find((s) => s.id === id);
    if (!item || item.summary.slot === "inline") return;
    this.userPinnedIds.delete(id);
    this.userUnpinnedIds.add(id);
    const nextPinned = this.snap.activePinnedId === id ? null : this.snap.activePinnedId;
    this.commit([...this.snap.open], id, nextPinned, this.snap.streaming, this.snap.patchingIds, [
      ...this.snap.history,
    ]);
  }

  /** Clears all open surfaces, streaming previews, and history (e.g. on thread switch). */
  reset(): void {
    this.clearCoalesceTimer();
    this.streamingCalls.clear();
    this.patchingCalls.clear();
    this.pendingActionMap.clear();
    this.userPinnedIds.clear();
    this.userUnpinnedIds.clear();
    this.commit([], null, null, null, new Set(), []);
  }

  /** Applies an AG-UI `StreamChunk`; returns true if the surface store state changed. */
  applyChunk(chunk: StreamChunk | Record<string, unknown>): boolean {
    if (!isObject(chunk) || typeof chunk.type !== "string") return false;
    if (chunk.type === "CUSTOM") return this.applyCustom(chunk);
    if (chunk.type === "STATE_DELTA") return this.applyStateDelta(chunk.delta);
    if (chunk.type === "STATE_SNAPSHOT") return this.applyStateSnapshot(chunk.snapshot);
    if (chunk.type === "TOOL_CALL_START") return this.applyToolStart(chunk);
    if (chunk.type === "TOOL_CALL_ARGS") return this.applyToolArgs(chunk);
    if (chunk.type === "TOOL_CALL_END") return this.applyToolEnd(chunk);
    if (chunk.type === "TOOL_CALL_RESULT") return this.applyToolResult(chunk);
    if (chunk.type === "RUN_FINISHED" || chunk.type === "RUN_ERROR") return this.clearInFlight();
    return false;
  }

  private clearCoalesceTimer(): void {
    if (this.coalesceTimer !== null) {
      clearTimeout(this.coalesceTimer);
      this.coalesceTimer = null;
    }
    this.pendingStreaming = null;
  }

  private buildPatchingIds(): Set<string> {
    const ids = new Set<string>();
    for (const entry of this.patchingCalls.values()) {
      if (entry.targetId) ids.add(entry.targetId);
    }
    return ids;
  }

  private clearPatchingForTarget(targetId: string): void {
    for (const [callId, entry] of this.patchingCalls) {
      if (entry.targetId === targetId) this.patchingCalls.delete(callId);
    }
  }

  private applyCustom(chunk: Record<string, unknown>): boolean {
    const name = chunk.name;
    const value = chunk.value;
    if (name === SURFACE_EVENTS.SNAPSHOT && isObject(value) && Array.isArray(value.surfaces)) {
      this.clearCoalesceTimer();
      const valid = value.surfaces.filter(isSnapshotItem);
      const waits = valid.some((s) => s.summary.wait);
      const newestFirst = valid.filter((s) => s.summary.slot === "stage").sort((a, b) => b.openedAt - a.openedAt);
      const newest = newestFirst.find((s) => s.asker.kind === "main") ?? newestFirst[0];
      this.commit(
        valid,
        this.snap.activeId ?? (waits ? null : (newest?.id ?? null)),
        this.snap.activePinnedId,
        null,
        this.buildPatchingIds(),
        [...this.snap.history],
      );
      return true;
    }
    if (name === SURFACE_EVENTS.OPEN && isSnapshotItem(value)) {
      return this.applyOpen(value);
    }
    if (name === SURFACE_EVENTS.PATCH && isObject(value) && typeof value.id === "string") {
      return this.applyPatch(value);
    }
    if (name === SURFACE_EVENTS.CLOSE && isObject(value) && typeof value.id === "string") {
      return this.applyClose(value);
    }
    return false;
  }

  private applyOpen(item: SurfaceSnapshotItem): boolean {
    const existing = this.snap.open.some((s) => s.id === item.id);
    const next = existing ? this.snap.open.map((s) => (s.id === item.id ? item : s)) : [...this.snap.open, item];
    const pinned = isSurfacePinned(item, this.userPinnedIds, this.userUnpinnedIds);
    const wasViewingStreaming = this.snap.activeId === STREAMING_TAB_ID;
    const active = this.snap.open.find((s) => s.id === this.snap.activeId);
    // Claude's newest answer comes forward, but not over a question the user may be answering. A subagent works on
    // the side, so its surface waits in its tab.
    const isNewAnswer = item.asker.kind === "main" && !active?.summary.wait;
    const nextActive =
      !pinned &&
      item.summary.slot !== "inline" &&
      (!this.snap.activeId || existing || wasViewingStreaming || item.summary.wait || isNewAnswer)
        ? item.id
        : this.snap.activeId;
    const nextPinned = pinned ? item.id : this.snap.activePinnedId;
    const matchesStreaming =
      this.snap.streaming !== null && (!this.snap.streaming.surfaceId || this.snap.streaming.surfaceId === item.id);
    if (matchesStreaming && this.snap.streaming) {
      this.clearCoalesceTimer();
      this.streamingCalls.delete(this.snap.streaming.toolCallId);
    }
    const nextStreaming = matchesStreaming ? null : this.snap.streaming;
    this.pendingActionMap.delete(item.id);
    this.commit(next, nextActive, nextPinned, nextStreaming, this.buildPatchingIds(), [...this.snap.history]);
    return true;
  }

  private applyPatch(value: Record<string, unknown>): boolean {
    const id = value.id as string;
    const idx = this.snap.open.findIndex((s) => s.id === id);
    if (idx < 0) return false;
    const cur = this.snap.open[idx];
    if (!cur || !isObject(value.surface) || !isObject(value.summary)) return false;
    const updated: SurfaceSnapshotItem = {
      ...cur,
      rev: typeof value.rev === "number" ? value.rev : cur.rev + 1,
      surface: value.surface as SurfaceSnapshotItem["surface"],
      summary: value.summary as SurfaceSnapshotItem["summary"],
      data: isObject(value.data) ? (value.data as JsonObject) : cur.data,
    };
    const next = this.snap.open.slice();
    next[idx] = updated;
    this.clearPatchingForTarget(id);
    this.pendingActionMap.delete(id);
    this.commit(next, this.snap.activeId, this.snap.activePinnedId, this.snap.streaming, this.buildPatchingIds(), [
      ...this.snap.history,
    ]);
    return true;
  }

  private applyClose(value: Record<string, unknown>): boolean {
    const id = value.id as string;
    const closing = this.snap.open.find((s) => s.id === id);
    if (!closing) return false;
    const next = this.snap.open.filter((s) => s.id !== id);
    const status: SurfaceCloseStatus =
      value.status === "sent" || value.status === "superseded" || value.status === "cancelled"
        ? value.status
        : "cancelled";
    const picks = Array.isArray(value.picks) ? value.picks.filter((p): p is string => typeof p === "string") : [];
    const record: ClosedSurfaceRecord = {
      id,
      title: closing.summary.title || id,
      slot: closing.summary.slot,
      status,
      picks,
      ...(typeof value.action === "string" ? { action: value.action } : {}),
      surface: closing.surface,
      data: closing.data,
      closedAt: Date.now(),
    };
    const history = [record, ...this.snap.history].slice(0, MAX_HISTORY);
    const nextActive = this.snap.activeId === id ? null : this.snap.activeId;
    const nextPinned = this.snap.activePinnedId === id ? null : this.snap.activePinnedId;
    this.userPinnedIds.delete(id);
    this.userUnpinnedIds.delete(id);
    this.clearPatchingForTarget(id);
    this.pendingActionMap.delete(id);
    this.commit(next, nextActive, nextPinned, this.snap.streaming, this.buildPatchingIds(), history);
    return true;
  }

  private applyStateDelta(delta: unknown): boolean {
    if (!Array.isArray(delta) || delta.length === 0 || this.snap.open.length === 0) return false;
    const ops = delta as JsonPatchOp[];
    const root: Record<string, unknown> = {};
    for (const s of this.snap.open) root[s.id] = s.data;
    const patched = applyJsonPatch({ surfaces: root } as JsonObject, ops);
    const nextSurfaces = isObject(patched.surfaces) ? patched.surfaces : null;
    if (!nextSurfaces) return false;
    let changed = false;
    const next = this.snap.open.map((s) => {
      const nextData = nextSurfaces[s.id];
      if (isObject(nextData) && nextData !== s.data) {
        changed = true;
        return { ...s, data: nextData as JsonObject };
      }
      return s;
    });
    if (!changed) return false;
    this.commit(next, this.snap.activeId, this.snap.activePinnedId, this.snap.streaming, this.snap.patchingIds, [
      ...this.snap.history,
    ]);
    return true;
  }

  private applyStateSnapshot(snapshot: unknown): boolean {
    if (!isObject(snapshot) || !isObject(snapshot.surfaces) || this.snap.open.length === 0) return false;
    const map = snapshot.surfaces;
    let changed = false;
    const next = this.snap.open.map((s) => {
      const nextData = map[s.id];
      if (isObject(nextData)) {
        changed = true;
        return { ...s, data: nextData as JsonObject };
      }
      return s;
    });
    if (!changed) return false;
    this.commit(next, this.snap.activeId, this.snap.activePinnedId, this.snap.streaming, this.snap.patchingIds, [
      ...this.snap.history,
    ]);
    return true;
  }

  private applyToolStart(chunk: Record<string, unknown>): boolean {
    const id = typeof chunk.toolCallId === "string" ? chunk.toolCallId : "";
    const name = typeof chunk.toolCallName === "string" ? chunk.toolCallName : "";
    if (!id) return false;
    if (isSurfaceOpenToolName(name)) this.streamingCalls.set(id, "");
    else if (isSurfacePatchToolName(name)) this.patchingCalls.set(id, { raw: "", targetId: null });
    return false;
  }

  private scheduleStreamingPreview(preview: StreamingSurfacePreview): boolean {
    const isFirstForCall = this.snap.streaming?.toolCallId !== preview.toolCallId;
    if (this.coalesceMs <= 0 || isFirstForCall) {
      this.clearCoalesceTimer();
      this.commit([...this.snap.open], this.snap.activeId, this.snap.activePinnedId, preview, this.snap.patchingIds, [
        ...this.snap.history,
      ]);
      return true;
    }
    this.pendingStreaming = preview;
    if (this.coalesceTimer === null) {
      this.coalesceTimer = setTimeout(() => {
        const latest = this.pendingStreaming;
        this.coalesceTimer = null;
        this.pendingStreaming = null;
        if (!latest || !this.streamingCalls.has(latest.toolCallId)) return;
        this.commit([...this.snap.open], this.snap.activeId, this.snap.activePinnedId, latest, this.snap.patchingIds, [
          ...this.snap.history,
        ]);
      }, this.coalesceMs);
    }
    return false;
  }

  private applyPatchArgs(id: string, delta: string): boolean {
    const entry = this.patchingCalls.get(id);
    if (!entry) return false;
    entry.raw += delta;
    if (entry.targetId) return false;
    const partialDsl = extractPartialDslArg(entry.raw);
    const targetId = partialDsl ? extractStreamingPatchTarget(partialDsl) : null;
    if (!targetId) return false;
    entry.targetId = targetId;
    this.commit(
      [...this.snap.open],
      this.snap.activeId,
      this.snap.activePinnedId,
      this.snap.streaming,
      this.buildPatchingIds(),
      [...this.snap.history],
    );
    return true;
  }

  private applyToolArgs(chunk: Record<string, unknown>): boolean {
    const id = typeof chunk.toolCallId === "string" ? chunk.toolCallId : "";
    const delta = typeof chunk.delta === "string" ? chunk.delta : "";
    if (!id || !delta) return false;
    if (this.patchingCalls.has(id)) return this.applyPatchArgs(id, delta);
    if (!this.streamingCalls.has(id)) return false;
    const raw = (this.streamingCalls.get(id) ?? "") + delta;
    this.streamingCalls.set(id, raw);
    const dsl = extractPartialDslArg(raw);
    if (!dsl) return false;
    const data = extractPartialDataArg(raw);
    const header = extractStreamingHeader(dsl);
    return this.scheduleStreamingPreview({ toolCallId: id, dsl, data, ...header, committing: false });
  }

  private applyToolEnd(chunk: Record<string, unknown>): boolean {
    const id = typeof chunk.toolCallId === "string" ? chunk.toolCallId : "";
    if (!id) return false;
    const patchEntry = this.patchingCalls.get(id);
    if (patchEntry) {
      if (!patchEntry.targetId) {
        const { dsl } = extractFinalInputDsl(chunk, patchEntry.raw);
        patchEntry.targetId = dsl ? extractStreamingPatchTarget(dsl) : null;
        if (patchEntry.targetId) {
          this.commit(
            [...this.snap.open],
            this.snap.activeId,
            this.snap.activePinnedId,
            this.snap.streaming,
            this.buildPatchingIds(),
            [...this.snap.history],
          );
          return true;
        }
      }
      return false;
    }
    if (!this.streamingCalls.has(id)) return false;
    this.clearCoalesceTimer();
    const { dsl, data } = extractFinalInputDsl(chunk, this.streamingCalls.get(id) ?? "");
    if (!dsl) return false;
    const header = extractStreamingHeader(dsl);
    const preview: StreamingSurfacePreview = { toolCallId: id, dsl, data, ...header, committing: true };
    this.commit([...this.snap.open], this.snap.activeId, this.snap.activePinnedId, preview, this.snap.patchingIds, [
      ...this.snap.history,
    ]);
    return true;
  }

  private applyToolResult(chunk: Record<string, unknown>): boolean {
    const id = typeof chunk.toolCallId === "string" ? chunk.toolCallId : "";
    if (!id) return false;
    let changed = false;
    if (this.patchingCalls.delete(id)) changed = true;
    if (this.streamingCalls.delete(id) && this.snap.streaming?.toolCallId === id) {
      this.clearCoalesceTimer();
      changed = true;
    }
    if (!changed) return false;
    const nextStreaming = this.snap.streaming?.toolCallId === id ? null : this.snap.streaming;
    this.commit(
      [...this.snap.open],
      this.snap.activeId,
      this.snap.activePinnedId,
      nextStreaming,
      this.buildPatchingIds(),
      [...this.snap.history],
    );
    return true;
  }

  private clearInFlight(): boolean {
    const hadState =
      this.snap.streaming !== null ||
      this.snap.patchingIds.size > 0 ||
      this.pendingActionMap.size > 0 ||
      this.streamingCalls.size > 0 ||
      this.patchingCalls.size > 0;
    this.clearCoalesceTimer();
    this.streamingCalls.clear();
    this.patchingCalls.clear();
    this.pendingActionMap.clear();
    if (!hadState) return false;
    this.commit([...this.snap.open], this.snap.activeId, this.snap.activePinnedId, null, new Set(), [
      ...this.snap.history,
    ]);
    return true;
  }

  private commit(
    open: SurfaceSnapshotItem[],
    activeId: string | null,
    activePinnedId: string | null,
    streaming: StreamingSurfacePreview | null,
    patchingIds: ReadonlySet<string>,
    history: ClosedSurfaceRecord[],
  ): void {
    this.snap = buildSnapshot(
      open,
      activeId,
      activePinnedId,
      streaming,
      patchingIds,
      new Map(this.pendingActionMap),
      this.userPinnedIds,
      this.userUnpinnedIds,
      history,
    );
    for (const id of this.drafts.keys()) if (!open.some((s) => s.id === id)) this.drafts.delete(id);
    for (const fn of this.listeners) fn();
  }
}
