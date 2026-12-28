// What a pull request is called wherever it is named. Browser-safe.

import type { PullKey } from "./inbox/inbox.js";
import type { Pull } from "./protocol.js";

export type Numbered = Pick<Pull, "id"> & { host?: Pull["host"] | undefined };

/** Its number as its host writes one: `!1482`, or `#87` on GitHub. */
export const numberOf = ({ host, id }: Numbered) => `${host === "github" ? "#" : "!"}${id}`;

/** Where the pull request with a key lives: GitHub numbers its repositories, and Azure DevOps gives each a GUID. */
export const hostOfKey = ({ repositoryId }: Pick<PullKey, "repositoryId">): "github" | undefined =>
  /^\d+$/.test(repositoryId) ? "github" : undefined;

/** The same as `numberOf`, for what is known of it by its key alone. */
export const numberOfKey = (key: Pick<PullKey, "repositoryId" | "id">) => `${hostOfKey(key) ? "#" : "!"}${key.id}`;
