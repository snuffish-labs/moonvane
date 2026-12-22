import type { PastDecision } from "../../shared/ipc.js";

/**
 * What was decided and why, in lower case, for History and the palette to find a decision by. A search looks for its
 * words in it as written: fuzzy letters would match almost anything in this much text.
 */
export function decisionText({ picked, recommendation: r, options, comments, note }: PastDecision): string {
  return [...picked, r?.why, r?.cost, ...options.flatMap((o) => [o.title, ...o.pros, ...o.cons]), ...comments, note]
    .join("\n")
    .toLowerCase();
}
