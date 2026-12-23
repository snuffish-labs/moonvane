// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DraftComment } from "../../src/ui/components/Comment.js";
import { DiffLine, FileRow } from "../../src/ui/components/Diff.js";
import { SessionRow, type WorkLeft } from "../../src/ui/components/SessionRow.js";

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

  it("toggles a file's viewed box, named after the file", () => {
    const onToggleViewed = vi.fn();
    render(
      <FileRow status="M" name="tokens.css" adds={3} dels={1} viewed={false} changed onToggleViewed={onToggleViewed} />,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Viewed tokens.css" }));
    expect(onToggleViewed).toHaveBeenCalled();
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
