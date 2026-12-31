// @vitest-environment jsdom
import type { Discussion, ExplainedBuild, NewComment } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NeedsYou } from "../../../src/renderer/needs-you/NeedsYou.js";
import { NEEDS_YOU_START, type NeedsYouAt, named, pastName } from "../../../src/renderer/needs-you/place.js";
import { nextAt, nextIn } from "../../../src/renderer/needs-you/ways.js";
import { chatOf, type To } from "../../../src/renderer/window/route.js";
import type { Ask, Entry, Waiting } from "../../../src/shared/cards.js";
import { askedEntry, buildEntry, decidedEntry, mentionEntry, pushEntry } from "../../../src/shared/entries.js";
import { onSession, routeTo } from "../../helpers/routes.js";
import "../../helpers/setup-ui-sdk.js";

afterEach(cleanup);

const NOW = Date.UTC(2026, 11, 16, 12);
const at = new Date(NOW).toISOString();
const ask = (card: Ask): Waiting => ({ sessionId: "b", since: NOW, card });

const trust = ask({
  ...{ id: "t", kind: "trust", cwd: "/r" },
  settings: { files: ["CLAUDE.md"], hooks: [], mcpServers: [], unreadable: [] },
});
const approval = ask({ id: "a", kind: "approval", tool: "Bash", detail: "ls", rule: null });
const question = ask({
  ...{ id: "q", kind: "question" },
  questions: [{ question: "Which page first?", header: "Page", multiSelect: false, options: [] }],
});
const surface = ask({
  ...{ kind: "surface", id: "sc", title: "Account header", slot: "stage", asker: "Main" },
  ...{ confidence: null, recommended: null, choices: [], multi: false, openedAt: NOW },
});
const proposal = ask({
  ...{ id: "p", kind: "proposal", mode: null, model: null },
  sessions: [{ folder: "/work", name: "Date filter", brief: "Fix it.", branch: "lanes/1", owns: "reports" }],
});
const mention: Discussion = {
  ...{ organization: "shop", project: "Payments", id: 9012, type: "User Story", title: "Retry declined cards" },
  ...{ comments: [], waits: "you", with: { name: "Anna L." }, mention: "new" },
  comment: { id: 7, author: { name: "Anna L." }, text: "In which language?", created: at },
  url: "https://dev.azure.com/shop/Payments/_workitems/edit/9012",
};
const build: ExplainedBuild = {
  ...{ organization: "shop", project: "Payments", repositoryId: "r1", repository: "api", id: 5, pipeline: "web" },
  ...{ items: [], pull: null, branch: "feature/mask-logs", commit: "a".repeat(40), finished: at, step: null },
  ...{ url: "https://dev.azure.com/shop/p1/_build/results?buildId=5", cause: null },
};
const comment: NewComment = {
  ...{ organization: "shop", repositoryId: "r1", pull: 7, title: "Retry a payment", thread: 1, comment: 1 },
  ...{ author: "Jonas B.", text: "Why retry?", path: null, line: null, published: at },
};
const push = pushEntry({
  sessionId: "b",
  name: "Refund review",
  push: { iteration: 3, answered: 1, threads: 1, by: null, at },
});
const said = { what: "asks" as const, text: "Include archived reports?", at: NOW };
const cloud: Entry = {
  ...{ card: { id: "cl", kind: "cloud" }, since: NOW },
  cloud: {
    ...{ id: "cloud-csv", name: "CSV export", repository: "acme/shop-web", branch: "claude/csv-export" },
    commits: null,
    said: { ...said, pull: { number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true, said } },
  },
};
const asked = askedEntry({ sessionId: "b", question: "Which column first?", at: NOW });
const decided = decidedEntry({ sessionId: "b", count: 2, at: NOW });

const session: To = { view: "session", id: "b" };
const thread: To = {
  ...{ view: "devops", tab: "threads", thread: "shop/9012" },
  open: [{ organization: "shop", id: 9012, title: "Retry declined cards" }],
};

