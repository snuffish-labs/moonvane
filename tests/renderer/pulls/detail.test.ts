import type { InboxPull, Reviewer } from "@moonvane/azure-devops/protocol";
import { describe, expect, it } from "vitest";
import {
  branchLine,
  newsOf,
  policyLines,
  readLine,
  saysOf,
  standingOf,
  toReadOf,
  votesOf,
  yourComments,
} from "../../../src/renderer/pulls/detail.js";
import { byNext } from "../../../src/renderer/pulls/next.js";

const NOW = Date.parse("2026-12-22T12:00:00Z");
type Check = Exclude<InboxPull["checks"], { error: string }>["list"][number];
const vote = (id: string, name: string, v: Reviewer["vote"]): Reviewer => ({ id, name, vote: v, required: false });
const about = (description: string) => ({ description, workItems: [], titlesError: null });
const check = (name: string, over: Partial<Check> = {}): Check => ({
  id: name,
  name,
  about: "build",
  state: "passed",
  blocking: true,
  ...over,
});
const checks = (build: "passed" | "failed", ...list: Check[]) => ({
  build,
  policies: { passed: list.filter((c) => c.state === "passed").length, required: list.length },
  list,
});

const pull = (over: Partial<InboxPull> = {}): InboxPull => ({
  organization: "contoso",
  project: "Shop",
  repository: "web-shop",
  projectId: "p-shop",
  repositoryId: "r-web-shop",
  id: 1,
  title: "Order history: load more orders as you scroll",
  author: { id: "mikael", name: "Mikael Roos" },
  created: "2026-12-20T12:00:00Z",
  draft: false,
  source: "feature/orders",
  target: "main",
  head: "abc",
  conflicts: false,
  reviewers: [vote("me", "Sam K", 0)],
  stats: { files: 9, added: 312, removed: 48 },
  tags: [],
  about: about(""),
  checks: checks("passed"),
  url: "https://dev.azure.com/contoso",
  me: "me",
  askedAs: "me",
  group: "waiting",
  firstRead: null,
  toWorkThrough: null,
  comments: { open: 0, yours: { answered: 0, all: 0 } },
  ...over,
});
const mine = (over: Partial<InboxPull>) =>
  pull({
    author: { id: "me", name: "Sam K" },
    group: "yours",
    askedAs: null,
    toWorkThrough: 0,
    reviewers: [vote("elif", "Elif D", 10)],
    ...over,
  });
const read = {
  summary: "Loads older orders as you scroll. The API pages by date.",
  order: [{ path: "src/orders.ts", why: "The paging itself." }],
  comments: [],
  signals: { minutes: 12, likelyBugs: 0, testsAdded: false },
  chapters: null,
  walk: null,
};
const news = (p: InboxPull) => byNext([p], NOW).map(newsOf)[0];

describe("what an open pull request says it does", () => {
  it("takes the first sentence of what its author wrote, past the headings", () => {
    const says = (description: string) => saysOf(pull({ about: about(description) }));
    expect(says("# What\n\n- Loads older orders. In pages.")).toEqual({ by: "author", text: "Loads older orders." });
    expect(says("# Loads older orders")).toEqual({ by: "author", text: "Loads older orders" });
    // Over line breaks, without a template's comments, code, or Markdown's marks.
    expect(says("Retries a payment when the\nbank times out. Then it gives up.").text).toBe(
      "Retries a payment when the bank times out.",
    );
    expect(says("<!-- Describe your\nchange -->\n**Fixes** the [login](https://x.test) in `auth`").text).toBe(
      "Fixes the login in auth",
    );
    expect(says("```ts\nconst a = 1;\n```\n1. Adds retries, e.g. for cards\n2. Logs each").text).toBe(
      "Adds retries, e.g. for cards",
    );
    expect(says("- [ ] Adds retries").text).toBe("Adds retries");
    expect(says("---\n\n")).toEqual({ by: null, text: "It has no description." });
    expect(saysOf(pull({ about: { error: "403" } })).text).toBe("Couldn't read the description: 403");
  });

  it("takes Claude's words once it has read it, and says how long a review takes", () => {
    const firstRead = { state: "read" as const, read };
    expect(saysOf(pull({ firstRead }))).toEqual({ by: "claude", text: "Loads older orders as you scroll." });
    expect(toReadOf(pull({ firstRead }))).toEqual({
      heading: "Read it in this order, 12 min",
      order: [{ title: "The paging itself.", path: "src/orders.ts", remark: null }],
      found: "No likely bug. No tests added.",
    });
    expect(readLine(firstRead)).toBeNull();
    expect(readLine({ state: "queued" })).toBe("You can start now. Claude's read joins when it's done.");
    expect(toReadOf(pull())).toBeNull();
  });
});

