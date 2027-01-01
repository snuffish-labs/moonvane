// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findWord } from "../../helpers/find.js";
import { rightClick } from "../../helpers/right-click.js";
import { heldBy, writeIn } from "../../helpers/write-in.js";
import "../../helpers/setup-ui-sdk.js";
import type {
  Checks,
  ExplainedBuild,
  FixState,
  Inbox,
  InboxPull,
  Policy,
  PostReply,
  PullIteration,
  PullThread,
  Reviewer,
  ThreadSuggestion,
} from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { ReadPictures } from "../../../src/renderer/parts/Picture.js";
import { votesLine } from "../../../src/renderer/pulls/checks.js";
import { buildFixWords, fixMessage } from "../../../src/renderer/pulls/fix-message.js";
import { PULLS_START } from "../../../src/renderer/pulls/place.js";
import type { YoursActions } from "../../../src/renderer/pulls/YourPull.js";
import { CodeLooks } from "../../../src/renderer/review/code-look.js";
import { codeLookOf, DEFAULT_SETTINGS } from "../../../src/shared/settings.js";
import type { RingState } from "../../../src/ui/components/StatusRing.js";
import { PullsView } from "../../helpers/pulls-view.js";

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
  conflicts: false,
  reviewers: [
    { id: "jonas", name: "Jonas B", vote: -5, required: true },
    { id: "anna", name: "Anna L", vote: 0, required: false },
  ],
  stats: { files: 6, added: 120, removed: 8 },
  comments: { open: 0, yours: { answered: 0, all: 0 } },
  tags: [],
  about: { description: "", workItems: [], titlesError: null },
  checks: { build: "failed", policies: { passed: 0, required: 1 }, list: [] },
  url: "https://dev.azure.com/contoso/Shop/_git/web-shop/pullrequest/1507",
  me: "me",
  askedAs: null,
  group: "yours",
  firstRead: null,
  toWorkThrough: 3,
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
  thread(4, "Sam K", "", {
    path: null,
    line: null,
    comments: [
      {
        id: 1,
        author: "Sam K",
        authorId: "me",
        text: "Note to reviewers: the API change is in #9020.",
        published: "2026-12-17T10:00:00Z",
      },
    ],
  }),
  thread(5, "Anna L", "Nit: typo in recieve.", { path: "README.md", line: null }),
];

/** A reviewer's thread, by another account with your display name (#1860). */
const NAMESAKE = thread(6, "Sam K", "", {
  line: 70,
  comments: [{ id: 1, author: "Sam K", authorId: "other", text: "Why a new column?", published: "" }],
});

const CHANGED: FileDiff = {
  path: "src/AdminTable.tsx",
  status: "modified",
  binary: false,
  added: 1,
  removed: 0,
  blob: "b1",
  hunks: [
    {
      oldStart: 48,
      oldLines: 0,
      newStart: 48,
      newLines: 1,
      section: "",
      lines: [{ kind: "add", text: "<RetryColumn />", new: 48 }],
    },
  ],
};

const view = (
  inbox: Inbox,
  threads: () => Promise<PullThread[]>,
  actions: Partial<YoursActions>,
  diff: () => Promise<FileDiff[]>,
  over: Partial<ComponentProps<typeof PullsView>> = {},
) => {
  const nope = () => Promise.reject(new Error("not part of this test"));
  return (
    <PullsView
      onReviewing={() => undefined}
      inbox={inbox}
      now={NOW}
      onSignIn={vi.fn()}
      onSyncNow={vi.fn()}
      diff={diff}
      iterations={() => Promise.resolve([])}
      pushRead={() => Promise.reject(new Error("the author view reads no push"))}
      lines={() => Promise.resolve([])}
      threads={threads}
      post={() => Promise.reject(new Error("nothing posts here"))}
      merge={() => Promise.reject(new Error("nothing merges here"))}
      onMergeFailed={() => undefined}
      startStep={() => undefined}
      startOwn={() => undefined}
      starting={[]}
      yours={{
        fix: nope,
        reply: nope,
        fixState: () => Promise.resolve(null),
        push: nope,
        bringIn: nope,
        setWaiting: nope,
        markReady: nope,
        leftHere: nope,
        failedBuilds: [],
        buildsTrouble: () => null,
        fixBuild: nope,
        suggest: () => Promise.resolve([]),
        ringOf: () => "working",
        seen: () => Promise.resolve(),
        read: () => Promise.resolve(),
        onOpenSession: vi.fn(),
        ...actions,
      }}
      {...over}
    />
  );
};

const open = (
  inbox: Inbox,
  threads = vi.fn(() => Promise.resolve(THREADS)),
  actions: Partial<YoursActions> = {},
  diff = vi.fn(() => Promise.resolve([CHANGED])),
) => {
  render(view(inbox, threads, actions, diff));
  // The preview's primary button, ↵: Work through comments or Start review, whichever the pull request gets.
  fireEvent.click(screen.getAllByRole("button", { name: /^(Work through comments|Start review)/ })[0] as HTMLElement);
  return threads;
};

describe("the right-click menu of a comment on your pull request", () => {
  const card = (name: string) => screen.getByRole("listitem", { name });

  it("fixes and replies on the card it opened on, and picks nothing until then", async () => {
    const fix = vi.fn(() => new Promise<string>(() => undefined));
    // A fix outlives the view, so this one is on a pull request of its own.
    open(synced([pull({ id: 1508 })]), undefined, { fix });
    await screen.findByRole("heading", { name: "3 comments to work through" });
    const [first, second] = [card("Jonas B on AdminTable.tsx:48"), card("Anna L on AdminTable.tsx:12")];
    expect((await rightClick(first, /line 48$/)).rows).toEqual(["Fix in a session↵", "ReplyR"]);
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    let menu = await rightClick(second, /^src\/AdminTable.tsx · line 12$/);
    expect(menu.rows).toEqual(["Fix in a session", "Reply"]);
    fireEvent.click(document.querySelector(".kd-ctx-title") as Element);
    expect(first.getAttribute("aria-current")).toBe("true");
    menu.pick(/^Reply/);
    expect(await within(second).findByRole("textbox")).toBeTruthy();
    menu = await rightClick(second, /line 12$/);
    menu.pick(/^Fix in a session/);
    expect(fix).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 2 }), false);
  });
});

