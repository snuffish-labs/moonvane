// Your approved pull request that a teammate pushed to since, for the tests and the board of issue 1859.

import type { InboxPull, LatePush, PullIteration } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { pullList } from "../../src/renderer/example/pull-list-data.js";

const MINUTE = 60_000;
const APPROVED = "a".repeat(40);

export const latePush = (now: number, over: Partial<LatePush> = {}): LatePush => ({
  by: ["Jonas B."],
  pushed: true,
  since: APPROVED,
  head: "abc123",
  commits: 1,
  subject: "Round VAT on each line",
  at: new Date(now - 20 * MINUTE).toISOString(),
  ...over,
});

/** The boards' list, where the one that is ready to merge has `late`. */
export const lateList = (now: number, late: InboxPull["late"] = latePush(now)): InboxPull[] =>
  pullList(now).map((p) =>
    p.id === 1477 ? { ...p, stats: { files: 3, added: 74, removed: 12 }, ...(late && { late }) } : p,
  );

const push = (id: number, head: string, author: string, message: string): PullIteration => ({
  ...{ id, head, author, created: "2026-12-16T10:00:00Z", commits: [{ id: head, message }] },
  ...{ files: 1, paths: ["src/receipt/vat.ts"], reviewed: false },
});
export const latePushList: PullIteration[] = [
  push(1, "b".repeat(40), "Sam K.", "Show VAT per line"),
  push(2, APPROVED, "Sam K.", "Add the rate"),
  push(3, "abc123", "Jonas B.", "Round VAT on each line"),
];

export const lateDiff: FileDiff = {
  ...{ path: "src/receipt/vat.ts", status: "modified", binary: false, added: 1, removed: 0, blob: "b1" },
  hunks: [
    {
      ...{ oldStart: 12, oldLines: 0, newStart: 12, newLines: 1, section: "" },
      lines: [{ kind: "add", text: "  return Math.round(line.net * rate)", new: 12 }],
    },
  ],
};
