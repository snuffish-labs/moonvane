// Zero-dependency loopback Streamable HTTP MCP bridge for non-Claude providers (plan MP2).
// Serves MoonVane's in-process `ToolGroup` descriptors over `http://127.0.0.1:<ephemeral>/<group>` with per-session
// random bearer authentication, so ACP subprocesses (such as `agy acp`) invoke MoonVane tools in-process.

import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { z } from "zod";
import type { ToolDef, ToolGroup, ToolResult } from "../feature.js";

const DEFAULT_PROTOCOL_VERSION = "2025-03-26";
const MAX_BODY_BYTES = 10 * 1024 * 1024;

/** ACP-compatible Streamable HTTP MCP server descriptor. */
export type McpHttpServerConfig = {
  type: "http";
  name: string;
  url: string;
  headers: { name: string; value: string }[];
};

export type LocalMcpBridge = {
  readonly port: number;
  readonly token: string;
  /** Returns ACP-ready HTTP MCP server configs for every registered `ToolGroup`. */
  mcpServers: () => McpHttpServerConfig[];
  /** Stops the HTTP server and closes active connections. */
  close: () => Promise<void>;
};

type JsonRpcRequest = {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
};

type CompiledTool = {
  def: ToolDef;
  validator: z.ZodObject<Record<string, z.ZodType>>;
  jsonSchema: Record<string, unknown>;
};

type CompiledGroup = {
  group: ToolGroup;
  tools: readonly CompiledTool[];
  byName: ReadonlyMap<string, CompiledTool>;
};

function compileGroup(group: ToolGroup): CompiledGroup {
  const tools: CompiledTool[] = [];
  const byName = new Map<string, CompiledTool>();
  for (const def of group.tools) {
    const validator = z.object(def.inputSchema);
    const raw = z.toJSONSchema(validator, { unrepresentable: "any" }) as Record<string, unknown>;
    // Omit `$schema` so strict MCP / Gemini tool-schema validators accept `inputSchema` without meta-schema issues.
    const { $schema: _ignored, ...jsonSchema } = raw;
    const compiled: CompiledTool = { def, validator, jsonSchema };
    tools.push(compiled);
    byName.set(def.name, compiled);
  }
  return { group, tools, byName };
}

function bearerMatches(header: string | undefined, expected: Buffer): boolean {
  if (!header?.startsWith("Bearer ")) return false;
  const actual = Buffer.from(header.slice("Bearer ".length), "utf8");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        reject(Object.assign(new Error("Request body too large."), { statusCode: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown, sessionId?: string): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
    ...(sessionId ? { "Mcp-Session-Id": sessionId } : {}),
  });
  res.end(payload);
}

function formatZodError(err: z.ZodError): string {
  return err.issues.map((i) => (i.path.length > 0 ? `${i.path.join(".")}: ${i.message}` : i.message)).join("; ");
}

function toolUseIdFromParams(params: Record<string, unknown> | undefined): string | undefined {
  const meta = params?._meta;
  if (!meta || typeof meta !== "object") return undefined;
  const rec = meta as Record<string, unknown>;
  for (const key of ["toolUseId", "claudecode/toolUseId"]) {
    const v = rec[key];
    if (typeof v === "string" && v) return v;
  }
  return undefined;
}

function parseRpcRequest(raw: string): JsonRpcRequest | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const rec = parsed as Record<string, unknown>;
  if (rec.jsonrpc !== "2.0" || typeof rec.method !== "string") return null;
  if (
    rec.params !== undefined &&
    (typeof rec.params !== "object" || rec.params === null || Array.isArray(rec.params))
  ) {
    return null;
  }
  const id = rec.id;
  if (id !== undefined && id !== null && typeof id !== "string" && typeof id !== "number") return null;
  return {
    jsonrpc: "2.0",
    ...(id !== undefined ? { id } : {}),
    method: rec.method,
    ...(rec.params ? { params: rec.params as Record<string, unknown> } : {}),
  };
}

async function callTool(compiled: CompiledGroup, params: Record<string, unknown> | undefined): Promise<ToolResult> {
  const name = typeof params?.name === "string" ? params.name : "";
  const found = compiled.byName.get(name);
  if (!found) {
    throw Object.assign(new Error(`Unknown tool "${name}".`), { rpcCode: -32602 });
  }
  const parsed = found.validator.safeParse(params?.arguments ?? {});
  if (!parsed.success) {
    return {
      content: [{ type: "text", text: `Invalid arguments for ${name}: ${formatZodError(parsed.error)}` }],
      isError: true,
    };
  }
  try {
    return await found.def.handler(parsed.data, { toolUseId: toolUseIdFromParams(params) });
  } catch (err) {
    return { content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }], isError: true };
  }
}

