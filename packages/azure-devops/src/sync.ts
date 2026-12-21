// The Azure DevOps sync process (plan M3, R2; decision 0007): main forks it as a utilityProcess and asks for each
// sync over its parent port, so a hung request stalls this process, never the window.

import type { PullStats, SyncReply } from "./protocol.js";
import { requestOf, syncPulls } from "./pulls.js";

/** Electron's `process.parentPort` in a utilityProcess; Node's own types don't have it. */
type ParentPort = {
  postMessage(msg: SyncReply): void;
  on(event: "message", fn: (e: { data: unknown }) => void): unknown;
};

const port = (process as unknown as { parentPort?: ParentPort }).parentPort;
if (!port) throw new Error("The Azure DevOps sync runs only as MoonVane's utilityProcess");

/** Sizes by pull request and push across syncs in this process; `syncPulls` drops closed PRs and older pushes. */
const sizes = new Map<string, PullStats>();

// Main asks again only after an answer, so syncs never overlap. A request that isn't one is main's bug: it throws, the
// process dies, and main logs that and starts another.
port.on("message", ({ data }) => {
  const req = requestOf(data);
  // syncPulls doesn't reject: each organization's failure comes back in the reply.
  void syncPulls(req, fetch, sizes).then((reply) => port.postMessage(reply));
});
port.postMessage({ type: "ready" });
