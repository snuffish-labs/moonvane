// The Azure DevOps sync process (plan M3, R2; decision 0007): main forks it as a utilityProcess and asks for each
// sync over its parent port, so a hung request stalls this process, never the window.

import { heeding } from "./api/retry-after.js";
import type { PullStats, SyncReply } from "./protocol.js";
import { requestOf, syncPulls } from "./pulls/pulls.js";
import { type KnownSteps, readBuilds } from "./waits/builds.js";
import { nothingKnown, readDiscussions } from "./waits/discussions.js";
import { readWork, type States } from "./work/work.js";

/** Electron's `process.parentPort` in a utilityProcess; Node's own types don't have it. */
type ParentPort = {
  postMessage(msg: SyncReply): void;
  on(event: "message", fn: (e: { data: unknown }) => void): unknown;
};

const port = (process as unknown as { parentPort?: ParentPort }).parentPort;
if (!port) throw new Error("The Azure DevOps sync runs only as MoonVane's utilityProcess");

/** Sizes by pull request and push across syncs in this process; `syncPulls` drops closed PRs and older pushes. */
const sizes = new Map<string, PullStats>();
/** What each project's states mean, across reads in this process. */
const states = new Map<string, Promise<States>>();

const discussions = nothingKnown();
/** The failed steps read before, with their logs. */
const steps: KnownSteps = new Map();

// Main asks for each kind again only after its answer, so two of a kind never overlap. A request that isn't one is
// main's bug: it throws, the process dies, and main logs that and starts another.
port.on("message", ({ data }) => {
  const req = requestOf(data);
  const heed = heeding(fetch);
  // None rejects: each organization's failure comes back in the reply.
  if (req.type === "work")
    void readWork(req.organizations, req.auth, heed.get, states).then((read) =>
      port.postMessage({ type: "worked", ...read, wait: heed.wait() }),
    );
  else if (req.type === "discussions")
    void readDiscussions(req.organizations, req.auth, heed.get, discussions, states).then((read) =>
      port.postMessage({ type: "discussed", ...read, wait: heed.wait() }),
    );
  else if (req.type === "builds")
    void readBuilds(req.organizations, req.auth, heed.get, steps).then((read) =>
      port.postMessage({ type: "built", ...read, wait: heed.wait() }),
    );
  else
    void syncPulls(req, heed.get, sizes, (step) => port.postMessage({ type: "progress", ...step })).then((read) =>
      port.postMessage({ ...read, wait: heed.wait() }),
    );
});
port.postMessage({ type: "ready" });
