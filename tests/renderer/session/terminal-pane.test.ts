import { describe, expect, it } from "vitest";
import { asBlock, withBlock } from "../../../src/renderer/session/terminal-pane.js";

describe("what a terminal shows, given to Claude", () => {
  it("is a block of code", () => {
    expect(asBlock("$ npm test\n2 failed")).toBe("```\n$ npm test\n2 failed\n```\n");
  });

  it("stays one block when it has a fence of its own", () => {
    expect(asBlock("cat README.md\n````md\n````")).toBe("`````\ncat README.md\n````md\n````\n`````\n");
  });

  it("comes after what you wrote, but before a command, which would run it", () => {
    expect(withBlock("Why?", "```\n1\n```\n")).toBe("Why?\n```\n1\n```\n");
    expect(withBlock("! npm login", "```\n1\n```\n")).toBe("```\n1\n```\n! npm login");
  });
});
