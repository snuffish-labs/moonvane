// Your draft comments on teammates' pull requests (plan M3 T2), kept in the page's own storage (../review/kept.ts).
// Only you see them until Post sends them.

import { hostOfKey, type PostComment, type PostSettle, type SentReview } from "@moonvane/azure-devops/protocol";
import { type DraftComment, isDraftComment } from "../../shared/sent-comments.js";
import { readLists, writeList } from "../review/kept.js";

/**
 * A draft with the source commit it was written on: after a push its line may hold other code. With `thread`, it is a
 * reply in that teammate's thread (T3b), and its path and line are the thread's. `me` is who you were in Azure DevOps when
 * you wrote it; none in one from before it was kept. `finding` is the key of the finding it was added from.
 */
export type PullDraft = DraftComment & { head: string | null; thread?: number; me?: string; finding?: string };

/** `next`, with what isn't in `before` signed by `me`, who writes now; an edited one stays its writer's. */
export const signed = <T extends { me?: string }>(before: readonly T[], next: readonly T[], me: string): T[] =>
  next.map((d) => (before.includes(d) ? d : { me, ...d }));

const isMe = (v: object) => !("me" in v) || typeof v.me === "string";

/** What a pull request's drafts are kept under. */
export const draftsKey = (p: { organization: string; repositoryId: string; id: number }) =>
  `${p.organization}/${p.repositoryId}/${p.id}`;

const STORE = "kladler.pullDrafts";

const isDraft = (v: unknown): v is PullDraft => {
  if (!isDraftComment(v)) return false;
  const { head, thread, finding } = v as DraftComment & Record<string, unknown>;
  if (finding !== undefined && typeof finding !== "string") return false;
  return (typeof head === "string" || head === null) && (thread === undefined || typeof thread === "number") && isMe(v);
};

/** The threads you resolved or marked won't fix (TT2), kept until Post sends them like your comments. */
const SETTLES = "kladler.pullSettles";

/** A thread state with who you were when you chose it, as in a draft. */
export type PullSettle = PostSettle & { me?: string };

const isSettle = (v: unknown): v is PullSettle => {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Record<string, unknown>;
  return typeof s.thread === "number" && (s.status === "fixed" || s.status === "wontFix") && isMe(v);
};

const listeners = new Set<() => void>();

/** Calls `fn` after each change to what is kept here; returns its unsubscribe. */
export function onDrafts(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

function write<T>(store: string, is: (v: unknown) => v is T, key: string, list: T[]): void {
  writeList(store, is, key, list);
  for (const fn of listeners) fn();
}

/** The drafts on one pull request, by its key; throws when the saved drafts can't be read. */
export function readDrafts(key: string): PullDraft[] {
  return readLists(STORE, isDraft)[key] ?? [];
}

/** Keeps the drafts on one pull request; none forgets it. Throws when the page's storage refuses them. */
export function writeDrafts(key: string, drafts: PullDraft[]): void {
  write(STORE, isDraft, key, drafts);
}

/** The thread states waiting for Post on one pull request; throws when they can't be read. */
export function readSettles(key: string): PullSettle[] {
  return readLists(SETTLES, isSettle)[key] ?? [];
}

/** Keeps the thread states waiting for Post on one pull request. Throws when the page's storage refuses them. */
export function writeSettles(key: string, settles: PullSettle[]): void {
  write(SETTLES, isSettle, key, settles);
}

/** The context rail's ticked checks (RX11), kept with the drafts so a reload keeps them; each is its chapter and item. */
const CHECKS = "kladler.pullChecks";

const isText = (v: unknown): v is string => typeof v === "string";

/** The checks ticked on one pull request; throws when they can't be read. */
export function readChecks(key: string): string[] {
  return readLists(CHECKS, isText)[key] ?? [];
}

/** Keeps the checks ticked on one pull request. Throws when the page's storage refuses them. */
export function writeChecks(key: string, checks: string[]): void {
  write(CHECKS, isText, key, checks);
}

/** Why a post that was cut off may have sent more than was put away, by pull request; Finish review says it. */
const UNSURE = "moonvane.pullUnsure";

/** What Finish review has to say before you post again, or null; throws when it can't be read. */
export function readUnsure(key: string): string | null {
  return readLists(UNSURE, isText)[key]?.[0] ?? null;
}

/** Keeps what Finish review has to say, or forgets it. Throws when the page's storage refuses it. */
export function writeUnsure(key: string, text: string | null): void {
  write(UNSURE, isText, key, text === null ? [] : [text]);
}

/** The pull requests whose verdict went out before the rest of the review did: GitHub takes it apart from replies. */
const VOTED = "moonvane.pullVoted";

/** Whether your verdict is sent and what is left isn't; throws when it can't be read. */
export function readVoted(key: string): boolean {
  return readLists(VOTED, isText)[key] !== undefined;
}

/** Keeps whether your verdict is sent already. Throws when the page's storage refuses it. */
export function writeVoted(key: string, voted: boolean): void {
  write(VOTED, isText, key, voted ? ["sent"] : []);
}

const isSame = (d: PullDraft, c: PostComment) =>
  d.path === c.path &&
  d.line === c.line &&
  d.end === c.end &&
  d.removed === c.removed &&
  d.text === c.text &&
  d.thread === c.thread &&
  d.part?.from === c.part?.from &&
  d.part?.to === c.part?.to;

/** Drops the drafts and thread states that a post sent before MoonVane closed. Throws when they can't be kept without. */
export function putAway(reviews: readonly SentReview[]): void {
  for (const { pull, comments, settles, unsure, voteless } of reviews) {
    const key = draftsKey(pull);
    const drafts = readDrafts(key);
    for (const c of comments) {
      const at = drafts.findIndex((d) => isSame(d, c));
      if (at >= 0) drafts.splice(at, 1);
    }
    writeDrafts(key, drafts);
    writeSettles(
      key,
      readSettles(key).filter((s) => !settles.some((gone) => gone.thread === s.thread)),
    );
    writeUnsure(key, unsure);
    // The verdict goes with the first comments there, so what a cut-off post left comes after it.
    if (hostOfKey(pull) === "github" && !voteless && unsure !== null && comments.length > 0) writeVoted(key, true);
  }
}
