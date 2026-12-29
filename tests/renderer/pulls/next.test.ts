import type { InboxPull, Reviewer, Vote } from "@moonvane/azure-devops/protocol";
import { describe, expect, it } from "vitest";
import { byNext, standingOf, together } from "../../../src/renderer/pulls/next.js";

const NOW = Date.parse("2026-12-16T12:00:00Z");
const DAY = 86_400_000;
const ago = (ms: number) => new Date(NOW - ms).toISOString();

const vote = (name: string, vote: Vote): Reviewer => ({
  id: name === "You" ? "me" : name,
  name,
  vote,
  required: false,
});
type State = "passed" | "failed" | "running";
/** A build that must pass, and other policies: "Votes" is the one on reviewers. */
const checks = (build: State | "none", others: Record<string, State> = {}, blocking = true) => {
  const about = (name: string) => (name === "Votes" ? ("votes" as const) : ("other" as const));
  const list = [
    ...(build === "none" ? [] : [{ id: "CI", name: "CI", about: "build" as const, state: build, blocking }]),
    ...Object.entries(others).map(([name, state]) => ({ id: name, name, about: about(name), state, blocking: true })),
  ];
  return {
    build,
    policies: { passed: list.filter((p) => p.state === "passed").length, required: list.length },
    list,
  };
};

const pull = (id: number, group: InboxPull["group"], over: Partial<InboxPull> = {}): InboxPull => ({
  organization: "contoso",
  project: "Shop",
  projectId: "p",
  repository: "web",
  repositoryId: "r",
  id,
  title: `Change ${id}`,
  author: group === "yours" ? { id: "me", name: "Sam K" } : { id: "mikael", name: "Mikael R" },
  created: ago(2 * DAY),
  draft: false,
  source: `feature/${id}`,
  target: "main",
  head: "abc",
  conflicts: false,
  comments: { open: 0, yours: { answered: 0, all: 0 } },
  reviewers: group === "yours" ? [vote("Jonas B", 0)] : [vote("You", 0), vote("Jonas B", 0)],
  stats: { files: 1, added: 1, removed: 0 },
  tags: [],
  about: { description: "", workItems: [], titlesError: null },
  checks: checks("passed"),
  url: "https://dev.azure.com/contoso",
  me: "me",
  askedAs: group === "yours" ? null : "me",
  group,
  firstRead: null,
  toWorkThrough: group === "yours" ? 0 : null,
  ...over,
});

/** Each pull request as "id group: reason", in order. */
const said = (...pulls: InboxPull[]) =>
  byNext(pulls, NOW).map((e) => `${e.pull.id} ${e.group}: ${e.reason?.text ?? "-"}`);

describe("your own in GitHub's merge queue", () => {
  type Queue = NonNullable<InboxPull["merging"]>["queue"];
  const inQueue = (id: number, queue: Queue, over: Partial<InboxPull> = {}) =>
    pull(id, "yours", {
      ...{ host: "github", repositoryId: "501", reviewers: [vote("Jonas B", 10)] },
      merging: { ways: ["squash"], first: "squash", deletesBranch: true, queue },
      ...over,
    });

  it("waits for its turn, needs you when it is thrown out, and is ready when it was never there", () => {
    expect(
      said(
        inQueue(1, { state: "in", place: 2 }),
        inQueue(2, { state: "in", place: null }),
        inQueue(3, { state: "thrown", why: "checks failed" }),
        inQueue(4, { state: "out" }),
      ),
    ).toEqual([
      "3 stuck: Thrown out of the queue, checks failed",
      "4 ready: Approved, build passed",
      "1 others: In the merge queue, 2nd in line",
      "2 others: In the merge queue",
    ]);
  });

  it("says what keeps it from going back, when something does", () => {
    const thrown = { state: "thrown", why: "merge conflict" } as const;
    expect(said(inQueue(1, thrown, { conflicts: true }), inQueue(2, thrown, { toWorkThrough: 1 }))).toEqual([
      "1 stuck: Conflicts with main",
      "2 stuck: 1 comment to answer",
    ]);
  });
});

