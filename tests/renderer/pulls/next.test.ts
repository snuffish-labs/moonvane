import type { InboxPull, Reviewer, Vote } from "@moonvane/azure-devops/protocol";
import { describe, expect, it } from "vitest";
import { byNext } from "../../../src/renderer/pulls/next.js";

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

describe("what to review next", () => {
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
