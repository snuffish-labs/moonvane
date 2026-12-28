import type { WorkItemKey } from "@moonvane/azure-devops/protocol";
import { expect, it, vi } from "vitest";
import { bothItems, pageOf } from "../../../src/main/github/issues.js";

const asked = (host: string) => vi.fn((key: unknown) => Promise.reject(new Error(`${host} ${JSON.stringify(key)}`)));

it("asks GitHub about an issue, and Azure DevOps about any other item", async () => {
  const devOps = {
    knownItem: vi.fn(() => null),
    item: asked("azure"),
    itemPicture: vi.fn(() => Promise.reject(new Error("azure picture"))),
  };
  const gitHub = { knownIssue: vi.fn(() => null), issue: asked("github") };
  const both = bothItems(devOps, gitHub);
  const issue: WorkItemKey = { organization: "example-labs/atlas", id: 187 };
  const item: WorkItemKey = { organization: "shop", id: 9012 };
  await expect(both.read(issue)).rejects.toThrow(/^github .*atlas/);
  await expect(both.read(item)).rejects.toThrow(/^azure .*9012/);
  both.known(issue);
  both.known(item);
  expect(gitHub.knownIssue.mock.calls).toEqual([[issue]]);
  expect(devOps.knownItem.mock.calls).toEqual([[item]]);
  // A picture's address must never carry Azure DevOps' token to GitHub.
  expect(() => both.picture(issue.organization, "https://github.com/a.png")).toThrow("pictures from GitHub");
  expect(devOps.itemPicture).not.toHaveBeenCalled();
});

it("takes only a page's start, or null for the first", () => {
  expect(pageOf({ after: null })).toBeNull();
  expect(pageOf({ after: "Y3Vyc29y" })).toBe("Y3Vyc29y");
  expect(() => pageOf({ after: 2 })).toThrow();
  expect(() => pageOf(undefined)).toThrow();
});
