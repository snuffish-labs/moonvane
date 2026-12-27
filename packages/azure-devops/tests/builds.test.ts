import { aroundFailure } from "@moonvane/pulls";
import { describe, expect, it } from "vitest";
import { readBuilds } from "../src/builds.js";

const NOW = new Date("2026-12-21T12:00:00Z");
const BRANCH = "refs/heads/feature/9052-mask-logs";

type Build = {
  id: number;
  result: string;
  branch?: string;
  by?: string;
  pipeline?: number;
  finished?: string;
  repository?: string;
};

const LOG = [
  "2026-12-21T11:00:01.0000000Z ##[section]Starting: npm test",
  "2026-12-21T11:00:02.0000000Z 41 passed, 1 failed",
  "2026-12-21T11:00:03.0000000Z ##[error]Process exited with code 1.",
].join("\r\n");

/** Azure DevOps with `builds`, the latest first, in the organization shop; every other organization answers 503. */
function azure(builds: Build[], over: Record<string, () => Response> = {}) {
  const asked: string[] = [];
  const buildOf = ({ id, result, branch = BRANCH, by = "me", pipeline = 1, finished, repository = "r1" }: Build) => ({
    id,
    result,
    sourceBranch: branch,
    sourceVersion: "a".repeat(40),
    finishTime: finished ?? `2026-12-21T11:00:0${id}Z`,
    requestedFor: { id: by },
    definition: { id: pipeline, name: "web" },
    repository: { id: repository, name: "api", type: "TfsGit" },
  });
  const answers: Record<string, (url: URL) => Response> = {
    "/connectionData": () => Response.json({ authenticatedUser: { id: "me" } }),
    "/projects": () => Response.json({ value: [{ id: "p1", name: "Payments" }] }),
    "/build/builds": ({ searchParams: q }) => {
      const found = builds
        .map(buildOf)
        .filter(
          (b) =>
            (!q.has("requestedFor") || b.requestedFor.id === q.get("requestedFor")) &&
            (!q.has("branchName") || b.sourceBranch === q.get("branchName")) &&
            (!q.has("definitions") || String(b.definition.id) === q.get("definitions")),
        );
      return Response.json({ value: found });
    },
    "/repositories/r1": () => Response.json({ defaultBranch: "refs/heads/main" }),
    "/repositories/r1/refs": () =>
      Response.json({
        value: [
          { name: BRANCH, creator: { id: "me" } },
          { name: `${BRANCH}-2`, creator: { id: "ana" } },
          { name: `${BRANCH}-3`, creator: { id: "ana" } },
          { name: "refs/heads/main", creator: { id: "me" } },
        ],
      }),
    "/pullrequests": ({ searchParams: q }) =>
      Response.json({
        value: q.get("searchCriteria.sourceRefName") === `${BRANCH}-3` ? [{ pullRequestId: 12 }] : [],
      }),
    "/pullrequests/7": () => Response.json({ status: "active", createdBy: { id: "me" }, sourceRefName: BRANCH }),
    "/pullrequests/8": () => Response.json({ status: "active", createdBy: { id: "ana" }, sourceRefName: BRANCH }),
    "/pullrequests/9": () => Response.json({ status: "completed", createdBy: { id: "me" }, sourceRefName: BRANCH }),
    "/builds/5/workitems": () => Response.json({ value: [{ id: "9052" }] }),
    "/pullRequests/7/workitems": () => Response.json({ value: [{ id: "9162" }] }),
    "/workitems": () => Response.json({ value: [] }),
    "/timeline": () =>
      Response.json({
        records: [
          { type: "Job", id: "j", result: "failed", log: { id: 2 }, finishTime: "2026-12-21T10:59:00Z" },
          { type: "Task", id: "t2", parentId: "j", name: "Publish", result: "failed", log: { id: 9 }, finishTime: "2" },
          {
            type: "Task",
            id: "t1",
            parentId: "j",
            name: "npm test",
            result: "failed",
            log: { id: 5 },
            finishTime: "1",
          },
        ],
      }),
    "/logs/5": () => new Response(LOG, { headers: { "content-type": "text/plain" } }),
    ...over,
  };
  const get = (async (input: string) => {
    asked.push(input);
    const url = new URL(input);
    if (!url.pathname.startsWith("/shop/")) return new Response("", { status: 503 });
    const path = Object.keys(answers)
      .sort((a, b) => b.length - a.length)
      .find((p) => url.pathname.endsWith(p));
    return path === undefined ? new Response("", { status: 404 }) : (answers[path]?.(url) as Response);
  }) as typeof fetch;
  return { get, asked };
}