describe("your own where you can't merge", () => {
  const merging = { ways: ["squash" as const], first: "squash" as const, deletesBranch: true, queue: null };
  const readOnly = (id: number, over: Partial<InboxPull> = {}) =>
    pull(id, "yours", {
      ...{ host: "github", repositoryId: "501", reviewers: [vote("Jonas B", 10)] },
      merging: { ...merging, cannot: true },
      ...over,
    });

  it("waits for others once it is ready, but is yours while something is left to do", () => {
    expect(
      said(
        readOnly(1),
        readOnly(2, { reviewers: [] }),
        readOnly(3, { conflicts: true }),
        readOnly(4, { late: { error: "HTTP 500" } }),
        readOnly(5, { merging: { ...merging, cannot: true, queue: { state: "thrown", why: "checks failed" } } }),
      ),
    ).toEqual([
      "3 stuck: Conflicts with main",
      "5 stuck: Thrown out of the queue, checks failed",
      "1 others: Approved, waits for someone who can merge",
      "2 others: Needs no review, waits for someone who can merge",
      "4 others: Approved, waits for someone who can merge",
    ]);
  });
});

describe("what to review next", () => {
  it("says how many of your comments a push answered", () => {
    const pushed = (id: number, comments: InboxPull["comments"], over: Partial<InboxPull> = {}) =>
      pull(id, "updated", { created: ago(id * DAY), comments, ...over });
    const answered = (n: number) => ({ open: 1, yours: { answered: n, all: 4 } });
    const team = { askedAs: "web", reviewers: [vote("web", -5)] };
    expect(
      said(
        pushed(9, answered(3)),
        pushed(8, answered(3), { viewed: { seen: 2, files: 5 } }),
        pushed(7, answered(0)),
        pushed(6, { error: "HTTP 500" }),
        pushed(5, { open: 0, yours: { answered: 1, all: 1 } }),
        pushed(4, answered(3), team),
      ),
    ).toEqual([
      "9 review: 3 of your 4 comments answered",
      "8 review: 3 of 4 answered, 2 of 5 read",
      "7 review: New push since your review",
      "6 review: New push since your review",
      "5 review: Your comment is answered",
      "4 review: 3 of your 4 comments answered",
    ]);
  });

  it("takes a new push first, then where only your vote is missing, then the longest wait, then what asks your team", () => {
    const team = { askedAs: "web", reviewers: [vote("web", 0), vote("Jonas B", 5)] };
    expect(
      said(
        pull(1, "waiting", { ...team, created: ago(30 * DAY) }),
        pull(2, "waiting", { created: ago(3 * DAY) }),
        pull(3, "waiting", { created: ago(9 * DAY) }),
        pull(4, "waiting", { created: ago(DAY / 12), reviewers: [vote("You", 0), vote("Jonas B", 5)] }),
        pull(5, "updated", { created: ago(DAY / 12), reviewers: [vote("You", -5)] }),
      ),
    ).toEqual([
      "5 review: New push since your review",
      "4 review: Only your vote is missing",
      "3 review: Waited 9 days",
      "2 review: Waited 3 days",
      "1 review: Asks your team",
    ]);
  });

  it("breaks a tie by the oldest, then the lowest number, whatever order they came in", () => {
    const created = ago(4 * DAY);
    const all = [
      pull(9, "updated", { created }),
      pull(7, "updated", { created }),
      pull(8, "updated", { created: ago(5 * DAY) }),
    ];
    const order = (pulls: InboxPull[]) => byNext(pulls, NOW).map((e) => e.pull.id);
    expect(order(all)).toEqual([8, 7, 9]);
    expect(order(all.toReversed())).toEqual([8, 7, 9]);
  });

  it("says how long one has waited in hours and days", () => {
    const wait = (ms: number) => said(pull(1, "waiting", { created: ago(ms) }))[0];
    expect(wait(DAY / 48)).toBe("1 review: Just opened");
    expect(wait(DAY / 24)).toBe("1 review: Waited 1 hour");
    expect(wait(DAY - 1)).toBe("1 review: Waited 23 hours");
    expect(wait(DAY)).toBe("1 review: Waited 1 day");
  });

  it("doesn't say only your vote is missing when you are the only reviewer, or another vote is against", () => {
    expect(said(pull(1, "waiting", { reviewers: [vote("You", 0)] }))).toEqual(["1 review: Waited 2 days"]);
    expect(said(pull(1, "waiting", { reviewers: [vote("You", 0), vote("Jonas B", -5)] }))).toEqual([
      "1 review: Waited 2 days",
    ]);
  });

  it("leaves a draft and a failed build to their author, and says so", () => {
    expect(
      said(
        pull(1, "waiting", { checks: checks("failed"), author: { id: "l", name: "Lind, Anna" } }),
        pull(2, "waiting", { draft: true }),
        pull(3, "updated", { checks: { error: "503" } }),
      ),
    ).toEqual([
      "3 review: New push since your review",
      "1 others: Build failed, Anna fixes it",
      "2 others: Still a draft, Mikael works on it",
    ]);
  });

  it("still has you review one whose optional build failed", () => {
    expect(said(pull(1, "waiting", { checks: checks("failed", {}, false) }))).toEqual(["1 review: Waited 2 days"]);
  });

  it("puts a push to one that asked your team with what asks your team, and doesn't call it your review", () => {
    const team = { askedAs: "web", reviewers: [vote("web", 10)] };
    expect(said(pull(1, "updated", team), pull(2, "waiting"))).toEqual([
      "2 review: Waited 2 days",
      "1 review: New push since your team's review",
    ]);
  });

  it("waits for no vote from the author or from someone who declined", () => {
    const author: Reviewer = { ...vote("Mikael R", 0), id: "mikael" };
    const declined: Reviewer = { ...vote("Sara K", 0), declined: true };
    const others = [vote("Jonas B", 10), author, declined];
    expect(said(pull(1, "waiting", { reviewers: [vote("You", 0), ...others] }))).toEqual([
      "1 review: Only your vote is missing",
    ]);
    expect(said(pull(1, "reviewed", { reviewers: [vote("You", 10), ...others] }))).toEqual(["1 others: You approved"]);
  });

  it("says how many comments of yours its author has to answer after your vote", () => {
    const left = (answered: number, vote_: Vote = -5) =>
      said(
        pull(1, "reviewed", {
          reviewers: [vote("You", vote_)],
          comments: { open: 2, yours: { answered, all: 2 } },
        }),
      );
    expect(left(0)).toEqual(["1 others: Mikael has 2 comments from you"]);
    expect(left(1)).toEqual(["1 others: Mikael has 1 comment from you"]);
    expect(left(2)).toEqual(["1 others: Waits for Mikael after your review"]);
    // Once you approved, the comments don't hold it.
    expect(left(0, 5)).toEqual(["1 others: You approved"]);
  });

  it("says who a pull request waits for after your vote", () => {
    const voted = (...reviewers: Reviewer[]) => said(pull(1, "reviewed", { reviewers }))[0]?.replace("1 others: ", "");
    expect(voted(vote("You", -5), vote("Jonas B", 0))).toBe("Waits for Mikael after your review");
    expect(voted(vote("You", 10), vote("Jonas B", 0))).toBe("You approved, Jonas is left");
    expect(voted(vote("You", 10), vote("[Shop]\\Web Team", 0))).toBe("You approved, Web Team is left");
    expect(voted(vote("You", 5), vote("Jonas B", 0), vote("Sara K", 0))).toBe("You approved, 2 votes are left");
    expect(voted(vote("You", 10), vote("Jonas B", -10))).toBe("You approved, waits for Mikael");
    expect(voted(vote("You", 10))).toBe("You approved");
    expect(said(pull(1, "reviewed", { askedAs: "web", reviewers: [vote("web", 10)] }))).toEqual([
      "1 others: Your team approved",
    ]);
  });
});

