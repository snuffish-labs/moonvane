// Merging from the list (plan PL12, decision 0061): which pull requests have it, and what stands for it on their rows.

import type { Inbox } from "@moonvane/azure-devops/protocol";
import { Button } from "../../ui/components/Button.js";
import type { MergePull } from "./MergeDialog.js";
import type { NextPull } from "./next.js";

/** What the dialog asks about; "later" for one that is ready by a list too old to merge by, null for any other. */
export function mergeOf({ pull, group }: NextPull, inbox: Inbox): MergePull | "later" | null {
  if (group !== "ready") return null;
  const { head } = pull;
  if (inbox.state !== "synced" || inbox.error !== null || inbox.kept || head === null) return "later";
  return { ...pull, head };
}

/** Opens the dialog, or says that merging waits for a sync, or nothing. */
export type OnMerge = (() => void) | "later" | null;

export const LATER = "Merge when synced";

/** The next step in a row of the list. */
export function MergeStep({ onMerge }: { onMerge: OnMerge }) {
  if (onMerge === null) return null;
  if (onMerge === "later") return LATER;
  return (
    <Button variant="secondary" kbd="M" onClick={onMerge}>
      Merge…
    </Button>
  );
}
