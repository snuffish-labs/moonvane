import { describe, expect, it, vi } from "vitest";

vi.mock("react", () => {
  throw new Error("react must not be imported by settings/sections.ts");
});
vi.mock("@ui-sdk/react/radio", () => {
  throw new Error("@ui-sdk/react/radio must not be imported by settings/sections.ts");
});
vi.mock("../../../src/renderer/settings/SettingsView.js", () => {
  throw new Error("SettingsView.tsx must not be imported by settings/sections.ts");
});

describe("settings/sections.ts isolation", () => {
  it("exports SECTIONS without pulling React, @ui-sdk or SettingsView", async () => {
    const { SECTIONS } = await import("../../../src/renderer/settings/sections.js");
    expect(SECTIONS.length).toBeGreaterThan(0);
    expect(SECTIONS.some((s) => s.id === "general")).toBe(true);
  });
});