describe("Your PR (plan M6, YP1)", () => {
  it("opens your own pull request in the author view, with the reviewers' open threads as cards", async () => {
    const threads = open(synced([pull()]));
    const view = await screen.findByRole("region", { name: "Your PR !1507" });
    expect(threads).toHaveBeenCalledWith({ organization: "contoso", repositoryId: "r-web-shop", id: 1507 });
    expect(within(view).getByText("You · main ← feature/admin-col")).toBeTruthy();
    expect(await within(view).findByRole("heading", { name: "3 comments to work through" })).toBeTruthy();
    // Settled threads count toward resolved; what you wrote yourself is not something asked of you.
    expect(within(view).getByText("1 of 4 resolved")).toBeTruthy();
    const cards = within(view).getAllByRole("listitem", { name: /on / });
    expect(cards.map((c) => c.getAttribute("aria-label"))).toEqual([
      "Jonas B on AdminTable.tsx:48",
      "Anna L on AdminTable.tsx:12",
      "Anna L on README.md",
      "You on The pull request",
    ]);
  });

  it("has your own open comments under the reviewers', to fix in a session, and counts none of them", async () => {
    const mine = (id: number, over: Partial<PullThread>) =>
      thread(id, "Sam K", "", {
        ...over,
        comments: [{ id: 1, author: "Sam K", authorId: "me", text: "Misspelled.", published: "" }],
      });
    const fix = vi.fn(() => Promise.resolve("s1"));
    const all = [mine(7, { line: 20 }), mine(8, { status: "fixed" }), ...THREADS.slice(0, 2)];
    open(
      synced([pull()]),
      vi.fn(() => Promise.resolve(all)),
      { fix },
    );
    const view = await screen.findByRole("region", { name: "Your PR !1507" });
    expect(await within(view).findByRole("heading", { name: "2 comments to work through" })).toBeTruthy();
    expect(within(view).getByText("0 of 2 resolved")).toBeTruthy();
    const heading = within(view).getByRole("heading", { name: "Your own open comments" });
    const cards = within(heading.nextElementSibling as HTMLElement).getAllByRole("listitem");
    expect(cards.map((c) => c.getAttribute("aria-label"))).toEqual(["You on AdminTable.tsx:20"]);
    for (let i = 0; i < 2; i++) fireEvent.keyDown(view, { key: "j" });
    fireEvent.keyDown(view, { key: "Enter" });
    await waitFor(() => expect(fix).toHaveBeenCalledWith(expect.objectContaining({ id: 1507 }), all[0], false));
  });

  it("shows the comments of a reviewer with your display name (#1860)", async () => {
    open(
      synced([pull()]),
      vi.fn(() => Promise.resolve([NAMESAKE])),
    );
    const view = await screen.findByRole("region", { name: "Your PR !1507" });
    expect(await within(view).findByRole("listitem", { name: "Sam K on AdminTable.tsx:70" })).toBeTruthy();
  });

  it("lists the reviewers with their votes in words", async () => {
    open(synced([pull()]));
    const side = await screen.findByRole("complementary", { name: "Reviewers" });
    expect(within(side).getByText("Jonas B").parentElement?.textContent).toContain("wait for author");
    expect(within(side).getByText("Anna L").parentElement?.textContent).toContain("no vote yet");
  });

  it("moves to the next card with N and back with K", async () => {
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
  });

  it("walks the cards with the arrows, Home, End, gg and G, round the ends only with Wrap at the ends", async () => {
    for (const wrap of [false, true]) {
      const diff = () => Promise.resolve([CHANGED]);
      render(view(synced([pull()]), () => Promise.resolve(THREADS.filter((t) => t.id !== 4)), {}, diff, { wrap }));
      fireEvent.click(screen.getByRole("button", { name: /^Work through comments/ }));
      const region = await screen.findByRole("region", { name: "Your PR !1507" });
      await within(region).findByRole("heading", { name: "3 comments to work through" });
      const cards = within(region).getAllByRole("listitem", { name: / on / });
      const at = () => cards.findIndex((c) => c.getAttribute("aria-current") === "true");
      const press = (key: string, more = {}) => fireEvent.keyDown(region, { key, ...more });
      press("ArrowUp");
      expect(at()).toBe(wrap ? 2 : 0);
      press("End");
      expect(at()).toBe(2);
      press("ArrowDown");
      expect(at()).toBe(wrap ? 0 : 2);
      press("Home");
      expect(at()).toBe(0);
      press("ArrowDown");
      expect(at()).toBe(1);
      press("G", { shiftKey: true });
      expect(at()).toBe(2);
      press("g");
      press("g");
      expect(at()).toBe(0);
      cleanup();
    }
  });

  it("steps its tabs with ⇥ and with the arrows on them, and lists the keys of the one shown", async () => {
    const fix = vi.fn(() => Promise.resolve("s1"));
    open(synced([pull()]), undefined, { fix });
    const region = await screen.findByRole("region", { name: "Your PR !1507" });
    await screen.findByRole("tab", { name: "Comments · 3" });
    expect(region.hasAttribute("data-view-focus")).toBe(true);
    const picked = () => screen.getByRole("tab", { selected: true });
    const foot = () => region.querySelector(".kd-keys-bar-hints")?.textContent;
    expect(foot()).toContain("reply");
    fireEvent.keyDown(region, { key: "Tab" });
    expect(picked().textContent).toBe("Files · 6");
    expect(screen.getByRole("tabpanel", { name: "Files" })).toBeTruthy();
    expect(foot()).not.toContain("reply");
    // The view keeps the focus, so ↵ is the card's again on Comments.
    fireEvent.keyDown(document.activeElement as Element, { key: "Tab", shiftKey: true });
    expect(picked().textContent).toBe("Comments · 3");
    expect(document.activeElement).toBe(region);
    fireEvent.keyDown(region, { key: "Enter" });
    expect(fix).toHaveBeenCalledTimes(1);
    act(() => picked().focus());
    for (const [key, name] of [
      ["ArrowRight", "Files · 6"],
      ["ArrowRight", "Checks · 0"],
      ["ArrowRight", "Iterations"],
      ["ArrowRight", "Comments · 3"],
      ["End", "Iterations"],
      ["Home", "Comments · 3"],
    ] as const) {
      fireEvent.keyDown(document.activeElement as Element, { key });
      expect(picked().textContent).toBe(name);
      expect(document.activeElement).toBe(picked());
      expect(screen.getAllByRole("tab").filter((t) => t.tabIndex === 0)).toEqual([picked()]);
    }
  });

  it("reads its files once while you go between its tabs, and again after a push or when that failed", async () => {
    const diff = vi.fn(() => Promise.resolve([CHANGED]));
    diff.mockRejectedValueOnce(new Error("offline"));
    const threads = () => Promise.resolve(THREADS);
    const { rerender } = render(view(synced([pull()]), threads, {}, diff));
    fireEvent.click(screen.getAllByRole("button", { name: /^Work through comments/ })[0] as HTMLElement);
    const tab = async (name: string) => fireEvent.click(await screen.findByRole("tab", { name }));
    const file = () => screen.findByRole("article", { name: "src/AdminTable.tsx" });
    await tab("Files · 6");
    await screen.findByText(/offline/);
    await tab("Comments · 3");
    await tab("Files · 6");
    await file();
    expect(diff).toHaveBeenCalledTimes(2);
    await tab("Comments · 3");
    await tab("Files · 6");
    // There at once, with nothing read again.
    expect(screen.getByRole("article", { name: "src/AdminTable.tsx" })).toBeTruthy();
    expect(diff).toHaveBeenCalledTimes(2);
    rerender(view(synced([pull({ head: "pushed" })]), threads, {}, diff));
    await file();
    expect(diff).toHaveBeenCalledTimes(3);
  });

  it("leaves the card keys off its foot with no card to act on, and links to Azure DevOps by name", async () => {
    open(
      synced([pull()]),
      vi.fn(() => Promise.resolve([])),
    );
    const region = await screen.findByRole("region", { name: "Your PR !1507" });
    await screen.findByRole("tab", { name: "Files · 6", selected: true });
    fireEvent.click(screen.getByRole("tab", { name: "Comments · 0" }));
    expect(region.querySelector(".kd-keys-bar-hints")?.textContent).toBe("⇥switch tabEscpull requests");
    expect(screen.getByRole("link", { name: "Open in Azure DevOps ↗" })).toBeTruthy();
  });

  it("lets a selection go on Esc before it goes back, and leaves ⇥ in the code alone", async () => {
    open(synced([pull()]));
    fireEvent.click(await screen.findByRole("tab", { name: "Files · 6" }));
    const file = await screen.findByRole("article", { name: "src/AdminTable.tsx" });
    within(file)
      .getByRole("textbox", { name: /^Lines of/ })
      .focus();
    const code = file.querySelector(".kd-diff-code") as Element;
    window.getSelection()?.setBaseAndExtent(code, 0, code, 1);
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(window.getSelection()?.isCollapsed).toBe(true);
    expect(screen.queryByRole("region", { name: "Your PR !1507" })).not.toBeNull();
    fireEvent.keyDown(document.activeElement as Element, { key: "Tab" });
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Files · 6");
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Your PR !1507" })).toBeNull();
  });

  it("closes a reply on Esc from its buttons too, and keeps the focus on the pull request", async () => {
    open(synced([pull()]));
    const region = await screen.findByRole("region", { name: "Your PR !1507" });
    await within(region).findByRole("heading", { name: "3 comments to work through" });
    fireEvent.keyDown(region, { key: "r" });
    const box = await screen.findByRole("textbox", { name: "Reply in thread 1" });
    act(() => box.focus());
    fireEvent.keyDown(box, { key: "Escape" });
    expect(box.isConnected).toBe(false);
    expect(region.isConnected).toBe(true);
    expect(document.activeElement).toBe(region);
    fireEvent.keyDown(document.activeElement as Element, { key: "r" });
    const reopened = await screen.findByRole("textbox", { name: "Reply in thread 1" });
    const cancel = reopened.closest(".kd-comment")?.querySelector("button") as HTMLElement;
    act(() => cancel.focus());
    fireEvent.keyDown(cancel, { key: "Escape" });
    expect(reopened.isConnected).toBe(false);
    expect(region.isConnected).toBe(true);
    expect(document.activeElement).toBe(region);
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

  it("opens your own pull request in the review view too, with Start review beside Work through comments", async () => {
    open(synced([pull()]));
    fireEvent.keyDown(await screen.findByRole("region", { name: "Your PR !1507" }), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    expect(await screen.findByRole("region", { name: "Review !1507" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Your PR !1507" })).toBeNull();
  });

  it("opens on your own page, on Files, when nothing is left to work through, and offers its review beside it", async () => {
    const none = () => Promise.resolve([]);
    render(view(synced([pull({ toWorkThrough: 0 })]), none, {}, () => Promise.resolve([CHANGED])));
    fireEvent.click(screen.getByRole("button", { name: /^Open/ }));
    const page = await screen.findByRole("region", { name: "Your PR !1507" });
    await screen.findByRole("tab", { name: "Files · 6", selected: true });
    fireEvent.keyDown(page, { key: "Escape" });
    expect(screen.queryByRole("button", { name: /^Work through comments/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Open/ }).textContent).toBe("Open↵");
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    expect(await screen.findByRole("region", { name: "Review !1507" })).toBeTruthy();
  });

  it("starts with Claude on its button and ⌘↵, once, and not from a reply you write", async () => {
    const startOwn = vi.fn();
    const list = synced([pull()]);
    const page = (starting: string[]) =>
      view(
        list,
        () => Promise.resolve(THREADS),
        {},
        () => Promise.resolve([]),
        {
          ...{ startOwn, starting },
          at: { ...PULLS_START, open: { key: "contoso/r-web-shop/1507", asReviewer: false, thread: null } },
        },
      );
    const shown = render(page([]));
    const region = await screen.findByRole("region", { name: "Your PR !1507" });
    await screen.findByRole("heading", { name: "3 comments to work through" });
    fireEvent.click(screen.getByRole("button", { name: /^Start with Claude/ }));
    fireEvent.keyDown(region, { key: "Enter", metaKey: true });
    expect(startOwn).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(region, { key: "r" });
    fireEvent.keyDown(await screen.findByRole("textbox"), { key: "Enter", metaKey: true });
    shown.rerender(page(["contoso/r-web-shop/1507"]));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Starting/ }).disabled).toBe(true);
    fireEvent.keyDown(region, { key: "Enter", metaKey: true });
    expect(startOwn).toHaveBeenCalledTimes(2);
  });

  it("asks for Claude's first read when its review opens, and says why when that fails (issue 584)", async () => {
    const read = vi.fn(() => Promise.reject(new Error("That pull request isn't in the inbox any more")));
    open(synced([pull({ toWorkThrough: 0 })]), undefined, { read });
    const review = await screen.findByRole("region", { name: "Review !1507" });
    expect(read).toHaveBeenCalledWith({ organization: "contoso", repositoryId: "r-web-shop", id: 1507 });
    expect((await within(review).findByRole("alert")).textContent).toContain(
      "Claude couldn't start reading this pull request: That pull request isn't in the inbox any more",
    );
  });

  it("keeps Work through comments while the threads haven't been read", async () => {
    open(synced([pull({ toWorkThrough: null })]));
    expect(await screen.findByRole("region", { name: "Your PR !1507" })).toBeTruthy();
  });

  it("still opens a teammate's pull request in the review view", async () => {
    const read = vi.fn(() => Promise.resolve());
    open(synced([pull({ group: "waiting", author: { id: "anna", name: "Anna L" }, askedAs: "me" })]), undefined, {
      read,
    });
    expect(await screen.findByRole("region", { name: "Review !1507" })).toBeTruthy();
    // A sync reads a teammate's pull request already.
    expect(read).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "Your PR !1507" })).toBeNull();
  });

  it("fixes the picked thread in a session with ↵, then offers to open that session (YP3)", async () => {
    let started: (id: string) => void = () => undefined;
    const fix = vi.fn((_p: InboxPull, _t: PullThread, _o: boolean) => new Promise<string>((done) => (started = done)));
    const onOpenSession = vi.fn();
    open(synced([pull()]), undefined, { fix, onOpenSession });
    const view = await screen.findByRole("region", { name: "Your PR !1507" });
    await within(view).findByRole("heading", { name: "3 comments to work through" });
    fireEvent.keyDown(view, { key: "n" });
    fireEvent.keyDown(view, { key: "Enter" });
    expect(fix).toHaveBeenCalledTimes(1);
    expect(fix.mock.calls[0]).toEqual([expect.objectContaining({ id: 1507 }), THREADS[1], false]);
    const card = within(view).getByRole("listitem", { name: "Anna L on AdminTable.tsx:12" });
    expect(
      within(card)
        .getByRole("button", { name: /Fix in a session/ })
        .hasAttribute("disabled"),
    ).toBe(true);
    // A second ↵ while it starts doesn't start another session.
    fireEvent.keyDown(view, { key: "Enter" });
    expect(fix).toHaveBeenCalledTimes(1);
    started("s-42");
    // The card keeps its one button; once the session runs, it and ↵ open that session instead of a second.
    await within(card)
      .findByText("working in a session", { exact: false })
      .catch(() => undefined);
    await waitFor(() =>
      expect(
        within(card)
          .getByRole("button", { name: /Fix in a session/ })
          .hasAttribute("disabled"),
      ).toBe(false),
    );
    fireEvent.click(within(card).getByRole("button", { name: /Fix in a session/ }));
    expect(onOpenSession).toHaveBeenCalledWith("s-42");
    fireEvent.keyDown(view, { key: "Enter" });
    expect(onOpenSession).toHaveBeenCalledTimes(2);
    expect(fix).toHaveBeenCalledTimes(1);
  });

  it("says why a fix session couldn't start, and lets you try again", async () => {
    const fix = vi.fn(() => Promise.reject(new Error("MoonVane is not signed in to Azure DevOps")));
    open(synced([pull({ id: 1508 })]), undefined, { fix });
    const view = await screen.findByRole("region", { name: "Your PR !1508" });
    const card = await within(view).findByRole("listitem", { name: "Jonas B on AdminTable.tsx:48" });
    fireEvent.click(within(card).getByRole("button", { name: /Fix in a session/ }));
    expect((await within(card).findByRole("alert")).textContent).toContain("not signed in to Azure DevOps");
    fireEvent.click(within(card).getByRole("button", { name: /Fix in a session/ }));
    expect(fix).toHaveBeenCalledTimes(2);
  });
});

