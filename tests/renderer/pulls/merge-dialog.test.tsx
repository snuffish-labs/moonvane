// @vitest-environment jsdom
import type { MergeState } from "@moonvane/azure-devops/protocol";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { MergeDialog } from "../../../src/renderer/pulls/MergeDialog.js";
import type { MergePull } from "../../../src/renderer/pulls/MergeFrame.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { latePush } from "../../helpers/late-pushes.js";

afterEach(cleanup);

const NOW = Date.parse("2026-12-17T12:00:00Z");
const HEAD = "a".repeat(40);
const reviewer = (name: string, vote: 10 | 5 | 0) => ({ id: name, name, vote, required: true });
const pull = (over: Partial<MergePull> = {}): MergePull => ({
  organization: "contoso",
  repositoryId: "r-webshop",
  id: 1477,
  title: "Receipt email: show VAT per line",
  source: "feature/9047-vat-lines",
  target: "main",
  repository: "webshop",
  head: HEAD,
  conflicts: false,
  me: "me",
  reviewers: [reviewer("Sara K", 10), reviewer("Mikael R", 5), reviewer("Jonas B", 0)],
  checks: { build: "passed", policies: { passed: 1, required: 1 }, list: [] },
  about: { description: "", workItems: [{ id: 9047, title: "VAT per line on the receipt" }], titlesError: null },
  ...over,
});

async function open(shown = pull(), answer: () => Promise<MergeState> = () => Promise.resolve("merged")) {
  const merge = vi.fn(answer);
  const onClose = vi.fn();
  const asks = { now: NOW, onSeePush: vi.fn() };
  const view = render(<MergeDialog {...asks} pull={shown} merge={merge} onClose={onClose} onLate={() => undefined} />);
  const again = (next: MergePull) =>
    view.rerender(<MergeDialog {...asks} pull={next} merge={merge} onClose={onClose} onLate={() => undefined} />);
  return {
    merge,
    onClose,
    again,
    ...asks,
    dialog: await screen.findByRole("dialog", { name: "Merge !1477 into main?" }),
  };
}
const box = (name: string) => screen.getByRole("checkbox", { name }) as HTMLInputElement;
const mergeButton = () => screen.getByRole("button", { name: /^Squash and merge/ }) as HTMLButtonElement;
const focused = () => document.activeElement as HTMLElement;
const press = (el: HTMLElement) => {
  el.focus();
  return act(async () => void fireEvent.click(el));
};

