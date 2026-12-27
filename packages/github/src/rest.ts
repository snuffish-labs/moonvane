// One question to GitHub's REST API with the CLI's token. No Electron import: callers pass `fetch` in.

import { refuse } from "./ask.js";

export async function read(
  path: string,
  token: string,
  get: typeof fetch,
): Promise<{ body: unknown; headers: Headers }> {
  const res = await get(`https://api.github.com${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    signal: AbortSignal.timeout(60_000),
  });
  refuse(res);
  return { body: await res.json(), headers: res.headers };
}
