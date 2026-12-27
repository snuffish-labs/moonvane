// The GitHub sync process (plan GH2, decisions 0007 and 2054): main forks it as a utilityProcess and asks for each read
// over its parent port, so a hung request stalls this process, never the window.

import { isObject } from "@moonvane/core/json-file";
import { whoAmI } from "./account.js";
import { RateLimited } from "./ask.js";
import { readIssues } from "./issues.js";
import { readPulls } from "./pulls.js";
import type { SyncReply, SyncRequest } from "./sync-child.js";

/** Electron's `process.parentPort` in a utilityProcess; Node's own types don't have it. */
type ParentPort = {
  postMessage(msg: SyncReply): void;
  on(event: "message", fn: (e: { data: unknown }) => void): unknown;
};

const port = (process as unknown as { parentPort?: ParentPort }).parentPort;
if (!port) throw new Error("The GitHub sync runs only as MoonVane's utilityProcess");

function requestOf(data: unknown): SyncRequest {
  const { token, tracked } = isObject(data) ? data : {};
  if (typeof token !== "string" || !isObject(tracked)) throw new Error("The GitHub sync got no sync request");
  return { token, tracked: tracked as Record<string, string> };
}

async function read({ token, tracked }: SyncRequest): Promise<SyncReply> {
  try {
    const account = await whoAmI(token, fetch);
    const pulls = await readPulls(tracked, account.login, token, fetch);
    const { issues, missing } = await readIssues(pulls.tracked, token, fetch);
    return { type: "read", account, ...pulls, issues, missing: [...new Set([...pulls.missing, ...missing])] };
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
