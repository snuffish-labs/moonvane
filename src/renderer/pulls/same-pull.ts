import type { ReviewPull } from "../../main/sessions/sessions.js";

type Key = Pick<ReviewPull, "organization" | "repositoryId" | "id">;

/** Whether two are the same pull request; ids repeat across organizations. */
export const samePull = (a: Key, b: Key) =>
  a.organization === b.organization && a.repositoryId === b.repositoryId && a.id === b.id;
