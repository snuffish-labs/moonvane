// The process for Claude's other reads of a pull request (plan M3 PC3; decision 0007): main forks it for
// one read, sends the request over its parent port, and gets the answer or why it failed; then the process ends.

import { query } from "@anthropic-ai/claude-agent-sdk";
import { buildSdkEnv, claudePath, loadToken } from "./env.js";
import { askAboutPull, type PullAskReply, type PullAskRequest, pushRead, suggestNextSteps } from "./pull-ask.js";

type ParentPort = {
  postMessage(msg: PullAskReply): void;
  once(event: "message", fn: (e: { data: unknown }) => void): unknown;
};

const port = (process as unknown as { parentPort?: ParentPort }).parentPort;
if (!port) throw new Error("Claude's read of a pull request runs only as Klådler's utilityProcess");

/** The one read the request asks for, as its answer. */
function answer(request: PullAskRequest): Promise<PullAskReply> {
  const cfg = { cwd: request.cwd, claudePath: claudePath(), env: buildSdkEnv(process.env, loadToken()), query };
  if (request.kind === "question")
    return askAboutPull(request.ask, cfg).then((a): PullAskReply => ({ type: "answer", answer: a }));
  if (request.kind === "threads")
    return suggestNextSteps(request.ask, cfg).then(
      (suggestions): PullAskReply => ({ type: "suggestions", suggestions }),
    );
  return pushRead(request.ask, cfg).then((read): PullAskReply => ({ type: "push", read }));
}

port.once("message", ({ data }) => {
  answer(data as PullAskRequest)
    .then(
      (reply) => port.postMessage(reply),
      (err: unknown) => port.postMessage({ type: "failed", error: err instanceof Error ? err.message : String(err) }),
    )
    // One read per process: the port alone would keep it alive.
    .finally(() => process.exit(0));
});
