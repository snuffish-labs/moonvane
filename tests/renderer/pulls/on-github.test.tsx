// @vitest-environment jsdom
import type { InboxPull, PostOutcome, PullThread, ThreadStatus } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { pullsWords } from "../../../src/renderer/pulls/count.js";
import { draftsKey, readDrafts, readVoted, writeDrafts } from "../../../src/renderer/pulls/drafts.js";
import { endWords } from "../../../src/renderer/pulls/ended.js";
import { type BothInbox, bothInboxes } from "../../../src/renderer/pulls/host.js";
import { PostSheet, votesOn } from "../../../src/renderer/pulls/PostSheet.js";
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

it("posts the drafts you never sent once it no longer asks you, comments on lines before replies", async () => {
  const at = { path: "pay.ts", line: 4, removed: false, before: [], me: "me" };
  writeDrafts(draftsKey(hub), [
    { ...at, text: "Agreed.", thread: 41, head: null },
    { ...at, text: "Why?", head: "c1" },
    { ...at, line: 9, text: "And this?", head: "c1" },
  ]);
  const newer = { head: "c2", by: "Mira Holm", commits: ["Ship it"], range: { from: 1, to: 2 } };
  const landings = [{ path: "pay.ts", line: 5 }, null, { path: "pay.ts", line: 4 }];
  const post = vi
    .fn(async (): Promise<PostOutcome> => ({ posted: 3, settled: 0, error: null, unsure: false }))
    .mockResolvedValueOnce({ ...sent, newer: { ...newer, landings, quoted: [false, true, false] } });
  const say = vi.fn();
  const threads = async () => [thread(41, "active", "pay.ts")];
  const { onDiscard } = review({
    inbox: azure(),
    ended: "left",
    pull: { ...hub, me: "me" },
    leftCalls: { post, threads, say },
  });
  const view = await screen.findByRole("region", { name: "Review #87" });
  fireEvent.click(await within(view).findByRole("button", { name: /^Post 3 comments/ }));
  await waitFor(() => expect(view.textContent).toContain("Mira Holm pushed 1 commit"));
  expect(view.textContent).toContain("in the review's own text");
  expect(view.textContent).not.toContain("goes on the version you read");
  fireEvent.click(within(view).getByRole("button", { name: /^Post 3 comments/ }));
  await waitFor(() => expect(onDiscard).toHaveBeenCalledOnce());
  const [, comments, settles, seen] = post.mock.lastCall as unknown as [unknown, { text: string }[], unknown[], string];
  expect(comments.map((c) => c.text)).toEqual(["Why?", "And this?", "Agreed."]);
  expect([settles, seen]).toEqual([[], "c2"]);
});

