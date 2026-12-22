// Pull requests that build on each other (plan PL5): one whose target is another open one's source branch.

import type { InboxPull } from "@moonvane/azure-devops/protocol";

/** Branches that live on. A release is a pull request from one of these, and what goes into them doesn't build on it. */
const LASTING = /^(main|master|trunk|dev|develop|development|test|staging|production|prod|release(s?\/.*)?)$/i;

const repo = (p: InboxPull) => `${p.organization}/${p.repositoryId}`;

/** The open pull request that `pull` builds on, among `pulls`; undefined for one that stands by itself. */
export function baseOf(pull: InboxPull, pulls: InboxPull[]): InboxPull | undefined {
  if (LASTING.test(pull.target)) return undefined;
  return pulls.find((p) => p !== pull && p.source === pull.target && repo(p) === repo(pull));
}

/** An item as it stands in a list: `on` is the one above that it builds on, `under` how many build on it. */
export type Stacked<T> = { item: T; on: InboxPull | null; under: number };

/** `items` in their order, each followed by those that build on it. In a loop, the one that comes first leads. */
export function stacked<T extends { pull: InboxPull }>(items: T[]): Stacked<T>[] {
  const pulls = items.map((i) => i.pull);
  const bases = new Map(items.map((i) => [i.pull, baseOf(i.pull, pulls)]));
  const placed = new Map<InboxPull, Stacked<T>>();
  const place = (item: T, on: InboxPull | null): number => {
    if (placed.has(item.pull)) return 0;
    const at: Stacked<T> = { item, on, under: 0 };
    placed.set(item.pull, at);
    for (const i of items) if (bases.get(i.pull) === item.pull) at.under += place(i, item.pull);
    return at.under + 1;
  };
  for (const i of items) if (!bases.get(i.pull)) place(i, null);
  for (const i of items) place(i, null);
  return [...placed.values()];
}
