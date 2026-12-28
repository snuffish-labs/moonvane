// What was changed in one work item, by whom (plan DO13): Azure DevOps' updates of it, without the fields that it keeps
// for itself. Read only when someone asks for the history, a page at a time. No Electron import: main passes `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import type { WorkItemPerson } from "@moonvane/pulls/protocol";
import { getJson, type Json } from "../api/get.js";
import { gitLinks, isText, type KnownToItems, personOf, type WorkItemKey, yourId } from "./item.js";

/** How many updates one request gives at most. */
const PAGE = 200;

/** A field as it was and as it became, by its name in words, such as "remaining work"; null where it was empty. */
export type FieldChange = { field: string; before: string | null; after: string | null };

/** Something the item was linked to, or no longer is. `name` is a pull request's or item's number, or a name. */
export type LinkChange = {
  kind: "pull" | "branch" | "commit" | "file" | "task" | "parent" | "item" | "page" | "other";
  name: string;
  removed?: true;
};

/** One save of the item. */
export type ItemChange = {
  id: number;
  /** ISO time; null when Azure DevOps didn't say. */
  at: string | null;
  by: WorkItemPerson;
  created?: true;
  commented?: true;
  fields: FieldChange[];
  links: LinkChange[];
};

/** `changes` stand newest first; `before` asks for the ones before them, null when there are none. */
export type ItemHistory = { changes: ItemChange[]; before: number | null };

/** What Azure DevOps sets beside each change, and what another field or a link here says better. */
const ITS_OWN = new Set(
  `Rev Id Watermark PersonId AuthorizedAs AuthorizedDate RevisedDate ChangedBy ChangedDate CreatedBy CreatedDate AreaId
  IterationId NodeName TeamProject Reason StateChangeDate ActivatedBy ActivatedDate ResolvedBy ResolvedDate ClosedBy
  ClosedDate CommentCount AttachedFileCount RelatedLinkCount ExternalLinkCount HyperLinkCount HyperlinkCount
  RemoteLinkCount Parent History BoardColumn BoardColumnDone BoardLane StackRank BacklogPriority`.split(/\s+/),
);
const isOwn = (field: string) => {
  const name = field.split(".").at(-1) ?? "";
  if (field.startsWith("WEF_")) return true;
  // A team's own field may have the same name.
  if (!/^(?:System|Microsoft\.VSTS)\./.test(field)) return false;
  return ITS_OWN.has(name) || /^(?:Area|Iteration)Level\d+$/.test(name);
};

/** "Microsoft.VSTS.Scheduling.RemainingWork" as "remaining work". */
const inWords = (field: string) =>
  (field.split(".").at(-1) ?? field)
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replaceAll("_", " ")
    .toLowerCase();

function textIn(value: unknown): string | null {
  if (isObject(value)) return isText(value.displayName) ? value.displayName : null;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return isText(value) ? value : null;
}

function fieldsOf(fields: Json): FieldChange[] {
  return Object.entries(fields).flatMap(([field, change]) => {
    if (isOwn(field) || !isObject(change)) return [];
    const [before, after] = [textIn(change.oldValue), textIn(change.newValue)];
    return before === after ? [] : [{ field: inWords(field), before, after }];
  });
}

function linkOf(relation: Json): Pick<LinkChange, "kind" | "name"> {
  const [rel, url] = [String(relation.rel), String(relation.url)];
  const attributes = isObject(relation.attributes) ? relation.attributes : {};
  const item = /\/workItems\/(\d+)$/i.exec(url)?.[1];
  if (item && rel.endsWith("Hierarchy-Forward")) return { kind: "task", name: item };
  if (item) return { kind: rel.endsWith("Hierarchy-Reverse") ? "parent" : "item", name: item };
  if (rel === "AttachedFile") return { kind: "file", name: isText(attributes.name) ? attributes.name : "a file" };
  if (rel === "Hyperlink") return { kind: "page", name: url };
  const git = (kind: string) => gitLinks({ relations: [relation] }, kind)[0]?.[2];
  const pull = git("PullRequestId");
  if (pull) return { kind: "pull", name: pull };
  // A branch's link has GB before its name, a tag's GT.
  const ref = git("Ref");
  if (ref?.startsWith("GB")) return { kind: "branch", name: ref.slice(2) };
  const commit = git("Commit");
  if (commit) return { kind: "commit", name: commit.slice(0, 8) };
  // A build, a tag or a wiki page: Azure DevOps names what kind of link it is.
  return { kind: "other", name: isText(attributes.name) ? attributes.name : rel };
}

