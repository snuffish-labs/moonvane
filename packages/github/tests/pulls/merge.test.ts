import { describe, expect, it } from "vitest";
import { RateLimited } from "../../src/api/ask.js";
import { type GitHubMergeAsk, gitHubMergeOf, mergeOnGitHub } from "../../src/pulls/merge.js";

const HEAD = "a".repeat(40);
const NEXT = "b".repeat(40);
const pull = { organization: "harbor", repository: "web", id: 7, source: "fix/pay" };
const squash: GitHubMergeAsk = { head: HEAD, way: "squash", deleteBranch: false };
const queue: GitHubMergeAsk = { head: HEAD, way: null, deleteBranch: false };
const pending = { status: "pending", details: { message: "Queued to merge", uuid: "u1" } };
const merged = { status: "merged", details: { message: "Merged", sha: NEXT } };
const failed = (message: string) => ({ status: "failed", details: { message } });
const open = { state: "open", merged: false, head: { sha: HEAD } };

type Answer = { status?: number; body: unknown } | "lost";
type Asked = { method: string; url: string; body?: unknown };

/** A look GitHub refuses, which says nothing of the merge. */
const NO_LOOK = "no look";
/** A look that got no answer. */
const DROPPED = "dropped";
/** A look GitHub refuses for now, as there were too many. */
const TOO_MANY = "too many";

const answerOf = (found: unknown) => {
  if (found === DROPPED) throw new TypeError("fetch failed");
  return found === TOO_MANY
    ? Response.json({}, { status: 429, headers: { "retry-after": "60" } })
    : Response.json(found, { status: found === NO_LOOK ? 404 : 200 });
};

/** GitHub standing in: what it answers the merge, then each look at how that goes, and the pull request as each read finds it. */
function gitHub(taken: Answer, looks: unknown[] = [], reads: object[] = [open], tip = HEAD) {
  const asked: Asked[] = [];
  let looked = 0;
  const next = (list: unknown[]) => (list.length > 1 ? list.shift() : list[0]);
  const taking = () => {
    if (taken === "lost") throw new TypeError("fetch failed");
    return Response.json(taken.body, { status: taken.status ?? 202 });
  };
  const get = (async (address: string, { method = "GET", body }: RequestInit = {}) => {
    const url = address.replace("https://api.github.com/repos/harbor/web/", "");
    if (method !== "GET") asked.push({ method, url, ...(body ? { body: JSON.parse(String(body)) } : {}) });
    if (method === "DELETE") return new Response(null, { status: 204 });
    if (method === "PUT") return taking();
    if (url.startsWith("git/ref/")) return Response.json({ object: { sha: tip } });
    looked += 1;
    const found = next(url.includes("/merge-async/") ? looks : reads);
    return answerOf(found);
  }) as unknown as typeof fetch;
  let now = 0;
  const wait = async (ms: number) => {
    now += ms;
  };
  const sent = (ask: GitHubMergeAsk) => mergeOnGitHub(pull, ask, "made-up", get, { wait, now: () => now });
  const merge = async (ask: GitHubMergeAsk) => (await sent(ask)).state;
  /** How one ended that GitHub was still at. */
  const end = async (ask: GitHubMergeAsk) => {
    const took = await sent(ask);
    if (took.state !== "merging") throw new Error(`It was ${took.state} at once`);
    return took.end();
  };
  return { asked, merge, end, looks: () => looked, minutes: () => now / 60_000 };
}

