// Merging from the list (plan PL12, decision 0061): which pull requests have it, and what stands for it on their rows.

import type { Inbox } from "@moonvane/azure-devops/protocol";
import { Button } from "../../ui/components/Button.js";
import type { MergePull } from "./MergeDialog.js";
import type { NextPull } from "./next.js";

/** A pull request at one commit: another push makes it another merge. */
export const sentKey = (p: Pick<MergePull, "organization" | "id" | "head">) => `${p.organization}/${p.id}@${p.head}`;

/**
 * What the dialog asks about, or in words why there is nothing to ask: it is `sent` (by `sentKey`) and a sync hasn't
 * taken it from the list, or the list is too old to merge by. Null for one that isn't ready.
 */
export function mergeOf({ pull, group }: NextPull, inbox: Inbox, sent: readonly string[]): MergePull | string | null {
  if (group !== "ready") return null;
  const { head } = pull;
  if (inbox.state !== "synced" || inbox.error !== null || inbox.kept || head === null) return "Merge when synced";
  if (sent.includes(sentKey({ ...pull, head }))) return "Merge sent";
  return { ...pull, head };
}

/** Opens the dialog, or the words that stand in its place. */
export type OnMerge = (() => void) | string | null;

/** The next step in a row of the list. */
export function MergeStep({ onMerge }: { onMerge: OnMerge }) {
  if (typeof onMerge !== "function") return onMerge;
  return (
    <Button variant="secondary" kbd="M" onClick={onMerge}>
      Merge…
    </Button>
  );
}
