// What a sprint's items say about how it goes (plan DO3): what moves, what stands still, and the sentence on top. No
// hours: most teams don't fill them in.

import type { Sprint, SprintItem, SprintWork } from "@moonvane/azure-devops/protocol";

const DAY = 24 * 60 * 60_000;

/** When an item or one of its tasks last changed, ISO. */
export const movedAt = (item: SprintItem): string =>
  [item, ...item.tasks].reduce((last, w) => (w.changed > last ? w.changed : last), item.changed);

/** A time's calendar day where you are, `YYYY-MM-DD`. */
const dayOf = (time: number) => new Date(time).toLocaleDateString("sv-SE");

/** Calendar days since an item moved, as its Moved column counts them. */
export const daysStill = (item: SprintItem, now: number): number =>
  Math.round((Date.parse(dayOf(now)) - Date.parse(dayOf(Date.parse(movedAt(item))))) / DAY);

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

/** How much is done: tasks when every item has some, else items. */
export function doneOf(items: SprintItem[]): { label: string; done: number; all: number } {
  const byTask = items.every((i) => i.tasks.length > 0);
  const counted = byTask ? items.flatMap((i) => i.tasks) : items;
  return {
    label: byTask ? "Tasks done" : "Items done",
    done: counted.filter((w) => w.category === "finished").length,
    all: counted.length,
  };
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
export function sprintStatus({ name, items }: Sprint): string {
  if (items.length === 0) return `${name}, no items`;
  const { label, done, all } = doneOf(items);
  return `${name}, ${done} of ${all} ${label.toLowerCase()}`;
}
