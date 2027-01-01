// The templates the example's shop keeps (plan LB): three with the project, two of your own, as boards LB-stage and
// LB-home show them. Made of the surfaces the stage's demonstrations open.

import { printSurface } from "@moonvane/dsl";
import type { Template, WorktreeShelf } from "../../shared/templates.js";
import type { BridgeData } from "./bridge.js";
import { FOLDER } from "./demo-data.js";
import { flow, header, late, QUESTIONS, slow, surface } from "./stage-data.js";

type Kept = { file: string; name: string; when: string; used: number | null; of: ReturnType<typeof surface> };

const PROJECT: Kept[] = [
  {
    ...{ file: "late-orders-by-week.kdl", name: "Late orders by week", used: 3, of: late() },
    when: "Shipped and late orders a day as bars, and the day that stands out.",
  },
  {
    ...{ file: "how-an-order-ships.kdl", name: "How an order ships", used: 2, of: flow() },
    when: "The steps from cart to doorstep. For questions about where an order gets stuck.",
  },
  {
    ...{ file: "slowest-pages.kdl", name: "Slowest pages", used: null, of: slow() },
    when: "A table of the slowest pages, and the code behind the worst one.",
  },
];
const OWN: Kept[] = [
  {
    ...{ file: "two-options-to-choose-from.kdl", name: "Two options to choose from", used: 1, of: header() },
    when: "Two options side by side, with a score for each.",
  },
  {
    ...{ file: "three-open-questions.kdl", name: "Three open questions", used: null, of: surface(QUESTIONS) },
    when: "Questions to settle before the work starts, each with what Claude recommends.",
  },
];

const listed = ({ file, name, when, used }: Kept): Template => ({
  ...{ file, name, when, used, told: true, changed: 1, problem: null },
});
/** A template's file: the two comment lines it is listed by, then the surface with its example data. */
const source = ({ name, when, of }: Kept) =>
  `# template: ${name}\n# when: ${when}\n${printSurface(of.item.surface, of.item.data)}`;

/** The shop's two shelves, for a window whose first session works in the shop's folder. */
export const shopTemplates = (): NonNullable<BridgeData["templates"]> => ({
  shelves: {
    own: OWN.map(listed),
    ownProblem: null,
    projects: [
      { ...{ folder: FOLDER, trusted: true, macros: [], tokens: [], problems: [] }, templates: PROJECT.map(listed) },
    ],
  },
  sources: Object.fromEntries([...PROJECT, ...OWN].map((kept) => [kept.file, source(kept)])),
});

/** The worktree MoonVane made of the shop for the branch `late-orders` (boards LB-stage-worktree and LB-save-worktree). */
const TREE = "/Users/me/Library/Application Support/MoonVane/worktrees/shop-web-1a2b3c4d/late-orders";

/** `shop`, whose first session works in that worktree. It saved Late orders by week there, which the shop doesn't have yet. */
export function inWorktree(shop: BridgeData): BridgeData {
  const templates = shopTemplates();
  const [late, ...rest] = PROJECT.map(listed);
  const project = templates.shelves.projects[0];
  const first = shop.sessions?.[0];
  if (!late || !project || !first) throw new Error("The shop has no session or no templates");
  const worktree: WorktreeShelf = {
    ...{ ...project, folder: TREE, repository: FOLDER, checkout: FOLDER, branch: "late-orders" },
    shared: rest.map((t) => t.file),
    behind: [],
  };
  const shelves = { ...templates.shelves, projects: [{ ...project, templates: rest }], worktree };
  const said = JSON.parse(JSON.stringify(shop.said?.[first.id] ?? []).replaceAll(`"${FOLDER}"`, `"${TREE}"`));
  const its = {
    cwd: TREE,
    worktreeOf: { checkout: FOLDER, folder: FOLDER },
    branch: { name: "late-orders", pushed: false },
  };
  return {
    ...shop,
    sessions: [{ ...first, ...its }, ...(shop.sessions ?? []).slice(1)],
    said: { ...shop.said, [first.id]: said },
    templates: { ...templates, shelves },
  };
}
