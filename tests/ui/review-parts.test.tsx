// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Checked } from "../../src/shared/test-runs.js";
import { DraftComment } from "../../src/ui/components/Comment.js";
import { DiffLine, FileRow } from "../../src/ui/components/Diff.js";
import { type Clash, ClashLines, SessionRow, type Since, type WorkLeft } from "../../src/ui/components/SessionRow.js";

afterEach(cleanup);

describe("SessionRow", () => {
  it("selects on click, marks the selected row current and shows its ⌘n", () => {
    const onSelect = vi.fn();
    render(
      <SessionRow
        name="kladler"
        state="waiting"
        status="Question"
        age="2m"
        path="~/src/kladler"
        selected
        kbd="⌘1"
        onSelect={onSelect}
      />,
    );
    const row = screen.getByRole("button", { current: true });
    expect(row.textContent).toContain("Question · 2m");
    expect(row.querySelector("kbd")?.textContent).toBe("⌘1");
    fireEvent.click(row);
    expect(onSelect).toHaveBeenCalled();
  });

  it("ends the path line with what isn't committed or pushed, in words too, and leaves out a 0", () => {
    const row = (workLeft?: WorkLeft) => (
      <SessionRow
        name="kladler"
        state="idle"
        status="Idle"
        age="2m"
        path="~/src/kladler"
        workLeft={workLeft}
        selected={false}
        onSelect={() => undefined}
      />
    );
    const words = () => screen.queryAllByRole("img").map((m) => [m.textContent, m.getAttribute("aria-label")]);
    const view = render(row({ files: 1, commits: 2 }));
    expect(words()).toEqual([
      ["1", "1 file not committed"],
      ["2", "2 commits not pushed"],
    ]);
    view.rerender(row({ files: 0, commits: 1 }));
    expect(words()).toEqual([["1", "1 commit not pushed"]]);
    view.rerender(row(null));
    expect(words()).toEqual([["?", "Couldn't read what isn't committed or pushed"]]);
    view.rerender(row());
    expect(words()).toEqual([]);
  });

  it("says which sessions its work would conflict with, a line each, with the first file and how many more", () => {
    const clashes: Clash[] = [
      { id: "2", name: "Needs you groups", file: "needs-you.ts", path: "src/needs-you.ts", more: 0 },
      { id: "3", name: "Sidebar counts", file: "sidebar.ts", path: "src/sidebar.ts", more: 2 },
    ];
    const lines = () => [...document.querySelectorAll(".kd-session-clash")].map((l) => l.textContent);
    const view = render(<ClashLines clashes={clashes} />);
    expect(lines()).toEqual([
      "Would conflict with Needs you groups · needs-you.ts",
      "Would conflict with Sidebar counts · sidebar.ts and 2 more",
    ]);
    // Not by colour alone: each line starts with a mark. Inside a row they are words, not buttons in a button.
    expect(document.querySelectorAll(".kd-session-clash > svg")).toHaveLength(2);
    expect(screen.queryAllByRole("button")).toEqual([]);
    const onPick = vi.fn();
    view.rerender(<ClashLines clashes={clashes} onPick={onPick} />);
    fireEvent.click(screen.getByRole("button", { name: /^Would conflict with Sidebar counts/ }));
    expect(onPick).toHaveBeenCalledExactlyOnceWith(clashes[1]);
    view.rerender(<ClashLines clashes={undefined} />);
    expect(lines()).toEqual([]);
    // A row holds them as words: it is a button itself.
    view.rerender(
      <SessionRow
        name="kladler"
        state="idle"
        status="Idle"
        age="now"
        path="~/kladler"
        clashes={clashes}
        selected={false}
        onSelect={() => undefined}
      />,
    );
    expect(lines()).toHaveLength(2);
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("says what changed since you looked on a line of its own, with the turns when there were any", () => {
    const row = (since?: Since) => (
      <SessionRow
        name="kladler"
        state="idle"
        status="Idle"
        age="2m"
        path="~/src/kladler"
        since={since}
        selected={false}
        onSelect={() => undefined}
      />
    );
    const line = () => document.querySelector(".kd-session-since")?.textContent;
    const view = render(row({ added: 182, removed: 20, turns: 4 }));
    expect(line()).toBe("+182 −20 since you looked · 4 turns");
    view.rerender(row({ added: 12, removed: 0, turns: 1 }));
    expect(line()).toBe("+12 −0 since you looked · 1 turn");
    view.rerender(row({ added: 3, removed: 1, turns: 0 }));
    expect(line()).toBe("+3 −1 since you looked");
    view.rerender(row());
    expect(line()).toBeUndefined();
  });

  it("says how a done session's work was checked after Done, in place of the age", () => {
    const row = (checked?: Checked) => (
      <SessionRow
        name="kladler"
        state="done"
        status="Done"
        age="2m"
        path="~/src/kladler"
        checked={checked}
        selected={false}
        onSelect={() => undefined}
      />
    );
    const line = () => document.querySelector(".kd-session-status");
    const view = render(row({ tests: "passed", count: 212 }));
    expect(line()?.textContent).toBe("Done · tests ran after the last edit, 212 passed");
    expect(line()?.getAttribute("data-checked")).toBe("passed");
    view.rerender(row({ tests: "ran" }));
    expect(line()?.textContent).toBe("Done · tests ran after the last edit");
    view.rerender(row({ tests: "none" }));
    expect(line()?.textContent).toBe("Done · no test run since the last edit");
    view.rerender(row({ tests: "failed" }));
    expect(line()?.textContent).toBe("Done · the last test run failed");
    view.rerender(row());
    expect(line()?.textContent).toBe("Done · 2m");
    expect(line()?.hasAttribute("data-checked")).toBe(false);
  });
});

describe("diff parts", () => {
  it("says added and removed in words, not only by colour", () => {
    render(
      <>
        <DiffLine kind="add" newNo={3}>
          const a = 1;
        </DiffLine>
        <DiffLine kind="del" oldNo={3}>
          const a = 0;
        </DiffLine>
        <DiffLine kind="ctx" oldNo={4} newNo={4}>
          export a;
        </DiffLine>
      </>,
    );
    expect(screen.getByText("added:", { exact: false })).toBeDefined();
    expect(screen.getByText("removed:", { exact: false })).toBeDefined();
    expect(screen.getAllByText(/added|removed/)).toHaveLength(2);
  });

  it("toggles a file's viewed box, named after the file, and picks the file on a click beside it", () => {
    const onToggleViewed = vi.fn();
    const onPick = vi.fn();
    const on = { onToggleViewed, onPick };
    render(<FileRow status="M" name="tokens.css" adds={3} dels={1} viewed={false} changed {...on} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Viewed tokens.css" }));
    expect(onToggleViewed).toHaveBeenCalledTimes(1);
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("tokens.css"));
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onToggleViewed).toHaveBeenCalledTimes(1);
    expect(screen.getByText("changed")).toBeDefined();
  });

  it("sends nothing from a draft comment until Add", () => {
    const handlers = { onAdd: vi.fn(), onEdit: vi.fn(), onDiscard: vi.fn() };
    render(<DraftComment {...handlers}>Rename this to tokens.</DraftComment>);
    expect(screen.getByText(/only you see it/)).toBeDefined();
    // Each button shows its key, Add first (DESIGN.md: A add, E edit, X discard).
    const names = screen.getAllByRole("button").map((b) => b.firstChild?.textContent);
    expect(names).toEqual(["Add to my review", "Edit", "Discard"]);
    for (const [name, key] of [
      ["Discard", "X"],
      ["Edit", "E"],
      ["Add to my review", "A"],
    ]) {
      const button = screen.getByRole("button", { name: new RegExp(`^${name}`) });
      expect(button.querySelector(".kd-kbd")?.textContent).toBe(key);
      fireEvent.click(button);
    }
    expect(handlers.onDiscard).toHaveBeenCalledTimes(1);
    expect(handlers.onEdit).toHaveBeenCalledTimes(1);
    expect(handlers.onAdd).toHaveBeenCalledTimes(1);
  });
});
