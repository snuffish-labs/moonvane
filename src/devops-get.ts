// Reading from Azure DevOps's REST API with the user's sign-in, for the modules that read a pull request (its diff,
// threads and pushes). No Electron import: callers pass `fetch` in.

import { isObject } from "@kladler/core/json-file";

export type Json = Record<string, unknown>;

const TIMEOUT_MS = 60_000;

/** A GET that answered OK; a refused sign-in or any other status throws with what Azure DevOps said. */
export async function get(url: string, auth: string, fetcher: typeof fetch): Promise<Response> {
  const res = await fetcher(url, { headers: { Authorization: auth }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  // A bad token gets 203 and Azure DevOps's sign-in page, not 401.
  if (res.status === 401 || res.status === 203) throw new Error("Azure DevOps refused the sign-in");
  if (!res.ok) throw new Error(`Azure DevOps answered ${res.status} ${res.statusText} for ${new URL(url).pathname}`);
  return res;
}

/** A GET whose answer is a JSON object. */
export async function getJson(url: string, auth: string, fetcher: typeof fetch): Promise<Json> {
  const data: unknown = await (await get(url, auth, fetcher)).json();
  if (!isObject(data)) throw new Error(`Azure DevOps sent no object for ${new URL(url).pathname}`);
  return data;
}
