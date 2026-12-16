// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FileDiff } from "../src/diff.js";
import { ReviewView } from "../src/renderer/review/ReviewView.js";

afterEach(cleanup);

// What was viewed is kept per session while the page lives, so each test reviews a session of its own.
let sessions = 0;
let sid = "";
beforeEach(() => {
  sessions++;
  sid = `s${sessions}`;
});

const done = () => Promise.resolve();
const noSend = () => {};
const noLines = () => Promise.reject(new Error("no lines in this test"));
const noRevert = () => Promise.reject(new Error("no revert in this test"));

const changed: FileDiff = {
  path: "src/a.ts",
  status: "modified",
  binary: false,
  added: 1,
  removed: 1,
  blob: "b1",
  hunks: [
    {
      oldStart: 4,
      oldLines: 2,
      newStart: 4,
      newLines: 2,
      section: "function a()",
      lines: [
        { kind: "context", text: "keep", old: 4, new: 4 },
        { kind: "del", text: "old line", old: 5 },
        { kind: "add", text: "new line", new: 5 },
      ],
    },
  ],
};
const renamed: FileDiff = {
  path: "b.ts",
  oldPath: "old-b.ts",
  status: "renamed",
  binary: false,
  added: 0,
  removed: 0,
  blob: null,
  hunks: [],
};

