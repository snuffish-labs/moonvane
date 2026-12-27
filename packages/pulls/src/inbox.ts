// The PR inbox's groups (plan M3, R3): which synced pull requests wait on you, changed since your review, or are
// yours. Azure DevOps keeps no time for a vote, so main remembers the source branch's head at your vote, in
// pull-reviews.json in the profile. No Electron import, so tests use real files.

import { rename } from "node:fs/promises";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import type { InboxGroup, Pull } from "./protocol.js";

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

/** Your vote on a pull request, and its head when you cast it, by `pullKey`. */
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

/**
 * Each pull's group, and what to remember next. A new or changed vote takes the head as it is now; a reset vote, or
 * a pull request no longer open, is forgotten. Those of organizations that failed this sync are kept as they were.
 */
export function groupPulls(pulls: Pull[], seen: Seen, failed: string[]): { pulls: GroupedPull[]; seen: Seen } {
  const next: Seen = Object.fromEntries(
    Object.entries(seen).filter(([key]) => failed.some((org) => key.startsWith(`${org}/`))),
  );
  const grouped = pulls.map((p): GroupedPull => {
    // Your id as the pull request's organization knows you.
    if (p.author.id === p.me) return { ...p, group: "yours" };
    // A PR that asks only your team stops waiting once the team's vote is in.
    const vote = p.reviewers.find((r) => r.id === p.askedAs)?.vote ?? 0;
    if (vote === 0) return { ...p, group: "waiting" };
    const key = pullKey(p);
    const before = seen[key];
    const atVote = before && before.vote === vote ? before : { vote, head: p.head };
    next[key] = atVote;
    // A head Azure DevOps hasn't sent yet is no news.
    const moved = p.head !== null && atVote.head !== null && atVote.head !== p.head;
    return { ...p, group: moved ? "updated" : "reviewed" };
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
