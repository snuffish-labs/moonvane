// What All items found in both places, as one list (decision 2057).

import type { FoundItem, FoundWork, WorkSearch } from "@moonvane/azure-devops/protocol";
import type { FoundIssues } from "@moonvane/github/protocol";

/** `rest`: how much was found beyond `items`. */
export type Found = Pick<FoundWork, "total" | "old"> & { items: readonly FoundItem[]; rest: { length: number } };
export type Pages = { work: FoundWork | null; issues: FoundIssues | null };

/** How far down each place's list was read, in the list's order; empty when it was read to its end. */
function readTo({ work, issues }: Pages, order: WorkSearch["order"]) {
  const last = (items: readonly FoundItem[], more: boolean) => (more ? (items.at(-1)?.[order] ?? "") : "");
  return {
    work: last(work?.items ?? [], !!work && work.rest.length > 0),
    issues: last(issues?.items ?? [], !!issues && issues.next !== null),
  };
}

/** The place to read more of: the one whose list was read least far. */
export function nextOf(pages: Pages, order: WorkSearch["order"]): "work" | "issues" {
  const to = readTo(pages, order);
  return to.issues > to.work ? "issues" : "work";
}

/**
 * Both lists in the order asked for, as far as both were read: an item further down might have one of the other place
 * over it that isn't read yet. Null when neither place was asked.
 */
export function bothFound(pages: Pages, order: WorkSearch["order"]): Found | null {
  const { work, issues } = pages;
  if (!issues) return work;
  const to = readTo(pages, order);
  const end = to.work > to.issues ? to.work : to.issues;
  const items = [...(work?.items ?? []), ...issues.items]
    .filter((i) => i[order] >= end)
    .sort((a, b) => b[order].localeCompare(a[order]));
  const total = (work?.total ?? 0) + issues.total;
  const old = work?.old == null && issues.old === null ? null : (work?.old ?? 0) + (issues.old ?? 0);
  return { total, old, items, rest: { length: end === "" ? 0 : total - items.length } };
}