const read = (get: typeof fetch, organizations = ["shop"], known = new Map()) =>
  readBuilds(organizations, "Basic x", get, known, NOW);

describe("the failed builds on your branches", () => {
  it("come with the step that failed first and its log", async () => {
    const { get, asked } = azure([{ id: 5, result: "failed" }]);
    const known = new Map();
    const { items, failures } = await read(get, ["shop", "down"], known);
    expect(items).toEqual([
      {
        organization: "shop",
        repositoryId: "r1",
        repository: "api",
        project: "Payments",
        id: 5,
        pipeline: "web",
        branch: "feature/9052-mask-logs",
        pull: null,
        items: [9052],
        commit: "a".repeat(40),
        finished: "2026-12-21T11:00:05Z",
        url: "https://dev.azure.com/shop/p1/_build/results?buildId=5",
        step: {
          name: "npm test",
          log: "##[section]Starting: npm test\n41 passed, 1 failed\n##[error]Process exited with code 1.",
          cut: false,
          page: "&view=logs&j=j&t=t1",
        },
      },
    ]);
    expect(failures).toMatchObject([{ organization: "down", partial: false }]);
    // A log doesn't change, so it is read once, until the failed jobs run again under the same number.
    await read(get, ["shop"], known);
    expect(asked.filter((url) => url.includes("/logs/"))).toHaveLength(1);
    const again = azure([{ id: 5, result: "failed", finished: "2026-12-21T11:30:00Z" }]);
    await read(again.get, ["shop"], known);
    expect(again.asked.filter((url) => url.includes("/logs/"))).toHaveLength(1);
  });

  it("stop once a later build passes, whoever ran it, but not for one that was cancelled", async () => {
    const failed = { id: 5, result: "failed" };
    const items = async (...builds: Build[]) => (await read(azure(builds).get)).items.map((b) => b.id);
    expect(await items({ id: 6, result: "succeeded" }, failed)).toEqual([]);
    expect(await items({ id: 6, result: "succeeded", by: "ana" }, failed)).toEqual([]);
    expect(await items({ id: 6, result: "failed", by: "ana" }, failed)).toEqual([6]);
    expect(await items({ id: 6, result: "canceled" }, failed)).toEqual([5]);
    // An older one that finishes later says nothing about the newer commit.
    expect(await items({ ...failed, finished: "2026-12-21T11:30:00Z" }, { id: 6, result: "succeeded" })).toEqual([]);
    // Another pipeline says nothing about this one.
    expect(await items({ id: 6, result: "succeeded", pipeline: 2 }, failed)).toEqual([5]);
  });

  it("are never those on someone else's branch, the main branch, or a branch that is gone", async () => {
    const on = async (branch: string) => (await read(azure([{ id: 5, result: "failed", branch }]).get)).items;
    expect(await on(`${BRANCH}-2`)).toEqual([]);
    expect(await on("refs/heads/main")).toEqual([]);
    expect(await on("refs/heads/gone")).toEqual([]);
    expect(await on("refs/pull/7/merge")).toMatchObject([{ branch: "feature/9052-mask-logs", pull: 7 }]);
    // Ana made this one, and your open pull request is for it.
    expect(await on(`${BRANCH}-3`)).toMatchObject([{ branch: "feature/9052-mask-logs-3", pull: 12 }]);
    expect(await on("refs/pull/8/merge")).toEqual([]);
    expect(await on("refs/pull/9/merge")).toEqual([]);
  });

  it("name the work items their pull request is linked to, else those of their commits", async () => {
    const itemsOn = async (branch: string) => {
      const { items } = await read(azure([{ id: 5, result: "failed", branch }]).get);
      return items.map((b) => b.items);
    };
    expect(await itemsOn("refs/pull/7/merge")).toEqual([[9162]]);
    // Pull request 12 is linked to none.
    expect(await itemsOn(`${BRANCH}-3`)).toEqual([[9052]]);
  });

  it("still show when their work items can't be read", async () => {
    const refused = { "/builds/5/workitems": () => new Response("", { status: 403 }) };
    const { items, failures } = await read(azure([{ id: 5, result: "failed" }], refused).get);
    expect(items).toMatchObject([{ id: 5, items: [], step: { name: "npm test" } }]);
    expect(failures).toMatchObject([
      { partial: true, error: expect.stringContaining("What build 5 in Payments is for") },
    ]);
  });

  it("say which right the token lacks", async () => {
    const { get } = azure([], { "/build/builds": () => new Response("", { status: 403 }) });
    const { items, failures, answered } = await read(get);
    expect({ items, answered }).toEqual({ items: [], answered: false });
    expect(failures).toMatchObject([{ error: expect.stringContaining("Build (Read)") }]);
  });

  it("still come from the other projects and repositories when one can't be read", async () => {
    const two = () =>
      Response.json({
        value: [
          { id: "p1", name: "Payments" },
          { id: "p2", name: "Secret" },
        ],
      });
    const list = azure([{ id: 5, result: "failed" }]);
    const get = (async (input: string) =>
      input.includes("/shop/_apis/projects")
        ? two()
        : input.includes("/p2/_apis/build/builds")
          ? new Response("", { status: 403 })
          : list.get(input)) as typeof fetch;
    const refused = await read(get);
    expect(refused.items.map((b) => b.id)).toEqual([5]);
    expect(refused.failures).toMatchObject([{ partial: true, error: expect.stringContaining("Secret") }]);

    const gone = azure([
      { id: 6, result: "failed", repository: "deleted", branch: `${BRANCH}-4` },
      { id: 5, result: "failed" },
    ]);
    const { items, failures } = await read(gone.get);
    expect(items.map((b) => b.id)).toEqual([5]);
    expect(failures).toMatchObject([{ partial: true, error: expect.stringContaining("Build 6") }]);
  });

  it("still show when no step ran, or its log can't be read", async () => {
    const failed: Build[] = [{ id: 5, result: "failed" }];
    const none = azure(failed, { "/timeline": () => new Response(null, { status: 204 }) });
    expect((await read(none.get)).items).toMatchObject([{ id: 5, step: null }]);
    const gone = azure(failed, { "/logs/5": () => new Response("", { status: 404 }) });
    expect((await read(gone.get)).items).toMatchObject([{ id: 5, step: { error: expect.stringContaining("404") } }]);
  });
});

