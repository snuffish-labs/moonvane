import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// macOS and Windows file systems ignore case: `./Markdown.js` once found markdown.ts there and broke the build.
const src = fileURLToPath(new URL("../../src", import.meta.url));

describe("source file names", () => {
  it("never differ only by case or extension", () => {
    const stems = readdirSync(src, { recursive: true, encoding: "utf8" }).map((f) =>
      f.replace(/\.(tsx?|cts|mts)$/, "").toLowerCase(),
    );
    expect(stems.filter((s, i) => stems.indexOf(s) !== i)).toEqual([]);
  });
});
