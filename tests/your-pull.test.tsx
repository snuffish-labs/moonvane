// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "./setup-ui-sdk.js";
import type { PullThread } from "../src/devops-threads.js";
import type { Inbox, InboxPull } from "../src/ipc.js";
import { PullsView } from "../src/renderer/pulls/PullsView.js";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const NOW = Date.parse("2026-12-17T12:00:00Z");

const pull = (over: Partial<InboxPull> = {}): InboxPull => ({
  organization: "contoso",
  project: "Shop",
  repository: "web-shop",
  projectId: "p-shop",
  repositoryId: "r-web-shop",
  id: 1507,
  title: "Show retry status on the admin page",
  author: { id: "me", name: "Sam K" },
  created: "2026-12-16T10:00:00Z",
  draft: false,
  source: "feature/admin-col",
  target: "main",
  head: "abc",
  reviewers: [
    { id: "jonas", name: "Jonas B", vote: -5, required: true },
    { id: "anna", name: "Anna L", vote: 0, required: false },
  ],
  stats: { files: 6, added: 120, removed: 8 },
  checks: { build: "failed", policies: { passed: 0, required: 1 }, list: [] },
  url: "https://dev.azure.com/contoso/Shop/_git/web-shop/pullrequest/1507",
  me: "me",
  askedAs: null,
  group: "yours",
  firstRead: null,
  ...over,
});

const synced = (pulls: InboxPull[]): Inbox => ({
  state: "synced",
  at: "2026-12-17T11:58:00Z",
  pulls,
  failures: [],
  error: null,
});

const thread = (id: number, author: string, text: string, over: Partial<PullThread> = {}): PullThread => ({
  id,
  status: "active",
  path: "src/AdminTable.tsx",
  line: 48,
  removed: false,
  iteration: null,
  comments: [{ id: 1, author, text, published: "2026-12-17T10:00:00Z" }],
  ...over,
});

const THREADS = [
  thread(1, "Jonas B", "Amount gets clipped at 1280px with the new column."),
  thread(2, "Anna L", "Could the column be hidden for support roles?", { line: 12 }),
  thread(3, "Jonas B", "Old nit, done.", { status: "fixed" }),
  thread(4, "Sam K", "Note to reviewers: the API change is in #9020.", { path: null, line: null }),
  thread(5, "Anna L", "Nit: typo in recieve.", { path: "README.md", line: null }),
];

const open = (inbox: Inbox, threads = vi.fn(() => Promise.resolve(THREADS))) => {
  render(
    <PullsView
      inbox={inbox}
      now={NOW}
      onSignIn={vi.fn()}
      diff={() => Promise.reject(new Error("the author view reads no diff"))}
      iterations={() => Promise.resolve([])}
      pushRead={() => Promise.reject(new Error("the author view reads no push"))}
      ask={() => Promise.reject(new Error("the author view asks nothing"))}
      lines={() => Promise.resolve([])}
      threads={threads}
      post={() => Promise.reject(new Error("nothing posts here"))}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Work through comments|Start review/ }));
  return threads;
};

describe("Your PR (plan M6, YP1)", () => {
  it("opens your own pull request in the author view, with the reviewers' open threads as cards", async () => {
    const threads = open(synced([pull()]));
    const view = await screen.findByRole("region", { name: "Your PR !1507" });
    expect(threads).toHaveBeenCalledWith({ organization: "contoso", repositoryId: "r-web-shop", id: 1507 });
    expect(within(view).getByText("You · main ← feature/admin-col")).toBeTruthy();
    expect(await within(view).findByRole("heading", { name: "3 comments to work through" })).toBeTruthy();
    // Settled threads count toward resolved; your own note to the reviewers is not something asked of you.
    expect(within(view).getByText("1 of 4 resolved")).toBeTruthy();
    const cards = within(view).getAllByRole("listitem", { name: /on / });
    expect(cards.map((c) => c.getAttribute("aria-label"))).toEqual([
      "Jonas B on AdminTable.tsx:48",
      "Anna L on AdminTable.tsx:12",
      "Anna L on README.md",
    ]);
    expect(
      within(cards[0] as HTMLElement)
        .getByRole("link", { name: "Open in DevOps ↗" })
        .getAttribute("href"),
    ).toBe("https://dev.azure.com/contoso/Shop/_git/web-shop/pullrequest/1507?_a=overview&discussionId=1");
  });

  it("lists the reviewers with their votes in words", async () => {
    open(synced([pull()]));
    const side = await screen.findByRole("complementary", { name: "Reviewers" });
    expect(within(side).getByText("Jonas B").parentElement?.textContent).toContain("wait for author");
    expect(within(side).getByText("Anna L").parentElement?.textContent).toContain("no vote yet");
  });

  it("moves to the next card with N and back with K, and opens the picked one in Azure DevOps with ↵", async () => {
    const opened = vi.spyOn(window, "open").mockImplementation(() => null);
    open(synced([pull()]));
    const view = await screen.findByRole("region", { name: "Your PR !1507" });
    await within(view).findByRole("heading", { name: "3 comments to work through" });
    const picked = () => view.querySelector("[aria-current='true']")?.getAttribute("aria-label");
    expect(picked()).toBe("Jonas B on AdminTable.tsx:48");
    fireEvent.keyDown(view, { key: "n" });
    fireEvent.keyDown(view, { key: "n" });
    expect(picked()).toBe("Anna L on README.md");
    fireEvent.keyDown(view, { key: "k" });
    expect(picked()).toBe("Anna L on AdminTable.tsx:12");
    fireEvent.keyDown(view, { key: "Enter" });
    expect(opened).toHaveBeenCalledWith(
      "https://dev.azure.com/contoso/Shop/_git/web-shop/pullrequest/1507?_a=overview&discussionId=2",
      "_blank",
      "noreferrer",
    );
    opened.mockRestore();
  });

  it("says why when the threads can't be read, and Esc goes back to the inbox", async () => {
    open(
      synced([pull()]),
      vi.fn(() => Promise.reject(new Error("Azure DevOps refused the sign-in"))),
    );
    const view = await screen.findByRole("region", { name: "Your PR !1507" });
    expect((await within(view).findByRole("alert")).textContent).toContain("Azure DevOps refused the sign-in");
    fireEvent.keyDown(view, { key: "Escape" });
    expect(screen.getByRole("region", { name: "Pull requests" })).toBeTruthy();
  });

  it("still opens a teammate's pull request in the review view", async () => {
    open(synced([pull({ group: "waiting", author: { id: "anna", name: "Anna L" }, askedAs: "me" })]));
    expect(await screen.findByRole("region", { name: "Review !1507" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Your PR !1507" })).toBeNull();
  });
});
