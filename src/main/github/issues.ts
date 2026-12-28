// Work's items as the window asks for them, wherever they live (plan GH8): an issue on GitHub is asked of GitHub, and
// any other item of Azure DevOps. No Electron import: main passes both features in.

import type { AzureDevOps } from "@moonvane/azure-devops";
import { isObject } from "@moonvane/core/json-file";
import type { GitHub } from "@moonvane/github";
import { isIssue } from "@moonvane/github/protocol";

type DevOps = Pick<AzureDevOps, "knownItem" | "item" | "itemPicture">;
type Key = Parameters<DevOps["item"]>[0];

export function bothItems(devOps: DevOps, gitHub: Pick<GitHub, "knownIssue" | "issue">) {
  return {
    known: (key: Key) => (isIssue(key) ? gitHub.knownIssue(key) : devOps.knownItem(key)),
    read: (key: Key) => (isIssue(key) ? gitHub.issue(key) : devOps.item(key)),
    picture: (organization: string, src: string) => {
      if (isIssue({ organization })) throw new Error("MoonVane doesn't show pictures from GitHub yet.");
      return devOps.itemPicture(organization, src);
    },
  };
}

/** Where a page of issues starts, checked where it enters main; null for the first. */
export function pageOf(value: unknown): string | null {
  const after = isObject(value) ? value.after : undefined;
  if (after === null || typeof after === "string") return after;
  throw new Error("A page of issues is asked for by where it starts");
}