describe("what is new or in the way", () => {
  it("says who pushed", () => {
    expect(news(pull({ group: "updated", firstRead: { state: "read", read } }))).toEqual({
      heading: "New since your review",
      what: "Mikael has pushed",
      more: null,
    });
  });

  it("quotes your comment that has no answer yet, in one that was pushed or waits", () => {
    const comments = (unanswered: string) => ({ open: 1, yours: { answered: 3, all: 4, unanswered } });
    const quoted = (words: string, over: Partial<InboxPull> = {}) =>
      news(pull({ group: "updated", firstRead: { state: "read", read }, comments: comments(words), ...over }))?.more;
    expect(quoted("What does the customer see when the next page **fails** to load? It says nothing now.")).toBe(
      "Not answered yet: “What does the customer see when the next page fails to load?”",
    );
    expect(quoted("@<8C2F-11> is this safe?")).toBe("Not answered yet: “is this safe?”");
    // Nothing but a suggested change has no words to quote.
    expect(quoted("```suggestion\nretry()\n```")).toBeNull();
    const waits = { group: "reviewed" as const, reviewers: [vote("me", "Sam K", -5)] };
    expect(quoted("Is this safe?", waits)).toBe("Not answered yet: “Is this safe?”");
    expect(quoted("Is this safe?", { ...waits, reviewers: [vote("me", "Sam K", 10)] })).toBeNull();
  });

  it("says what is new to your team's review too", () => {
    const team = { askedAs: "web", reviewers: [vote("web", "Web", -5)] };
    const comments = { open: 1, yours: { answered: 0, all: 1, unanswered: "Is this safe?" } };
    expect(news(pull({ group: "updated", comments, ...team }))).toEqual({
      heading: "New since your team's review",
      what: "Mikael has pushed",
      more: "Not answered yet: “Is this safe?”",
    });
  });

  it("says Claude's read is on its way until it has one", () => {
    expect(news(pull({ firstRead: { state: "reading" } }))).toMatchObject({
      heading: "Claude's first read",
      what: "Claude is reading this pull request",
    });
    expect(news(pull({ firstRead: { state: "queued" } }))?.what).toBe("Claude reads this after the ones before it");
    // A push comes first: it is what is new, and it is why there is no read yet.
    expect(news(pull({ group: "updated", firstRead: { state: "queued" } }))).toEqual({
      heading: "New since your review",
      what: "Mikael has pushed",
      more: "Claude reads this after the ones before it.",
    });
  });

  it("names what stops your own, and how it gets out of the way", () => {
    expect(news(mine({ conflicts: true }))?.more).toBe(
      "What changed in main clashes with yours, and Azure DevOps can't merge the two by itself.",
    );
    const failed = check("Web CI", { state: "failed" });
    expect(news(mine({ checks: checks("failed", failed, check("API CI")) }))?.more).toBe(
      "Web CI failed on your last push. It can't be merged until a build passes.",
    );
    expect(news(mine({ toWorkThrough: 2 }))?.more).toBe("Work through them one at a time, and answer or fix each.");
  });

  it("says a merge is clean only for one that is ready", () => {
    expect(news(mine({}))).toMatchObject({ heading: "Ready to merge", more: "It merges cleanly with main." });
    expect(news(mine({ draft: true }))).toMatchObject({ heading: "Still a draft", what: "Nothing is in its way" });
    expect(news(mine({ draft: true, reviewers: [] }))?.what).toBe("Nobody is asked to review it yet");
    expect(news(pull({ group: "reviewed", reviewers: [vote("me", "Sam K", 10)] }))?.heading).toBe("What it waits for");
  });
});

