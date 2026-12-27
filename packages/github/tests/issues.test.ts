import { expect, it } from "vitest";
import { readIssues } from "../src/issues.js";

const list = (...nodes: unknown[]) => ({ nodes });
const status = (name: string, key: string) => ({ name, category: { key } });
const issue = (number: number, extra: object = {}) => ({
  number,
  title: `Issue ${number}`,
  url: `https://github.com/harbor/web/issues/${number}`,
  updatedAt: `2026-12-${10 + number}T09:00:00Z`,
  repository: { databaseId: 501, name: "web", owner: { login: "harbor" } },
  milestone: null,
  issueType: null,
  status: null,
  closedByPullRequestsReferences: list(),
  ...extra,
});

/** GitHub standing in, with one issue on each page, so every page has to be asked for. */
function github(issues: object[], extra: object = {}) {
  const asked: Record<string, unknown>[] = [];
  const get = (async (_url: string, init: RequestInit) => {
    const { variables } = JSON.parse(String(init.body));
    asked.push(variables);
    const at = Number(variables.after ?? 0);
    const pageInfo = { hasNextPage: at + 1 < issues.length, endCursor: String(at + 1) };
    return Response.json({
      data: { search: { issueCount: issues.length, pageInfo, nodes: issues.slice(at, at + 1), ...extra } },
    });
  }) as unknown as typeof fetch;
  return { asked, get };
}
const read = (issues: object[], extra?: object) => readIssues(["501"], "made-up", github(issues, extra).get);
const standing = async (extra: object) => {
  const [row] = (await read([issue(1, extra)])).issues;
  return [row?.state, row?.category];
};

it("reads your open issues in the repositories you track, every page, the ones changed last first", async () => {
  const elsewhere = { repository: { databaseId: 777, name: "old", owner: { login: "harbor" } } };
  const { asked, get } = github([
    issue(1),
    issue(2, elsewhere),
    issue(3, { milestone: { title: "v2.4" }, issueType: { name: "Bug" } }),
  ]);
  const { issues, missing } = await readIssues(["501"], "made-up", get);
  expect(asked[0]?.search).toContain("is:issue is:open archived:false assignee:@me");
  expect(issues.map((i) => i.id)).toEqual([3, 1]);
  expect(issues[0]).toEqual({
    ...{ host: "github", organization: "harbor", repository: "web", repositoryId: "501", id: 3 },
    ...{ type: "Bug", title: "Issue 3", state: "Open", category: "proposed", milestone: "v2.4" },
    ...{ changed: "2026-12-13T09:00:00Z", url: "https://github.com/harbor/web/issues/3" },
  });
  expect(issues[1]).toMatchObject({ type: "Issue", milestone: null });
  expect(missing).toEqual([]);
});

it("goes by the issue's status where the repository has them", async () => {
  expect(await standing({ status: status("Backlog", "backlog") })).toEqual(["Backlog", "proposed"]);
  expect(await standing({ status: status("Todo", "planned") })).toEqual(["Todo", "proposed"]);
  expect(await standing({ status: status("In progress", "started") })).toEqual(["In progress", "inProgress"]);
  expect(await standing({ status: status("In review", "started") })).toEqual(["In review", "resolved"]);
  // GitHub says new categories may come.
  expect(await standing({ status: status("Triage", "triage") })).toEqual(["Triage", "proposed"]);
});

it("goes by the open pull requests that close it where the repository has no statuses", async () => {
  const pulls = (...some: [string, boolean][]) => ({
    closedByPullRequestsReferences: list(...some.map(([state, isDraft]) => ({ state, isDraft }))),
  });
  expect(await standing(pulls())).toEqual(["Open", "proposed"]);
  expect(await standing(pulls(["CLOSED", false]))).toEqual(["Open", "proposed"]);
  expect(await standing(pulls(["OPEN", true]))).toEqual(["Open", "inProgress"]);
  expect(await standing(pulls(["OPEN", true], ["OPEN", false]))).toEqual(["Open", "resolved"]);
});

it("asks GitHub nothing while you track no repository", async () => {
  const { asked, get } = github([issue(1)]);
  expect(await readIssues([], "made-up", get)).toEqual({ issues: [], missing: [] });
  expect(asked).toEqual([]);
});

it("says so when GitHub lists fewer than it found", async () => {
  expect((await read([issue(1)], { issueCount: 1200 })).missing).toEqual([
    "GitHub found 1200 open issues of yours, and lists only 1000.",
  ]);
});
