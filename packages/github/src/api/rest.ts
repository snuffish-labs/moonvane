// Questions to GitHub's REST API with the CLI's token. No Electron import: callers pass `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { noAnswer, refuse } from "./ask.js";

const headersOf = (token: string) => ({
  Accept: "application/vnd.github+json",
  Authorization: `Bearer ${token}`,
  "X-GitHub-Api-Version": "2022-11-28",
});
const put = (path: string, headers: Record<string, string>, get: typeof fetch) =>
  get(`https://api.github.com${path}`, { headers, signal: AbortSignal.timeout(60_000) });

/** An answer as it came, such as a log's text. */
export async function answerTo(path: string, token: string, get: typeof fetch): Promise<Response> {
  const res = await put(path, headersOf(token), get);
  await refuse(res);
  return res;
}

/** Sends a POST to GitHub's REST API, throwing `Offline`, `SignInRefused`, `RateLimited`, or `GitHubRefused` on failure. */
export async function postRest(path: string, body: unknown, token: string, get: typeof fetch): Promise<Response> {
  const headers = { ...headersOf(token), "Content-Type": "application/json" };
  const res = await get(`https://api.github.com${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  }).catch((err: unknown) => {
    throw noAnswer(err);
  });
  await refuse(res);
  return res;
}

/** The last answer to each question, with the tag GitHub gave it. */
export type KnownAnswers = Map<string, { tag: string; body: unknown }>;

/**
 * As `read`, for what is asked again and again: an answer that is still the same costs nothing of the hour's limit.
 * Rejects with `Offline` when GitHub can't be reached.
 */
export async function readAgain(path: string, token: string, get: typeof fetch, known: KnownAnswers): Promise<unknown> {
  const last = known.get(path);
  const headers = { ...headersOf(token), ...(last && { "If-None-Match": last.tag }) };
  const res = await put(path, headers, get).catch((err: unknown) => {
    throw noAnswer(err);
  });
  if (last && res.status === 304) return last.body;
  await refuse(res);
  const body: unknown = await res.json();
  const tag = res.headers.get("etag");
  if (tag === null) known.delete(path);
  else known.set(path, { tag, body });
  return body;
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
