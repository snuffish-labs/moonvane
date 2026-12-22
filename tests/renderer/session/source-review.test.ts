import { describe, expect, it } from "vitest";
import { changedPathOf } from "../../../src/renderer/session/source-review.js";

const changed = [
  { file: "/repo/package.json", path: "package.json" },
  { file: "/repo/app/src/App.tsx", path: "app/src/App.tsx" },
];

describe("changedPathOf", () => {
  it.each([
    ["app/src/App.tsx:4", "/repo", "app/src/App.tsx"],
    ["./src/App.tsx", "/repo/app", "app/src/App.tsx"],
    ["/repo/app/src/App.tsx:4-9", "/repo/app/src", "app/src/App.tsx"],
    // The session's own package.json, not the changed one at the repository's root.
    ["package.json", "/repo/app", null],
    ["src/App.tsx", "/other", null],
  ])("finds %s from %s", (source, cwd, path) => {
    expect(changedPathOf(source, cwd, changed)).toBe(path);
  });
});
