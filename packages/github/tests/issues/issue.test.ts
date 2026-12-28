import { expect, it } from "vitest";
import { readIssue } from "../../src/issues/issue.js";

const list = (...nodes: unknown[]) => ({ nodes });
const repository = (name: string) => ({ name, owner: { login: "harbor" } });
const near = (number: number, extra: object = {}) => ({
  ...{ number, title: `Issue ${number}`, state: "OPEN", repository: repository("web"), issueType: null, status: null },
  ...{ closedByPullRequestsReferences: list(), assignees: list(), ...extra },
});
const comment = (id: string, extra: object = {}) => ({
  ...{ fullDatabaseId: id, body: `Comment ${id}`, createdAt: "2026-12-20T09:00:00Z", lastEditedAt: null },
  ...{ author: { login: "tove", name: "Tove N." }, ...extra },
});
const issue = (extra: object = {}) => ({
  ...near(187),
  ...{ body: "Paste them.", url: "https://github.com/harbor/web/issues/187", updatedAt: "2026-12-21T09:00:00Z" },
  ...{ author: { login: "tove", name: "Tove N." }, milestone: { title: "v2.4" }, parent: null },
  ...{ subIssues: list(), linkedBranches: list(), pulls: { totalCount: 0, nodes: [] } },
  comments: { pageInfo: { hasNextPage: false }, ...list() },
  ...extra,
});

/** GitHub standing in, whose answers come one after another. */
function read(...answers: object[]) {
  const asked: Record<string, unknown>[] = [];
  const get = (async (_url: string, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)).variables);
    return Response.json(answers.shift());
  }) as unknown as typeof fetch;
  const key = { organization: "harbor/web", id: 187 };
  return { asked, found: readIssue(key, "made-up", get) };
}
const said = (its: object) => ({ data: { viewer: { login: "sam-l" }, repository: { issue: its } } });

it("reads an issue with who has it, what it is part of, its sub-issues and its pull requests", async () => {
  const pull = {
    ...{ number: 214, title: "Paste", url: "https://github.com/harbor/web/pull/214", state: "OPEN", headRefOid: "abc" },
    repository: { databaseId: 501, ...repository("web") },
    reviewRequests: { totalCount: 1 },
    latestOpinionatedReviews: list({ state: "APPROVED" }, { state: "CHANGES_REQUESTED" }),
  };
  const { asked, found } = read(
    said(
      issue({
        assignees: list({ login: "tove", name: "Tove N." }, { login: "sam-l", name: null }),
        parent: near(12, { repository: repository("plans") }),
        subIssues: list(near(188, { state: "CLOSED" }), near(189)),
        linkedBranches: list({ ref: { name: "paste" } }, { ref: null }),
        pulls: { totalCount: 14, nodes: [pull, { ...pull, number: 200, state: "MERGED" }] },
      }),
    ),
  );
  const it = await found;
  expect(asked).toEqual([{ owner: "harbor", name: "web", number: 187 }]);
  expect(it).toMatchObject({
    ...{
      organization: "harbor/web",
      project: "web",
      id: 187,
      sprint: "web\\v2.4",
      description: { text: "Paste them." },
    },
    ...{ assigned: { id: "sam-l", name: "sam-l", you: true }, createdBy: { name: "Tove N." }, branches: ["paste"] },
    morePulls: 12,
  });
  expect(it.related.parent).toMatchObject({ organization: "harbor/plans", id: 12 });
  expect(it.related.children.map((c) => [c.id, c.state, c.category])).toEqual([
    [188, "Closed", "finished"],
    [189, "Open", "proposed"],
  ]);
  expect(it.pulls.map((p) => [p.id, p.status, p.project, p.approvals, p.reviewers])).toEqual([
    [214, "active", "harbor", 1, 3],
    [200, "merged", "harbor", 1, 3],
  ]);
});

it("reads the whole discussion, a page at a time, also from someone whose account is gone", async () => {
  const first = { pageInfo: { hasNextPage: true, endCursor: "p2" }, ...list(comment("3000000001")) };
  const second = {
    pageInfo: { hasNextPage: false },
    ...list(comment("3000000002", { author: null, lastEditedAt: "2026-12-21T09:00:00Z" })),
  };
  const { asked, found } = read(said(issue({ comments: first })), said({ comments: second }));
  expect((await found).comments.map((c) => [c.id, c.author.name, c.edited])).toEqual([
    [3000000001, "Tove N.", false],
    [3000000002, "ghost", true],
  ]);
  expect(asked[1]?.after).toBe("p2");
});

it("says so when a page of the discussion doesn't come, not that there is no more", async () => {
  const first = { pageInfo: { hasNextPage: true, endCursor: "p2" }, ...list(comment("1")) };
  const { found } = read(said(issue({ comments: first })), {
    data: { repository: null },
    errors: [{ message: "Gone" }],
  });
  await expect(found).rejects.toThrow("Gone");
});

it("says what GitHub said about an issue that isn't there", async () => {
  const { found } = read({ data: { repository: null }, errors: [{ message: "Could not resolve to a Repository" }] });
  await expect(found).rejects.toThrow("Could not resolve to a Repository");
});
