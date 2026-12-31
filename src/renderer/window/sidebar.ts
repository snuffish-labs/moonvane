import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { usePanelSize } from "../panel-size.js";
import type { News } from "./messages.js";

/** Asks the window to switch the sidebar between the rail and its full width, as ⇧⌘B does: the palette's command. */
export const TOGGLE_SIDEBAR = "kd-toggle-sidebar";

/** The sidebar's width in pixels (DESIGN.md › Layout). `usual` is the `--sidebar` token, `rail` is `--sidebar-rail`. */
const SIDEBAR = { usual: 240, min: 200, rail: 52 };
/** A window narrower than this has the rail, whatever was chosen. */
const FOLDS_BELOW = 960;
const ONLY_RAIL = "The sidebar stays folded while the window is under 960px wide.";
/** Where the choice of the rail is kept, beside the width (decision 0065). */
const STORE = "moonvane.sidebar.rail";

const onWindowResize = (fn: () => void) => {
  window.addEventListener("resize", fn);
  return () => window.removeEventListener("resize", fn);
};

/**
 * The sidebar's width: the rail, or 200 to 400px, less where the view beside it would get under 720px. Both the choice
 * of the rail and the last full width are kept on this computer. `divider` is null in a window too narrow for anything
 * but the rail, where `toggle` only says why. While Settings or the Tour has its place (`covered`) it is at its full width
 * (or 200px under 960px wide), and its divider has no rail to snap to.
 */
export function useSidebar(onNotice: (said: News) => void, covered: string | false) {
  const room = useSyncExternalStore(onWindowResize, () => window.innerWidth);
  const full = usePanelSize("sidebar", {
    usual: SIDEBAR.usual,
    min: SIDEBAR.min,
    max: Math.max(SIDEBAR.min, Math.min(400, room - 720)),
  });
  const [chosen, setChosen] = useState(() => localStorage.getItem(STORE) === "true");
  // Drawn but not kept until the edge is let go, so a drag to the rail leaves the last full width as it was.
  const [dragged, setDragged] = useState<number | null>(null);
  const choose = useCallback((rail: boolean) => {
    localStorage.setItem(STORE, String(rail));
    setChosen(rail);
  }, []);
  const folds = room < FOLDS_BELOW;
  // A window that folds mid-drag takes the edge away, so nothing tells of the let go.
  useEffect(() => {
    if (folds) setDragged(null);
  }, [folds]);
  const width =
    covered && folds
      ? SIDEBAR.min
      : covered
        ? full.value
        : folds
          ? SIDEBAR.rail
          : (dragged ?? (chosen ? SIDEBAR.rail : full.value));
  const toggle = useCallback(() => {
    if (covered) onNotice({ news: `The sidebar is back when you leave ${covered}.` });
    else if (folds) onNotice({ news: ONLY_RAIL });
    else choose(!chosen);
  }, [covered, folds, chosen, choose, onNotice]);
  useEffect(() => {
    window.addEventListener(TOGGLE_SIDEBAR, toggle);
    return () => window.removeEventListener(TOGGLE_SIDEBAR, toggle);
  }, [toggle]);
  return {
    width,
    rail: width === SIDEBAR.rail,
    toggle,
    divider: folds
      ? null
      : covered
        ? full
        : {
            value: width,
            min: full.min,
            max: full.max,
            snap: SIDEBAR.rail,
            onResize: (size: number, done: boolean) => {
              if (!done) return setDragged(size);
              setDragged(null);
              choose(size === SIDEBAR.rail);
              if (size !== SIDEBAR.rail) full.onResize(size);
            },
            onReset: () => (chosen ? choose(false) : full.onReset()),
          },
  };
}
