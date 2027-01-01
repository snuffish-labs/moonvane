import { expect, it } from "vitest";
import { cancelWorkflow, dispatchWorkflow, listRunnableWorkflows, rerunWorkflow } from "../../src/runs/actions.js";

const KEY = { organization: "harbor/web", project: "web", id: 7 };

interface Call {
  method: string;
  path: string;
  body: unknown;
}

function fakeGitHub(responder: (call: Call) => unknown) {
  const calls: Call[] = [];
  const get = (async (url: string, init?: RequestInit) => {
    const path = url.replace("https://api.github.com", "");
    const call: Call = {
      method: init?.method ?? "GET",
      path,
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

it("re-runs failed jobs of a GitHub Actions workflow run", async () => {
  const { calls, get } = fakeGitHub(() => new Response(null, { status: 201 }));
  await rerunWorkflow(KEY, "tok", get);
  expect(calls).toEqual([{ method: "POST", path: "/repos/harbor/web/actions/runs/7/rerun-failed-jobs", body: {} }]);
});

it("cancels a GitHub Actions workflow run", async () => {
  const { calls, get } = fakeGitHub(() => new Response(null, { status: 202 }));
  await cancelWorkflow(KEY, "tok", get);
  expect(calls).toEqual([{ method: "POST", path: "/repos/harbor/web/actions/runs/7/cancel", body: {} }]);
});

it("lists active workflows across tracked repositories with each repo's default branch", async () => {
  const { get } = fakeGitHub((call) => {
    if (call.path === "/repos/harbor/web") return { default_branch: "trunk" };
    if (call.path.startsWith("/repos/harbor/web/actions/workflows")) {
      return {
        workflows: [
          { id: 9, name: "CI", path: ".github/workflows/ci.yml", state: "active" },
          { id: 10, name: "Old", path: ".github/workflows/old.yml", state: "disabled_manually" },
        ],
      };
    }
    return undefined;
  });
  const list = await listRunnableWorkflows({ "501": "harbor/web" }, "tok", get);
  expect(list).toEqual([
    {
      organization: "harbor/web",
      project: "web",
      repository: "web",
      id: 9,
      name: "CI",
      path: ".github/workflows/ci.yml",
      defaultBranch: "trunk",
    },
  ]);
});

it("dispatches a manual workflow run with ref and optional inputs", async () => {
  const { calls, get } = fakeGitHub(() => new Response(null, { status: 204 }));
  const started = await dispatchWorkflow(
    { organization: "harbor/web", project: "web", pipelineId: 9, branch: "release/1", inputs: { target: "staging" } },
    "tok",
    get,
  );
  expect(started).toEqual({ id: null, url: null });
  expect(calls).toEqual([
    {
      method: "POST",
      path: "/repos/harbor/web/actions/workflows/9/dispatches",
      body: { ref: "release/1", inputs: { target: "staging" } },
    },
  ]);
});
