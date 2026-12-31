// The Library's example shelves (plan LB5): a made-up shop's templates, three in its repository and two of your own.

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
    projects: [{ folder: FOLDER, trusted: true, templates: on("project"), macros: [], tokens: [], problems: [] }],
  };
  const sources = Object.fromEntries(
    ALL.map((t) => [`${t.shelf === "own" ? "own" : FOLDER} ${t.file}`, fileOf(t.name, t.when, t.shown())]),
  );
  return { shelves, sources };
}
