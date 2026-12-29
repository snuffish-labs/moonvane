// What a session's conversation had cost when its Claude Code last ended. Claude Code writes that in the transcript, and
// one that resumes the session counts on from there, in the totals it reports after each turn.

import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import type { ModelUsage } from "@anthropic-ai/claude-agent-sdk";
import { isObject } from "../json-file.js";
import type { UsageInfo } from "../protocol.js";
import { findTranscript } from "./cwd.js";

/** What a conversation cost so far, in dollars at API prices and in tokens. */
export type UsageTotals = Pick<UsageInfo, "costUsd" | "tokens">;

/** Token totals across every model the session used (main loop, subagents, compaction). */
export function sumModelUsage(modelUsage: Record<string, ModelUsage> | undefined): UsageInfo["tokens"] {
  const t = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  for (const m of Object.values(modelUsage ?? {})) {
    t.input += m.inputTokens ?? 0;
    t.output += m.outputTokens ?? 0;
    t.cacheRead += m.cacheReadInputTokens ?? 0;
    t.cacheWrite += m.cacheCreationInputTokens ?? 0;
  }
  return t;
}

/** Tokens of every kind together. */
export const allTokens = ({ input, output, cacheRead, cacheWrite }: UsageInfo["tokens"]): number =>
  input + output + cacheRead + cacheWrite;

/** The totals Claude Code starts at when it resumes session `id`; null when it starts at zero. */
export async function storedUsage(id: string): Promise<UsageTotals | null> {
  let last: string | null = null;
  // In pieces, as a long session's file is large.
  for await (const line of createInterface({ input: createReadStream(findTranscript(id)), crlfDelay: Infinity }))
    if (line.startsWith('{"type":"cost-state"')) last = line;
  if (last === null) return null;
  const { totalCostUSD, modelUsage }: Record<string, unknown> = JSON.parse(last);
  if (typeof totalCostUSD !== "number" || !isObject(modelUsage))
    throw new Error("Claude Code keeps it in another form now.");
  return { costUsd: totalCostUSD, tokens: sumModelUsage(modelUsage as Record<string, ModelUsage>) };
}
