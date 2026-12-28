// The mark on the file in view in a review's file tree (plan FT3): which row has it, and the list's scroll after it.

import { type RefObject, useLayoutEffect, useRef } from "react";
import { motionOn } from "../motion-on.js";
import type { Folder, Row } from "./tree.js";

const inFolder = (folder: Folder, path: string): boolean =>
  folder.inside.some((entry) => ("inside" in entry ? inFolder(entry, path) : entry.path === path));

/** Which row stands for the file at `path`: its own, or the folded one that holds it; -1 while the list has neither. */
export function rowOf(rows: readonly Row[], path: string | undefined): number {
  if (path === undefined) return -1;
  return rows.findIndex((row) => {
    if (row.kind === "file") return row.file.path === path;
    if (row.kind === "said" || row.open) return false;
    return row.kind === "folder" ? inFolder(row.folder, path) : row.files.some((f) => f.path === path);
  });
}

/**
 * Where a list `tall` pixels high scrolls to show the row at `top`, with one more past it where there's room; null when
 * it shows already. The line over the list (`ScrolledPath`) covers a row at the top that others hold: a `held` one.
 */
export function scrollFor(
  { scrolled, tall }: { scrolled: number; tall: number },
  { top, height, held }: { top: number; height: number; held: boolean },
  pad: number,
): number | null {
  const least = top + height - tall;
  const most = top - (held ? height : 0);
  if (least <= scrolled && scrolled <= most) return null;
  // With the list's own room too, so that at its ends it is all the way there. Not under the line, where that room would
  // show the edge of a row the line doesn't name.
  if (scrolled > most) return Math.min(most, Math.max(least, most - height - (held ? 0 : pad)));
  return Math.min(most, least + height + pad);
}

/**
 * Scrolls the list just enough to show row `at`, with one more past it where there's room. The row needn't be drawn:
 * they all have one height. Answers whether the list glides there.
 */
export function showRow(list: HTMLElement, rows: readonly Row[], at: number, glides: boolean): boolean {
  const box = list.parentElement;
  const height = list.querySelector<HTMLElement>(".kd-tree-row")?.offsetHeight;
  // A hidden list has no height.
  if (!box || !height) return false;
  const pad = Number.parseFloat(getComputedStyle(list).paddingTop);
  const top = list.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop + pad + at * height;
  const held = (rows[at]?.depth ?? 0) > 0;
  const to = scrollFor({ scrolled: box.scrollTop, tall: box.clientHeight }, { top, height, held }, pad);
  const smooth = to !== null && glides && motionOn();
  // The list may still be on its way to another row, past this one: it stops here.
  box.scrollTo({ top: to ?? box.scrollTop, behavior: smooth ? "smooth" : "auto" });
  return smooth;
}

/**
 * Shows row `at` each time the file in view becomes another one, or its row comes back into a filtered list. A list you
 * scroll or fold yourself stays where you put it.
 */
export function useKeptInSight(
  list: RefObject<HTMLElement | null>,
  rows: readonly Row[],
  at: number,
  path: string | undefined,
): void {
  const opened = useRef(false);
  const gliding = useRef(false);
  const listed = at >= 0;
  useLayoutEffect(() => {
    const box = list.current?.parentElement;
    const over = () => {
      gliding.current = false;
    };
    box?.addEventListener("scrollend", over);
    return () => box?.removeEventListener("scrollend", over);
  }, [list]);
  // Rows that come or go on the way there move its end, and `useDrawn` has stopped it to keep the others in place.
  useLayoutEffect(() => {
    if (gliding.current && list.current && at >= 0) gliding.current = showRow(list.current, rows, at, true);
  }, [list, rows, at]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `at` and `rows` also change as you fold rows, which moves no list.
  useLayoutEffect(() => {
    const glides = opened.current;
    opened.current = true;
    if (list.current && listed) gliding.current = showRow(list.current, rows, at, glides);
  }, [path, listed]);
}
