import { describe, expect, it } from "vitest";
import { pullOf, requestOf, syncPulls } from "../src/pulls.js";

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

const pr = (id: number, created: string, extra: Record<string, unknown> = {}) => ({
  pullRequestId: id,
  title: `PR ${id}`,
  createdBy: { id: "u-ana", displayName: "Ana" },
  creationDate: created,
  sourceRefName: "refs/heads/feature/pay",
  targetRefName: "refs/heads/main",
  lastMergeSourceCommit: { commitId: "c0ffee" },
  repository: { name: "web shop", project: { name: "Payments" } },
  reviewers: [{ id: "me", displayName: "Sam", vote: -5, isRequired: true }],
  ...extra,
});

/** Azure DevOps as two organizations: shop has one project with PRs, infra refuses the sign-in. */
function devOps(asked: string[] = []) {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    asked.push(url);
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer t");
    if (url.startsWith("https://dev.azure.com/infra/")) return new Response("<html>", { status: 203 });
    if (url.includes("/_apis/projects")) return json({ value: [{ id: "p1", name: "Payments" }] });
    if (url.includes("reviewerId=me"))
      return json({ value: [pr(1, "2026-12-14T10:00:00Z"), pr(2, "2026-12-16T09:00:00Z")] });
    return json({ value: [pr(2, "2026-12-16T09:00:00Z")] });
  }) as typeof fetch;
}

describe("a sync", () => {
  it("lists the open PRs you review or wrote, each once, newest first, and names an organization that fails", async () => {
    const asked: string[] = [];
    const reply = await syncPulls(
      { type: "sync", auth: "Bearer t", me: "me", organizations: ["shop", "infra"] },
      devOps(asked),
    );
    expect(reply.type === "synced" && reply.pulls.map((p) => p.id)).toEqual([2, 1]);
    expect(reply.type === "synced" && reply.failures).toEqual([
      { organization: "infra", error: "Azure DevOps refused the sign-in" },
    ]);
    expect(asked).toContain(
      "https://dev.azure.com/shop/p1/_apis/git/pullrequests?searchCriteria.status=active&searchCriteria.creatorId=me&$top=1000&api-version=7.1",
    );
  });
});

it("reads a pull request from Azure DevOps' answer, with its page's address", () => {
  expect(pullOf("shop", pr(7, "2026-12-16T09:00:00Z", { isDraft: true }))).toEqual({
    organization: "shop",
    project: "Payments",
    repository: "web shop",
    id: 7,
    title: "PR 7",
    author: { id: "u-ana", name: "Ana" },
    created: "2026-12-16T09:00:00Z",
    draft: true,
    source: "feature/pay",
    target: "main",
    head: "c0ffee",
    reviewers: [{ id: "me", name: "Sam", vote: -5, required: true }],
    url: "https://dev.azure.com/shop/Payments/_git/web%20shop/pullrequest/7",
  });
  expect(() => pullOf("shop", { ...pr(7, "x"), title: 3 })).toThrow("Azure DevOps sent a title without text");
  expect(pullOf("shop", { ...pr(7, "x"), lastMergeSourceCommit: undefined }).head).toBeNull();
});

it("takes only a sync request from main", () => {
  const req = { type: "sync", auth: "a", me: "m", organizations: ["shop"] };
  expect(requestOf(req)).toEqual(req);
  expect(() => requestOf({ ...req, organizations: [1] })).toThrow(/isn't a sync request/);
});