function linksOf(relations: unknown): LinkChange[] {
  const of = (list: unknown) => (Array.isArray(list) ? list.filter(isObject) : []).map(linkOf);
  if (!isObject(relations)) return [];
  return [...of(relations.added), ...of(relations.removed).map((link) => ({ ...link, removed: true as const }))];
}

/**
 * `revisedDate` is when the item was next saved, 9999 until it is. A link made from another item changes no date here,
 * and there it is the time of the link itself (read from real answers on 2026-12-22).
 */
const isTime = (value: unknown): value is string => isText(value) && !value.startsWith("9999");

function changeOf(update: Json, organization: string, you: string | null): ItemChange | null {
  if (typeof update.id !== "number") throw new Error("Azure DevOps sent a change without its number");
  const fields = isObject(update.fields) ? update.fields : {};
  const newOf = (field: string) => {
    const change = fields[field];
    return isObject(change) ? change.newValue : undefined;
  };
  const at = [newOf("System.ChangedDate"), update.revisedDate].find(isTime) ?? null;
  const who = { id: update.id, at, by: personOf({ organization, you }, update.revisedBy) ?? { name: "Someone" } };
  // Every field is new in the first one.
  if (update.id === 1) return { ...who, created: true, fields: [], links: [] };
  const commented = isText(newOf("System.History"));
  const change = { ...who, fields: fieldsOf(fields), links: linksOf(update.relations) };
  if (!commented && change.fields.length === 0 && change.links.length === 0) return null;
  return { ...change, ...(commented && { commented }) };
}

/**
 * The item's changes before the one numbered `before`, or its last ones. Azure DevOps gives them oldest first and
 * doesn't say how many there are, so the last ones start from `rev`, how often the item was saved: links from other
 * items come on top of those.
 */
export async function readHistory(
  { organization, id }: WorkItemKey,
  { before, rev }: { before: number | null; rev: number },
  auth: string,
  get: typeof fetch,
  known: KnownToItems,
): Promise<ItemHistory> {
  // The page itself says so when Azure DevOps can't say who you are; the changes only don't say "You" then.
  const you = await yourId(organization, auth, get, known.you).catch(() => null);
  const start = Math.max(0, (before ?? rev) - PAGE);
  const changes: ItemChange[] = [];
  for (let skip = start; ; skip += PAGE) {
    const top = Math.min(PAGE, (before ?? Number.POSITIVE_INFINITY) - skip);
    const url = `https://dev.azure.com/${encodeURIComponent(organization)}/_apis/wit/workItems/${id}/updates`;
    const page = await getJson(`${url}?$top=${top}&$skip=${skip}&api-version=7.1`, auth, get);
    if (!Array.isArray(page.value)) throw new Error("Azure DevOps sent no changes");
    changes.push(...page.value.filter(isObject).flatMap((update) => changeOf(update, organization, you) ?? []));
    if (before !== null || page.value.length < PAGE) break;
  }
  return { changes: changes.reverse(), before: start > 0 ? start : null };
}

/** The history the window asks for, checked where it enters main. */
export function beforeOf(value: unknown): number | null {
  const before = isObject(value) ? value.before : undefined;
  if (before === null) return null;
  if (Number.isSafeInteger(before) && Number(before) > 0) return Number(before);
  throw new Error("Older changes are named by the first one that is known");
}
