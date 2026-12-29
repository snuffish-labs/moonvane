// The statuses an issue can be given (plan GH11): the repository's own where GitHub has turned issue statuses on, which is
// a public preview, and else open or closed with a reason.

import type { Json } from "../api/ask.js";
import type { IssueStatus } from "../protocol.js";
import { inside, listIn, nearOf, text } from "./issues.js";

/** Asked of a repository. */
export const STATUSES = "planningStatuses(first: 100) { nodes { id name category { key state } } }";
/** Asked of an issue. */
export const CAN = "viewerCanUpdate viewerCanSetStatus viewerCanClose viewerCanReopen";

/** What GitHub is sent for a status: the id of one, a reason to close, or nothing but that it is open again. */
type Sent = { status: string } | { close: "COMPLETED" | "NOT_PLANNED" | "DUPLICATE" } | "reopen" | null;
export type Status = IssueStatus & { send: Sent };

/** The field that names the issue a duplicate is one of. */
export const DUPLICATE_OF = "GitHub.DuplicateOf";
const NAMES_OTHER = { asks: [{ field: DUPLICATE_OF, name: "Duplicate of", values: [] }] };

const REASONS: Status[] = [
  { name: "Completed", category: "finished", send: { close: "COMPLETED" } },
  { name: "Not planned", category: "finished", removes: true, send: { close: "NOT_PLANNED" } },
  { name: "Duplicate", category: "finished", ...NAMES_OTHER, send: { close: "DUPLICATE" } },
];

/** One the repository has. `category` as `stateOf` has it for an issue in it. */
function statusOf(status: Json): Status {
  const name = text(status.name, "a status's name");
  const { key, state } = inside(status.category);
  return {
    name,
    category:
      state === "CLOSED"
        ? "finished"
        : key !== "started"
          ? "proposed"
          : name === "In review"
            ? "resolved"
            : "inProgress",
    ...(key === "duplicate" && NAMES_OTHER),
    ...(key === "not_planned" && { removes: true as const }),
    send: { status: text(status.id, "a status's id") },
  };
}

function othersOf(repository: Json, issue: Json): Status[] {
  const statuses = listIn(repository.planningStatuses);
  if (issue.viewerCanSetStatus === true && statuses.length > 0) return statuses.map(statusOf);
  if (issue.state === "CLOSED")
    return issue.viewerCanReopen === true ? [{ name: "Open", category: "proposed", send: "reopen" }] : [];
  return issue.viewerCanClose === true ? REASONS : [];
}

/** The status the issue has and those you can give it. */
export function goesOf(repository: Json, issue: Json, me: string): Status[] {
  const { state: name, category } = nearOf(issue, me);
  const others = othersOf(repository, issue);
  return others.some((s) => s.name === name) ? others : [{ name, category, send: null }, ...others];
}
