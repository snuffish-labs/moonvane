import { describe, expect, it } from "vitest";
import { fileRefsIn, parseFileRef, splitFileRefs } from "../../../src/renderer/chat/file-links.js";

describe("parseFileRef", () => {
  it("parses realistic relative paths, line ranges, line:col, and known bare filenames", () => {
    expect(parseFileRef("src/main.ts:42")).toEqual({ path: "src/main.ts", line: 42 });
    expect(parseFileRef("./src/main.ts:42")).toEqual({ path: "src/main.ts", line: 42 });
    expect(parseFileRef("packages/core/src/plan.ts:10-20")).toEqual({ path: "packages/core/src/plan.ts", line: 10 });
    expect(parseFileRef("src/renderer/chat/Markdown.tsx:120:5")).toEqual({
      path: "src/renderer/chat/Markdown.tsx",
      line: 120,
    });
    expect(parseFileRef("README.md:5")).toEqual({ path: "README.md", line: 5 });
    expect(parseFileRef("package.json:12")).toEqual({ path: "package.json", line: 12 });
    expect(parseFileRef(".github/workflows/ci.yml:15")).toEqual({ path: ".github/workflows/ci.yml", line: 15 });
    expect(parseFileRef("docker/Dockerfile:12")).toEqual({ path: "docker/Dockerfile", line: 12 });
  });

  it("rejects URLs, timestamps, host:port, absolute paths, traversal, and invalid line numbers", () => {
    for (const bad of [
      "",
      "https://example.com:8080/src/main.ts:42",
      "http://localhost:3000",
      "antigravity-ide://file/Users/me/src/main.ts:42",
      "12:30",
      "09:45:00",
      "127.0.0.1:8080",
      "localhost:5173",
      "api.example.com:443",
      "db.internal.net:5432",
      "error:42",
      "step:1",
      "/etc/passwd:1",
      "/Users/me/src/main.ts:42",
      "../secret.ts:1",
      "src/../secret.ts:1",
      "src/main.ts:0",
      "src/main.ts:05",
      "src/main.ts:20-10",
      "src/main.ts:10:20:30",
      "src/main.ts:12px",
      " src/main.ts:42 ",
      "v1.2.3:45",
      "foo/bar.com:443",
    ]) {
      expect(parseFileRef(bad), `expected null for ${JSON.stringify(bad)}`).toBeNull();
    }
  });
});

describe("fileRefsIn and splitFileRefs", () => {
  it("extracts multiple references in prose while preserving surrounding punctuation", () => {
    const text = "Check src/main.ts:42, (see packages/core/src/plan.ts:10-20) and README.md:5.";
    expect(fileRefsIn(text).map(({ raw, path, line }) => ({ raw, path, line }))).toEqual([
      { raw: "src/main.ts:42", path: "src/main.ts", line: 42 },
      { raw: "packages/core/src/plan.ts:10-20", path: "packages/core/src/plan.ts", line: 10 },
      { raw: "README.md:5", path: "README.md", line: 5 },
    ]);
    expect(splitFileRefs(text).map((s) => (s.kind === "text" ? s.text : `[${s.ref.path}#${s.ref.line}]`))).toEqual([
      "Check ",
      "[src/main.ts#42]",
      ", (see ",
      "[packages/core/src/plan.ts#10]",
      ") and ",
      "[README.md#5]",
      ".",
    ]);
  });

  it("ignores URLs, timestamps, host:port, decimals, absolute paths, and traversal in prose", () => {
    const text =
      "Visit https://github.com/snuffish-labs/moonvane/blob/main/src/main.ts:42 at 12:30 on 127.0.0.1:8080 " +
      "or api.example.com:443, not /etc/passwd:1, ../foo.ts:2, or src/main.ts:12.5.";
    expect(fileRefsIn(text)).toEqual([]);
    expect(splitFileRefs(text)).toEqual([{ kind: "text", text }]);
  });
});
