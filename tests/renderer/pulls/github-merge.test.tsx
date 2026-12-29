// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { AskMerge } from "../../../src/renderer/pulls/AskMerge.js";
import type { MergePull } from "../../../src/renderer/pulls/MergeFrame.js";

afterEach(cleanup);

const HEAD = "a".repeat(40);
const pull = (over: Partial<MergePull> = {}): MergePull => ({
  ...{ organization: "harbor", repositoryId: "501", repository: "web", id: 7, title: "Pay by card" },
  ...{ source: "pay", target: "main", head: HEAD, conflicts: false, me: "sam" },
  reviewers: [{ id: "mira", name: "Mira Holm", vote: 10, required: false }],
  checks: { build: "passed", policies: { passed: 0, required: 0 }, list: [] },
  about: { description: "", workItems: [{ id: 9, title: "Cards fail" }], titlesError: null },
  merging: { ways: ["squash"], first: "squash", deletesBranch: false, queue: null },
  ...over,
});

function open(shown: MergePull, state: "merged" | "merging" | "queued" = "merged") {
  const merge = vi.fn(async () => state);
  const [onSent, onClose] = [vi.fn(), vi.fn()];
  render(
    <AskMerge
      now={0}
      onSeePush={vi.fn()}
      pull={shown}
      merge={merge}
      onSent={onSent}
      onClose={onClose}
      onLate={() => undefined}
    />,
  );
  return { merge, onSent, onClose, dialog: screen.getByRole("dialog") };
}
const press = (name: RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

describe("merging on GitHub", () => {
  it("puts it in the merge queue of a target that has one, and asks for no way, which the queue decides", async () => {
    const queued = pull({
      merging: { ways: ["squash", "merge"], first: "squash", deletesBranch: true, queue: { state: "out" } },
    });
    const { merge, onSent, onClose, dialog } = open(queued, "queued");
    expect(dialog.getAttribute("aria-label")).toBe("Put #7 in the queue for main?");
    expect(dialog.textContent).toContain("Mira Holm approved");
    expect(dialog.textContent).toContain("main has a merge queue");
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    await press(/^Put in the queue/);
    expect(merge).toHaveBeenCalledExactlyOnceWith(queued, { head: HEAD, way: null, deleteBranch: false });
    expect(onClose).toHaveBeenCalledOnce();
    // Its row says that it is in the queue, and offers the merge again if it is thrown out.
    expect(onSent).not.toHaveBeenCalled();
    cleanup();
    const slow = open(queued, "merging");
    await press(/^Put in the queue/);
    expect(slow.dialog.textContent).toContain("GitHub is still putting #7 in the queue");
    expect(slow.onSent).not.toHaveBeenCalled();
  });

  it("merges at the commit you saw, and deletes the branch unless you say no", async () => {
    const { merge, onSent, onClose, dialog } = open(pull());
    expect(dialog.getAttribute("aria-label")).toBe("Merge #7 into main?");
    expect(dialog.textContent).toContain("This changes main on GitHub, and everyone sees it.");
    // GitHub closes the issues it names by itself.
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    fireEvent.click(screen.getByRole("checkbox", { name: "Delete the branch pay" }));
    await press(/^Squash and merge/);
    expect(merge).toHaveBeenCalledExactlyOnceWith(pull(), { head: HEAD, way: "squash", deleteBranch: false });
    expect([onSent.mock.calls.length, onClose.mock.calls.length]).toEqual([1, 1]);
  });

  it("asks nothing about a branch that GitHub deletes itself, or that is in a fork", async () => {
    const itself = pull({ merging: { ways: ["squash"], first: "squash", deletesBranch: true, queue: null } });
    const { merge, dialog } = open(itself);
    expect(dialog.textContent).toContain("GitHub then deletes the branch pay.");
    await press(/^Squash and merge/);
    expect(merge).toHaveBeenCalledWith(itself, { head: HEAD, way: "squash", deleteBranch: false });
    cleanup();
    open(pull({ fork: "sam-l/web" }));
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("isn't sent by a ⌘↵ held down since before, only by one pressed here", async () => {
    const { merge, dialog } = open(pull());
    fireEvent.keyDown(dialog, { key: "Enter", metaKey: true, repeat: true });
    expect(merge).not.toHaveBeenCalled();
    await act(async () => void fireEvent.keyDown(dialog, { key: "Enter", metaKey: true }));
    expect(merge).toHaveBeenCalledOnce();
  });

  it("says GitHub is still at it, and leaves it to the row to say so after that", async () => {
    const { dialog, onSent } = open(pull(), "merging");
    await press(/^Squash and merge/);
    expect(dialog.textContent).toContain(
      "#7 leaves the list when it is done. If it can't be merged, MoonVane says why.",
    );
    expect(onSent).not.toHaveBeenCalled();
  });

  it("says the way it merges in the button, the one you used last, and has the others the repository allows beside it", async () => {
    const both = pull({ merging: { ways: ["squash", "rebase"], first: "rebase", deletesBranch: true, queue: null } });
    const { merge, onClose } = open(both);
    screen.getByRole("button", { name: /^Rebase and merge/ });
    await press(/^Ways to merge/);
    const menu = await screen.findByRole("menu", { name: "Ways to merge" });
    expect(
      within(menu)
        .getAllByRole("menuitemradio")
        .map((w) => w.textContent),
    ).toEqual(["Squash and merge", "Rebase and merge"]);
    await act(async () => void fireEvent.click(within(menu).getByRole("menuitemradio", { name: "Squash and merge" })));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(merge).not.toHaveBeenCalled();
    await press(/^Squash and merge/);
    expect(merge).toHaveBeenCalledExactlyOnceWith(both, { head: HEAD, way: "squash", deleteBranch: false });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("closes only the menu on Esc, and has no menu where the repository allows one way", async () => {
    const { merge, onClose } = open(
      pull({ merging: { ways: ["squash", "merge"], first: "squash", deletesBranch: true, queue: null } }),
    );
    await press(/^Ways to merge/);
    await act(async () => void fireEvent.keyDown(await screen.findByRole("menu"), { key: "Escape" }));
    expect(screen.queryByRole("menu")).toBeNull();
    // ⌘↵ there is for the menu, not for the merge.
    await press(/^Ways to merge/);
    await act(async () => void fireEvent.keyDown(await screen.findByRole("menu"), { key: "Enter", metaKey: true }));
    expect(merge).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    cleanup();
    open(pull());
    expect(screen.queryByRole("button", { name: /^Ways to merge/ })).toBeNull();
  });
});
