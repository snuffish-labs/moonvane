// @vitest-environment jsdom
import type { Inbox, InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReviewSession } from "../src/renderer/pulls/ReviewSession.js";
import "./setup-ui-sdk.js";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const pull = (id: number): InboxPull => ({
  organization: "contoso",
  project: "Shop",
  repository: "web-shop",
  projectId: "p-shop",
  repositoryId: "r-web-shop",
  id,
  title: `Change ${id}`,
  author: { id: "anna", name: "Anna Lind" },
  created: "2026-12-16T10:00:00Z",
  draft: false,
  source: `feature/${id}`,
  target: "main",
  head: "abc",
  reviewers: [],
  stats: { files: 1, added: 1, removed: 0 },
  tags: [],
  about: { description: "", workItems: [], titlesError: null },
  checks: { build: "passed", policies: { passed: 0, required: 0 }, list: [] },
  url: "https://dev.azure.com/contoso/Shop/_git/web-shop/pullrequest/1",
  me: "me",
  askedAs: "me",
  group: "waiting",
  firstRead: null,
  toWorkThrough: null,
});
const synced = (pulls: InboxPull[], failed?: string): Inbox => ({
  state: "synced",
  at: "2026-12-16T11:58:00Z",
  pulls,
  failures: failed ? [{ organization: "contoso", error: failed, partial: false }] : [],
  error: null,
});
const changed: FileDiff = {
  path: "package.json",
  status: "modified",
  binary: false,
  added: 1,
  removed: 0,
  blob: "b1",
  hunks: [
    { oldStart: 1, oldLines: 0, newStart: 1, newLines: 1, section: "", lines: [{ kind: "add", new: 1, text: "{}" }] },
  ],
};

type Props = ComponentProps<typeof ReviewSession>;
const base = (id: number): Omit<Props, "el"> => ({
  id: String(id),
  pull: { ...pull(id) },
  inbox: synced([pull(1), pull(2)]),
  now: Date.parse("2026-12-16T12:00:00Z"),
  shown: true,
  stopped: null,
  onStart: vi.fn(),
  onReviewing: vi.fn(),
  onBack: vi.fn(),
  diff: async () => [changed],
  iterations: async () => [],
  pushRead: () => Promise.reject(new Error("No read")),
  ask: () => Promise.reject(new Error("No answer")),
  lines: async () => ["{}"],
  threads: async () => [],
  post: () => Promise.reject(new Error("No post")),
});

/** A session's box on the stage, with its review drawn in it. */
function Box(props: Omit<Props, "el">) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  return (
    <>
      <div ref={setEl} />
      {el && <ReviewSession {...props} el={el} />}
    </>
  );
}
const review = (id: number) => screen.findByRole("region", { name: `Review !${id}` });

describe("a review session's view", () => {
  it("goes to a file and to Ask Claude in its own review, not in another one in the page", async () => {
    render(
      <>
        <Box {...base(1)} shown={false} />
        <Box {...base(2)} />
      </>,
    );
    const mine = await review(2);
    await within(await review(1)).findByRole("article", { name: "package.json" });
    const file = await within(mine).findByRole("article", { name: "package.json" });
    fireEvent.click(within(mine).getByTitle("package.json"));
    expect(document.activeElement).toBe(file);
    fireEvent.keyDown(mine, { key: "l", metaKey: true });
    fireEvent.keyDown(mine, { key: "l", ctrlKey: true });
    expect(mine.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.className).toContain("kd-ask-input");
  });

  it("keeps the review, and what is typed in it, while a sync can't read the organization", async () => {
    const view = render(<Box {...base(1)} />);
    await within(await review(1)).findByRole("article", { name: "package.json" });
    const box = screen.getByPlaceholderText(/^Ask Claude about this PR/);
    fireEvent.change(box, { target: { value: "Why this?" } });
    view.rerender(<Box {...base(1)} inbox={synced([], "timed out")} />);
    expect(screen.getByRole("alert").textContent).toContain("timed out");
    expect(screen.getByDisplayValue("Why this?")).toBe(box);
    // Read again without the pull request: it is gone.
    view.rerender(<Box {...base(1)} inbox={synced([])} />);
    expect(screen.queryByDisplayValue("Why this?")).toBeNull();
    expect(screen.getByText(/^It isn't in your inbox any more/)).toBeTruthy();
  });

  it("says that its session stopped and why, and starts it again", async () => {
    const onStart = vi.fn();
    render(<Box {...base(1)} stopped="git fetch failed" onStart={onStart} />);
    await review(1);
    expect(screen.getByRole("alert").textContent).toContain("git fetch failed");
    fireEvent.click(screen.getByRole("button", { name: "Start again" }));
    expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
  });

  it("takes the focus as it opens, but not from what you type in meanwhile", async () => {
    const page = (inbox: Inbox) => (
      <>
        <input aria-label="Palette" />
        <Box {...base(1)} inbox={inbox} />
      </>
    );
    const view = render(page({ state: "syncing" }));
    expect(document.activeElement).toBe(await review(1));
    const typed = screen.getByRole("textbox", { name: "Palette" });
    typed.focus();
    view.rerender(page(synced([pull(1)])));
    await screen.findByRole("article", { name: "package.json" });
    expect(document.activeElement).toBe(typed);
  });

  it("puts Finish review away while another view is shown", async () => {
    const view = render(<Box {...base(1)} />);
    await within(await review(1)).findByRole("article", { name: "package.json" });
    fireEvent.click(screen.getByRole("button", { name: /^Finish review/ }));
    const sheet = () => screen.queryByRole("dialog", { name: /^Finish review/ });
    expect(sheet()).toBeTruthy();
    view.rerender(<Box {...base(1)} shown={false} />);
    await act(async () => undefined);
    expect(sheet()).toBeNull();
  });
});
