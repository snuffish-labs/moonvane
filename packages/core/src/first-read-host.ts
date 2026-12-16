// The first read's own process (plan M3, F2; decision 0007): main forks it as a utilityProcess for one read, sends
// the ask over its parent port, and gets the read or why it failed; then the process ends. A read that hangs stalls
// only this process.

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { buildSdkEnv, loadToken } from "./env.js";
import { type FirstReadReply, type FirstReadRequest, firstRead } from "./first-read.js";

type ParentPort = {
  postMessage(msg: FirstReadReply): void;
  once(event: "message", fn: (e: { data: unknown }) => void): unknown;
};

const port = (process as unknown as { parentPort?: ParentPort }).parentPort;
if (!port) throw new Error("Claude's first read runs only as Klådler's utilityProcess");

/** The Claude Code the sessions use: the user's own install, as vc finds it. */
function claudePath(): string {
  const local = join(homedir(), ".local", "bin", "claude");
  return existsSync(local) ? local : "claude";
}

port.once("message", ({ data }) => {
  const { cwd, ask } = data as FirstReadRequest;
  const run = async () =>
    firstRead(ask, { cwd, claudePath: claudePath(), env: buildSdkEnv(process.env, loadToken()), query });
  run()
    .then(
      (read) => port.postMessage({ type: "read", read }),
      (err: unknown) => port.postMessage({ type: "failed", error: err instanceof Error ? err.message : String(err) }),
    )
    // One read per process: the port alone would keep it alive.
    .finally(() => process.exit(0));
});
