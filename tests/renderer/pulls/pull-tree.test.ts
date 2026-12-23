import { describe, expect, it } from "vitest";
import { byFolder, type Folder, folderTree, inFolderOrder } from "../../../src/renderer/pulls/tree.js";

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

describe("folderTree", () => {
  const paths = [
    "src/web/pay.ts",
    "README.md",
    "src/api/routes/pay.ts",
    "src/web/cart/total.ts",
    "docs/a/b/pay.md",
    "src/web/Api.ts",
  ];
  const files = paths.map((path) => ({ path }));

  it("has each folder's folders, then its files, by name, and joins a folder that holds only another", () => {
    const rows = (folder: Folder<{ path: string }>, by = ""): string[] => [
      ...folder.folders.flatMap((f) => [`${by}${f.name}/`, ...rows(f, `${by}  `)]),
      ...folder.files.map((f) => `${by}${f.path.split("/").at(-1)}`),
    ];
    expect(rows(folderTree(files))).toEqual([
      "docs/a/b/",
      "  pay.md",
      "src/",
      "  api/routes/",
      "    pay.ts",
      "  web/",
      "    cart/",
      "      total.ts",
      "    Api.ts",
      "    pay.ts",
      "README.md",
    ]);
    expect(folderTree(files).folders.map((f) => f.path)).toEqual(["docs/a/b/", "src/"]);
  });

  it("orders the files as the tree shows them", () => {
    expect(inFolderOrder(files).map((f) => f.path)).toEqual([
      "docs/a/b/pay.md",
      "src/api/routes/pay.ts",
      "src/web/cart/total.ts",
      "src/web/Api.ts",
      "src/web/pay.ts",
      "README.md",
    ]);
  });
});
