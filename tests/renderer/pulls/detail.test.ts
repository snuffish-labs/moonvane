import type { InboxPull, Reviewer } from "@moonvane/azure-devops/protocol";
import { describe, expect, it } from "vitest";
import { newsOf, policyLines, readLine, saysOf, yourComments } from "../../../src/renderer/pulls/detail.js";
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
    expect(readLine(firstRead)).toBe("About 12 min to review. No tests added.");
    expect(readLine(null)).toBeNull();
  });
});

describe("what is new or in the way", () => {
  it("says who pushed, and what to read first", () => {
    expect(news(pull({ group: "updated", firstRead: { state: "read", read } }))).toEqual({
      heading: "New since your review",
      what: "Mikael has pushed",
      more: "Start with src/orders.ts. The paging itself.",
    });
  });

  it("quotes your comment that has no answer yet, before what Claude says to read", () => {
    const comments = (unanswered: string) => ({ open: 1, yours: { answered: 3, all: 4, unanswered } });
    const quoted = (words: string, over: Partial<InboxPull> = {}) =>
      news(pull({ group: "updated", firstRead: { state: "read", read }, comments: comments(words), ...over }))?.more;
    expect(quoted("What does the customer see when the next page **fails** to load? It says nothing now.")).toBe(
      "Not answered yet: “What does the customer see when the next page fails to load?”",
    );
    expect(quoted("@<8C2F-11> is this safe?")).toBe("Not answered yet: “is this safe?”");
    // Nothing but a suggested change has no words to quote.
    expect(quoted("```suggestion\nretry()\n```")).toBe("Start with src/orders.ts. The paging itself.");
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

describe("the policies of an open pull request", () => {
  it("lists those that don't pass, or says in one line that all do", () => {
    expect(policyLines(checks("passed", check("CI"), check("Linked work item")))).toEqual([
      { id: "all", state: "passed", text: "Every policy passed" },
    ]);
    expect(policyLines(checks("failed", check("CI", { state: "failed" }), check("Linked work item")))).toEqual([
      { id: "CI", state: "failed", text: "CI, failed" },
    ]);
    expect(policyLines(checks("passed"))).toEqual([]);
  });

  it("says how many of your comments wait for an answer, or that they couldn't be read", () => {
    const of = (comments: InboxPull["comments"]) => yourComments(pull({ comments }))?.text ?? null;
    expect(of({ open: 2, yours: { answered: 3, all: 4 } })).toBe("1 of your comments isn't answered");
    expect(of({ open: 2, yours: { answered: 0, all: 2 } })).toBe("2 of your comments aren't answered");
    expect(of({ open: 2, yours: { answered: 1, all: 1 } })).toBeNull();
    expect(of({ error: "HTTP 500" })).toBe("Couldn't read the comments: HTTP 500");
  });
});
