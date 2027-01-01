// The Library's example drafts (plan LB11): a template for a week's late orders, drawn and with two more weeks to try it
// with, and one that was only described.

import type { BridgeData } from "./bridge.js";
import { FOLDER } from "./demo-data.js";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

const week = (shipped: number[], late: number[]) =>
  ["Mon", "Tue", "Wed", "Thu", "Fri"].map((day, i) => ({ day, shipped: shipped[i] ?? 0, late: late[i] ?? 0 }));

const LAST_WEEK = {
  week: week([42, 51, 38, 57, 49], [6, 4, 11, 2, 5]),
  note: "Wednesday stands out: the van came two hours late.",
};

/** The draft's source, as Claude draws it: a template asks for its numbers, so they are data and not part of it. */
export const LATE_DRAFT = [
  `# $data: ${JSON.stringify(LAST_WEEK)}`,
  'surface "late" title="Late orders by week" slot=stage {',
  '  chart kind=bar from=$data.week x="day" series=["shipped", "late"] label="Orders a day"',
  "  text $data.note",
  "}",
].join("\n");

/** The draft that is drawn. */
export const LATE_ID = "1f0c2d3e-4a5b-4c6d-8e7f-901a2b3c4d5e";

export const shopDrafts = (now: number): NonNullable<BridgeData["templateDrafts"]> => [
  {
    ...{ id: LATE_ID, asked: "A template for a week's late orders. Bars a day, and say which day stands out." },
    ...{
      of: null,
      untouched: false,
      folder: FOLDER,
      title: "Late orders by week",
      drawn: true,
      changed: now - 2 * MIN,
      problem: null,
      unkept: null,
    },
    ...{ dsl: LATE_DRAFT, shown: "Last week" },
    mine: false,
    others: [
      {
        name: "Week 51",
        data: { week: week([61, 44, 52, 48, 70], [3, 9, 2, 4, 14]), note: "Friday stands out: 14 of 70 were late." },
      },
      { name: "No orders", data: { week: week([], []), note: "No orders this week." } },
    ],
  },
  {
    ...{
      id: "2a1b3c4d-5e6f-4a7b-9c8d-0e1f2a3b4c5d",
      asked: "Refund reasons\nWhy orders come back, the most common first.",
    },
    ...{ of: null, untouched: false, folder: null, title: null, drawn: false, changed: now - 3 * DAY, problem: null },
    ...{ unkept: null, dsl: "", shown: null, others: [], mine: false },
  },
];

/** Claude draws the draft that was started last, as its session hands it on. */
export const drawsDraft = () => {
  const { moonvane, draws } = window as Window & { draws?: (id: string, dsl: string) => void };
  void moonvane.templateDrafts.list().then(([draft]) => draft && draws?.(draft.id, LATE_DRAFT));
};
