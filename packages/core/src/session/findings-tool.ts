// How an ordinary session hands MoonVane what a review of a pull request found (plan RV2). Main knows the pull requests,
// so the call asks main, which keeps the findings; the review shows them as drafts only the user sees.

import { createSdkMcpServer, type McpSdkServerConfigWithInstance, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { FINDINGS_SERVER, SEVERITIES } from "../protocol.js";
import { type AppCalls, answered } from "./app-tools.js";

export const FINDINGS_PROMPT = `## When you have reviewed a pull request
When a review skill, or the user, has you review a pull request, hand what you found to MoonVane with \`hand_in_findings\` once you are done: it shows each finding on its line in the user's review. It posts nothing, so it is right also where a skill says to post nothing. Still give the user your answer as the skill says.`;

const filled = z.string().trim().min(1);

const finding = z.object({
  path: filled.describe("The file, from the repository's root, as in src/app.ts"),
  line: z.number().int().min(1).describe("The line in the file at the commit you reviewed; the last one of several"),
  severity: z
    .enum(SEVERITIES)
    .describe("blocking: the change shouldn't go in with it. should-fix: worth fixing first. minor: the rest"),
  verified: z.boolean().describe("true only when you showed that it happens, in the code or by running it"),
  title: filled.max(120).describe("What is wrong, in a few plain words"),
  happens: filled.describe("What goes wrong and when, in a sentence or two"),
  proof: filled.describe("How you know: the lines you followed, or what you ran. Say so when it is only likely"),
  fix: filled.describe("What to do about it"),
  text: filled.describe(
    "The comment to the author, in Markdown. It is posted only if the user adds it to their review",
  ),
});

/** The server that holds the tool. One for each agent, as an MCP server serves one connection. */
export function findingsServer(calls: AppCalls): McpSdkServerConfigWithInstance {
  const handIn = tool(
    "hand_in_findings",
    "Show what your review of a pull request found on its lines in the user's review in MoonVane, as drafts only the user sees. Nothing is posted. Give everything in one call: a later call by the same skill for the same pull request takes the place of the earlier one.",
    {
      pull: z.number().int().min(1).describe("The pull request's number, in the repository of the working folder"),
      commit: z
        .string()
        .regex(/^[0-9a-f]{40,64}$/)
        .describe("The whole id of the pull request's last commit that you reviewed; the lines are read in it"),
      by: filled.max(60).describe("The name of the skill that did the review, or review when none did"),
      findings: z.array(finding).max(100).describe("The most serious first. Empty when you found nothing"),
    },
    (given) => answered(calls, { tool: "hand_in_findings", ...given }),
  );
  return createSdkMcpServer({ name: FINDINGS_SERVER, version: "1.0.0", tools: [handIn] });
}
