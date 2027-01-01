import { describe, expect, it, vi } from "vitest";
import {
  type GitHubReview,
  gitHubReviewOf,
  postReady,
  postReply,
  postToGitHub,
  postWaiting,
} from "../../src/pulls/post.js";

const READ = "a".repeat(40);
const pull = {
  ...{ organization: "harbor", project: "harbor", repository: "web", repositoryId: "501", id: 7 },
  ...{ source: "pay", head: READ, me: "sam-l" },
};
const comment = (line: number, extra: object = {}) => ({
  path: "pay.ts",
  line,
  removed: false,
  text: ` Line ${line} `,
  ...extra,
});
const reply = (thread: number, path = "pay.ts") => ({ path, line: 1, removed: false, text: "Agreed.", thread });

type Asked = { method: string; url: string; body: Record<string, unknown> | null };

const thread41 = {
  id: "T41",
  comments: { nodes: [{ fullDatabaseId: "41", body: "Why?", createdAt: "", author: null }] },
};
const threads = { data: { repository: { pullRequest: { list: { nodes: [thread41] } } } } };
const done = { id: 9, data: { resolveReviewThread: { thread: { isResolved: true } } } };
const refused = { message: "Unprocessable Entity", errors: ["Line could not be resolved"] };

/** GitHub as it answers each write in turn: a status, or no answer after it took the write (`lost`) or not (`down`). */
function gitHub(...answers: (number | "lost" | "down")[]) {
  const reviews: object[] = [{ id: 1, user: { login: "sam-l" }, state: "COMMENTED" }];
  const asked: Asked[] = [];
  const write = (url: string, method: string, body: Record<string, unknown>) => {
    asked.push({ method, url, body: (body.variables ?? body) as Record<string, unknown> });
    const answer = answers.shift() ?? 200;
    const took = answer === 200 || answer === "lost";
    if (took && url.endsWith("/reviews")) reviews.push({ id: 2, user: { login: "sam-l" }, state: body.event });
    if (typeof answer === "string") throw new TypeError("fetch failed");
    return Response.json(took ? done : refused, { status: answer });
  };
  const get = (async (url: string, { method = "GET", body }: RequestInit) => {
    if (method === "GET") return Response.json(reviews);
    const asks = JSON.parse(String(body));
    if (String(asks.query).startsWith("query")) return Response.json(threads);
    return write(url.replace("https://api.github.com/", "").replace("repos/harbor/web/", ""), method, asks);
  }) as unknown as typeof fetch;
  const onSent = vi.fn(async () => undefined);
  const post = (review: Partial<GitHubReview>, at: object = {}) => {
    const all: GitHubReview = { comments: [], settles: [], vote: "approve", ...review };
    const placed = all.comments.filter((c) => c.thread === undefined);
    return postToGitHub(
      pull,
      { commit: READ, placed, quoted: [], newer: null, ...at },
      all,
      "made-up",
      get,
      onSent,
      async () => undefined,
    );
  };
  return { asked, post, onSent, get };
}

it("sends every comment and the verdict as one review on the commit you read, then replies and resolved threads", async () => {
  const { asked, post, onSent } = gitHub();
  const comments = [comment(3), comment(5, { end: 7 }), comment(2, { removed: true }), reply(41), reply(42, "")];
  const went = await post({ vote: "changes", comments, settles: [{ thread: 41, status: "fixed" }] });
  expect(went).toEqual({ posted: 5, settled: 1, error: null, unsure: false });
  expect(asked).toEqual([
    {
      ...{ method: "POST", url: "pulls/7/reviews" },
      body: {
        ...{ commit_id: READ, event: "REQUEST_CHANGES" },
        comments: [
          { path: "pay.ts", body: "Line 3", line: 3, side: "RIGHT" },
          { path: "pay.ts", body: "Line 5", start_line: 5, start_side: "RIGHT", line: 7, side: "RIGHT" },
          { path: "pay.ts", body: "Line 2", line: 2, side: "LEFT" },
        ],
      },
    },
    { method: "POST", url: "pulls/7/comments/41/replies", body: { body: "Agreed." } },
    { method: "POST", url: "issues/7/comments", body: { body: "Agreed." } },
    { method: "POST", url: "graphql", body: { thread: "T41" } },
  ]);
  expect(onSent.mock.calls).toEqual([
    [3, 0],
    [4, 0],
    [5, 0],
    [5, 1],
  ]);
});

