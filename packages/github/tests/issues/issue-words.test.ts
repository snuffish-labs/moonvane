import type { ReadOnlyRequest } from "@moonvane/core/read-only";
import type { InboxPull } from "@moonvane/pulls/protocol";
import { expect, it } from "vitest";
import { readIssue } from "../../src/issues/issue.js";
import { IssueWords } from "../../src/issues/issue-words.js";
import type { IssueDetails } from "../../src/protocol.js";
import { ISSUE, issueOnGitHub } from "../issue-on-github.js";

const linked = (id: number, status: "active" | "merged"): IssueDetails["pulls"][number] => ({
  ...{ id, status, repositoryId: "501", repository: "web", project: "harbor", title: "Paste", head: "a1" },
  ...{ approvals: 0, reviewers: 0, url: `https://github.com/harbor/web/pull/${id}` },
});

/** Claude's part for one issue. `listed`: the pull requests in your list whose code Claude may read. */
async function words({ pulls = [], listed = [] }: { pulls?: IssueDetails["pulls"]; listed?: number[] } = {}) {
  const issue = { ...(await readIssue(ISSUE, "made-up", issueOnGitHub().get)), pulls };
  const settings = { mayRead: true };
  const asked: ReadOnlyRequest[] = [];
  const answer: { now: unknown } = { now: { text: "Yes.", why: null, path: null, line: null } };
  const claude = new IssueWords({
    known: () => issue,
    mayRead: () => settings.mayRead,
    ask: async (request, parse) => {
      asked.push(request);
      return parse(answer.now);
    },
    alone: (ask) => ask("/empty"),
    pull: ({ organization, repositoryId, id }) =>
      organization === "harbor" && repositoryId === "501" && listed.includes(id)
        ? ({ id, source: `branch-${id}` } as InboxPull)
        : null,
    inCode: (pull, ask) => ask(`/code/${pull.id}`),
  });
  return { issue, settings, asked, answer, claude };
}

it("drafts from the code of the newest open pull request in your list that closes the issue", async () => {
  const pulls = [linked(7, "active"), linked(9, "active"), linked(11, "active"), linked(12, "merged")];
  const { claude, asked } = await words({ pulls, listed: [7, 9, 12] });
  expect(await claude.draft(ISSUE, false)).toMatchObject({ after: 31, text: "Yes." });
  expect(asked[0]).toMatchObject({ cwd: "/code/9", prompt: expect.stringContaining("is branch-9, the branch") });
  expect(asked[0]?.noTools).toBeUndefined();
});

it("drafts without tools, from the issue alone, when no such pull request is in your list", async () => {
  const { claude, asked } = await words({ pulls: [linked(11, "active")] });
  await claude.draft(ISSUE, false);
  expect(asked[0]).toMatchObject({
    cwd: "/empty",
    noTools: true,
    prompt: expect.stringContaining("Paste coordinates"),
  });
});

it("asks Claude once for a summary, until the discussion changes", async () => {
  const { claude, asked, answer, issue } = await words();
  answer.now = { summary: "Tove wrote first." };
  const both = await Promise.all([claude.sumUp(ISSUE, 31), claude.sumUp(ISSUE, 31)]);
  expect(both).toEqual([both[0], both[0]]);
  expect(await claude.sumUp(ISSUE, 31)).toEqual({ upTo: 31, text: "Tove wrote first." });
  expect(asked).toHaveLength(1);
  const [first] = issue.comments;
  if (first) issue.comments = [{ ...first, text: { format: "markdown", text: "Not first" } }];
  await claude.sumUp(ISSUE, 31);
  expect(asked).toHaveLength(2);
});

it("reads no discussion where Settings says no, also when it says so while Claude reads", async () => {
  const { claude, settings, asked } = await words();
  const draft = claude.draft(ISSUE, false);
  settings.mayRead = false;
  await expect(draft).rejects.toThrow("has Claude read no discussions");
  await expect(claude.draft(ISSUE, false)).rejects.toThrow("has Claude read no discussions");
  expect(await claude.sumUp(ISSUE, 31)).toBeNull();
  expect(asked).toHaveLength(1);
});
