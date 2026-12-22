// What stands in each column of the sprint's board (plan DO7).

import type { SprintColumn, SprintItem, SprintWork } from "@moonvane/azure-devops/protocol";
import type { BoardGroup } from "../../../shared/settings.js";
import { count } from "./progress.js";

/** `number` is an item's; a group of a person's, or the only one, has none. */
type Group = { key: string; number: number | null; title: string; tasks: SprintWork[] };
export type Column = { name: string; count: number; groups: Group[] };

/** A task with the item it belongs to, or null for one on its own. */
type Card = { task: SprintWork; item: SprintItem | null };

const cardsOf = (item: SprintItem): Card[] => [
  ...(item.column === null ? [] : [{ task: item, item: null }]),
  ...item.tasks.map((task) => ({ task, item })),
];

const rankOf = ({ task }: Card) => (task.assigned ? (task.assigned.me ? 0 : 1) : 2);
const nameOf = ({ task }: Card) => task.assigned?.name ?? "Nobody";

/** You first, then the others by name, and last what nobody has; or the tasks on their own after the items'. */
const SORTS: Record<BoardGroup, (a: Card, b: Card) => number> = {
  item: (a, b) => Number(a.item === null) - Number(b.item === null),
  person: (a, b) => rankOf(a) - rankOf(b) || nameOf(a).localeCompare(nameOf(b)),
  nothing: () => 0,
};

const groupOf: Record<BoardGroup, (card: Card) => Omit<Group, "tasks">> = {
  item: ({ item }) => ({ key: String(item?.id), number: item?.id ?? null, title: item?.title ?? "No item" }),
  person: (card) => ({ key: nameOf(card), number: null, title: nameOf(card) }),
  nothing: () => ({ key: "all", number: null, title: "" }),
};

function groupsOf(cards: Card[], by: BoardGroup): Group[] {
  const groups = new Map<string, Group>();
  for (const card of cards.toSorted(SORTS[by])) {
    const head = groupOf[by](card);
    const group = groups.get(head.key) ?? { ...head, tasks: [] };
    group.tasks.push(card.task);
    groups.set(head.key, group);
  }
  return [...groups.values()];
}

/** The board's columns: `bare` says which items it leaves out, as only a task has a place on it. */
export function boardOf(
  columns: SprintColumn[],
  items: SprintItem[],
  { mine, group }: { mine: boolean; group: BoardGroup },
): { open: Column[]; done: Column[]; bare: string } {
  const cards = items.flatMap(cardsOf).filter((c) => !mine || c.task.assigned?.me);
  const columnOf = ({ name }: SprintColumn): Column => {
    const here = cards.filter((c) => c.task.column === name);
    return { name, count: here.length, groups: groupsOf(here, group) };
  };
  const without = items.filter((i) => i.column === null && i.tasks.length === 0).length;
  const has = without === 1 ? "has no tasks, so it shows" : "have no tasks, so they show";
  const said = count(without);
  return {
    open: columns.filter((c) => !c.done).map(columnOf),
    done: columns.filter((c) => c.done).map(columnOf),
    bare: without === 0 ? "" : `${said.charAt(0).toUpperCase()}${said.slice(1)} ${has} only under Items.`,
  };
}
