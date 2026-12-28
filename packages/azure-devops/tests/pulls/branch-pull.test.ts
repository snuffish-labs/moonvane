import { expect, it } from "vitest";
import { SignInRefused } from "../../src/api/get.js";
import { pullFrom } from "../../src/pulls/branch-pull.js";

const BRANCH = {
  since: Date.parse("2026-12-24T09:00:00Z"),
  organization: "contoso",
  project: "shop web",
  repository: "shop-web",
  source: "claude/csv-export",
};
const pull = (pullRequestId: number, status: string, creationDate = "2026-12-24T09:30:00.123Z") => ({
  ...{ pullRequestId, isDraft: true, status, creationDate },
  lastMergeSourceCommit: { commitId: `sha-${pullRequestId}` },
  ...(status !== "active" && { closedDate: "2026-12-24T10:00:00.5Z", targetRefName: "refs/heads/main" }),
});

/** Azure DevOps that answers every request with `value`, and the addresses it was asked at. */
function answering(value: unknown) {
  const asked: URL[] = [];
  const get = (async (url: string, init?: RequestInit) => {
    asked.push(new URL(url));
    if (new Headers(init?.headers).get("Authorization") !== "Basic good") return new Response("", { status: 401 });
    return Response.json({ value });
  }) as typeof fetch;
  return { asked, get };
}

it("is the open one, else the newest", async () => {
  const { asked, get } = answering([pull(481, "active"), pull(482, "abandoned")]);
  expect(await pullFrom(BRANCH, "Basic good", get)).toEqual({ id: 481, draft: true, head: "sha-481" });
  expect(asked[0]?.pathname).toBe("/contoso/shop%20web/_apis/git/repositories/shop-web/pullrequests");
  expect(Object.fromEntries(asked[0]?.searchParams ?? [])).toMatchObject({
    "searchCriteria.sourceRefName": "refs/heads/claude/csv-export",
    "searchCriteria.status": "all",
  });
  const over = answering([pull(480, "abandoned"), pull(482, "completed")]);
  const at = Date.parse("2026-12-24T10:00:00.5Z");
  expect(await pullFrom(BRANCH, "Basic good", over.get)).toEqual({
    ...{ id: 482, draft: true, head: "sha-482" },
    ended: { how: "merged", at, into: "main" },
  });
  const dropped = answering([pull(483, "abandoned")]);
  expect(await pullFrom(BRANCH, "Basic good", dropped.get)).toMatchObject({
    ended: { how: "closed", at, into: "main" },
  });
});

it("is null for a branch without one, also when an earlier branch of that name had one", async () => {
  const earlier = answering([pull(312, "completed", "2026-11-20T08:00:00Z")]);
  expect(await pullFrom(BRANCH, "Basic good", earlier.get)).toBeNull();
  expect(await pullFrom(BRANCH, "Basic good", answering([]).get)).toBeNull();
});

it("says when the sign-in is refused, and when the answer can't be read", async () => {
  await expect(pullFrom(BRANCH, "Basic old", answering([]).get)).rejects.toThrow(SignInRefused);
  const unread = answering([{ pullRequestId: "482" }]);
  await expect(pullFrom(BRANCH, "Basic good", unread.get)).rejects.toThrow("didn't say a pull request's number");
});
