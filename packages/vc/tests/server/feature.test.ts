import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AskerIndex } from "../../src/server/agent/askers.js";
import { EDIT_TOOLS, GATED_TOOLS } from "../../src/server/agent/hooks.js";
import type { DecisionRecord } from "../../src/server/decisions/records.js";
import { vcFeature } from "../../src/server/feature.js";
import { Hub } from "../../src/server/session/hub.js";
import { SessionFiles } from "../../src/server/session/session-files.js";
import { FakeClock, tempDir } from "./helpers.js";

async function feature(live = () => true, cwd = tempDir()) {
  const files = new SessionFiles(tempDir(), "s1");
  const hub = new Hub({ files, context: { cwd, forkOf: null, sessionId: null }, screenUrl: (id) => id, clock: new FakeClock() });
  const f = await vcFeature({
    hub,
    files,
    askers: new AskerIndex(),
    compare: async () => ({}),
    drawings: async () => ({ images: [], notes: [] }) as never,
    prompt: "vc prompt\n",
    pluginDir: "/app/src/plugin",
    cwd,
    live,
  });
  return { f, cwd, hub };
}

const signal = new AbortController().signal;

describe("server/feature.ts vcFeature", () => {
  it("gives a session vc's MCP server, its hooks, its prompt and its plugin folder", async () => {
    const { f } = await feature();
    expect(Object.keys(f.mcpServers)).toEqual(["vc"]);
    expect(f.hooks?.Stop).toHaveLength(1);
    expect(f.hooks?.PreToolUse?.[0]?.matcher).toBe(GATED_TOOLS);
    expect(f.hooks?.PostToolUse?.[0]?.matcher).toBe(EDIT_TOOLS);
    expect(f.prompt).toBe("vc prompt\n");
    expect(f.pluginDir).toBe("/app/src/plugin");
  });

  it("puts the folder's active decision records after vc's prompt", async () => {
    const cwd = tempDir();
    mkdirSync(join(cwd, "docs", "decisions"), { recursive: true });
    const record: DecisionRecord = {
      schema: 1,
      id: "0001",
      topic: "icons",
      status: "active",
      date: "2026-12-04",
      session: null,
      mockup: { screen: "t.html", contractVersion: 1, path: null },
      pick: { choices: ["b"], labels: { b: "Icons" }, fields: {} },
      rows: [],
      compare: null,
      code: { agreedHead: null, approvedHead: null, files: ["src/f.ts"] },
    };
    writeFileSync(join(cwd, "docs", "decisions", "0001-icons.json"), JSON.stringify(record));
    const { f } = await feature(() => true, cwd);
    expect(f.prompt.startsWith("vc prompt\n")).toBe(true);
    expect(f.prompt).toContain("- 0001 icons: `src/f.ts`; picked Icons");
  });

  it("its Stop hook acts only while the session is live", async () => {
    let live = true;
    const { f, hub } = await feature(() => live);
    // The reminder needs a tab open to compare in.
    hub.connect({ send: () => {} });
    hub.contracts.save({ screen: "layout.html", version: 1, state: "agreed", reminded: false, file: "contract-layout-1.html", rows: [], updatedAt: 0 });
    const stop = f.hooks?.Stop?.[0]?.hooks[0];
    const input = { hook_event_name: "Stop", stop_hook_active: false } as never;
    live = false;
    expect(await stop?.(input, undefined, { signal })).toEqual({});
    live = true;
    expect(await stop?.(input, undefined, { signal })).toMatchObject({ decision: "block" });
  });
});
