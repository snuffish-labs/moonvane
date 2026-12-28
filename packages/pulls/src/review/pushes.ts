// The pushes to a pull request, and two of them to compare, wherever it lives. Browser-safe: the window imports the types.

/**
 * Two pushes to compare (plan M3 IT3): what changed from iteration `from` (0: the target branch) to iteration `to`.
 */
export type PushRange = { from: number; to: number };

/** The window's range, checked where it enters main: none, or two pushes with `from` before `to`. */
export function rangeOf(value: unknown): PushRange | null {
  if (value === undefined || value === null) return null;
  const { from, to } = (typeof value === "object" ? value : {}) as Record<string, unknown>;
  if (!(Number.isInteger(from) && Number.isInteger(to) && (from as number) >= 0 && (to as number) > (from as number)))
    throw new Error("A range of pushes is two iterations, the first before the second");
  return { from: from as number, to: to as number };
}

/** One push to the pull request, oldest is 1. `reviewed`: the one whose head your vote was on. */
export type PullIteration = {
  id: number;
  author: string;
  /** Who pushed it, as a pull request's author has it; absent when the host doesn't say. */
  authorId?: string;
  created: string;
  /** The source branch's commit at this push. */
  head: string;
  /** The commits this push brought, without those of the pushes before it. */
  commits: { id: string; message: string }[];
  /** Files this push changed since the one before it (the first: since the target branch). */
  files: number;
  /** Their paths, without the leading slash (plan M3 PC1: a thread on one of them changed since it was written). */
  paths: string[];
  reviewed: boolean;
};