describe("what your own need", () => {
  const ok = [vote("Jonas B", 10)];

  it("puts the hardest stop first: a conflict, a failed build, comments, a vote against, a policy, nobody asked", () => {
    expect(
      said(
        pull(1, "yours", { reviewers: [vote("You", 10)] }),
        pull(7, "yours", { checks: checks("passed", { "Work item linking": "failed" }) }),
        pull(2, "yours", { reviewers: [vote("Elif D", -5), vote("You", -5)] }),
        pull(3, "yours", { reviewers: [vote("Elif D", -10)], created: ago(DAY) }),
        pull(4, "yours", { toWorkThrough: 1 }),
        pull(5, "yours", { checks: checks("failed"), toWorkThrough: 2 }),
        pull(6, "yours", { conflicts: true, target: "develop", checks: checks("failed") }),
      ),
    ).toEqual([
      "6 stuck: Conflicts with develop",
      "5 stuck: Build failed",
      "4 stuck: 1 comment to answer",
      "2 stuck: Elif waits for you",
      "3 stuck: Elif rejected it",
      "7 stuck: Work item linking fails",
      "1 stuck: No reviewers yet",
    ]);
  });

  it("calls one ready only when everything that is asked is known to pass", () => {
    const one = (over: Partial<InboxPull>) => said(pull(1, "yours", { reviewers: ok, ...over }))[0];
    expect(one({})).toBe("1 ready: Approved, build passed");
    expect(one({ checks: checks("none") })).toBe("1 ready: Approved");
    expect(one({ conflicts: null })).toBe("1 others: Approved, not checked for conflicts yet");
    expect(one({ checks: { error: "503" } })).toBe("1 others: Approved, but the checks couldn't be read");
    expect(one({ toWorkThrough: null })).toBe("1 others: Approved, comments not read yet");
    expect(one({ checks: checks("running") })).toBe("1 others: Approved, the build is running");
    expect(one({ checks: checks("passed", { Security: "running" }) })).toBe("1 others: Approved, waits for Security");
    // An optional build neither stops it nor holds it back.
    expect(one({ checks: checks("failed", {}, false) })).toBe("1 ready: Approved");
  });

  it("names whose vote is missing, and only while one is", () => {
    const one = (reviewers: Reviewer[], over: Partial<InboxPull> = {}) =>
      said(pull(1, "yours", { reviewers, ...over }))[0];
    const votes = (state: State, build: State = "passed") => ({ checks: checks(build, { Votes: state }) });
    expect(one([vote("Jonas B", 0)])).toBe("1 others: Jonas hasn't voted");
    expect(one([vote("Sara K", 0), vote("Jonas B", 0)])).toBe("1 others: Sara and Jonas haven't voted");
    expect(one([vote("A", 0), vote("B", 0), vote("C", 0)])).toBe("1 others: 3 haven't voted");
    // Your own vote on it counts for nothing.
    expect(one([vote("You", 0), vote("Jonas B", 0)])).toBe("1 others: Jonas hasn't voted");
    const mixed = [vote("Sara K", 10), vote("Jonas B", 0)];
    expect(one(mixed)).toBe("1 others: Jonas hasn't voted");
    expect(one(mixed, votes("failed"))).toBe("1 others: Jonas hasn't voted");
    expect(one(mixed, votes("passed"))).toBe("1 ready: Approved, build passed");
    expect(one(mixed, votes("passed", "running"))).toBe("1 others: Approved, the build is running");
    expect(one([vote("Sara K", 10), { ...vote("Jonas B", 0), required: true }], votes("passed"))).toBe(
      "1 others: Jonas hasn't voted",
    );
    expect(one([vote("Sara K", 10)], votes("failed"))).toBe("1 stuck: Needs one more reviewer");
    expect(one([vote("Sara K", 10), { ...vote("Jonas B", 0), declined: true }])).toBe(
      "1 ready: Approved, build passed",
    );
  });

  it("keeps your drafts last, with a reason only when something is wrong", () => {
    expect(
      said(
        pull(1, "yours", { draft: true }),
        pull(2, "yours", { draft: true, conflicts: true, created: ago(DAY) }),
        pull(3, "reviewed", { reviewers: [vote("You", 10)] }),
        pull(4, "yours", { created: ago(DAY) }),
      ),
    ).toEqual([
      "4 others: Jonas hasn't voted",
      "3 others: You approved",
      "1 drafts: -",
      "2 drafts: Conflicts with main",
    ]);
  });
});

