// The mark on the file in view in a review's file tree (plan FT3): which row has it, and the list's scroll after it.

import { type RefObject, useLayoutEffect, useRef } from "react";
import { motionOn } from "../chat/motion.js";
import type { Folder, Row } from "./tree.js";

const inFolder = (folder: Folder, path: string): boolean =>
  folder.inside.some((entry) => ("inside" in entry ? inFolder(entry, path) : entry.path === path));

/** Which row stands for the file at `path`: its own, or the folded one that holds it; -1 while the list has neither. */
export function rowOf(rows: readonly Row[], path: string | undefined): number {
  if (path === undefined) return -1;
  return rows.findIndex((row) => {
    if (row.kind === "file") return row.file.path === path;
    if (row.open) return false;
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
 * Scrolls the list just enough to show row `at`, with one more past it where there's room, each time the file in view
 * becomes another one, or its row comes back into a filtered list. A list you scroll or fold yourself stays where you
 * put it. The rows needn't be drawn: they all have one height.
 */
export function useKeptInSight(
  list: RefObject<HTMLUListElement | null>,
  rows: readonly Row[],
  at: number,
  path: string | undefined,
): void {
  const opened = useRef(false);
  const listed = at >= 0;
  const held = (rows[at]?.depth ?? 0) > 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `at` and `held` also change as you fold rows, which moves no list.
  useLayoutEffect(() => {
    const glides = opened.current;
    opened.current = true;
    const ul = list.current;
    const box = ul?.parentElement;
    const height = ul?.querySelector<HTMLElement>(".kd-tree-row")?.offsetHeight;
    // A hidden list has no height.
    if (!ul || !box || !height || !listed) return;
    const pad = Number.parseFloat(getComputedStyle(ul).paddingTop);
    const top = ul.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop + pad + at * height;
    // The list may still be on its way to the last file, past this one: it stops here.
    const to = scrollFor({ scrolled: box.scrollTop, tall: box.clientHeight }, { top, height, held }, pad);
    box.scrollTo(
      to === null ? { top: box.scrollTop } : { top: to, behavior: glides && motionOn() ? "smooth" : "auto" },
    );
  }, [path, listed]);
}
