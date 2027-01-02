import { describe, expect, it, onTestFinished } from "vitest";
import { z } from "zod";
import { defineTool, type ToolGroup } from "../../src/feature.js";
import { startLocalMcpBridge } from "../../src/mcp/local-bridge.js";
import { CHECKLIST_SERVER, Checklist, checklistToolGroup } from "../../src/session/checklist.js";
import { SurfaceBroker } from "../../src/surfaces/broker.js";
import { createSurfaceFeature, SURFACE_SERVER_NAME } from "../../src/surfaces/feature.js";

async function rpc(
  url: string,
  token: string | null,
  body: unknown,
  opts: { method?: string } = {},
): Promise<{ status: number; headers: Headers; json: unknown }> {
  const res = await fetch(url, {
    method: opts.method ?? "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token !== null ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null };
}

describe("LocalMcpBridge", () => {
  it("enforces bearer auth and serves initialize, notifications, tools/list, and tools/call over loopback HTTP", async () => {
    const broker = new SurfaceBroker({ onChunk: () => undefined });
    const surfaceFeature = createSurfaceFeature(broker);
    const checklist = new Checklist(() => undefined);
    const checklistGroup = checklistToolGroup(checklist, () => ({ kind: "main" }));

    const bridge = await startLocalMcpBridge([...surfaceFeature.toolGroups, checklistGroup]);
    onTestFinished(() => bridge.close());

    const configs = bridge.mcpServers();
    expect(configs.map((c) => c.name)).toEqual([SURFACE_SERVER_NAME, CHECKLIST_SERVER]);
    const surfaceUrl = configs[0]?.url ?? "";
    const checklistUrl = configs[1]?.url ?? "";
    expect(surfaceUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/kladler_ui$/);

    // Reject missing or wrong bearer token with 401.
    const noAuth = await rpc(surfaceUrl, null, { jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    expect(noAuth.status).toBe(401);
    const badAuth = await rpc(surfaceUrl, "wrong-token", { jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    expect(badAuth.status).toBe(401);

    // Unknown tool group path returns 404.
    const missing = await rpc(`http://127.0.0.1:${bridge.port}/no-such-group`, bridge.token, {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
    });
    expect(missing.status).toBe(404);

    // initialize handshake returns serverInfo and Mcp-Session-Id header.
    const init = await rpc(surfaceUrl, bridge.token, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26" },
    });
    expect(init.status).toBe(200);
    expect(init.headers.get("mcp-session-id")).toBeTruthy();
    expect(init.json).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: "2025-03-26",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SURFACE_SERVER_NAME, version: "0.1.0" },
      },
    });

    // Notification (no id) receives 202 Accepted.
    const notif = await rpc(surfaceUrl, bridge.token, { jsonrpc: "2.0", method: "notifications/initialized" });
    expect(notif.status).toBe(202);
    expect(notif.json).toBeNull();

    // tools/list returns JSON Schema without $schema.
    const list = await rpc(surfaceUrl, bridge.token, { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    expect(list.status).toBe(200);
    const listedTools = (list.json as { result: { tools: { name: string; inputSchema: Record<string, unknown> }[] } })
      .result.tools;
    expect(listedTools.map((t) => t.name)).toEqual(["surface_open", "surface_patch", "surface_close"]);
    expect(listedTools[0]?.inputSchema).toMatchObject({ type: "object", required: ["dsl"] });
    expect(listedTools[0]?.inputSchema).not.toHaveProperty("$schema");

    // tools/call opens and patches a real surface in-process.
    const open = await rpc(surfaceUrl, bridge.token, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "surface_open",
        arguments: { dsl: 'surface "demo" title="Demo" wait=false { text $data.msg }', data: { msg: "hi" } },
      },
    });
    expect(open.status).toBe(200);
    expect(open.json).toMatchObject({
      jsonrpc: "2.0",
      id: 3,
      result: { content: [{ type: "text", text: expect.stringContaining('Surface "demo" opened') }] },
    });
    expect(broker.snapshot().map((s) => s.id)).toEqual(["demo"]);

    const patch = await rpc(surfaceUrl, bridge.token, {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "surface_patch", arguments: { dsl: 'patch "demo" { data /msg = "updated" }' } },
    });
    expect(patch.json).toMatchObject({
      jsonrpc: "2.0",
      id: 4,
      result: { content: [{ type: "text", text: expect.stringContaining('Patched "demo"') }] },
    });
    expect(broker.snapshot()[0]?.data).toEqual({ msg: "updated" });

    // tools/call on the checklist group updates the real Checklist in-process.
    const check = await rpc(checklistUrl, bridge.token, {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: {
        name: "checklist",
        arguments: { items: [{ text: "Write bridge", status: "done" }] },
      },
    });
    expect(check.json).toMatchObject({
      jsonrpc: "2.0",
      id: 5,
      result: { content: [{ type: "text", text: "Shown." }] },
    });
    expect(checklist.current()).toEqual([
      { message: "", items: [{ text: "Write bridge", status: "done" }], choices: [] },
    ]);
  });

  it("validates tool arguments, handles handler errors and unknown tools, and shuts down cleanly", async () => {
    let seenMeta: string | undefined;
    const custom: ToolGroup = {
      name: "custom",
      tools: [
        defineTool("echo", "Echo text", { count: z.number().int().min(1) }, async ({ count }, meta) => {
          seenMeta = meta.toolUseId;
          return { content: [{ type: "text", text: `n=${count}` }] };
        }),
        defineTool("boom", "Always throws", {}, async () => {
          throw new Error("handler exploded");
        }),
      ],
    };

    const bridge = await startLocalMcpBridge([custom]);
    const url = bridge.mcpServers()[0]?.url ?? "";

    // Invalid arguments return an MCP tool error so the model can self-correct.
    const invalid = await rpc(url, bridge.token, {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "echo", arguments: { count: 0 } },
    });
    expect(invalid.json).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      result: {
        isError: true,
        content: [{ type: "text", text: expect.stringContaining("Invalid arguments for echo") }],
      },
    });

    // _meta.toolUseId is forwarded to the tool handler.
    const ok = await rpc(url, bridge.token, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "echo", arguments: { count: 3 }, _meta: { toolUseId: "call-42" } },
    });
    expect(ok.json).toMatchObject({ result: { content: [{ type: "text", text: "n=3" }] } });
    expect(seenMeta).toBe("call-42");

    // Handler exception is returned as an MCP tool error rather than crashing the server.
    const boom = await rpc(url, bridge.token, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "boom", arguments: {} },
    });
    expect(boom.json).toMatchObject({
      result: { isError: true, content: [{ type: "text", text: "handler exploded" }] },
    });

    // Unknown tool returns JSON-RPC invalid params (-32602).
    const unknownTool = await rpc(url, bridge.token, {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "nope", arguments: {} },
    });
    expect(unknownTool.json).toMatchObject({ error: { code: -32602 } });

    // Unknown JSON-RPC method returns -32601.
    const unknownMethod = await rpc(url, bridge.token, {
      jsonrpc: "2.0",
      id: 5,
      method: "resources/list",
    });
    expect(unknownMethod.json).toMatchObject({ error: { code: -32601 } });

    // Shutdown is idempotent and closes the listening socket.
    await bridge.close();
    await bridge.close();
    await expect(rpc(url, bridge.token, { jsonrpc: "2.0", id: 6, method: "ping" })).rejects.toThrow();
  });
});