describe("its session (RS5)", () => {
  it("opens there: Work through comments as its author, Start review as a reviewer", () => {
    const onOpen = vi.fn();
    const none = async () => [];
    render(view(synced([pull()]), none, {}, none, { onOpen }));
    fireEvent.click(screen.getByRole("button", { name: /^Work through comments/ }));
    expect(onOpen).toHaveBeenLastCalledWith(pull(), { asReviewer: false, thread: null });
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    expect(onOpen).toHaveBeenLastCalledWith(pull(), { asReviewer: true, thread: null });
  });

  it("offers the fix again once the session it went to is gone", async () => {
    const fix = vi.fn(async () => "s1");
    open(synced([pull({ id: 1509 })]), undefined, { fix, ringOf: () => null });
    const card = await screen.findByRole("listitem", { name: "Jonas B on AdminTable.tsx:48" });
    fireEvent.click(within(card).getByRole("button", { name: /Fix in a session/ }));
    await act(async () => undefined);
    fireEvent.click(within(card).getByRole("button", { name: /Fix in a session/ }));
    expect(fix).toHaveBeenCalledTimes(2);
    await act(async () => undefined);
  });
});

describe("your pull request's files (#537)", () => {
  it("shows the files in their own tab, read only when it opens", async () => {
    const diff = vi.fn(() => Promise.resolve([CHANGED]));
    const fix = vi.fn(() => Promise.resolve("s1"));
    open(synced([pull()]), undefined, { fix }, diff);
    await screen.findByRole("tab", { name: "Comments · 3" });
    expect(diff).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: "Files · 6" }));
    const file = await screen.findByRole("article", { name: "src/AdminTable.tsx" });
    expect(file.textContent).toContain("<RetryColumn />");
    expect(diff).toHaveBeenCalledWith({ organization: "contoso", repositoryId: "r-web-shop", id: 1507 });
    // The card keys don't reach the hidden cards: ↵ starts no fix.
    fireEvent.keyDown(file, { key: "Enter" });
    expect(fix).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: "Comments · 3" }));
    expect(screen.queryByRole("article", { name: "src/AdminTable.tsx" })).toBeNull();
  });

  it("finds in every line of its files with ⌘F, a large file's that is folded too", async () => {
    const lines = Array.from({ length: 1001 }, (_, i) => ({ kind: "add" as const, new: i + 1, text: `row ${i}` }));
    const large: FileDiff = {
      ...CHANGED,
      path: "src/rows.ts",
      hunks: [{ ...CHANGED.hunks[0], lines }] as FileDiff["hunks"],
    };
    open(
      synced([pull()]),
      undefined,
      {},
      vi.fn(() => Promise.resolve([CHANGED, large])),
    );
    fireEvent.click(await screen.findByRole("tab", { name: "Files · 6" }));
    await screen.findByRole("article", { name: "src/AdminTable.tsx" });
    expect((await findWord("<retrycolumn />")).count).toBe("1 of 1");
    expect((await findWord("row 1000")).count).toBe("1 of 1");
  });

  it("lists its files with the marks its review keeps, and has the keys of every review (#1742)", async () => {
    const other: FileDiff = { ...CHANGED, path: "src/b.ts", blob: "b2" };
    open(
      synced([pull()]),
      undefined,
      {},
      vi.fn(() => Promise.resolve([CHANGED, other])),
    );
    const view = screen.getByRole("region", { name: "Your PR !1507" });
    const header = view.querySelector("header") as HTMLElement;
    expect(within(header).queryByRole("button", { name: "Split" })).toBeNull();
    fireEvent.click(await screen.findByRole("tab", { name: "Files · 6" }));
    const page = await screen.findByRole("tabpanel", { name: "Files" });
    const files = await within(page).findByRole("navigation", { name: "Changed files" });
    // The keys act as it opens, before a click in the diffs.
    expect(document.activeElement).toBe(page);
    fireEvent.keyDown(page, { key: "v" });
    expect(files.textContent).toContain("1 of 2 viewed");
    fireEvent.keyDown(page, { key: "/" });
    expect(document.activeElement).toBe(within(files).getByRole("searchbox", { name: "Filter files" }));
    page.focus();
    fireEvent.keyDown(page, { key: "b", ctrlKey: true });
    expect(within(page).queryByRole("navigation", { name: "Changed files" })).toBeNull();
    fireEvent.click(within(header).getByRole("button", { name: "Split" }));
    expect(page.querySelector(".kd-review-hunk")?.hasAttribute("data-split")).toBe(true);
    expect(view.querySelector(".kd-keys-bar-hints")?.textContent).toBe(
      "JKhunk[]fileVviewed/filter filesCtrlBfile list⇥switch tabEscpull requests",
    );
    // What it doesn't use goes on up: Esc leaves the pull request.
    fireEvent.keyDown(page, { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Your PR !1507" })).toBeNull();
  });

  it("lays the files out side by side when Settings says Split", async () => {
    const look = { ...codeLookOf(DEFAULT_SETTINGS), diffLayout: "split" } as const;
    const threads = vi.fn(() => Promise.resolve(THREADS));
    const diff = vi.fn(() => Promise.resolve([CHANGED]));
    render(<CodeLooks value={look}>{view(synced([pull()]), threads, {}, diff)}</CodeLooks>);
    fireEvent.click(screen.getAllByRole("button", { name: /^Work through comments/ })[0] as HTMLElement);
    fireEvent.click(await screen.findByRole("tab", { name: "Files · 6" }));
    const file = await screen.findByRole("article", { name: "src/AdminTable.tsx" });
    expect(file.querySelector(".kd-review-hunk")?.hasAttribute("data-split")).toBe(true);
  });

  it("opens on the files when every thread is resolved", async () => {
    open(
      synced([pull()]),
      vi.fn(() => Promise.resolve([thread(3, "Jonas B", "Done.", { status: "fixed" })])),
    );
    expect(await screen.findByRole("article", { name: "src/AdminTable.tsx" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Files · 6" }).getAttribute("aria-selected")).toBe("true");
  });

  it("says why when the files can't be read", async () => {
    open(
      synced([pull()]),
      undefined,
      {},
      vi.fn(() => Promise.reject(new Error("401 Unauthorized"))),
    );
    fireEvent.click(await screen.findByRole("tab", { name: "Files · 6" }));
    expect((await screen.findByRole("alert")).textContent).toContain("401 Unauthorized");
    // Nothing to go through, so the foot offers no keys for it.
    expect(document.querySelector(".kd-keys-bar-hints")?.textContent).toBe("⇥switch tabEscpull requests");
  });
});

/** Picks Reply and resolve behind the arrow of the card's reply box. */
const pickResolve = (card: HTMLElement) => {
  fireEvent.click(within(card).getByRole("button", { name: "Ways to reply" }));
  fireEvent.click(screen.getByRole("menuitemradio", { name: "Reply and resolve" }));
};

describe("replying in a reviewer's thread (plan M6, YP2)", () => {
  it("posts a reply only when you press it, then reads the threads again", async () => {
    const reply = vi.fn((_p: unknown, _r: PostReply) => Promise.resolve());
    const threads = vi.fn(() => Promise.resolve(THREADS));
    open(synced([pull({ id: 1601 })]), threads, { reply });
    const view = await screen.findByRole("region", { name: "Your PR !1601" });
    await within(view).findByRole("heading", { name: "3 comments to work through" });
    fireEvent.keyDown(view, { key: "r" });
    const box = within(view).getByRole("textbox", { name: "Reply in thread 1" });
    writeIn(box, "Pinned Amount; Retry shrinks now.");
    expect(reply).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ id: 1601 }), {
      thread: 1,
      text: "Pinned Amount; Retry shrinks now.",
      resolve: false,
    });
    await waitFor(() => expect(threads).toHaveBeenCalledTimes(2));
    expect(within(view).queryByRole("textbox")).toBeNull();
  });

  it("resolves the thread with Reply and resolve, and pushes back without resolving", async () => {
    const reply = vi.fn((_p: unknown, _r: PostReply) => Promise.resolve());
    // Claude suggests pushing back on Anna's thread; Jonas's has no suggestion, so R replies there.
    const suggest = () =>
      Promise.resolve<ThreadSuggestion[]>([{ thread: 2, step: "push back", why: "Support needs it.", reply: "" }]);
    open(synced([pull({ id: 1602 })]), undefined, { reply, suggest });
    const view = await screen.findByRole("region", { name: "Your PR !1602" });
    const first = await within(view).findByRole("listitem", { name: "Jonas B on AdminTable.tsx:48" });
    await within(view).findByText("suggest: push back");
    fireEvent.click(first);
    fireEvent.keyDown(view, { key: "r" });
    writeIn(within(first).getByRole("textbox"), "Done");
    pickResolve(first);
    expect(within(first).queryByRole("button", { name: /^Reply ?⌘|^Reply ?Ctrl/ })).toBeNull();
    fireEvent.keyDown(within(first).getByRole("textbox"), { key: "Enter", metaKey: true, repeat: true });
    expect(reply).not.toHaveBeenCalled();
    fireEvent.keyDown(within(first).getByRole("textbox"), { key: "Enter", metaKey: true });
    expect(reply).toHaveBeenLastCalledWith(expect.anything(), { thread: 1, text: "Done", resolve: true });

    const second = await within(view).findByRole("listitem", { name: "Anna L on AdminTable.tsx:12" });
    fireEvent.click(within(second).getByRole("button", { name: /^Push back/ }));
    const box = within(second).getByRole("textbox", { name: "Push back in thread 2" });
    expect(within(second).queryByRole("button", { name: "Ways to reply" })).toBeNull();
    writeIn(box, "Support needs it.");
    fireEvent.click(within(box.closest(".kd-review-box") as HTMLElement).getByRole("button", { name: /^Push back/ }));
    expect(reply).toHaveBeenLastCalledWith(expect.anything(), { thread: 2, text: "Support needs it.", resolve: false });
  });

  it("lets you pick Reply and resolve before you write, and sends nothing without words", async () => {
    const reply = vi.fn((_p: unknown, _r: PostReply) => Promise.resolve());
    open(synced([pull({ id: 1604 })]), undefined, { reply });
    const view = await screen.findByRole("region", { name: "Your PR !1604" });
    const first = await within(view).findByRole("listitem", { name: "Jonas B on AdminTable.tsx:48" });
    fireEvent.click(first);
    fireEvent.keyDown(view, { key: "r" });
    pickResolve(first);
    const send = within(first).getByRole("button", { name: /^Reply and resolve/ }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.keyDown(within(first).getByRole("textbox"), { key: "Enter", metaKey: true });
    expect(reply).not.toHaveBeenCalled();
    writeIn(within(first).getByRole("textbox"), "Done");
    fireEvent.click(send);
    expect(reply).toHaveBeenCalledExactlyOnceWith(expect.anything(), { thread: 1, text: "Done", resolve: true });
  });

  it("doesn't resolve a thread you push back on, though you had picked Reply and resolve in its box", async () => {
    const reply = vi.fn((_p: unknown, _r: PostReply) => Promise.resolve());
    const suggest = () =>
      Promise.resolve<ThreadSuggestion[]>([{ thread: 1, step: "push back", why: "Support needs it.", reply: "" }]);
    open(synced([pull({ id: 1605 })]), undefined, { reply, suggest });
    const view = await screen.findByRole("region", { name: "Your PR !1605" });
    await within(view).findByText("suggest: push back");
    const first = within(view).getByRole("listitem", { name: "Jonas B on AdminTable.tsx:48" });
    fireEvent.click(first);
    fireEvent.keyDown(view, { key: "r" });
    pickResolve(first);
    fireEvent.click(within(first).getByRole("button", { name: /^Push back/ }));
    const box = within(first).getByRole("textbox", { name: "Push back in thread 1" });
    writeIn(box, "Support needs it.");
    fireEvent.click(within(box.closest(".kd-review-box") as HTMLElement).getByRole("button", { name: /^Push back/ }));
    expect(reply).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      thread: 1,
      text: "Support needs it.",
      resolve: false,
    });
  });

  it("keeps what you write in another thread when a reply goes out meanwhile", async () => {
    let out: () => void = () => undefined;
    const reply = vi.fn(() => new Promise<void>((resolve) => (out = resolve)));
    const threads = vi.fn(() => Promise.resolve(THREADS));
    open(synced([pull({ id: 1604 })]), threads, { reply });
    const view = await screen.findByRole("region", { name: "Your PR !1604" });
    await within(view).findByRole("heading", { name: "3 comments to work through" });
    fireEvent.keyDown(view, { key: "r" });
    const first = within(view).getByRole("textbox", { name: "Reply in thread 1" });
    writeIn(first, "Fixed");
    fireEvent.keyDown(first, { key: "Enter", metaKey: true });
    fireEvent.keyDown(view, { key: "n" });
    fireEvent.keyDown(view, { key: "r" });
    const second = within(view).getByRole("textbox", { name: "Reply in thread 2" });
    writeIn(second, "Support needs it.");
    out();
    await waitFor(() => expect(threads).toHaveBeenCalledTimes(2));
    expect(within(view).getByRole<HTMLTextAreaElement>("textbox").value).toBe("Support needs it.");
  });

  it("keeps the text and says why when the reply wasn't posted", async () => {
    const reply = vi.fn(() => Promise.reject(new Error("Azure DevOps refused the sign-in: the reply wasn't posted.")));
    open(synced([pull({ id: 1603 })]), undefined, { reply });
    const view = await screen.findByRole("region", { name: "Your PR !1603" });
    const card = await within(view).findByRole("listitem", { name: "Jonas B on AdminTable.tsx:48" });
    fireEvent.keyDown(view, { key: "r" });
    const box = within(card).getByRole("textbox");
    writeIn(box, "Fixed");
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect((await within(card).findByRole("alert")).textContent).toContain("the reply wasn't posted");
    expect((within(card).getByRole("textbox") as HTMLTextAreaElement).value).toBe("Fixed");
  });
});

