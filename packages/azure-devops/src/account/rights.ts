// Which rights a token has (plan DO1). Azure DevOps doesn't tell, so each is tried with one small read. No Electron
// import: callers pass `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { DevOpsRefused, getJson } from "../api/get.js";
import type { RightState, TokenRights } from "../protocol.js";

const API = "api-version=7.1";
/** The sign-in waits for these reads, so one that hangs is given up soon. */
const GIVE_UP = 10_000;

/** Tries each right of a token for `organization`, whose user is `userId`. Nothing is written, so writing isn't tried. */
export async function tokenRights(
  organization: string,
  userId: string,
  auth: string,
  get: typeof fetch,
): Promise<TokenRights> {
  const fetcher: typeof fetch = (url, init) => get(url, { ...init, signal: AbortSignal.timeout(GIVE_UP) });
  const org = encodeURIComponent(organization);
  const base = `https://dev.azure.com/${org}`;
  const read = (url: string): Promise<RightState> =>
    getJson(url, auth, fetcher).then(
      () => "has",
      // Any other failure, such as no network, says nothing about the token.
      (err: unknown) => (err instanceof DevOpsRefused && [401, 403].includes(err.status) ? "missing" : "unknown"),
    );
  // Builds and pull requests are only listed in a project.
  const inProject = async (path: string): Promise<RightState> => {
    const project = await firstProject;
    return project === null ? "unknown" : read(`${base}/${project}/_apis/${path}`);
  };
  const firstProject = getJson(`${base}/_apis/projects?$top=1&${API}`, auth, fetcher).then(
    ({ value }) => {
      const first: unknown = Array.isArray(value) ? value[0] : null;
      return isObject(first) && typeof first.id === "string" ? encodeURIComponent(first.id) : null;
    },
    () => null,
  );
  const [workItems, teams, builds, code, identity] = await Promise.all([
    read(`${base}/_apis/wit/fields/System.Id?${API}`),
    read(`${base}/_apis/teams?$mine=true&$top=1&api-version=7.1-preview.3`),
    inProject(`build/builds?$top=1&${API}`),
    inProject(`git/pullrequests?$top=1&${API}`),
    read(`https://vssps.dev.azure.com/${org}/_apis/identities?identityIds=${encodeURIComponent(userId)}&${API}`),
  ]);
  return { workItems, teams, builds, code, identity };
}
