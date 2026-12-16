// Your draft comments on teammates' pull requests (plan M3 T2), kept in the page's own storage so a reload or a quit
// loses none (docs/design/README.md: drafts are never lost). Only you see them until Post sends them.

import type { DraftComment } from "../review/comments.js";

/** A draft with the source commit it was written on: after a push its line may hold other code. */
export type PullDraft = DraftComment & { head: string | null };

const STORE = "kladler.pullDrafts";

const isDraft = (v: unknown): v is PullDraft => {
  if (typeof v !== "object" || v === null) return false;
  const d = v as Record<string, unknown>;
  return (
    typeof d.path === "string" &&
    typeof d.line === "number" &&
    typeof d.removed === "boolean" &&
    typeof d.text === "string" &&
    (typeof d.head === "string" || d.head === null)
  );
};

function readAll(): Record<string, PullDraft[]> {
  const text = localStorage.getItem(STORE);
  if (text === null) return {};
  const data: unknown = JSON.parse(text);
  if (typeof data !== "object" || data === null) throw new Error("The saved drafts aren't a list by pull request");
  const all: Record<string, PullDraft[]> = {};
  for (const [key, list] of Object.entries(data)) if (Array.isArray(list)) all[key] = list.filter(isDraft);
  return all;
}

/** The drafts on one pull request, by its key; throws when the saved drafts can't be read. */
export function readDrafts(key: string): PullDraft[] {
  return readAll()[key] ?? [];
}

/** Keeps the drafts on one pull request; none forgets it. Throws when the page's storage refuses them. */
export function writeDrafts(key: string, drafts: PullDraft[]): void {
  const all = readAll();
  if (drafts.length === 0) delete all[key];
  else all[key] = drafts;
  localStorage.setItem(STORE, JSON.stringify(all));
}
