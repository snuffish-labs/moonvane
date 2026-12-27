import { describe, expect, it } from "vitest";
import { type GitHubMergeAsk, gitHubMergeOf, mergeOnGitHub } from "../src/merge.js";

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

/** GitHub standing in: what it answers the merge, then each look at how that goes, and the pull request as each read finds it. */
function gitHub(taken: Answer, looks: unknown[] = [], reads: object[] = [open], tip = HEAD) {
  const asked: Asked[] = [];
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
    const found = next(url.includes("/merge-async/") ? looks : reads);
    return Response.json(found, { status: found === NO_LOOK ? 404 : 200 });
  }) as unknown as typeof fetch;
  let now = 0;
  const wait = async (ms: number) => {
    now += ms;
  };
  const merge = (ask: GitHubMergeAsk, of: object = pull) =>
    mergeOnGitHub({ ...pull, ...of }, ask, "made-up", get, { wait, now: () => now });
  return { asked, merge };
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

  it("isn't sent again when no answer comes: it looks whether it was merged, and says so when it can't tell", async () => {
    const took = gitHub("lost", [], [open, open, { ...open, state: "closed", merged: true }]);
    expect(await took.merge(squash)).toBe("merged");
    const unseen = gitHub({ body: pending }, [NO_LOOK], [open, { ...open, state: "closed", merged: true }]);
    expect(await unseen.merge(squash)).toBe("merged");
    const not = gitHub("lost");
    await expect(not.merge(squash)).rejects.toThrow("#7 is still open. Check it before merging again.");
    expect([took.asked.length, not.asked.length]).toEqual([1, 1]);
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
