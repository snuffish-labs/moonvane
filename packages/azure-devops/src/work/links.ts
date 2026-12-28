// What a comment on a work item can link: items by `#` and pull requests by `!`, as Azure DevOps writes their numbers.

import { isObject } from "@moonvane/core/json-file";
import { DevOpsRefused, getJson, type Json, postJson } from "../api/get.js";
import { idsWhere, LARGEST, titled } from "./search.js";
import { listOf, textOf } from "./work.js";

const API = "api-version=7.1";
/** Items that words find: more than fit in the list the window shows. */
const FOUND = 20;
/** Azure DevOps finds no pull request by words, so the window looks in the newest ones. */
const NEWEST = 100;

export type Linkable =
  | { sign: "#"; id: number; title: string; type: string; project: string }
  | { sign: "!"; id: number; title: string; project: string; repositoryId: string };

/** Something to link: by its number in the whole organization, or what `query` may mean in the item's project. */
export type LinkAsk = { sign: "#" | "!"; query: string };

/** What the window looks for, checked where it enters main. */
export function linkAskOf(value: unknown): LinkAsk {
  const { sign, query } = isObject(value) ? value : {};
  if ((sign === "#" || sign === "!") && typeof query === "string") return { sign, query };
  throw new Error("Something to link is looked for by # or ! and words");
}

type Where = { organization: string; project: string };

const orgUrl = ({ organization }: Where) => `https://dev.azure.com/${encodeURIComponent(organization)}`;

async function itemsBy(ids: number[], where: Where, auth: string, get: typeof fetch): Promise<Linkable[]> {
  if (ids.length === 0) return [];
  const fields = ["System.TeamProject", "System.WorkItemType", "System.Title"];
  const url = `${orgUrl(where)}/_apis/wit/workitemsbatch?${API}`;
  const items = listOf(await postJson(url, { ids, fields, errorPolicy: "omit" }, auth, get));
  // Azure DevOps answers in an order of its own.
  return ids.flatMap((id) => {
    const found = items.find((item) => item.id === id);
    if (!found || !isObject(found.fields)) return [];
    const { fields: has } = found;
    const [title, type] = [textOf(has, "System.Title"), textOf(has, "System.WorkItemType")];
    return [{ sign: "#", id, title, type, project: textOf(has, "System.TeamProject") }];
  });
}

function pullOf(pull: Json): Linkable {
  const { pullRequestId: id, title, repository } = pull;
  const { id: repositoryId, project } = isObject(repository) ? repository : {};
  const name = isObject(project) ? project.name : null;
  if (
    typeof id !== "number" ||
    typeof title !== "string" ||
    typeof repositoryId !== "string" ||
    typeof name !== "string"
  )
    throw new Error("Azure DevOps sent a pull request without its number, title or repository");
  return { sign: "!", id, title, project: name, repositoryId };
}

async function pullBy(id: number, where: Where, auth: string, get: typeof fetch): Promise<Linkable[]> {
  try {
    return [pullOf(await getJson(`${orgUrl(where)}/_apis/git/pullrequests/${id}?${API}`, auth, get))];
  } catch (err) {
    if (err instanceof DevOpsRefused && err.status === 404) return [];
    throw err;
  }
}

/** What `ask` finds: what has that number, the items its words are in, or for a pull request the newest ones. */
export async function linkables(
  { sign, query }: LinkAsk,
  where: Where,
  auth: string,
  get: typeof fetch,
): Promise<Linkable[]> {
  if (/^\d+$/.test(query)) {
    const id = Number(query);
    if (id < 1 || id > LARGEST) return [];
    return sign === "#" ? itemsBy([id], where, auth, get) : pullBy(id, where, auth, get);
  }
  if (sign === "#") {
    const scope = { organization: where.organization, projectId: where.project };
    const ids = await idsWhere(scope, query.trim() ? titled(query) : [], "changed", auth, get, FOUND);
    return itemsBy(ids, where, auth, get);
  }
  const url = `${orgUrl(where)}/${encodeURIComponent(where.project)}/_apis/git/pullrequests`;
  const { value } = await getJson(`${url}?searchCriteria.status=all&$top=${NEWEST}&${API}`, auth, get);
  if (!Array.isArray(value)) throw new Error("Azure DevOps sent no pull requests");
  return value.filter(isObject).map(pullOf);
}

/** A place in a text that links something, by the number that stands there. */
export type Link = { at: number; id: number; project: string } & ({ sign: "#" } | { sign: "!"; repositoryId: string });

/** Where a link in a comment on an item of `organization` leads. */
export function linkUrl(organization: string, link: Link): string {
  const project = `${orgUrl({ organization, project: "" })}/${encodeURIComponent(link.project)}`;
  if (link.sign === "#") return `${project}/_workitems/edit/${link.id}`;
  return `${project}/_git/${encodeURIComponent(link.repositoryId)}/pullrequest/${link.id}`;
}

/** A link from the window or the outbox's file, or null when it isn't one. */
export function linkOf(value: unknown): Link | null {
  const { at, id, project, sign, repositoryId } = isObject(value) ? value : {};
  if (typeof at !== "number" || !Number.isInteger(at) || typeof id !== "number" || !Number.isSafeInteger(id))
    return null;
  if (typeof project !== "string" || project === "") return null;
  if (sign === "#") return { at, id, project, sign };
  return sign === "!" && typeof repositoryId === "string" ? { at, id, project, sign, repositoryId } : null;
}
