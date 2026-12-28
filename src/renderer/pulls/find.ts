// Finding pull requests in the list (plan PL6, board PL-find): the ones that hold every word typed, in the list's own
// order.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { numberOf } from "./host.js";
import { type NextPull, shortName } from "./next.js";

/** The words to look for; none for an empty box. */
export const wordsOf = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);

/** What of a pull request is searched: its title, number, who opened it, repository, branches and tasks. */
function textOf(p: InboxPull): string {
  const tasks = "error" in p.about ? [] : p.about.workItems.map((w) => `#${w.id} ${w.title ?? ""}`);
  return [p.title, numberOf(p), p.author.name, p.repository, p.source, p.target, ...tasks].join("\n").toLowerCase();
}

/** The entries that hold every word. */
export function foundIn(entries: NextPull[], words: string[]): NextPull[] {
  return entries.filter((e) => {
    const text = textOf(e.pull);
    return words.every((w) => text.includes(w));
  });
}

/** Whose they are, when they are one person's: "Both are Anna's." */
function whose(found: NextPull[]): string | null {
  const [first] = found;
  if (!first || found.some((e) => e.pull.author.id !== first.pull.author.id)) return null;
  const who = first.pull.group === "yours" ? "yours" : `${shortName(first.pull.author.name)}'s`;
  return found.length === 1 ? `It is ${who}.` : `${found.length === 2 ? "Both" : `All ${found.length}`} are ${who}.`;
}

/** The sentence over what was found, and the line under it. `of`: how many were searched. */
export function findLead(found: NextPull[], of: number, query: string): { lead: string; sub: string } {
  const people = new Set(found.map((e) => e.pull.author.id)).size;
  const builds =
    found.length === 2 && found[1]?.on && found[1].on === found[0]?.pull ? " The second builds on the first." : "";
  return {
    lead: `${found.length} of ${of} ${found.length === 1 ? "matches" : "match"} “${query.trim()}”`,
    sub: `${whose(found) ?? `They are from ${people} people.`}${builds}`,
  };
}
