// The handoff's own process (plan M4, HO1a and HO3c; decision 0017): main forks it as a utilityProcess for one fork of a
// session, sends the session (and a question, for Ask phase N) over its parent port, and gets the outline or the answer,
// or why it failed; then the process ends.

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { buildSdkEnv, loadToken } from "./env.js";
import { type AskRequest, askSession, type HandoffReply, type HandoffRequest, writeHandoff } from "./handoff.js";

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
  const request = data as HandoffRequest | AskRequest;
  const cfg = { claudePath: claudePath(), env: buildSdkEnv(process.env, loadToken()), query, timeoutMs: HANDOFF_MS };
  const run = async (): Promise<HandoffReply> =>
    "question" in request
      ? { type: "answered", answer: await askSession(request, request.question, cfg) }
      : { type: "written", outline: await writeHandoff(request, cfg) };
  run()
    .then(
      (reply) => port.postMessage(reply),
      (err: unknown) => port.postMessage({ type: "failed", error: err instanceof Error ? err.message : String(err) }),
    )
    // One fork per process: the port alone would keep it alive.
    .finally(() => process.exit(0));
});
