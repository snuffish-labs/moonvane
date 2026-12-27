// @vitest-environment jsdom
import type { InboxPull, PullThread, ThreadStatus } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { pullsWords } from "../../../src/renderer/pulls/count.js";
import { draftsKey, writeDrafts } from "../../../src/renderer/pulls/drafts.js";
import { endWords } from "../../../src/renderer/pulls/ended.js";
import { type BothInbox, bothInboxes } from "../../../src/renderer/pulls/host.js";
import { ReviewSession, unread } from "../../../src/renderer/pulls/ReviewSession.js";
import { SessionClient } from "../../../src/renderer/session/session-client.js";
import { windowOf } from "../../helpers/setup-ui-sdk.js";

beforeEach(() => void vi.stubGlobal("matchMedia", windowOf(false)));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const mira = { id: "mira-h", name: "Mira Holm" };
const hub: InboxPull = {
  ...{ host: "github", organization: "harbor", project: "harbor", projectId: "501", repository: "web" },
  ...{ repositoryId: "501", id: 87, title: "Pay by card", author: mira, created: "2026-12-16T10:00:00Z" },
  ...{ draft: false, source: "pay", target: "main", head: "c1", conflicts: false, tags: [], toWorkThrough: null },
  reviewers: [
    { id: "me", name: "Sam Lind", vote: 0, required: false },
    { id: "jonas", name: "Jonas Berg", vote: -5, required: false },
  ],
  ...{ stats: { files: 1, added: 1, removed: 0 }, comments: { open: 0, yours: { answered: 0, all: 0 } } },
  about: { description: "", workItems: [], titlesError: null },
  checks: { build: "passed", policies: { passed: 0, required: 0 }, list: [] },
  ...{ url: "https://github.com/harbor/web/pull/87", me: "me", askedAs: "me", group: "waiting", firstRead: null },
};
const azure = (over: Partial<Extract<BothInbox, { state: "synced" }>> = {}): BothInbox => ({
  ...{ state: "synced", at: "2026-12-16T11:58:00Z", pulls: [], failures: [], error: null, gitHub: "too" },
  ...over,
});
const thread = (id: number, status: ThreadStatus, path: string | null): PullThread => ({
  ...{ id, status, path, line: null, removed: false, iteration: null },
  comments: [{ id, author: mira.name, authorId: mira.id, text: `Said ${id}`, published: "2026-12-16T10:00:00Z" }],
});

function review(over: Partial<ComponentProps<typeof ReviewSession>> = {}) {
  const none = () => Promise.reject(new Error("Not in this test"));
  const props = {
    ...{ id: "1", pull: hub, inbox: azure({ pulls: [hub] }), now: Date.parse("2026-12-16T12:00:00Z"), shown: true },
    claude: new SessionClient(() => {
      throw new Error("Not running");
    }),
    ...{ stopped: null, ended: undefined, onDiscard: vi.fn(), onStart: vi.fn(), onReadNext: vi.fn() },
    ...{ onReviewing: vi.fn(), onBack: vi.fn() },
    ...{ diff: async () => [], iterations: async () => [], pushRead: none, lines: async () => [], post: vi.fn(none) },
    leftCalls: { post: vi.fn(none), threads: vi.fn(none), say: vi.fn() },
    threads: async () => [thread(41, "active", "pay.ts"), thread(42, "comment", null), thread(43, "fixed", "ship.ts")],
    ...over,
  };
  const view = render(<ReviewSession {...props} />);
  const rerender = (now: typeof over) => view.rerender(<ReviewSession {...props} {...now} />);
  return { ...props, rerender };
}

it("names the pull request as GitHub does, and its reviews in GitHub's words", async () => {
  const onReviewing = vi.fn();
  review({ onReviewing });
  const view = await screen.findByRole("region", { name: "Review #87" });
  const side = within(view).getByRole("complementary", { name: "Your review" });
  expect(side.textContent).toContain("VerdictNone yet");
  expect(side.textContent).toContain("requested changes");
  expect(within(side).getByRole("region", { name: "Checks" })).toBeTruthy();
  const said = onReviewing.mock.lastCall?.[1];
  expect(pullsWords(said, azure())).toMatchObject({ crumb: "#87 Pay by card", host: "GitHub" });
});

it("lists the drafts you never sent once it no longer asks you, without a way to post them", async () => {
  writeDrafts(draftsKey(hub), [
    { path: "pay.ts", line: 4, removed: false, text: "Why?", before: [], head: "c1", me: "me" },
  ]);
  review({ inbox: azure(), ended: "left" });
  const view = await screen.findByRole("region", { name: "Review #87" });
  const buttons = within(view).getAllByRole("button");
  expect(buttons.map((b) => b.textContent)).toEqual(["Discard 1 draft and archive", "Pull requestsEsc"]);
});

