// The process for Claude's other reads of a teammate's pull request (plan M3 PC3; decision 0007): main forks it for
// one read, sends the request over its parent port, and gets the answer or why it failed; then the process ends.

import { query } from "@anthropic-ai/claude-agent-sdk";
import { buildSdkEnv, claudePath, loadToken } from "./env.js";
import { type PullAskReply, type PullAskRequest, pushRead } from "./pull-ask.js";

type ParentPort = {
  postMessage(msg: PullAskReply): void;
  once(event: "message", fn: (e: { data: unknown }) => void): unknown;
};

const port = (process as unknown as { parentPort?: ParentPort }).parentPort;
if (!port) throw new Error("Claude's read of a pull request runs only as Klådler's utilityProcess");

port.once("message", ({ data }) => {
  const { cwd, ask } = data as PullAskRequest;
  const cfg = { cwd, claudePath: claudePath(), env: buildSdkEnv(process.env, loadToken()), query };
  pushRead(ask, cfg)
    .then(
      (read) => port.postMessage({ type: "push", read }),
      (err: unknown) => port.postMessage({ type: "failed", error: err instanceof Error ? err.message : String(err) }),
    )
    // One read per process: the port alone would keep it alive.
    .finally(() => process.exit(0));
});