describe("ReviewView", () => {
  it("lists the changed files and shows each one's lines, saying what was added and removed", async () => {
    render(
      <ReviewView
        lines={noLines}
        revert={noRevert}
        sessionId={sid}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed, renamed])}
      />,
    );
    const files = await screen.findByRole("navigation", { name: "Changed files" });
    expect(files.textContent).toContain("src/a.ts");
    expect(files.textContent).toContain("old-b.ts → b.ts");
    const file = screen.getByRole("article", { name: "src/a.ts" });
    expect(file.textContent).toContain("@@ −4,2 +4,2 @@ function a()");
    expect(file.textContent).toContain("removed: old line");
    expect(file.textContent).toContain("added: new line");
    expect(screen.getByText(/0 of 2 viewed/)).toBeTruthy();
  });

  it("folds a file once it is marked viewed, and counts it", async () => {
    render(
      <ReviewView
        lines={noLines}
        revert={noRevert}
        sessionId={sid}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed, renamed])}
      />,
    );
    fireEvent.click(await screen.findByRole("checkbox", { name: "Viewed src/a.ts" }));
    expect(screen.getByRole("article", { name: "src/a.ts" }).textContent).not.toContain("new line");
    expect(screen.getByText(/1 of 2 viewed/)).toBeTruthy();
  });

  it("keeps what was viewed per session: another session starts fresh, coming back finds it", async () => {
    const diff = () => Promise.resolve([changed]);
    const viewedBox = async () =>
      ((await screen.findByRole("checkbox", { name: "Viewed src/a.ts" })) as HTMLInputElement).checked;
    const { rerender, unmount } = render(
      <ReviewView lines={noLines} revert={noRevert} sessionId={sid} reviewed={done} send={noSend} diff={diff} />,
    );
    fireEvent.click(await screen.findByRole("checkbox", { name: "Viewed src/a.ts" }));
    rerender(
      <ReviewView
        lines={noLines}
        revert={noRevert}
        sessionId={`${sid}-other`}
        reviewed={done}
        send={noSend}
        diff={diff}
      />,
    );
    expect(await viewedBox()).toBe(false);
    unmount();
    render(<ReviewView lines={noLines} revert={noRevert} sessionId={sid} reviewed={done} send={noSend} diff={diff} />);
    expect(await viewedBox()).toBe(true);
  });

  it("shows the unchanged lines around a hunk when asked, read once from the file as it is now", async () => {
    const file = ["one", "two", "three", "keep", "new line", "six", "seven"];
    const lines = vi.fn((_id: string, _blob: string) => Promise.resolve(file));
    render(
      <ReviewView
        lines={lines}
        revert={noRevert}
        sessionId={sid}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed])}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Show 3 unchanged lines" }));
    expect(lines).toHaveBeenCalledWith(sid, "b1");
    const article = screen.getByRole("article", { name: "src/a.ts" });
    await screen.findByRole("button", { name: "Comment on line 1" });
    expect(article.textContent).toContain("three");
    fireEvent.click(screen.getByRole("button", { name: "Show the rest of the file" }));
    await screen.findByRole("button", { name: "Comment on line 7" });
    expect(article.textContent).toContain("seven");
    expect(lines).toHaveBeenCalledTimes(1);
  });

  it("says why the unchanged lines couldn't be read", async () => {
    const lines = () => Promise.reject(new Error("git cat-file failed"));
    render(
      <ReviewView
        lines={lines}
        revert={noRevert}
        sessionId={sid}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed])}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Show 3 unchanged lines" }));
    expect((await screen.findByRole("alert")).textContent).toBe("git cat-file failed");
    expect(screen.getByRole("button", { name: "Show 3 unchanged lines" })).toBeTruthy();
  });

  it("V marks the file the focus is in, else the next one not viewed", async () => {
    render(
      <ReviewView
        lines={noLines}
        revert={noRevert}
        sessionId={sid}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed, renamed])}
      />,
    );
    const diffs = await screen.findByRole("region", { name: "Diffs" });
    fireEvent.keyDown(diffs, { key: "v" });
    expect(screen.getByText(/1 of 2 viewed/)).toBeTruthy();
    fireEvent.keyDown(diffs, { key: "v" });
    expect(screen.getByText(/2 of 2 viewed/)).toBeTruthy();
    // From inside a file, V takes that one back.
    fireEvent.keyDown(screen.getByText("src/a.ts", { selector: "h3" }), { key: "v" });
    expect((screen.getByRole("checkbox", { name: "Viewed src/a.ts" }) as HTMLInputElement).checked).toBe(false);
    // Typing a comment is not a shortcut.
    fireEvent.click(screen.getByRole("button", { name: "Comment on line 5, removed" }));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Comment on src/a.ts line 5" }), { key: "v" });
    expect(screen.getByText(/1 of 2 viewed/)).toBeTruthy();
  });

  it("shows old and new side by side in Split, and a comment still goes to its side's line", async () => {
    render(
      <ReviewView
        lines={noLines}
        revert={noRevert}
        sessionId={sid}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed])}
      />,
    );
    await screen.findByRole("article", { name: "src/a.ts" });
    fireEvent.click(screen.getByRole("button", { name: "Split" }));
    expect(screen.getByRole("button", { name: "Split" }).getAttribute("aria-pressed")).toBe("true");
    const hunk = document.querySelector(".kd-review-hunk[data-split]");
    // keep | keep, then old line | new line: four cells, in reading order.
    expect([...(hunk?.querySelectorAll(".kd-diff-code") ?? [])].map((c) => c.textContent)).toEqual([
      "keep",
      "keep",
      "old line",
      "new line",
    ]);
    // A context line takes one comment, not one per side.
    expect(screen.getAllByRole("button", { name: "Comment on line 4" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Comment on line 5, removed" }));
    expect(screen.getByRole("textbox", { name: "Comment on src/a.ts line 5" })).toBeTruthy();
  });

  it("brings back a viewed file that changed since, marked changed", async () => {
    let now = changed;
    render(
      <ReviewView
        lines={noLines}
        revert={noRevert}
        sessionId={sid}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([now])}
      />,
    );
    fireEvent.click(await screen.findByRole("checkbox", { name: "Viewed src/a.ts" }));
    now = { ...changed, blob: "b2" };
    fireEvent.click(screen.getByRole("button", { name: "Whole session" }));
    const row = await screen.findByText("changed");
    expect(row.closest(".kd-file")?.textContent).toContain("src/a.ts");
    expect(screen.getByRole("article", { name: "src/a.ts" }).textContent).toContain("new line");
    expect(screen.getByText(/0 of 1 viewed/)).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Viewed src/a.ts" }));
    expect(screen.queryByText("changed")).toBeNull();
    expect(screen.getByText(/1 of 1 viewed/)).toBeTruthy();
  });

  it("asks for the scope picked, starting with Since my review", async () => {
    const diff = vi.fn((_id: string, _scope: string) => Promise.resolve([changed]));
    render(<ReviewView lines={noLines} revert={noRevert} sessionId={sid} reviewed={done} send={noSend} diff={diff} />);
    await screen.findByText("src/a.ts", { selector: "h3" });
    expect(diff).toHaveBeenLastCalledWith(sid, "review");
    fireEvent.click(screen.getByRole("button", { name: "Branch vs main" }));
    expect(diff).toHaveBeenLastCalledWith(sid, "branch");
    expect(screen.getByRole("button", { name: "Branch vs main" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("shows git's error, and says so when nothing changed", async () => {
    const { unmount } = render(
      <ReviewView
        lines={noLines}
        revert={noRevert}
        sessionId={sid}
        reviewed={done}
        send={noSend}
        diff={() => Promise.reject(new Error("fatal: not a git repository"))}
      />,
    );
    expect((await screen.findByRole("alert")).textContent).toBe("fatal: not a git repository");
    unmount();
    render(
      <ReviewView
        lines={noLines}
        revert={noRevert}
        sessionId={sid}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([])}
      />,
    );
    expect(await screen.findByText("No changes in this scope.")).toBeTruthy();
  });

  it("drafts line comments and sends them as one message with Request changes, then reviews from there", async () => {
    const send = vi.fn((_text: string) => {});
    const reviewed = vi.fn((_id: string) => Promise.resolve());
    const diff = vi.fn((_id: string, _scope: string) => Promise.resolve([changed]));
    render(
      <ReviewView lines={noLines} revert={noRevert} sessionId={sid} diff={diff} reviewed={reviewed} send={send} />,
    );
    const requestChanges = await screen.findByRole("button", { name: /Request changes/ });
    expect((requestChanges as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Comment on line 5" }));
    const box = screen.getByRole("textbox", { name: "Comment on src/a.ts line 5" });
    fireEvent.change(box, { target: { value: "Keep the old name." } });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByText("Keep the old name.")).toBeTruthy();
    expect(screen.getByText(/1 comment · drafts until you send/)).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("region", { name: "Review changes" }), {
      key: "Enter",
      metaKey: true,
      shiftKey: true,
    });
    expect(send).toHaveBeenCalledWith(
      "I reviewed your changes (Since my review). Please make these changes:\n\n- `src/a.ts:5`: Keep the old name.",
    );
    expect(reviewed).toHaveBeenCalledWith(sid);
    await vi.waitFor(() => expect(diff).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("Keep the old name.")).toBeNull();
  });

  it("approves with ⌘↵, and a comment on a removed line says so", async () => {
    const send = vi.fn((_text: string) => {});
    render(
      <ReviewView
        lines={noLines}
        revert={noRevert}
        sessionId={sid}
        diff={() => Promise.resolve([changed])}
        reviewed={done}
        send={send}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Comment on line 5, removed" }));
    const box = screen.getByRole("textbox", { name: "Comment on src/a.ts line 5" });
    fireEvent.change(box, { target: { value: "Fine to drop." } });
    fireEvent.click(screen.getByRole("button", { name: /Add comment/ }));
    fireEvent.click(screen.getByRole("button", { name: /Approve/ }));
    expect(send).toHaveBeenCalledWith(
      "I reviewed your changes (Since my review) and approve them.\n\nA few notes:\n\n- `src/a.ts:5` (removed line): Fine to drop.",
    );
  });

  it("keeps the drafts and says why when the session can't take the review", async () => {
    const reviewed = vi.fn(done);
    const send = () => {
      throw new Error("The session isn't running");
    };
    render(
      <ReviewView
        lines={noLines}
        revert={noRevert}
        sessionId={sid}
        diff={() => Promise.resolve([changed])}
        reviewed={reviewed}
        send={send}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Comment on line 5, removed" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Comment on src/a.ts line 5" }), {
      target: { value: "Fine to drop." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Add comment/ }));
    fireEvent.click(screen.getByRole("button", { name: /Request changes/ }));
    expect(screen.getByRole("alert").textContent).toBe("The review wasn't sent: The session isn't running");
    expect(screen.getByText("Fine to drop.")).toBeTruthy();
    expect(reviewed).not.toHaveBeenCalled();
  });

  it("says so when the review went but Since my review didn't move", async () => {
    render(
      <ReviewView
        lines={noLines}
        revert={noRevert}
        sessionId={sid}
        diff={() => Promise.resolve([changed])}
        reviewed={() => Promise.reject(new Error("git failed"))}
        send={noSend}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: /Approve/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("didn't move: git failed");
  });
  it("reverts a hunk after asking, and reads the diff again", async () => {
    const diff = vi.fn().mockResolvedValueOnce([changed]).mockResolvedValue([]);
    const revert = vi.fn(done);
    render(<ReviewView lines={noLines} revert={revert} sessionId={sid} reviewed={done} send={noSend} diff={diff} />);
    fireEvent.click(await screen.findByRole("button", { name: "Revert" }));
    expect(revert).not.toHaveBeenCalled();
    expect(screen.getByText("Revert this change?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Revert" }));
    expect(revert).toHaveBeenCalledWith(sid, "src/a.ts", changed.hunks[0]);
    expect(await screen.findByText("No changes in this scope.")).toBeTruthy();
  });

  it("says why a hunk wasn't reverted, and offers no Revert on an added file", async () => {
    const added: FileDiff = { ...changed, path: "new.ts", status: "added" };
    const revert = () => Promise.reject(new Error("That change no longer matches src/a.ts"));
    const diff = () => Promise.resolve([changed, added]);
    render(<ReviewView lines={noLines} revert={revert} sessionId={sid} reviewed={done} send={noSend} diff={diff} />);
    const buttons = await screen.findAllByRole("button", { name: "Revert" });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0] as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: "Revert" }));
    expect((await screen.findByRole("alert")).textContent).toBe("That change no longer matches src/a.ts");
  });
});
