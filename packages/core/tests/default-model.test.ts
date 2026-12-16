import type { ModelInfo, Settings } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { defaultModel, modelName } from "../src/default-model.js";

const row = (value: string, resolvedModel: string, displayName = value): ModelInfo => ({
  value,
  resolvedModel,
  displayName,
  description: "",
});
const MODELS = [
  row("default", "claude-opus-5-5", "Default (recommended)"),
  row("opus", "claude-opus-5-5", "Opus"),
  row("sonnet", "claude-sonnet-5-5", "Sonnet"),
];
const label = (settings: Settings) => defaultModel({ settings: async () => settings, models: async () => MODELS });

describe("the default model's label", () => {
  it("names the model Claude Code's default is today, with no effort when none is set", async () => {
    expect(await label({})).toBe("Opus 5.5");
  });

  it("follows the alias in the user's settings, with the effort saved for that model", async () => {
    expect(await label({ model: "sonnet", modelSettings: { "claude-sonnet-5-5": { effortLevel: "low" } } })).toBe(
      "Sonnet 5.5 · low",
    );
  });

  it("takes an effort set for every model", async () => {
    expect(await label({ effortLevel: "high" })).toBe("Opus 5.5 · high");
  });

  it("names a full model id from the settings too", async () => {
    expect(await label({ model: "claude-haiku-4-5-20251001" })).toBe("Haiku 4.5");
  });
});

it("reads Claude's model ids as their names", () => {
  expect(modelName("claude-opus-5-5")).toBe("Opus 5.5");
  expect(modelName("claude-fable-5-2[1m]")).toBe("Fable 5.2");
  expect(modelName("claude-sonnet-4-20250514")).toBe("Sonnet 4");
  expect(modelName("gpt-4")).toBeNull();
});
