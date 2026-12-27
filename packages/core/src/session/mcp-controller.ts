import type { McpServerInfo } from "../protocol.js";
import { AGENT_STOPPED, type ErrorMsg, replyError, type SessionAgent, type SessionClient } from "./hub-core.js";

export type McpMsg =
  | { type: "mcp-refresh" }
  | { type: "mcp-retry"; name: string }
  | { type: "mcp-turn"; name: string; on: boolean }
  | { type: "mcp-sign-in"; name: string };

/** For the window that asked: the page to open, or why a server didn't do it, which its row says. */
export type McpReplyMsg =
  | ErrorMsg
  | { type: "mcp-sign-in-page"; name: string; url: string }
  | { type: "mcp-refused"; name: string; message: string };

/** The message a window sent about the MCP servers; null for any other. */
export function mcpMsgOf(msg: Record<string, unknown>): McpMsg | null {
  const { type, name, on } = msg;
  if (type === "mcp-refresh") return { type };
  if (typeof name !== "string") return null;
  if (type === "mcp-retry" || type === "mcp-sign-in") return { type, name };
  return type === "mcp-turn" && typeof on === "boolean" ? { type, name, on } : null;
}

/** Runs what the window asks about the session's MCP servers. */
export async function handleMcp(
  client: SessionClient<McpReplyMsg>,
  msg: McpMsg,
  hub: { agent: () => SessionAgent | null; servers: () => readonly McpServerInfo[] },
): Promise<void> {
  const agent = hub.agent();
  if (!agent?.mcp || agent.isClosed) {
    client.send({ type: "error", message: AGENT_STOPPED });
    return;
  }
  const { mcp } = agent;
  if (msg.type === "mcp-refresh") return mcp.refresh().catch((e) => replyError(client, e));
  if (!hub.servers().some((s) => s.name === msg.name)) {
    client.send({ type: "error", message: `This session has no MCP server named ${msg.name}.` });
    return;
  }
  try {
    if (msg.type === "mcp-turn") await mcp.turn(msg.name, msg.on);
    else if (msg.type === "mcp-sign-in")
      client.send({ type: "mcp-sign-in-page", name: msg.name, url: await mcp.signIn(msg.name) });
    else await mcp.retry(msg.name);
  } catch (e) {
    const now = hub.servers().find((s) => s.name === msg.name)?.status;
    // The server's own row says it.
    if (msg.type === "mcp-retry" && (now === "failed" || now === "needs-auth")) return;
    client.send({ type: "mcp-refused", name: msg.name, message: e instanceof Error ? e.message : String(e) });
  }
}
