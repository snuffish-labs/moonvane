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

const LEAN_SUBPATHS = [
  "checklist-store",
  "cwd",
  "default-model",
  "diff",
  "env",
  "handoff",
  "history",
  "host-ask",
  "json-file",
  "plan",
  "plan-draft",
  "protocol",
  "read-only",
] as const;

describe("@moonvane/core lean subpath isolation", () => {
  it("exports every lean subpath in package.json with both source and dist conditions", () => {
    const pkg = JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8")) as {
      exports: Record<string, { "@moonvane/source"?: string; default?: string }>;
    };
    for (const name of LEAN_SUBPATHS) {
      expect(pkg.exports[`./${name}`]).toEqual({
        "@moonvane/source": `./src/${name}.ts`,
        default: `./dist/${name}.js`,
      });
    }
  });

  it("imports every lean subpath without loading the Agent SDK, zod or TanStack AI", async () => {
    const mods = await Promise.all([
      import("../src/checklist-store.js"),
      import("../src/cwd.js"),
      import("../src/default-model.js"),
      import("../src/diff.js"),
      import("../src/env.js"),
      import("../src/handoff.js"),
      import("../src/history.js"),
      import("../src/host-ask.js"),
      import("../src/json-file.js"),
      import("../src/plan.js"),
      import("../src/plan-draft.js"),
      import("../src/protocol.js"),
      import("../src/read-only.js"),
    ]);
    expect(mods).toHaveLength(LEAN_SUBPATHS.length);
    for (const mod of mods) expect(mod).toBeTypeOf("object");
  });
});
