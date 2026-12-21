// The read-only host's own process: main forks it as a utilityProcess for one read-only query, sends a ReadOnlyRequest
// over its parent port, and gets the result or why it failed; then the process ends.

import { query } from "@anthropic-ai/claude-agent-sdk";
import { buildSdkEnv, claudePath, loadToken } from "./env.js";
import { isObject } from "./json-file.js";
import { type ReadOnlyReply, type ReadOnlyRequest, runReadOnly } from "./read-only.js";

type ParentPort = {
  postMessage(msg: ReadOnlyReply): void;
  once(event: "message", fn: (e: { data: unknown }) => void): unknown;
};

const port = (process as unknown as { parentPort?: ParentPort }).parentPort;
if (!port) throw new Error("Claude's read-only host runs only as MoonVane's utilityProcess");

/** Checks the request where it enters the child process. */
function requestOf(data: unknown): ReadOnlyRequest {
  if (
    !isObject(data) ||
    typeof data.cwd !== "string" ||
    typeof data.prompt !== "string" ||
    typeof data.timeoutMs !== "number" ||
    !Number.isFinite(data.timeoutMs) ||
    data.timeoutMs <= 0 ||
    typeof data.what !== "string" ||
    (data.schema !== undefined && !isObject(data.schema)) ||
    (data.resume !== undefined && typeof data.resume !== "string") ||
    (data.forkSession !== undefined && typeof data.forkSession !== "boolean") ||
    (data.maxTurns !== undefined && (!Number.isInteger(data.maxTurns) || (data.maxTurns as number) <= 0)) ||
    (data.token !== undefined && typeof data.token !== "string")
  )
    throw new Error("Claude's read-only host got a request it can't read");
  return data as ReadOnlyRequest;
}

port.once("message", ({ data }) => {
  const run = async (): Promise<ReadOnlyReply> => {
    const request = requestOf(data);
    const cfg = { claudePath: claudePath(), env: buildSdkEnv(process.env, request.token ?? loadToken()), query };
    const done = await runReadOnly(request, cfg);
    return { type: "done", ...done };
  };
  run()
    .then(
      (reply) => port.postMessage(reply),
      (err: unknown) => port.postMessage({ type: "failed", error: err instanceof Error ? err.message : String(err) }),
    )
    // One query per process: the port alone would keep it alive.
    .finally(() => process.exit(0));
});
