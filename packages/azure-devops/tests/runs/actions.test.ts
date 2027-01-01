import { expect, it } from "vitest";
import { cancelBuild, listRunnablePipelines, rerunBuild, triggerPipeline } from "../../src/runs/actions.js";
import { noRunsKnown } from "../../src/runs/runs.js";

const KEY = { organization: "shop", project: "Payments", id: 7 };

interface Call {
  method: string;
  path: string;
  body: unknown;
}

function fakeAzure(responder: (call: Call) => unknown) {
  const calls: Call[] = [];
  const get = (async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    const call: Call = {
      method: init?.method ?? "GET",
      path: `${u.pathname}${u.search}`,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const answer = responder(call);
    if (answer instanceof Response) return answer;
    if (answer === undefined) return new Response(null, { status: 204 });
    return new Response(JSON.stringify(answer), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { calls, get };
}

it("retries failed stages in place when the build timeline has failed stages", async () => {
  const { calls, get } = fakeAzure((call) => {
    if (call.path.includes("/timeline")) {
      return {
        records: [
          { type: "Stage", identifier: "Build", result: "succeeded" },
          { type: "Stage", identifier: "Test", result: "failed" },
          { type: "Stage", identifier: "Deploy", result: "canceled" },
        ],
      };
    }
    return {};
  });
  await rerunBuild(KEY, "Bearer tok", get);
  expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
    "GET /shop/Payments/_apis/build/builds/7/timeline?api-version=7.1",
    "PATCH /shop/Payments/_apis/build/builds/7/stages/Test?api-version=7.1",
    "PATCH /shop/Payments/_apis/build/builds/7/stages/Deploy?api-version=7.1",
  ]);
  expect(calls[1]?.body).toEqual({ state: "retry", forceRetryAllJobs: false });
});

it("queues a fresh build on the same definition and branch when no stage failed", async () => {
  const { calls, get } = fakeAzure((call) => {
    if (call.path.includes("/timeline")) return { records: [] };
    if (call.method === "GET") return { definition: { id: 14 }, sourceBranch: "refs/heads/release" };
    return { id: 8 };
  });
  await rerunBuild(KEY, "Bearer tok", get);
  expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
    "GET /shop/Payments/_apis/build/builds/7/timeline?api-version=7.1",
    "GET /shop/Payments/_apis/build/builds/7?api-version=7.1",
    "POST /shop/Payments/_apis/build/builds?api-version=7.1",
  ]);
  expect(calls[2]?.body).toEqual({ definition: { id: 14 }, sourceBranch: "refs/heads/release" });
});

it("cancels a running build via PATCH with status cancelling", async () => {
  const { calls, get } = fakeAzure(() => ({}));
  await cancelBuild(KEY, "Bearer tok", get);
  expect(calls).toEqual([
    {
      method: "PATCH",
      path: "/shop/Payments/_apis/build/builds/7?api-version=7.1",
      body: { status: "cancelling" },
    },
  ]);
});

it("lists active pipeline definitions with each repository's default branch", async () => {
  const { get } = fakeAzure((call) => {
    if (call.path.includes("/_apis/projects")) return { value: [{ name: "Payments" }] };
    if (call.path.includes("/build/definitions")) {
      return {
        value: [
          {
            id: 3,
            name: "api-ci",
            path: "\\CI",
            queueStatus: "enabled",
            repository: { id: "r1", name: "shop-api" },
          },
          {
            id: 4,
            name: "paused-ci",
            path: "\\",
            queueStatus: "disabled",
            repository: { id: "r1", name: "shop-api" },
          },
        ],
      };
    }
    if (call.path.includes("/git/repositories")) {
      return { value: [{ id: "r1", name: "shop-api", defaultBranch: "refs/heads/develop" }] };
    }
    return { value: [] };
  });
  const defs = await listRunnablePipelines(["shop"], "Bearer tok", get, noRunsKnown());
  expect(defs).toEqual([
    {
      organization: "shop",
      project: "Payments",
      repository: "shop-api",
      id: 3,
      name: "api-ci",
      path: "\\CI",
      defaultBranch: "develop",
    },
  ]);
});

it("triggers a manual pipeline run with branch ref and template parameters", async () => {
  const { calls, get } = fakeAzure(() => ({
    id: 99,
    _links: { web: { href: "https://dev.azure.com/shop/Payments/_build/results?buildId=99" } },
  }));
  const started = await triggerPipeline(
    { organization: "shop", project: "Payments", pipelineId: 3, branch: "main", inputs: { env: "prod" } },
    "Bearer tok",
    get,
  );
  expect(started).toEqual({
    id: 99,
    url: "https://dev.azure.com/shop/Payments/_build/results?buildId=99",
  });
  expect(calls[0]).toEqual({
    method: "POST",
    path: "/shop/Payments/_apis/pipelines/3/runs?api-version=7.1",
    body: {
      resources: { repositories: { self: { refName: "refs/heads/main" } } },
      templateParameters: { env: "prod" },
    },
  });
});

it("handles 204 timelines, missing build metadata, refs/ branches and fallback run urls", async () => {
  const { get: emptyGet } = fakeAzure((call) => {
    if (call.path.includes("/timeline")) return new Response(null, { status: 204 });
    return {};
  });
  await expect(rerunBuild(KEY, "Bearer tok", emptyGet)).rejects.toThrow("didn't say which pipeline or branch");

  const { calls, get: refGet } = fakeAzure(() => ({ id: 55 }));
  const started = await triggerPipeline(
    { organization: "shop", project: "Payments", pipelineId: 3, branch: "refs/tags/v1" },
    "Bearer tok",
    refGet,
  );
  expect(started).toEqual({ id: 55, url: "https://dev.azure.com/shop/Payments/_build/results?buildId=55" });
  expect(calls[0]?.body).toEqual({ resources: { repositories: { self: { refName: "refs/tags/v1" } } } });
});
