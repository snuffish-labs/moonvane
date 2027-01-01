// The Library's example shelves (plans LB5 and LB8): a made-up shop's templates, three in its repository and two of your
// own, and the macros and tokens of its kit.

import type { Shelves, Template } from "../../shared/templates.js";
import type { BridgeData } from "./bridge.js";
import { FOLDER } from "./demo-data.js";
import { flow, header, late, QUESTIONS, slow, surface } from "./stage-data.js";

const DAY = 24 * 3_600_000;

type Shown = ReturnType<typeof surface>;

/** A template's file as Save as template writes it: its name, what it is for, the data it showed, then the surface. */
const fileOf = (name: string, when: string, { dsl, item }: Shown) =>
  [
    `# template: ${name}`,
    `# when: ${when}`,
    ...(Object.keys(item.data).length > 0 ? [`# $data: ${JSON.stringify(item.data)}`] : []),
    dsl,
  ].join("\n");

const ALL: { shelf: "project" | "own"; file: string; name: string; when: string; days: number; shown: () => Shown }[] =
  [
    {
      ...{ shelf: "project", file: "late-orders-by-week.kdl", name: "Late orders by week", days: 2, shown: late },
      when: "Shipped and late orders a day as bars, and the day that stands out.",
    },
    {
      ...{ shelf: "project", file: "how-an-order-ships.kdl", name: "How an order ships", days: 7, shown: flow },
      when: "The steps from cart to doorstep. For questions about where an order gets stuck.",
    },
    {
      ...{ shelf: "project", file: "slowest-pages.kdl", name: "Slowest pages", days: 21, shown: slow },
      when: "A table of the slowest pages, and the code behind the worst one.",
    },
    {
      ...{ shelf: "own", file: "two-options.kdl", name: "Two options to choose from", days: 4, shown: header },
      when: "Two options side by side, with a score for each.",
    },
    {
      ...{ shelf: "own", file: "open-questions.kdl", name: "Open questions", days: 14 },
      shown: () => surface(QUESTIONS),
      when: "What only you can decide, a row each, with what Claude would pick.",
    },
  ];

/** The shop's `macros.kdl`. The second reads inside the order it is given, so nothing made up can stand for it. */
const MACROS_SOURCE = [
  'define "stat" params=["label" "value"] { card title=$param.label { text $param.value } }',
  'define "order-row" params=["order"] { text $param.order.total }',
].join("\n");
const MACROS: Shelves["projects"][number]["macros"] = [
  { name: "stat", params: ["label", "value"] },
  { name: "order-row", params: ["order"] },
];

const TOKENS: Shelves["projects"][number]["tokens"] = [
  { name: "--brand", value: "#0a7c66" },
  { name: "--brand-ink", value: "#064e40" },
  { name: "--ground", value: "#fbfaf7" },
  { name: "--ink", value: "#1c1b19" },
  { name: "--ink-quiet", value: "#6b6861" },
  { name: "--edge", value: "#e4e1d9" },
  { name: "--late", value: "#c2410c" },
  { name: "--corner", value: "6px" },
  { name: "--corner-card", value: "10px" },
  { name: "--gap", value: "12px" },
  { name: "--font", value: "Inter, system-ui, sans-serif" },
  { name: "--font-code", value: "JetBrains Mono, monospace" },
];

/** The shelves at `now`, and each template's source as the example's bridge keeps it. */
export function libraryShelves(now: number): NonNullable<BridgeData["templates"]> {
  const on = (shelf: "project" | "own"): Template[] =>
    ALL.filter((t) => t.shelf === shelf).map(({ file, name, when, days }) => ({
      ...{ file, name, when, told: true, problem: null },
      ...{ changed: now - 30 * DAY, used: now - days * DAY },
    }));
  const shelves: Shelves = {
    own: on("own"),
    ownProblem: null,
    projects: [
      {
        ...{ folder: FOLDER, trusted: true, templates: on("project"), tokens: TOKENS, problems: [] },
        ...{ macros: MACROS, macrosSource: MACROS_SOURCE },
      },
    ],
  };
  const sources = Object.fromEntries(ALL.map((t) => [t.file, fileOf(t.name, t.when, t.shown())]));
  return { shelves, sources };
}