describe("pushing the fixes (plan M6, YP4)", () => {
  const ready = (fix: FixState | null) => vi.fn(() => Promise.resolve(fix));

  it("lists the fix sessions' commits and pushes them only when you press Push, then reads the branch again", async () => {
    const fixState = vi
      .fn()
      .mockResolvedValueOnce({ head: "c2", ahead: ["Pin Amount", "Fix the typo"], behind: 0 })
      .mockResolvedValue({ head: "c2", ahead: [], behind: 0 });
    const push = vi.fn(() => Promise.resolve());
    open(synced([pull({ id: 1701 })]), undefined, { fixState, push });
    const side = await screen.findByRole("region", { name: "Push" });
    const commits = await within(side).findByRole("list", { name: "Commits to push" });
    expect(
      within(commits)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Pin Amount", "Fix the typo"]);
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(within(side).getByRole("button", { name: "Push 2 commits" }));
    expect(push).toHaveBeenCalledWith({ organization: "contoso", repositoryId: "r-web-shop", id: 1701 }, "c2");
    expect(await within(side).findByText("Nothing to push: the fix branch matches feature/admin-col.")).toBeTruthy();
    expect(fixState).toHaveBeenCalledTimes(2);
  });

  it("holds Push when the branch moved on Azure DevOps, and offers to bring the new commits in", async () => {
    const bringIn = vi.fn(() => Promise.resolve());
    const push = vi.fn(() => Promise.resolve());
    open(synced([pull({ id: 1702 })]), undefined, {
      fixState: ready({ head: "c1", ahead: ["Pin Amount"], behind: 2 }),
      bringIn,
      push,
    });
    const side = await screen.findByRole("region", { name: "Push" });
    expect((await within(side).findByText(/moved on Azure DevOps/)).textContent).toContain("2 new commits");
    expect(within(side).queryByRole("button", { name: /^Push/ })).toBeNull();
    const bring = within(side).getByRole("button", { name: "Bring them in" });
    act(() => bring.focus());
    fireEvent.click(bring);
    expect(bringIn).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Your PR !1702" }));
  });

  it("keeps the focus in the view after Push, on Comments and on Files", async () => {
    const fixState = vi
      .fn()
      .mockResolvedValueOnce({ head: "c2", ahead: ["Pin Amount"], behind: 0 })
      .mockResolvedValue({ head: "c2", ahead: [], behind: 0 });
    const push = vi.fn(() => Promise.resolve());
    open(synced([pull({ id: 1705 })]), undefined, { fixState, push });
    const region = await screen.findByRole("region", { name: "Your PR !1705" });
    const side = await screen.findByRole("region", { name: "Push" });
    const pushButton = await within(side).findByRole("button", { name: "Push 1 commit" });
    act(() => pushButton.focus());
    fireEvent.click(pushButton);
    expect(document.activeElement).toBe(region);
    expect(await within(side).findByText("Nothing to push: the fix branch matches feature/admin-col.")).toBeTruthy();
    expect(document.activeElement).toBe(region);

    cleanup();
    open(synced([pull({ id: 1706 })]), undefined, {
      fixState: ready({ head: "c3", ahead: ["Pin Amount"], behind: 0 }),
      push,
    });
    fireEvent.click(await screen.findByRole("tab", { name: "Files · 6" }));
    const filesPanel = await screen.findByRole("tabpanel", { name: "Files" });
    const pushOnFiles = await within(screen.getByRole("region", { name: "Push" })).findByRole("button", {
      name: "Push 1 commit",
    });
    act(() => pushOnFiles.focus());
    fireEvent.click(pushOnFiles);
    expect(document.activeElement).toBe(filesPanel);
  });

  it("says why a push failed, and shows nothing to push before a fix starts", async () => {
    const push = vi.fn(() => Promise.reject(new Error("Azure DevOps refused the sign-in")));
    open(synced([pull({ id: 1703 })]), undefined, {
      fixState: ready({ head: "c1", ahead: ["Pin Amount"], behind: 0 }),
      push,
    });
    const side = await screen.findByRole("region", { name: "Push" });
    fireEvent.click(await within(side).findByRole("button", { name: "Push 1 commit" }));
    expect((await within(side).findByRole("alert")).textContent).toContain("refused the sign-in");
    cleanup();
    open(synced([pull({ id: 1704 })]), undefined, { fixState: ready(null) });
    const empty = await screen.findByRole("region", { name: "Push" });
    await waitFor(() => expect(within(empty).queryByText("Reading the fix branch…")).toBeNull());
    expect(within(empty).queryByRole("button")).toBeNull();
  });
});

describe("Waiting for Reviewer on your own pull request (#2246)", () => {
  const shown = async (inbox: Inbox, actions: Partial<YoursActions>) => {
    const threads = vi.fn(() => Promise.resolve(THREADS));
    const diff = vi.fn(() => Promise.resolve([CHANGED]));
    const { rerender } = render(view(inbox, threads, actions, diff));
    fireEvent.click(screen.getByRole("button", { name: /^Work through comments/ }));
    const own = await screen.findByRole("region", { name: /^Your PR/ });
    return { own, sync: (next: Inbox) => rerender(view(next, threads, actions, diff)) };
  };
  const button = (own: HTMLElement, name: RegExp) => within(own).findByRole("button", { name });

  it("isn't set by the second click of a double click, which began on Push", async () => {
    const setWaiting = vi.fn(() => Promise.resolve());
    const { own } = await shown(synced([pull({ id: 1800 })]), { setWaiting });
    const set = await button(own, /^Set Waiting for Reviewer/);
    fireEvent.click(set, { detail: 2 });
    expect(setWaiting).not.toHaveBeenCalled();
    fireEvent.click(set, { detail: 1 });
    expect(setWaiting).toHaveBeenCalledTimes(1);
  });

  it("is set by its key at once, stands there, and is taken off again", async () => {
    const setWaiting = vi.fn(() => Promise.resolve());
    const mine = pull({ id: 1801, tags: ["payments"] });
    const { own, sync } = await shown(synced([mine]), { setWaiting });
    (await button(own, /^Set Waiting for Reviewer/)).focus();
    fireEvent.keyDown(own, { key: "R", shiftKey: true, ctrlKey: true });
    const key = { organization: mine.organization, repositoryId: mine.repositoryId, id: 1801 };
    expect(setWaiting).toHaveBeenLastCalledWith(key, true);
    expect(screen.queryByRole("dialog")).toBeNull();
    // Before the next sync has it, with the focus where it was, so the view's keys still work.
    expect(document.activeElement).toBe(await button(own, /^Take off/));
    expect(within(own).getByText("Waiting for Reviewer")).toBeTruthy();
    sync(synced([{ ...mine, tags: ["payments", "Waiting for Reviewer"] }]));
    fireEvent.click(await button(own, /^Take off/));
    expect(setWaiting).toHaveBeenLastCalledWith(key, false);
    await button(own, /^Set Waiting for Reviewer/);
  });

  it("is set once while its key is held", async () => {
    const setWaiting = vi.fn(() => Promise.resolve());
    const { own } = await shown(synced([pull({ id: 1804 })]), { setWaiting });
    fireEvent.keyDown(own, { key: "R", shiftKey: true, ctrlKey: true });
    await button(own, /^Take off/);
    fireEvent.keyDown(own, { key: "R", shiftKey: true, ctrlKey: true, repeat: true });
    expect(setWaiting).toHaveBeenCalledTimes(1);
  });

  it("goes by the inbox again when a teammate took it off before the next sync", async () => {
    const { own } = await shown(synced([pull({ id: 1805 })]), { setWaiting: () => Promise.resolve() });
    vi.useFakeTimers();
    try {
      fireEvent.click(within(own).getByRole("button", { name: /^Set Waiting for Reviewer/ }));
      await act(() => vi.advanceTimersByTimeAsync(1000));
      within(own).getByRole("button", { name: /^Take off/ });
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      within(own).getByRole("button", { name: /^Set Waiting for Reviewer/ });
    } finally {
      vi.useRealTimers();
    }
  });

  it("follows the inbox when a teammate sets it, however they write it, or takes it off", async () => {
    const mine = pull({ id: 1802, tags: ["waiting for reviewer"] });
    const { own, sync } = await shown(synced([mine]), {});
    await button(own, /^Take off/);
    sync(synced([{ ...mine, tags: [] }]));
    await button(own, /^Set Waiting for Reviewer/);
  });

  it("says why it wasn't set, and offers it again", async () => {
    const setWaiting = () => Promise.reject(new Error("Azure DevOps answered 403: the tag wasn't set."));
    const { own } = await shown(synced([pull({ id: 1803 })]), { setWaiting });
    fireEvent.click(await button(own, /^Set Waiting for Reviewer/));
    expect((await within(own).findByRole("alert")).textContent).toContain("the tag wasn't set");
    await button(own, /^Set Waiting for Reviewer/);
  });
});

describe("Your PR on GitHub (plan GH6)", () => {
  const person = (id: string, name: string, vote: Reviewer["vote"], extra: Partial<Reviewer> = {}): Reviewer => ({
    ...{ id, name, vote, required: false },
    ...extra,
  });
  const hub = pull({
    ...{ host: "github", organization: "harbor", repositoryId: "501", repository: "web", id: 87 },
    url: "https://github.com/harbor/web/pull/87",
    reviewers: [
      person("jonas", "Jonas B", -5),
      person("anna", "Anna L", 0),
      person("mira", "Mira K", 0, { declined: true }),
      person("review-bot", "review-bot", 0, { declined: true, bot: true }),
    ],
    checks: {
      ...{ build: "passed", policies: { passed: 0, required: 1 } },
      list: [{ id: "r", name: "The review it needs", about: "votes", state: "running", blocking: true }],
    },
  });
  const summary = thread(8, "review-bot", "Two things to look at.", { status: "comment", path: null, line: null });
  const show = async (actions: Partial<YoursActions> = {}) => {
    const all = vi.fn(() => Promise.resolve([...THREADS, summary]));
    open(synced([hub]), all, actions);
    const view = await screen.findByRole("region", { name: "Your PR #87" });
    await within(view).findByRole("heading", { name: "3 comments to work through" });
    return view;
  };

  it("says its number, its reviews and where it opens in GitHub's words", async () => {
    const view = await show();
    const link = within(view).getByRole("link", { name: /^Open on GitHub/ });
    expect(link.getAttribute("href")).toBe(hub.url);
    const side = within(view).getByRole("complementary", { name: "Reviewers" });
    const said = [...side.querySelectorAll(".kd-yours-vote")].map((v) => v.textContent);
    expect(said).toEqual(["requested changes", "no review yet", "commented", "commented"]);
    fireEvent.click(within(view).getByRole("tab", { name: /^Checks/ }));
    expect(view.textContent).toContain("Jonas B waits for you, and Anna L has not reviewed yet.");
    expect(view.textContent).not.toContain("Azure DevOps");
  });

  it("counts what was said on the whole pull request for no thread that is resolved", async () => {
    const view = await show();
    expect(within(view).getByText("1 of 4 resolved")).toBeTruthy();
  });

  it("lists what was said on the whole pull request under the threads, to answer with one more comment", async () => {
    const mine = thread(9, "Sam K", "Look at the table first.", { status: "comment", path: null, line: null });
    mine.comments = mine.comments.map((c) => ({ ...c, authorId: "me" }));
    const reply = vi.fn(() => Promise.resolve());
    const all = vi.fn(() => Promise.resolve([...THREADS, summary, mine]));
    open(synced([hub]), all, { reply });
    const view = await screen.findByRole("region", { name: "Your PR #87" });
    await within(view).findByRole("heading", { name: "3 comments to work through" });
    const heading = within(view).getByRole("heading", { name: "Comments on the whole pull request" });
    const [yours, theirs] = within(heading.nextElementSibling as HTMLElement).getAllByRole("listitem");
    expect(within(yours as HTMLElement).queryByRole("button")).toBeNull();
    // After the three threads, J comes to it.
    for (let i = 0; i < 4; i++) fireEvent.keyDown(view, { key: "j" });
    expect(theirs?.getAttribute("aria-current")).toBe("true");
    fireEvent.keyDown(view, { key: "Enter" });
    writeIn(await within(view).findByRole("textbox"), "Both are fixed.");
    expect(within(view).queryByRole("button", { name: "Ways to reply" })).toBeNull();
    fireEvent.keyDown(within(view).getByRole("textbox"), { key: "Enter", metaKey: true });
    const sent = { thread: 8, text: "Both are fixed.", resolve: false, onWhole: true };
    await waitFor(() => expect(reply).toHaveBeenCalledWith(expect.objectContaining({ id: 87 }), sent));
  });

  it("names a picture in a comment, which only Azure DevOps' can be read, and asks nobody for it", async () => {
    const read = vi.fn(() => Promise.reject(new Error("The picture isn't in Azure DevOps")));
    const shot = thread(9, "Jonas B", "Cut off: ![Clipped](https://github.com/user-attachments/assets/1)");
    const threads = () => Promise.resolve([shot]);
    render(
      <ReadPictures value={read}>{view(synced([hub]), threads, {}, () => Promise.resolve([CHANGED]))}</ReadPictures>,
    );
    fireEvent.click(screen.getAllByRole("button", { name: /^Work through comments/ })[0] as HTMLElement);
    const page = await screen.findByRole("region", { name: "Your PR #87" });
    expect((await within(page).findByText("Clipped")).textContent).toBe("Clipped");
    expect(read).not.toHaveBeenCalled();
  });

  it("doesn't call a failed check optional", async () => {
    const failed = { id: "t", name: "test", about: "build", state: "failed", blocking: false } as const;
    const checks = { build: "failed", policies: { passed: 0, required: 0 }, list: [failed] } as const;
    open(
      synced([{ ...hub, checks: { ...checks, list: [failed] } }]),
      vi.fn(() => Promise.resolve(THREADS)),
    );
    const view = await screen.findByRole("region", { name: "Your PR #87" });
    fireEvent.click(within(view).getByRole("tab", { name: /^Checks/ }));
    within(view).getByRole("heading", { name: "1 check failed" });
    expect(within(view).getByRole("listitem", { name: "test" }).textContent).toBe("testfailed");
  });

  it("tells Claude its number, and to write nothing on GitHub", () => {
    const [asked] = THREADS;
    const build = { pipeline: "test", cause: null };
    for (const said of [fixMessage(hub, asked as PullThread), buildFixWords(hub, build)]) {
      expect(said).toContain('my pull request #87 "Show retry status');
      expect(said).toMatch(/Don't push and don't (write|reply) on GitHub/);
    }
  });
});

describe("Claude's next step on each thread (plan M6, YP5)", () => {
  const SUGGESTIONS: ThreadSuggestion[] = [
    { thread: 5, step: "one-line", why: "One-line fix; Claude can do it now.", reply: "" },
    { thread: 2, step: "answer", why: "Support needs it.", reply: "Support needs it, that is the point of #9020." },
    { thread: 1, step: "fix", why: "Pin Amount and let Retry shrink.", reply: "" },
  ];

  it("tags each card, sorts them by what they need, and gives each the button its step needs", async () => {
    const suggest = vi.fn(() => Promise.resolve(SUGGESTIONS));
    open(synced([pull({ id: 1901 })]), undefined, { suggest });
    const view = await screen.findByRole("region", { name: "Your PR !1901" });
    await within(view).findByText("Claude sorted them by what they need from you.", { exact: false });
    const cards = within(view).getAllByRole("listitem", { name: / on / });
    expect(cards.map((c) => c.getAttribute("aria-label"))).toEqual([
      "Jonas B on AdminTable.tsx:48",
      "Anna L on AdminTable.tsx:12",
      "Anna L on README.md",
      "You on The pull request",
    ]);
    const [fixCard, answerCard] = cards as [HTMLElement, HTMLElement];
    expect(fixCard.textContent).toContain("suggest: fix");
    expect(fixCard.textContent).toContain("Pin Amount and let Retry shrink.");
    expect(within(answerCard).getByText("suggest: answer")).toBeTruthy();
    expect(answerCard.textContent).toContain('Draft: "Support needs it, that is the point of #9020."');
    // One button per card, as the board draws it (YP9): the one its step needs.
    expect(
      cards.map((c) =>
        within(c)
          .getAllByRole("button")
          .map((b) => b.textContent?.replace("↵", "")),
      ),
    ).toEqual([["Fix in a session"], ["Reply"], ["Fix it"], ["Fix in a session"]]);
  });

  it("shows code in a next step as code, and leaves the backticks in the reply it drafts", async () => {
    const coded: ThreadSuggestion[] = [
      { thread: 2, step: "answer", why: "", reply: "See `retry`." },
      { thread: 1, step: "fix", why: "Pin `Amount`.", reply: "" },
    ];
    open(synced([pull({ id: 1901 })]), undefined, { suggest: () => Promise.resolve(coded) });
    const view = await screen.findByRole("region", { name: "Your PR !1901" });
    await within(view).findByText("Claude sorted them by what they need from you.", { exact: false });
    const codes = () => [...view.querySelectorAll(".kd-yours-claude code")].map((c) => c.textContent);
    expect(codes()).toEqual(["Amount", "retry"]);
    fireEvent.click(within(view).getByRole("button", { name: /^Reply/ }));
    expect(within(view).getByRole("textbox").innerHTML).toContain("See <code>retry</code>.");
  });

  it("opens Reply with Claude's draft on ↵ for an answer, and posts only what you send", async () => {
    const reply = vi.fn((_p: unknown, _r: PostReply) => Promise.resolve());
    const fix = vi.fn(() => Promise.resolve("s-1"));
    open(synced([pull({ id: 1902 })]), undefined, { suggest: () => Promise.resolve(SUGGESTIONS), reply, fix });
    const view = await screen.findByRole("region", { name: "Your PR !1902" });
    await within(view).findByText("suggest: answer");
    fireEvent.keyDown(view, { key: "n" });
    fireEvent.keyDown(view, { key: "Enter" });
    expect(fix).not.toHaveBeenCalled();
    const box = within(view).getByRole("textbox", { name: "Reply in thread 2" }) as HTMLTextAreaElement;
    expect(heldBy(box)).toBe("Support needs it, that is the point of #9020.");
    expect(reply).not.toHaveBeenCalled();
    writeIn(box, "Support needs it; finance doesn't.");
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(reply).toHaveBeenCalledWith(expect.anything(), {
      thread: 2,
      text: "Support needs it; finance doesn't.",
      resolve: false,
    });
  });

  it("says why there are no next steps, and keeps the threads oldest first", async () => {
    const suggest = vi.fn(() =>
      Promise.reject(new Error("Settings › Accounts has Claude read no code in this repository")),
    );
    open(synced([pull({ id: 1903 })]), undefined, { suggest });
    const view = await screen.findByRole("region", { name: "Your PR !1903" });
    expect((await within(view).findByText(/no next steps from Claude/)).textContent).toContain(
      "has Claude read no code",
    );
    expect(within(view).queryByText(/^suggest:/)).toBeNull();
  });
});

describe("Fix it for a one-line change (plan M6, YP6)", () => {
  const oneLine: ThreadSuggestion[] = [
    { thread: 5, step: "one-line", why: "One-line fix; Claude can do it now.", reply: "" },
  ];

  it("starts the fix session with the short ask, and the card follows it to done in session", async () => {
    const fix = vi.fn((_p: unknown, _t: PullThread, _o: boolean) => Promise.resolve("s-7"));
    let ring: RingState | null = "working";
    open(synced([pull({ id: 2001 })]), undefined, {
      suggest: () => Promise.resolve(oneLine),
      fix,
      ringOf: (id) => (id === "s-7" ? ring : null),
    });
    const view = await screen.findByRole("region", { name: "Your PR !2001" });
    const card = await within(view).findByRole("listitem", { name: "Anna L on README.md" });
    await within(card).findByText("suggest: one-line");
    // Fix it is Fix in a session with a shorter ask, so the card doesn't offer both.
    expect(within(card).queryByRole("button", { name: /Fix in a session/ })).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: /^Fix it/ }));
    expect(fix).toHaveBeenCalledWith(expect.objectContaining({ id: 2001 }), THREADS[4], true);
    expect(await within(card).findByText("working in a session")).toBeTruthy();
    ring = "idle";
    // The window re-renders when a session's ring changes; moving to the next card does the same here.
    fireEvent.keyDown(view, { key: "n" });
    expect(await within(card).findByText("done in session")).toBeTruthy();
  });

  it("asks a one-line fix session for just that change", () => {
    const message = fixMessage(pull(), THREADS[4] as PullThread, true);
    expect(message).toContain("It is a one-line change: make just that change, nothing around it");
    expect(message).toContain("Don't push and don't reply in Azure DevOps.");
  });
});