describe("a merge on GitHub", () => {
  it("goes out once, on the commit you saw, the way you chose and past no rule, and waits until it is in", async () => {
    const { asked, merge } = gitHub({ body: pending }, [pending, pending, merged]);
    expect(await merge(squash)).toBe("merged");
    const body = { sha: HEAD, merge_action: "direct_merge", merge_method: "squash", bypass_rules: false };
    expect(asked).toEqual([{ method: "PUT", url: "pulls/7/merge-async", body }]);
  });

  it("puts it in the merge queue, which decides the way", async () => {
    const { asked, merge } = gitHub({ body: pending }, [{ status: "enqueued", details: { message: "" } }]);
    expect(await merge(queue)).toBe("queued");
    expect(asked[0]?.body).toEqual({ sha: HEAD, merge_action: "merge_queue", bypass_rules: false });
  });

  it("isn't sent when the branch has a push you haven't seen, or it is no longer open", async () => {
    const pushed = gitHub({ body: pending }, [], [{ ...open, head: { sha: NEXT } }]);
    await expect(pushed.merge(squash)).rejects.toThrow("new push you haven't seen, so #7 wasn't merged");
    const gone = gitHub({ body: pending }, [], [{ ...open, state: "closed", merged: true }]);
    await expect(gone.merge(squash)).rejects.toThrow("#7 is already merged");
    const closed = gitHub({ body: pending }, [], [{ ...open, state: "closed" }]);
    await expect(closed.merge(squash)).rejects.toThrow("#7 is closed, so it wasn't merged");
    expect([...pushed.asked, ...gone.asked, ...closed.asked]).toEqual([]);
  });

  it("names the rule that isn't met, whether GitHub says so at once or on the way", async () => {
    const rule = "At least 1 approving review is required";
    await expect(gitHub({ body: pending }, [failed(rule)]).merge(squash)).rejects.toThrow(`${rule}. #7 wasn't merged.`);
    await expect(gitHub({ status: 400, body: failed(rule) }).merge(squash)).rejects.toThrow(rule);
    await expect(gitHub({ status: 403, body: { message: rule } }).merge(squash)).rejects.toThrow(
      `${rule}. #7 wasn't merged.`,
    );
  });

  it("says GitHub is still at it after some seconds", async () => {
    expect(await gitHub({ body: pending }, [pending]).merge(squash)).toBe("merging");
  });

  it("can then be followed to its end, without being sent again", async () => {
    const slowly = (...then: unknown[]) => [...Array.from({ length: 20 }, () => pending), ...then];
    const done = gitHub({ body: pending }, slowly(merged));
    expect(await done.end({ ...squash, deleteBranch: true })).toBe("merged");
    expect(done.asked.map((a) => a.method)).toEqual(["PUT", "DELETE"]);
    expect(await gitHub({ body: pending }, slowly({ status: "enqueued", details: {} })).end(queue)).toBe("queued");
    const dropped = gitHub({ body: pending }, slowly(DROPPED, { status: "enqueued", details: {} }));
    expect(await dropped.end(queue)).toBe("queued");
    const no = gitHub({ body: pending }, slowly(failed("A required check failed")));
    await expect(no.end(squash)).rejects.toThrow("A required check failed. #7 wasn't merged.");
  });

  it("is given up on after some minutes, saying to check it", async () => {
    const never = gitHub({ body: pending }, [pending]);
    await expect(never.end(squash)).rejects.toThrow("still at it after 10 minutes: #7 is still open. Check it before");
    expect(never.minutes()).toBeLessThan(11);
    expect(never.asked).toHaveLength(1);
  });

  it("isn't sent again when no answer comes: it looks whether it was merged, and says so when it can't tell", async () => {
    const took = gitHub("lost", [], [open, open, { ...open, state: "closed", merged: true }]);
    expect(await took.merge(squash)).toBe("merged");
    const unseen = gitHub({ body: pending }, [NO_LOOK], [open, { ...open, state: "closed", merged: true }]);
    expect(await unseen.merge(squash)).toBe("merged");
    const not = gitHub("lost");
    await expect(not.merge(squash)).rejects.toThrow("#7 is still open. Check it before merging again.");
    expect([took.asked.length, not.asked.length]).toEqual([1, 1]);
  });

  it("says one may be in the queue when no answer tells, since it is open there too", async () => {
    const unseen = gitHub({ body: pending }, [NO_LOOK]);
    await expect(unseen.merge(queue)).rejects.toThrow("#7 may be in the merge queue. Check it before putting it there");
  });

  it("stops looking once GitHub says there were too many, and says so to who holds the next ones back", async () => {
    const limited = expect.objectContaining({ cause: expect.any(RateLimited) });
    const following = gitHub({ body: pending }, [TOO_MANY]);
    await expect(following.merge(squash)).rejects.toEqual(limited);
    // The pull request before it was sent, and one look at how it went.
    expect(following.looks()).toBe(2);
    const lost = gitHub("lost", [], [open, TOO_MANY] as object[]);
    await expect(lost.merge(squash)).rejects.toEqual(limited);
    expect(lost.looks()).toBe(2);
  });

  it("deletes the branch once it is merged, but not one with a push since, nor before it is merged", async () => {
    const ask = { ...squash, deleteBranch: true };
    const done = gitHub({ body: pending }, [merged]);
    expect(await done.merge(ask)).toBe("merged");
    expect(done.asked[1]).toEqual({ method: "DELETE", url: "git/refs/heads/fix/pay" });
    const pushed = gitHub({ body: pending }, [merged], [open], NEXT);
    await expect(pushed.merge(ask)).rejects.toThrow("#7 is merged, but its branch fix/pay is still there");
    const under = gitHub({ body: pending }, [pending]);
    expect(await under.merge(ask)).toBe("merging");
    expect([pushed.asked.length, under.asked.length]).toEqual([1, 1]);
  });
});

it("takes only a merge that names the commit you saw and a way GitHub has", () => {
  expect(gitHubMergeOf({ ...squash, more: 1 })).toEqual(squash);
  expect(gitHubMergeOf(queue)).toEqual(queue);
  for (const wrong of [{ head: "main" }, { way: "octopus" }, { way: undefined }, { deleteBranch: "yes" }])
    expect(() => gitHubMergeOf({ ...squash, ...wrong })).toThrow("A merge on GitHub needs");
  expect(() => gitHubMergeOf({ ...queue, deleteBranch: true })).toThrow("queue");
});
