// The PR inbox's groups (plan M3, R3): which synced pull requests wait on you, changed since your review, or are
// yours. The list of pull requests says how you voted, not on which push, so main remembers the source branch's head at
// your vote, in pull-reviews.json in the profile. No Electron import, so tests use real files.

import { rename } from "node:fs/promises";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import type { InboxGroup, Pull, SyncedPull } from "../protocol.js";

/** A pull request with its inbox group, before main adds its first read. */
export type GroupedPull = Pull & { group: InboxGroup };

/** What names a pull request in the inbox, as the window sends it. */
export type PullKey = Pick<Pull, "organization" | "repositoryId" | "id">;

/** A pull request's key from the window, checked where it enters main. */
export function pullKeyOf(value: unknown): PullKey {
  const { organization, repositoryId, id } = isObject(value) ? value : {};
  if (typeof organization !== "string" || typeof repositoryId !== "string" || typeof id !== "number")
    throw new Error("A pull request is named by its organization, repository and id");
  return { organization, repositoryId, id };
}

/** Your vote on a pull request, 0 once it was reset, and its head when you cast it, by `pullKey`. */
export type Seen = Record<string, { vote: number; head: string | null }>;

const pullKey = (p: Pick<Pull, "organization" | "project" | "repository" | "id">) =>
  `${p.organization}/${p.project}/${p.repository}/${p.id}`;

/** The head your vote on a pull request was on (plan M3 IT1), or null when you haven't voted. */
export const reviewedHead = (seen: Seen, p: Pick<Pull, "organization" | "project" | "repository" | "id">) =>
  seen[pullKey(p)]?.head ?? null;

/** Keeps that your vote, cast here, was on the head you had: a sync can't tell it from the same vote on an earlier one. */
export async function keepVote(
  file: string,
  p: Pick<Pull, "organization" | "project" | "repository" | "id" | "head">,
  vote: number,
): Promise<void> {
  await writeSeen(file, { ...(await readSeen(file)), [pullKey(p)]: { vote, head: p.head } });
}

/** The head your last vote was on; null when you have none, or took it back. */
function headAtVote(
  { head, votedOn, askedAs, me }: SyncedPull,
  vote: number,
  before: Seen[string] | undefined,
): string | null {
  if (vote === 0 && votedOn === null) return null;
  const said = typeof votedOn === "string" ? votedOn : null;
  if (said !== null && said === head) return said;
  // Your team's vote that is gone was no review of yours, so nothing is new since one.
  if (vote === 0 && askedAs !== me && said === null) return null;
  // What was kept goes before an older push in the history, which may not have the same vote cast again.
  if (before && (vote === 0 || before.vote === vote)) return before.head ?? said;
  return said ?? (vote === 0 ? null : head);
}

/**
 * Each pull's group, and what to remember next. A push that resets your vote is still news since your review; one whose
 * vote you took back, or no longer open, is forgotten. Those of organizations that failed this sync are kept as they were.
 */
export function groupPulls(pulls: SyncedPull[], seen: Seen, failed: string[]): { pulls: GroupedPull[]; seen: Seen } {
  const next: Seen = Object.fromEntries(
    Object.entries(seen).filter(([key]) => failed.some((org) => key.startsWith(`${org}/`))),
  );
  const grouped = pulls.map((synced): GroupedPull => {
    const { votedOn, ...p } = synced;
    // Your id as the pull request's organization knows you.
    if (p.author.id === p.me) return { ...p, group: "yours" };
    // A PR that asks only your team stops waiting once the team's vote is in.
    const vote = p.reviewers.find((r) => r.id === p.askedAs)?.vote ?? 0;
    const key = pullKey(p);
    const before = seen[key];
    // Not kept, so the next sync asks its history again.
    if (vote !== 0 && before?.vote !== vote && isObject(votedOn)) return { ...p, group: "reviewed" };
    const at = headAtVote(synced, vote, before);
    if (vote !== 0 || at !== null) next[key] = { vote, head: at };
    // A head the host hasn't sent yet is no news.
    if (p.head !== null && at !== null && at !== p.head) return { ...p, group: "updated" };
    return { ...p, group: vote === 0 ? "waiting" : "reviewed" };
  });
  return { pulls: grouped, seen: next };
}

async function quarantine(file: string, reason: string): Promise<Seen> {
  console.warn(`pull requests: quarantining corrupt ${file}: ${reason}`);
  await rename(file, `${file}.corrupt`).catch(() => undefined);
  return {};
}

function seenEntry(value: unknown): { vote: number; head: string | null } | null {
  if (!isObject(value)) return null;
  const { vote, head } = value;
  if (typeof vote !== "number" || (typeof head !== "string" && head !== null)) return null;
  return { vote, head };
}

export async function readSeen(file: string): Promise<Seen> {
  let data: unknown;
  try {
    data = await readJsonFile(file);
  } catch (err) {
    if (err instanceof Error && "code" in err) throw err;
    return quarantine(file, err instanceof Error ? err.message : String(err));
  }
  if (data === undefined) return {};
  if (!isObject(data)) return quarantine(file, `${file} is not an object`);
  const seen: Seen = {};
  for (const [key, value] of Object.entries(data)) {
    const entry = seenEntry(value);
    if (!entry) return quarantine(file, `${file}: ${key} is not a vote and a commit`);
    seen[key] = entry;
  }
  return seen;
}

export async function writeSeen(file: string, seen: Seen): Promise<void> {
  await writeJsonAtomic(file, seen);
}
