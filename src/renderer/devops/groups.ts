import type { ExplainedBuild, Work, WorkItemKey, WorkItemRow } from "@moonvane/azure-devops/protocol";
import type { Settings } from "../../shared/settings.js";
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

/** The failed builds of one row, the last to fail first: an item's, or one that is for none of your items. */
export type Failed = { item: WorkItemRow | null; builds: [ExplainedBuild, ...ExplainedBuild[]] };

/** Each failed build once: at the first of your items it is for, unless a session is open for one of them. */
function failedOf(
  all: readonly WorkItemRow[],
  sessions: readonly SessionEntry[],
  builds: readonly ExplainedBuild[],
): Failed[] {
  const rows: Failed[] = [];
  for (const build of builds) {
    const its = all.filter((i) => i.organization === build.organization && build.items.includes(i.id));
    if (its.some((i) => sessionFor(i, sessions))) continue;
    const [item = null] = its;
    const row = item && rows.find((r) => r.item === item);
    if (row) row.builds.push(build);
    else rows.push({ item, builds: [build] });
  }
  return rows;
}

export const NEEDS = "Needs you";
export const OLD = "Untouched for over a month";

/** An item in a map or a list of rows. */
export const keyOf = (i: WorkItemKey) => `${i.organization}/${i.id}`;

/** `failed` are the rows of Needs you whose build failed. Its `items` have a comment that waits for you. */
export type WorkGroup = { title: string; items: WorkItemRow[]; failed: Failed[] };

/**
 * Your open items by what they need from you, whatever each team calls its states: those whose build failed first, then
 * those of `asked`, the discussions that wait for you, then those with a session open, which may be fixing a build and
 * keep their place whatever waits on them.
 * An old one you kept as it is now stands among the others. Empty groups are left out.
 */
export function groupWork(
  all: readonly WorkItemRow[],
  now: number,
  sessions: readonly SessionEntry[],
  builds: readonly ExplainedBuild[],
  kept: Settings["keptItems"],
  asked: readonly WorkItemKey[],
): WorkGroup[] {
  const claude = all.filter((i) => sessionFor(i, sessions));
  const failed = failedOf(all, sessions, builds);
  // One with a session keeps the row that opens it, as one whose build failed does.
  const waits = all.filter(
    (i) => !claude.includes(i) && !failed.some((f) => f.item === i) && asked.some((d) => keyOf(d) === keyOf(i)),
  );
  const items = all.filter((i) => !claude.includes(i) && !waits.includes(i) && !failed.some((f) => f.item === i));
  const untouched = (i: WorkItemRow) => now - Date.parse(i.changed) > UNTOUCHED && kept[keyOf(i)] !== i.changed;
  const fresh = (category: WorkItemRow["category"]) => items.filter((i) => i.category === category && !untouched(i));
  return [
    { title: NEEDS, items: waits, failed },
    { title: "With Claude", items: claude },
    { title: "In progress", items: fresh("inProgress") },
    { title: "Next", items: fresh("proposed") },
    { title: "Waiting for others", items: fresh("resolved") },
    { title: OLD, items: items.filter(untouched) },
  ]
    .map((g) => ({ failed: [], ...g }))
    .filter((g) => g.items.length + g.failed.length > 0);
}

/** "a comment", "comments" or "3 comments": `counted` when another kind stands beside it. */
const some = (n: number, one: string, many: string, counted: boolean) =>
  n === 1 ? `a ${one}` : counted ? `${n} ${many}` : many;

/**
 * The view's sentence: what needs you, then how much is under way and how much comes next. Without anything that needs
 * you, the rest is all of it.
 */
export function headline(groups: readonly WorkGroup[]): { lead: string; rest: string | null } {
  const count = (title: string) => groups.find((g) => g.title === title)?.items.length ?? 0;
  const failed = groups.find((g) => g.title === NEEDS)?.failed.length ?? 0;
  const [asked, claude, ongoing, next] = [count(NEEDS), count("With Claude"), count("In progress"), count("Next")];
  const rest = [
    claude > 0 && `${claude} with Claude`,
    ongoing > 0 && `${ongoing} in progress`,
    next > 0 && `${next} to start next`,
  ]
    .filter(Boolean)
    .join(", ");
  if (failed + asked > 0) {
    const both = failed > 0 && asked > 0;
    const what = [
      asked > 0 && some(asked, "comment", "comments", both),
      failed > 0 && some(failed, "failed build", "failed builds", both),
    ].filter(Boolean);
    return {
      lead: `${failed + asked} ${failed + asked === 1 ? "needs" : "need"} you: ${what.join(" and ")}.`,
      rest: rest ? `Then ${rest}.` : null,
    };
  }
  if (rest === "") return { lead: "Nothing to start right now.", rest: null };
  return { lead: claude + ongoing === 0 ? `Nothing in progress, ${rest}.` : `${rest}.`, rest: null };
}

/** The sprint an item is in, by its own name; null for one in no sprint, whose path is only the project. */
export function sprintOf(item: Pick<WorkItemRow, "sprint">): string | null {
  const [, ...path] = item.sprint.split("\\");
  return path.at(-1) ?? null;
}

/** What the sidebar counts: your open items. */
export const workCount = (work: Work): number => (work.state === "synced" ? work.items.length : 0);

/** What the breadcrumb and the status bar say for a tab other than My work. */
export type TabWords = { crumb: string; status: string };

/** The status bar's words while DevOps shows, and the breadcrumb's while an item is open in it or another tab shows. */
export function workWords(
  work: Work,
  open: readonly OpenItem[],
  tab: TabWords | null,
): { status: string; crumb: string | null } {
  const item = open.at(-1);
  if (item) return { status: `#${item.id}`, crumb: `#${item.id} ${item.title}` };
  if (tab) return tab;
  if (work.state !== "synced") return { status: "Nothing read yet", crumb: null };
  return { status: work.items.length === 1 ? "1 open item" : `${work.items.length} open items`, crumb: null };
}
