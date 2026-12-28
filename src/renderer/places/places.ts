// The places there are to choose between: those of everything the window has read.

import type { Discussions, ExplainedBuild, Inbox, Work } from "@moonvane/azure-devops/protocol";
import { fullName, type Place, placeOfItem, placeOfPull } from "../../shared/place.js";

/** `repositories`: those of a project in Azure DevOps that MoonVane has seen something of, by name. */
export type Choice = Place & { repositories: readonly string[] };

const itemsOf = <T>(read: { state: string } | { state: "synced"; items: readonly T[] }): readonly T[] =>
  "items" in read ? read.items : [];

/** Every place with something in it, the one with the most first. `others`: those of the sessions, by their folders. */
export function placesAmong(from: {
  work: Work;
  discussions: Discussions;
  inbox: Inbox;
  builds: readonly ExplainedBuild[];
  others: readonly Place[];
}): Choice[] {
  const seen = new Map<string, { place: Place; count: number; repositories: Set<string> }>();
  const see = (place: Place, repository?: string) => {
    const at = seen.get(place.id) ?? { place, count: 0, repositories: new Set<string>() };
    at.count += 1;
    if (repository !== undefined && repository !== place.name) at.repositories.add(repository);
    seen.set(place.id, at);
  };
  for (const item of itemsOf(from.work)) see(placeOfItem(item));
  for (const thread of itemsOf(from.discussions)) see(placeOfItem(thread));
  for (const pull of from.inbox.state === "synced" ? from.inbox.pulls : []) see(placeOfPull(pull), pull.repository);
  for (const build of from.builds) see(placeOfItem(build), build.repository);
  for (const place of from.others) see(place);
  const names = [...seen.values()].map(({ place }) => place.name);
  return [...seen.values()]
    .sort((a, b) => b.count - a.count || a.place.name.localeCompare(b.place.name))
    .map(({ place, repositories }) => ({
      id: place.id,
      name: names.filter((n) => n === place.name).length > 1 ? fullName(place) : place.name,
      repositories: [...repositories].sort(),
    }));
}
