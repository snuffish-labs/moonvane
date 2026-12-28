// What a sprint's items say about how it goes (plan DO3): what moves, what stands still, and the sentence on top. No
// hours: most teams don't fill them in.

import type { Sprint, SprintItem, SprintWork } from "@moonvane/azure-devops/protocol";
import type { SprintGroup, SprintLook } from "../../../shared/settings.js";

const DAY = 24 * 60 * 60_000;

/** When an item or one of its tasks last changed, ISO. */
export const movedAt = (item: SprintItem): string =>
  [item, ...item.tasks].reduce((last, w) => (w.changed > last ? w.changed : last), item.changed);

/** A time's calendar day where you are, `YYYY-MM-DD`. */
const dayOf = (time: number) => new Date(time).toLocaleDateString("sv-SE");

const daysSince = (time: string, now: number): number =>
  Math.round((Date.parse(dayOf(now)) - Date.parse(dayOf(Date.parse(time)))) / DAY);

/** Calendar days since an item moved, as its Moved column counts them. */
export const daysStill = (item: SprintItem, now: number): number => daysSince(movedAt(item), now);

/** How many days a task has stood still, judged as an item is; null for one that moves or is done. */
export const taskStill = (task: SprintWork, stillBefore: string, now: number): number | null =>
  task.category !== "finished" && dayOf(Date.parse(task.changed)) < stillBefore ? daysSince(task.changed, now) : null;

/** Yours: an item you have, or have a task of. */
export const isYours = (item: SprintItem): boolean => [item, ...item.tasks].some((w) => w.assigned?.me);

/** Who works on an item: who has it first, then who has its tasks, each once. */
export function peopleOf(item: SprintItem): NonNullable<SprintWork["assigned"]>[] {
  const people = new Map(
    [item, ...item.tasks].flatMap((w) => (w.assigned ? [[w.assigned.name, w.assigned] as const] : [])),
  );
  return [...people.values()];
}

export type Groups = { still: SprintItem[]; moving: SprintItem[]; done: SprintItem[] };

/** The items by what they need: the ones that stood still longest first, the rest in the backlog's order. */
export function groupsOf(items: SprintItem[], stillBefore: string): Groups {
  const groups: Groups = { still: [], moving: [], done: [] };
  for (const item of items) {
    if (item.category === "finished") groups.done.push(item);
    else if (dayOf(Date.parse(movedAt(item))) < stillBefore) groups.still.push(item);
    else groups.moving.push(item);
  }
  groups.still.sort((a, b) => movedAt(a).localeCompare(movedAt(b)));
  return groups;
}

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const inWords = (n: number) => WORDS[n] ?? String(n);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The sentence on top: how the sprint goes, for everyone or for what is yours. */
export function headline({ still, moving, done }: Groups, mine: boolean, now: number): string {
  const last = still.at(-1);
  if (last) {
    const days = inWords(daysStill(last, now));
    const what = `${capital(inWords(still.length))} ${still.length === 1 ? "item" : "items"}${mine ? " of yours" : ""}`;
    return still.length === 1
      ? `${what} hasn’t moved for ${days} days`
      : `${what} haven’t moved for ${days} days or more`;
  }
  const all = mine ? "Everything of yours" : "Everything";
  return moving.length === 0 && done.length > 0 ? `${all} is done` : `${all} moves`;
}

/** How a sprint shows: the sentence on top, the groups, and the done ones that wait on one line. */
export type Outlook = {
  lead: string;
  groups: { title: string; items: SprintItem[] }[];
  folded: SprintItem[];
  /** The items that stand still, whatever they are grouped by. */
  still: SprintItem[];
};

export const count = (n: number) => `${inWords(n)} ${n === 1 ? "item" : "items"}`;

function pastOutlook(name: string, items: SprintItem[]): Outlook {
  const done = items.filter((i) => i.category === "finished");
  const left = items.filter((i) => i.category !== "finished");
  const all = items.length === 1 ? "its one item" : `all ${count(items.length)}`;
  return {
    lead: `${name} finished ${left.length === 0 ? all : `${inWords(done.length)} of ${count(items.length)}`}`,
    groups: [
      { title: "Not finished", items: left },
      { title: "Done", items: done },
    ],
    folded: [],
    still: [],
  };
}

function comingOutlook(name: string, items: SprintItem[]): Outlook {
  const open = items.filter((i) => i.category !== "finished");
  // One that is under way was ready for whoever started it.
  const unready = open.filter((i) => i.category === "proposed" && i.missing);
  const aren = unready.length === 1 ? "that isn’t" : "that aren’t";
  return {
    lead:
      unready.length === 0 ? `Everything in ${name} is ready` : `${name} has ${count(unready.length)} ${aren} ready`,
    groups: [
      { title: "Not ready", items: unready },
      { title: "Ready", items: open.filter((i) => !unready.includes(i)) },
    ],
    folded: items.filter((i) => i.category === "finished"),
    still: [],
  };
}

