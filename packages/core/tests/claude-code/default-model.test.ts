import type { ModelInfo, Settings } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { defaultModel, modelName } from "../../src/claude-code/default-model.js";

const row = (value: string, resolvedModel: string, displayName = value): ModelInfo => ({
  value,
  resolvedModel,
  displayName,
  description: "",
});
const MODELS = [
  row("default", "claude-opus-5-6", "Default (recommended)"),
  row("opus", "claude-opus-5-6", "Opus"),
  row("sonnet", "claude-sonnet-5-6", "Sonnet"),
];
const label = (settings: Settings, env: Record<string, string> = {}) =>
  defaultModel({ env, settings: async () => settings, models: async () => MODELS });

describe("the default model's label", () => {
  it("names the model Claude Code's default is today, with no effort when none is set", async () => {
    expect(await label({})).toBe("Opus 5.6");
  });

  it("follows the alias in the user's settings, with the effort saved for that model", async () => {
    expect(await label({ model: "sonnet", modelSettings: { "claude-sonnet-5-6": { effortLevel: "low" } } })).toBe(
      "Sonnet 5.6 · low",
    );
  });

  it("takes the settings' one effort for an older model", async () => {
    expect(await label({ model: "claude-opus-5", effortLevel: "high" })).toBe("Opus 5 · high");
    expect(await label({ model: "claude-fable-5-1", effortLevel: "high" })).toBe("Fable 5.1 · high");
    expect(await label({ model: "claude-mythos-5-1", effortLevel: "high" })).toBe("Mythos 5.1 · high");
    expect(await label({ model: "us.anthropic.claude-opus-4-7", effortLevel: "high" })).toBe(
      "us.anthropic.claude-opus-4-7 · high",
    );
  });

  it("leaves out an effort that Claude Code ignores: the settings' one effort, or another version's", async () => {
    expect(await label({ effortLevel: "high" })).toBe("Opus 5.6");
    expect(await label({ model: "claude-fable-5-2", effortLevel: "high" })).toBe("Fable 5.2");
    expect(await label({ modelSettings: { "claude-opus-5-5": { effortLevel: "high" } } })).toBe("Opus 5.6");
  });

  it("takes the effort saved for a model named by a dated or 1M-context id", async () => {
    const settings = {
      modelSettings: { "claude-opus-5-5": { effortLevel: "low" as const } },
      effortLevel: "high" as const,
    };
    expect(await label({ ...settings, model: "claude-opus-5-5[1m]" })).toBe("Opus 5.5 · low");
  });

  it("lets the environment's model and effort outrank the settings, as Claude Code does", async () => {
    const env = { ANTHROPIC_MODEL: "sonnet", CLAUDE_CODE_EFFORT_LEVEL: "max" };
    expect(await label({ model: "opus", effortLevel: "high" }, env)).toBe("Sonnet 5.6 · max");
  });

  it("names a full model id from the settings too", async () => {
    expect(await label({ model: "claude-haiku-4-5-20251001" })).toBe("Haiku 4.5");
  });

  it("lets a folder's project settings override the user's default model while keeping env precedence (PL15)", async () => {
    const sources = {
      env: {} as Record<string, string>,
      settings: async () => ({ model: "opus" }),
      models: async () => MODELS,
    };
    expect(await defaultModel(sources, { model: "sonnet" })).toBe("Sonnet 5.6");
    expect(await defaultModel({ ...sources, env: { ANTHROPIC_MODEL: "opus" } }, { model: "sonnet" })).toBe("Opus 5.6");
  });
});

it("reads Claude's model ids as their names", () => {
  expect(modelName("claude-opus-5-6")).toBe("Opus 5.6");
  expect(modelName("claude-fable-5-2[1m]")).toBe("Fable 5.2");
  expect(modelName("claude-sonnet-4-20250514")).toBe("Sonnet 4");
  expect(modelName("gpt-4")).toBeNull();
});
