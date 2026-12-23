// Your draft comments on teammates' pull requests (plan M3 T2), kept in the page's own storage so a reload or a quit
// loses none (docs/design/README.md: drafts are never lost). Only you see them until Post sends them.

import type { PostSettle } from "@moonvane/azure-devops/protocol";
import { type DraftComment, isBefore, isEnd, isPart } from "../review/comments.js";

/**
 * A draft with the source commit it was written on: after a push its line may hold other code. With `thread`, it is a
 * reply in that teammate's thread (T3b), and its path and line are the thread's.
 */
export type PullDraft = DraftComment & { head: string | null; thread?: number };

/** What a pull request's drafts are kept under. */
export const draftsKey = (p: { organization: string; repositoryId: string; id: number }) =>
  `${p.organization}/${p.repositoryId}/${p.id}`;

const STORE = "kladler.pullDrafts";

const isDraft = (v: unknown): v is PullDraft => {
  if (typeof v !== "object" || v === null) return false;
  const d = v as Record<string, unknown>;
  return (
    typeof d.path === "string" &&
    typeof d.line === "number" &&
    isEnd(d.end, d.line) &&
    typeof d.removed === "boolean" &&
    typeof d.text === "string" &&
    isPart(d.part) &&
    isBefore(d.before) &&
    (typeof d.head === "string" || d.head === null) &&
    (d.thread === undefined || typeof d.thread === "number")
  );
};

/** The threads you resolved or marked won't fix (TT2), kept until Post sends them like your comments. */
const SETTLES = "kladler.pullSettles";

const isSettle = (v: unknown): v is PostSettle => {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Record<string, unknown>;
  return typeof s.thread === "number" && (s.status === "fixed" || s.status === "wontFix");
};

function readAll<T>(store: string, is: (v: unknown) => v is T): Record<string, T[]> {
  const text = localStorage.getItem(store);
  if (text === null) return {};
  const data: unknown = JSON.parse(text);
  if (typeof data !== "object" || data === null) throw new Error("The saved drafts aren't a list by pull request");
  const all: Record<string, T[]> = {};
  for (const [key, list] of Object.entries(data)) if (Array.isArray(list)) all[key] = list.filter(is);
  return all;
}

const listeners = new Set<() => void>();

/** Calls `fn` after each change to what is kept here; returns its unsubscribe. */
export function onDrafts(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

function writeAll<T>(store: string, is: (v: unknown) => v is T, key: string, list: T[]): void {
  const all = readAll(store, is);
  if (list.length === 0) delete all[key];
  else all[key] = list;
  localStorage.setItem(store, JSON.stringify(all));
  for (const fn of listeners) fn();
}

/** The drafts on one pull request, by its key; throws when the saved drafts can't be read. */
export function readDrafts(key: string): PullDraft[] {
  return readAll(STORE, isDraft)[key] ?? [];
}

/** Keeps the drafts on one pull request; none forgets it. Throws when the page's storage refuses them. */
export function writeDrafts(key: string, drafts: PullDraft[]): void {
  writeAll(STORE, isDraft, key, drafts);
}

/** The thread states waiting for Post on one pull request; throws when they can't be read. */
export function readSettles(key: string): PostSettle[] {
  return readAll(SETTLES, isSettle)[key] ?? [];
}

/** Keeps the thread states waiting for Post on one pull request. Throws when the page's storage refuses them. */
export function writeSettles(key: string, settles: PostSettle[]): void {
  writeAll(SETTLES, isSettle, key, settles);
}

/** The context rail's ticked checks (RX11), kept with the drafts so a reload keeps them; each is its chapter and item. */
const CHECKS = "kladler.pullChecks";

const isText = (v: unknown): v is string => typeof v === "string";

/** The checks ticked on one pull request; throws when they can't be read. */
export function readChecks(key: string): string[] {
  return readAll(CHECKS, isText)[key] ?? [];
}

/** Keeps the checks ticked on one pull request. Throws when the page's storage refuses them. */
export function writeChecks(key: string, checks: string[]): void {
  writeAll(CHECKS, isText, key, checks);
}
