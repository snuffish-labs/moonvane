// What to do to the work items when a session's pull request opens or is merged (plan DO16): link it, and move its
// tasks. Only suggested here: the window sends what you leave ticked (decision 0059). No Electron import.

import { isObject } from "@moonvane/core/json-file";
import { DevOpsRefused, getJson, type PullRef } from "../api/get.js";
import type { ItemPull, WorkItemDetails, WorkItemKey } from "./item.js";
import type { StateChoice } from "./moves.js";
import type { Move } from "./write.js";

/** What a change is made to, as its row says it; `of` is who it is assigned to when that isn't you. */
type On = WorkItemKey & { title: string; url: string; of: string | null };

/** One thing to send. `hours`: what is left on the item, in which field; it can go to 0 with the move. */
export type FollowChange =
  | { kind: "link"; item: On }
  | { kind: "move"; item: On; move: Move & { what: "state" }; hours: { left: number; field: string } | null };

/** `stays`: the item the tasks are part of, which this leaves as it is. */
export type Follow = {
  when: "opened" | "merged";
  pull: PullRef & { url: string };
  changes: FollowChange[];
  stays: { id: number; state: string } | null;
};

/** The field that holds the hours left. */
const REMAINING = "Microsoft.VSTS.Scheduling.RemainingWork";
/** The most items read when a pull request is merged. */
const MOST = 20;

/** Teams name the state themselves, and no category means a review. */
const REVIEW = /review|granskning/i;

const isTask = ({ type }: Pick<WorkItemDetails, "type">) => type === "Task";
const isOver = ({ category }: Pick<WorkItemDetails, "category">) => category === "resolved" || category === "finished";

const onOf = ({ organization, id, title, url, assigned }: WorkItemDetails): On => ({
  ...{ organization, id, title, url },
  of: assigned && !assigned.you ? assigned.name : null,
});

function moveTo(item: WorkItemDetails, to: StateChoice | undefined, done: boolean): FollowChange[] {
  if (!to || to.name === item.state) return [];
  const hours = done && item.remaining ? { left: item.remaining, field: REMAINING } : null;
  const move = { what: "state" as const, rev: item.rev, from: item.state, to: to.name, comment: null, filled: [] };
  return [{ kind: "move", item: onOf(item), move, hours }];
}

/** Reads an item, and the states it can go to. */
type Read = {
  item: (key: WorkItemKey) => Promise<WorkItemDetails>;
  states: (key: WorkItemKey) => Promise<StateChoice[]>;
};

const links = (item: WorkItemDetails, { id, repositoryId }: PullRef) =>
  item.pulls.some((p: ItemPull) => p.id === id && ("error" in p || p.repositoryId === repositoryId));

/** Throws when they couldn't be read: what to do can't be told without them, and the next sync tries again. */
function relatedOf({ id, related }: WorkItemDetails) {
  if ("error" in related) throw new Error(`what #${id} belongs to couldn't be read: ${related.error}`);
  return related;
}
const parentOf = (item: WorkItemDetails) => (isTask(item) ? relatedOf(item).parent : null);

/** The link that isn't there yet. A story is what people look for a pull request on, so a task's goes on the item it is part of. */
async function linkTo(item: WorkItemDetails, pull: PullRef, read: Read): Promise<FollowChange[]> {
  const parent = parentOf(item);
  const on = parent ? await read.item(parent) : item;
  return links(on, pull) ? [] : [{ kind: "link", item: onOf(on) }];
}

export async function whenOpened(key: WorkItemKey, pull: Follow["pull"], read: Read): Promise<Follow> {
  const item = await read.item(key);
  const link = await linkTo(item, pull, read);
  // A team can have more than one, such as Ready for review: one that is there already isn't moved between them.
  const still = isOver(item) || REVIEW.test(item.state);
  const review = still ? undefined : (await read.states(item)).find(({ name }) => REVIEW.test(name));
  return { when: "opened", pull, changes: [...link, ...moveTo(item, review, false)], stays: null };
}

/** The items a pull request links. */
export async function itemsOf({ organization, repositoryId, id }: PullRef, auth: string, get: typeof fetch) {
  const at = `_apis/git/repositories/${encodeURIComponent(repositoryId)}/pullRequests/${id}/workitems`;
  const url = `https://dev.azure.com/${encodeURIComponent(organization)}/${at}?api-version=7.1`;
  const { value } = await getJson(url, auth, get);
  if (!Array.isArray(value)) throw new Error(`Azure DevOps didn't say which items !${id} links`);
  return value.filter(isObject).flatMap((ref) => (Number(ref.id) > 0 ? [Number(ref.id)] : []));
}

/** A linked item; null for one that you may not see, or that is gone. */
const linkedItem = (key: WorkItemKey, read: Read) =>
  read.item(key).catch((err: unknown) => {
    if (err instanceof DevOpsRefused && (err.status === 403 || err.status === 404)) return null;
    throw err;
  });

/** Where an item goes when the work on it is merged: a task is done, and the team may still test another. */
async function finish(item: WorkItemDetails, read: Read): Promise<FollowChange[]> {
  const over = isTask(item) ? item.category === "finished" : isOver(item);
  if (over || relatedOf(item).children.length > 0) return [];
  const states = await read.states(item);
  const done = states.find((s) => s.category === "finished" && !s.removes);
  const to = isTask(item) ? done : (states.find((s) => s.category === "resolved") ?? done);
  return moveTo(item, to, true);
}

/**
 * Its tasks are the session's own item and the tasks it links. An item with tasks of its own is never one. `link`: you
 * weren't asked to link it while it was open.
 */
export async function whenMerged(
  key: WorkItemKey,
  { pull, link, linked }: { pull: Follow["pull"]; link: boolean; linked: readonly number[] },
  read: Read,
): Promise<Follow> {
  const own = await read.item(key);
  const changes = link ? await linkTo(own, pull, read) : [];
  const others = linked.filter((id) => id !== key.id).slice(0, MOST);
  const rest = await Promise.all(others.map((id) => linkedItem({ organization: key.organization, id }, read)));
  for (const item of [own, ...rest])
    if (item && (item === own || isTask(item))) changes.push(...(await finish(item, read)));
  const parent = parentOf(own);
  const stays = parent && !isOver(parent) ? { id: parent.id, state: parent.state } : null;
  return { when: "merged", pull, changes, stays };
}
