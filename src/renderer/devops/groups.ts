import type { Work, WorkItemKey, WorkItemRow } from "@moonvane/azure-devops/protocol";
import type { SessionEntry } from "../window/Window.js";
import type { OpenItem } from "./item/WorkItemPage.js";

/** An item that nobody has changed for this long is asked about apart from the rest. */
const UNTOUCHED = 30 * 24 * 60 * 60_000;

/** Every session of the sidebar's rows, oldest first in each: those of a plan's earlier phases stand newest first. */
export const allSessions = (entries: readonly SessionEntry[]): SessionEntry[] =>
  entries.flatMap((e) => [...(e.earlierPhases ?? []).toReversed(), e]);

/** The sessions started from an item, the newest first. */
export const sessionsOf = ({ organization, id }: WorkItemKey, sessions: readonly SessionEntry[]) =>
  sessions.filter((s) => s.item?.id === id && s.item.organization === organization).toReversed();

/** The session that is open for an item, the newest one: it runs or is starting, and isn't marked done. */
export const sessionFor = (item: WorkItemKey, sessions: readonly SessionEntry[]) =>
  sessionsOf(item, sessions).find((s) => !s.done && (!s.stopped || s.starting === true));

export type WorkGroup = { title: string; items: WorkItemRow[] };

/**
 * Your open items by what they need from you, whatever each team calls its states, those with a session open first; empty
 * groups are left out.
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

/** The view's sentence: how much is under way and how much comes next. */
export function headline(groups: readonly WorkGroup[]): string {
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
