import type { Work, WorkItemRow } from "@moonvane/azure-devops/protocol";
import type { OpenItem } from "./item/WorkItemPage.js";

/** An item that nobody has changed for this long is asked about apart from the rest. */
const UNTOUCHED = 30 * 24 * 60 * 60_000;

export type WorkGroup = { title: string; items: WorkItemRow[] };

/** Your open items by what they need from you, whatever each team calls its states; empty groups are left out. */
export function groupWork(items: readonly WorkItemRow[], now: number): WorkGroup[] {
  const untouched = (i: WorkItemRow) => now - Date.parse(i.changed) > UNTOUCHED;
  const fresh = (category: WorkItemRow["category"]) => items.filter((i) => i.category === category && !untouched(i));
  return [
    { title: "In progress", items: fresh("inProgress") },
    { title: "Next", items: fresh("proposed") },
    { title: "Waiting for others", items: fresh("resolved") },
    { title: "Untouched for over a month", items: items.filter(untouched) },
  ].filter((g) => g.items.length > 0);
}

/** The view's sentence: how much is under way and how much comes next. */
export function headline(groups: readonly WorkGroup[]): string {
  const count = (title: string) => groups.find((g) => g.title === title)?.items.length ?? 0;
  const [ongoing, next] = [count("In progress"), count("Next")];
  if (ongoing + next === 0) return "Nothing to start right now";
  if (ongoing === 0) return `Nothing in progress, ${next} to start next`;
  return next === 0 ? `${ongoing} in progress` : `${ongoing} in progress, ${next} to start next`;
}

/** The sprint an item is in, by its own name; null for one in no sprint, whose path is only the project. */
export function sprintOf(item: Pick<WorkItemRow, "sprint">): string | null {
  const [, ...path] = item.sprint.split("\\");
  return path.at(-1) ?? null;
}

/** What the sidebar counts: your open items. */
export const workCount = (work: Work): number => (work.state === "synced" ? work.items.length : 0);

/** What the breadcrumb and the status bar say for the sprint DevOps shows. */
export type SprintWords = { crumb: string; status: string };

/** The status bar's words while DevOps shows, and the breadcrumb's while an item is open in it or the sprint shows. */
export function workWords(
  work: Work,
  open: readonly OpenItem[],
  sprint: SprintWords | null,
): { status: string; crumb: string | null } {
  const item = open.at(-1);
  if (item) return { status: `#${item.id}`, crumb: `#${item.id} ${item.title}` };
  if (sprint) return sprint;
  if (work.state !== "synced") return { status: "Nothing read yet", crumb: null };
  return { status: work.items.length === 1 ? "1 open item" : `${work.items.length} open items`, crumb: null };
}
