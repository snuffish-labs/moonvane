// The page of your own pull request moves over its session once that starts, and stays as it was.

import type { PullKey } from "../window/came-from.js";
import { keyOf } from "./next.js";

// By pull request: how the page open now is kept.
const open = new Map<string, () => void>();

/** Says how the open page of `pull` is kept; answers what to call as it closes. */
export function keepsPage(pull: PullKey, keep: () => void): () => void {
  const key = keyOf(pull);
  open.set(key, keep);
  return () => {
    if (open.get(key) === keep) open.delete(key);
  };
}

/** Keeps the open page of `pull` as it is, for the one that takes its place. */
export const keepPage = (pull: PullKey) => open.get(keyOf(pull))?.();
