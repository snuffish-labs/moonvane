import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mergeOf, mergePull } from "../src/merge.js";

const ref = { organization: "shop org", projectId: "p1", repositoryId: "r1", id: 7 };
const url = "https://dev.azure.com/shop%20org/p1/_apis/git/repositories/r1/pullRequests/7?api-version=7.1";
const head = "a".repeat(40);
const choice = { head, squash: true, deleteBranch: true, closeTasks: false };

type Sent = { method: string; url: string; body: unknown; auth: string | null };
type Answer = Response | Error;

const at = (status: string, mergeStatus: string, more: object = {}) =>
  Response.json({ status, mergeStatus, lastMergeSourceCommit: { commitId: head }, ...more });

/** Azure DevOps with one open pull request: `onMerge` answers the merge, and `after` each look at it since. */
function devOps(
  onMerge: Answer,
  after: Answer[] = [at("completed", "succeeded")],
  before: Answer = at("active", "succeeded"),
) {
  const sent: Sent[] = [];
  const reads = [before, ...after];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    sent.push({
      method,
      url: String(input),
      body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
      auth: new Headers(init?.headers).get("Authorization"),
    });
    const answer = method === "PATCH" ? onMerge : reads.length > 1 ? reads.shift() : reads[0];
    if (!answer || answer instanceof Error) throw answer;
    return answer.clone();
  }) as typeof fetch;
  return { sent, fetcher, writes: () => sent.filter((s) => s.method !== "GET") };
}

