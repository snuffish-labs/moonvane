// @vitest-environment jsdom
import type { PullThread } from "@moonvane/azure-devops/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PullDraft } from "../../../src/renderer/pulls/drafts.js";
import { ThreadsTab } from "../../../src/renderer/pulls/Threads.js";
import "../../helpers/setup-ui-sdk.js";

afterEach(cleanup);

const NOW = Date.parse("2026-12-16T12:00:00Z");

const thread = (id: number, over: Partial<PullThread> = {}): PullThread => ({
  id,
  status: "active",
  path: `src/f${id}.ts`,
  line: 7,
  removed: false,
  comments: [{ id: 1, author: "Anna Lind", text: `Comment ${id}`, published: "2026-12-16T10:00:00Z" }],
  iteration: null,
  ...over,
});

function tab(over: Partial<ComponentProps<typeof ThreadsTab>> = {}) {
  const calls = {
    onSettle: vi.fn(),
    onShow: vi.fn(),
    onReply: vi.fn(),
    onReplyWith: vi.fn(),
    onDiscard: vi.fn(),
  };
  render(
    <ThreadsTab
      threads={[thread(1), thread(2)]}
      drafts={[]}
      files={[]}
      isLost={() => false}
      pushes={[]}
      pushRead={() => Promise.reject(new Error("no read"))}
      now={NOW}
      me="me"
      host="Azure DevOps"
      thread={(t) => <p>Thread {t.id} open</p>}
      settles={[]}
      {...calls}
      {...over}
    />,
  );
  return calls;
}

const rowOf = (place: string) => screen.getByText(place).closest(".kd-threads-menu") as HTMLElement;
const rightClick = (el: Element) => fireEvent.contextMenu(el, { button: 2, clientX: 10, clientY: 10 });
const item = (name: string) => screen.getByRole("menuitem", { name: new RegExp(`^${name}`) });
const items = () => screen.getAllByRole("menuitem").map((i) => i.textContent);

