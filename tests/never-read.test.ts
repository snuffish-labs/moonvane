import type { Pull } from "@kladler/azure-devops/protocol";
import { describe, expect, it } from "vitest";
import { inboxRepos, neverReadChange, readable } from "../src/never-read.js";

const pull = (id: number, repositoryId: string, repository: string) =>
  ({ id, organization: "shop", project: "Payments", repositoryId, repository }) as Pull;

describe("the per-repo opt out", () => {
  const pulls = [pull(1, "r2", "web"), pull(2, "r1", "api"), pull(3, "r2", "web")];

  it("lists each of the inbox's repos once, by name", () => {
    expect(inboxRepos(pulls)).toEqual([
      { key: "shop/r1", name: "shop / Payments / api" },
      { key: "shop/r2", name: "shop / Payments / web" },
    ]);
  });

  it("leaves an opted-out repo's pull requests unread", () => {
    expect(readable(pulls, { "shop/r2": "shop / Payments / web" }).map((p) => p.id)).toEqual([2]);
  });

  it("opts out only a repo the inbox has, under its name", () => {
    expect(neverReadChange("shop/r1", pulls, {})).toEqual({ neverRead: { "shop/r1": "shop / Payments / api" } });
    expect(() => neverReadChange("shop/r9", pulls, {})).toThrow(/not a repository in the pull request inbox/);
  });
});
