// How a session answers each comment of the user's review of its work (plan RV4). Main keeps the comments, so the call
// asks main; Review shows each answer under the comment. The review's message says when to call it.

import { createSdkMcpServer, type McpSdkServerConfigWithInstance, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { ANSWER_STATES, ANSWERS_SERVER } from "../protocol.js";
import { type AppCalls, answered } from "./app-tools.js";

const filled = z.string().trim().min(1);

const answer = z.object({
  comment: z.number().int().min(1).describe("The comment's number in the user's review"),
  state: z
    .enum(ANSWER_STATES)
    .describe(
      "fixed: you did what it asks. not-fixed: you didn't, or only in part. disagrees: you think it would be wrong, and left it for the user to say. answered: it only asks something, your text is the answer, and nothing is left to do",
    ),
  text: filled
    .max(600)
    .describe("What you did, why not, why you disagree, or the answer to what it asks, in a sentence or two"),
  changed: z
    .array(
      z.object({
        path: filled.describe("The file, from the repository's root, as the review writes it"),
        line: z.number().int().min(1).describe("The line in the file now"),
      }),
    )
    .max(10)
    .describe("Where the change that answers it is, or the code that shows why not. Empty when there is none"),
});

/** The server that holds the tool. One for each agent, as an MCP server serves one connection. */
export function answersServer(calls: AppCalls): McpSdkServerConfigWithInstance {
  const answerComments = tool(
    "answer_comments",
    "Answer the numbered comments of the user's review of your work in MoonVane: each answer shows with its comment in their Review. A later answer to the same comment takes the place of the earlier one.",
    { answers: z.array(answer).min(1).max(100) },
    ({ answers }) => answered(calls, { tool: "answer_comments", answers }),
  );
  return createSdkMcpServer({ name: ANSWERS_SERVER, version: "1.0.0", tools: [answerComments] });
}
