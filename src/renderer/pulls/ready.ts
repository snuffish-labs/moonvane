// Merging from the list (plan PL12 and GH7, decision 0061), and marking a draft ready (decision 2915): which pull
// requests have it, and what stands for it on their rows.

import type { Inbox, InboxPull } from "@moonvane/azure-devops/protocol";
import { onGitHub } from "./host.js";
import type { MergePull } from "./MergeFrame.js";
import { keyOf, type NextPull } from "./next.js";

/** A pull request at one commit: another push makes it another merge. */
export const sentKey = (p: Pick<MergePull, "organization" | "repositoryId" | "id" | "head">) => `${keyOf(p)}@${p.head}`;

/**
 * Whether nothing but a merge is left to do: also for one the merge queue threw out, which can go back as it is, and one
 * someone pushed to since the approval, which you may merge without looking. Never where you can't merge.
 */
export const isReady = ({ pull, group, reason }: Pick<NextPull, "pull" | "group" | "reason">) =>
  !pull.merging?.cannot &&
  (group === "ready" || (group === "stuck" && (reason?.why === "queue" || reason?.why === "late")));

/** Whether what the list says of the pull request's host is from before a read that failed, or from the last run. */
function isOld(pull: MergePull | NextPull["pull"], inbox: Extract<Inbox, { state: "synced" }>): boolean {
  if (onGitHub(pull)) return inbox.failures.some((f) => f.host === "github" && !f.partial);
  return inbox.error !== null || inbox.kept === true;
}

/** Whether its merge is on its way: GitHub says so of one it is still at, and `sent` (by `sentKey`) has the others. */
export const isSent = (pull: InboxPull & { head: string }, sent: readonly string[]) =>
  pull.merging?.sent === true || sent.includes(sentKey(pull));

/**
 * What the dialog asks about, or in words why there is nothing to ask: it is `isSent` and a sync hasn't
 * taken it from the list, or the list is too old to merge by. Null for one that isn't ready.
 */
export function mergeOf(entry: NextPull, inbox: Inbox, sent: readonly string[]): MergePull | string | null {
  const { pull } = entry;
  if (!isReady(entry)) return null;
  const { head } = pull;
  if (inbox.state !== "synced" || isOld(pull, inbox) || head === null) return "Merge when synced";
  if (isSent({ ...pull, head }, sent)) return "Merge sent";
  return { ...pull, head };
}

/** What stands for a draft the host has marked ready, until the list has it so. */
export const MARKED = "Marked ready" as const;

/**
 * The same of marking your own draft ready, or `can` when the dialog may ask; null for one that isn't a draft of yours. `marked` (by `keyOf`) has those the
 * host took, which stay drafts in the list until a sync.
 */
export function draftOf(
  { pull, group }: NextPull,
  inbox: Inbox,
  marked: readonly string[],
): "can" | typeof MARKED | "Mark ready when synced" | null {
  if (group !== "drafts") return null;
  if (marked.includes(keyOf(pull))) return MARKED;
  return inbox.state !== "synced" || isOld(pull, inbox) ? "Mark ready when synced" : "can";
}
