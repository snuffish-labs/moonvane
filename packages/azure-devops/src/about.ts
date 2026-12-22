// What a pull request's author says about it, for the Overview (plan WO1): the whole description and the linked work
// items. Azure DevOps' list of pull requests cuts a description at 400 characters and names no work items, so each
// pull request is asked for on its own.

import { isObject } from "@moonvane/core/json-file";
import { getJson, type Json, type PullRef, pullUrl } from "./get.js";
import type { PullAbout, WorkItem } from "./protocol.js";

const API = "api-version=7.1";
/** Work items per request: Azure DevOps refuses more. */
const BATCH = 200;
const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The ids of the work items a pull request links; anything that isn't a number is left out of the next address. */
function idsOf(pull: Json): number[] {
  const refs = Array.isArray(pull.workItemRefs) ? pull.workItemRefs.filter(isObject) : [];
  return refs.map((r) => Number(r.id)).filter((id) => Number.isInteger(id) && id > 0);
}

/** The work items' titles by id. Azure DevOps leaves out the ones you may not see. */
async function titlesOf(organization: string, ids: number[], auth: string, fetcher: typeof fetch) {
  const url = `https://dev.azure.com/${encodeURIComponent(organization)}/_apis/wit/workitems`;
  const titles = new Map<unknown, string>();
  for (let i = 0; i < ids.length; i += BATCH) {
    const some = ids.slice(i, i + BATCH).join(",");
    const data = await getJson(`${url}?ids=${some}&fields=System.Title&errorPolicy=omit&${API}`, auth, fetcher);
    // An omitted work item comes as null.
    for (const item of Array.isArray(data.value) ? data.value.filter(isObject) : []) {
      const title = isObject(item.fields) ? item.fields["System.Title"] : undefined;
      if (typeof title === "string") titles.set(item.id, title);
    }
  }
  return titles;
}

/** One pull request's description and work items; a failure is kept on that pull request, so the others still come. */
export async function pullAbout(ref: PullRef, auth: string, fetcher: typeof fetch): Promise<PullAbout> {
  try {
    const pull = await getJson(`${pullUrl(ref)}?includeWorkItemRefs=true&${API}`, auth, fetcher);
    const description = typeof pull.description === "string" ? pull.description.trim() : "";
    const ids = idsOf(pull);
    const items = (titles: Map<unknown, string>): WorkItem[] =>
      ids.map((id) => ({ id, title: titles.get(id) ?? null }));
    if (ids.length === 0) return { description, workItems: [], titlesError: null };
    try {
      const titles = await titlesOf(ref.organization, ids, auth, fetcher);
      return { description, workItems: items(titles), titlesError: null };
    } catch (err) {
      return { description, workItems: items(new Map()), titlesError: reason(err) };
    }
  } catch (err) {
    return { error: reason(err) };
  }
}
