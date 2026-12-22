// Your open work items across organizations (plan DO2), read in the sync process. No Electron import, so tests pass
// `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { getJson, type Json, postJson } from "./get.js";
import type { StateCategory, SyncFailure, WorkItemRow } from "./protocol.js";

const API = "api-version=7.1";
/** Work items per request: Azure DevOps refuses more. */
const BATCH = 200;
/** A query with more answers than this is refused, unless it asks for only this many. */
export const MOST = 19_999;

const FIELDS = [
  "System.TeamProject",
  "System.WorkItemType",
  "System.Title",
  "System.State",
  "System.IterationPath",
  "System.ChangedDate",
];

/**
 * Your items, the ones changed last first. A query can't ask for a state's category, so the usual names of finished
 * states are left out here, and a process's own are dropped once its states are read.
 */
const MINE = `SELECT [System.Id] FROM WorkItems WHERE [System.AssignedTo] = @Me
  AND [System.State] NOT IN ('Closed', 'Done', 'Completed', 'Removed') ORDER BY [System.ChangedDate] DESC`;

export const CATEGORIES: Record<string, StateCategory | "finished"> = {
  Proposed: "proposed",
  InProgress: "inProgress",
  Resolved: "resolved",
  Completed: "finished",
  Removed: "finished",
};

/** Each type's states with what they mean, by `<type>/<state>`. */
export type States = Map<string, StateCategory | "finished">;

export const listOf = (answer: unknown): Json[] => {
  if (!isObject(answer) || !Array.isArray(answer.value)) throw new Error("Azure DevOps sent no list of work items");
  // Azure DevOps sends null for an item you may not see.
  return answer.value.filter(isObject);
};

export function textOf(fields: Json, name: string): string {
  const value = fields[name];
  if (typeof value !== "string") throw new Error(`Azure DevOps sent a work item without ${name}`);
  return value;
}

/** The states of every type in a project's process, whether Basic, Agile, Scrum or the team's own. */
export async function statesOf(base: string, project: string, auth: string, get: typeof fetch): Promise<States> {
  const states: States = new Map();
  const types = await getJson(`${base}/${encodeURIComponent(project)}/_apis/wit/workitemtypes?${API}`, auth, get);
  for (const type of listOf(types)) {
    for (const state of Array.isArray(type.states) ? type.states.filter(isObject) : []) {
      const category = CATEGORIES[String(state.category)];
      if (category) states.set(`${type.name}/${state.name}`, category);
    }
  }
  return states;
}

/** One of your items, open or finished. */
export type AnyWorkItem = Omit<WorkItemRow, "category"> & { category: StateCategory | "finished" };

const isOpen = (item: AnyWorkItem): item is WorkItemRow => item.category !== "finished";

/** Looks up what a state means in a project, reading its states again, once, for one it lacks: a team may add some. */
export function categories(
  organization: string,
  base: string,
  auth: string,
  get: typeof fetch,
  known: Map<string, Promise<States>>,
) {
  const again = new Set<string>();
  const statesNow = (project: string): Promise<States> => {
    const key = `${organization}/${project}`;
    const reading = statesOf(base, project, auth, get);
    known.set(key, reading);
    // One that failed is asked again at the next read.
    reading.catch(() => known.delete(key));
    return reading;
  };
  return async (project: string, state: string) => {
    const category = (await (known.get(`${organization}/${project}`) ?? statesNow(project))).get(state);
    if (category || again.has(project)) return category;
    again.add(project);
    return (await statesNow(project)).get(state);
  };
}

/**
 * Your items in one organization that `query` finds, finished ones too, and why some of them are left out, if any are.
 * `precise` reads the times in the query to the second; without it Azure DevOps reads only their day.
 */
