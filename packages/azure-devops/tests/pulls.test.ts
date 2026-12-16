import { describe, expect, it } from "vitest";
import { checksOf, pullOf, requestOf, syncPulls } from "../src/pulls.js";
import { linesOf, pullStats } from "../src/stats.js";

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

const pr = (id: number, created: string, extra: Record<string, unknown> = {}) => ({
  pullRequestId: id,
  title: `PR ${id}`,
  createdBy: { id: "u-ana", displayName: "Ana" },
  creationDate: created,
  sourceRefName: "refs/heads/feature/pay",
  targetRefName: "refs/heads/main",
  lastMergeSourceCommit: { commitId: "c0ffee" },
  repository: { id: "r1", name: "web shop", project: { id: "p1", name: "Payments" } },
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
    if (url.includes("/policy/evaluations")) {
      if (url.includes("%2F1&")) return new Response("", { status: 500, statusText: "Server Error" });
      return json({ value: [{ status: "approved", configuration: { isBlocking: true, type: { id: "x" } } }] });
    }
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
    expect(reply.type === "synced" && reply.pulls.map((p) => p.checks)).toEqual([
      {
        build: "none",
        policies: { passed: 1, required: 1 },
        list: [{ name: "Policy", state: "passed", blocking: true }],
      },
      { error: "Azure DevOps answered 500 Server Error for /shop/p1/_apis/policy/evaluations" },
    ]);
    expect(asked).toContain(
      "https://dev.azure.com/shop/p1/_apis/policy/evaluations?artifactId=vstfs%3A%2F%2F%2FCodeReview%2FCodeReviewId%2Fp1%2F2&api-version=7.1-preview.1",
    );
    expect(asked).toContain(
      "https://dev.azure.com/shop/p1/_apis/git/pullrequests?searchCriteria.status=active&searchCriteria.creatorId=me&$top=1000&api-version=7.1",
    );
  });
});

it("reads a pull request from Azure DevOps' answer, with its page's address", () => {
  expect(pullOf("shop", pr(7, "2026-12-16T09:00:00Z", { isDraft: true }))).toEqual({
    organization: "shop",
    project: "Payments",
    projectId: "p1",
    repository: "web shop",
    repositoryId: "r1",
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

describe("a pull request's checks", () => {
  const BUILD = { id: "0609b952-1397-4640-95ec-e00a01b2c241" };
  const build = (status: string, extra: Record<string, unknown> = {}) => ({
    status,
    configuration: { isBlocking: true, isEnabled: true, type: BUILD, ...extra },
  });
  const reviewers = (status: string) => ({ status, configuration: { isBlocking: true, type: { id: "r" } } });

  it("counts the blocking policies that pass of those that apply", () => {
    expect(checksOf([build("approved"), reviewers("rejected"), reviewers("notApplicable")])).toMatchObject({
      build: "passed",
      policies: { passed: 1, required: 2 },
    });
  });

  it("says a build failed over running, running over passed, and none without a build policy", () => {
    expect(checksOf([build("approved"), build("running"), build("broken")])).toMatchObject({ build: "failed" });
    expect(checksOf([build("approved"), build("queued")])).toMatchObject({ build: "running" });
    expect(checksOf([build("rejected", { isEnabled: false }), reviewers("approved")])).toMatchObject({ build: "none" });
  });

  it("lists each policy that applies by its name, with where it stands", () => {
    const named = (status: string, configuration: Record<string, unknown>) => ({ status, configuration });
    const checks = checksOf([
      build("queued", { settings: { displayName: "CI" } }),
      named("rejected", { isBlocking: true, type: { id: "r", displayName: "Minimum number of reviewers" } }),
      named("approved", { isBlocking: false, type: { id: "w", displayName: "Work item linking" } }),
      named("notApplicable", { isBlocking: true, type: { id: "c", displayName: "Comment requirements" } }),
    ]);
    expect("list" in checks && checks.list).toEqual([
      { name: "CI", state: "running", blocking: true },
      { name: "Minimum number of reviewers", state: "failed", blocking: true },
      { name: "Work item linking", state: "passed", blocking: false },
    ]);
  });
});

describe("a pull request's size", () => {
  const repo = "https://dev.azure.com/shop/p1/_apis/git/repositories/r1";
  const file = (path: string) => ({ item: { gitObjectType: "blob", path } });

  it("counts an added block's new lines, a deleted block's old lines and an edited block's both", () => {
    const blocks = [
      { changeType: "add", modifiedLinesCount: 4, originalLinesCount: 0 },
      { changeType: "delete", modifiedLinesCount: 0, originalLinesCount: 2 },
      { changeType: "edit", modifiedLinesCount: 3, originalLinesCount: 1 },
      { changeType: "none", modifiedLinesCount: 9, originalLinesCount: 9 },
    ];
    expect(linesOf([{ lineDiffBlocks: blocks }, { lineDiffBlocks: [] }])).toEqual({ added: 7, removed: 3 });
  });

  it("counts the latest iteration's files over every page, and their lines from the line diff", async () => {
    const bodies: unknown[] = [];
    const get = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/FileDiffs")) {
        bodies.push(JSON.parse(String(init?.body)));
        return json([{ lineDiffBlocks: [{ changeType: "edit", modifiedLinesCount: 5, originalLinesCount: 2 }] }]);
      }
      if (url.includes("$skip=0"))
        return json({ changeEntries: [file("/a.ts"), { item: { gitObjectType: "tree", path: "/src" } }], nextSkip: 2 });
      if (url.includes("$skip=2")) return json({ changeEntries: [{ ...file("/b.ts"), originalPath: "/old.ts" }] });
      return json({
        value: [
          { id: 1, commonRefCommit: { commitId: "old" }, sourceRefCommit: { commitId: "x" } },
          { id: 2, commonRefCommit: { commitId: "base" }, sourceRefCommit: { commitId: "head" } },
        ],
      });
    }) as typeof fetch;
    expect(await pullStats(repo, 7, "Bearer t", get)).toEqual({ files: 2, added: 5, removed: 2 });
    expect(bodies).toEqual([
      {
        baseVersionCommit: "base",
        targetVersionCommit: "head",
        fileDiffParams: [
          { path: "/a.ts", originalPath: "/a.ts" },
          { path: "/b.ts", originalPath: "/old.ts" },
        ],
      },
    ]);
  });

  it("keeps a failure as the pull request's size", async () => {
    const get = (async () => new Response("<html>", { status: 203 })) as typeof fetch;
    expect(await pullStats(repo, 7, "Bearer t", get)).toEqual({ error: "Azure DevOps refused the sign-in" });
  });
});
