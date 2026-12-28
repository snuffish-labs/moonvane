import { describe, expect, it } from "vitest";
import { withComments } from "../../src/pulls/comment-counts.js";

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const at = (time: string) => `2026-12-16T${time}:00Z`;
const commit = (n: number) => String(n).padEnd(40, "0");
const me = { id: "me", displayName: "Sam K" };
const jonas = { id: "jonas", displayName: "Jonas B" };

/** The pushes, each with who made it and when; push n brings commit n. */
const pushes = (...of: [author: object | undefined, time: string | undefined][]) =>
  of.map(([author, time], i) => ({
    id: i + 1,
    author,
    ...(time && { createdDate: at(time) }),
    sourceRefCommit: { commitId: commit(i + 1) },
  }));
const vote = (by: string, time: string, result = 10) => ({
  publishedDate: at(time),
  comments: [{ commentType: "system", author: { id: by } }],
  properties: { CodeReviewThreadType: { $value: "VoteUpdate" }, CodeReviewVoteResult: { $value: String(result) } },
});
const reviewer = (id: string, value: 10 | 5 | 0 = 10, name = id) => ({ id, name, vote: value, required: false });

async function lateOf(props: {
  pushes?: unknown[];
  votes?: unknown[];
  reviewers?: ReturnType<typeof reviewer>[];
  author?: string;
}) {
  const asked: string[] = [];
  const get = (async (input: string) => {
    asked.push(input);
    if (input.includes("/threads?")) return json({ value: props.votes ?? [vote("sara", "11:30")] });
    const [, push] = /iterations\/(\d+)\/commits/.exec(input) ?? [];
    if (push)
      return json({
        value: Array.from({ length: Number(push) }, (_, i) => ({
          commitId: commit(i + 1),
          comment: `Step ${i + 1}\n`,
        })),
      });
    if (!props.pushes) return new Response("", { status: 503, statusText: "Busy" });
    return json({ value: props.pushes });
  }) as unknown as typeof fetch;
  const pull = {
    ...{ organization: "shop", projectId: "p1", repositoryId: "r1", id: 7, me: "me", head: commit(3) },
    author: { id: props.author ?? "me", name: "Sam K" },
    reviewers: props.reviewers ?? [reviewer("sara")],
  };
  const [read] = await withComments([pull], "Bearer t", get);
  return { late: read?.late, asked };
}

describe("what someone else pushed to your own pull request after it was approved", () => {
  it("says who pushed what, and the commit that was approved", async () => {
    const { late } = await lateOf({ pushes: pushes([me, "10:00"], [me, "11:00"], [jonas, "12:00"]) });
    expect(late).toEqual({
      ...{ by: ["Jonas B"], pushed: true, commits: 1, subject: "Step 3", at: at("12:00") },
      ...{ since: commit(2), head: commit(3) },
    });
  });

  it("is nothing for your own pushes, and for one that was approved after it", async () => {
    expect((await lateOf({ pushes: pushes([jonas, "10:00"], [me, "12:00"]) })).late).toBeUndefined();
    const both = {
      reviewers: [reviewer("sara"), reviewer("mikael", 5)],
      pushes: pushes([me, "10:00"], [jonas, "12:00"]),
    };
    // The newest approval counts.
    const votes = [vote("mikael", "12:30", 5), vote("sara", "11:30")];
    expect((await lateOf({ ...both, votes })).late).toBeUndefined();
    // One taken back doesn't.
    expect((await lateOf({ ...both, votes, reviewers: [reviewer("sara"), reviewer("mikael", 0)] })).late).toMatchObject(
      {
        by: ["Jonas B"],
      },
    );
  });

  it("claims no push where the vote's or the push's time isn't known, and says that it isn't", async () => {
    const [first, second] = pushes([me, "10:00"], [jonas, "12:00"]);
    const unknown = { error: expect.stringContaining("doesn't say when everyone approved") };
    expect((await lateOf({ pushes: [first, second], votes: [] })).late).toEqual(unknown);
    const two = [reviewer("sara"), reviewer("mikael")];
    expect((await lateOf({ pushes: [first, second], reviewers: two })).late).toEqual(unknown);
    const who = { error: expect.stringContaining("doesn't say who pushed") };
    expect((await lateOf({ pushes: pushes([me, "10:00"], [jonas, undefined]) })).late).toEqual(who);
    expect((await lateOf({ pushes: pushes([me, "10:00"], [undefined, "12:00"]) })).late).toEqual(who);
    expect((await lateOf({})).late).toEqual({ error: expect.stringContaining("503 Busy") });
  });

  it("goes by the people when a team of theirs approved too", async () => {
    const reviewers = [reviewer("sara"), reviewer("t-web", 10, "[Shop]\\Web")];
    expect((await lateOf({ reviewers, pushes: pushes([me, "10:00"], [jonas, "12:00"]) })).late).toMatchObject({
      by: ["Jonas B"],
    });
  });

  it("asks for the pushes only of your own that someone approved", async () => {
    const none = await lateOf({ pushes: [], reviewers: [reviewer("sara", 0)] });
    const theirs = await lateOf({ pushes: [], author: "ana" });
    expect([none.late, theirs.late]).toEqual([undefined, undefined]);
    expect([...none.asked, ...theirs.asked].filter((url) => url.includes("/iterations"))).toEqual([]);
  });
});
