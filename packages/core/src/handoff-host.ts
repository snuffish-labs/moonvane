// The handoff's own process (plan M4, HO1a; decision 0017): main forks it as a utilityProcess for one handoff, sends
// the session to fork over its parent port, and gets the outline or why it failed; then the process ends.

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { buildSdkEnv, loadToken } from "./env.js";
import { type HandoffReply, type HandoffRequest, writeHandoff } from "./handoff.js";

type ParentPort = {
  postMessage(msg: HandoffReply): void;
  once(event: "message", fn: (e: { data: unknown }) => void): unknown;
};

const port = (process as unknown as { parentPort?: ParentPort }).parentPort;
if (!port) throw new Error("Claude's handoff runs only as Klådler's utilityProcess");

/** A handoff that runs longer than this is stopped and shown as failed. */
const HANDOFF_MS = 5 * 60_000;

/** The Claude Code the sessions use: the user's own install, as vc finds it. */
function claudePath(): string {
  const local = join(homedir(), ".local", "bin", "claude");
  return existsSync(local) ? local : "claude";
}

port.once("message", ({ data }) => {
  const request = data as HandoffRequest;
  const run = async () =>
    writeHandoff(request, {
      claudePath: claudePath(),
      env: buildSdkEnv(process.env, loadToken()),
      query,
      timeoutMs: HANDOFF_MS,
    });
  run()
    .then(
      (outline) => port.postMessage({ type: "written", outline }),
      (err: unknown) => port.postMessage({ type: "failed", error: err instanceof Error ? err.message : String(err) }),
    )
    // One handoff per process: the port alone would keep it alive.
    .finally(() => process.exit(0));
});
