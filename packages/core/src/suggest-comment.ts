// The one tool of MoonVane's a read-only session has (decision 0051): Claude suggests a comment on a line. It only
// checks the place and answers. The window finds the call in the conversation and shows it as a draft only the user sees.

import { readFileSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { createSdkMcpServer, type McpSdkServerConfigWithInstance, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { SUGGEST_COMMENT_TOOL } from "./protocol.js";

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
      if (why) return { content: [{ type: "text", text: why }], isError: true };
      const text = `The reviewer sees it as a draft at ${at.path}:${at.line}. It isn't posted.`;
      return { content: [{ type: "text", text }] };
    },
  );
  return { [SERVER]: createSdkMcpServer({ name: SERVER, version: "1.0.0", tools: [suggest] }) };
}
