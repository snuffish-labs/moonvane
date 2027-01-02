// Local session history index for Antigravity (ACP) sessions under `~/.moonvane/antigravity-sessions` (plan MP6).
// Keeps metadata and recent turn messages so Antigravity sessions appear alongside Claude Code in History, support
// preview and full-text search, and reopen on the Antigravity provider via `session/resume` or `session/load`.

import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { UIMessage } from "@tanstack/ai";
import { isObject } from "../../json-file.js";
import type { PreviewLine, SessionMatch, SessionPreview, StoredSession } from "../../protocol.js";

const TITLE_LIMIT = 200;
const PREVIEW_RECENT = 6;
const PREVIEW_TEXT = 400;
const MAX_STORED_MESSAGES = 300;
const SNIPPET_RADIUS = 60;

export type AntigravitySessionRecord = {
  sessionId: string;
  title: string;
  firstPrompt?: string;
  cwd: string;
  lastModified: number;
  gitBranch: string | null;
  messages: UIMessage[];
};

/** Default folder for persisted Antigravity session records (`~/.moonvane/antigravity-sessions`). */
export function antigravityHistoryDir(): string {
  return process.env.MOONVANE_ANTIGRAVITY_HISTORY_DIR || join(homedir(), ".moonvane", "antigravity-sessions");
}

function recordPath(sessionId: string, dir = antigravityHistoryDir()): string {
  // Hash opaque ACP session IDs into a collision-resistant filename that can never escape `dir`.
  const digest = createHash("sha256").update(sessionId).digest("hex").slice(0, 32);
  return join(dir, `${digest}.json`);
}

function cleanTitle(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, TITLE_LIMIT);
}

function isRecord(value: unknown): value is AntigravitySessionRecord {
  return (
    isObject(value) &&
    typeof value.sessionId === "string" &&
    value.sessionId.length > 0 &&
    typeof value.title === "string" &&
    typeof value.cwd === "string" &&
    value.cwd.length > 0 &&
    typeof value.lastModified === "number" &&
    Number.isFinite(value.lastModified) &&
    (value.gitBranch === null || typeof value.gitBranch === "string") &&
    Array.isArray(value.messages)
  );
}

function readRecordFile(path: string): AntigravitySessionRecord | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function toStoredSession(rec: AntigravitySessionRecord): StoredSession {
  return {
    sessionId: rec.sessionId,
    title: rec.title || "Untitled session",
    ...(rec.firstPrompt ? { firstPrompt: rec.firstPrompt } : {}),
    cwd: rec.cwd,
    lastModified: rec.lastModified,
    gitBranch: rec.gitBranch,
    provider: "antigravity",
  };
}

/** Saves or updates an Antigravity session's metadata and messages for History. */
export function recordAntigravitySession(
  update: {
    sessionId: string;
    cwd: string;
    gitBranch?: string | null;
    title?: string;
    firstPrompt?: string;
    messages?: readonly UIMessage[];
    lastModified?: number;
  },
  dir = antigravityHistoryDir(),
): void {
  if (!update.sessionId || !update.cwd) return;
  mkdirSync(dir, { recursive: true });
  const file = recordPath(update.sessionId, dir);
  const existing = readRecordFile(file);
  const firstPrompt = existing?.firstPrompt ?? (update.firstPrompt ? cleanTitle(update.firstPrompt) : undefined);
  const title =
    (update.title ? cleanTitle(update.title) : undefined) ?? existing?.title ?? firstPrompt ?? "Untitled session";
  const messages = update.messages ? update.messages.slice(-MAX_STORED_MESSAGES) : (existing?.messages ?? []);

  const next: AntigravitySessionRecord = {
    sessionId: update.sessionId,
    title: title || "Untitled session",
    ...(firstPrompt ? { firstPrompt } : {}),
    cwd: update.cwd,
    lastModified: update.lastModified ?? Date.now(),
    gitBranch: update.gitBranch !== undefined ? update.gitBranch : (existing?.gitBranch ?? null),
    messages,
  };
  const tmp = `${file}.moonvane.tmp`;
  writeFileSync(tmp, JSON.stringify(next), { encoding: "utf8", mode: 0o600 });
  renameSync(tmp, file);
}