/** `items` are the sprint's, or yours of them for `mine`. */
export function outlookOf(sprint: Sprint, items: SprintItem[], mine: boolean, now: number): Outlook {
  if (sprint.when === "past") return pastOutlook(sprint.name, items);
  if (sprint.when === "coming") return comingOutlook(sprint.name, items);
  const groups = groupsOf(items, sprint.stillBefore);
  return {
    lead: headline(groups, mine, now),
    groups: [
      { title: "Standing still", items: groups.still },
      { title: "Moving", items: groups.moving },
    ],
    folded: groups.done,
    still: groups.still,
  };
}

/** The rows under their titles, by `rank` first and then by name. */
function grouped(
  items: SprintItem[],
  titleOf: (item: SprintItem) => string,
  rank: (item: SprintItem) => number,
): Outlook["groups"] {
  const sorted = items.toSorted((a, b) => rank(a) - rank(b) || titleOf(a).localeCompare(titleOf(b)));
  return [...new Set(sorted.map(titleOf))].map((title) => ({
    title,
    items: sorted.filter((i) => titleOf(i) === title),
  }));
}

/** You first, then the others by name, and last what nobody has. */
const byPerson = (items: SprintItem[]) =>
  grouped(
    items,
    (i) => i.assigned?.name ?? "Nobody",
    (i) => (i.assigned ? (i.assigned.me ? 0 : 1) : 2),
  );

/** An outlook as the View menu asks for it. What is folded away stays so, whatever the rest is grouped by. */
export function arranged(outlook: Outlook, look: Pick<SprintLook, "group" | "done" | "bugsOnly">): Outlook {
  const keep = (items: SprintItem[]) =>
    items.filter((i) => (look.done || i.category !== "finished") && (!look.bugsOnly || i.type === "Bug"));
  const groups = outlook.groups.map((g) => ({ ...g, items: keep(g.items) }));
  const rows = groups.flatMap((g) => g.items);
  const by: Record<SprintGroup, () => Outlook["groups"]> = {
    progress: () => groups,
    person: () => byPerson(rows),
    epic: () =>
      grouped(
        rows,
        (i) => i.epic ?? "No epic",
        (i) => (i.epic === null ? 1 : 0),
      ),
    type: () =>
      grouped(
        rows,
        (i) => i.type,
        () => 0,
      ),
  };
  return { ...outlook, groups: by[look.group](), folded: keep(outlook.folded) };
}

export const isBare = ({ groups, folded }: Outlook): boolean =>
  folded.length === 0 && groups.every((g) => g.items.length === 0);

type Share = { done: number; all: number };

/** How much is done: tasks when every item has some, else items; a sprint that is over is judged by its items. */
export function doneOf(when: Sprint["when"], items: SprintItem[]): Share & { label: "Tasks" | "Items" } {
  const byTask = when !== "past" && items.every((i) => i.tasks.length > 0);
  const counted = byTask ? items.flatMap((i) => i.tasks) : items;
  return {
    label: byTask ? "Tasks" : "Items",
    done: counted.filter((w) => w.category === "finished").length,
    all: counted.length,
  };
}

/**
 * How far the current sprint is, after the sentence on top: in words, and as shares for its bars. `days` is null for
 * a sprint without dates. Null for any other sprint, whose sentence says it all.
 */
export function paceOf(
  sprint: Sprint,
  items: SprintItem[],
): { words: string; days: Share | null; work: Share & { label: string } } | null {
  if (sprint.when !== "current") return null;
  const work = doneOf(sprint.when, items);
  const days = sprint.days && { done: sprint.days.gone, all: sprint.days.all };
  const gone = days ? `, with ${days.done} of ${days.all} days gone` : "";
  return { words: `${work.done} of ${work.all} ${work.label.toLowerCase()} done${gone}.`, days, work };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The sprint's dates, `11 to 22 Jan` or `28 Dec to 8 Jan`; null when the team gave it none. */
export function datesOf({ start, finish }: Pick<Sprint, "start" | "finish">): string | null {
  if (!start || !finish) return null;
  const [from, to] = [start, finish].map((d) => ({
    day: Number(d.slice(8)),
    month: MONTHS[Number(d.slice(5, 7)) - 1],
  }));
  if (!from || !to) return null;
  return `${from.day}${from.month === to.month ? "" : ` ${from.month}`} to ${to.day} ${to.month}`;
}

/** The status bar's words while a sprint shows. */
export function sprintStatus({ name, when, items }: Sprint): string {
  if (items.length === 0) return `${name}, no items`;
  const { label, done, all } = doneOf(when, items);
  return `${name}, ${done} of ${all} ${label.toLowerCase()} done`;
}
