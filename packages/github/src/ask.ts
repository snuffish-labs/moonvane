// One question to GitHub's GraphQL API with the CLI's token: refused sign-in, rate limits, and answers that come with
// only a part of what was asked. No Electron import: callers pass `fetch` in.

import { isObject } from "@moonvane/core/json-file";

export type Json = Record<string, unknown>;

/** GitHub asked to be left alone until `until`, a time in milliseconds. */
export class RateLimited extends Error {
  constructor(readonly until: number) {
    super("GitHub asks MoonVane to wait before it reads more");
  }
}

/** A minute is what GitHub asks for when it limits you without saying how long. */
const LIMITED_MS = 60_000;

/** When GitHub may be asked again after a limit: `Retry-After` in seconds, or the time the hour's points come back. */
function untilOf(headers: Headers, now: number): number {
  const after = Number(headers.get("retry-after") ?? Number.NaN);
  if (!Number.isNaN(after)) return now + after * 1000;
  const reset = Number(headers.get("x-ratelimit-reset") ?? Number.NaN);
  if (headers.get("x-ratelimit-remaining") === "0" && !Number.isNaN(reset)) return Math.max(now, reset * 1000);
  return now + LIMITED_MS;
}

/** Throws why GitHub refused, if it did. */
export async function refuse(res: Response): Promise<void> {
  if (res.status === 401) throw new Error("GitHub refused the sign-in. Run gh auth login, then try again.");
  const limited =
    res.status === 429 ||
    (res.status === 403 &&
      (res.headers.has("retry-after") ||
        res.headers.get("x-ratelimit-remaining") === "0" ||
        // Asked too much at once: at times only the words say so.
        /rate limit/i.test(await res.text())));
  if (limited) throw new RateLimited(untilOf(res.headers, Date.now()));
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
}

/** What came back, and what GitHub says it left out, such as an organization that wants its own sign-in first. */
export type Answer = { data: Json; missing: string[] };

export async function ask(query: string, variables: Json, token: string, get: typeof fetch): Promise<Answer> {
  const res = await get("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(60_000),
  });
  await refuse(res);
  const body: unknown = await res.json();
  if (!isObject(body)) throw new Error("GitHub sent an answer that can't be read");
  const errors = Array.isArray(body.errors) ? body.errors.filter(isObject) : [];
  // A limit on points comes as an answer that looks fine.
  if (errors.some((e) => e.type === "RATE_LIMITED")) throw new RateLimited(untilOf(res.headers, Date.now()));
  const missing = [
    ...new Set(errors.map((e) => (typeof e.message === "string" ? e.message : "GitHub gave no reason"))),
  ];
  if (!isObject(body.data)) throw new Error(missing.join(" ") || "GitHub sent an answer without data");
  return { data: body.data, missing };
}