describe("a build's log", () => {
  const lines = (n: number, what: string) => Array.from({ length: n }, (_, i) => `${what} ${i}`);

  it("is cut around its errors, and says so", () => {
    const { log, cut } = aroundFailure([...lines(500, "before"), "##[error]No", ...lines(500, "after")].join("\n"));
    expect(cut).toBe(true);
    expect(log.split("\n")).toEqual([...lines(500, "before").slice(-40), "##[error]No", ...lines(5, "after")]);
  });

  it("is its end when no line is marked as an error", () => {
    const { log, cut } = aroundFailure(lines(100, "line").join("\n"));
    expect(log.split("\n")).toEqual(lines(100, "line").slice(-40));
    expect(cut).toBe(true);
    expect(aroundFailure("\u001b[31mshort\u001b[0m")).toEqual({ log: "short", cut: false });
  });

  it("is at most 200 lines and 20 000 characters, and never without the first error", () => {
    const many = aroundFailure(lines(500, "##[error]x").join("\n"));
    expect(many.log.split("\n").length).toBeLessThanOrEqual(200);
    expect(many.cut).toBe(true);
    const long = aroundFailure([...lines(40, "x".repeat(2000)), "##[error]No", "y".repeat(50_000)].join("\n"));
    expect(long.log).toContain("##[error]No");
    expect(long.log.length).toBeLessThanOrEqual(20_001);
    const unmarked = aroundFailure([...lines(40, "x".repeat(2000)), "the end"].join("\n"));
    expect(unmarked.log.endsWith("the end")).toBe(true);
  });
});
