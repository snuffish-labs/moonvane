import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@anthropic-ai/claude-agent-sdk", () => {
  throw new Error("@anthropic-ai/claude-agent-sdk must not be imported eagerly by lean @moonvane/core subpaths");
});
vi.mock("zod", () => {
  throw new Error("zod must not be imported eagerly by lean @moonvane/core subpaths");
});
vi.mock("@tanstack/ai", () => {
  throw new Error("@tanstack/ai must not be imported eagerly by lean @moonvane/core subpaths");
});
vi.mock("@tanstack/ai-claude-code", () => {
  throw new Error("@tanstack/ai-claude-code must not be imported eagerly by lean @moonvane/core subpaths");
});
vi.mock("@tanstack/ai-sandbox", () => {
  throw new Error("@tanstack/ai-sandbox must not be imported eagerly by lean @moonvane/core subpaths");
});

/** Each lean subpath, and its file in `src`. */
const LEAN_SUBPATHS = {
  "checklist-store": "session/checklist-store",
  cwd: "conversation/cwd",
  "default-model": "claude-code/default-model",
  diff: "review/diff",
  env: "claude-code/env",
  handoff: "plans/handoff",
  history: "conversation/history",
  "host-ask": "read-only/host-ask",
  "json-file": "json-file",
  plan: "plans/plan",
  "plan-draft": "plans/plan-draft",
  protocol: "protocol",
  "read-only": "read-only/read-only",
  "stored-usage": "conversation/stored-usage",
};

describe("@moonvane/core lean subpath isolation", () => {
  it("exports every lean subpath in package.json with both source and dist conditions", () => {
    const pkg = JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8")) as {
      exports: Record<string, { "@moonvane/source"?: string; default?: string }>;
    };
    for (const [name, file] of Object.entries(LEAN_SUBPATHS)) {
      expect(pkg.exports[`./${name}`]).toEqual({
        "@moonvane/source": `./src/${file}.ts`,
        default: `./dist/${file}.js`,
      });
    }
  });

  it("imports every lean subpath without loading the Agent SDK, zod or TanStack AI", async () => {
    const mods = await Promise.all([
      import("../src/session/checklist-store.js"),
      import("../src/conversation/cwd.js"),
      import("../src/claude-code/default-model.js"),
      import("../src/review/diff.js"),
      import("../src/claude-code/env.js"),
      import("../src/plans/handoff.js"),
      import("../src/conversation/history.js"),
      import("../src/read-only/host-ask.js"),
      import("../src/json-file.js"),
      import("../src/plans/plan.js"),
      import("../src/plans/plan-draft.js"),
      import("../src/protocol.js"),
      import("../src/read-only/read-only.js"),
      import("../src/conversation/stored-usage.js"),
    ]);
    expect(mods).toHaveLength(Object.keys(LEAN_SUBPATHS).length);
    for (const mod of mods) expect(mod).toBeTypeOf("object");
  });
});
