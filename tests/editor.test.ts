import { describe, expect, it } from "vitest";
import { editorLink } from "../src/editor.js";

describe("editorLink", () => {
  it("opens a file in its folder in Antigravity, at a line or at the top", () => {
    expect(editorLink("/Users/me/Projects/kladler", "src/a.ts", 12)).toBe(
      "antigravity-ide://file/Users/me/Projects/kladler/src/a.ts:12",
    );
    expect(editorLink("/Users/me/Projects/kladler", "README.md", null)).toBe(
      "antigravity-ide://file/Users/me/Projects/kladler/README.md",
    );
  });

  it("escapes spaces and other characters a link can't hold", () => {
    expect(editorLink("/Users/me/My Work", "a b.ts", 1)).toBe("antigravity-ide://file/Users/me/My%20Work/a%20b.ts:1");
    // A # or ? would end the path in a link.
    expect(editorLink("/r", "docs/C#/a?b.md", 3)).toBe("antigravity-ide://file/r/docs/C%23/a%3Fb.md:3");
  });

  it("refuses a path that leads out of the folder", () => {
    expect(() => editorLink("/r", "../etc/passwd", 1)).toThrow("isn't a file in /r");
    expect(() => editorLink("/r", "/etc/passwd", 1)).toThrow("isn't a file in /r");
    expect(() => editorLink("/r", "", 1)).toThrow("isn't a file in /r");
  });
});