/** Merges while the fake clock runs past every wait. */
async function merge(server: ReturnType<typeof devOps>, asked = choice) {
  const done = mergePull(ref, asked, "Bearer t", server.fetcher).then(
    (state) => ({ state, error: null }),
    (err: Error) => ({ state: null, error: err.message }),
  );
  await vi.runAllTimersAsync();
  return done;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** Azure DevOps' answer to a merge it takes: it isn't done yet. */
const taken = () => at("completed", "queued");

describe("merging your own pull request", () => {
  it("completes it at the commit you saw, squashed, with its branch deleted and its tasks left alone", async () => {
    const server = devOps(taken());
    expect(await merge(server)).toEqual({ state: "merged", error: null });
    expect(server.writes()).toEqual([
      {
        method: "PATCH",
        url,
        auth: "Bearer t",
        body: {
          status: "completed",
          lastMergeSourceCommit: { commitId: head },
          completionOptions: {
            mergeStrategy: "squash",
            deleteSourceBranch: true,
            transitionWorkItems: false,
            bypassPolicy: false,
          },
        },
      },
    ]);
  });

  it.each([
    [{ squash: false }, { mergeStrategy: "noFastForward" }],
    [{ deleteBranch: false }, { deleteSourceBranch: false }],
    [{ closeTasks: true }, { transitionWorkItems: true }],
  ])("sends %j as %j", async (picked, option) => {
    const server = devOps(taken());
    await merge(server, { ...choice, ...picked });
    expect(server.writes()[0]?.body).toMatchObject({ completionOptions: option });
  });

  it("sends nothing when the branch has a commit you haven't seen", async () => {
    const pushed = at("active", "succeeded", { lastMergeSourceCommit: { commitId: "b".repeat(40) } });
    const server = devOps(taken(), [], pushed);
    expect((await merge(server)).error).toMatch(/new push.*wasn't merged/);
    expect(server.writes()).toEqual([]);
  });

  it.each([
    ["completed", /already merged/],
    ["abandoned", /abandoned/],
  ])("sends nothing when it is %s already", async (status, why) => {
    const server = devOps(taken(), [], at(status, "succeeded"));
    expect((await merge(server)).error).toMatch(why);
    expect(server.writes()).toEqual([]);
  });

  it("sends nothing when Azure DevOps can't be read first", async () => {
    const server = devOps(taken(), [], new TypeError("fetch failed"));
    expect((await merge(server)).error).toBe("fetch failed: !7 wasn't merged.");
    expect(server.writes()).toEqual([]);
  });

  it("shows a refusal in Azure DevOps' own words, and asks once", async () => {
    const message = "TF402455: Pushes to this branch are not permitted; you must use a pull request.";
    const server = devOps(Response.json({ message }, { status: 403, statusText: "Forbidden" }));
    const { error } = await merge(server);
    expect(error).toContain(message);
    expect(error).toMatch(/!7 wasn't merged\.$/);
    expect(server.writes()).toHaveLength(1);
  });

  it("waits while Azure DevOps merges, since it answers before it is done", async () => {
    const server = devOps(taken(), [at("completed", "queued"), at("completed", "succeeded")]);
    expect(await merge(server)).toEqual({ state: "merged", error: null });
    expect(server.writes()).toHaveLength(1);
  });

  it.each([
    ["rejectedByPolicy", { mergeFailureMessage: "Build must pass" }, "Build must pass"],
    ["conflicts", {}, "it conflicts with the target branch"],
    ["rejectedByPolicy", {}, "a branch policy blocks it"],
    ["failure", {}, "the merge failed"],
  ])("says why a merge it took stopped: %s %j", async (mergeStatus, more, why) => {
    const server = devOps(taken(), [at("active", mergeStatus, more)]);
    expect((await merge(server)).error).toBe(`Azure DevOps stopped the merge: ${why}. !7 wasn't merged.`);
  });

  it("doesn't take what stopped an earlier merge for this one's end", async () => {
    const blocked = () => at("active", "rejectedByPolicy");
    const met = devOps(taken(), [blocked(), at("completed", "succeeded")], blocked());
    expect(await merge(met)).toEqual({ state: "merged", error: null });
    const still = devOps(taken(), [blocked()], blocked());
    expect((await merge(still)).error).toMatch(/a branch policy blocks it/);
  });

  it("keeps looking past a read that fails", async () => {
    const server = devOps(taken(), [new TypeError("fetch failed"), at("completed", "succeeded")]);
    expect(await merge(server)).toEqual({ state: "merged", error: null });
  });

  it("says when it was abandoned instead", async () => {
    const server = devOps(taken(), [at("abandoned", "queued")]);
    expect((await merge(server)).error).toBe("!7 is abandoned, so it wasn't merged.");
  });

  it("says it is still merging when Azure DevOps takes long", async () => {
    const server = devOps(taken(), [at("completed", "queued")]);
    expect(await merge(server)).toEqual({ state: "merging", error: null });
  });

  it("says the merge was taken when how it went can't be read", async () => {
    const server = devOps(taken(), [new TypeError("fetch failed")]);
    expect((await merge(server)).error).toMatch(/^fetch failed: Azure DevOps took the merge, but/);
  });

  it("looks whether the merge arrived when a server error came back instead of an answer", async () => {
    const server = devOps(new Response("", { status: 504, statusText: "Gateway Timeout" }));
    expect(await merge(server)).toEqual({ state: "merged", error: null });
    expect(server.writes()).toHaveLength(1);
  });

  it("looks whether the merge arrived when no answer came, and never sends it again", async () => {
    const lost = new TypeError("fetch failed");
    const arrived = devOps(lost, [at("completed", "succeeded")]);
    expect(await merge(arrived)).toEqual({ state: "merged", error: null });
    expect(arrived.writes()).toHaveLength(1);

    const open = devOps(lost, [at("active", "succeeded")]);
    expect((await merge(open)).error).toBe("fetch failed: !7 is still open. Check it before merging again.");
    expect(open.writes()).toHaveLength(1);

    const silent = devOps(lost, [lost]);
    expect((await merge(silent)).error).toMatch(/^fetch failed: It may have been merged/);
    expect(silent.writes()).toHaveLength(1);
  });
});

describe("the window's merge, checked where it enters main", () => {
  it("takes the commit and the three choices, and nothing else", () => {
    expect(mergeOf({ ...choice, id: 7, bypassPolicy: true })).toEqual(choice);
  });

  it.each([
    null,
    { ...choice, head: null },
    { ...choice, head: "main" },
    { ...choice, squash: undefined },
    { ...choice, deleteBranch: "yes" },
    { ...choice, closeTasks: 1 },
  ])("refuses %j", (value) => {
    expect(() => mergeOf(value)).toThrow(/A merge needs/);
  });
});
