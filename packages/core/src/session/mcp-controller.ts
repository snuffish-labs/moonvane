import type { McpServers } from "../agent/mcp.js";
import type { McpServerInfo } from "../protocol.js";
import { AGENT_STOPPED, type ErrorMsg, replyError, type SessionAgent, type SessionClient } from "./hub-core.js";

export type McpMsg =
  | { type: "mcp-refresh" }
  | { type: "mcp-retry"; name: string }
  /** Starts one that was just added, which the session doesn't have yet. */
  | { type: "mcp-start"; name: string }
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
  if (type === "mcp-retry" || type === "mcp-start" || type === "mcp-sign-in") return { type, name };
  return type === "mcp-turn" && typeof on === "boolean" ? { type, name, on } : null;
}

async function act(
  client: SessionClient<McpReplyMsg>,
  mcp: Pick<McpServers, "retry" | "start" | "turn" | "signIn">,
  msg: Exclude<McpMsg, { type: "mcp-refresh" }>,
): Promise<void> {
  if (msg.type === "mcp-turn") return mcp.turn(msg.name, msg.on);
  if (msg.type === "mcp-retry") return mcp.retry(msg.name);
  if (msg.type === "mcp-start") return mcp.start(msg.name);
  const url = await mcp.signIn(msg.name);
  if (url !== null) client.send({ type: "mcp-sign-in-page", name: msg.name, url });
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
  if (msg.type !== "mcp-start" && !hub.servers().some((s) => s.name === msg.name)) {
    client.send({ type: "error", message: `This session has no MCP server named ${msg.name}.` });
    return;
  }
  try {
    await act(client, mcp, msg);
  } catch (e) {
    const now = hub.servers().find((s) => s.name === msg.name)?.status;
    // The server's own row says it.
    if ((msg.type === "mcp-retry" || msg.type === "mcp-start") && (now === "failed" || now === "needs-auth")) return;
    client.send({ type: "mcp-refused", name: msg.name, message: e instanceof Error ? e.message : String(e) });
  }
}
