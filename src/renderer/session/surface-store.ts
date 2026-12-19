// AG-UI surface state store: tracks committed surfaces, RFC-6902 $data updates,
// and progressive DSL previews while `surface_open` tool arguments stream in.

import type { SurfaceCloseStatus, SurfaceSnapshotItem } from "@kladler/core";
import { applyJsonPatch, type JsonObject, type JsonPatchOp } from "@kladler/dsl";
import type { StreamChunk } from "@tanstack/ai";

export const SURFACE_EVENTS = {
  OPEN: "kladler.surface.open",
  PATCH: "kladler.surface.patch",
  CLOSE: "kladler.surface.close",
  SNAPSHOT: "kladler.surface.snapshot",
} as const;

export const STREAMING_TAB_ID = "__streaming__";

export type StreamingSurfacePreview = {
  toolCallId: string;
  dsl: string;
  data: JsonObject;
  surfaceId: string | null;
  title: string | null;
  slot: "stage" | "inline" | "pane";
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
  /** Open stage/pane surfaces (everything with slot !== "inline"). */
  stage: readonly SurfaceSnapshotItem[];
  /** Open inline surfaces rendered inside the chat flow (slot === "inline"). */
  inline: readonly SurfaceSnapshotItem[];
  /** Closed inline surfaces shown as collapsible answered pills in the chat flow, oldest first. */
  inlineHistory: readonly ClosedSurfaceRecord[];
  /** Currently selected stage surface id, `STREAMING_TAB_ID`, or null when none is open. */
  activeId: string | null;
  /** Live progressive DSL preview while a `surface_open` tool call is streaming its args. */
  streaming: StreamingSurfacePreview | null;
  /** Recent closed surfaces in this session, newest first. */
  history: readonly ClosedSurfaceRecord[];
  /** Number of open blocking surfaces waiting on the user. */
  waitingCount: number;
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

/** Whether a tool call name refers to Klådler's `surface_open` MCP tool. */
export function isSurfaceOpenToolName(name: string): boolean {
  return name === "surface_open" || name.endsWith("__surface_open");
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

function buildSnapshot(
  open: SurfaceSnapshotItem[],
  activeId: string | null,
  streaming: StreamingSurfacePreview | null,
  history: ClosedSurfaceRecord[],
): SurfaceStoreSnapshot {
  const ordered = sortSurfaces(open);
  const stage = ordered.filter((s) => s.summary.slot !== "inline");
  const inline = ordered.filter((s) => s.summary.slot === "inline");
  const hasStreamingStage = streaming !== null && streaming.slot !== "inline";
  let resolvedActive: string | null = null;
  if (activeId === STREAMING_TAB_ID && hasStreamingStage) resolvedActive = STREAMING_TAB_ID;
  else if (activeId && stage.some((s) => s.id === activeId)) resolvedActive = activeId;
  else resolvedActive = stage[0]?.id ?? (hasStreamingStage ? STREAMING_TAB_ID : null);
  const waitingCount = ordered.filter((s) => s.summary.wait).length;
  const inlineHistory = history.filter((h) => h.slot === "inline").reverse();
  return {
    open: ordered,
    stage,
    inline,
    inlineHistory,
    activeId: resolvedActive,
    streaming,
    history,
    waitingCount,
  };
}

/**
 * External store for one session's DSL surfaces, compatible with `useSyncExternalStore`.
 * Consumes AG-UI `StreamChunk`s directly (surface CUSTOM events, STATE_DELTA, and streaming TOOL_CALL_ARGS).
 */
export class SurfaceStore {
  private snap: SurfaceStoreSnapshot = buildSnapshot([], null, null, []);
  private listeners = new Set<() => void>();
  private streamingCalls = new Map<string, string>();

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): SurfaceStoreSnapshot => this.snap;

  /** Selects which open stage surface is displayed. */
  select(id: string | null): void {
    if (id === this.snap.activeId) return;
    this.commit([...this.snap.open], id, this.snap.streaming, [...this.snap.history]);
  }

  /** Clears all open surfaces, streaming previews, and history (e.g. on thread switch). */
  reset(): void {
    this.streamingCalls.clear();
    this.commit([], null, null, []);
  }

  /** Applies an AG-UI `StreamChunk`; returns true if the surface store state changed. */
  applyChunk(chunk: StreamChunk | Record<string, unknown>): boolean {
    if (!isObject(chunk) || typeof chunk.type !== "string") return false;
    if (chunk.type === "CUSTOM") return this.applyCustom(chunk);
    if (chunk.type === "STATE_DELTA") return this.applyStateDelta(chunk.delta);
    if (chunk.type === "STATE_SNAPSHOT") return this.applyStateSnapshot(chunk.snapshot);
    if (chunk.type === "TOOL_CALL_START") return this.applyToolStart(chunk);
    if (chunk.type === "TOOL_CALL_ARGS") return this.applyToolArgs(chunk);
    if (chunk.type === "TOOL_CALL_END" || chunk.type === "TOOL_CALL_RESULT") return this.applyToolEnd(chunk);
    return false;
  }

  private applyCustom(chunk: Record<string, unknown>): boolean {
    const name = chunk.name;
    const value = chunk.value;
    if (name === SURFACE_EVENTS.SNAPSHOT && isObject(value) && Array.isArray(value.surfaces)) {
      const valid = value.surfaces.filter(isSnapshotItem);
      this.commit(valid, this.snap.activeId, null, [...this.snap.history]);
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
    const wasViewingStreaming = this.snap.activeId === STREAMING_TAB_ID;
    const nextActive =
      item.summary.slot !== "inline" && (!this.snap.activeId || existing || wasViewingStreaming)
        ? item.id
        : this.snap.activeId;
    const matchesStreaming =
      this.snap.streaming !== null && (!this.snap.streaming.surfaceId || this.snap.streaming.surfaceId === item.id);
    if (matchesStreaming && this.snap.streaming) {
      this.streamingCalls.delete(this.snap.streaming.toolCallId);
    }
    const nextStreaming = matchesStreaming ? null : this.snap.streaming;
    this.commit(next, nextActive, nextStreaming, [...this.snap.history]);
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
    this.commit(next, this.snap.activeId, this.snap.streaming, [...this.snap.history]);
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
    this.commit(next, nextActive, this.snap.streaming, history);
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
    this.commit(next, this.snap.activeId, this.snap.streaming, [...this.snap.history]);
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
    this.commit(next, this.snap.activeId, this.snap.streaming, [...this.snap.history]);
    return true;
  }

  private applyToolStart(chunk: Record<string, unknown>): boolean {
    const id = typeof chunk.toolCallId === "string" ? chunk.toolCallId : "";
    const name = typeof chunk.toolCallName === "string" ? chunk.toolCallName : "";
    if (!id || !isSurfaceOpenToolName(name)) return false;
    this.streamingCalls.set(id, "");
    return false;
  }

  private applyToolArgs(chunk: Record<string, unknown>): boolean {
    const id = typeof chunk.toolCallId === "string" ? chunk.toolCallId : "";
    const delta = typeof chunk.delta === "string" ? chunk.delta : "";
    if (!id || !this.streamingCalls.has(id) || !delta) return false;
    const raw = (this.streamingCalls.get(id) ?? "") + delta;
    this.streamingCalls.set(id, raw);
    const dsl = extractPartialDslArg(raw);
    if (!dsl) return false;
    const data = extractPartialDataArg(raw);
    const header = extractStreamingHeader(dsl);
    this.commit([...this.snap.open], this.snap.activeId, { toolCallId: id, dsl, data, ...header }, [
      ...this.snap.history,
    ]);
    return true;
  }

  private applyToolEnd(chunk: Record<string, unknown>): boolean {
    const id = typeof chunk.toolCallId === "string" ? chunk.toolCallId : "";
    if (!id || !this.streamingCalls.has(id)) return false;
    this.streamingCalls.delete(id);
    if (this.snap.streaming?.toolCallId === id) {
      this.commit([...this.snap.open], this.snap.activeId, null, [...this.snap.history]);
      return true;
    }
    return false;
  }

  private commit(
    open: SurfaceSnapshotItem[],
    activeId: string | null,
    streaming: StreamingSurfacePreview | null,
    history: ClosedSurfaceRecord[],
  ): void {
    this.snap = buildSnapshot(open, activeId, streaming, history);
    for (const fn of this.listeners) fn();
  }
}
