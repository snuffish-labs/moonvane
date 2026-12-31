// How an ordinary session hands MoonVane what a review found: of a pull request (plan RV2), or of what a session changed
// itself (plan RV6). Main knows the pull requests and the sessions, so the call asks main, which keeps the findings; only
// the user sees them.

import { createSdkMcpServer, type McpSdkServerConfigWithInstance, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { FINDINGS_SERVER, SEVERITIES } from "../protocol.js";
import { type AppCalls, answered } from "./app-tools.js";

export const FINDINGS_PROMPT = `## When you have reviewed code
When a review skill, or the user, has you review a pull request, or the changes in this folder, hand what you found to MoonVane with \`hand_in_findings\` once you are done: it shows each finding to the user, who picks what to do about it. It posts nothing, so it is right also where a skill says to post nothing. Leave \`pull\` and \`commit\` out when you didn't review a pull request, and then don't fix what you found unless you are asked to. Still give the user your answer as the skill says.`;

const filled = z.string().trim().min(1);

const finding = z.object({
  path: filled.describe("The file, from the repository's root, as in src/app.ts"),
  line: z.number().int().min(1).describe("The line in the file as you reviewed it; the last one of several"),
  severity: z
    .enum(SEVERITIES)
    .describe("blocking: the change shouldn't go in with it. should-fix: worth fixing first. minor: the rest"),
  verified: z.boolean().describe("true only when you showed that it happens, in the code or by running it"),
  title: filled.max(120).describe("What is wrong, in a few plain words"),
  happens: filled.describe("What goes wrong and when, in a sentence or two"),
  proof: filled.describe("How you know: the lines you followed, or what you ran. Say so when it is only likely"),
  fix: filled.describe("What to do about it"),
  text: filled.describe("The comment to the author, in Markdown. It is sent only if the user picks it"),
});

/** The server that holds the tool. One for each agent, as an MCP server serves one connection. */
export function findingsServer(calls: AppCalls): McpSdkServerConfigWithInstance {
  const handIn = tool(
    "hand_in_findings",
    "Show the user in MoonVane what your review found: of a pull request, on its lines in their review, or of the changes in this folder, in the chat of the session that made them. Only the user sees it, and nothing is posted. Give everything in one call: a later call by the same skill for the same changes takes the place of the earlier one.",
    {
      pull: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe(
          "The pull request's number, in the repository of the working folder. Leave it out when you reviewed the changes in the folder itself",
        ),
      commit: z
        .string()
        .regex(/^[0-9a-f]{40,64}$/)
        .optional()
        .describe("With pull: the whole id of its last commit that you reviewed; the lines are read in it"),
      by: filled.max(60).describe("The name of the skill that did the review, or review when none did"),
      findings: z.array(finding).max(100).describe("The most serious first. Empty when you found nothing"),
    },
    async ({ pull, commit, by, findings }) => {
      if (pull === undefined) return answered(calls, { tool: "hand_in_findings", by, findings });
      if (commit !== undefined) return answered(calls, { tool: "hand_in_findings", pull, commit, by, findings });
      const text = "Give the commit too: the whole id of the pull request's last commit that you reviewed.";
      return { content: [{ type: "text" as const, text }], isError: true };
    },
  );
  return createSdkMcpServer({ name: FINDINGS_SERVER, version: "1.0.0", tools: [handIn] });
}
