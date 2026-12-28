// All items of a project (plan DO9): the open ones, or what a search in Azure DevOps finds, done ones too. No Electron
// import, so tests pass `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { type Json, postJson } from "../api/get.js";
import type { FoundItem, FoundWork, Team, WorkSearch } from "../protocol.js";
import { isText, type KnownToItems, personOf, yourId } from "./item.js";
import { categories, listOf, MOST, type States, statesOf, textOf } from "./work.js";

const API = "api-version=7.1";
/** Items read at once: Azure DevOps refuses more. */
const PAGE = 200;
/** The largest number an item can have; a query with a larger one is refused. */
export const LARGEST = 2 ** 31 - 1;

const FIELDS = [
  "System.TeamProject",
  "System.WorkItemType",
  "System.Title",
  "System.State",
  "System.IterationPath",
  "System.CreatedDate",
  "System.ChangedDate",
  "System.Parent",
  "System.AssignedTo",
];

/** The project to look in, by its id: its name can change after you follow the team. */
type WorkScope = Pick<Team, "organization" | "projectId">;

/** The items the window asks for next, checked where it enters main. */
export function moreOf(value: unknown): WorkScope & { ids: number[] } {
  if (isObject(value) && isText(value.organization) && isText(value.projectId) && Array.isArray(value.ids)) {
    const { organization, projectId, ids } = value;
    if (ids.length <= PAGE && ids.every((id) => Number.isSafeInteger(id))) return { organization, projectId, ids };
  }
  throw new Error(`More items are asked for by their project and at most ${PAGE} numbers`);
}

/** What the window searches for, checked where it enters main. */
export function searchOf(value: unknown): WorkSearch {
  const { words, order, done } = isObject(value) ? value : {};
  if (typeof words === "string" && (order === "created" || order === "changed") && typeof done === "boolean")
    return { words, order, done };
  throw new Error("A search has its words, an order, and whether done items show");
}

/** Text in a query: a quote in it is doubled, so it can't end the text and change the query. */
const quoted = (text: string) => `'${text.replaceAll("'", "''")}'`;

const baseOf = ({ organization }: WorkScope) => `https://dev.azure.com/${encodeURIComponent(organization)}`;

/** `get`, given up when `signal` says so as well as after its own time limit. */
const until =
  (signal: AbortSignal, get: typeof fetch): typeof fetch =>
  (url, init) =>
    get(url, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, signal]) : signal });

function conditionsOf({ words, done }: WorkSearch, states: States): string[] {
  if (words.trim() === "") {
    if (done) return [];
    // A query can't ask what a state means, so each type's finished ones are named.
    return [...states].flatMap(([key, category]) => {
      if (category !== "finished") return [];
      const cut = key.lastIndexOf("/");
      return `([System.WorkItemType] <> ${quoted(key.slice(0, cut))} OR [System.State] <> ${quoted(key.slice(cut + 1))})`;
    });
  }
  return titled(words);
}

/** The conditions that keep to items with every one of the words in their title or as their number. */
export function titled(words: string): string[] {
  return words
    .trim()
    .split(/\s+/)
    .map((word) => {
      const number = /^#?(\d+)$/.exec(word)?.[1];
      if (!number) return `[System.Title] CONTAINS ${quoted(word)}`;
      const inTitle = `[System.Title] CONTAINS ${quoted(number)}`;
      return Number(number) <= LARGEST ? `([System.Id] = ${Number(number)} OR ${inTitle})` : inTitle;
    });
}

const statesIn = (scope: WorkScope, auth: string, get: typeof fetch, known: KnownToItems["states"]) => {
  const key = `${scope.organization}/${scope.projectId}`;
  const reading = known.get(key) ?? statesOf(baseOf(scope), scope.projectId, auth, get);
  known.set(key, reading);
  // One that failed is asked again with the next search.
  reading.catch(() => known.delete(key));
  return reading;
};

async function fieldsOf(scope: WorkScope, ids: readonly number[], fields: string[], auth: string, get: typeof fetch) {
  const url = `${baseOf(scope)}/_apis/wit/workitemsbatch?${API}`;
  const items = listOf(await postJson(url, { ids, fields, errorPolicy: "omit" }, auth, get));
  return new Map(items.map((i): [unknown, Json] => [i.id, isObject(i.fields) ? i.fields : {}]));
}

