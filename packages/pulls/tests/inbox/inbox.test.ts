import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { groupPulls, keepVote, pullKeyOf, readSeen, reviewedHead, writeSeen } from "../../src/inbox/inbox.js";
import type { SyncedPull, Vote } from "../../src/protocol.js";

const pull = (id: number, extra: Partial<SyncedPull> = {}): SyncedPull => ({
  organization: "shop",
  me: "me",
  askedAs: "me",
  project: "Payments",
  projectId: "p1",
  repository: "web",
  repositoryId: "r1",
  id,
  title: `PR ${id}`,
  author: { id: "ana", name: "Ana" },
  created: "2026-12-16T09:00:00Z",
  draft: false,
  source: "feature",
  target: "main",
  head: "c1",
  conflicts: false,
  reviewers: [{ id: "me", name: "Sam", vote: 0, required: true }],
  stats: { files: 1, added: 1, removed: 0 },
  comments: { open: 0, yours: { answered: 0, all: 0 } },
  tags: [],
  about: { description: "", workItems: [], titlesError: null },
  checks: { build: "none", policies: { passed: 0, required: 0 }, list: [] },
  url: "https://dev.azure.com/shop/Payments/_git/web/pullrequest/1",
  ...extra,
});
const voted = (vote: Vote) => [{ id: "me", name: "Sam", vote, required: true }];
const KEY = "shop/Payments/web/3";

describe("the inbox's groups", () => {
  it("puts yours, the ones waiting on your vote, and the ones you voted on apart", () => {
    const { pulls } = groupPulls(
      [pull(1, { author: { id: "me", name: "Sam" } }), pull(2), pull(3, { reviewers: voted(10) })],
      {},
      [],
    );
    expect(pulls.map((p) => p.group)).toEqual(["yours", "waiting", "reviewed"]);
  });

  it("knows you in each pull request by your id in its organization", () => {
    const guest = {
      me: "guest-7",
      askedAs: "guest-7",
      reviewers: [{ id: "guest-7", name: "Sam", vote: 10 as const, required: false }],
    };
    const { pulls } = groupPulls(
      [pull(1, { ...guest, author: { id: "guest-7", name: "Sam" } }), pull(2, guest)],
      {},
      [],
    );
    expect(pulls.map((p) => p.group)).toEqual(["yours", "reviewed"]);
  });

  it("counts the team's vote for a PR that asks only your team", () => {
    const team = (vote: Vote) => ({
      askedAs: "t-web",
      reviewers: [{ id: "t-web", name: "Web", vote, required: true }],
    });
    const { pulls } = groupPulls([pull(1, team(0)), pull(2, team(10))], {}, []);
    expect(pulls.map((p) => p.group)).toEqual(["waiting", "reviewed"]);
  });

  it("marks one updated once its branch moves after your vote, also when that push resets the vote", () => {
    const first = groupPulls([pull(3, { reviewers: voted(-5) })], {}, []);
    expect(first.seen).toEqual({ [KEY]: { vote: -5, head: "c1" } });
    const pushed = groupPulls([pull(3, { reviewers: voted(-5), head: "c2" })], first.seen, []);
    expect(pushed.pulls[0]?.group).toBe("updated");
    expect(pushed.seen).toEqual(first.seen);
    const reset = groupPulls([pull(3, { head: "c2" })], first.seen, []);
    expect(reset.pulls[0]?.group).toBe("updated");
    expect(reviewedHead(reset.seen, pull(3))).toBe("c1");
    expect(groupPulls([pull(3, { head: "c2" })], reset.seen, []).pulls[0]?.group).toBe("updated");
  });

  it("takes the push a vote it hasn't seen was on from the pull request's history", () => {
    const late = { head: "c2", votedOn: "c1" };
    const cast = groupPulls([pull(3, { ...late, reviewers: voted(10) })], {}, []);
    expect(cast.pulls[0]?.group).toBe("updated");
    expect(cast.seen).toEqual({ [KEY]: { vote: 10, head: "c1" } });
    const changed = groupPulls([pull(3, { ...late, reviewers: voted(-5) })], { [KEY]: { vote: 10, head: "c0" } }, []);
    expect(changed.seen).toEqual({ [KEY]: { vote: -5, head: "c1" } });
    // Cast and reset between two syncs.
    expect(groupPulls([pull(3, late)], {}, []).pulls[0]?.group).toBe("updated");
  });

  it("has nothing new when you voted again after the push, wherever you did", () => {
    const again = pull(3, { reviewers: voted(10), head: "c2" });
    const here = groupPulls([{ ...again, votedOn: "c1" }], { [KEY]: { vote: 10, head: "c2" } }, []);
    const there = groupPulls([{ ...again, votedOn: "c2" }], { [KEY]: { vote: 10, head: "c1" } }, []);
    expect([here.pulls[0]?.group, there.pulls[0]?.group]).toEqual(["reviewed", "reviewed"]);
    expect(there.seen).toEqual({ [KEY]: { vote: 10, head: "c2" } });
  });

  it("puts one back to waiting when you took your vote back, or it was reset with nothing pushed", () => {
    const seen = { [KEY]: { vote: 10, head: "c1" } };
    const back = groupPulls([pull(3, { head: "c2", votedOn: null })], seen, []);
    expect(back.pulls[0]?.group).toBe("waiting");
    expect(back.seen).toEqual({});
    expect(groupPulls([pull(3, { votedOn: "c1" })], seen, []).pulls[0]?.group).toBe("waiting");
  });

  it("puts one that asks only your team back to waiting when the team's vote is gone", () => {
    const team = { askedAs: "team", head: "c2" };
    const seen = { [KEY]: { vote: 10, head: "c1" } };
    const reset = groupPulls([pull(3, team)], seen, []);
    expect(reset.pulls[0]?.group).toBe("waiting");
    expect(reset.seen).toEqual({});
    // You voted yourself, so the push is news since your review.
    expect(groupPulls([pull(3, { ...team, votedOn: "c1" })], {}, []).pulls[0]?.group).toBe("updated");
  });

  it("takes the push from the history when you voted here before the pull request had a head", () => {
    const seen = { [KEY]: { vote: 10, head: null } };
    const pushed = groupPulls([pull(3, { reviewers: voted(10), head: "c2", votedOn: "c1" })], seen, []);
    expect(pushed.pulls[0]?.group).toBe("updated");
  });

  it("looks again at the next sync when the history of a new vote couldn't be read", () => {
    const failed = groupPulls([pull(3, { reviewers: voted(10), head: "c2", votedOn: { error: "503" } })], {}, []);
    expect(failed.pulls[0]?.group).toBe("reviewed");
    expect(failed.seen).toEqual({});
  });

  it("takes a changed vote as a new review of the head as it is then", () => {
    const seen = { [KEY]: { vote: -5, head: "c1" } };
    const again = groupPulls([pull(3, { reviewers: voted(10), head: "c2" })], seen, []);
    expect(again.pulls[0]?.group).toBe("reviewed");
    expect(again.seen).toEqual({ [KEY]: { vote: 10, head: "c2" } });
  });

  it("keeps what it knew of an organization that failed this sync", () => {
    const seen = { [KEY]: { vote: -5, head: "c1" }, "infra/Ops/api/9": { vote: 10, head: "a" } };
    expect(groupPulls([], seen, ["shop"]).seen).toEqual({ [KEY]: { vote: -5, head: "c1" } });
  });

  it("treats a head Azure DevOps hasn't sent as no change", () => {
    const seen = { [KEY]: { vote: 10, head: "c1" } };
    expect(groupPulls([pull(3, { reviewers: voted(10), head: null })], seen, []).pulls[0]?.group).toBe("reviewed");
  });
});

