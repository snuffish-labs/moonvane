import type { FailedBuild, Work, WorkItemRow } from "@moonvane/azure-devops/protocol";
import type { SessionEntry } from "../window/Window.js";
import type { OpenItem } from "./item/WorkItemPage.js";

/** An item that nobody has changed for this long is asked about apart from the rest. */
const UNTOUCHED = 30 * 24 * 60 * 60_000;

export type WorkGroup = { title: string; items: WorkItemRow[] };

/** The session that is open for an item: one that runs and isn't marked done. */
export const sessionFor = (item: WorkItemRow, sessions: readonly SessionEntry[]) =>
  sessions.find((s) => s.item?.id === item.id && s.item.organization === item.organization && !s.done && !s.stopped);

/**
 * Your open items by what they need from you, whatever each team calls its states, those Claude has a session for
 * first; empty groups are left out.
 */
export function groupWork(all: readonly WorkItemRow[], now: number, sessions: readonly SessionEntry[]): WorkGroup[] {
  const items = all.filter((i) => !sessionFor(i, sessions));
  const untouched = (i: WorkItemRow) => now - Date.parse(i.changed) > UNTOUCHED;
  const fresh = (category: WorkItemRow["category"]) => items.filter((i) => i.category === category && !untouched(i));
  return [
    { title: "With Claude", items: all.filter((i) => !items.includes(i)) },
    { title: "In progress", items: fresh("inProgress") },
    { title: "Next", items: fresh("proposed") },
    { title: "Waiting for others", items: fresh("resolved") },
    { title: "Untouched for over a month", items: items.filter(untouched) },
  ].filter((g) => g.items.length > 0);
}

/** Whether a branch's name has the item's number in it, as `feature/9052-mask-logs` has. */
const names = (branch: string, { id }: WorkItemRow) => new RegExp(`(?<!\\d)${id}(?!\\d)`).test(branch);

/** The failed builds that wait for you, each with your item its branch names; not one whose item Claude works on. */
export const failedFor = (
  builds: readonly FailedBuild[],
  items: readonly WorkItemRow[],
  sessions: readonly SessionEntry[],
): { build: FailedBuild; item: WorkItemRow | null }[] =>
  builds
    .map((build) => ({
      build,
      item:
        items.find(
          (i) => i.organization === build.organization && i.project === build.project && names(build.branch, i),
        ) ?? null,
    }))
    .filter(({ item }) => !item || !sessionFor(item, sessions));

/** The view's sentence: what failed, how much is under way and how much comes next. */
export function headline(groups: readonly WorkGroup[], failed: number): string {
  if (failed > 0) {
    const rest = groups.length > 0 ? `. ${headline(groups, 0)}` : "";
    return `${failed === 1 ? "A build" : `${failed} builds`} failed${rest}`;
  }
  const count = (title: string) => groups.find((g) => g.title === title)?.items.length ?? 0;
  const [claude, ongoing, next] = [count("With Claude"), count("In progress"), count("Next")];
  if (claude > 0)
    return [`${claude} with Claude`, ongoing > 0 && `${ongoing} in progress`, next > 0 && `${next} to start next`]
      .filter(Boolean)
      .join(", ");
  if (ongoing + next === 0) return "Nothing to start right now";
  if (ongoing === 0) return `Nothing in progress, ${next} to start next`;
  return next === 0 ? `${ongoing} in progress` : `${ongoing} in progress, ${next} to start next`;
}

/** The sprint an item is in, by its own name; null for one in no sprint, whose path is only the project. */
export function sprintOf(item: { sprint: string }): string | null {
  const [, ...path] = item.sprint.split("\\");
  return path.at(-1) ?? null;
}

/** What the sidebar counts: your open items. */
export const workCount = (work: Work): number => (work.state === "synced" ? work.items.length : 0);

/** The status bar's words while DevOps shows, and the breadcrumb's while an item is open in it. */
export function workWords(work: Work, open: readonly OpenItem[]): { status: string; crumb: string | null } {
  const item = open.at(-1);
  if (item) return { status: `#${item.id}`, crumb: `#${item.id} ${item.title}` };
  if (work.state !== "synced") return { status: "Nothing read yet", crumb: null };
  return { status: work.items.length === 1 ? "1 open item" : `${work.items.length} open items`, crumb: null };
}