it("puts a comment whose line is gone in the review's own text", async () => {
  const { asked, post } = gitHub();
  await post({ comments: [comment(3)] }, { placed: [], quoted: [comment(3, { head: READ })] });
  expect(asked[0]?.body).toMatchObject({ body: "On `pay.ts:3`, as of aaaaaaa:\n\nLine 3", comments: [] });
});

it("sends no review for a verdict of Comment with nothing on the lines", async () => {
  const { asked, post } = gitHub();
  expect(await post({ vote: "comment", comments: [reply(41)] })).toMatchObject({ posted: 1, error: null });
  expect(asked.map((a) => a.url)).toEqual(["pulls/7/comments/41/replies"]);
});

it("keeps every draft when GitHub refuses a comment's line", async () => {
  const { asked, post } = gitHub(422);
  expect(await post({ comments: [comment(3), comment(900), reply(41)] })).toEqual({
    ...{ posted: 0, settled: 0, unsure: false },
    error: "Unprocessable Entity: Line could not be resolved. Nothing was posted.",
  });
  expect(asked).toHaveLength(1);
});

it("looks for the review when no answer came, and goes on when it is there", async () => {
  const { asked, post } = gitHub("lost");
  expect(await post({ comments: [comment(3), reply(41)] })).toMatchObject({ posted: 2, error: null });
  expect(asked.map((a) => a.url)).toEqual(["pulls/7/reviews", "pulls/7/comments/41/replies"]);
});

it("says nothing was posted when no answer came and GitHub has no such review", async () => {
  const { asked, post } = gitHub("down");
  const went = await post({ comments: [comment(3)] });
  expect(went).toMatchObject({ posted: 0, unsure: false });
  expect(went.error).toContain("GitHub has no such review, so nothing was posted");
  expect(asked).toHaveLength(1);
});

it("says until when GitHub asks to wait, as something it didn't do", async () => {
  const { post } = gitHub(200, 429);
  const went = await post({ comments: [comment(3), reply(41)] });
  expect(went).toMatchObject({ posted: 1, voted: true, unsure: false, until: expect.any(Number) });
  const alone = await gitHub(422).post({ vote: "comment", comments: [reply(41)] });
  expect(alone.voted).toBeUndefined();
});

it("says the verdict is in when a reply after it stops, and whether the reply may be there", async () => {
  const refused = gitHub(200, 422);
  expect(await refused.post({ comments: [comment(3), reply(41), reply(42)] })).toMatchObject({
    ...{ posted: 1, voted: true, unsure: false },
    error: expect.stringContaining("reply 1 of 2 wasn't posted"),
  });
  const lost = gitHub(200, "lost");
  expect(await lost.post({ comments: [comment(3), reply(41)] })).toMatchObject({
    posted: 1,
    voted: true,
    unsure: true,
  });
});

it("is read as its comments and verdict, or refused", () => {
  const review = { comments: [comment(3), reply(41)], settles: [{ thread: 41, status: "fixed" }], vote: "comment" };
  expect(gitHubReviewOf(review)).toEqual(review);
  expect(() => gitHubReviewOf({ ...review, vote: "reject" })).toThrow("A verdict is one of approve, changes, comment");
  expect(() => gitHubReviewOf({ ...review, comments: [reply(41), comment(3)] })).toThrow("after the comments");
  expect(() => gitHubReviewOf({ ...review, settles: [{ thread: 41, status: "wontFix" }] })).toThrow("only be resolved");
});

