// The read-only host's own process: main forks it as a utilityProcess for one read-only query, sends a ReadOnlyRequest
// over its parent port, and gets the result or why it failed; then the process ends.

import { query } from "@anthropic-ai/claude-agent-sdk";
import { buildSdkEnv, checkClaudeAccount, claudePath, loadToken, onOwnLogin } from "./claude-code/env.js";
import { storedUsage, type UsageTotals } from "./conversation/stored-usage.js";
import { isObject } from "./json-file.js";
import { isProviderId, isSignIn } from "./protocol.js";
import { runAntigravityReadOnly } from "./providers/antigravity/read-only.js";
import { STOP } from "./read-only/host-ask.js";
import { type ReadOnlyReply, type ReadOnlyRequest, runReadOnly, type Spent } from "./read-only/read-only.js";

type ParentPort = {
  postMessage(msg: ReadOnlyReply): void;
  on(event: "message", fn: (e: { data: unknown }) => void): unknown;
};

const port = (process as unknown as { parentPort?: ParentPort }).parentPort;
if (!port) throw new Error("Claude's read-only host runs only as MoonVane's utilityProcess");

/** Checks the request where it enters the child process. */
function requestOf(data: unknown): ReadOnlyRequest {
  if (
    !isObject(data) ||
    typeof data.kind !== "string" ||
    typeof data.cwd !== "string" ||
    typeof data.prompt !== "string" ||
    typeof data.timeoutMs !== "number" ||
    !Number.isFinite(data.timeoutMs) ||
    data.timeoutMs <= 0 ||
    typeof data.what !== "string" ||
    (data.provider !== undefined && !isProviderId(data.provider)) ||
    (data.schema !== undefined && !isObject(data.schema)) ||
    (data.resume !== undefined && typeof data.resume !== "string") ||
    (data.forkSession !== undefined && typeof data.forkSession !== "boolean") ||
    (data.maxTurns !== undefined && (!Number.isInteger(data.maxTurns) || (data.maxTurns as number) <= 0)) ||
    (data.signIn !== undefined && !isSignIn(data.signIn))
  )
    throw new Error("Claude's read-only host got a request it can't read");
  return data as ReadOnlyRequest;
}

// SIGTERM's default ends this process without an "exit" event, which is where the SDK kills Claude Code, so Claude would
// go on working alone.
process.once("SIGTERM", () => process.exit(0));

/** What the ask itself cost: Claude Code counts on from what the session it resumes had cost. */
function spentOnTop({ usd, tokens }: Spent, before: UsageTotals | null): Spent {
  if (!before) return { usd, tokens };
  return {
    usd: usd - before.costUsd,
    tokens: {
      input: tokens.input - before.tokens.input,
      output: tokens.output - before.tokens.output,
      cacheRead: tokens.cacheRead - before.tokens.cacheRead,
      cacheWrite: tokens.cacheWrite - before.tokens.cacheWrite,
    },
  };
}

/** What the session an ask resumes had cost, or why that can't be read. */
async function costBefore(resume: string | undefined): Promise<UsageTotals | null | Error> {
  if (resume === undefined) return null;
  return storedUsage(resume).catch((err: unknown) => (err instanceof Error ? err : new Error(String(err))));
}

/** How long Claude Code gets to leave by itself. */
const LEAVE_MS = 1_000;
/** The one query, once it is asked. */
let asked: AbortController | null = null;

port.on("message", ({ data }) => {
  if (isObject(data) && data.type === STOP.type) {
    // Ending the query closes Claude Code's input, which it leaves on, also on Windows; this process then ends below.
    // One still there after that gets the SDK's SIGTERM as this process exits, before main's own kill.
    asked?.abort();
    setTimeout(() => process.exit(0), asked ? LEAVE_MS : 0);
    return;
  }
  const abort = new AbortController();
  asked = abort;
  let spent: Spent | undefined;
  const reply = (msg: ReadOnlyReply) => port.postMessage(spent ? { ...msg, spent } : msg);
  const run = async (): Promise<ReadOnlyReply> => {
    const request = requestOf(data);
    if (request.provider === "antigravity") {
      const done = await runAntigravityReadOnly(request, { env: process.env }, abort);
      return { type: "done", ...done };
    }
    const env = buildSdkEnv(process.env, request.signIn ?? { token: loadToken() });
    // A query of one prompt sends it at once, so who pays is asked first. A token needs no asking: nothing outranks it.
    if (onOwnLogin(env)) await checkClaudeAccount(env);
    const before = await costBefore(request.resume);
    const onSpent = (cost: Spent) => {
      // Main logs it. An ask isn't lost over what it cost.
      if (before instanceof Error) console.error(`what it cost can't be told: ${before.message}`);
      else spent = spentOnTop(cost, before);
    };
    const cfg = { claudePath: claudePath(), env, query, onSpent };
    const done = await runReadOnly(request, cfg, abort);
    return { type: "done", ...done };
  };
  run()
    .then(
      (done) => reply(done),
      (err: unknown) => reply({ type: "failed", error: err instanceof Error ? err.message : String(err) }),
    )
    // One query per process: the port alone would keep it alive.
    .finally(() => process.exit(0));
});