async function handleRpc(compiled: CompiledGroup, req: JsonRpcRequest): Promise<unknown> {
  switch (req.method) {
    case "initialize": {
      const requested = typeof req.params?.protocolVersion === "string" ? req.params.protocolVersion : undefined;
      return {
        protocolVersion: requested || DEFAULT_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: compiled.group.name, version: compiled.group.version ?? "1.0.0" },
      };
    }
    case "ping":
      return {};
    case "tools/list":
      return {
        tools: compiled.tools.map(({ def, jsonSchema }) => ({
          name: def.name,
          description: def.description,
          inputSchema: jsonSchema,
        })),
      };
    case "tools/call":
      return callTool(compiled, req.params);
    default:
      throw Object.assign(new Error(`Method not found: ${req.method}`), { rpcCode: -32601 });
  }
}

async function handlePost(
  req: IncomingMessage,
  res: ServerResponse,
  compiled: CompiledGroup,
  sessionId: string,
): Promise<void> {
  let rawBody: string;
  try {
    rawBody = await readBody(req);
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode ?? 400;
    const message = err instanceof Error ? err.message : String(err);
    sendJson(res, status, { jsonrpc: "2.0", id: null, error: { code: -32700, message } });
    return;
  }

  const rpc = parseRpcRequest(rawBody);
  if (!rpc) {
    sendJson(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Invalid JSON-RPC 2.0 request" } });
    return;
  }

  // Notifications (no `id`) receive 202 Accepted with no body per Streamable HTTP spec.
  if (rpc.id === undefined) {
    res.writeHead(202, { "Mcp-Session-Id": sessionId });
    res.end();
    return;
  }

  try {
    const result = await handleRpc(compiled, rpc);
    sendJson(res, 200, { jsonrpc: "2.0", id: rpc.id, result }, sessionId);
  } catch (err) {
    const code = (err as { rpcCode?: number }).rpcCode ?? -32603;
    const message = err instanceof Error ? err.message : String(err);
    sendJson(res, 200, { jsonrpc: "2.0", id: rpc.id, error: { code, message } }, sessionId);
  }
}

/** Starts a loopback Streamable HTTP MCP bridge exposing `groups` with a fresh random bearer token. */
export async function startLocalMcpBridge(groups: readonly ToolGroup[]): Promise<LocalMcpBridge> {
  const token = randomBytes(32).toString("hex");
  const expectedToken = Buffer.from(token, "utf8");
  const sessionId = randomBytes(16).toString("hex");
  const byPath = new Map<string, CompiledGroup>();
  for (const group of groups) {
    byPath.set(`/${encodeURIComponent(group.name)}`, compileGroup(group));
  }

  const server: Server = createServer(async (req, res) => {
    if (!bearerMatches(req.headers.authorization, expectedToken)) {
      sendJson(res, 401, { error: "Unauthorized" });
      return;
    }
    const compiled = byPath.get(new URL(req.url ?? "/", "http://127.0.0.1").pathname);
    if (!compiled) {
      sendJson(res, 404, { error: "Unknown MCP tool group" });
      return;
    }
    if (req.method === "DELETE") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method !== "POST") {
      res.writeHead(405, { Allow: "POST, DELETE" });
      res.end();
      return;
    }
    await handlePost(req, res, compiled, sessionId);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  const addr = server.address() as AddressInfo | null;
  if (!addr) throw new Error("LocalMcpBridge failed to bind to a loopback port.");
  const { port } = addr;

  let closed: Promise<void> | null = null;
  return {
    port,
    token,
    mcpServers: () =>
      groups.map((group) => ({
        type: "http",
        name: group.name,
        url: `http://127.0.0.1:${port}/${encodeURIComponent(group.name)}`,
        headers: [{ name: "Authorization", value: `Bearer ${token}` }],
      })),
    close: () => {
      if (closed !== null) return closed;
      closed = new Promise<void>((resolve, reject) => {
        server.closeAllConnections?.();
        server.close((err) => (err ? reject(err) : resolve()));
      });
      return closed;
    },
  };
}