/**
 * Where the open entry's key, or a quiet row's Look, takes you: a place, a page in the browser, a pull request or a
 * cloud session on claude.ai.
 */
function opens(entry: Entry): unknown {
  const [went, page] = [vi.fn(), vi.spyOn(window, "open").mockReturnValue(null)];
  const nothing = () => undefined;
  render(
    <NeedsYou
      queue={[entry]}
      {...{
        at: NEEDS_YOU_START,
        onAt: nothing,
        go: went,
        onOpenComment: went,
        onOpenMentioned: went,
        picture: async () => "",
        repositoryOf: () => null,
        about: () => null,
        mac: true,
        now: NOW,
      }}
      {...{ sending: [], earlier: [], said: "", buildsTrouble: null, sessionName: (id) => id }}
      {...{ wrap: false, answer: nothing, undo: nothing, onHandOff: nothing, onNewSession: nothing }}
      {...{ onFix: nothing, onNotNow: nothing, onReopen: nothing, onOpenCloud: went }}
      around={async () => ({ before: [], after: [] })}
    />,
  );
  fireEvent.keyDown(document.body, { key: "build" in entry ? "o" : "Enter" });
  const to = went.mock.lastCall?.[0] ?? page.mock.lastCall?.[0];
  page.mockRestore();
  return to;
}

describe("where each kind of entry takes you", () => {
  // From outside is a notification, the menu bar's row and ⌥⌘J from another app; a session's question and what a
  // coordinator decided bring you here from no other app.
  it.each<[string, Entry, { row: unknown; outside: "it" | null; next: "it" | null }]>([
    ["a trust prompt", trust, { row: session, outside: "it", next: "it" }],
    ["an approval", approval, { row: session, outside: "it", next: "it" }],
    ["a question", question, { row: session, outside: "it", next: "it" }],
    ["a held compact", ask({ id: "c", kind: "compact" }), { row: session, outside: "it", next: "it" }],
    ["a coordinator's proposal", proposal, { row: session, outside: "it", next: "it" }],
    ["a surface", surface, { row: session, outside: "it", next: "it" }],
    ["a mention", mentionEntry(mention), { row: thread, outside: "it", next: "it" }],
    ["a failed build", buildEntry(build), { row: build.url, outside: "it", next: "it" }],
    ["a push to a review", push, { row: session, outside: "it", next: "it" }],
    [
      "a comment",
      { card: { id: "c", kind: "comments" }, since: null, comments: [comment] },
      { row: comment, outside: "it", next: "it" },
    ],
    ["a cloud session's question", cloud, { row: "cloud-csv", outside: "it", next: "it" }],
    ["a question in a chat", asked, { row: chatOf("b", "message"), outside: null, next: "it" }],
    ["what a coordinator decided", decided, { row: chatOf("b", "decided"), outside: null, next: null }],
  ])("%s", (_, entry, { row, outside, next }) => {
    const waiting = [question, entry].slice(entry === question ? 1 : 0);
    const from = onSession("a");
    const open = (to: To | null) => (to?.view === "needs-you" ? to.open : null);
    expect(opens(entry)).toEqual(row);
    expect(open(nextAt([entry], from))).toBe(next && entry.card.id);
    expect(open(nextAt(waiting, from, { id: entry.card.id }))).toBe(outside ? entry.card.id : "q");
  });
});

