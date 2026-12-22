import type { FileDiff } from "@moonvane/core";
import { describe, expect, it } from "vitest";
import { generatedLast, isGenerated } from "../../../src/renderer/review/generated.js";

const file = (path: string, generated?: boolean): FileDiff => ({
  path,
  status: "added",
  binary: false,
  added: 1,
  removed: 0,
  blob: null,
  hunks: [],
  ...(generated === undefined ? {} : { generated }),
});

describe("isGenerated", () => {
  it.each([
    "Data/Migrations/20261203180505_AddSensitiveComments.cs",
    "Migrations/20261203180505_AddSensitiveComments.Designer.cs",
    "Data/Migrations/PriisDbContextModelSnapshot.cs",
    "Forms/MainForm.Designer.cs",
    "obj/Api.g.cs",
    "package-lock.json",
    "web/yarn.lock",
    "pnpm-lock.yaml",
    "src/Api/packages.lock.json",
  ])("counts %s as generated", (path) => {
    expect(isGenerated(file(path))).toBe(true);
  });

  it.each([
    "src/Migrations.cs",
    "Migrations/M0042_AddIndex.cs",
    "Migrations/Configuration.cs",
    "Migrations/Seed/Users.cs",
    "Migrations/README.md",
    "src/Designer.cs",
    "src/Config.cs",
    "my-package-lock.json",
    "yarn.lock.md",
  ])("reads %s line by line", (path) => {
    expect(isGenerated(file(path))).toBe(false);
  });

  it("goes by the repository's linguist-generated where its .gitattributes say anything", () => {
    expect(isGenerated(file("src/api/client.ts", true))).toBe(true);
    expect(isGenerated(file("package-lock.json", false))).toBe(false);
  });
});

describe("generatedLast", () => {
  it("puts the generated files after the rest, each in the order they came", () => {
    const files = ["Migrations/20261203180505_A.cs", "b.ts", "yarn.lock", "a.ts"].map((p) => file(p));
    expect(generatedLast(files).map((f) => f.path)).toEqual([
      "b.ts",
      "a.ts",
      "Migrations/20261203180505_A.cs",
      "yarn.lock",
    ]);
  });
});
