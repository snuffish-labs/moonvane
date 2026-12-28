import { expect, it, vi } from "vitest";
import { readChanged } from "../../src/issues/changed.js";

const list = (...nodes: unknown[]) => ({ nodes });
const issue = (number: number, extra: object = {}) => ({
  ...{ number, title: `Issue ${number}`, state: "OPEN", stateReason: null, closedAt: null },
  url: `https://github.com/harbor/web/issues/${number}`,
  updatedAt: "2026-12-21T09:00:00Z",
  repository: { databaseId: 501, name: "web", owner: { login: "harbor" } },
  ...{ milestone: null, issueType: null, status: null, timelineItems: list() },
  ...{ closedByPullRequestsReferences: list(), assignees: list({ login: "sam-l", name: "Sam" }) },
  ...extra,
});
const closed = (by: string, stateReason = "COMPLETED") => ({
  ...{ state: "CLOSED", stateReason, closedAt: "2026-12-20T09:00:00Z" },
  timelineItems: list({ actor: { login: by } }),
});

it("reads your issues that changed, with who closed one, without those that were cut or that you don't track", async () => {
  const nodes = [
    issue(1),
    issue(2, closed("sam-l")),
    issue(3, closed("mira")),
    issue(4, closed("sam-l", "NOT_PLANNED")),
    issue(5, closed("sam-l", "DUPLICATE")),
    issue(6, { repository: { databaseId: 777, name: "old", owner: { login: "harbor" } } }),
  ];
  const get = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ data: { viewer: { login: "sam-l" }, search: { pageInfo: { hasNextPage: false }, nodes } } }),
  );
  const since = new Date("2026-12-18T08:00:00.000Z");
  const { issues } = await readChanged(since, ["501"], "made-up", get as unknown as typeof fetch);
  const { variables } = JSON.parse(String(get.mock.calls[0]?.[1].body));
  expect(variables.search).toContain("assignee:@me updated:>=2026-12-18T08:00:00Z");
  expect(issues.map((i) => [i.id, i.category, i.stateBy, i.stateChanged])).toEqual([
    [1, "proposed", undefined, undefined],
    [2, "finished", "you", "2026-12-20T09:00:00Z"],
    [3, "finished", "other", "2026-12-20T09:00:00Z"],
  ]);
});
