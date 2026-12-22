import { describe, expect, it } from "vitest";
import { byFolder } from "../../../src/renderer/pulls/tree.js";

const labels = (paths: string[]) =>
  byFolder(paths.map((path) => ({ path }))).map((g) => [g.label, g.files.map((f) => f.path)]);

describe("byFolder", () => {
  it("groups files by folder in the order they come, and cuts the start the folders share", () => {
    expect(
      labels([
        "src/Cli/Commands/Backfill.cs",
        "src/Core/Scanning/Scanner.cs",
        "src/Cli/Commands/Audit.cs",
        "src/Cli/Program.cs",
      ]),
    ).toEqual([
      ["Cli/Commands/", ["src/Cli/Commands/Backfill.cs", "src/Cli/Commands/Audit.cs"]],
      ["Core/Scanning/", ["src/Core/Scanning/Scanner.cs"]],
      ["Cli/", ["src/Cli/Program.cs"]],
    ]);
  });

  it("keeps a folder's last part when it is the only one, or the shallowest", () => {
    expect(labels(["src/payments/a.ts", "src/payments/b.ts"])).toEqual([
      ["payments/", ["src/payments/a.ts", "src/payments/b.ts"]],
    ]);
    expect(labels(["src/a.ts", "src/web/b.ts"])).toEqual([
      ["src/", ["src/a.ts"]],
      ["src/web/", ["src/web/b.ts"]],
    ]);
  });

  it("cuts nothing beside a file at the root, which has no folder", () => {
    expect(labels(["README.md", "src/a.ts"])).toEqual([
      ["", ["README.md"]],
      ["src/", ["src/a.ts"]],
    ]);
  });

  it("has no folders for no files", () => {
    expect(byFolder([])).toEqual([]);
  });
});
