// Where each thing that waits on you belongs, so that Needs you can show one place alone (decision 2218).

import type { Inbox } from "@moonvane/azure-devops/protocol";
import { hostOfKey } from "@moonvane/pulls/protocol";
import type { Entry } from "../../shared/cards.js";
import { inAzure, onGitHub, type Place, placeOfItem, placeOfPull } from "../../shared/place.js";
import { keyOf } from "../pulls/next.js";
import type { SessionSnapshot } from "../session/session-views.js";

type Sessions = readonly Pick<SessionSnapshot, "info">[];

/** A cloud session's repository: `owner/name` on GitHub, or `dev.azure.com/organization/project/repository`. */
function placeInCloud(repository: string): Place | null {
  const [first = "", second, project] = repository.split("/");
  if (second === undefined) return null;
  return project === undefined ? onGitHub(first, second) : inAzure(second, project);
}

/** The place of what waits; null when that isn't known, such as a pull request the list no longer has. */
export function belongsTo(entry: Entry, inbox: Inbox, sessions: Sessions): Place | null {
  const listed = (key: Parameters<typeof keyOf>[0]) => {
    const pull = inbox.state === "synced" && inbox.pulls.find((p) => keyOf(p) === keyOf(key));
    return pull ? placeOfPull(pull) : null;
  };
  const inSession = (id: string) => {
    const info = sessions.find((s) => s.info.id === id)?.info;
    const pull = info?.pull ?? info?.own;
    if (!pull) return info?.place ?? null;
    // Only one in Azure DevOps needs the list, which has its project.
    return hostOfKey(pull) === "github" ? onGitHub(pull.organization, pull.repository) : listed(pull);
  };
  if ("sessionId" in entry) return inSession(entry.sessionId);
  if ("plan" in entry) return inSession(entry.plan.sessionId);
  if ("asked" in entry) return inSession(entry.asked.sessionId);
  if ("decided" in entry) return inSession(entry.decided.sessionId);
  if ("push" in entry) return inSession(entry.push.sessionId);
  if ("cloud" in entry) return placeInCloud(entry.cloud.repository);
  if ("comments" in entry) {
    const [{ organization, repositoryId, pull }] = entry.comments;
    return listed({ organization, repositoryId, id: pull });
  }
  return placeOfItem("mention" in entry ? entry.mention : entry.build);
}

/** What waits in `place`, and what waits away from it or nobody knows where; all of it is here with no place picked. */
export type Split = { here: readonly Entry[]; away: readonly Entry[] };

export function splitAt(place: Place | null, waiting: readonly Entry[], inbox: Inbox, sessions: Sessions): Split {
  if (!place) return { here: waiting, away: [] };
  const isHere = (e: Entry) => belongsTo(e, inbox, sessions)?.id === place.id;
  return { here: waiting.filter(isHere), away: waiting.filter((e) => !isHere(e)) };
}
