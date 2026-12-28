import type { InboxPull, Reviewer } from "@moonvane/azure-devops/protocol";
import { describe, expect, it } from "vitest";
import { foldOf, leadOf, topicOf } from "../../../src/renderer/pulls/lead.js";
import { byNext } from "../../../src/renderer/pulls/next.js";

const NOW = Date.parse("2026-12-22T12:00:00Z");
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

const vote = (id: string, name: string, v: Reviewer["vote"]): Reviewer => ({ id, name, vote: v, required: false });

const pull = (id: number, over: Partial<InboxPull> = {}): InboxPull => ({
  organization: "contoso",
  project: "Shop",
  repository: "web-shop",
  projectId: "p-shop",
  repositoryId: "r-web-shop",
  id,
  title: "Order history: load more orders as you scroll",
  author: { id: "mikael", name: "Mikael Roos" },
  created: ago(2),
  draft: false,
  source: `feature/${id}`,
  target: "main",
  head: "abc",
  conflicts: false,
  reviewers: [vote("me", "Sam K", 0)],
  stats: { files: 9, added: 312, removed: 48 },
  tags: [],
  about: { description: "", workItems: [], titlesError: null },
  checks: { build: "passed", policies: { passed: 1, required: 1 }, list: [] },
  url: "https://dev.azure.com/contoso",
  me: "me",
  askedAs: "me",
  group: "waiting",
  firstRead: null,
  toWorkThrough: null,
  comments: { open: 0, yours: { answered: 0, all: 0 } },
  ...over,
});
const mine = (id: number, over: Partial<InboxPull> = {}) =>
  pull(id, {
    author: { id: "me", name: "Sam K" },
    group: "yours",
    askedAs: null,
    toWorkThrough: 0,
    reviewers: [vote("elif", "Elif D", 10)],
    ...over,
  });
const lead = (...pulls: InboxPull[]) => leadOf(byNext(pulls, NOW), [], true);