it("says how far you are in one you have started, and stays in its place", () => {
  const viewed = { seen: 6, files: 21 };
  expect(said(pull(1, "updated", { viewed }))).toEqual(["1 review: New push, 6 of 21 read"]);
  const last = [vote("You", 0), vote("Jonas", 10)];
  expect(said(pull(1, "waiting", { viewed, reviewers: last }))).toEqual(["1 review: Your vote is left, 6 of 21 read"]);
});

describe("one that builds on another", () => {
  const base = (over: Partial<InboxPull> = {}) => pull(1, "waiting", { created: ago(DAY), ...over });
  const on = { target: "feature/1" };

  it("stands under it, also when it is older, and each says what the other is", () => {
    expect(said(pull(2, "waiting", { ...on, created: ago(5 * DAY) }), pull(3, "waiting"), base())).toEqual([
      "3 review: Waited 2 days",
      "1 review: Waited 1 day, 1 more builds on it",
      "2 review: Review !1 first",
    ]);
  });

  it("keeps saying how far you are, and that it was pushed to since your review", () => {
    const viewed = { seen: 6, files: 21 };
    expect(said(base({ viewed }), pull(2, "updated", on), pull(4, "waiting", on))).toEqual([
      "1 review: Waited 1 day, 6 of 21 read",
      "2 review: New push since your review",
      "4 review: Review !1 first",
    ]);
  });

  it("says so too when your team was asked, or it wasn't pushed to", () => {
    const viewed = { seen: 6, files: 21 };
    const last = said(base(), pull(2, "updated", { ...on, askedAs: "web", reviewers: [vote("web", 5)] }));
    expect(last[1]).toMatch(/^2 review: New push since/);
    expect(said(base(), pull(2, "waiting", { ...on, viewed }))[1]).toBe("2 review: Waited 2 days, 6 of 21 read");
  });

  it("stands by itself once the other isn't yours to review", () => {
    const voted = pull(1, "reviewed", { reviewers: [vote("You", 10)] });
    expect(said(voted, pull(2, "waiting", on))).toEqual(["2 review: Waited 2 days", "1 others: You approved"]);
  });

  it("isn't ready to merge while it would go into the other one's branch", () => {
    const approved = { reviewers: [vote("Jonas B", 10)] };
    expect(said(pull(1, "yours", approved), pull(2, "yours", { ...approved, ...on }))).toEqual([
      "1 ready: Approved, build passed",
      "2 others: Builds on !1",
    ]);
    expect(said(pull(1, "yours"), pull(2, "yours", { ...on, conflicts: true }))[0]).toBe(
      "2 stuck: Conflicts with feature/1",
    );
    const short = { reviewers: [vote("Jonas B", 10)], checks: checks("passed", { Votes: "running" }) };
    expect(said(pull(1, "yours"), pull(2, "yours", { ...on, ...short }))[0]).toBe("2 stuck: Needs one more reviewer");
  });
});