it("lists what was said on the whole pull request apart, which nobody settles", async () => {
  review();
  const view = await screen.findByRole("region", { name: "Review #87" });
  fireEvent.click(await within(view).findByRole("tab", { name: /^Threads/ }));
  const tab = await screen.findByRole("region", { name: "Threads tab" });
  const comments = within(tab).getByRole("region", { name: "Comments" });
  expect(comments.textContent).toContain("Said 42");
  expect(tab.textContent).toContain("on GitHub · 2h");
  expect(within(tab).getByText("syncs to GitHub when you post")).toBeTruthy();
  expect(within(tab).queryByRole("button", { name: "Won't fix" })).toBeNull();
  for (const filter of ["Open · 1", "Resolved · 1"]) {
    fireEvent.click(within(tab).getByRole("button", { name: filter }));
    expect(tab.textContent).not.toContain("Said 42");
  }
});

it("sends nothing yet, and says where to finish the review", async () => {
  const { post } = review();
  const view = await screen.findByRole("region", { name: "Review #87" });
  expect(within(view).queryByRole("button", { name: "Finish with a vote" })).toBeNull();
  fireEvent.click(within(view).getAllByRole("button", { name: /^Finish review/ })[0] as HTMLElement);
  const sheet = await screen.findByRole("dialog", { name: "Finish review of #87" });
  expect(within(sheet).getByRole("link", { name: "on GitHub" }).getAttribute("href")).toBe(hub.url);
  fireEvent.keyDown(sheet, { key: "Enter", ctrlKey: true });
  expect(post).not.toHaveBeenCalled();
});

it("says why the list can't tell whether it still has a pull request, by the place it is in", () => {
  const onAzure = { ...hub, organization: "contoso", repositoryId: "r1" };
  const failure = { host: "github", organization: "GitHub", error: "Wait", partial: false } as const;
  expect(unread(azure(), hub)).toBeNull();
  expect(unread(azure({ reading: "GitHub" }), hub)).toBe("Reading your pull requests from GitHub…");
  expect(unread(azure({ reading: "GitHub" }), onAzure)).toBeNull();
  expect(unread(azure({ failures: [failure] }), hub)).toBe("Couldn't read your pull requests from GitHub: Wait");
  expect(unread(azure({ failures: [failure] }), onAzure)).toBeNull();
  // A repository left out can be the one of a pull request that is gone, not of one that is here.
  const partial = [{ ...failure, partial: true }];
  expect(unread(azure({ failures: partial, pulls: [hub] }), hub)).toBeNull();
  expect(unread(azure({ failures: partial }), hub)).toContain("Couldn't read");
  expect(unread({ state: "signed-out" } as BothInbox, hub)).toContain("Let MoonVane use the GitHub CLI");
  const read = {
    account: { id: 7, login: "me", name: "Sam" },
    at: "",
    pulls: {},
    open: [hub],
    issues: [],
    missing: [],
    missingIssues: [],
    ...{ discussions: [], missingDiscussions: [], builds: [], missingBuilds: [] },
  };
  const alone = bothInboxes({ state: "signed-out" } as BothInbox, { state: "on", read, error: null });
  expect(unread(alone, onAzure)).toContain("Sign in to Azure DevOps");
});

it("ends as GitHub says it", () => {
  expect([endWords(hub, "completed"), endWords(hub, "abandoned")]).toEqual(["was merged", "was closed"]);
  expect(endWords({ ...hub, repositoryId: "r1" }, "completed")).toBe("was completed");
});

it("reads the threads again when GitHub was read, also while Azure DevOps can't be", async () => {
  const both = (at: string) =>
    bothInboxes(azure({ error: "Sign in again" }), {
      state: "on",
      ...{ account: null, tracked: [], error: null },
      read: { at, open: [hub], missing: [] },
    } as unknown as Parameters<typeof bothInboxes>[1]);
  const threads = vi.fn(async () => [thread(41, "active", "pay.ts")]);
  const { rerender } = review({ threads, inbox: both("2026-12-16T11:58:00Z") });
  await vi.waitFor(() => expect(threads).toHaveBeenCalled());
  const before = threads.mock.calls.length;
  rerender({ inbox: both("2026-12-16T12:03:00Z") });
  await vi.waitFor(() => expect(threads.mock.calls.length).toBeGreaterThan(before));
});