describe("opening your own pull request sees its comments (plan M6, YP8)", () => {
  it("tells main once it opens, and says so when that fails", async () => {
    const seen = vi.fn((_p: unknown) => Promise.reject(new Error("Azure DevOps refused the sign-in")));
    open(synced([pull({ id: 2101 })]), undefined, { seen });
    const view = await screen.findByRole("region", { name: "Your PR !2101" });
    expect(seen).toHaveBeenCalledWith({ organization: "contoso", repositoryId: "r-web-shop", id: 2101 });
    expect((await within(view).findByRole("alert")).textContent).toContain("Needs you may still list");
  });

  it("opens on the thread Needs you asked for", async () => {
    render(
      <PullsView
        onReviewing={() => undefined}
        inbox={synced([pull({ id: 2102 })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([])}
        iterations={() => Promise.resolve([])}
        pushRead={() => Promise.reject(new Error("no"))}
        lines={() => Promise.resolve([])}
        threads={() => Promise.resolve(THREADS)}
        post={() => Promise.reject(new Error("no"))}
        merge={() => Promise.reject(new Error("nothing merges here"))}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        startOwn={() => undefined}
        starting={[]}
        at={{ open: { key: "contoso/r-web-shop/2102", asReviewer: false, thread: 2 } }}
        yours={{
          fix: () => Promise.reject(new Error("no")),
          reply: () => Promise.reject(new Error("no")),
          fixState: () => Promise.resolve(null),
          push: () => Promise.reject(new Error("no")),
          bringIn: () => Promise.reject(new Error("no")),
          setWaiting: () => Promise.reject(new Error("no")),
          markReady: () => Promise.reject(new Error("no")),
          leftHere: () => Promise.reject(new Error("no")),
          failedBuilds: [],
          buildsTrouble: () => null,
          fixBuild: () => Promise.reject(new Error("no")),
          suggest: () => Promise.resolve([]),
          ringOf: () => null,
          seen: () => Promise.resolve(),
          read: () => Promise.resolve(),
          onOpenSession: () => undefined,
        }}
      />,
    );
    const view = await screen.findByRole("region", { name: "Your PR !2102" });
    await within(view).findByRole("heading", { name: "3 comments to work through" });
    expect(view.querySelector("[aria-current='true']")?.getAttribute("aria-label")).toBe("Anna L on AdminTable.tsx:12");
  });

  it("opens Your PR card places, comment path:line links, and Files headers in Antigravity when a checkout is mapped", async () => {
    const openFile = vi.fn(async () => undefined);
    const prev = (window as unknown as { moonvane?: unknown }).moonvane;
    const stubCheckouts = (checkouts: Record<string, string>) => {
      (window as unknown as { moonvane?: unknown }).moonvane = {
        pulls: {
          openFile,
          viewed: () => Promise.resolve([]),
          onRepoCheckouts: (fn: (map: Record<string, string>) => void) => {
            fn(checkouts);
            return () => {};
          },
        },
      };
    };
    const threadsWithRef = [
      thread(1, "Jonas B", "See `src/layout.css:14` too.", { path: "src/AdminTable.tsx", line: 48 }),
    ];
    try {
      // Without a configured checkout, no Open in Antigravity button appears.
      stubCheckouts({});
      open(
        synced([pull()]),
        vi.fn(() => Promise.resolve(threadsWithRef)),
      );
      await screen.findByRole("heading", { name: "1 comment to work through" });
      expect(screen.queryByRole("button", { name: /Open in Antigravity/ })).toBeNull();
      expect(screen.queryByRole("button", { name: /Open src\/layout\.css/ })).toBeNull();

      // With a configured checkout, card file place, comment link, and Files diff header all open via pulls.openFile.
      cleanup();
      stubCheckouts({ "contoso/r-web-shop": "/Users/me/web-shop" });
      open(
        synced([pull()]),
        vi.fn(() => Promise.resolve(threadsWithRef)),
      );
      await screen.findByRole("heading", { name: "1 comment to work through" });

      fireEvent.click(screen.getByRole("button", { name: "Open in Antigravity: AdminTable.tsx:48" }));
      expect(openFile).toHaveBeenLastCalledWith("contoso/r-web-shop", "src/AdminTable.tsx", 48);

      fireEvent.click(screen.getByRole("button", { name: "Open src/layout.css line 14 in Antigravity" }));
      expect(openFile).toHaveBeenLastCalledWith("contoso/r-web-shop", "src/layout.css", 14);

      fireEvent.click(screen.getByRole("tab", { name: /^Files/ }));
      fireEvent.click(await screen.findByRole("button", { name: "Open in Antigravity: src/AdminTable.tsx" }));
      expect(openFile).toHaveBeenLastCalledWith("contoso/r-web-shop", "src/AdminTable.tsx", 48);
    } finally {
      (window as unknown as { moonvane?: unknown }).moonvane = prev;
    }
  });
});

describe("a fix session's first message", () => {
  it("names the pull request and quotes every comment in the thread, and says not to push or reply", () => {
    const t = thread(1, "Jonas B", "", {
      comments: [
        { id: 1, author: "Jonas B", text: "Amount gets clipped\nat 1280px.", published: "" },
        { id: 2, author: "Sam K", text: "Which browser?", published: "" },
      ],
    });
    const message = fixMessage(pull(), t);
    expect(message).toContain('pull request !1507 "Show retry status on the admin page" (feature/admin-col → main)');
    expect(message).toContain("Jonas B on src/AdminTable.tsx, line 48:\n> Amount gets clipped\n> at 1280px.");
    expect(message).toContain("Sam K replied:\n> Which browser?");
    expect(message).toContain("commit it");
    expect(message).toContain("Don't push and don't reply");
  });

  it("says that the comment is your own", () => {
    const mine = thread(4, "Sam K", "");
    mine.comments = [{ id: 1, author: "Sam K", authorId: "me", text: "Misspelled.", published: "" }];
    expect(fixMessage(pull(), mine)).toMatch(/^Fix what my own comment says on my pull request !1507/);
    expect(fixMessage(pull(), THREADS[0] as PullThread)).toMatch(/^Fix a reviewer's comment on my pull request/);
  });

  it("says when a thread is on the whole pull request", () => {
    expect(fixMessage(pull(), thread(4, "Anna L", "Split this PR?", { path: null, line: null }))).toContain(
      "Anna L on the whole pull request:",
    );
  });
});

const policy = (name: string, about: Policy["about"], state: Policy["state"], over: Partial<Policy> = {}): Policy => ({
  ...{ id: name, name, about, state, blocking: true },
  ...over,
});
const checks = (...list: Policy[]): Checks => ({ build: "failed", policies: { passed: 0, required: 0 }, list });
const FAILED: ExplainedBuild = {
  ...{
    organization: "contoso",
    project: "Shop",
    repositoryId: "r-web-shop",
    repository: "web-shop",
    id: 7,
    pull: 1507,
  },
  ...{ pipeline: "web", items: [], branch: "feature/admin-col", commit: "abc" },
  finished: "2026-12-17T11:25:00Z",
  url: "https://dev.azure.com/contoso/Shop/_build/results?buildId=7",
  step: { name: "npm test", log: "86 passed, 1 failed\n##[error]exit code 1", cut: false, page: "&view=logs" },
  cause: { state: "read", cause: { title: "a test", why: "A test still expects 8 columns." } },
};

describe("Checks of your own pull request (#2077)", () => {
  const openChecks = async (of: Partial<InboxPull>, actions: Partial<YoursActions> = {}) => {
    open(synced([pull(of)]), undefined, actions);
    const region = await screen.findByRole("region", { name: /^Your PR/ });
    await screen.findByRole("tab", { name: "Comments · 3" });
    fireEvent.click(screen.getByRole("tab", { name: /^Checks/ }));
    return { region, panel: within(screen.getByRole("tabpanel", { name: "Checks" })) };
  };
  const cards = () =>
    within(screen.getByRole("tabpanel", { name: "Checks" }))
      .getAllByRole("listitem")
      .map((c) => c.querySelector(".kd-yours-said")?.textContent);
  const foot = () => document.querySelector(".kd-keys-bar-hints")?.textContent;

  it("lists what stops the merge first, each with its state and what it waits for", async () => {
    const list = checks(
      policy("Work items", "other", "passed"),
      policy("Lint", "build", "failed", { blocking: false, build: 9 }),
      policy("Comments", "other", "running"),
      policy("Reviewers", "votes", "failed"),
      policy("CI", "build", "failed", { build: 7 }),
    );
    const { panel } = await openChecks({ checks: list }, { failedBuilds: [FAILED] });
    expect(panel.getByRole("heading", { name: "3 checks stop the merge" })).toBeTruthy();
    expect(panel.getByText("1 of 5 passed")).toBeTruthy();
    expect(cards()).toEqual([
      "Reviewersmust pass · not metJonas B waits for you, and Anna L has not voted yet.",
      "CImust pass · failed 35m ago on abcA test still expects 8 columns.86 passed, 1 failed\nexit code 1\nOpen the log ↗",
      "Commentsmust pass · waiting",
      "Lintoptional · failed",
      "Work itemsmust pass · passedNothing to do.",
    ]);
    expect(panel.getByRole("link", { name: "Open the log ↗" }).getAttribute("href")).toBe(`${FAILED.url}&view=logs`);
  });

  it("fixes a failed build and opens its log from the card's right-click menu, and has none where there is no build", async () => {
    const list = checks(policy("CI", "build", "failed", { build: 7 }), policy("Lint", "build", "passed"));
    const fixBuild = vi.fn(() => new Promise<string>(() => undefined));
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    const { panel } = await openChecks(
      { id: 1509, checks: list },
      { failedBuilds: [{ ...FAILED, pull: 1509 }], fixBuild },
    );
    fireEvent.contextMenu(panel.getByRole("listitem", { name: "Lint" }));
    expect(screen.queryByRole("menu")).toBeNull();
    const ci = panel.getByRole("listitem", { name: "CI" });
    let menu = await rightClick(ci, /^CI$/);
    expect(menu.rows).toEqual(["Fix in a session↵", "Open the log"]);
    menu.pick(/^Open the log/);
    expect(opened).toHaveBeenCalledWith(`${FAILED.url}&view=logs`, "_blank", "noopener");
    opened.mockRestore();
    menu = await rightClick(ci, /^CI$/);
    menu.pick(/^Fix in a session/);
    expect(fixBuild).toHaveBeenCalledOnce();
  });

  it("shows no other build than the policy's, and no commit you never pushed", async () => {
    const of = { checks: checks(policy("CI", "build", "failed", { build: 7 })) };
    // Nor one from before the latest push, or of the branch alone, which has another number.
    const others = [
      { ...FAILED, pull: 1 },
      { ...FAILED, organization: "fabrikam" },
      { ...FAILED, id: 6 },
    ];
    await openChecks(of, { failedBuilds: others });
    expect(cards()).toEqual(["CImust pass · failed"]);
    expect(foot()).not.toContain("act");
    cleanup();
    await openChecks(of, { failedBuilds: [{ ...FAILED, commit: "f".repeat(40) }] });
    expect(cards()[0]).toContain("failed 35m agoA test");
  });

  it("shows a failed job's log on GitHub on that job's own check, and only the way to another service's", async () => {
    const at = { organization: "harbor/web", project: "web", repositoryId: "501", repository: "web", pull: 87 };
    const url = "https://github.com/harbor/web/actions/runs/7";
    const run = { ...FAILED, ...at, url, step: { ...FAILED.step, page: "/job/70#step:3:1" } } as ExplainedBuild;
    const scan: ExplainedBuild = {
      ...{ ...FAILED, ...at, id: 0, pipeline: "Scan", elsewhere: true, step: null, cause: null },
      url: "https://scan.example/1",
    };
    const failed = (name: string, over: Partial<Policy>) =>
      policy(name, "build", "failed", { blocking: false, ...over });
    const list = checks(
      failed("test", { build: 7, job: 70 }),
      failed("test, again", { build: 7, job: 700 }),
      failed("Scan", {}),
    );
    const on = { host: "github", organization: "harbor", repository: "web", repositoryId: "501", id: 87 } as const;
    // The same number in a repository of another owner is another pull request.
    const others = [{ ...run, organization: "else/web" }, run, scan];
    const { panel } = await openChecks({ ...on, checks: list }, { failedBuilds: others });
    expect(cards()).toEqual([
      "testfailed 35m ago on abcA test still expects 8 columns.86 passed, 1 failed\nexit code 1\nOpen the log ↗",
      "test, againfailed",
      "Scanfailed 35m ago on abcAnother service ran this check, and only its own page says why it failed.Open the check ↗",
    ]);
    expect(panel.getByRole("link", { name: "Open the log ↗" }).getAttribute("href")).toBe(`${url}/job/70#step:3:1`);
    expect(panel.getByRole("button", { name: /^Fix in a session/ })).toBeTruthy();
  });

  it("picks with J and K, and ↵ sends the picked build to the session, then opens that", async () => {
    const fixBuild = vi.fn(() => Promise.resolve("s-7"));
    const onOpenSession = vi.fn();
    const list = checks(policy("CI", "build", "failed", { build: 7 }), policy("Reviewers", "votes", "failed"));
    const { region, panel } = await openChecks({ checks: list }, { failedBuilds: [FAILED], fixBuild, onOpenSession });
    expect(panel.getByText("Fixes go to its session; nothing is pushed or posted until you say so.")).toBeTruthy();
    // Not the tab you clicked, whose ↵ would be its own.
    expect(document.activeElement).toBe(region);
    fireEvent.keyDown(region, { key: "j" });
    expect(panel.getByRole("listitem", { current: true }).getAttribute("aria-label")).toBe("Reviewers");
    expect(foot()).not.toContain("act");
    fireEvent.keyDown(region, { key: "Enter" });
    expect(fixBuild).not.toHaveBeenCalled();
    fireEvent.keyDown(region, { key: "k" });
    expect(foot()).toContain("↵act");
    fireEvent.keyDown(region, { key: "Enter" });
    expect(fixBuild).toHaveBeenCalledWith(expect.objectContaining({ id: 1507 }), FAILED, FAILED.step);
    await panel.findByText("working in a session");
    fireEvent.click(panel.getByRole("button", { name: /^Fix in a session/ }));
    expect(onOpenSession).toHaveBeenCalledWith("s-7");
    expect(fixBuild).toHaveBeenCalledTimes(1);
  });

  it("offers no fix, and doesn't speak of one, where Claude may not read the code", async () => {
    const of = { checks: checks(policy("CI", "build", "failed", { build: 7 })) };
    const { panel } = await openChecks(of, { failedBuilds: [{ ...FAILED, cause: null }] });
    expect(panel.queryByRole("button")).toBeNull();
    expect(panel.queryByText(/Fixes go to its session/)).toBeNull();
    cleanup();
    await openChecks(of, { buildsTrouble: () => "The token can't read your builds." });
    expect(cards()).toEqual(["CImust pass · failedCouldn't read why it failed: The token can't read your builds."]);
  });

  it("says when nothing stops the merge, when there are no checks, and why they couldn't be read", async () => {
    const passed = await openChecks({ checks: checks(policy("CI", "build", "passed")) });
    expect(passed.panel.getByRole("heading", { name: "No check stops the merge" })).toBeTruthy();
    cleanup();
    const none = await openChecks({ checks: checks() });
    expect(none.panel.getByText("This pull request has no checks.")).toBeTruthy();
    expect(foot()).toBe("⇥switch tabEscpull requests");
    cleanup();
    const unread = await openChecks({ checks: { error: "it answered 503" } });
    expect(unread.panel.getByRole("alert").textContent).toContain("it answered 503");
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Checks");
  });

  it("says whose votes are missing", () => {
    const by = (name: string, vote: Reviewer["vote"]): Reviewer => ({ id: name, name, vote, required: false });
    expect(votesLine([])).toBe("No one is asked to review yet.");
    expect(votesLine([by("Ana", 0), by("Bo", 0), { ...by("Cy", 0), declined: true }])).toBe(
      "Ana and Bo have not voted yet.",
    );
    expect(votesLine([by("Ana", -10), by("Bo", -5), by("Cy", 0), by("Di", 10)])).toBe(
      "Ana rejected it, Bo waits for you, and Cy has not voted yet.",
    );
    expect(votesLine([by("Ana", 10)])).toBe("Everyone asked has approved, and it needs more approvals.");
  });

  it("asks the session for the fix, and not to push it", () => {
    const words = buildFixWords(pull(), FAILED);
    expect(words).toContain("The build web failed on my pull request !1507");
    expect(words).toContain("Fix the cause Claude found");
    expect(words).toContain("Don't push");
    expect(buildFixWords(pull(), { ...FAILED, cause: { state: "reading" } })).toContain("Fix the cause on this branch");
  });
});

describe("Iterations of your own pull request (#2077)", () => {
  const push = (id: number, over: Partial<PullIteration> = {}): PullIteration => ({
    id,
    author: "Sam K",
    authorId: "me",
    created: "2026-12-17T11:00:00Z",
    head: `${id}`.repeat(40),
    commits: [{ id: `c${id}`, message: `Commit ${id}` }],
    files: 1,
    paths: [],
    reviewed: false,
    ...over,
  });
  const REF = { organization: "contoso", repositoryId: "r-web-shop", id: 1507 };
  const all = () => Promise.resolve([push(1), push(2), push(3)]);
  const show = async (iterations: () => Promise<PullIteration[]>, diff = vi.fn(() => Promise.resolve([CHANGED]))) => {
    const threads = () => Promise.resolve(THREADS);
    const page = (inbox: Inbox) => view(inbox, threads, {}, diff, { iterations });
    const { rerender } = render(page(synced([pull()])));
    fireEvent.click(screen.getByRole("button", { name: /^Work through comments/ }));
    await screen.findByRole("tab", { name: "Comments · 3" });
    return { diff, sync: (next: InboxPull) => rerender(page(synced([next]))) };
  };
  const tab = (name: RegExp) => screen.getByRole("tab", { name });
  /** The list is on the page before its effects have run, which read the change and take the focus. */
  const list = async () => {
    const found = await screen.findByRole("navigation", { name: "Pushes" });
    await act(async () => undefined);
    return found;
  };
  const press = (key: string) => fireEvent.keyDown(document.activeElement as Element, { key });
  const comparing = () => screen.getByText(/^Comparing/).textContent;

  it("reads the pushes when the tab opens, and again only once there is another", async () => {
    const iterations = vi.fn(all);
    const { sync } = await show(iterations);
    expect(iterations).not.toHaveBeenCalled();
    expect(tab(/^Iterations/).textContent).toBe("Iterations");
    fireEvent.click(tab(/^Iterations/));
    await list();
    expect(iterations).toHaveBeenCalledWith(REF);
    expect(tab(/^Iterations/).textContent).toBe("Iterations · 3");
    expect(screen.getByRole("tabpanel", { name: "Iterations" })).toBeTruthy();
    sync(pull());
    fireEvent.click(tab(/^Files/));
    fireEvent.click(tab(/^Iterations/));
    await list();
    expect(iterations).toHaveBeenCalledTimes(1);
    sync(pull({ head: "def" }));
    await waitFor(() => expect(iterations).toHaveBeenCalledTimes(2));
  });

  it("keeps the list and what you picked in it while another push is read", async () => {
    let arrive = (_: PullIteration[]): void => undefined;
    const later = new Promise<PullIteration[]>((resolve) => {
      arrive = resolve;
    });
    const iterations = vi.fn(() => later).mockImplementationOnce(all);
    const { sync } = await show(iterations);
    fireEvent.click(tab(/^Iterations/));
    await list();
    for (const key of ["j", "j", "f"]) press(key);
    sync(pull({ head: "def" }));
    expect(comparing()).toBe("Comparing 1 → 3");
    await act(async () => arrive([push(1), push(2), push(3), push(4)]));
    expect(tab(/^Iterations/).textContent).toBe("Iterations · 4");
    expect(comparing()).toBe("Comparing 1 → 3");
  });

  it("compares the last push with the one before, and says which are yours by account", async () => {
    // Someone else with your display name.
    const { diff } = await show(() => Promise.resolve([push(1), push(2, { authorId: "other" }), push(3)]));
    fireEvent.click(tab(/^Iterations/));
    const pushes = within(await list());
    expect(comparing()).toBe("Comparing 2 → 3");
    expect(diff).toHaveBeenCalledWith(REF, { from: 2, to: 3 });
    expect(pushes.getByRole("button", { name: /Iteration 3/ }).textContent).toContain("You pushed 1 commit");
    expect(pushes.getByRole("button", { name: /Iteration 2/ }).textContent).toContain("Sam K pushed 1 commit");
    expect(pushes.getByRole("button", { name: /Iteration 1/ }).textContent).toContain("You opened the PR");
    // Claude reads a teammate's pushes, not yours.
    const tabpanel = screen.getByRole("tabpanel", { name: "Iterations" });
    expect(within(tabpanel).queryByText(/Claude/)).toBeNull();
  });

  it("compares the only push with the target branch", async () => {
    await show(() => Promise.resolve([push(1)]));
    fireEvent.click(tab(/^Iterations/));
    await list();
    expect(comparing()).toBe("Comparing main → 1");
  });

  it("says why the pushes couldn't be read, and reads them again when the tab opens again", async () => {
    const iterations = vi.fn(all).mockRejectedValueOnce(new Error("Azure DevOps answered 503"));
    await show(iterations);
    fireEvent.click(tab(/^Iterations/));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't read the pushes: Azure DevOps answered 503");
    expect(document.querySelector(".kd-keys-bar-hints")?.textContent).not.toContain("from");
    fireEvent.click(tab(/^Files/));
    fireEvent.click(tab(/^Iterations/));
    await list();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("picks the pushes with its keys, shows them in Files, and goes back to every change", async () => {
    const { diff } = await show(all);
    fireEvent.click(tab(/^Iterations/));
    await list();
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Iterations tab" }));
    expect(document.querySelector(".kd-keys-bar-hints")?.textContent).toContain("JKmoveFfromTto↵FilesAall changes");
    press("j");
    press("j");
    press("f");
    expect(comparing()).toBe("Comparing 1 → 3");
    diff.mockClear();
    press("Enter");
    expect(tab(/^Files/).getAttribute("aria-selected")).toBe("true");
    expect(await screen.findByText(/^Iteration 1 → 3/)).toBeTruthy();
    expect(diff.mock.calls).toEqual([[REF, { from: 1, to: 3 }]]);
    diff.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "All changes" }));
    await waitFor(() => expect(diff.mock.calls).toEqual([[REF]]));
    expect(screen.queryByText(/^Iteration 1 → 3/)).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("tabpanel", { name: "Files" }));
  });

  it("offers every change where nothing changed between the pushes", async () => {
    await show(
      all,
      vi.fn(() => Promise.resolve([])),
    );
    fireEvent.click(tab(/^Iterations/));
    await list();
    press("Enter");
    expect(await screen.findByText("Nothing changed between these pushes.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "All changes" })).toBeTruthy();
  });

  it("keeps the focus in the view on ⇥, and on the tab while the arrows step", async () => {
    await show(all);
    fireEvent.click(tab(/^Iterations/));
    await list();
    press("Tab");
    expect(tab(/^Comments/).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Your PR !1507" }));
    cleanup();
    await show(all);
    act(() => tab(/^Comments/).focus());
    press("ArrowLeft");
    await list();
    expect(document.activeElement).toBe(tab(/^Iterations/));
  });
});