describe("dependency updates", () => {
  const bot = (id: number, over: Partial<InboxPull> = {}) =>
    pull(id, "waiting", { author: { id: "bot", name: "Renovate" }, reviewers: [vote("You", 0)], ...over });

  it("have a group of their own, those that passed first and the others with what is wrong", () => {
    expect(
      said(
        bot(1, { checks: checks("failed") }),
        bot(2, { checks: checks("running") }),
        bot(3, { checks: checks("none") }),
        bot(4, { conflicts: true }),
        bot(5, { checks: checks("passed", { Licences: "failed" }) }),
        bot(6),
        bot(7, { checks: checks("passed", { Votes: "running" }) }),
        pull(8, "waiting"),
        bot(9, { conflicts: null }),
      ),
    ).toEqual([
      "8 review: Waited 2 days",
      "6 deps: -",
      "7 deps: -",
      "2 deps: CI isn't done",
      "3 deps: No build says it works",
      "5 deps: Licences fails",
      "9 deps: Not checked for conflicts yet",
      "1 deps: Build failed",
      "4 deps: Conflicts with main",
    ]);
  });

  it("are known by the bot's name, or by its branch when a pipeline's account opened them", () => {
    const by = (name: string, source = "x") => said(bot(1, { author: { id: "b", name }, source }))[0]?.slice(2, 6);
    expect(by("dependabot[bot]")).toBe("deps");
    expect(by("Shop Build Service (contoso)", "renovate/zod-4.x")).toBe("deps");
    expect(by("Shop Build Service (contoso)", "fix/renovate")).toBe("revi");
  });

  it("say when you have been there before, and still go with the others", () => {
    const pulls = [bot(1, { group: "updated" }), bot(2, { viewed: { seen: 3, files: 5 } }), bot(3)];
    expect(said(...pulls)).toEqual(["1 deps: New push since your review", "2 deps: 3 of 5 read", "3 deps: -"]);
    expect(together(byNext(pulls, NOW))).toHaveLength(3);
  });

  it("stand by whether they passed, not under what they build on", () => {
    const entries = byNext([bot(1), bot(2, { target: "feature/1", checks: checks("failed") }), bot(3)], NOW);
    expect(entries.map((e) => [e.pull.id, e.on])).toEqual([
      [1, null],
      [3, null],
      [2, null],
    ]);
  });

  it("wait for others once you have voted, or while the bot has it as a draft", () => {
    expect(said(bot(1, { group: "reviewed", reviewers: [vote("You", 10)] }), bot(2, { draft: true }))).toEqual([
      "1 others: You approved",
      "2 others: Still a draft, Renovate works on it",
    ]);
  });

  it("go in one go only when they passed and there are two or more", () => {
    const go = (...pulls: InboxPull[]) => together(byNext(pulls, NOW)).map((p) => p.id);
    expect(go(bot(1), bot(2, { checks: checks("failed") }), bot(3))).toEqual([1, 3]);
    expect(go(bot(1), bot(2, { checks: checks("failed") }))).toEqual([]);
  });
});