it("says first which leftover drafts go in the review's own text, and forgets no verdict you haven't given", async () => {
  const at = { path: "pay.ts", line: 90, removed: false, before: [], me: "me" };
  writeDrafts(draftsKey(hub), [
    { ...at, text: "Why?", head: "c1" },
    { ...at, text: "Agreed.", thread: 41, head: null },
  ]);
  const post = vi
    .fn(async (): Promise<PostOutcome> => ({ posted: 1, settled: 0, error: "No answer came.", unsure: true }))
    .mockResolvedValueOnce({ ...sent, aside: { head: "c1", quoted: 1 } });
  const threads = async () => [thread(41, "active", "pay.ts")];
  review({ inbox: azure(), ended: "left", pull: { ...hub, me: "me" }, leftCalls: { post, threads, say: vi.fn() } });
  const view = await screen.findByRole("region", { name: "Review #87" });
  fireEvent.click(await within(view).findByRole("button", { name: /^Post 2 comments/ }));
  await waitFor(() => expect(view.textContent).toContain("in the review's own text"));
  expect(readDrafts(draftsKey(hub))).toHaveLength(2);
  fireEvent.click(within(view).getByRole("button", { name: /^Post 2 comments/ }));
  await waitFor(() => expect(view.textContent).toContain("No answer came."));
  expect((post.mock.lastCall as unknown as unknown[])[3]).toBe("c1");
  expect(readDrafts(draftsKey(hub)).map((d) => d.text)).toEqual(["Agreed."]);
  expect(readVoted(draftsKey(hub))).toBe(false);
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

const sent = { posted: 0, settled: 0, error: null, unsure: false };
const draft = (line: number, extra: object = {}) => ({
  ...{ path: "pay.ts", line, removed: false, code: "", text: `Line ${line}`, head: "c1", ...extra },
});

/** Finish review of #87, open with these drafts. */
async function finishing(drafts: object[], over: Parameters<typeof review>[0] = {}) {
  localStorage.setItem("kladler.pullDrafts", JSON.stringify({ "harbor/501/87": drafts }));
  const props = review(over);
  const view = await screen.findByRole("region", { name: "Review #87" });
  await within(view).findByRole("tab", { name: /^Threads · 3/ });
  fireEvent.click(within(view).getAllByRole("button", { name: /^Finish review/ })[0] as HTMLElement);
  const sheet = await screen.findByRole("dialog", { name: "Finish review of #87" });
  const pick = (name: RegExp) => fireEvent.click(within(sheet).getByRole("radio", { name }));
  const button = () => within(sheet).getByRole<HTMLButtonElement>("button", { name: /^Post/ });
  return { ...props, sheet, pick, button };
}

it("sends your comments with one of GitHub's verdicts as one review, and the replies after it", async () => {
  const post = vi.fn(async () => ({ ...sent, posted: 2 }));
  const { sheet, pick, button } = await finishing([draft(1, { thread: 41 }), draft(3)], { post });
  expect(sheet.textContent).toContain("Nothing goes to GitHub until you post.");
  expect(sheet.textContent).toContain("1 comment goes to GitHub with your verdict, as one review, then 1 reply.");
  expect(within(sheet).getAllByRole("radio")).toHaveLength(3);
  expect(button().disabled).toBe(true);
  pick(/^Request changes/);
  expect(button().textContent).toContain("Post 2 comments and verdict");
  fireEvent.click(button());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const [, comments, , vote] = post.mock.lastCall as unknown as [unknown, { line: number }[], unknown, string];
  expect([comments.map((c) => c.line), vote]).toEqual([[3, 1], "changes"]);
});

it("doesn't send what GitHub would refuse: changes asked for without a comment on the code, or nothing at all", async () => {
  const { sheet, pick, button } = await finishing([]);
  pick(/^Request changes/);
  expect(button().disabled).toBe(true);
  expect(sheet.textContent).toContain("only with a comment on the code");
  pick(/^Comment/);
  expect(button().disabled).toBe(true);
  expect(sheet.textContent).toContain("There is no comment to send. Pick another verdict.");
  pick(/^Approve/);
  expect(button().disabled).toBe(false);
});

it("sends only what is left after a verdict that went out before a reply stopped", async () => {
  const stopped = { ...sent, posted: 1, voted: true as const, error: "reply 1 of 1 wasn't posted." };
  const post = vi.fn(async () => stopped);
  const { sheet, pick, button } = await finishing([draft(3), draft(1, { thread: 41 })], { post });
  pick(/^Approve/);
  fireEvent.click(button());
  await within(sheet).findByText("reply 1 of 1 wasn't posted.");
  fireEvent.click(button());
  await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
  const [, comments, , vote] = post.mock.lastCall as unknown as [unknown, { line: number }[], unknown, string];
  expect([comments.map((c) => c.line), vote]).toEqual([[1], "comment"]);
});

it("says which comments go in the review's own text after a push", async () => {
  const newer = { head: "c2", by: "Mira Holm", commits: ["Pay twice"], range: { from: 1, to: 2 }, landings: [null] };
  const post = vi.fn(async () => ({ ...sent, newer: { ...newer, quoted: [true] } }));
  const { sheet, pick, button } = await finishing([draft(3)], { post });
  pick(/^Approve/);
  fireEvent.click(button());
  await within(sheet).findByText(/^1 comment goes in the review's own text, with the file and line/);
  expect(sheet.textContent).toContain("Your verdict, Approve, would count for it too.");
});

it("says before Post which comments are on lines GitHub doesn't show among the changes", async () => {
  const lines = [{ kind: "add" as const, text: "three", new: 3 }];
  const hunk = { ...{ oldStart: 2, oldLines: 0, newStart: 3, newLines: 1, section: "" }, lines };
  const file = { ...{ path: "pay.ts", status: "modified" as const, binary: false, added: 1, removed: 0 }, blob: "b1" };
  const { sheet } = await finishing([draft(3), draft(30), draft(1, { thread: 41 })], {
    diff: async () => [{ ...file, hunks: [hunk] }],
  });
  expect(sheet.textContent).toContain("1 comment goes in the review's own text");
});

it("remembers that your verdict went out when you close the sheet, and sends only the rest", async () => {
  const stopped = { ...sent, posted: 1, voted: true as const, error: "reply 1 of 1 wasn't posted." };
  const post = vi.fn(async () => stopped);
  const { sheet, pick, button } = await finishing([draft(3), draft(1, { thread: 41 })], { post });
  pick(/^Approve/);
  fireEvent.click(button());
  await within(sheet).findByText("reply 1 of 1 wasn't posted.");
  cleanup();
  const left = [draft(1, { thread: 41 })];
  const again = await finishing(left, { post: vi.fn(async () => ({ ...sent, posted: 1 })) });
  expect(again.sheet.textContent).toContain("Your verdict is on GitHub already");
  fireEvent.click(again.button());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect((again.post as unknown as { mock: { lastCall: unknown[] } }).mock.lastCall[3]).toBe("comment");
  cleanup();
  const next = await finishing(left);
  expect(next.button().disabled).toBe(true);
});

it("takes only comments on your own, with nothing to pick and no word of a verdict (#2617)", async () => {
  const own = { ...hub, group: "yours" as const };
  expect(votesOn(own).map((v) => v.label)).toEqual(["Comment"]);
  const post = vi.fn(async () => ({ ...sent, posted: 2, settled: 1 }));
  const nothing = () => undefined;
  render(
    <PostSheet
      {...{ pull: own, picked: null, older: 0, unsure: null, voted: false, isOutside: () => false, post }}
      comments={[draft(3), draft(1, { thread: 41 })]}
      settles={[{ thread: 42, status: "fixed", where: "pay.ts:1" }]}
      {...{ onPosted: nothing, onJump: nothing, onSeeChanges: nothing, onRemove: nothing }}
      {...{ onRemoveSettle: nothing, onClose: nothing }}
    />,
  );
  const sheet = screen.getByRole("dialog", { name: "Finish review of #87" });
  expect(sheet.textContent).toContain("1 comment goes to GitHub, as one review, then 1 reply and 1 resolved thread.");
  const button = within(sheet).getByRole("button", { name: /^Post/ });
  expect(button.textContent).toMatch(/^Post 2 comments, 1 thread(?! and)/);
  fireEvent.click(button);
  await waitFor(() => expect(post).toHaveBeenCalled());
  expect((post.mock.lastCall as unknown as unknown[])[2]).toBe("comment");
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
