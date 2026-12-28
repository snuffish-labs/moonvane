// Where a work item lives (decisions 2057 and 2110): it changes the words GitHub has of its own and what GitHub has none
// of, such as sprints, and nothing else in Work.

import type {
  Builds,
  Discussion,
  Discussions,
  Kept,
  SyncFailure,
  Work,
  WorkItemDetails,
  WorkItemKey,
  WorkItemRow,
} from "@moonvane/azure-devops/protocol";
import { type GitHubState, isIssue } from "@moonvane/github/protocol";
import { waitsOnGitHub } from "../../shared/github-waits.js";
import { type Place, placeOfItem } from "../../shared/place.js";

type Key = Pick<WorkItemKey, "organization">;

export const onGitHub = isIssue;

export const hostOf = (item: Key) => (onGitHub(item) ? "GitHub" : "Azure DevOps");

export const there = (item: Key) => `${onGitHub(item) ? "on" : "in"} ${hostOf(item)}`;

/** What stands before its number wherever you write to it: its repository with the owner, or its project once that is known. */
export function whereOf(item: Key & { project: string }): string;
export function whereOf(item: Key & { project?: string }): string | undefined;
export function whereOf(item: Key & { project?: string }): string | undefined {
  return onGitHub(item) ? item.organization : item.project;
}

/** What the items under it are called where it lives. */
export const childrenOf = (item: Key) => (onGitHub(item) ? "sub-issues" : "tasks");

type Written = Pick<WorkItemDetails, "readOnly">;
/** Whether a comment can't be written to it. One you may only comment on takes yours. */
export const isClosedToYou = ({ readOnly }: Written) => readOnly === "item" || readOnly === "any";
/** Whether you can neither move nor edit it. */
export const isFixedForYou = ({ readOnly }: Written) => readOnly === "any" || readOnly === "changes";

/** Whether you may not edit its title and text, though you may be able to move it. */
export const isTextFixedForYou = (item: Written) => isFixedForYou(item) || item.readOnly === "text";

/** Your work in both places. */
export type BothWork = Work & {
  /** Whether GitHub is read beside Azure DevOps or alone; absent when it isn't. */
  gitHub?: "too" | "alone";
  /** The place whose first read is still on its way, while the list is the other's. */
  reading?: string;
  /** When GitHub was read, beside Azure DevOps' `at`. */
  gitHubAt?: string;
  /** What Azure DevOps alone has, when GitHub is read: its sprints, its sign-in and what is sent go by that. */
  azure?: Work;
};

/** What went wrong with GitHub, and what it left out. */
function failuresOf({ read, error }: Extract<GitHubState, { state: "on" }>): SyncFailure[] {
  const missing = read?.missingIssues ?? [];
  return [
    ...(error === null ? [] : [{ organization: "GitHub", error, partial: false }]),
    ...(missing.length === 0 ? [] : [{ organization: "GitHub", error: missing.join(" "), partial: true }]),
  ];
}

/**
 * The places your items are in, the one with the most of them first. The one that shows alone (`narrowed`) stays among
 * them with none.
 */