describe("on your own pull request", () => {
  const answer = (at: ReturnType<typeof gitHub>, resolve = true) =>
    postReply(pull, { thread: 41, text: " Done. ", resolve }, "made-up", at.get);

  it("replies in the thread, and resolves it only when you ask for that", async () => {
    const at = gitHub();
    await answer(at, false);
    expect(at.asked).toMatchObject([{ url: "pulls/7/comments/41/replies", body: { body: "Done." } }]);
    await answer(at);
    expect(at.asked.at(-1)).toMatchObject({ url: "graphql", body: { thread: "T41" } });
  });

  it("answers a comment on the whole pull request with one more, which resolves nothing", async () => {
    const at = gitHub();
    await postReply(pull, { thread: 90, text: " Both. ", resolve: true, onWhole: true }, "made-up", at.get);
    expect(at.asked).toMatchObject([{ url: "issues/7/comments", body: { body: "Both." } }]);
  });

  it("says what of a reply is there when it stops", async () => {
    await expect(answer(gitHub(422))).rejects.toThrow("could not be resolved: the reply wasn't posted");
    await expect(answer(gitHub("lost"))).rejects.toThrow("the reply may have been posted");
    await expect(answer(gitHub(200, 422))).rejects.toThrow("the reply was posted, but the thread wasn't resolved");
    const gone = postReply(pull, { thread: 99, text: "Done.", resolve: true }, "made-up", gitHub().get);
    await expect(gone).rejects.toThrow("no longer has that thread");
  });
});

describe("the label Waiting for Reviewer (#2246)", () => {
  const set = (on: boolean, at: ReturnType<typeof gitHub>) => postWaiting(pull, on, "made-up", at.get);

  it("is added to the pull request, and taken off by its name", async () => {
    const labels: [string, string, unknown][] = [];
    const get = (async (url: string, { method = "GET", body }: RequestInit) => {
      labels.push([method, url, body ? JSON.parse(String(body)) : null]);
      return Response.json([]);
    }) as unknown as typeof fetch;
    await postWaiting(pull, true, "made-up", get);
    await postWaiting(pull, false, "made-up", get);
    const at = "https://api.github.com/repos/harbor/web/issues/7/labels";
    expect(labels).toEqual([
      ["POST", at, { labels: ["Waiting for Reviewer"] }],
      ["DELETE", `${at}/Waiting%20for%20Reviewer`, null],
    ]);
  });

  it("says whether it went out when it fails", async () => {
    await expect(set(true, gitHub(422))).rejects.toThrow("the label wasn't set");
    await expect(set(true, gitHub("lost"))).rejects.toThrow("the label may have been set");
  });
});

describe("marking a draft ready (#2657)", () => {
  /** A pull request on GitHub, which answers a mark with `answer` after it did it or not. */
  function draft(took: boolean, answer: () => Response, isDraft = true) {
    const now = { isDraft, marks: [] as unknown[], down: false };
    const get = (async (_url: string, { body }: RequestInit) => {
      const { query, variables } = JSON.parse(String(body));
      if (now.down) throw new TypeError("fetch failed");
      if (String(query).startsWith("query"))
        return Response.json({ data: { repository: { pullRequest: { id: "PR7", isDraft: now.isDraft } } } });
      now.marks.push(variables);
      if (took) now.isDraft = false;
      return answer();
    }) as unknown as typeof fetch;
    return Object.assign(now, { mark: () => postReady(pull, "made-up", get) });
  }
  const marked = () => Response.json({ data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } } });
  const broke = () => new Response("", { status: 502 });

  it("is sent once, and not for one that is ready already", async () => {
    const one = draft(true, marked);
    await one.mark();
    await one.mark();
    expect(one.marks).toEqual([{ pull: "PR7" }]);
  });

  it("is there when GitHub did it without saying so, and says whether it went out otherwise", async () => {
    await expect(draft(true, broke).mark()).resolves.toBeUndefined();
    const no = () => Response.json({ data: null, errors: [{ type: "FORBIDDEN", message: "You may not" }] });
    await expect(draft(false, no).mark()).rejects.toThrow("You may not: the draft wasn't marked ready");
    const lost = draft(true, () => {
      lost.down = true;
      return broke();
    });
    await expect(lost.mark()).rejects.toThrow("the draft may have been marked ready");
  });
});
