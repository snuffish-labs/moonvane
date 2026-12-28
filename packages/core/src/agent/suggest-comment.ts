// The one tool of MoonVane's a read-only session has (decision 0052): Claude suggests a comment on a line. It only
// checks the place and answers. The window finds the call in the conversation and shows it as a draft only the user sees.

import { readFileSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { createSdkMcpServer, type McpSdkServerConfigWithInstance, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { SUGGEST_COMMENT_TOOL } from "../protocol.js";
import { git } from "../review/diff.js";

const [, SERVER = "", NAME = ""] = SUGGEST_COMMENT_TOOL.split("__");

/** Why a comment can't go on a line of a file in `cwd`; null when it can. */
export function whyNoComment(cwd: string, at: { path: string; line: number; text: string }): string | null {
  const file = resolve(cwd, at.path);
  const inside = relative(cwd, file);
  if (isAbsolute(at.path) || inside.startsWith(`..${sep}`) || inside === ".." || inside === "")
    return `Write the path from the working folder, as in src/app.ts, not ${at.path}.`;
  // The window finds the file by its path as Git writes it.
  if (inside.split(sep).join("/") !== at.path) return `Write the path as ${inside.split(sep).join("/")}.`;
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return `There is no file ${at.path}.`;
  const lines = readFileSync(file, "utf8").replace(/\n$/, "").split("\n").length;
  if (at.line > lines) return `${at.path} has ${lines} lines, so none is ${at.line}.`;
  if (!at.text.trim()) return "The comment has no text.";
  return null;
}

/** What Claude hears of a comment it suggested. The window reads the commit: after a push the line may hold other code. */
export async function takenAs(cwd: string, at: { path: string; line: number }): Promise<string> {
  const commit = (await git(cwd, ["rev-parse", "HEAD"])).trim();
  return `A draft for the reviewer at ${at.path}:${at.line}, commit ${commit}. It isn't posted, and shows only on a file the pull request changes.`;
}

/** The server that holds the tool, one per query. */
export function suggestCommentServer(cwd: string): Record<string, McpSdkServerConfigWithInstance> {
  const suggest = tool(
    NAME,
    "Suggest a review comment to the author on one line of a file. The reviewer sees it as a draft at that line and decides whether to post it; nothing is sent. Use it when the conversation leads to a comment worth leaving, or the reviewer asks for one.",
    {
      path: z.string().describe("The file, from the working folder, as in src/app.ts"),
      line: z.number().int().min(1).describe("The line in the file as it is in the working folder"),
      text: z.string().describe("The comment, written to the author, in Markdown"),
    },
    async (at) => {
      const why = whyNoComment(cwd, at);
      return why
        ? { content: [{ type: "text", text: why }], isError: true }
        : { content: [{ type: "text", text: await takenAs(cwd, at) }] };
    },
  );
  return { [SERVER]: createSdkMcpServer({ name: SERVER, version: "1.0.0", tools: [suggest] }) };
}
