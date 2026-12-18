import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

  it("refuses symlinks inside the folder that resolve outside it, while allowing in-folder targets", () => {
    const base = mkdtempSync(join(tmpdir(), "kladler-editor-"));
    const folder = join(base, "repo");
    const outside = join(base, "outside");
    mkdirSync(folder);
    mkdirSync(outside);
    writeFileSync(join(folder, "inside.ts"), "export const ok = 1;\n");
    writeFileSync(join(outside, "secret.txt"), "secret\n");
    symlinkSync(join(folder, "inside.ts"), join(folder, "alias.ts"));
    symlinkSync(join(outside, "secret.txt"), join(folder, "escape-file.txt"));
    symlinkSync(outside, join(folder, "escape-dir"));
    symlinkSync(join(outside, "not-yet.txt"), join(folder, "dangling.txt"));
    symlinkSync(folder, join(folder, "self"));
    symlinkSync(join(folder, "loop-b"), join(folder, "loop-a"));
    symlinkSync(join(folder, "loop-a"), join(folder, "loop-b"));

    expect(editorLink(folder, "inside.ts", 5)).toBe(`antigravity-ide://file${join(folder, "inside.ts")}:5`);
    expect(editorLink(folder, "alias.ts", 2)).toBe(`antigravity-ide://file${join(folder, "alias.ts")}:2`);
    expect(() => editorLink(folder, "escape-file.txt", 1)).toThrow(`isn't a file in ${folder}`);
    expect(() => editorLink(folder, "escape-dir/secret.txt", 1)).toThrow(`isn't a file in ${folder}`);
    expect(() => editorLink(folder, "escape-dir/future.txt", 1)).toThrow(`isn't a file in ${folder}`);
    expect(() => editorLink(folder, "dangling.txt", 1)).toThrow(`isn't a file in ${folder}`);
    expect(() => editorLink(folder, "self", 1)).toThrow(`isn't a file in ${folder}`);
    expect(() => editorLink(folder, "loop-a", 1)).toThrow(`isn't a file in ${folder}`);
  });
});