/** The items with these numbers, at most 200, in the same order; ones you may not see are left out. */
export async function moreWork(
  scope: WorkScope,
  ids: readonly number[],
  auth: string,
  get: typeof fetch,
  known: KnownToItems,
): Promise<FoundItem[]> {
  if (ids.length === 0) return [];
  const { organization, projectId } = scope;
  const categoryOf = categories(organization, baseOf(scope), auth, get, known.states);
  const [you, items] = await Promise.all([
    yourId(organization, auth, get, known.you),
    fieldsOf(scope, ids, FIELDS, auth, get),
  ]);
  const parents = new Set<number>();
  for (const { "System.Parent": parent } of items.values()) {
    if (typeof parent === "number" && !items.has(parent)) parents.add(parent);
  }
  const read = parents.size > 0 ? await fieldsOf(scope, [...parents], ["System.Title"], auth, get) : new Map();
  const titles = new Map([...items, ...read]);
  const found: FoundItem[] = [];
  for (const id of ids) {
    const fields = items.get(id);
    if (!fields) continue;
    const project = textOf(fields, "System.TeamProject");
    const type = textOf(fields, "System.WorkItemType");
    const state = textOf(fields, "System.State");
    const parent = fields["System.Parent"];
    const title = typeof parent === "number" ? titles.get(parent)?.["System.Title"] : undefined;
    found.push({
      organization,
      project,
      id,
      type,
      title: textOf(fields, "System.Title"),
      state,
      category: (await categoryOf(projectId, `${type}/${state}`)) ?? null,
      sprint: textOf(fields, "System.IterationPath"),
      created: textOf(fields, "System.CreatedDate"),
      changed: textOf(fields, "System.ChangedDate"),
      url: `${baseOf(scope)}/${encodeURIComponent(project)}/_workitems/edit/${id}`,
      parent: typeof parent === "number" && typeof title === "string" ? { id: parent, title } : null,
      assigned: personOf({ organization, you }, fields["System.AssignedTo"]),
    });
  }
  return found;
}

const DATES = { created: "[System.CreatedDate]", changed: "[System.ChangedDate]" };

/** The numbers of the project's items that `where` holds for, the latest by `order` first, at most `top`. */
export async function idsWhere(
  scope: WorkScope,
  where: readonly string[],
  order: WorkSearch["order"],
  auth: string,
  get: typeof fetch,
  top = MOST,
) {
  const all = ["[System.TeamProject] = @project", ...where].join(" AND ");
  const query = `SELECT [System.Id] FROM WorkItems WHERE ${all} ORDER BY ${DATES[order]} DESC`;
  const url = `${baseOf(scope)}/${encodeURIComponent(scope.projectId)}/_apis/wit/wiql?$top=${top}&${API}`;
  const answer = await postJson(url, { query }, auth, get);
  if (!isObject(answer) || !Array.isArray(answer.workItems)) throw new Error("Azure DevOps sent no work items");
  return answer.workItems.flatMap((w) => (isObject(w) && typeof w.id === "number" ? w.id : []));
}

/** The team's project's items that `search` asks for; `words` are looked for in titles and numbers, done items' too. */
export async function findWork(
  team: Team,
  search: WorkSearch,
  auth: string,
  fetcher: typeof fetch,
  known: KnownToItems,
  signal: AbortSignal,
): Promise<FoundWork> {
  const get = until(signal, fetcher);
  const { order, done } = search;
  const all = search.words.trim() === "";
  // Neither is given up with the search: the next one needs them too.
  const [states] = await Promise.all([
    statesIn(team, auth, fetcher, known.states),
    yourId(team.organization, auth, fetcher, known.you),
  ]);
  signal.throwIfAborted();
  const find = async (states: States): Promise<FoundWork> => {
    const where = conditionsOf(search, states);
    const [ids, old] = await Promise.all([
      idsWhere(team, where, order, auth, get),
      all ? idsWhere(team, [...where, "[System.CreatedDate] < @Today - 365"], order, auth, get) : null,
    ]);
    const items = await moreWork(team, ids.slice(0, PAGE), auth, get, known);
    return { team, total: ids.length, old: old?.length ?? null, items, rest: ids.slice(PAGE) };
  };
  const found = await find(states);
  if (!all || done) return found;
  // An item in a state the project didn't have before made the states be read again: that one may be a finished one.
  const now = await statesIn(team, auth, fetcher, known.states);
  return now === states ? found : find(now);
}
