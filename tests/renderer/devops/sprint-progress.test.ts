import type { SprintCategory, SprintItem, SprintWork } from "@moonvane/azure-devops/protocol";
import { describe, expect, it } from "vitest";
import {
  datesOf,
  daysStill,
  doneOf,
  groupsOf,
  headline,
  isYours,
} from "../../../src/renderer/devops/sprint/progress.js";

const NOW = new Date(2027, 0, 19, 10).getTime();
/** Local noon on a January day, so the day is the same in every time zone the tests run in. */
const jan = (day: number) => new Date(2027, 0, day, 12).toISOString();

const work = (id: number, day: number, category: SprintCategory = "inProgress", me = false): SprintWork => ({
  id,
  type: "Task",
  title: `Item ${id}`,
  state: "Doing",
  category,
  assigned: { name: "Ana", me },
  changed: jan(day),
  blocked: false,
  column: null,
  url: "",
});
const item = (id: number, day: number, category?: SprintCategory, tasks: SprintWork[] = []): SprintItem => ({
  ...work(id, day, category),
  tasks,
  epic: null,
});
const ids = (items: SprintItem[]) => items.map((i) => i.id);

describe("how a sprint goes", () => {
  it("puts what stood still longest first, and lets a task's move count for its item", () => {
    const groups = groupsOf(
      [
        item(1, 13),
        item(2, 11),
        item(3, 4, "inProgress", [work(30, 18)]),
        item(4, 14, "proposed"),
        item(5, 4, "finished"),
      ],
      "2027-01-14",
    );
    expect([ids(groups.still), ids(groups.moving), ids(groups.done)]).toEqual([[2, 1], [3, 4], [5]]);
  });

  it("says it in one sentence", () => {
    const say = (items: SprintItem[], mine = false) => headline(groupsOf(items, "2027-01-14"), mine, NOW);
    expect(say([item(1, 13), item(2, 18)])).toBe("One item hasn’t moved for six days");
    expect(say([item(1, 13), item(2, 5)])).toBe("Two items haven’t moved for six days or more");
    expect(say([item(1, 13)], true)).toBe("One item of yours hasn’t moved for six days");
    expect(say([item(1, 18), item(2, 5, "finished")])).toBe("Everything moves");
    expect(say([item(2, 5, "finished")], true)).toBe("Everything of yours is done");
  });

  it("counts calendar days since a move, whatever the time of day", () => {
    expect(daysStill(item(1, 18), NOW)).toBe(1);
    expect(daysStill(item(1, 19), NOW)).toBe(0);
  });

  it("counts tasks, or items when some have none", () => {
    const split = item(1, 18, "inProgress", [work(10, 18, "finished"), work(11, 18)]);
    expect(doneOf("current", [split])).toEqual({ label: "Tasks done", done: 1, all: 2 });
    expect(doneOf("current", [split, item(2, 18, "finished")])).toEqual({ label: "Items done", done: 1, all: 2 });
  });

  it("is yours by the item or by one of its tasks", () => {
    expect(isYours(item(1, 18))).toBe(false);
    expect(isYours(item(1, 18, "inProgress", [work(10, 18, "proposed", true)]))).toBe(true);
  });
});

it("names a month once when the sprint stays in it", () => {
  expect(datesOf({ start: "2027-01-11", finish: "2027-01-22" })).toBe("11 to 22 Jan");
  expect(datesOf({ start: "2026-12-28", finish: "2027-01-08" })).toBe("28 Dec to 8 Jan");
  expect(datesOf({ start: null, finish: null })).toBeNull();
});
