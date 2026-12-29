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

/** No network, or none that reaches GitHub: nothing was asked or sent. */
export class Offline extends Error {
  constructor() {
    super("MoonVane can't reach GitHub");
  }
}

/** The CLI's token isn't taken any more, for whatever is asked. */
export class SignInRefused extends Error {
  constructor() {
    super("GitHub refused the sign-in. Run gh auth login, then try again.");
  }
}

/** What Node says when it finds no connection. */
const NO_NETWORK = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"]);
/** It says these of a connection it had too, and then what was sent may have arrived. */
const MAYBE_NO_NETWORK = new Set(["ENETUNREACH", "ENETDOWN", "EHOSTUNREACH", "ETIMEDOUT"]);

function neverConnected(cause: Error): boolean {
  // Every address of the host was tried, and none answered.
  if (cause instanceof AggregateError) return cause.errors.every((e) => e instanceof Error && neverConnected(e));
  const { code = "", syscall } = cause as NodeJS.ErrnoException;
  return NO_NETWORK.has(code) || (MAYBE_NO_NETWORK.has(code) && syscall === "connect");
}

/** `fetch`'s failure says only "fetch failed"; its cause says why. */
export function noAnswer(err: unknown): unknown {
  if (!(err instanceof TypeError) || !(err.cause instanceof Error)) return err;
  if (neverConnected(err.cause)) return new Offline();
  const { code } = err.cause as NodeJS.ErrnoException;
  return new Error(`${err.message}: ${err.cause.message || code}`, { cause: err.cause });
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
  if (res.status === 401) throw new SignInRefused();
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

/** Puts one question or change to GitHub. Rejects with `Offline` when it can't have arrived. */
export const post = (query: string, variables: Json, token: string, get: typeof fetch): Promise<Response> =>
  get("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(60_000),
  }).catch((err: unknown) => {
    throw noAnswer(err);
  });

/** What an answer says went wrong. Throws when GitHub limits you, which can come as an answer that looks fine. */
export async function answerOf(res: Response): Promise<{ data: unknown; errors: Json[] }> {
  await refuse(res);
  const body: unknown = await res.json();
  if (!isObject(body)) throw new Error("GitHub sent an answer that can't be read");
  const errors = Array.isArray(body.errors) ? body.errors.filter(isObject) : [];
  if (errors.some((e) => e.type === "RATE_LIMITED")) throw new RateLimited(untilOf(res.headers, Date.now()));
  return { data: body.data, errors };
}

/** The reasons, each once. */
export const reasonsOf = (errors: readonly Json[]): string[] => [
  ...new Set(errors.map((e) => (typeof e.message === "string" ? e.message : "GitHub gave no reason"))),
];

export async function ask(query: string, variables: Json, token: string, get: typeof fetch): Promise<Answer> {
  const { data, errors } = await answerOf(await post(query, variables, token, get));
  const missing = reasonsOf(errors);
  if (!isObject(data)) throw new Error(missing.join(" ") || "GitHub sent an answer without data");
  return { data, missing };
}
