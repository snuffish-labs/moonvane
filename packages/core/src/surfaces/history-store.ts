// Append-only JSONL persistence for DSL surfaces per Claude Code session, plus HistoryView aggregation.

import { appendFileSync, mkdirSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  type DslNode,
  extractSurfaceSummary,
  type JsonObject,
  type SurfaceReply,
  type SurfaceSlot,
} from "@moonvane/dsl";
import { SESSION_ID } from "../conversation/history.js";
import { readJsonl } from "../runtime/session-store.js";
import type { PendingAsker } from "../session/pending-work.js";
import type { SurfaceCloseStatus } from "./agui-events.js";
import { type DecisionDetails, decisionDetails } from "./decision-details.js";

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

/** What a surface last showed and what the user last answered on it: all a revision of it needs. */
export type ShownSurface = Pick<SurfaceHistoryRecord, "id" | "surface" | "data" | "replyDsl"> &
  Partial<Pick<SurfaceHistoryRecord, "rev">>;

/** A surface on the stage, with all that opens it again as it was. */
export type StageSurface = Pick<SurfaceHistoryRecord, "id" | "rev" | "dsl" | "surface" | "data"> & {
  previousSurface?: DslNode;
  previousData?: JsonObject;
  previousReplyDsl?: string;
  retiredIds: string[];
  editTold?: readonly string[];
  asker: PendingAsker;
  openedAt: number;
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

export type StoredSurfaceDecision = DecisionDetails & {
  sessionId: string;
  id: string;
  topic: string;
  date: string;
  /** Superseded once a later answered surface of the session replaces it. */
  status: "active" | "superseded";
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

function appendLine(sessionId: string, line: object, dir: string): boolean {
  const file = sessionFile(sessionId, dir);
  if (!file) return false;
  mkdirSync(dir, { recursive: true });
  appendFileSync(file, `${JSON.stringify({ sessionId, ...line })}\n`, "utf8");
  return true;
}

/** Appends one surface snapshot/outcome record for `sessionId`. Silently ignores invalid session IDs. */
export function appendSurfaceRecord(
  sessionId: string,
  record: Omit<SurfaceHistoryRecord, "sessionId">,
  dir: string = defaultSurfaceHistoryDir(),
): boolean {
  return appendLine(sessionId, record, dir);
}

/** Whether `v` is a surface tree: a summary walks every node, so one bad record would fail them all. */
function isNode(v: unknown): v is DslNode {
  if (!v || typeof v !== "object") return false;
  const n = v as Record<string, unknown>;
  const props = typeof n.props === "object" && n.props !== null;
  return props && Array.isArray(n.args) && Array.isArray(n.children) && n.children.every(isNode);
}

function isValidRecord(v: unknown): v is SurfaceHistoryRecord {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.sessionId === "string" &&
    typeof r.id === "string" &&
    typeof r.title === "string" &&
    typeof r.ts === "number" &&
    isNode(r.surface)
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

/**
 * Keeps what a rewound session has from before its cut in its own log. One line of another shape than a record, so
 * History doesn't list the old session's decisions twice.
 */
export function appendShownBefore(
  sessionId: string,
  shownBefore: readonly ShownSurface[],
  dir: string = defaultSurfaceHistoryDir(),
): void {
  appendLine(sessionId, { shownBefore }, dir);
}

function isShownSurface(v: unknown): v is ShownSurface {
  if (!v || typeof v !== "object") return false;
  const s = v as Record<string, unknown>;
  return typeof s.id === "string" && isNode(s.surface);
}

/** Every surface a session knows of, oldest first: those from before a rewind, then its own. */
export function readShownSurfaces(sessionId: string, dir: string = defaultSurfaceHistoryDir()): ShownSurface[] {
  const file = sessionFile(sessionId, dir);
  if (!file) return [];
  return readJsonl<unknown>(file).flatMap((line): ShownSurface[] => {
    if (isValidRecord(line)) return [line];
    const before = (line as { shownBefore?: unknown } | null)?.shownBefore;
    return Array.isArray(before) ? before.filter(isShownSurface) : [];
  });
}

/** Keeps what is on the session's stage now, for when it is resumed. Not a record, so History doesn't list it. */
export function appendStage(
  sessionId: string,
  stage: readonly StageSurface[],
  dir: string = defaultSurfaceHistoryDir(),
): void {
  appendLine(sessionId, { stage }, dir);
}

function isStageSurface(v: unknown): v is StageSurface {
  if (!v || typeof v !== "object") return false;
  const s = v as Record<string, unknown>;
  const asker = s.asker as { kind?: unknown } | null | undefined;
  return (
    typeof s.id === "string" &&
    typeof s.rev === "number" &&
    typeof s.dsl === "string" &&
    typeof s.openedAt === "number" &&
    typeof s.data === "object" &&
    s.data !== null &&
    Array.isArray(s.retiredIds) &&
    (s.editTold === undefined || Array.isArray(s.editTold)) &&
    (asker?.kind === "main" || asker?.kind === "subagent") &&
    isNode(s.surface) &&
    (s.previousSurface === undefined || isNode(s.previousSurface))
  );
}

/** The session's stage as it was last kept; empty for a session from before stages were. */
export function readStage(sessionId: string, dir: string = defaultSurfaceHistoryDir()): StageSurface[] {
  const file = sessionFile(sessionId, dir);
  if (!file) return [];
  const last = readJsonl<{ stage?: unknown } | null>(file).findLast((line) => Array.isArray(line?.stage));
  return (last?.stage as unknown[] | undefined)?.filter(isStageSurface) ?? [];
}

function formatDate(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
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

type CollectedRecords = {
  /** Each surface as it was last recorded. */
  latest: Map<string, SurfaceHistoryRecord>;
  /** Each answered surface as it was when last answered: closing or reopening it later doesn't undo the decision. */
  answered: Map<string, SurfaceHistoryRecord>;
};

const keyOf = (sessionId: string, surfaceId: string) => `${sessionId}::${surfaceId}`;

function collectRecords(dir: string): CollectedRecords {
  const latest = new Map<string, SurfaceHistoryRecord>();
  const answered = new Map<string, SurfaceHistoryRecord>();
  for (const sessionId of listSessionFiles(dir)) {
    for (const rec of readSurfaceRecords(sessionId, dir)) {
      const key = keyOf(rec.sessionId, rec.id);
      latest.set(key, mergeSurfaceRecord(latest.get(key), rec));
      if (hasDecisionPayload(rec)) answered.set(key, rec);
    }
  }
  return { latest, answered };
}

/** The keys of the answered surfaces a later answered one replaces. */
function supersededKeys(answered: ReadonlyMap<string, SurfaceHistoryRecord>): Set<string> {
  const keys = new Set<string>();
  for (const rec of answered.values()) {
    const { replaces } = extractSurfaceSummary(rec.surface);
    const old =
      replaces !== undefined && replaces !== rec.id ? answered.get(keyOf(rec.sessionId, replaces)) : undefined;
    if (old && old.ts <= rec.ts) keys.add(keyOf(old.sessionId, old.id));
  }
  return keys;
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

function toStoredDecision(rec: SurfaceHistoryRecord, superseded: boolean): StoredSurfaceDecision {
  return {
    ...decisionDetails(rec.surface, rec.picks ?? [], rec.replyDsl),
    sessionId: rec.sessionId,
    id: rec.id,
    topic: rec.title || rec.id,
    date: formatDate(rec.ts),
    status: superseded ? "superseded" : "active",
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

  const { latest, answered } = collectRecords(dir);
  for (const rec of latest.values()) {
    screens.push(toStoredScreen(rec));
    bumpCount(counts, rec.sessionId, "screens");
  }
  const superseded = supersededKeys(answered);
  for (const [key, rec] of answered) {
    decisions.push(toStoredDecision(rec, superseded.has(key)));
    bumpCount(counts, rec.sessionId, "decisions");
  }

  screens.sort((a, b) => b.at - a.at);
  decisions.sort((a, b) => b.at - a.at);
  return { screens, decisions, counts };
}