describe("⌘J", () => {
  const waiting = [trust, question, approval];
  /** The entry it opens from Needs you as `at` says, and the chip then picked. */
  const from = (here: Partial<NeedsYouAt>, entries: Entry[] = waiting) =>
    nextAt(entries, routeTo({ view: "needs-you", ...here }));

  it("walks what the chip shows, from the entry that is open", () => {
    expect(from({ filter: "approvals" })).toMatchObject({ open: "a", filter: "approvals" });
    expect(from({ filter: "approvals", open: "t" })).toMatchObject({ open: "a" });
    expect(from({ filter: "approvals", open: "a" })).toMatchObject({ open: "t" });
    // The first is open once the one you picked has been answered.
    expect(from({ open: "answered" })).toMatchObject({ open: "q" });
    expect(from({}, [])).toBeNull();
  });

  it("starts from the first with an earlier ask open, which coming back to Needs you keeps (EL2)", () => {
    const left = { kind: "question", asked: "Which?", outcome: "answered", said: null, sessionName: "Shop" } as const;
    const open = pastName({ ...left, id: "q", cwd: "/r", claudeSession: "c1", since: 1, at: 2 });
    expect(from({ open })).toMatchObject({ open: "t" });
    expect(named(waiting, { open, filter: "all" })).toEqual({ open, filter: "all" });
  });

  it("opens every entry under All when the chip shows none", () => {
    expect(from({ filter: "questions" }, [trust, approval])).toMatchObject({ open: "t", filter: "all" });
  });

  it("starts from the first that fits when another view shows", () => {
    const route = { ...onSession("a"), "needs-you": { open: "t", filter: "approvals" } as const };
    expect(nextAt(waiting, route)).toEqual({ view: "needs-you", open: "t", filter: "approvals" });
  });
});

describe("from outside the window", () => {
  const waiting = [trust, question, approval];
  const from = (here: Partial<NeedsYouAt>, id: string | null = null, entries: Entry[] = waiting) =>
    nextAt(entries, routeTo({ view: "needs-you", ...here }), { id });

  it("lands on the entry that is open, else the first the chip shows", () => {
    expect(from({ open: "a" })).toMatchObject({ open: "a" });
    expect(from({})).toMatchObject({ open: "t" });
    expect(from({ open: "a", filter: "questions" })).toMatchObject({ open: "q" });
    expect(from({ filter: "questions" }, null, [trust])).toMatchObject({ open: "t", filter: "all" });
  });

  it("lands on the entry named, under All when the chip hides it, and on the open one once it is gone", () => {
    expect(from({ filter: "questions" }, "a")).toEqual({ view: "needs-you", open: "a", filter: "all" });
    expect(from({ open: "q" }, "answered")).toMatchObject({ open: "q" });
  });

  it("stays on a review that shows the push it is named for, and passes it over otherwise", () => {
    expect(nextAt([push, approval], onSession("b"), { id: push.card.id })).toBeNull();
    expect(nextAt([push, approval], onSession("b"), { id: null })).toMatchObject({ open: "a" });
    expect(nextAt([push, approval], onSession("b"))).toMatchObject({ open: "a" });
  });
});

describe("with one place shown", () => {
  const from = routeTo({ view: "needs-you" });
  const split = { here: [trust, question], away: [approval, decided] };

  it("walks what waits there with ⌘J, and leaves the rest where it is", () => {
    expect(nextIn(split, from)).toMatchObject({ to: { open: "q" }, everywhere: false });
    expect(nextIn(split, from, { id: null })).toMatchObject({ to: { open: "t" }, everywhere: false });
  });

  it("shows every place again for the one that a notification names in another", () => {
    expect(nextIn(split, from, { id: "a" })).toMatchObject({ to: { open: "a" }, everywhere: true });
    expect(nextIn(split, from, { id: "q" })).toMatchObject({ to: { open: "q" }, everywhere: false });
  });

  it("stays on a review that shows the push a notification names in another place", () => {
    const review = { here: [], away: [push, approval] };
    expect(nextIn(review, onSession("b"), { id: push.card.id })).toEqual({ to: null, everywhere: false });
  });

  it("goes to Needs you with nothing there, which says how many wait elsewhere, and stays with nothing anywhere", () => {
    const none = { here: [], away: split.away };
    expect(nextIn(none, onSession("a"))).toEqual({ to: { view: "needs-you" }, everywhere: false });
    expect(nextIn({ here: [], away: [decided] }, onSession("a")).to).toBeNull();
  });
});
