// The PR inbox's groups (plan M3, R3): which synced pull requests wait on you, changed since your review, or are
// yours. Azure DevOps keeps no time for a vote, so main remembers the source branch's head when it first sees your
// vote, in pull-reviews.json in the profile. No Electron import, so tests use real files.

import { readFile, rename, writeFile } from "node:fs/promises";
import type { Pull } from "@kladler/azure-devops/protocol";
import type { InboxPull } from "./ipc.js";

/** The head each pull request had when you had voted on it, by `pullKey`. */
export type Seen = Record<string, string>;

const pullKey = (p: Pull) => `${p.organization}/${p.project}/${p.repository}/${p.id}`;

/**
 * Each pull's group, and what to remember next: the head at your vote for the ones you voted on, kept from before
 * where there is one, and nothing for pull requests no longer open or no longer voted on.
 */
export function groupPulls(pulls: Pull[], me: string, seen: Seen): { pulls: InboxPull[]; seen: Seen } {
  const next: Seen = {};
  const grouped = pulls.map((p): InboxPull => {
    if (p.author.id === me) return { ...p, group: "yours" };
    const vote = p.reviewers.find((r) => r.id === me)?.vote ?? 0;
    if (vote === 0) return { ...p, group: "waiting" };
    const key = pullKey(p);
    const atVote = seen[key] ?? p.head;
    next[key] = atVote;
    return { ...p, group: atVote === p.head ? "reviewed" : "updated" };
  });
  return { pulls: grouped, seen: next };
}

export async function readSeen(file: string): Promise<Seen> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw err;
  }
  const data: unknown = JSON.parse(text);
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error(`${file} is not an object`);
  const seen: Seen = {};
  for (const [key, head] of Object.entries(data)) {
    if (typeof head !== "string") throw new Error(`${file}: ${key} has no commit`);
    seen[key] = head;
  }
  return seen;
}

export async function writeSeen(file: string, seen: Seen): Promise<void> {
  await writeFile(`${file}.tmp`, `${JSON.stringify(seen, null, 2)}\n`);
  await rename(`${file}.tmp`, file);
}
