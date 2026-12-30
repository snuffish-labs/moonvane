// The GitHub sync process (plan GH2, decisions 0007 and 2054): main forks it as a utilityProcess and asks for each read
// over its parent port, so a hung request stalls this process, never the window.

import { isObject } from "@moonvane/core/json-file";
import { whoAmI } from "./account/account.js";
import { RateLimited } from "./api/ask.js";
import { readIssues } from "./issues/issues.js";
import { readPulls } from "./pulls/pulls.js";
import type { SyncReply, SyncRequest } from "./sync-child.js";
import { type KnownSteps, readBuilds } from "./waits/builds.js";
import { type KnownDiscussions, readDiscussions } from "./waits/discussions.js";

/** Electron's `process.parentPort` in a utilityProcess; Node's own types don't have it. */
type ParentPort = {
  postMessage(msg: SyncReply): void;
  on(event: "message", fn: (e: { data: unknown }) => void): unknown;
};

const port = (process as unknown as { parentPort?: ParentPort }).parentPort;
if (!port) throw new Error("The GitHub sync runs only as MoonVane's utilityProcess");

function requestOf(data: unknown): SyncRequest {
  const { token, tracked, opened } = isObject(data) ? data : {};
  if (typeof token !== "string" || !isObject(tracked) || !Array.isArray(opened))
    throw new Error("The GitHub sync got no sync request");
  return { token, tracked: tracked as Record<string, string>, opened };
}

const knownDiscussions: KnownDiscussions = new Map();
const knownSteps: KnownSteps = new Map();

/** What `reading` brings, or why it couldn't: one part mustn't hold up the others. */
const orWhy = <T>(reading: Promise<T>): Promise<T | { error: string }> =>
  reading.catch((err: unknown) => {
    if (err instanceof RateLimited) throw err;
    return { error: err instanceof Error ? err.message : String(err) };
  });

async function read({ token, tracked, opened }: SyncRequest): Promise<SyncReply> {
  try {
    const account = await whoAmI(token, fetch);
    const pulls = await readPulls(tracked, account.login, token, fetch, opened);
    const yours = await orWhy(readIssues(pulls.tracked, token, fetch));
    const { login } = account;
    const discussions = await orWhy(readDiscussions(pulls.tracked, login, token, fetch, knownDiscussions));
    const builds = await orWhy(readBuilds(pulls.tracked, tracked, login, token, fetch, knownSteps));
    const issues = "error" in yours ? null : yours.issues;
    const missingIssues = "error" in yours ? [yours.error] : yours.missing;
    return { type: "read", account, ...pulls, issues, missingIssues, discussions, builds };
  } catch (err) {
    const until = err instanceof RateLimited ? err.until : null;
    return { type: "failed", error: err instanceof Error ? err.message : String(err), until };
  }
}

// Main asks again only after the answer, so two reads never overlap. A request that isn't one is main's bug: it throws,
// the process dies, and main says so and starts another.
port.on("message", ({ data }) => {
  void read(requestOf(data)).then((reply) => port.postMessage(reply));
});
port.postMessage({ type: "ready" });
