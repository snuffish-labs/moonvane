// New reviewer comments on your own pull requests (plan M6, YP8): what Needs you lists until you open the PR. Each
// host's class remembers, per pull request, the comments you have seen, in pull-comments.json in the profile. No
// Electron import, so tests use real files.

import { rename } from "node:fs/promises";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import type { Pull, PullThread } from "../protocol.js";

/** A reviewer's comment you haven't seen, with what Needs you shows and what opens it. */
export type NewComment = {
  organization: string;
  repositoryId: string;
  pull: number;
  title: string;
  thread: number;
  comment: number;
  author: string;
  text: string;
  /** The file and line, the file, or null for the whole pull request. */
  path: string | null;
  line: number | null;
  /** The line is one that the pull request took out, so it is counted in the file as it was. */
  removed?: true;
  /** ISO time. */
  published: string;
};

/** Seen comments by pull request (`organization/repositoryId/id`), each as `thread.comment`. */
export type SeenComments = Record<string, string[]>;

export const commentsKey = (p: Pick<Pull, "organization" | "repositoryId" | "id">) =>
  `${p.organization}/${p.repositoryId}/${p.id}`;

/** Every comment a reviewer (anyone but the author) wrote, as `thread.comment`, with the comment. */
function reviewerComments(pull: Pull, threads: PullThread[]) {
  return threads.flatMap((t) =>
    t.comments.filter((c) => c.authorId !== pull.author.id).map((c) => ({ key: `${t.id}.${c.id}`, t, c })),
  );
}

/**
 * What people wrote on `pull` that isn't in `seen`, oldest first; what a program wrote asks nothing of you. A pull request seen for the first time has none: its
 * comments so far count as seen, so turning this on doesn't fill Needs you with old ones.
 */
export function newComments(
  pull: Pull,
  threads: PullThread[],
  seen: string[] | undefined,
): { fresh: NewComment[]; seen: string[] } {
  const all = reviewerComments(pull, threads);
  if (seen === undefined) return { fresh: [], seen: all.map((x) => x.key) };
  const known = new Set(seen);
  const fresh = all
    .filter((x) => !known.has(x.key) && !x.c.bot)
    .map(({ t, c }) => ({
      organization: pull.organization,
      repositoryId: pull.repositoryId,
      pull: pull.id,
      title: pull.title,
      thread: t.id,
      comment: c.id,
      author: c.author,
      text: c.text,
      path: t.path,
      line: t.line,
      ...(t.removed && { removed: true as const }),
      published: c.published,
    }))
    .sort((a, b) => a.published.localeCompare(b.published));
  return { fresh, seen };
}

/**
 * How many threads the author view has to work through on `pull`: open ones a reviewer started. A thread you started
 * yourself is a note to the reviewers, as the author view leaves it out too.
 */
export const toWorkThrough = (pull: Pull, threads: PullThread[]) =>
  threads.filter((t) => t.comments[0]?.authorId !== pull.author.id && (t.status === "active" || t.status === "pending"))
    .length;

/** Every reviewer comment on `pull` as seen: you opened it. */
export const allSeen = (pull: Pull, threads: PullThread[]) => reviewerComments(pull, threads).map((x) => x.key);

async function quarantine(file: string, reason: string): Promise<SeenComments> {
  console.warn(`pull requests: quarantining corrupt ${file}: ${reason}`);
  await rename(file, `${file}.corrupt`).catch(() => undefined);
  return {};
}

export async function readSeenComments(file: string): Promise<SeenComments> {
  let data: unknown;
  try {
    data = await readJsonFile(file);
  } catch (err) {
    if (err instanceof Error && "code" in err) throw err;
    return quarantine(file, err instanceof Error ? err.message : String(err));
  }
  if (data === undefined) return {};
  if (!isObject(data)) return quarantine(file, `${file} is not an object`);
  const seen: SeenComments = {};
  for (const [key, value] of Object.entries(data)) {
    if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) {
      return quarantine(file, `${file}: ${key} is not a list of comments`);
    }
    seen[key] = value;
  }
  return seen;
}

export async function writeSeenComments(file: string, seen: SeenComments): Promise<void> {
  await writeJsonAtomic(file, seen);
}

const idOf = (c: NewComment) => `${c.organization}/${c.repositoryId}/${c.pull}/${c.thread}.${c.comment}`;

/** The comments in `after` that weren't in `before`: what a sync just found, and what alerts you (plan M6, YP10). */
export function addedComments(before: readonly NewComment[], after: readonly NewComment[]): NewComment[] {
  const known = new Set(before.map(idOf));
  return after.filter((c) => !known.has(idOf(c)));
}
