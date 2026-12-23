// Where a work item can go (plan DO12): the states its type allows from the one it is in, and the fields a rule of the
// team's process wants before a move. Read only. No Electron import: main passes `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { type DevOpsRefused, getJson, type Json } from "./get.js";
import type { NearItem, WorkItemKey } from "./item.js";
import { CATEGORIES } from "./work.js";

const API = "api-version=7.1";

/** A state the item can be in next, or is in now, and what it means. `removes`: its work is dropped there, not done. */
export type StateChoice = { name: string; category: NearItem["category"]; removes?: true };

/** A field Azure DevOps wants filled in: what the team calls it, and what it can be; none listed means any text. */
export type AskedField = { field: string; name: string; values: string[] };

type Typed = WorkItemKey & { project: string; type: string };

const typeUrl = ({ organization, project, type }: Typed) =>
  `https://dev.azure.com/${[organization, project].map(encodeURIComponent).join("/")}/_apis/wit/workitemtypes/${encodeURIComponent(type)}`;

const objects = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : []);

/** The states the item can move to and the one it is in, in the order the team's process has them. */
export async function statesFrom(
  item: Typed & { state: string },
  auth: string,
  get: typeof fetch,
): Promise<StateChoice[]> {
  const type = await getJson(`${typeUrl(item)}?${API}`, auth, get);
  const allowed = isObject(type.transitions) ? type.transitions[item.state] : null;
  if (!Array.isArray(allowed)) throw new Error(`Azure DevOps didn't say where a ${item.type} in ${item.state} can go`);
  const next = new Set([item.state, ...objects(allowed).map(({ to }) => to)]);
  return objects(type.states).flatMap(({ name, category }) =>
    typeof name === "string" && next.has(name)
      ? [{ name, category: CATEGORIES[String(category)] ?? null, ...(category === "Removed" && { removes: true }) }]
      : [],
  );
}

/** Azure DevOps's own words for the refusal, and the fields it wants filled in. */
export async function askedOf(
  item: Typed,
  { answer, message }: DevOpsRefused,
  auth: string,
  get: typeof fetch,
): Promise<{ error: string; asks: AskedField[] }> {
  const rules = isObject(answer?.customProperties) ? objects(answer.customProperties.RuleValidationErrors) : [];
  const missing = rules.flatMap(({ fieldReferenceName: field, fieldStatusFlags: flags }) =>
    typeof field === "string" && /\brequired\b/i.test(String(flags)) && /\binvalidEmpty\b/i.test(String(flags))
      ? [field]
      : [],
  );
  const asks = missing.map(async (field): Promise<AskedField> => {
    const url = `${typeUrl(item)}/fields/${encodeURIComponent(field)}?$expand=allowedValues&${API}`;
    // Without its name and values it can still be filled in, and Azure DevOps checks what it gets.
    const { name, allowedValues } = await getJson(url, auth, get).catch((): Json => ({}));
    return {
      field,
      name: typeof name === "string" ? name : field,
      values: Array.isArray(allowedValues) ? allowedValues.map(String) : [],
    };
  });
  return { error: typeof answer?.message === "string" ? answer.message : message, asks: await Promise.all(asks) };
}
