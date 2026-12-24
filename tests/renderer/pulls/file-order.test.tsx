// @vitest-environment jsdom
import type { FileDiff } from "@moonvane/core";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useFileOrder } from "../../../src/renderer/pulls/file-order.js";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const file = (path: string): FileDiff => ({
  ...{ path, status: "modified", binary: false, added: 1, removed: 0, blob: null, hunks: [] },
});
const HEIGHT = 1000;
const NO_CHAPTERS: [] = [];

/** An open review whose diffs, 600 tall, are laid out as the browser would: `above`, then each file 1000 tall. */
function review(scrollTop: number, above = 0) {
  const root = document.createElement("section");
  root.innerHTML = `<div class="kd-review-diffs">${'<article class="kd-review-file"></article>'.repeat(3)}</div>`;
  const diffs = root.firstElementChild as HTMLElement;
  diffs.scrollTop = scrollTop;
  diffs.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
  const articles = [...diffs.children];
  const listed = [file("src/b.ts"), file("src/a.ts"), file("docs/c.md")];
  // Read this chapter leaves the files of `reading` alone.
  const { result, rerender } = renderHook(
    ({ reading }: { reading: string[] | null }) => {
      const shown = listed.filter((f) => reading === null || reading.includes(f.path));
      const order = useFileOrder({ current: root }, shown, NO_CHAPTERS, reading && 0);
      for (const el of articles) el.remove();
      order.files.forEach((f, at) => {
        const el = articles[listed.indexOf(f)] as HTMLElement;
        el.getBoundingClientRect = () => new DOMRect(0, above + at * HEIGHT - diffs.scrollTop, 800, HEIGHT);
        diffs.append(el);
      });
      return order;
    },
    { initialProps: { reading: null as string[] | null } },
  );
  const read = (reading: string[] | null) => {
    result.current.keepPlace();
    rerender({ reading });
  };
  return { diffs, order: () => result.current, read };
}

it("keeps the place of every open review when one of them is switched", () => {
  const [one, other] = [review(300), review(1200)];
  act(() => one.order().onFolders(true));
  // By folder: docs/c.md, src/a.ts, src/b.ts. The first read src/b.ts, the other src/a.ts.
  expect(one.order().files.map((f) => f.path)).toEqual(["docs/c.md", "src/a.ts", "src/b.ts"]);
  expect(other.order().chapters).toBeNull();
  expect(one.diffs.scrollTop).toBe(2300);
  expect(other.diffs.scrollTop).toBe(1200);
  act(() => other.order().onFolders(false));
  expect([one.diffs.scrollTop, other.diffs.scrollTop]).toEqual([300, 1200]);
});

it("stays with what is above the files while that is being read", () => {
  const { diffs, order } = review(300, 2000);
  act(() => order().onFolders(true));
  expect(diffs.scrollTop).toBe(300);
});

it("keeps the place in a file of the chapter you read alone, and starts one without it at its top", () => {
  const { diffs, read } = review(1200);
  read(["src/a.ts", "docs/c.md"]);
  expect(diffs.scrollTop).toBe(200);
  read(null);
  expect(diffs.scrollTop).toBe(1200);
  read(["docs/c.md"]);
  expect(diffs.scrollTop).toBe(0);
  // At the chapter's top, All files stays with its first file.
  read(null);
  expect(diffs.scrollTop).toBe(2000);
});

it("doesn't come back to where you pressed Suggested when it was picked already", () => {
  const { diffs, order, read } = review(1200);
  act(() => order().onFolders(false));
  diffs.scrollTop = 2500;
  read(["src/b.ts", "docs/c.md"]);
  expect(diffs.scrollTop).toBe(1500);
  read(null);
  act(() => order().onFolders(true));
  // By folder docs/c.md is the first file.
  expect(diffs.scrollTop).toBe(500);
});
