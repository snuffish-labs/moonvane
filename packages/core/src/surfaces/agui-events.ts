// AG-UI StreamChunk constructors and type guards for MoonVane DSL surfaces.

import type { DslNode, JsonObject, JsonPatchOp, SurfaceReply, SurfaceSummary } from "@moonvane/dsl";
import type { StreamChunk } from "@tanstack/ai";
import type { PendingAsker } from "../session/pending-work.js";

export const SURFACE_EVENT = {
  OPEN: "moonvane.surface.open",
  PATCH: "moonvane.surface.patch",
  CLOSE: "moonvane.surface.close",
  SNAPSHOT: "moonvane.surface.snapshot",
} as const;

export type SurfaceCloseStatus = "sent" | "superseded" | "cancelled";

export type SurfaceSnapshotItem = {
  id: string;
  rev: number;
  surface: DslNode;
  previousSurface?: DslNode;
  /** The `$data` `previousSurface` last showed, so Previous and Diff show and compare what that revision showed. */
  previousData?: JsonObject;
  /** The user's last reply to the surface this one replaces, so a revision can show what it was asked to address. */
  previousReply?: SurfaceReply;
  summary: SurfaceSummary;
  data: JsonObject;
  asker: PendingAsker;
  openedAt: number;
};

export type SurfaceOpenPayload = SurfaceSnapshotItem;

export type SurfacePatchPayload = {
  id: string;
  rev: number;
  surface: DslNode;
  summary: SurfaceSummary;
  data: JsonObject;
};

export type SurfaceClosePayload = {
  id: string;
  status: SurfaceCloseStatus;
  picks: string[];
  action?: string;
};

export type SurfaceSnapshotPayload = {
  surfaces: SurfaceSnapshotItem[];
};

export type SurfaceCustomChunk =
  | { type: "CUSTOM"; name: typeof SURFACE_EVENT.OPEN; value: SurfaceOpenPayload; timestamp: number }
  | { type: "CUSTOM"; name: typeof SURFACE_EVENT.PATCH; value: SurfacePatchPayload; timestamp: number }
  | { type: "CUSTOM"; name: typeof SURFACE_EVENT.CLOSE; value: SurfaceClosePayload; timestamp: number }
  | { type: "CUSTOM"; name: typeof SURFACE_EVENT.SNAPSHOT; value: SurfaceSnapshotPayload; timestamp: number };

export function surfaceOpenChunk(value: SurfaceOpenPayload, timestamp = Date.now()): StreamChunk {
  return { type: "CUSTOM", name: SURFACE_EVENT.OPEN, value, timestamp } as StreamChunk;
}

export function surfacePatchChunk(value: SurfacePatchPayload, timestamp = Date.now()): StreamChunk {
  return { type: "CUSTOM", name: SURFACE_EVENT.PATCH, value, timestamp } as StreamChunk;
}

export function surfaceCloseChunk(value: SurfaceClosePayload, timestamp = Date.now()): StreamChunk {
  return { type: "CUSTOM", name: SURFACE_EVENT.CLOSE, value, timestamp } as StreamChunk;
}

export function surfaceSnapshotChunk(surfaces: SurfaceSnapshotItem[], timestamp = Date.now()): StreamChunk {
  return { type: "CUSTOM", name: SURFACE_EVENT.SNAPSHOT, value: { surfaces }, timestamp } as StreamChunk;
}

export function surfaceStateDeltaChunk(delta: JsonPatchOp[], timestamp = Date.now()): StreamChunk {
  return { type: "STATE_DELTA", delta, timestamp } as StreamChunk;
}

const SURFACE_EVENT_NAMES: ReadonlySet<string> = new Set(Object.values(SURFACE_EVENT));

/** Type guard identifying MoonVane DSL surface CUSTOM chunks on an AG-UI stream. */
export function isSurfaceChunk(chunk: StreamChunk): chunk is StreamChunk & SurfaceCustomChunk {
  return chunk.type === "CUSTOM" && SURFACE_EVENT_NAMES.has(chunk.name);
}