/** Lists all recorded Antigravity sessions, newest first. */
export function listAntigravityHistory(dir = antigravityHistoryDir()): StoredSession[] {
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  const out: StoredSession[] = [];
  for (const name of names) {
    const rec = readRecordFile(join(dir, name));
    if (rec) out.push(toStoredSession(rec));
  }
  return out.sort((a, b) => b.lastModified - a.lastModified);
}

/** Lists recorded Antigravity sessions for a single working directory, newest first. */
export function antigravityFolderHistory(cwd: string, dir = antigravityHistoryDir()): StoredSession[] {
  return listAntigravityHistory(dir).filter((s) => s.cwd === cwd);
}

/** Finds one recorded Antigravity session by id, or null if absent. */
export function antigravityHistorySession(id: string, dir = antigravityHistoryDir()): StoredSession | null {
  const rec = readRecordFile(recordPath(id, dir));
  return rec && rec.sessionId === id ? toStoredSession(rec) : null;
}

/** Reads recorded UI messages for one Antigravity session, capped to `limit`. */
export function antigravityHistoryMessages(
  id: string,
  limit = MAX_STORED_MESSAGES,
  dir = antigravityHistoryDir(),
): UIMessage[] | null {
  const rec = readRecordFile(recordPath(id, dir));
  if (!rec || rec.sessionId !== id) return null;
  return rec.messages.slice(-limit);
}

function messageText(m: UIMessage): string {
  return m.parts
    .map((p) => (p.type === "text" ? p.content : ""))
    .join("\n")
    .trim();
}

/** Builds a History preview for one recorded Antigravity session, or null if absent. */
export function antigravityHistoryPreview(id: string, dir = antigravityHistoryDir()): SessionPreview | null {
  const rec = readRecordFile(recordPath(id, dir));
  if (!rec || rec.sessionId !== id) return null;
  const lines: PreviewLine[] = [];
  for (const m of rec.messages) {
    if (m.role !== "user" && m.role !== "assistant") continue;
    const text = messageText(m);
    if (!text) continue;
    lines.push({
      role: m.role,
      text: text.length > PREVIEW_TEXT ? `${text.slice(0, PREVIEW_TEXT - 1)}…` : text,
    });
  }
  const started = lines[0]?.role === "user" ? lines[0] : null;
  return { first: started?.text ?? null, recent: lines.slice(started ? 1 : 0).slice(-PREVIEW_RECENT) };
}

/** Searches recorded Antigravity sessions for `query` (case-insensitive) among `ids`. */
export function searchAntigravityHistory(
  ids: readonly string[],
  query: string,
  dir = antigravityHistoryDir(),
): SessionMatch[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const matches: SessionMatch[] = [];
  for (const id of ids) {
    const rec = readRecordFile(recordPath(id, dir));
    if (!rec || rec.sessionId !== id) continue;
    const snippet = findSnippet(rec, q);
    if (snippet !== null) matches.push({ sessionId: id, snippet });
  }
  return matches;
}

function findSnippet(rec: AntigravitySessionRecord, lowerQuery: string): string | null {
  for (const m of rec.messages) {
    const text = messageText(m);
    const idx = text.toLowerCase().indexOf(lowerQuery);
    if (idx === -1) continue;
    const start = Math.max(0, idx - SNIPPET_RADIUS);
    const end = Math.min(text.length, idx + lowerQuery.length + SNIPPET_RADIUS);
    const prefix = start > 0 ? "…" : "";
    const suffix = end < text.length ? "…" : "";
    return `${prefix}${text.slice(start, end).replace(/\s+/g, " ")}${suffix}`;
  }
  return null;
}
