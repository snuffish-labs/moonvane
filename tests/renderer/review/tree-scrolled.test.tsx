// @vitest-environment jsdom
import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FileTree } from "../../../src/renderer/review/FileTree.js";
import { namedOver } from "../../../src/renderer/review/ScrolledPath.js";
import { filesUnder, type ListChapter, rowsOf } from "../../../src/renderer/review/tree.js";
import "../../helpers/setup-ui-sdk.js";

const file = (path: string): FileDiff => ({
  path,
  status: "modified",
  binary: false,
  added: 1,
  removed: 0,
  blob: path,
  hunks: [],
});
// Rows: 0 docs, 1 a.md, 2 src, 3 api/v1, 4 pay.ts, 5 refund.ts, 6 web, 7 cart.ts, 8 README.md
const FILES = ["docs/a.md", "src/api/v1/pay.ts", "src/api/v1/refund.ts", "src/web/cart.ts", "README.md"].map(file);
const CHAPTERS: ListChapter[] = [{ title: "Paying", minutes: 6, paths: FILES.slice(1, 4).map((f) => f.path) }];
const ROW = 20;

describe("the rows named over the list", () => {
  const rows = rowsOf(FILES, null, null);
  const at = (scrolled: number) => namedOver(rows, scrolled, ROW).map((i) => rows[i]?.id);

  it("are none at the top, nor while half of the first one shows", () => {
    expect([at(-4), at(0), at(10)]).toEqual([[], [], []]);
    expect(at(11)).toEqual(["docs/"]);
  });

  it("are what the first row under the line is in, however deep, outermost first", () => {
    // src half gone, with api/v1 the first row under the line.
    expect(at(2 * ROW + 11)).toEqual(["src/"]);
    expect(at(3 * ROW)).toEqual(["src/", "src/api/v1/"]);
    expect(at(4 * ROW + 5)).toEqual(["src/", "src/api/v1/"]);
    // web is under it, then behind it.
    expect(at(5 * ROW)).toEqual(["src/"]);
    expect(at(6 * ROW)).toEqual(["src/", "src/web/"]);
  });

  it("are none over a row in no folder, or past the end of the list", () => {
    expect(at(7 * ROW)).toEqual([]);
    expect(at(99 * ROW)).toEqual([]);
    expect(namedOver([], 50, ROW)).toEqual([]);
  });

  it("start with the chapter in Claude's order", () => {
    const suggested = rowsOf(FILES, CHAPTERS, null);
    expect(namedOver(suggested, 3 * ROW, ROW).map((i) => suggested[i]?.id)).toEqual([
      "chapter 0",
      "chapter 0: src/",
      "chapter 0: src/api/v1/",
    ]);
  });
});

describe("the line over the list", () => {
  afterEach(cleanup);

  const show = (chapters: ListChapter[] | null) => {
    const { container } = render(
      <FileTree
        {...{ onTurn: vi.fn(), onToggleViewed: vi.fn(), onMarkAll: vi.fn(), onPick: vi.fn(), onCopy: vi.fn() }}
        rows={rowsOf(FILES, chapters, null)}
        query=""
        here={undefined}
        filesIn={filesUnder(FILES, chapters)}
        isViewed={() => false}
        isChanged={() => false}
        comments={new Map()}
      />,
    );
    const list = container.querySelector(".kd-tree") as HTMLElement;
    // jsdom has no stylesheet: what file-tree.css gives the list.
    list.style.cssText += `; padding-top: 4px; --diff-head: ${ROW}px`;
    const scroll = (top: number) => {
      container.scrollTop = top;
      fireEvent.scroll(container);
    };
    return { container, scroll };
  };
  const line = () => screen.queryByRole("navigation", { name: "Folders scrolled away" });

  it("names the folders that scrolled away, and hides again at the top", () => {
    const { scroll } = show(null);
    expect(line()).toBeNull();
    scroll(4 + 4 * ROW);
    expect(line()?.textContent).toBe("src›api/v1");
    scroll(0);
    expect(line()).toBeNull();
  });

  it("goes to a folder's row, just under the line or at the top, and leaves the focus where it was", () => {
    const { container, scroll } = show(CHAPTERS);
    const pay = screen.getByRole("treeitem", { name: /^pay\.ts/ });
    act(() => pay.focus());
    const press = (name: string) => {
      const button = within(line() as HTMLElement).getByRole("button", { name });
      // A press that isn't stopped here takes the focus.
      expect(fireEvent.mouseDown(button)).toBe(false);
      fireEvent.click(button);
      fireEvent.scroll(container);
    };
    // Rows: 0 the chapter, 1 src, 2 api/v1, 3 pay.ts
    scroll(4 + 3 * ROW);
    expect(line()?.textContent).toBe("1 · Paying›src›api/v1");
    // Nor does a press beside the names take it.
    expect(fireEvent.mouseDown(line() as HTMLElement)).toBe(false);
    press("api/v1");
    expect(container.scrollTop).toBe(4 + ROW);
    expect(line()?.textContent).toBe("1 · Paying›src");
    press("1 · Paying");
    expect([container.scrollTop, line()]).toEqual([0, null]);
    expect(document.activeElement).toBe(pay);
  });
});
