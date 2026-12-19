// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { initialState, reduce } from "../../../src/web/state/state";

const commands = [
  { name: "compact", description: "Free up context", argumentHint: "[focus]" },
  { name: "commit", description: "Commit the change", argumentHint: "" },
  { name: "review", description: "Review code", argumentHint: "" },
  { name: "init", description: "Set up CLAUDE.md", argumentHint: "" },
];

describe("commands state", () => {
  it("takes commands from hello and later updates", () => {
    const s = reduce(initialState, { type: "commands", commands });
    expect(s.commands).toHaveLength(4);
  });
});
