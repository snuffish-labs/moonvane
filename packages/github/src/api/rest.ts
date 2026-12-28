// Questions to GitHub's REST API with the CLI's token. No Electron import: callers pass `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { refuse } from "./ask.js";

/** An answer as it came, such as a log's text. */
export async function answerTo(path: string, token: string, get: typeof fetch): Promise<Response> {
  const res = await get(`https://api.github.com${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    signal: AbortSignal.timeout(60_000),
  });
  await refuse(res);
  return res;
}

export async function read(
  path: string,
  token: string,
  get: typeof fetch,
): Promise<{ body: unknown; headers: Headers }> {
  const res = await answerTo(path, token, get);
  return { body: await res.json(), headers: res.headers };
}

/** Every page of a list. A page can be short though more follow, so GitHub's own word says which is the last. */
export async function* pagesOf(path: string, token: string, get: typeof fetch) {
  for (let page = 1; ; page++) {
    const { body, headers } = await read(
      `${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`,
      token,
      get,
    );
    if (!Array.isArray(body)) throw new Error(`GitHub sent no list for ${path}`);
    yield { items: body.filter(isObject), headers };
    if (!/rel="next"/.test(headers.get("link") ?? "")) return;
  }
}