describe("the sentence over the pull requests", () => {
  it("says what to review next, then how many of your own need you", () => {
    expect(
      lead(pull(1, { group: "updated" }), pull(2), mine(3, { conflicts: true }), mine(4, { toWorkThrough: 2 })),
    ).toEqual({ lead: "Review Mikael's order history next.", sub: "Two of your own need you." });
  });

  it("names a merge when nothing of yours is stuck, and else has no more to say", () => {
    expect(lead(pull(1), mine(2)).sub).toBe("One of yours is ready to merge.");
    expect(lead(pull(1)).sub).toBe("");
  });

  it("says how long all the reviews take, or how far Claude is with the first one", () => {
    const signals = { minutes: 6, likelyBugs: 0, testsAdded: true };
    const read = { summary: "", order: [], comments: [], signals, chapters: null, walk: null };
    const done = { firstRead: { state: "read" as const, read } };
    expect(lead(pull(1, done), pull(2, done)).sub).toBe("About 12 min to read.");
    const queued = { firstRead: { state: "queued" as const } };
    const ten = Array.from({ length: 10 }, (_, i) => pull(i + 2, queued));
    expect(lead(pull(1, done), ...ten).sub).toBe("");
    const reading = pull(1, { created: ago(3), firstRead: { state: "reading" } });
    expect(lead(reading).sub).toBe("Claude is reading it now.");
    expect(lead(reading, pull(2, { firstRead: { state: "queued" } })).sub).toBe(
      "Claude is reading it now, and has 1 more in line.",
    );
  });

  it("says how many Claude has read once it reads a later one, of those it can read", () => {
    const signals = { minutes: 6, likelyBugs: 0, testsAdded: true };
    const read = { summary: "", order: [], comments: [], signals, chapters: null, walk: null };
    const at = (id: number, firstRead: InboxPull["firstRead"]) => pull(id, { created: ago(9 - id), firstRead });
    const done = { state: "read" as const, read };
    const [reading, queued] = [{ state: "reading" as const }, { state: "queued" as const }];
    const two = [at(1, done), at(2, reading)];
    expect(lead(...two, at(3, queued), at(4, queued)).sub).toBe("Claude has read 1 of 4 and is reading the next.");
    expect(lead(...two, mine(5, { conflicts: true })).sub).toBe(
      "One of your own needs you. Claude has read 1 of 2 and is reading the next.",
    );
    // One you opened is read before those over it.
    expect(lead(at(1, done), at(2, queued), at(3, reading)).sub).toBe(
      "Claude has read 1 of 3 and is reading the next.",
    );
    // Claude never gets to one whose read failed, nor to one it isn't to read.
    const failed = { state: "failed" as const, error: "no clone" };
    expect(lead(...two, at(3, failed), at(4, null)).sub).toBe("Claude has read 1 of 2 and is reading the next.");
    // It reads one that isn't here, or nothing.
    expect(lead(at(1, done), at(2, queued)).sub).toBe("");
    expect(lead(at(1, done), at(2, failed)).sub).toBe("About 6 min to read.");
  });

  it("turns to your own when nothing waits for your review", () => {
    expect(lead(mine(1, { conflicts: true }), mine(2), mine(3, { draft: true }))).toEqual({
      lead: "One of your three needs you.",
      sub: "Yours has a conflict. One of yours is ready to merge.",
    });
    expect(lead(mine(1, { conflicts: true })).lead).toBe("Yours needs you.");
    expect(lead(mine(1), mine(2))).toEqual({
      lead: "Two of yours are ready to merge.",
      sub: "Nothing waits for your review.",
    });
    // The list shows only your own, so it says what it leaves out.
    const left = byNext([pull(3), pull(4), pull(5)], NOW);
    expect(leadOf(byNext([mine(1)], NOW), left, true).sub).toBe("Three wait for your review.");
  });

  it("says you're done when only others or your drafts are left", () => {
    expect(lead(pull(1, { group: "reviewed", reviewers: [vote("me", "Sam K", 10)] }))).toEqual({
      lead: "You're done. Nothing here needs you.",
      sub: "1 waits for others.",
      done: true,
    });
    expect(lead(mine(1, { draft: true })).sub).toBe("Only your drafts are left.");
  });

  it("doesn't say you're done while the view leaves out what needs you", () => {
    const voted = byNext([pull(1, { group: "reviewed", reviewers: [vote("me", "Sam K", 10)] })], NOW);
    expect(leadOf(voted, byNext([pull(3), mine(4, { conflicts: true })], NOW), true)).toEqual({
      lead: "Nothing here needs you.",
      sub: "One waits for your review. One of your own needs you. 1 waits for others.",
    });
  });

  it("doesn't say you're done while something couldn't be read", () => {
    const voted = byNext([pull(1, { group: "reviewed", reviewers: [vote("me", "Sam K", 10)] })], NOW);
    expect(leadOf(voted, [], false)).toEqual({ lead: "Nothing here needs you.", sub: "1 waits for others." });
  });

  it("says that dependency updates are left, also when something is ready to merge", () => {
    const bot = (id: number) => pull(id, { author: { id: "bot", name: "Renovate" } });
    expect(lead(bot(1), bot(2))).toEqual({
      lead: "You're done. Nothing here needs you.",
      sub: "2 dependency updates are left to review.",
      done: true,
    });
    expect(lead(mine(1), bot(2)).sub).toBe("1 dependency update is left to review.");
  });

  it("takes the topic a title starts with, and only one that reads as a noun", () => {
    expect(topicOf("Order history: load more")).toBe("order history");
    expect(topicOf("API keys: rotate them")).toBe("API keys");
    expect(topicOf("fix(cart): keep it")).toBeNull();
    expect(topicOf("Keep the cart")).toBeNull();
    expect(topicOf("A title that goes on for so long before its colon: x")).toBeNull();
    expect(lead(pull(7, { title: "Keep the cart" })).lead).toBe("Review Mikael's !7 next.");
  });
});

describe("a folded group's line", () => {
  it("says which updates go in one go, and how many failed", () => {
    const bot = (id: number, over: Partial<InboxPull> = {}) =>
      pull(id, { author: { id: "bot", name: "Renovate" }, ...over });
    const list = [{ id: "ci", name: "CI", state: "failed" as const, about: "build" as const, blocking: true }];
    const failed: Partial<InboxPull> = {
      checks: { build: "failed", policies: { passed: 0, required: 1 }, list },
    };
    const fold = (...pulls: InboxPull[]) => foldOf("deps", byNext(pulls, NOW), NOW);
    expect(fold(bot(1), bot(2))).toEqual({
      title: "2 dependency updates",
      note: "All passed and can be reviewed in one go",
    });
    expect(fold(bot(1), bot(2), bot(3, failed)).note).toBe(
      "2 passed and can be reviewed in one go, 1 failed its build",
    );
    expect(fold(bot(1)).note).toBe("Each stands by itself");
  });

  it("names your oldest among those that wait for others, or the oldest draft", () => {
    const entries = byNext([pull(1), mine(2, { created: ago(3) }), mine(3, { created: ago(9) })], NOW);
    expect(foldOf("others", entries, NOW)).toEqual({
      title: "3 waiting for others",
      note: "Your oldest, !3, was opened 9d ago",
    });
    expect(foldOf("others", entries.slice(0, 1), NOW).note).toBe("None of them is yours");
    expect(foldOf("drafts", byNext([mine(1, { created: ago(0) })], NOW), NOW).note).toBe("The oldest was just opened");
    expect(foldOf("drafts", entries, NOW)).toEqual({
      title: "3 drafts of yours",
      note: "The oldest was opened 9d ago",
    });
  });
});
