// @vitest-environment jsdom
import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FileTree } from "../../../src/renderer/review/FileTree.js";
import { filesUnder, type ListChapter, rowsOf } from "../../../src/renderer/review/tree.js";
import { movedBy, partOf } from "../../../src/renderer/review/tree-drawn.js";
import "../../helpers/setup-ui-sdk.js";

const file = (path: string): FileDiff => ({
  ...{ path, status: "modified", binary: false, added: 1, removed: 0, blob: path, hunks: [] },
});
const two = (n: number) => String(n).padStart(2, "0");
/** A thousand files: 50 folders of 20, so 1,050 rows. */
const FILES = Array.from({ length: 1000 }, (_, i) => file(`area-${two(Math.floor(i / 20))}/file-${two(i % 20)}.ts`));
const ROW = 22;
const TALL = 40 * ROW;

describe("the rows drawn", () => {
  it("are those in sight and some on each side, the same ones for a while as the list scrolls", () => {
    expect(partOf(0, TALL, ROW)).toEqual({ from: 0, to: 48 });
    expect(partOf(100 * ROW, TALL, ROW)).toEqual({ from: 88, to: 152 });
    expect(partOf(103 * ROW, TALL, ROW)).toEqual({ from: 88, to: 152 });
  });

  it("move by as many rows as came or went over the first one that is still there", () => {
    const rows = rowsOf(FILES, null, null);
    const without = (...gone: number[]) => rows.filter((_, i) => !gone.includes(i));
    const inSight = { from: 100, to: 140 };
    expect(movedBy(rows, rows, inSight)).toBe(0);
    expect(movedBy(rows, without(3, 4, 120), inSight)).toBe(-2);
    // The first two in sight went as well.
    expect(movedBy(rows, without(3, 100, 101), inSight)).toBe(-3);
    expect(movedBy(without(3), rows, inSight)).toBe(1);
    expect(movedBy(rows, rows.slice(0, 50), inSight)).toBe(0);
  });
});

const drawn = vi.fn((_f: FileDiff, row: ReactNode) => row);
const none = new Map<string, number>();
type Shown = { files?: FileDiff[]; chapters?: ListChapter[] | null; asked?: number };
function Tree({ files = FILES, chapters = null, asked }: Shown) {
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set());
  const [viewed, setViewed] = useState<ReadonlySet<string>>(new Set());
  return (
    <FileTree
      rows={rowsOf(files, chapters, { turned, at: 0 }, (f) => viewed.has(f.path))}
      query=""
      here={undefined}
      filesIn={filesUnder(files, chapters)}
      onTurn={(row) => setTurned(new Set([...turned, row.id]))}
      isViewed={(f) => viewed.has(f.path)}
      isChanged={() => false}
      onToggleViewed={(f) => setViewed(new Set([...viewed, f.path]))}
      onMarkAll={vi.fn()}
      onPick={vi.fn()}
      comments={none}
      asked={asked === undefined ? null : { chapter: asked, stays: null }}
      onCopy={vi.fn()}
      around={drawn}
    />
  );
}

