import { type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Target, Zone } from "../../shared/workspaces.js";

/** How near one of a pane's sides a drop must land to split that way, as a share of the pane (board Workspace · A). */
const EDGE = 0.28;

/** Where a drop at `x`, `y` (each a share of 0 to 1 of the pane) lands: its nearest side when close to one, else its middle. */
export function zoneAt(x: number, y: number): Zone {
  const sides: [Zone, number][] = [
    ["left", x],
    ["right", 1 - x],
    ["top", y],
    ["bottom", 1 - y],
  ];
  const [side, gap] = sides.reduce((near, s) => (s[1] < near[1] ? s : near));
  return gap < EDGE ? side : "centre";
}

/**
 * A session dragged in the window (WS4): a tab, a plain row or a slide-out member, onto a pane, a row or "its own row".
 * `over` names the drop target under the pointer, so it can show what a drop there does.
 */
export interface SessionDrag {
  session: string | null;
  over: string | null;
  /** What a drag source spreads on itself. */
  source(session: string): {
    draggable: true;
    onDragStart: (e: DragEvent) => void;
    onDragEnd: () => void;
  };
  /**
   * What a drop target spreads on itself: `key` names it for `over`, `to` says where the session goes. Only a session
   * dragged in the window is taken, so a dragged folder still reaches what starts a session in it.
   */
  target(
    key: (e: DragEvent<HTMLElement>) => string,
    to: (e: DragEvent<HTMLElement>) => Target,
  ): {
    onDragOver: (e: DragEvent<HTMLElement>) => void;
    onDragLeave: (e: DragEvent<HTMLElement>) => void;
    onDrop: (e: DragEvent<HTMLElement>) => void;
  };
}

/** The drag the window shares between the sidebar and the stage; `move` asks main to put the session where it fell. */
export function useSessionDrag(move: (session: string, to: Target) => void): SessionDrag {
  const [drag, setDrag] = useState<{ session: string; over: string | null } | null>(null);
  // The timer that shows the drop targets once a drag has begun: a drag that ends before it runs must not start.
  const starting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const end = useCallback(() => {
    clearTimeout(starting.current);
    setDrag(null);
  }, []);
  const dragging = drag !== null;
  // A dragged tab or row can leave mid-drag (its session ends), and its own dragend then never comes: the page's does.
  useEffect(() => {
    if (!dragging) return;
    window.addEventListener("dragend", end);
    window.addEventListener("drop", end);
    return () => {
      window.removeEventListener("dragend", end);
      window.removeEventListener("drop", end);
    };
  }, [dragging, end]);
  return useMemo(() => {
    const session = drag?.session ?? null;
    return {
      session,
      over: drag?.over ?? null,
      source: (id) => ({
        draggable: true,
        onDragStart: (e) => {
          e.dataTransfer.setData("text/plain", id);
          e.dataTransfer.effectAllowed = "move";
          // The drop targets show once the drag has begun: drawn inside dragstart over the source, Chromium drops it.
          starting.current = setTimeout(() => setDrag({ session: id, over: null }), 0);
        },
        onDragEnd: end,
      }),
      target: (key, to) => ({
        onDragOver: (e) => {
          if (!session) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          const k = key(e);
          if (k !== drag?.over) setDrag({ session, over: k });
        },
        onDragLeave: (e) => {
          if (!session || (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) return;
          setDrag({ session, over: null });
        },
        onDrop: (e) => {
          if (!session) return;
          e.preventDefault();
          setDrag(null);
          move(session, to(e));
        },
      }),
    };
  }, [drag, end, move]);
}
