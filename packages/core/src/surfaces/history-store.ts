// Append-only JSONL persistence for DSL surfaces per Claude Code session, plus HistoryView aggregation.

import { appendFileSync, mkdirSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { DslNode, JsonObject, SurfaceReply, SurfaceSlot } from "@moonvane/dsl";
import { SESSION_ID } from "../history.js";
import { readJsonl } from "../session-store.js";
import type { SurfaceCloseStatus } from "./agui-events.js";

export type SurfaceRecordStatus = "open" | SurfaceCloseStatus;

export type SurfaceHistoryRecord = {
  sessionId: string;
  id: string;
  rev: number;
  title: string;
  slot: SurfaceSlot;
  status: SurfaceRecordStatus;
  dsl: string;
  surface: DslNode;
  data: JsonObject;
  picks?: string[];
  action?: string;
  reply?: SurfaceReply;
  replyDsl?: string;
  ts: number;
};

export type StoredSurfaceScreen = {
  sessionId: string;
  file: string;
  at: number;
  surfaceId: string;
  status: SurfaceRecordStatus;
  dsl: string;
  surface: DslNode;
  data: JsonObject;
  picks?: string[];
  replyDsl?: string;
};

export type StoredSurfaceDecision = {
  sessionId: string;
  id: string;
  topic: string;
  date: string;
  status: "active" | "superseded" | "revoked";
  at: number;
  picks?: string[];
  replyDsl?: string;
  dsl: string;
  surface: DslNode;
  data: JsonObject;
};

export type SurfaceHistorySummary = {
  screens: StoredSurfaceScreen[];
  decisions: StoredSurfaceDecision[];
  counts: Map<string, { screens: number; decisions: number }>;
};

/** Default directory for persisted per-session surface logs (`~/.moonvane/surfaces`). */
export function defaultSurfaceHistoryDir(): string {
  return process.env.MOONVANE_SURFACES_DIR || join(homedir(), ".moonvane", "surfaces");
}

function sessionFile(sessionId: string, dir: string): string | null {
  if (!SESSION_ID.test(sessionId)) return null;
  return join(dir, `${sessionId}.jsonl`);
}

/** Appends one surface snapshot/outcome record for `sessionId`. Silently ignores invalid session IDs. */
export function appendSurfaceRecord(
  sessionId: string,
  record: Omit<SurfaceHistoryRecord, "sessionId">,
  dir: string = defaultSurfaceHistoryDir(),
): boolean {
  const file = sessionFile(sessionId, dir);
  if (!file) return false;
  mkdirSync(dir, { recursive: true });
  const line: SurfaceHistoryRecord = { sessionId, ...record };
  appendFileSync(file, `${JSON.stringify(line)}\n`, "utf8");
  return true;
}

function isValidRecord(v: unknown): v is SurfaceHistoryRecord {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.sessionId === "string" &&
    typeof r.id === "string" &&
    typeof r.title === "string" &&
    typeof r.ts === "number" &&
    typeof r.surface === "object" &&
    r.surface !== null
  );
}

/** Reads every valid persisted surface record for one Claude Code session, oldest first. */
export function readSurfaceRecords(
  sessionId: string,
  dir: string = defaultSurfaceHistoryDir(),
): SurfaceHistoryRecord[] {
  const file = sessionFile(sessionId, dir);
  if (!file) return [];
  return readJsonl<unknown>(file).filter(isValidRecord);
}

function formatDate(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
}

function decisionStatusOf(status: SurfaceRecordStatus): "active" | "superseded" | "revoked" {
  if (status === "superseded") return "superseded";
  if (status === "cancelled") return "revoked";
  return "active";
}

function hasDecisionPayload(r: SurfaceHistoryRecord): boolean {
  if (r.reply) return true;
  if (r.replyDsl && r.replyDsl.trim().length > 0) return true;
  return Boolean(r.picks && r.picks.length > 0);
}

function listSessionFiles(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter((name) => name.endsWith(".jsonl"))
      .map((name) => name.slice(0, -".jsonl".length))
      .filter((id) => SESSION_ID.test(id));
  } catch {
    return [];
  }
}

function bumpCount(
  counts: Map<string, { screens: number; decisions: number }>,
  sessionId: string,
  field: "screens" | "decisions",
): void {
  const entry = counts.get(sessionId) ?? { screens: 0, decisions: 0 };
  entry[field] += 1;
  counts.set(sessionId, entry);
}

function mergeSurfaceRecord(prev: SurfaceHistoryRecord | undefined, rec: SurfaceHistoryRecord): SurfaceHistoryRecord {
  if (prev && rec.ts < prev.ts) return prev;
  return {
    ...rec,
    ...(prev?.reply && !rec.reply ? { reply: prev.reply } : {}),
    ...(prev?.replyDsl && !rec.replyDsl ? { replyDsl: prev.replyDsl } : {}),
    ...(prev?.picks && !rec.picks ? { picks: prev.picks } : {}),
  };
}

function collectLatestRecords(dir: string): Map<string, SurfaceHistoryRecord> {
  const latestByKey = new Map<string, SurfaceHistoryRecord>();
  for (const sessionId of listSessionFiles(dir)) {
    for (const rec of readSurfaceRecords(sessionId, dir)) {
      const key = `${rec.sessionId}::${rec.id}`;
      latestByKey.set(key, mergeSurfaceRecord(latestByKey.get(key), rec));
    }
  }
  return latestByKey;
}

function toStoredScreen(rec: SurfaceHistoryRecord): StoredSurfaceScreen {
  return {
    sessionId: rec.sessionId,
    file: rec.title || rec.id,
    at: rec.ts,
    surfaceId: rec.id,
    status: rec.status,
    dsl: rec.dsl,
    surface: rec.surface,
    data: rec.data ?? {},
    ...(rec.picks ? { picks: rec.picks } : {}),
    ...(rec.replyDsl ? { replyDsl: rec.replyDsl } : {}),
  };
}

function toStoredDecision(rec: SurfaceHistoryRecord): StoredSurfaceDecision {
  return {
    sessionId: rec.sessionId,
    id: rec.id,
    topic: rec.title || rec.id,
    date: formatDate(rec.ts),
    status: decisionStatusOf(rec.status),
    at: rec.ts,
    ...(rec.picks ? { picks: rec.picks } : {}),
    ...(rec.replyDsl ? { replyDsl: rec.replyDsl } : {}),
    dsl: rec.dsl,
    surface: rec.surface,
    data: rec.data ?? {},
  };
}

/** Aggregates all persisted session surface logs into HistoryView screens, decisions, and per-session counts. */
export function summarizeSurfaceHistory(dir: string = defaultSurfaceHistoryDir()): SurfaceHistorySummary {
  const screens: StoredSurfaceScreen[] = [];
  const decisions: StoredSurfaceDecision[] = [];
  const counts = new Map<string, { screens: number; decisions: number }>();

  for (const rec of collectLatestRecords(dir).values()) {
    screens.push(toStoredScreen(rec));
    bumpCount(counts, rec.sessionId, "screens");
    if (hasDecisionPayload(rec)) {
      decisions.push(toStoredDecision(rec));
      bumpCount(counts, rec.sessionId, "decisions");
    }
  }

  screens.sort((a, b) => b.at - a.at);
  decisions.sort((a, b) => b.at - a.at);
  return { screens, decisions, counts };
}
