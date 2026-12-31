import type { RefObject } from "react";
import { usePanelSize, useWidth } from "../panel-size.js";

/** The least the panel takes, the most, and what the list beside it keeps, in pixels (DESIGN.md › Divider). */
const PANEL = { min: 320, max: 800, list: 600 };

/** The width of what is picked beside its list, as Work and the pull requests have it. `usual` depends on the window. */
export function useBesideSize(name: string, root: RefObject<HTMLElement | null>, usual: number) {
  const width = useWidth(root);
  // Not drawn yet, or out of sight: no width to keep within.
  const room = width === 0 ? PANEL.max : width - PANEL.list;
  return usePanelSize(name, { usual, min: PANEL.min, max: Math.max(PANEL.min, Math.min(PANEL.max, room)) });
}