describe("the merge dialog", () => {
  it("says what stands behind the merge and what will happen, and sends nothing by itself", async () => {
    const { dialog, merge } = await open();
    expect(dialog.textContent).toContain("Receipt email: show VAT per line");
    expect(dialog.textContent).toContain("Sara K and Mikael R approved");
    expect(dialog.textContent).not.toContain("Jonas B");
    expect(dialog.textContent).toContain("Build passed");
    expect(dialog.textContent).toContain("This changes main in Azure DevOps, and everyone sees it.");
    expect(box("Delete the branch feature/9047-vat-lines").checked).toBe(true);
    expect(box("Also close task #9047").checked).toBe(false);
    expect(merge).not.toHaveBeenCalled();
  });

  it("says first what someone pushed after the approval, and S or its button shows that instead", async () => {
    const late = latePush(NOW);
    const { dialog, merge, onSeePush } = await open(pull({ late }));
    expect(dialog.textContent).toContain("Jonas pushed 1 commit after Sara and Mikael approved.");
    expect(dialog.textContent).toContain("“Round VAT on each line”, 20 minutes ago.");
    fireEvent.click(screen.getByRole("button", { name: "Ways to merge" }));
    fireEvent.keyDown(screen.getByRole("menuitemradio", { name: "Squash and merge" }), { key: "s", code: "KeyS" });
    expect(onSeePush).not.toHaveBeenCalled();
    fireEvent.keyDown(dialog, { key: "s", code: "KeyS" });
    fireEvent.click(screen.getByRole("button", { name: /^See the push/, hidden: true }));
    expect(onSeePush).toHaveBeenCalledTimes(2);
    expect(merge).not.toHaveBeenCalled();
    cleanup();
    for (const none of [pull(), pull({ late: { error: "503 Busy" } })]) {
      const plain = await open(none);
      expect(plain.dialog.textContent).not.toContain("pushed");
      fireEvent.keyDown(plain.dialog, { key: "s", code: "KeyS" });
      expect(plain.onSeePush).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it("doesn't say the push came after your own approval, or a team's", async () => {
    const reviewers = [{ ...reviewer("Sam K", 10), id: "me" }, reviewer("Sara K", 10), reviewer("[shop]\\Backend", 10)];
    const { dialog } = await open(pull({ late: latePush(NOW), reviewers }));
    expect(dialog.textContent).toContain("Jonas pushed 1 commit after Sara approved.");
  });

  it("shows the push with the key you gave it, which its button says", async () => {
    bindKeys({ "pulls.seePush": "P" });
    const { dialog, onSeePush } = await open(pull({ late: latePush(NOW) }));
    expect(screen.getByRole("button", { name: /^See the push/ }).textContent).toBe("See the pushP");
    fireEvent.keyDown(dialog, { key: "s", code: "KeyS" });
    expect(onSeePush).not.toHaveBeenCalled();
    fireEvent.keyDown(dialog, { key: "p", code: "KeyP" });
    expect(onSeePush).toHaveBeenCalledOnce();
  });

  it("says it merges cleanly only when Azure DevOps has checked", async () => {
    const { dialog } = await open();
    expect(dialog.textContent).toContain("Merges cleanly with main in webshop");
    cleanup();
    expect((await open(pull({ conflicts: null }))).dialog.textContent).not.toContain("Merges cleanly");
  });

  it("merges with what is ticked, and closes once it is merged", async () => {
    const { merge, onClose } = await open();
    fireEvent.click(box("Delete the branch feature/9047-vat-lines"));
    fireEvent.click(box("Also close task #9047"));
    await press(mergeButton());
    expect(merge).toHaveBeenCalledExactlyOnceWith({ head: HEAD, squash: true, deleteBranch: false, closeTasks: true });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("says on its button that it makes a merge commit once you pick that, and merges so only when pressed", async () => {
    const { merge, dialog } = await open();
    fireEvent.click(screen.getByRole("button", { name: "Ways to merge" }));
    expect(screen.getAllByRole("menuitemradio").map((way) => [way.textContent, way.ariaChecked])).toEqual([
      ["Squash and merge", "true"],
      ["Merge with a merge commit", "false"],
    ]);
    await press(screen.getByRole("menuitemradio", { name: "Merge with a merge commit" }));
    // Out of the way, so that ⌘↵ is for the button again.
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Squash and merge/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Merge with a merge commit/ })).toBeTruthy();
    expect(merge).not.toHaveBeenCalled();
    // ⌘↵ held on the way in the menu goes on to the dialog once the menu has closed.
    await act(async () => void fireEvent.keyDown(focused(), { key: "Enter", metaKey: true, repeat: true }));
    expect(merge).not.toHaveBeenCalled();
    await act(async () => void fireEvent.keyDown(dialog, { key: "Enter", metaKey: true }));
    expect(merge).toHaveBeenCalledExactlyOnceWith({ head: HEAD, squash: false, deleteBranch: true, closeTasks: false });
  });

  it("merges on ⌘↵ and never on ↵ alone, wherever the focus is", async () => {
    const { merge } = await open();
    fireEvent.keyDown(box("Delete the branch feature/9047-vat-lines"), { key: "Enter" });
    expect(merge).not.toHaveBeenCalled();
    await act(
      async () =>
        void fireEvent.keyDown(box("Delete the branch feature/9047-vat-lines"), { key: "Enter", metaKey: true }),
    );
    expect(merge).toHaveBeenCalledOnce();
  });

  it("closes on Esc and Not now without merging", async () => {
    const { merge, onClose, dialog } = await open();
    fireEvent.click(screen.getByRole("button", { name: /^Not now/ }));
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(merge).not.toHaveBeenCalled();
  });

  it("merges the commit it opened with when a push arrives behind it", async () => {
    const { merge, again } = await open();
    again(pull({ head: "b".repeat(40) }));
    await press(mergeButton());
    expect(merge).toHaveBeenCalledWith(expect.objectContaining({ head: HEAD }));
  });

  it("can't be sent twice or closed while Azure DevOps merges", async () => {
    let done: (s: MergeState) => void = () => undefined;
    const { merge, onClose, dialog } = await open(pull(), () => new Promise((resolve) => (done = resolve)));
    await press(mergeButton());
    const busy = screen.getByRole("button", { name: /^Merging…/ }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(box("Delete the branch feature/9047-vat-lines").disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Ways to merge" }) as HTMLButtonElement).disabled).toBe(true);
    // The pressed button can't hold the focus any more; outside the dialog, the window's keys would act behind it.
    expect(dialog.contains(focused()) && !focused().matches(":disabled")).toBe(true);
    fireEvent.keyDown(dialog, { key: "Enter", metaKey: true });
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(merge).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => done("merged"));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("stays open with Azure DevOps' own words when it refuses, and can be tried again", async () => {
    // As it comes through Electron, which puts words of its own first.
    const refusal = "Error invoking remote method 'pulls:merge': Error: Build must pass. !1477 wasn't merged.";
    const { merge, onClose } = await open(pull(), () => Promise.reject(new Error(refusal)));
    await press(mergeButton());
    expect(screen.getByRole("alert").textContent).toBe("Build must pass. !1477 wasn't merged.");
    expect(onClose).not.toHaveBeenCalled();
    expect(mergeButton().disabled).toBe(false);
    await act(async () => void fireEvent.keyDown(focused(), { key: "Enter", metaKey: true }));
    expect(merge).toHaveBeenCalledTimes(2);
  });

  it("doesn't say it merges cleanly once a merge was stopped, also while it is tried again", async () => {
    const stopped = "Azure DevOps stopped the merge: it conflicts with the target branch. !1477 wasn't merged.";
    const { merge, dialog } = await open(pull(), () => Promise.reject(new Error(stopped)));
    await press(mergeButton());
    expect(screen.getByRole("alert").textContent).toBe(stopped);
    expect(dialog.textContent).not.toContain("Merges cleanly");
    merge.mockReturnValueOnce(new Promise(() => undefined));
    await press(mergeButton());
    expect(dialog.textContent).not.toContain("Merges cleanly");
  });

  it("says so when Azure DevOps is still merging, with nothing left to press but Close", async () => {
    const { onClose } = await open(pull(), () => Promise.resolve("merging"));
    await press(mergeButton());
    expect(screen.getByRole("status").textContent).toMatch(/still merging/);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["CloseEsc"]);
  });

  it("names every linked task, and offers none when there are none or they couldn't be read", async () => {
    const items = [9047, 9050].map((id) => ({ id, title: null }));
    await open(pull({ about: { description: "", workItems: items, titlesError: null } }));
    expect(box("Also close tasks #9047 and #9050").checked).toBe(false);
    cleanup();
    const { merge } = await open(pull({ about: { error: "no access" } }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    await press(mergeButton());
    expect(merge).toHaveBeenCalledWith(expect.objectContaining({ closeTasks: false }));
  });

  it("claims no approval and no build that isn't there", async () => {
    const { dialog } = await open(
      pull({ reviewers: [], checks: { build: "none", policies: { passed: 0, required: 0 }, list: [] } }),
    );
    expect(dialog.textContent).not.toMatch(/approved|Build/);
  });
});