export function placesOf(items: readonly WorkItemRow[], narrowed: Place | null): (Place & { count: number })[] {
  const places = new Map<string, Place & { count: number }>();
  if (narrowed) places.set(narrowed.id, { ...narrowed, count: 0 });
  for (const i of items) {
    const at = placeOfItem(i);
    places.set(at.id, { ...at, count: (places.get(at.id)?.count ?? 0) + 1 });
  }
  return [...places.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** Those of `some` in the place that shows alone; null shows them all. */
export const inPlace = <T extends Parameters<typeof placeOfItem>[0]>(some: readonly T[], place: Place | null) =>
  place === null ? [...some] : some.filter((s) => placeOfItem(s).id === place.id);

/** What a tab's sync read, less what is in other places. */
export const readInPlace = <T extends BothWork | Discussions>(read: T, place: Place | null): T =>
  place !== null && read.state === "synced"
    ? { ...read, items: inPlace<WorkItemRow | Discussion>(read.items, place) }
    : read;

const NO_TROUBLE = { error: null, signInRefused: false, offline: false, next: null } as const;

/** How the list says that Azure DevOps failed: a refused sign-in and no network keep what you can do about them. */
function saidOf(azure: Kept<unknown>) {
  if (azure.state !== "failed") return { trouble: NO_TROUBLE, failed: [] };
  const { error, signInRefused, offline, next } = azure;
  if (signInRefused || offline) return { trouble: { error, signInRefused, offline, next }, failed: [] };
  return { trouble: NO_TROUBLE, failed: [{ organization: "Azure DevOps", error, partial: false }] };
}

/** Your issues, while Azure DevOps has no sign-in. */
function gitHubAlone(azure: Work, gitHub: Extract<GitHubState, { state: "on" }>): BothWork {
  const read = gitHub.read ?? gitHub.kept;
  if (read) {
    const [items, failures] = [read.issues, failuresOf(gitHub)];
    return { state: "synced", at: read.at, items, failures, ...NO_TROUBLE, gitHub: "alone", azure };
  }
  if (gitHub.error === null) return { state: "syncing", gitHub: "alone", azure };
  return { state: "failed", ...NO_TROUBLE, error: gitHub.error, gitHub: "alone", azure };
}

/**
 * Both places' items as one list. When only one of the two has a list, it shows, with what the other said over it, or
 * that it is still being read.
 */
export function bothWork(azure: Work, gitHub: GitHubState): BothWork {
  if (gitHub.state === "off") return azure;
  const { error } = gitHub;
  // Before the first read, what the last launch kept.
  const read = gitHub.read ?? gitHub.kept ?? null;
  const failures = failuresOf(gitHub);
  if (azure.state === "synced") {
    const items = [...azure.items, ...(read?.issues ?? [])].sort((a, b) => b.changed.localeCompare(a.changed));
    const reading = read === null && error === null ? { reading: "GitHub" } : {};
    return {
      ...azure,
      azure,
      gitHub: "too",
      items,
      failures: [...azure.failures, ...failures],
      ...reading,
      ...(read && { gitHubAt: read.at }),
    };
  }
  if (azure.state === "signed-out") return gitHubAlone(azure, gitHub);
  if (!read) return { ...azure, azure, gitHub: "too" };
  const { trouble, failed } = saidOf(azure);
  return {
    ...{ state: "synced", at: read.at, items: read.issues, failures: [...failed, ...failures], ...trouble },
    ...{ gitHub: "too", azure },
    ...(azure.state === "syncing" && { reading: "Azure DevOps" }),
  };
}

/**
 * What both places say waits for you, the newest first. While one of them has nothing to show, it is the other's, with
 * why.
 */
function both<T>(azure: Kept<T>, gitHub: Kept<T>, when: (item: T) => string): Kept<T> {
  if (gitHub.state === "signed-out") return azure;
  if (azure.state === "signed-out") return gitHub;
  if (azure.state === "synced" && gitHub.state === "synced") {
    const items = [...azure.items, ...gitHub.items];
    items.sort((a, b) => when(b).localeCompare(when(a)));
    return { ...azure, items, failures: [...azure.failures, ...gitHub.failures] };
  }
  const [read, other, name] = azure.state === "synced" ? [azure, gitHub, "GitHub"] : [gitHub, azure, "Azure DevOps"];
  if (read.state !== "synced") return azure;
  if (name === "Azure DevOps") {
    const { trouble, failed } = saidOf(other);
    return { ...read, ...trouble, failures: [...read.failures, ...failed] };
  }
  if (other.state !== "failed") return read;
  return { ...read, failures: [...read.failures, { organization: name, error: other.error, partial: false }] };
}

/** The discussions on your items in both places. One on a pull request is no item's, and shows in Needs you alone. */
export function bothDiscussions(azure: Discussions, gitHub: GitHubState): Discussions {
  const { discussions } = waitsOnGitHub(gitHub);
  const onIssues =
    discussions.state === "synced" ? { ...discussions, items: discussions.items.filter((d) => !d.pull) } : discussions;
  return both(azure, onIssues, (d) => d.comment.created);
}

export const bothBuilds = (azure: Builds, gitHub: GitHubState): Builds =>
  both(azure, waitsOnGitHub(gitHub).builds, (b) => b.finished);