it("keeps the order when Claude's reads come in, whatever they found", () => {
  const read = (likelyBugs: number) => ({
    summary: "",
    order: [],
    comments: [],
    signals: { minutes: 5, likelyBugs, testsAdded: false },
    chapters: null,
    walk: null,
  });
  const before = [1, 2, 3].map((id) => pull(id, "waiting", { created: ago(id * DAY) }));
  const after = before.map((p, i) => ({ ...p, firstRead: { state: "read" as const, read: read(2 - i) } }));
  expect(byNext(after, NOW).map((e) => e.pull.id)).toEqual(byNext(before, NOW).map((e) => e.pull.id));
});

it("orders none, and sixty the same way whatever order they came in", () => {
  expect(byNext([], NOW)).toEqual([]);
  const groups = ["waiting", "updated", "reviewed", "yours"] as const;
  const sixty = Array.from({ length: 60 }, (_, i) =>
    pull(i, groups[i % 4] ?? "yours", { created: ago((i % 7) * DAY), conflicts: i % 3 === 0 }),
  );
  const ids = (pulls: InboxPull[]) => byNext(pulls, NOW).map((e) => e.pull.id);
  expect(ids(sixty)).toHaveLength(60);
  expect(ids(sixty.toReversed())).toEqual(ids(sixty));
});

describe("how your own pull request is doing", () => {
  const doing = (over: Partial<InboxPull>, ...others: InboxPull[]) => {
    const p = pull(1, "yours", over);
    const { build, last } = standingOf(p, [p, ...others]);
    return `${build} | ${last && `${last.text} (${last.state})`}`;
  };
  const approved = { reviewers: [vote("Jonas B", 10)] };

  it("says the build once, and what is left to do after it", () => {
    expect(doing({ draft: true, reviewers: [], checks: checks("running") })).toBe("running | null");
    expect(doing({ draft: true, reviewers: [], checks: checks("failed") })).toBe("failed | null");
    expect(doing({ reviewers: [], checks: checks("failed") })).toBe("failed | No reviewers yet (waiting)");
    expect(doing({ checks: checks("failed"), toWorkThrough: 2 })).toBe("failed | 2 comments to answer (waiting)");
    expect(doing({ ...approved, checks: checks("running") })).toBe("running | Approved (null)");
  });

  it("says when it is yours to act on, ready, or waits for others", () => {
    expect(doing({ toWorkThrough: 1 })).toBe("passed | 1 comment to answer (waiting)");
    expect(doing({ draft: true, toWorkThrough: 1 })).toBe("passed | 1 comment to answer (waiting)");
    expect(doing({ conflicts: true })).toBe("passed | Conflicts with main (error)");
    expect(doing({})).toBe("passed | Jonas hasn't voted (null)");
    expect(doing(approved)).toBe("passed | Approved, ready to merge (done)");
    expect(doing({ ...approved, checks: checks("none") })).toBe("null | Approved, ready to merge (done)");
    expect(doing({ ...approved, target: "feature/2" }, pull(2, "yours"))).toBe("passed | Builds on !2 (null)");
  });

  it("claims nothing of checks it couldn't read", () => {
    expect(doing({ ...approved, checks: { error: "503" } })).toBe(
      "null | Approved, but the checks couldn't be read (null)",
    );
  });
});
