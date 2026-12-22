import { expect, it } from "vitest";
import { buildKeyOf, cutLog, failedBuilds, failedStep, readBuilds } from "../src/builds.js";
import { DevOpsRefused } from "../src/get.js";

type Build = {
  id: number;
  branch: string;
  result?: string;
  forMe?: boolean;
  pr?: string;
  status?: string;
  definition?: number;
};

/** Azure DevOps with `builds`, the newest first, and who made each branch. */
function azure(builds: Build[], creators: Record<string, string>) {
  const shape = (b: Build) => ({
    id: b.id,
    status: b.status ?? "completed",
    result: b.result ?? "failed",
    sourceBranch: b.pr ? "refs/pull/7/merge" : `refs/heads/${b.branch}`,
    sourceVersion: `c${b.id}`,
    finishTime: "2026-01-20T08:47:00Z",
    definition: { id: b.definition ?? 1, name: "shop-api" },
    repository: { id: "r1", type: "TfsGit" },
    triggerInfo: b.pr ? { "pr.sourceBranch": `refs/heads/${b.branch}` } : {},
    _links: { web: { href: `https://dev.azure.com/shop/Payments/_build/results?buildId=${b.id}` } },
  });
  return (async (url: string) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname.endsWith("/refs")) {
      const branch = (searchParams.get("filter") ?? "").replace("heads/", "");
      const creator = creators[branch];
      // The filter is a prefix, so a longer name comes too.
      const longer = { name: `refs/heads/${branch}-old`, creator: { id: "ana" } };
      return Response.json({
        value: creator ? [longer, { name: `refs/heads/${branch}`, creator: { id: creator } }] : [],
      });
    }
    if (pathname.endsWith("/repositories/r1")) return Response.json({ defaultBranch: "refs/heads/main" });
    const mine = searchParams.get("requestedFor") === "me";
    const pipeline = searchParams.get("definitions");
    const found = builds.filter(
      (b) => (!mine || b.forMe !== false) && (!pipeline || `${b.definition ?? 1}` === pipeline),
    );
    return Response.json({ value: found.map(shape) });
  }) as unknown as typeof fetch;
}

const mine = (builds: Build[], creators: Record<string, string> = { "feature/9052": "me" }) =>
  failedBuilds("shop", "Payments", "me", "Basic x", azure(builds, creators));

it("lists the latest build of your branch when it failed", async () => {
  expect(await mine([{ id: 2, branch: "feature/9052" }])).toEqual([
    {
      organization: "shop",
      project: "Payments",
      id: 2,
      pipeline: "shop-api",
      branch: "feature/9052",
      commit: "c2",
      repositoryId: "r1",
      finished: "2026-01-20T08:47:00Z",
      url: "https://dev.azure.com/shop/Payments/_build/results?buildId=2",
    },
  ]);
});

it("stops when a later build passes, whoever started it, and not for another pipeline's", async () => {
  const failed: Build = { id: 2, branch: "feature/9052" };
  expect(await mine([{ id: 3, branch: "feature/9052", result: "succeeded", forMe: false }, failed])).toEqual([]);
  expect(await mine([{ id: 3, branch: "feature/9052", result: "succeeded", definition: 2 }, failed])).toHaveLength(1);
  expect(await mine([{ id: 3, branch: "feature/9052", status: "inProgress" }, failed])).toHaveLength(1);
});

it("never lists someone else's branch, the default one, or one that is gone", async () => {
  const creators = { "feature/9040": "ana", main: "me" };
  expect(await mine([{ id: 2, branch: "feature/9040" }], creators)).toEqual([]);
  expect(await mine([{ id: 2, branch: "main" }], creators)).toEqual([]);
  expect(await mine([{ id: 2, branch: "feature/gone" }], creators)).toEqual([]);
});

it("counts a pull request's build as its branch's", async () => {
  expect(await mine([{ id: 2, branch: "feature/9052", pr: "7" }])).toMatchObject([{ branch: "feature/9052" }]);
});

it("says when the token may not read builds", async () => {
  const refused = (async () => new Response("", { status: 403, statusText: "Forbidden" })) as typeof fetch;
  await expect(failedBuilds("shop", "Payments", "me", "Basic x", refused)).rejects.toBeInstanceOf(DevOpsRefused);
});

const BUILD = { organization: "shop", project: "Payments", id: 2 };

function withTimeline(records: unknown[], log = "") {
  return (async (url: string) =>
    url.includes("/timeline")
      ? Response.json({ records })
      : new Response(log, { headers: { "content-type": "text/plain" } })) as unknown as typeof fetch;
}

it("reads the log of the step that failed first", async () => {
  const get = withTimeline(
    [
      { type: "Job", name: "Build", result: "failed", order: 1, finishTime: "2026-01-20T08:47:00Z", log: { id: 9 } },
      { type: "Task", name: "Publish", result: "failed", finishTime: "2026-01-20T08:46:00Z", log: { id: 8 } },
      { type: "Task", name: "Test", result: "failed", finishTime: "2026-01-20T08:45:00Z", log: { id: 7 } },
      { type: "Task", name: "Install", result: "succeeded", finishTime: "2026-01-20T08:44:00Z", log: { id: 6 } },
    ],
    "running\n##[error]1 test failed",
  );
  expect(await failedStep(BUILD, "Basic x", get)).toEqual({
    step: "Test",
    log: "running\n##[error]1 test failed",
    left: 0,
  });
});

it("has no log when the build failed before any step ran", async () => {
  expect(await failedStep(BUILD, "Basic x", withTimeline([]))).toBeNull();
});

it("cuts a very long log around the first error, and counts what it left out", () => {
  const lines = Array.from({ length: 50_000 }, (_, i) => `line ${i}`);
  lines[30_000] = "##[error]Expected 5 to be 6";
  const { log, left } = cutLog(lines.join("\n"));
  const kept = log.split("\n");
  expect(kept).toContain("##[error]Expected 5 to be 6");
  expect(kept).toContain("line 29900");
  expect(left).toBe(50_000 - kept.length);
  expect(left).toBeGreaterThan(49_000);
});

it("keeps the end of a long log that marks no error, and no line without end", () => {
  const { log } = cutLog([...Array.from({ length: 5_000 }, (_, i) => `line ${i}`), "x".repeat(100_000)].join("\n"));
  expect(log).toContain("line 4999");
  expect(log.length).toBeLessThan(40_000);
});

it("reads each project, the newest failure first, and names one that can't be read", async () => {
  const builds = azure([{ id: 2, branch: "feature/9052" }], { "feature/9052": "me" });
  const get = (async (url: string) => {
    if (url.includes("connectionData")) return Response.json({ authenticatedUser: { id: "me" } });
    return url.includes("/Search/") ? new Response("", { status: 403 }) : builds(url);
  }) as typeof fetch;
  const projects = ["Payments", "Search"].map((project) => ({ organization: "shop", project }));
  const read = await readBuilds(projects, "Basic x", get, new Map());
  expect(read.failed.map((b) => b.id)).toEqual([2]);
  expect(read.failures).toEqual([
    { organization: "shop", error: expect.stringMatching(/^builds in Search: /), partial: true },
  ]);
});

it("takes only a build's own name from the window", () => {
  expect(buildKeyOf({ organization: "shop", project: "Payments", id: 2, url: "x" })).toEqual({
    organization: "shop",
    project: "Payments",
    id: 2,
  });
  expect(() => buildKeyOf({ organization: "shop", project: "Payments", id: "../2" })).toThrow("named by");
});