describe("pull-reviews.json", () => {
  const file = () => join(mkdtempSync(join(tmpdir(), "kd-seen-")), "pull-reviews.json");

  it("is empty until written, then reads back", async () => {
    const f = file();
    expect(await readSeen(f)).toEqual({});
    await writeSeen(f, { [KEY]: { vote: 10, head: null } });
    expect(await readSeen(f)).toEqual({ [KEY]: { vote: 10, head: null } });
  });

  it("keeps the head a vote cast here was on, beside your other votes", async () => {
    const f = file();
    await writeSeen(f, { [KEY]: { vote: 10, head: "c9" } });
    await keepVote(f, pull(4), -5);
    const seen = await readSeen(f);
    expect(seen).toEqual({ [KEY]: { vote: 10, head: "c9" }, "shop/Payments/web/4": { vote: -5, head: "c1" } });
    expect([reviewedHead(seen, pull(4)), reviewedHead(seen, pull(5))]).toEqual(["c1", null]);
  });

  it("quarantines truncated or wrong-shape JSON and returns an empty map", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      for (const bad of ['{"a":', "[]", '{"a":"c1"}']) {
        const f = file();
        writeFileSync(f, bad);
        expect(await readSeen(f)).toEqual({});
        expect(existsSync(f)).toBe(false);
        expect(readFileSync(`${f}.corrupt`, "utf8")).toBe(bad);
      }
      expect(warn).toHaveBeenCalledTimes(3);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("a pull request's key from the window", () => {
  it("keeps only the organization, repository and id", () => {
    expect(pullKeyOf({ organization: "shop", repositoryId: "r1", id: 3, range: null })).toEqual({
      organization: "shop",
      repositoryId: "r1",
      id: 3,
    });
  });

  it("refuses one that doesn't name a pull request", () => {
    for (const value of [null, "shop/r1/3", { organization: "shop", repositoryId: "r1", id: "3" }])
      expect(() => pullKeyOf(value)).toThrow("A pull request is named by its organization, repository and id");
  });
});