describe("how a pull request stands", () => {
  const texts = (lines: { text: string }[]) => lines.map((l) => l.text);

  it("names the policies that must pass and don't, counts the others, or says in one line that all passed", () => {
    expect(texts(policyLines(checks("passed", check("CI"), check("Linked work item")), null))).toEqual([
      "Every policy passed",
    ]);
    const optional = [
      check("Sonar", { state: "failed", blocking: false }),
      check("Preview", { state: "running", blocking: false }),
    ];
    const running = check("Linked work item", { state: "running" });
    const some = checks("failed", check("CI", { state: "failed" }), running, ...optional);
    expect(texts(policyLines(some, null))).toEqual([
      "CI failed",
      "Linked work item isn't done",
      "2 optional checks haven't passed",
    ]);
    expect(policyLines(some, null).at(-1)?.more).toBe("Sonar, failed\nPreview, not done");
    // The reason over them names the failed build already.
    expect(texts(policyLines(some, "build"))).toEqual([
      "Linked work item isn't done",
      "2 optional checks haven't passed",
    ]);
    expect(texts(policyLines(checks("passed"), null))).toEqual([]);
    expect(texts(policyLines({ error: "403" }, null))).toEqual(["Couldn't read the checks: 403"]);
  });

  it("says how your comments stand, or that they couldn't be read", () => {
    const of = (comments: InboxPull["comments"]) => yourComments(pull({ comments }))?.text ?? null;
    expect(of({ open: 2, yours: { answered: 3, all: 4 } })).toBe("1 of your comments isn't answered");
    expect(of({ open: 2, yours: { answered: 0, all: 2 } })).toBe("2 of your comments aren't answered");
    expect(of({ open: 2, yours: { answered: 1, all: 1 } })).toBe("Your comment is answered");
    expect(of({ open: 2, yours: { answered: 3, all: 3 } })).toBe("Your 3 comments are answered");
    // With none of your own, how many are open says that a discussion is under way.
    expect(of({ open: 2, yours: { answered: 0, all: 0 } })).toBe("2 open comments");
    expect(of({ open: 0, yours: { answered: 0, all: 0 } })).toBeNull();
    expect(of({ error: "HTTP 500" })).toBe("Couldn't read the comments: HTTP 500");
  });

  it("says the votes in one sentence, you first, and names each on hover", () => {
    const of = (...reviewers: Reviewer[]) => votesOf(pull({ reviewers }));
    const me = (v: Reviewer["vote"]) => vote("me", "Sam K", v);
    expect(of(me(0))?.text).toBe("You haven't voted");
    expect(of(vote("sara", "Sara K", 0), me(0))?.text).toBe("You and Sara haven't voted");
    expect(of(me(-5), vote("elif", "Elif D", 10))).toEqual({
      text: "Elif approved, and you wait for the author",
      all: "You: waits for author\nElif D: approved",
    });
    const three = [vote("a", "Anna L", 10), vote("j", "Jonas B", 10), vote("s", "Sara K", 10)];
    expect(of(...three, { ...vote("e", "Elif D", 0), required: true }, vote("m", "Mia Ö", -10))?.text).toBe(
      "Anna and 2 more approved, Mia rejected it, and Elif must still vote",
    );
    expect(of()).toBeNull();
    expect(votesOf(mine({ reviewers: [vote("anna", "Anna L", -5)] }))?.text).toBe("Anna waits for you");
  });

  it("starts with what is in the way of your own, and says nothing twice", () => {
    const lines = (p: InboxPull) => byNext([p], NOW).flatMap((e) => standingOf(e, NOW).map((l) => l.lead ?? l.text));
    const ci = checks("failed", check("CI", { state: "failed" }));
    expect(lines(mine({ checks: ci }))).toEqual(["Build failed", "Elif approved"]);
    expect(lines(mine({ reviewers: [vote("elif", "Elif D", 0)] }))).toEqual(["Elif hasn't voted"]);
    const update = pull({ author: { id: "bot", name: "Renovate" }, checks: ci });
    expect(lines(update)).toEqual(["You haven't voted", "CI failed"]);
    // Of one to review, what is new stands over this.
    expect(lines(pull({ checks: ci }))).toEqual(["Build failed, Mikael fixes it", "You haven't voted", "CI failed"]);
    expect(lines(pull({ firstRead: { state: "failed", error: "no clone" }, checks: checks("passed") }))).toEqual([
      "You haven't voted",
    ]);
  });

  it("says the branch, how much changes and how old it is", () => {
    expect(branchLine(pull(), NOW)).toBe("feature/orders into main, 9 files, +312 −48, opened 2 days ago");
    const young = { created: "2026-12-22T09:30:00Z", stats: { error: "HTTP 500" } };
    expect(branchLine(pull(young), NOW)).toBe("feature/orders into main, opened 2 hours ago");
    const opened = (seconds: number) =>
      branchLine(pull({ ...young, created: new Date(NOW - seconds * 1000).toISOString() }), NOW);
    expect(opened(20)).toBe("feature/orders into main, just opened");
    expect(opened(5 * 60)).toBe("feature/orders into main, opened 5 minutes ago");
  });
});

it("says of your own where you can't merge who it waits for, and that it is done", () => {
  const own = (over: Partial<InboxPull>) =>
    mine({
      ...{ host: "github", repository: "atlas", repositoryId: "501" },
      merging: { ways: ["squash"], first: "squash", deletesBranch: true, queue: null, cannot: true },
      ...over,
    });
  expect(news(own({}))).toEqual({
    heading: "Waiting for others",
    what: "Waits for someone who can merge in atlas",
    more: "You can't. It is approved and merges cleanly with main.",
  });
  expect(news(own({ reviewers: [] }))?.more).toBe("You can't. It needs no review and merges cleanly with main.");
});
