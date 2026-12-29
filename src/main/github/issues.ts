// Work's items as the window asks for them, wherever they live (plan GH8): an issue on GitHub is asked of GitHub, and
// any other item of Azure DevOps. No Electron import: main passes both features in.

import type { AzureDevOps } from "@moonvane/azure-devops";
import type { ReplyDraft, Summary, TaskSuggestion, Unsent } from "@moonvane/azure-devops/protocol";
import { isObject } from "@moonvane/core/json-file";
import type { GitHub } from "@moonvane/github";
import { isIssue } from "@moonvane/github/protocol";
import type { IssueWrites } from "./issue-writes.js";

type DevOps = Pick<
  AzureDevOps,
  | "change"
  | "comment"
  | "createTasks"
  | "draftReply"
  | "dropWaiting"
  | "item"
  | "itemPicture"
  | "itemSprints"
  | "itemStates"
  | "knownItem"
  | "linkables"
  | "people"
  | "sendHeld"
  | "suggestTasks"
  | "sumUp"
  | "teammates"
  | "waiting"
>;
type Key = Parameters<DevOps["item"]>[0];
type Comment = Parameters<DevOps["comment"]>[1];
type Change = Parameters<DevOps["change"]>[1];
type Team = Parameters<DevOps["suggestTasks"]>[1];
type NewTasks = Parameters<DevOps["createTasks"]>[1];
type LinkAsk = Parameters<DevOps["linkables"]>[1];

export function bothItems(
  devOps: DevOps,
  gitHub: Pick<
    GitHub,
    | "createSubIssues"
    | "draftReply"
    | "issue"
    | "knownIssue"
    | "linkables"
    | "milestones"
    | "people"
    | "suggestSubIssues"
    | "sumUp"
    | "teammates"
  >,
  writes: Pick<IssueWrites, "change" | "comment" | "drop" | "has" | "sendHeld" | "states" | "waiting">,
) {
  return {
    comment: (key: Key, comment: Comment) =>
      isIssue(key) ? writes.comment(key, comment) : devOps.comment(key, comment),
    change: (key: Key, change: Change) => (isIssue(key) ? writes.change(key, change) : devOps.change(key, change)),
    states: (key: Key) => (isIssue(key) ? writes.states(key) : devOps.itemStates(key)),
    // An issue's milestone is its sprint (decision 2110).
    sprints: (key: Key) => (isIssue(key) ? gitHub.milestones(key) : devOps.itemSprints(key)),
    people: (key: Key) => (isIssue(key) ? gitHub.people(key) : devOps.people(key)),
    // On GitHub a pull request has a number among the issues', and `!` means nothing.
    linkables: (key: Key, ask: LinkAsk) => {
      if (!isIssue(key)) return devOps.linkables(key, ask);
      return ask.sign === "#" ? gitHub.linkables(key, ask.query) : [];
    },
    /** `discussion`: whether Claude may read what was said. */
    split: async (key: Key, team: Team, discussion: boolean): Promise<TaskSuggestion> => {
      if (!isIssue(key)) return devOps.suggestTasks(key, team);
      const issues = await gitHub.suggestSubIssues(key, discussion);
      return { tasks: issues.map((one) => ({ ...one, hours: null })), like: [], discussion };
    },
    draft: (key: Key, anyway: boolean): Promise<ReplyDraft> =>
      isIssue(key) ? gitHub.draftReply(key, anyway) : devOps.draftReply(key, anyway),
    sumUp: (key: Key, upTo: number): Promise<Summary | null> =>
      isIssue(key) ? gitHub.sumUp(key, upTo) : devOps.sumUp(key, upTo),
    teammates: (key: Key) => (isIssue(key) ? gitHub.teammates(key) : devOps.teammates(key)),
    createTasks: (key: Key, asked: NewTasks) => {
      if (!isIssue(key)) return devOps.createTasks(key, asked);
      const wanted = asked.tasks.map(({ title, text = "", who }) => ({ title, text, who }));
      return gitHub.createSubIssues(key, asked.children, wanted);
    },
    /** `lost`: why one place's can't be read, which mustn't hide the other's. */
    waiting: () => {
      const waits: Unsent[] = [];
      let lost: unknown = null;
      for (const place of [devOps, writes]) {
        try {
          waits.push(...place.waiting());
        } catch (err) {
          lost ??= err;
        }
      }
      return { waits, lost };
    },
    drop: (waits: string) => (writes.has(waits) ? writes.drop(waits) : devOps.dropWaiting(waits)),
    sendHeld: (waits: string) => (writes.has(waits) ? writes.sendHeld(waits) : devOps.sendHeld(waits)),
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

/** The repository to look for issues in, checked where it enters main; null for all you track. */
export function withinOf(value: unknown): string | null {
  const within = isObject(value) ? value.within : undefined;
  if (within === null || typeof within === "string") return within;
  throw new Error("Issues are searched in one repository, or in all you track");
}