describe("a pull request thread's menu", () => {
  it("is titled with the file and line, outlines the row it is on and picks nothing", () => {
    tab();
    expect(rowOf("f1.ts:7").querySelector("[aria-current]")).toBeTruthy();
    rightClick(rowOf("f2.ts:7"));
    const menu = screen.getByRole("menu", { name: "src/f2.ts · line 7" });
    expect(menu.querySelector(".kd-ctx-title")?.textContent).toBe("src/f2.ts · line 7");
    expect(rowOf("f2.ts:7").hasAttribute("data-open")).toBe(true);
    expect(rowOf("f1.ts:7").querySelector("[aria-current]")).toBeTruthy();
    expect(screen.getByText("Thread 1 open")).toBeTruthy();
  });

  it("settles, shows in Files and replies for the row's thread, with keys on the picked thread only", () => {
    const { onSettle, onShow, onReply } = tab();
    rightClick(rowOf("f1.ts:7"));
    expect(items()).toEqual(["ResolveX", "Won't fix", "Show in Files↵", "ReplyR"]);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    rightClick(rowOf("f2.ts:7"));
    expect(items()).toEqual(["Resolve", "Won't fix", "Show in Files", "Reply"]);
    fireEvent.click(item("Resolve"));
    expect(onSettle).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }), "fixed");
    rightClick(rowOf("f2.ts:7"));
    fireEvent.click(item("Won't fix"));
    expect(onSettle).toHaveBeenLastCalledWith(expect.objectContaining({ id: 2 }), "wontFix");
    rightClick(rowOf("f2.ts:7"));
    fireEvent.click(item("Show in Files"));
    expect(onShow).toHaveBeenCalledWith("src/f2.ts", 2);
    rightClick(rowOf("f2.ts:7"));
    fireEvent.click(item("Reply"));
    expect(onReply).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }));
    // Reply shows its box in the thread the pane shows, so the thread is picked.
    expect(screen.getByText("Thread 2 open")).toBeTruthy();
  });

  it("says why Files doesn't show the file, from the menu, ↵ and a draft's row, until it does", () => {
    const onShow = vi.fn((path: string) => {
      if (path !== "src/f1.ts") throw new Error("the changes haven't been read");
    });
    const draft: PullDraft = { path: "src/new.ts", line: 3, text: "Why?", removed: false, head: "a" };
    tab({ onShow, drafts: [draft] });
    const says = () => screen.queryByRole("alert")?.textContent;
    rightClick(rowOf("f2.ts:7"));
    fireEvent.click(item("Show in Files"));
    expect(says()).toBe("Couldn't open src/f2.ts in Files: the changes haven't been read.");
    fireEvent.click(screen.getByText("Why?"));
    expect(says()).toBe("Couldn't open src/new.ts in Files: the changes haven't been read.");
    const view = screen.getByRole("region", { name: "Threads tab" });
    fireEvent.keyDown(view, { key: "Enter" });
    expect(onShow).toHaveBeenLastCalledWith("src/f1.ts", 1);
    expect(says()).toBeUndefined();
    fireEvent.keyDown(view, { key: "j" });
    fireEvent.keyDown(view, { key: "Enter" });
    expect(says()).toBe("Couldn't open src/f2.ts in Files: the changes haven't been read.");
  });

  it("says it under the list too, when no thread is there to say it on", () => {
    const onShow = () => {
      throw new Error("the changes haven't been read");
    };
    const draft: PullDraft = { path: "src/new.ts", line: 3, text: "Why?", removed: false, head: "a" };
    tab({ threads: [], drafts: [draft], onShow });
    fireEvent.click(screen.getByText("Why?"));
    expect(screen.getByRole("alert").textContent).toContain("Couldn't open src/new.ts in Files");
  });

  it("shows a draft of yours in Files and discards it, from its own row's menu", async () => {
    const draft: PullDraft = { path: "src/new.ts", line: 3, text: "Why?", removed: false, head: "a" };
    const { onShow, onDiscard } = tab({ drafts: [draft] });
    const row = screen.getByText("Why?").closest(".kd-threads-menu") as HTMLElement;
    rightClick(row);
    expect(screen.getByRole("menu", { name: "src/new.ts · line 3" })).toBeTruthy();
    expect(items()).toEqual(["Show in Files", "Discard"]);
    fireEvent.click(item("Show in Files"));
    expect(onShow.mock.calls[0]?.[0]).toBe("src/new.ts");
    rightClick(row);
    fireEvent.click(item("Discard"));
    expect(onDiscard).toHaveBeenCalledWith(draft);
  });

  it("offers no settling on a thread that is settled or waiting for Post, and no Files for the whole pull request", () => {
    tab({
      threads: [thread(1, { status: "fixed" }), thread(2), thread(3, { path: null, line: null })],
      settles: [{ thread: 2, status: "fixed" }],
    });
    rightClick(rowOf("f1.ts:7"));
    expect(items()).toEqual(["Show in Files", "Reply"]);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    // The pending thread is the picked one, as the open threads come first.
    rightClick(rowOf("f2.ts:7"));
    expect(items()).toEqual(["Show in Files↵", "ReplyR"]);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    rightClick(rowOf("The pull request"));
    expect(screen.getByRole("menu", { name: "The pull request" })).toBeTruthy();
    expect(items()).toEqual(["Resolve", "Won't fix", "Reply"]);
  });

  it("turns Claude's suggested reply into a reply where the view offers it", async () => {
    const onReplyWith = vi.fn();
    const push = { id: 1, author: "Ben", created: "", head: "a", commits: [], files: 1, paths: [], reviewed: false };
    tab({
      onReplyWith,
      pushes: [push],
      pushRead: () =>
        Promise.resolve({
          summary: "Retries.",
          threads: [{ thread: 2, answered: "no", note: "Still 60s.", reply: "The default still waits 60s." }],
        }),
    });
    await act(() => Promise.resolve());
    rightClick(rowOf("f1.ts:7"));
    expect(items()).not.toContain("Turn into a reply");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    rightClick(rowOf("f2.ts:7"));
    await waitFor(() => expect(item("Turn into a reply")).toBeTruthy());
    fireEvent.click(item("Turn into a reply"));
    expect(onReplyWith).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }), "The default still waits 60s.");
    expect(screen.getByText("Thread 2 open")).toBeTruthy();
  });

  it("says Claude read the latest push against a thread only when there is one since it was written", async () => {
    const push = (id: number) => ({
      ...{ id, author: "Ben", created: "", head: String(id), commits: [], files: 1, paths: [], reviewed: false },
    });
    const note = (id: number) => ({ thread: id, answered: "no" as const, note: `Still ${id}.`, reply: "" });
    tab({
      threads: [thread(1, { iteration: 1 }), thread(2, { iteration: 2 })],
      pushes: [push(1), push(2)],
      pushRead: () => Promise.resolve({ summary: "", threads: [note(1), note(2)] }),
    });
    const said = async () => (await screen.findByRole("region", { name: "Claude's note on this thread" })).textContent;
    expect(await said()).toBe("Clauderead the latest push against this threadNot answered yet. Still 1.");
    fireEvent.click(screen.getByText("f2.ts:7"));
    expect(await said()).toBe("ClaudeNot answered yet. Still 2.");
  });

  it("offers Open in Antigravity on thread rows, context menu, and open thread header when a repo checkout is mapped", async () => {
    const onOpenFile = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("checkout moved"));
    tab({ onOpenFile });

    // Thread row inline open button.
    fireEvent.click(screen.getByRole("button", { name: "Open in Antigravity: f1.ts:7" }));
    expect(onOpenFile).toHaveBeenNthCalledWith(1, "src/f1.ts", 7);

    // Context menu action on a thread row.
    rightClick(rowOf("f2.ts:7"));
    fireEvent.click(item("Open in Antigravity"));
    expect(onOpenFile).toHaveBeenNthCalledWith(2, "src/f2.ts", 7);

    // Open thread header button + visible error alert when opening fails.
    fireEvent.click(screen.getByRole("button", { name: "Open in Antigravity: src/f1.ts" }));
    expect(onOpenFile).toHaveBeenNthCalledWith(3, "src/f1.ts", 7);
    expect((await screen.findByRole("alert")).textContent).toContain("checkout moved");
  });
});
