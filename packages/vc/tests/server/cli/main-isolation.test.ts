import { describe, expect, it, vi } from "vitest";

vi.mock("pngjs", () => {
  throw new Error("pngjs must not be imported eagerly by vc's cli/main.ts");
});
vi.mock("pixelmatch", () => {
  throw new Error("pixelmatch must not be imported eagerly by vc's cli/main.ts");
});
vi.mock("playwright-core", () => {
  throw new Error("playwright-core must not be imported eagerly by vc's cli/main.ts");
});

describe("vc cli/main.ts import isolation", () => {
  it("loads cli/main.ts without eagerly loading pngjs, pixelmatch or playwright-core", async () => {
    const mod = await import("../../../src/server/cli/main.js");
    expect(mod.launchSettings).toBeTypeOf("function");
  });
});