describe("a list of 1,000 files", () => {
  beforeEach(() => {
    // jsdom lays nothing out: rows of one height in a box that shows 40 of them.
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(ROW);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(TALL);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return new DOMRect(0, this.role === "tree" ? -(this.parentElement?.scrollTop ?? 0) : 0);
    });
    Element.prototype.scrollTo = function (this: Element, to?: ScrollToOptions | number) {
      if (typeof to === "object") this.scrollTop = Math.max(0, to.top ?? 0);
    };
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const show = (chapters: ListChapter[] | null = null) => {
    const { container, rerender } = render(<Tree chapters={chapters} />);
    (container.querySelector(".kd-tree") as HTMLElement).style.paddingTop = "4px";
    const scroll = (row: number) => {
      container.scrollTop = 4 + row * ROW;
      fireEvent.scroll(container);
    };
    return { container, rerender, scroll };
  };
  const rows = () => screen.getAllByRole("treeitem");
  const says = (row: Element | null) => row?.querySelector(".kd-cut-name, .kd-tree-name")?.textContent;
  const at = () => (document.activeElement as HTMLElement).dataset.at;
  const press = (key: string) => fireEvent.keyDown(document.activeElement as Element, { key });

  it("draws under 100 rows, wherever it is scrolled, and says where each stands in the whole of it", () => {
    const { scroll } = show();
    for (const top of [0, 300, 1010]) {
      scroll(top);
      expect(rows().length).toBeLessThan(100);
      const places = rows().map((row) => Number(row.dataset.at));
      for (let i = top; i < Math.min(top + 40, 1050); i++) expect(places).toContain(i);
    }
    const last = rows().at(-1);
    const place = ["aria-level", "aria-posinset", "aria-setsize"].map((name) => last?.getAttribute(name));
    expect([says(last ?? null), ...place]).toEqual(["file-19.ts", "2", "20", "20"]);
  });

  it("draws two rows for a step of the keys: the one it leaves and the one it goes to", () => {
    show();
    act(() => rows()[4]?.focus());
    drawn.mockClear();
    press("ArrowDown");
    expect(at()).toBe("5");
    expect(drawn.mock.calls.map(([f]) => f.path)).toEqual(["area-00/file-03.ts", "area-00/file-04.ts"]);
  });

  it("goes to a row that wasn't drawn with the keys", () => {
    const { container } = show();
    act(() => rows()[4]?.focus());
    press("End");
    expect([at(), says(document.activeElement)]).toEqual(["1049", "file-19.ts"]);
    expect(container.scrollTop).toBeGreaterThan(1000 * ROW);
    press("Home");
    expect([at(), container.scrollTop]).toEqual(["0", 0]);
  });

  it("keeps the row with the focus while it is scrolled away, for the next key", () => {
    const { container, scroll } = show();
    act(() => rows()[4]?.focus());
    scroll(500);
    expect(at()).toBe("4");
    expect(rows().map((row) => row.dataset.at)).toContain("500");
    press("ArrowDown");
    expect(at()).toBe("5");
    expect(container.scrollTop).toBeLessThan(5 * ROW);
  });

  it("keeps that row too while another window has the focus", () => {
    const { scroll } = show();
    act(() => rows()[4]?.focus());
    scroll(500);
    // The page's own focus stays on the row, and the browser gives it the focus back.
    fireEvent.blur(document.activeElement as Element);
    expect(at()).toBe("4");
    press("ArrowDown");
    expect(at()).toBe("5");
  });

  it("hands the focus of a file V takes away to the next one, also from out of sight", () => {
    const { scroll } = show();
    act(() => rows()[4]?.focus());
    scroll(500);
    press("v");
    expect([at(), says(document.activeElement)]).toEqual(["4", "file-04.ts"]);
  });

  it("goes to a chapter that wasn't drawn", () => {
    const half = (from: number) => FILES.slice(from, from + 500).map((f) => f.path);
    const chapters = [0, 500].map((from, i) => ({ title: `Part ${i + 1}`, minutes: 5, paths: half(from) }));
    const { rerender } = show(chapters);
    expect(screen.queryByText("2 · Part 2")).toBeNull();
    rerender(<Tree chapters={chapters} asked={1} />);
    expect(says(document.activeElement)).toBe("2 · Part 2");
  });

  it("keeps the rows in sight where they are as a folder over them folds", () => {
    const { container, scroll } = show();
    act(() => rows()[0]?.focus());
    scroll(210);
    // The folder with the focus, out of sight over them.
    press("Enter");
    expect(container.scrollTop).toBe(4 + 190 * ROW);
    expect(rows().map((row) => row.dataset.at)).toContain("190");
    expect(says(document.querySelector('[data-at="190"]'))).toBe("area-10");
  });

  it("keeps them there when the list scrolled in the same frame", () => {
    const { container } = show();
    act(() => rows()[0]?.focus());
    // Its scroll event is still to come.
    container.scrollTop = 4 + 210 * ROW;
    press("Enter");
    expect(container.scrollTop).toBe(4 + 190 * ROW);
  });

  it("draws its first rows again after a filter that kept none", () => {
    const { container, scroll, rerender } = show();
    scroll(900);
    container.scrollTop = 0;
    rerender(<Tree files={[]} />);
    expect(screen.queryAllByRole("treeitem")).toEqual([]);
    rerender(<Tree />);
    expect(rows().map((row) => row.dataset.at)).toContain("20");
  });
});