async function organizationItems(
  organization: string,
  { query, precise }: { query: string; precise: boolean },
  auth: string,
  get: typeof fetch,
  known: Map<string, Promise<States>>,
): Promise<{ rows: AnyWorkItem[]; unlisted: string | null }> {
  const base = `https://dev.azure.com/${encodeURIComponent(organization)}`;
  const exact = precise ? "&timePrecision=true" : "";
  const answer = await postJson(`${base}/_apis/wit/wiql?$top=${MOST}${exact}&${API}`, { query }, auth, get);
  if (!isObject(answer) || !Array.isArray(answer.workItems)) throw new Error("Azure DevOps sent no work items");
  const ids = answer.workItems.filter(isObject).map((w) => w.id);
  const items: Json[] = [];
  for (let i = 0; i < ids.length; i += BATCH) {
    const body = { ids: ids.slice(i, i + BATCH), fields: FIELDS, errorPolicy: "omit" };
    items.push(...listOf(await postJson(`${base}/_apis/wit/workitemsbatch?${API}`, body, auth, get)));
  }
  const categoryOf = categories(organization, base, auth, get, known);
  let unlisted: string | null = null;
  const rows: AnyWorkItem[] = [];
  for (const item of items) {
    const fields = isObject(item.fields) ? item.fields : {};
    if (typeof item.id !== "number") throw new Error("Azure DevOps sent a work item without a number");
    const project = textOf(fields, "System.TeamProject");
    const type = textOf(fields, "System.WorkItemType");
    const state = textOf(fields, "System.State");
    const category = await categoryOf(project, `${type}/${state}`);
    if (!category) {
      unlisted = `${project} no longer has the state ${state} for a ${type}, which #${item.id} is in`;
      continue;
    }
    rows.push({
      organization,
      project,
      id: item.id,
      type,
      title: textOf(fields, "System.Title"),
      state,
      category,
      sprint: textOf(fields, "System.IterationPath"),
      changed: textOf(fields, "System.ChangedDate"),
      url: `${base}/${encodeURIComponent(project)}/_workitems/edit/${item.id}`,
    });
  }
  return { rows, unlisted };
}

/** What `read` finds in each organization, the item changed last first; `answered` says whether any could be read. */
async function fromEach(
  organizations: readonly string[],
  read: (organization: string) => Promise<{ rows: AnyWorkItem[]; unlisted: string | null }>,
): Promise<{ items: AnyWorkItem[]; failures: SyncFailure[]; answered: boolean }> {
  const items: AnyWorkItem[] = [];
  const failures: SyncFailure[] = [];
  let answered = false;
  for (const organization of organizations) {
    try {
      const { rows, unlisted } = await read(organization);
      items.push(...rows);
      answered = true;
      if (unlisted) failures.push({ organization, error: unlisted, partial: true });
    } catch (err) {
      failures.push({ organization, error: err instanceof Error ? err.message : String(err), partial: false });
    }
  }
  items.sort((a, b) => b.changed.localeCompare(a.changed));
  return { items, failures, answered };
}

/**
 * Your items changed at `since` or later, finished ones too but not those that were cut, in every organization; one that fails is named, and it
 * rejects when all of them do.
 */
export async function readChanged(
  since: Date,
  organizations: readonly string[],
  auth: string,
  get: typeof fetch,
  known: Map<string, Promise<States>>,
): Promise<{ items: AnyWorkItem[]; failures: SyncFailure[] }> {
  const query = `SELECT [System.Id] FROM WorkItems WHERE [System.AssignedTo] = @Me
  AND [System.State] <> 'Removed' AND [System.ChangedDate] >= '${since.toISOString()}' ORDER BY [System.ChangedDate] DESC`;
  const { items, failures, answered } = await fromEach(organizations, (organization) =>
    organizationItems(organization, { query, precise: true }, auth, get, known),
  );
  if (!answered && failures[0]) throw new Error(failures[0].error);
  return { items, failures };
}

/**
 * Your open work items, in every organization; one that fails is named and the rest still come. `answered` says whether
 * any could be read. `known` keeps each project's states between reads, since they are half a megabyte and seldom
 * change.
 */
export async function readWork(
  organizations: readonly string[],
  auth: string,
  get: typeof fetch,
  known: Map<string, Promise<States>>,
): Promise<{ items: WorkItemRow[]; failures: SyncFailure[]; answered: boolean }> {
  const { items, ...rest } = await fromEach(organizations, (organization) =>
    organizationItems(organization, { query: MINE, precise: false }, auth, get, known),
  );
  return { items: items.filter(isOpen), ...rest };
}
