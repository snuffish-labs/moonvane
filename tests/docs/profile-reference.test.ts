import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const read = (...path: string[]) => readFileSync(resolve(import.meta.dirname, "..", "..", ...path), "utf8");

// Someone backing up, resetting or debugging MoonVane reads the page; it must name what main keeps in the profile.
it("lists every file and folder main keeps in the profile", () => {
  const main = read("src", "main", "main.ts");
  // The Azure DevOps and GitHub classes get the profile folder from main and keep their own files there.
  const devOps = read("packages", "azure-devops", "src", "azure-devops.ts");
  const gitHub = read("packages", "github", "src", "github.ts");
  const inCode = [
    ...main.matchAll(/join\(app\.getPath\("userData"\), "([^"]+)"\)/g),
    ...`${devOps}${gitHub}`.matchAll(/join\((?:this\.)?deps\.profile, "([^"]+)"\)/g),
  ].map(([, name]) => name);
  const page = read("docs", "reference", "profile.md");
  const files = page.slice(page.indexOf("## Files"));
  const onPage = [...files.matchAll(/^\| `([^`]+)` \|/gm)].map(([, name]) => name);
  expect(onPage.sort()).toEqual([...new Set(inCode)].sort());
});
